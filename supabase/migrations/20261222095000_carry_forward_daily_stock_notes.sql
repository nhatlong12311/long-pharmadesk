-- Keep pre-rollout history day-specific. A blank note cancels any earlier text.
create or replace function tt_inventory.effective_stock_notes(as_of date)
returns table(drug text,note text)
language sql stable security invoker set search_path=pg_catalog,tt_inventory,pg_temp
as $notes$
  select distinct on (n.drug) n.drug,n.note
  from tt_inventory.stock_notes n
  where n.day between least(as_of,date '2026-12-22') and as_of
    and as_of is not null
  order by n.drug,n.day desc
$notes$;
revoke all on function tt_inventory.effective_stock_notes(date) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION tt_inventory.reopen_stock_day(dt date, frozen jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'tt_inventory', 'pg_temp'
AS $function$
declare job warehouse_print_jobs;
begin
 -- tt_stock already holds the ledger lock. Preserve the existing carry-forward rule.
 if exists(select from stock_closed_days where day>dt) then
   raise exception 'Có ngày sau đã chốt. Hãy hủy chốt ngày mới nhất trước để giữ đúng tồn chuyển ngày.';
 end if;
 perform 1 from warehouse_station where singleton for share;
 select * into job from warehouse_print_jobs where day=dt for update;
 if found then
   if job.state='printing' then
     raise exception 'Trạm đang in phiếu này. Vui lòng chờ in xong rồi hủy chốt.';
   end if;
   insert into warehouse_print_history(id,day,state,claim_token)
     values(job.id,dt,case when job.state='queued' then 'cancelled' else job.state end,job.claim_token);
   delete from warehouse_print_jobs where day=dt and id=job.id;
 end if;
 insert into stock_reopen_log(day,sheet,notes)
   values(dt,frozen,coalesce((select jsonb_object_agg(drug,note) from tt_inventory.effective_stock_notes(dt)),'{}'::jsonb));
 delete from stock_closed_days where day=dt;
 if not found then raise exception 'Ngày này đã được mở lại.'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.tt_stock_note(action text, session_token text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'tt_inventory'
AS $function$
declare
  dt date := (payload->>'day')::date;
  item text := payload->>'drug';
  previous text;
begin
  if not exists(select from sessions where token_hash=digest_text(session_token) and expires_at>now()) then
    return jsonb_build_object('unauthorized',true,'error','Vui lòng nhập mã khoa.');
  end if;
  if action='noteList' then
    return coalesce((select jsonb_object_agg(drug,note) from tt_inventory.effective_stock_notes(dt) where note<>''),'{}'::jsonb);
  end if;
  if action='noteSave' then
    perform pg_advisory_xact_lock(72042,1);
    if exists(select from stock_closed_days where day>=dt) then raise exception 'Ngày này đã khóa.'; end if;
    if not exists(select from drugs where id=item and start<=dt::text and (removed_on is null or removed_on>dt)) then raise exception 'Thuốc không có trong ngày này.'; end if;
  elsif action is distinct from 'noteRead' then raise exception 'Thao tác không hợp lệ.';
  end if;
  select note into previous from tt_inventory.effective_stock_notes(dt) where drug=item;
  if action='noteSave' then
    if previous is distinct from (payload->>'previous') then raise exception 'Ghi chú đã thay đổi. Hãy mở lại.'; end if;
    insert into stock_notes values(dt,item,payload->>'note') on conflict(day,drug) do update set note=excluded.note;
    previous:=payload->>'note';
  end if;
  return jsonb_build_object('note',previous);
end $function$;

CREATE OR REPLACE FUNCTION tt_inventory.warehouse_sheet(dt date, entries jsonb, requested jsonb, trial boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'tt_inventory', 'pg_temp'
AS $function$
  with requested_order as (
    select drug, min(pos) as rank from jsonb_array_elements_text(
      case when jsonb_typeof(requested)='array' then requested else '[]'::jsonb end
    ) with ordinality as ids(drug,pos) group by drug
  )
  select jsonb_agg(jsonb_build_object(
      'name',r->>'name',
      'actual',case when r->>'day'=dt::text then
        round((r->>'shelf')::numeric + case when (r->>'total_only')::boolean
          then coalesce((r->>'warehouse')::numeric,0) else (r->>'warehouse')::numeric end,3) end,
      'ending',(r->>'ending')::numeric,
      'note',case when trial then concat_ws(' · ','IN THỬ',nullif(n.note,'')) else coalesce(n.note,'') end
    ) order by o.rank nulls last,seq)
  from jsonb_array_elements(entries) with ordinality as items(r,seq)
  left join requested_order o on o.drug=r->>'id'
  left join tt_inventory.effective_stock_notes(dt) n on n.drug=r->>'id';
$function$;
