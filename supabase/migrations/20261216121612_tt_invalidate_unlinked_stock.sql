-- STT mappings apply to the shared catalog. Keep the imported numbers for
-- audit, but stop comparing an old aggregate once its set of STTs changes.
select pg_advisory_xact_lock(72042,1);
alter table tt_inventory.stock_report_lines
  add column report_stale boolean not null default false;

create function tt_inventory.stock_code_set(codes text) returns text[]
language sql immutable set search_path=pg_catalog as $$
  select array(select distinct upper(btrim(c)) from unnest(string_to_array(codes,'|')) c
               where btrim(c)<>'' order by 1)
$$;
revoke all on function tt_inventory.stock_code_set(text) from public,anon,authenticated,service_role;

create function tt_inventory.invalidate_stock_report() returns trigger
language plpgsql set search_path=pg_catalog,tt_inventory as $$
declare
  previous_codes text;
begin
  if tg_op='INSERT' then
    select code into strict previous_codes from drugs where id=new.drug;
  else
    previous_codes:=old.code;
  end if;
  if stock_code_set(previous_codes) is distinct from stock_code_set(new.code) then
    update stock_report_lines set report_stale=true
      where drug=new.drug and not report_stale and ending is not null
        and day>coalesce((select max(day) from stock_closed_days),'-infinity'::date);
  end if;
  return new;
end $$;
revoke all on function tt_inventory.invalidate_stock_report() from public,anon,authenticated,service_role;
create trigger invalidate_stock_report after insert or update of code on tt_inventory.stock_labels
  for each row execute function tt_inventory.invalidate_stock_report();

-- Reimport may yield exactly the same number. Only a write to ending, never a
-- manual receipt or a count, can confirm the source for the new mapping.
create function tt_inventory.refresh_stock_report() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  new.report_stale:=false;
  return new;
end $$;
revoke all on function tt_inventory.refresh_stock_report() from public,anon,authenticated,service_role;
create trigger refresh_stock_report before update of ending on tt_inventory.stock_report_lines
  for each row when (old.report_stale) execute function tt_inventory.refresh_stock_report();

-- Repair already detached rows only. A drug originally added without a code
-- can still have a valid name-based import. No quantity or snapshot is changed.
update tt_inventory.stock_report_lines f set report_stale=true
from tt_inventory.drugs d join tt_inventory.stock_labels l on l.drug=d.id
where f.drug=d.id and d.removed_on is null and btrim(d.code)<>'' and l.code=''
  and f.ending is not null
  and f.day>coalesce((select max(day) from tt_inventory.stock_closed_days),'-infinity'::date);

