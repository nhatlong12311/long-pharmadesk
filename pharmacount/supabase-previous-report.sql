-- Apply after supabase-count-stock.sql. The session's existing read policy
-- includes authorized guests. Only its owner can update an open session.
begin;

alter table public.inventory_sessions
  add column if not exists previous_report jsonb
    constraint pc_previous_report_shape check (previous_report is null or (
      jsonb_typeof(previous_report) = 'object'
      and jsonb_typeof(previous_report->'name') = 'string'
      and jsonb_typeof(previous_report->'sheet') = 'string'
      and jsonb_typeof(previous_report->'rows') = 'array'
      and previous_report->'rows' <> '[]'::jsonb
      and octet_length(previous_report::text) <= 5242880
    ) is true),
  add column if not exists previous_revision uuid;

grant update (previous_report) on public.inventory_sessions to authenticated;

-- Some installations have table-wide grants. Never accept a client-supplied
-- revision, even there. Updating the report to NULL must also rotate the token.
create or replace function pharmacount_private.pc_stamp_previous_report()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' and new.previous_revision is not null)
     or (tg_op = 'UPDATE' and new.previous_revision is distinct from old.previous_revision) then
    raise exception 'Report revisions are assigned by the server' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' or new.previous_report is not null then
    new.previous_revision := gen_random_uuid();
  end if;
  return new;
end;
$$;
revoke all on function pharmacount_private.pc_stamp_previous_report() from public, anon, authenticated;

-- BEFORE triggers run in name order. Stamp before pc_session_finalize_guard
-- so even a same-value report write cannot mutate a finalized session.
drop trigger if exists pc_previous_report_stamp on public.inventory_sessions;
create trigger pc_previous_report_stamp
  before insert or update of previous_report, previous_revision on public.inventory_sessions
  for each row execute function pharmacount_private.pc_stamp_previous_report();

-- Keep the original RPC available to clients creating a session without a
-- reference. Any failure below rolls back the entire session and its items.
create or replace function public.pc_create_session_with_previous(
  p_name text, p_items jsonb, p_report jsonb
) returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  session_id uuid;
  revision uuid;
begin
  if p_report is null then
    raise exception 'Previous report is required' using errcode = '22023';
  end if;
  session_id := public.pc_create_session(p_name, p_items);
  update public.inventory_sessions
    set previous_report = p_report
    where id = session_id
    returning previous_revision into strict revision;
  return jsonb_build_object('id', session_id, 'previous_revision', revision);
end;
$$;
revoke all on function public.pc_create_session_with_previous(text,jsonb,jsonb) from public, anon;
grant execute on function public.pc_create_session_with_previous(text,jsonb,jsonb) to authenticated;

commit;
