-- Optional per-account settings. Apply after supabase-rpc-permissions.sql.
-- Keep pharmacount_private outside the Data API's exposed schemas.
begin;

create table if not exists pharmacount_private.group_plans (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  revision integer not null check (revision > 0),
  plan jsonb not null
);
alter table pharmacount_private.group_plans enable row level security;
revoke all on pharmacount_private.group_plans from public, anon, authenticated;
grant select on pharmacount_private.group_plans to authenticated;

-- Verify the account in Auth instead of relying on editable user metadata.
create or replace function pharmacount_private.pc_group_plan_owner()
returns uuid language plpgsql stable security definer set search_path = ''
as $$
declare
  account uuid := auth.uid();
begin
  if account is null or auth.jwt()->>'is_anonymous' = 'true' or not exists (
    select 1 from auth.users u where u.id = account and u.is_anonymous is false
      and u.email_confirmed_at is not null
  ) then
    raise exception 'A verified email account is required' using errcode = '42501';
  end if;
  return account;
end;
$$;

drop policy if exists pc_group_plan_read on pharmacount_private.group_plans;
create policy pc_group_plan_read on pharmacount_private.group_plans
  for select to authenticated
  using (owner_id = (select pharmacount_private.pc_group_plan_owner()));

create or replace function public.pc_read_group_plan()
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare
  account uuid := pharmacount_private.pc_group_plan_owner();
begin
  return coalesce((
    select jsonb_build_object('revision',revision,'plan',plan)
    from pharmacount_private.group_plans where owner_id = account
  ), '{"revision":0,"plan":null}'::jsonb);
end;
$$;

create or replace function pharmacount_private.pc_save_group_plan(p_expected integer, p_plan jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  account uuid := pharmacount_private.pc_group_plan_owner();
begin
  if p_expected is null or p_expected < 0 or jsonb_typeof(p_plan) is distinct from 'object'
     or jsonb_typeof(p_plan->'builtin') is distinct from 'array'
     or jsonb_typeof(p_plan->'custom') is distinct from 'array'
     or jsonb_typeof(p_plan->'assignments') is distinct from 'array'
     or p_plan - array['builtin','custom','assignments'] <> '{}'::jsonb then
    raise exception 'Invalid group plan or revision' using errcode = '22023';
  end if;
  -- A retired builtin is null. Each assignment is a [drug code, group] pair.
  if jsonb_array_length(p_plan->'builtin') not in (5,11)
     or exists (select from jsonb_array_elements(p_plan->'builtin') b
                where jsonb_typeof(b) not in ('string','null'))
     or exists (select from jsonb_array_elements(p_plan->'custom') c
                where jsonb_typeof(c) <> 'string')
     or exists (select from jsonb_array_elements(p_plan->'assignments') a
                where jsonb_typeof(a) <> 'array' or a->2 is not null
                   or jsonb_typeof(a->0) is distinct from 'string'
                   or jsonb_typeof(a->1) is distinct from 'string') then
    raise exception 'Invalid group plan entries' using errcode = '22023';
  end if;

  -- The primary key arbitrates competing first saves. Later saves lock and
  -- recheck the same row against the revision last seen on this device.
  if p_expected = 0 then
    insert into pharmacount_private.group_plans(owner_id,revision,plan)
      values (account,1,p_plan) on conflict (owner_id) do nothing;
  else
    update pharmacount_private.group_plans set revision = revision + 1, plan = p_plan
      where owner_id = account and revision = p_expected;
  end if;
  if not found then
    return public.pc_read_group_plan() || '{"conflict":true}'::jsonb;
  end if;
  return jsonb_build_object('revision',p_expected+1,'plan',p_plan);
end;
$$;

create or replace function public.pc_save_group_plan(p_expected integer, p_plan jsonb)
returns jsonb language sql security invoker set search_path = ''
as $$ select pharmacount_private.pc_save_group_plan(p_expected,p_plan); $$;

revoke all on function pharmacount_private.pc_group_plan_owner(),
  pharmacount_private.pc_save_group_plan(integer,jsonb), public.pc_read_group_plan(),
  public.pc_save_group_plan(integer,jsonb) from public, anon, authenticated;
grant execute on function pharmacount_private.pc_group_plan_owner(),
  pharmacount_private.pc_save_group_plan(integer,jsonb), public.pc_read_group_plan(),
  public.pc_save_group_plan(integer,jsonb) to authenticated;

commit;