-- The private stock reader feeds both the daily view and the version checked
-- on close. Ignore stale report-only rows for close eligibility. Preserve
-- confirmed receipts and the legacy guard for receipts of unknown origin.
create or replace function tt_inventory.tt_stock(action text, session_token text, payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,tt_inventory as $$
declare
  dt date := (payload->>'day')::date;
  prev stock_entries;
  saved stock_entries;
  wh numeric;
  transfer numeric;
  adjustment_value numeric;
  counted numeric;
  total_only boolean;
  rid uuid;
  entry jsonb;
  adj record;
  drug_id text := payload->>'drug';
begin
  if not exists(select from sessions where token_hash=digest_text(session_token) and expires_at>now()) then
    return jsonb_build_object('unauthorized',true,'error','Vui lòng nhập mã khoa.');
  end if;
  if dt is null then raise exception 'Thiếu ngày ghi.'; end if;
  if action='stockDay' then
    return jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.name,r.code) from
      (select d.id,d.name,d.unit,d.code,mode.total_only,
        case when mode.total_only then s.warehouse else s.warehouse+unposted_receipts(d.id,s.day,dt) end as warehouse,
        case when not mode.total_only and s.day=dt then s.warehouse-stock_opening(d.id,dt) else 0 end as adjustment,
        case when f.report_stale and f.incoming=0 then null else f.incoming end as incoming,
        case when not f.report_stale then f.file_incoming end as file_incoming,
        (f.main_confirmed or f.incoming=0 or f.ending is null) as main_known,
        case when not f.report_stale and (f.main_confirmed or f.incoming=0 or f.ending is null)
             then f.file_incoming-f.incoming end as returned,
        case when not f.report_stale then f.ending end as ending,
        coalesce(f.report_stale,false) as report_stale,s.shelf,s.day,s.seq
       from drugs d
       cross join lateral (select stock_total_only(d.code,d.name) as total_only) mode
       left join lateral (select * from stock_entries e where e.drug=d.id and e.day<=dt order by day desc,seq desc limit 1) s on true
       left join stock_report_lines f on f.day=dt and f.drug=d.id
       where d.start<=dt::text and (removed_on is null or removed_on>dt)) r),'[]'));
  end if;
  if action='stockManual' then
    insert into receipt_requests values((payload->>'request_id')::uuid) on conflict do nothing;
    if not found then return '{"ok":true}'; end if;
    perform check_numbers(payload->'numbers',array['amount']);
    if exists(select from stock_report_lines where day=dt and drug=drug_id and not main_confirmed and ending is not null and incoming>0) then
      raise exception 'Số nhập cũ chưa tách nguồn. Nhập tổng kho chính bằng file trước khi ghi thêm.';
    end if;
    select coalesce(sum(incoming),0)+(payload->'numbers'->>'amount')::numeric into transfer from stock_report_lines where day=dt and drug=drug_id;
    payload:=jsonb_build_object('day',dt,'items',jsonb_build_array(jsonb_build_object('id',drug_id,'incoming',transfer)));
    action:='stockReceipt';
  end if;
  if action='stockRemove' then
    if exists(select from stock_entries where drug=drug_id and day>dt) or exists(select from stock_report_lines where drug=drug_id and day>dt) then
      raise exception 'Thuốc có dữ liệu sau ngày đang chọn. Hãy chọn ngày mới nhất để xóa.';
    end if;
    update drugs set removed_on=dt where id=drug_id and start<=dt::text and removed_on is null;
    if not found then raise exception 'Thuốc không còn trong danh mục.'; end if;
    return '{"ok":true}';
  end if;
  if action in ('stockImport','stockReceipt') then
    if jsonb_typeof(payload->'items') is distinct from 'array' or jsonb_array_length(payload->'items') not between 1 and 10000 then raise exception 'File không hợp lệ.'; end if;
    perform pg_advisory_xact_lock(72041,dt-date '2000-01-01');
    for entry in select value from jsonb_array_elements(payload->'items') loop
      perform check_numbers(entry-'id',array['incoming','ending']);
      if entry->>'incoming' is null or (action='stockImport' and entry->>'ending' is null) or not exists(select from drugs where id=entry->>'id' and start<=dt::text and (removed_on is null or removed_on>dt)) then raise exception 'Thiếu thuốc hoặc số liệu.'; end if;
    end loop;
    -- New clients identify their source. Older stock reports carry an ending balance.
    if action='stockImport' or payload->>'source'='report' or
      (not (payload ? 'source') and exists(select from jsonb_array_elements(payload->'items') x where x->>'ending' is not null)) then
      if exists(select from jsonb_array_elements(payload->'items') x where x->>'ending' is null) then
        raise exception 'File tồn kho thiếu Tồn cuối.';
      end if;
      if action='stockImport' then
        update stock_report_lines l set ending=null,file_incoming=null
          where l.day=dt and l.main_confirmed and exists(select from drugs d where d.id=l.drug and (d.removed_on is null or d.removed_on>dt)) and not exists(select from jsonb_array_elements(payload->'items') x where x->>'id'=l.drug);
        delete from stock_report_lines where day=dt and main_confirmed and incoming=0 and ending is null;
      end if;
      insert into stock_report_lines(day,drug,incoming,ending,file_incoming,main_confirmed)
        select dt,id,0,ending,incoming,true from jsonb_to_recordset(payload->'items') as x(id text,incoming numeric,ending numeric)
        on conflict(day,drug) do update set file_incoming=excluded.file_incoming,ending=excluded.ending,
        main_confirmed=stock_report_lines.main_confirmed or stock_report_lines.incoming=0 or stock_report_lines.ending is null;
    else
      for adj in
        select x.id,x.incoming-coalesce(l.incoming,0) as change from jsonb_to_recordset(payload->'items') x(id text,incoming numeric)
        left join stock_report_lines l on l.drug=x.id and l.day=dt order by x.id
      loop
        -- Receipts still feed reconciliation, never a direct physical count.
        select stock_total_only(code,name) into strict total_only from drugs where id=adj.id for update;
        if adj.change<>0 and not total_only then
          if exists(select from stock_entries where drug=adj.id and day>=dt and warehouse+adj.change<0) then
            raise exception 'Điều chỉnh nguồn nhập làm tồn trong nhà âm.';
          end if;
          update stock_entries set warehouse=warehouse+adj.change where drug=adj.id and day>=dt;
        end if;
      end loop;
      insert into stock_report_lines(day,drug,incoming,main_confirmed)
        select dt,id,incoming,true from jsonb_to_recordset(payload->'items') as x(id text,incoming numeric)
        on conflict(day,drug) do update set incoming=excluded.incoming,main_confirmed=true;
    end if;
    return '{"ok":true}';
  end if;
  if action is distinct from 'stockSave' then raise exception 'Thao tác không hợp lệ.'; end if;
  select stock_total_only(code,name) into total_only from drugs where id=drug_id and start<=dt::text and (removed_on is null or removed_on>dt) for update;
  if not found then raise exception 'Không tìm thấy thuốc.'; end if;
  rid := (payload->>'request_id')::uuid;
  select * into saved from stock_entries where request_id=rid;
  if found then return '{"ok":true}'; end if;
  select * into prev from stock_entries where drug=drug_id order by day desc,seq desc limit 1;
  if prev.day>dt or prev.seq is distinct from (payload->>'seq')::bigint then
    raise exception 'Số tồn đã thay đổi hoặc có lần ghi sau ngày này. Đóng phiếu và tải lại sổ.';
  end if;
  if total_only then
    if not (payload->'numbers' ? 'total') or payload ? 'adjustment' then
      raise exception 'Thuốc này chỉ nhập Tồn thực tế. Tải lại sổ để cập nhật.';
    end if;
    perform check_numbers(payload->'numbers',array['total']);
    counted := (payload->'numbers'->>'total')::numeric;
    if counted is null then raise exception 'Cần nhập Tồn thực tế.'; end if;
    wh := 0;
    transfer := 0;
    adjustment_value := 0;
  else
    perform check_numbers(payload->'numbers',array['warehouse','moved','shelf']);
    wh := coalesce(prev.warehouse,(payload->'numbers'->>'warehouse')::numeric);
    wh := wh + unposted_receipts(drug_id,prev.day,dt);
    if payload ? 'adjustment' then
      if jsonb_typeof(payload->'adjustment') is distinct from 'number' then raise exception 'Điều chỉnh không hợp lệ.'; end if;
      adjustment_value := (payload->>'adjustment')::numeric;
      perform check_numbers(jsonb_build_object('amount',abs(adjustment_value)),array['amount']);
      wh := coalesce(stock_opening(drug_id,dt),wh);
      transfer := -adjustment_value;
    else
      transfer := (payload->'numbers'->>'moved')::numeric;
    end if;
    counted := (payload->'numbers'->>'shelf')::numeric;
    if wh is null or counted is null or transfer is null or transfer>wh then
      raise exception 'Kiểm tra tồn ban đầu, số đếm trên kệ và lượng chuyển ra kệ.';
    end if;
  end if;
  insert into stock_entries(drug,day,warehouse,shelf,moved,request_id,adjustment) values(drug_id,dt,wh-transfer,counted,greatest(0,transfer),rid,adjustment_value);
  if payload ? 'ending' then
    perform check_numbers(jsonb_build_object('ending',payload->'ending'),array['ending']);
    if payload->>'ending' is null then raise exception 'Tồn máy không hợp lệ.'; end if;
    insert into stock_report_lines(day,drug,incoming,ending)
      values(dt,drug_id,0,(payload->>'ending')::numeric)
      on conflict(day,drug) do update set ending=excluded.ending;
  end if;
  return '{"ok":true}';
end $$;
revoke all on function tt_inventory.tt_stock(text,text,jsonb) from public,anon,authenticated,service_role;
