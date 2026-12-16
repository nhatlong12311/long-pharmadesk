-- Trial sheets never need a closed day. The existing FK and unique day on the
-- official queue continue to apply only to final sheets.
create table tt_inventory.warehouse_test_prints (
  id uuid primary key default gen_random_uuid(),
  request_id uuid unique not null,
  day date not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '2 minutes',
  state text not null default 'queued'
    check (state in ('queued','printing','sent','attention','cancelled','expired')),
  claim_token uuid,
  report jsonb
);
create unique index tt_one_active_test on tt_inventory.warehouse_test_prints(day)
  where state in ('queued','printing');
create index tt_waiting_tests on tt_inventory.warehouse_test_prints(expires_at) where state='queued';

-- Two tabs may request the same active print. Remember both request IDs so a
-- lost response cannot turn a retry into a second print after the first ACK.
create table tt_inventory.warehouse_test_requests (
  request_id uuid primary key,
  job_id uuid not null references tt_inventory.warehouse_test_prints(id)
);
alter table tt_inventory.warehouse_test_prints enable row level security;
alter table tt_inventory.warehouse_test_requests enable row level security;
revoke all on tt_inventory.warehouse_test_prints,tt_inventory.warehouse_test_requests
  from public,anon,authenticated,service_role;

-- Both kinds of sheet use the same four columns and the order of the template.
-- The station already supports null quantities (—). A carried-forward count
-- from a previous day is never a count for the requested day.
create function tt_inventory.warehouse_sheet(dt date, entries jsonb, requested jsonb, trial boolean)
returns jsonb language sql stable set search_path=pg_catalog,tt_inventory,pg_temp as $$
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
  left join stock_notes n on n.day=dt and n.drug=r->>'id';
$$;
revoke all on function tt_inventory.warehouse_sheet(date,jsonb,jsonb,boolean)
  from public,anon,authenticated,service_role;

create or replace function tt_inventory.queue_warehouse_print() returns trigger
language plpgsql set search_path=pg_catalog,tt_inventory,pg_temp as $$
declare
  requested jsonb := nullif(current_setting('tt.print_order',true),'')::jsonb;
begin
  if not exists(select from warehouse_station where token_hash is not null for share) then
    return new;
  end if;
  -- A claim that won the race may already be in the Windows spooler. Leave it
  -- alone so that it can still be acknowledged separately from the final sheet.
  update warehouse_test_prints set state='cancelled',report=null
    where day=new.day and state='queued';
  insert into warehouse_print_jobs(day,report)
    values(new.day,warehouse_sheet(new.day,new.result->'rows',requested,false));
  return new;
end $$;

-- The dispatch function checks the ward session before calling this helper.
create function tt_inventory.ward_test_print(action text,session_token text,payload jsonb)
returns jsonb language plpgsql set search_path=pg_catalog,tt_inventory,pg_temp as $$
declare
  dt date := (payload->>'day')::date;
  rid uuid := (payload->>'requestId')::uuid;
  station warehouse_station%rowtype;
  task warehouse_test_prints%rowtype;
  snapshot jsonb;
  sheet jsonb;
begin
  if dt is null or not isfinite(dt) or rid is null then
    return jsonb_build_object('error','Thiếu ngày hoặc mã yêu cầu in thử.');
  end if;
  -- Use the same lock order as stockClose. Never invoke stockClose or accept
  -- printable values from the browser.
  if action='printTest' then perform pg_advisory_xact_lock(72042,1); end if;
  select * into station from warehouse_station for share;
  update warehouse_test_prints set state='expired',report=null
    where day=dt and state='queued' and expires_at<=now();
  select t.* into task from warehouse_test_requests k join warehouse_test_prints t on t.id=k.job_id
    where k.request_id=rid for update of t;
  if task.id is not null and task.day<>dt then
    return jsonb_build_object('error','Mã yêu cầu in thử không khớp ngày.');
  end if;
  if action='printTest' and task.id is null then
    if station.token_hash is null then
      return jsonb_build_object('error','Chưa ghép trạm. Vào Máy in kho để kết nối trước khi in thử.');
    end if;
    snapshot := public.tt_stock('stockDay',session_token,jsonb_build_object('day',dt));
    if snapshot ? 'error' then return snapshot; end if;
    if snapshot->>'closed'='true' then
      return jsonb_build_object('error','Ngày này đã chốt. Hãy tải lại sổ.');
    end if;
    if snapshot->>'version' is null or snapshot->>'version' is distinct from payload->>'version' then
      return jsonb_build_object('error','Số liệu vừa thay đổi. Tải lại sổ trước khi in thử.');
    end if;
    select * into task from warehouse_test_prints where day=dt and state in ('queued','printing') for update;
    if task.id is null then
      sheet := warehouse_sheet(dt,snapshot->'rows',payload->'printOrder',true);
      if sheet is null then return jsonb_build_object('error','Chưa có thuốc để in thử.'); end if;
      -- V1.6 has a fixed page title. Use a bold first row and mark every note
      -- column, including on later pages, without editing the stored notes.
      sheet := jsonb_build_array(jsonb_build_object('name','IN THỬ — CHƯA CHỐT NGÀY',
        'actual',null,'ending',null,'note','Không dùng để ký')) || sheet;
      insert into warehouse_test_prints(request_id,day,report) values(rid,dt,sheet) returning * into task;
    end if;
    insert into warehouse_test_requests(request_id,job_id) values(rid,task.id);
  elsif action='printTestCancel' and task.state='queued' then
    update warehouse_test_prints set state='cancelled',report=null where id=task.id returning * into task;
  end if;
  return jsonb_build_object('requestId',coalesce(task.request_id,rid),'state',task.state,
    'paired',station.token_hash is not null,
    'online',coalesce(station.last_seen>now()-interval '60 seconds',false));
