-- Only completion metadata for superseded print jobs. No extra copy of the report.
create table tt_inventory.warehouse_print_history (
  id uuid primary key,
  day date not null references tt_inventory.stock_closed_days(day),
  state text not null check (state in ('sent','attention','cancelled')),
  claim_token uuid
);
alter table tt_inventory.warehouse_print_history enable row level security;
revoke all on tt_inventory.warehouse_print_history from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION tt_inventory.warehouse_print(action text, session_token text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'tt_inventory', 'pg_temp'
AS $function$
declare
  station warehouse_station%rowtype;
  dt date;
  entries jsonb;
  stamp text;
  past warehouse_print_history%rowtype;
  job warehouse_print_jobs%rowtype;
  pairing text;
  wanted text;
  claim uuid;
  secret text := digest_text(session_token);
begin
  if action in ('printStatus','printReprint','printPair','printUnpair','printCancel') then
    if not exists(select from sessions where token_hash=secret and expires_at>now()) then
      return jsonb_build_object('unauthorized',true,'error','Vui lòng nhập lại mã khoa.');
    end if;
    if action in ('printStatus','printReprint') then
      dt := (payload->>'day')::date;
      if action='printReprint' then
        -- As for closing a day, lock the ledger before the station and its job.
        perform pg_advisory_xact_lock(72042,1);
        select * into station from warehouse_station where singleton for update;
        if station.token_hash is null then
          return '{"error":"Chưa kết nối máy in kho."}'::jsonb;
        end if;
        select result->'rows' into entries from stock_closed_days where day=dt;
        if not found then return '{"error":"Chỉ gửi in lại ngày đã chốt."}'::jsonb; end if;
        select * into job from warehouse_print_jobs where day=dt for update;
      else
        select * into station from warehouse_station where singleton;
        select * into job from warehouse_print_jobs where day=dt;
      end if;
      -- Bind the confirmation to the version actually shown. Even if the PC
      -- already printed the new job, a retry with the old version cannot print twice.
      stamp := digest_text(coalesce(job.id::text,'none')||':'||coalesce(job.state,'none')||':'||
                           dt::text||':'||coalesce(station.token_hash,'unpaired'));
      if action='printStatus' then
        return jsonb_build_object('paired',station.token_hash is not null,
          'online',coalesce(station.last_seen>now()-interval '60 seconds',false),'state',job.state)
          || case when payload->'includeVersion'='true'::jsonb
                  then jsonb_build_object('version',stamp) else '{}'::jsonb end;
      end if;
      if job.state in ('queued','printing') then
        return '{"error":"Trạm đang xử lý phiếu này. Không gửi thêm lệnh."}'::jsonb;
      end if;
      if stamp is null or stamp is distinct from payload->>'version' then
        return '{"error":"Lệnh in đã thay đổi. Kiểm tra trạng thái trước khi gửi lại."}'::jsonb;
      end if;
      if job.id is null then
        -- This day was closed without a paired station. Reconstruct only from
        -- the closed snapshot and its notes, never quantities supplied by a client.
        insert into warehouse_print_jobs(day,report)
          values(dt,warehouse_sheet(dt,entries,payload->'printOrder',false));
      else
        insert into warehouse_print_history(id,day,state,claim_token)
          values(job.id,dt,job.state,job.claim_token);
        update warehouse_print_jobs set id=gen_random_uuid(),created_at=now(),
          state='queued',claim_token=null where day=dt;
      end if;
      return '{"state":"queued"}'::jsonb;
    elsif action='printPair' then
      pairing := replace(gen_random_uuid()::text,'-','');
      update warehouse_station set pairing_hash=digest_text(pairing),pairing_expires=now()+interval '10 minutes' where singleton is true;
      return jsonb_build_object('code',pairing);
    elsif action='printUnpair' then
      update warehouse_station set token_hash=null,pairing_hash=null,pairing_expires=null,last_seen=null where singleton is true;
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
      update warehouse_station set last_seen=now() where singleton is true and token_hash=secret;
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
    if not found then
      -- A station may still be retrying an ACK whose reply was lost before
      -- a reprint. Never let that ACK change the replacement job.
      select * into past from warehouse_print_history where id=(payload->>'jobId')::uuid;
      if not found then return '{"error":"job"}'::jsonb; end if;
      if action='inventoryClaim' then return '{"skipped":true}'::jsonb; end if;
      wanted := case when action='inventoryAck' then 'sent' else 'attention' end;
      if past.claim_token is distinct from claim or past.state<>wanted then
        return '{"error":"claim"}'::jsonb;
      end if;
      return jsonb_build_object('id',past.id,'state',past.state);
    end if;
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
end $function$;
revoke all on function tt_inventory.warehouse_print(text,text,jsonb) from public,anon,authenticated,service_role;
