-- One shared ledger, one paired warehouse station. No historical backfill.
create table tt_inventory.warehouse_station (
  singleton boolean primary key default true check (singleton),
  token_hash text,
  pairing_hash text,
  pairing_expires timestamptz,
  last_seen timestamptz
);
insert into tt_inventory.warehouse_station default values;

create table tt_inventory.warehouse_print_jobs (
  day date primary key references tt_inventory.stock_closed_days(day),
  id uuid unique not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  state text not null default 'queued' check (state in ('queued','printing','sent','attention','cancelled')),
  claim_token uuid,
  report jsonb not null
);
create index warehouse_print_waiting on tt_inventory.warehouse_print_jobs(created_at) where state='queued';
alter table tt_inventory.warehouse_station enable row level security;
alter table tt_inventory.warehouse_print_jobs enable row level security;
revoke all on tt_inventory.warehouse_station, tt_inventory.warehouse_print_jobs
  from public, anon, authenticated, service_role;

-- The client may request a display order, never supply printable values. Snapshot
-- the four columns before releasing the same lock that protects counts and notes.
create function tt_inventory.queue_warehouse_print() returns trigger
language plpgsql set search_path = pg_catalog, tt_inventory, pg_temp as $$
declare
  requested jsonb := nullif(current_setting('tt.print_order',true),'')::jsonb;
begin
  if not exists(select from warehouse_station where token_hash is not null for share) then
    return new;
  end if;
  with requested_order as (
    select drug, min(pos) as rank from jsonb_array_elements_text(
      case when jsonb_typeof(requested)='array' then requested else '[]'::jsonb end
    ) with ordinality as ids(drug,pos) group by drug
  )
  insert into warehouse_print_jobs(day,report)
  select new.day,jsonb_agg(jsonb_build_object(
      'name',r->>'name',
      'actual',round((r->>'shelf')::numeric + case when (r->>'total_only')::boolean
        then coalesce((r->>'warehouse')::numeric,0) else (r->>'warehouse')::numeric end,3),
      'ending',(r->>'ending')::numeric,
      'note',coalesce(n.note,'')
    ) order by o.rank nulls last, seq)
  from jsonb_array_elements(new.result->'rows') with ordinality as items(r,seq)
  left join requested_order o on o.drug=r->>'id'
  left join stock_notes n on n.day=new.day and n.drug=r->>'id';
  return new;
end $$;
revoke all on function tt_inventory.queue_warehouse_print() from public,anon,authenticated,service_role;
create trigger tt_queue_warehouse_print after insert on tt_inventory.stock_closed_days
  for each row execute function tt_inventory.queue_warehouse_print();