end $$;
revoke all on function tt_inventory.ward_test_print(text,text,jsonb)
  from public,anon,authenticated,service_role;

-- Keep the original V1.6 protocol and the official queue's claim/ACK rules.
-- Only this dispatcher is exposed through the security-invoker RPC.
create function tt_inventory.dispatch_warehouse_print(action text,session_token text,payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,tt_inventory,pg_temp as $$
declare
  result jsonb;
  task warehouse_test_prints%rowtype;
  claim uuid;
  wanted text;
begin
  if action in ('printTest','printTestStatus','printTestCancel') then
    if not exists(select from sessions where token_hash=digest_text(session_token) and expires_at>now()) then
      return jsonb_build_object('unauthorized',true,'error','Vui lòng nhập lại mã khoa.');
    end if;
    return ward_test_print(action,session_token,payload);
  end if;

  if action in ('inventoryClaim','inventoryAck','inventoryFail') then
    if session_token is null or session_token !~ '^[0-9a-f]{64}$'
        or not exists(select from warehouse_station where token_hash=digest_text(session_token) for update) then
      return '{"error":"station"}'::jsonb;
    end if;
    select * into task from warehouse_test_prints where id=(payload->>'jobId')::uuid for update;
    if found then
      claim := (payload->>'claimToken')::uuid;
      if claim is null then return '{"error":"claim"}'::jsonb; end if;
      if action='inventoryClaim' then
        if task.state='queued' and task.expires_at<=now() then
          update warehouse_test_prints set state='expired',report=null where id=task.id;
          return '{"skipped":true}'::jsonb;
        elsif task.state='queued' then
          update warehouse_test_prints set state='printing',claim_token=claim where id=task.id;
        elsif task.state<>'printing' or task.claim_token is distinct from claim then
          return '{"skipped":true}'::jsonb;
        elsif task.expires_at<=now() or exists(select from stock_closed_days where day=task.day) then
          -- The first claim reply may have been lost. Do not send the draft to
          -- the PC again after closure/expiry. A spool already in progress uses
          -- inventoryAck instead of making a second claim.
          update warehouse_test_prints set state='attention',report=null where id=task.id;
          return '{"skipped":true}'::jsonb;
        end if;
        return jsonb_build_object('job',jsonb_build_object('id',task.id,'day',task.day,'rows',task.report));
      end if;
      wanted := case when action='inventoryAck' then 'sent' else 'attention' end;
      if task.claim_token is distinct from claim or task.state not in ('printing',wanted) then
        return '{"error":"claim"}'::jsonb;
      end if;
      update warehouse_test_prints set state=wanted,report=null where id=task.id;
      return jsonb_build_object('id',task.id,'state',wanted);
    end if;
  end if;

  result := warehouse_print(action,session_token,payload);
  if result ? 'error' then return result; end if;
  if action in ('printUnpair','inventoryConnect') then
    update warehouse_test_prints set state=case when state='queued' then 'cancelled' else 'attention' end,
      report=null where state in ('queued','printing');
  elsif action='inventoryPoll' and result->'job'='null'::jsonb then
    -- Only return a test if no final sheet is waiting. Polling is read-only
    -- for eligible jobs. A later claim also checks expiry and cancellation.
    update warehouse_test_prints set state='expired',report=null where state='queued' and expires_at<=now();
    return jsonb_build_object('job',(select jsonb_build_object('id',id,'day',day)
      from warehouse_test_prints where state='queued' order by expires_at limit 1));
  end if;
  return result;
end $$;

create or replace function public.tt_warehouse_print(action text,session_token text,payload jsonb)
returns jsonb language sql security invoker set search_path=''
return tt_inventory.dispatch_warehouse_print(action,session_token,payload);
revoke all on function tt_inventory.warehouse_print(text,text,jsonb),
  tt_inventory.dispatch_warehouse_print(text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function tt_inventory.dispatch_warehouse_print(text,text,jsonb) to anon;