-- Carry only the closing tab's template order into the INSERT trigger. This
-- setting is transaction-local. All close validation stays in public.tt_stock.
create or replace function public.tt_stock_sync(action text, session_token text, payload jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  result jsonb;
begin
  if action is null or action not in ('stockDay', 'stockSave', 'stockClose', 'stockManual',
                                      'stockImport', 'stockReceipt', 'stockRemove', 'stockSettings') then
    raise exception 'Thao tác không hợp lệ.';
  end if;
  if action='stockClose' then
    perform set_config('tt.print_order',coalesce((payload->'printOrder')::text,''),true);
  end if;
  result := public.tt_stock(action, session_token, payload);
  if result ? 'error' then return result; end if;
  if action = 'stockDay' then
    if result->>'version' = payload->>'knownVersion' then
      result := '{"unchanged":true}'::jsonb;
    end if;
  elsif action <> 'stockClose' then
    result := public.tt_stock('stockDay', session_token, jsonb_build_object('day', payload->'day'));
  end if;
  if payload->'includeNotes' = 'true'::jsonb then
    result := result || jsonb_build_object('notes',public.tt_stock_note('noteList',session_token,payload));
  end if;
  return result;
end $$;
revoke all on function public.tt_stock_sync(text,text,jsonb) from public, authenticated, service_role;
grant execute on function public.tt_stock_sync(text,text,jsonb) to anon;

-- A ward session can pair/revoke, check state and cancel a waiting job. The
-- separate station secret is generated on Windows, is never a ward session and
-- can only fetch new jobs and acknowledge its own claims.
create function tt_inventory.warehouse_print(action text,session_token text,payload jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, tt_inventory, pg_temp as $$
declare
  station warehouse_station%rowtype;
  job warehouse_print_jobs%rowtype;
  pairing text;
  wanted text;
  claim uuid;
  secret text := digest_text(session_token);
begin
  if action in ('printStatus','printPair','printUnpair','printCancel') then
    if not exists(select from sessions where token_hash=secret and expires_at>now()) then
      return jsonb_build_object('unauthorized',true,'error','Vui lòng nhập lại mã khoa.');
    end if;
    if action='printStatus' then
      select * into station from warehouse_station;
      return jsonb_build_object('paired',station.token_hash is not null,
        'online',coalesce(station.last_seen>now()-interval '60 seconds',false),
        'state',(select state from warehouse_print_jobs where day=(payload->>'day')::date));
    elsif action='printPair' then
      pairing := replace(gen_random_uuid()::text,'-','');
      update warehouse_station set pairing_hash=digest_text(pairing),pairing_expires=now()+interval '10 minutes';
      return jsonb_build_object('code',pairing);
    elsif action='printUnpair' then
      update warehouse_station set token_hash=null,pairing_hash=null,pairing_expires=null,last_seen=null;
      update warehouse_print_jobs set state=case when state='queued' then 'cancelled' else 'attention' end
        where state in ('queued','printing');
      return '{"paired":false}'::jsonb;
    end if;
    update warehouse_print_jobs set state='cancelled' where day=(payload->>'day')::date and state='queued';
    if not found then return jsonb_build_object('error','Không thể hủy. Hãy kiểm tra trạng thái in ở kho.'); end if;
    return '{"state":"cancelled"}'::jsonb;
  end if;

  if session_token is null or session_token !~ '^[0-9a-f]{64}$' then
    return '{"error":"station"}'::jsonb;
  end if;
  if action='inventoryConnect' then
    update warehouse_station set token_hash=secret,pairing_hash=null,pairing_expires=null,last_seen=null
      where pairing_hash=digest_text(payload->>'code') and pairing_expires>now();
    if not found then return '{"error":"pairing"}'::jsonb; end if;
    -- Never hand an uncertain print to a replacement PC.
    update warehouse_print_jobs set state='attention' where state='printing';
    return '{"paired":true}'::jsonb;
  end if;

  select * into station from warehouse_station where token_hash=secret for update;
  if not found then return '{"error":"station"}'::jsonb; end if;
  if action='inventoryPoll' then
    if station.last_seen is null or station.last_seen<now()-interval '20 seconds' then
      update warehouse_station set last_seen=now();
    end if;
    -- Discovery changes no job state. The PC saves a random claim token to
    -- disk before claiming, so even a lost response can be recovered safely.
    return jsonb_build_object('job',(select jsonb_build_object('id',id,'day',day)
      from warehouse_print_jobs where state='queued' order by created_at,day limit 1));
  end if;
  if action in ('inventoryClaim','inventoryAck','inventoryFail') then
    claim := (payload->>'claimToken')::uuid;
    if claim is null then return '{"error":"claim"}'::jsonb; end if;
    select * into job from warehouse_print_jobs where id=(payload->>'jobId')::uuid for update;
    if not found then return '{"error":"job"}'::jsonb; end if;
    if action='inventoryClaim' then
      if job.state='queued' then
        update warehouse_print_jobs set state='printing',claim_token=claim where id=job.id;
      elsif job.state<>'printing' or job.claim_token is distinct from claim then
        return '{"skipped":true}'::jsonb;
      end if;
      return jsonb_build_object('job',jsonb_build_object('id',job.id,'day',job.day,'rows',job.report));
    end if;
    wanted := case when action='inventoryAck' then 'sent' else 'attention' end;
    if job.claim_token is distinct from claim or job.state not in ('printing',wanted) then
      return '{"error":"claim"}'::jsonb;
    end if;
    update warehouse_print_jobs set state=wanted where id=job.id;
    return jsonb_build_object('id',job.id,'state',wanted);
  end if;
  return '{"error":"action"}'::jsonb;
end $$;

-- Bind the qualified implementation at creation without granting schema usage
-- or direct table access to the public client.
create function public.tt_warehouse_print(action text,session_token text,payload jsonb)
returns jsonb language sql security invoker set search_path=''
return tt_inventory.warehouse_print(action,session_token,payload);
revoke all on function tt_inventory.warehouse_print(text,text,jsonb),
  public.tt_warehouse_print(text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function tt_inventory.warehouse_print(text,text,jsonb),
  public.tt_warehouse_print(text,text,jsonb) to anon;
