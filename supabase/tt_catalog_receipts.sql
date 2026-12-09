alter table tt_inventory.drugs add column removed_on date;
alter table tt_inventory.drugs drop constraint drugs_label_key_key;
drop index tt_inventory.tt_drugs_code;
create unique index tt_active_label on tt_inventory.drugs(label_key) where removed_on is null;
create unique index tt_active_code on tt_inventory.drugs(lower(code)) where code<>'' and removed_on is null;
alter table tt_inventory.stock_report_lines alter column ending drop not null;

create table tt_inventory.receipt_requests(id uuid primary key);
alter table tt_inventory.receipt_requests enable row level security;
revoke all on tt_inventory.receipt_requests from public,anon,authenticated,service_role;

create or replace function tt_inventory.tt_stock(action text, session_token text, payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,tt_inventory as $$
declare
  dt date := (payload->>'day')::date;
  prev stock_entries;
  saved stock_entries;
  wh numeric;
  transfer numeric;
  counted numeric;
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
      (select d.id,d.name,d.unit,d.code,s.warehouse+unposted_receipts(d.id,s.day,dt) as warehouse,f.incoming,f.ending,s.shelf,s.day,s.seq
       from drugs d left join lateral (select * from stock_entries e where e.drug=d.id and e.day<=dt order by day desc,seq desc limit 1) s on true
       left join stock_report_lines f on f.day=dt and f.drug=d.id
       where d.start<=dt::text and (removed_on is null or removed_on>dt)) r),'[]'));
  end if;
  if action='stockManual' then
    insert into receipt_requests values((payload->>'request_id')::uuid) on conflict do nothing;
    if not found then return '{"ok":true}'; end if;
    perform check_numbers(payload->'numbers',array['amount']);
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
    -- Lock drug rows in a stable order, shared with stockSave. Apply only the receipt difference.
    for adj in
      with fresh as (select * from jsonb_to_recordset(payload->'items') as x(id text,incoming numeric,ending numeric)),
      old as (select o.* from stock_report_lines o join drugs d on d.id=o.drug where o.day=dt and (d.removed_on is null or d.removed_on>dt) and (action='stockImport' or exists(select from fresh f where f.id=o.drug)))
      select coalesce(f.id,o.drug) as id,coalesce(f.incoming,0)-coalesce(o.incoming,0) as change
      from fresh f full join old o on o.drug=f.id order by 1
    loop
      perform 1 from drugs where id=adj.id for update;
      if adj.change<>0 then
        if exists(select from stock_entries where drug=adj.id and day>=dt and warehouse+adj.change<0) then raise exception 'File mới làm tồn kho đã ghi bị âm. Kiểm tra lại số nhập.'; end if;
        update stock_entries set warehouse=warehouse+adj.change where drug=adj.id and day>=dt;
      end if;
    end loop;
    if action='stockImport' then
      delete from stock_report_lines l using drugs d where l.day=dt and d.id=l.drug and (d.removed_on is null or d.removed_on>dt);
    end if;
    insert into stock_report_lines(day,drug,incoming,ending) select dt,id,incoming,ending
      from jsonb_to_recordset(payload->'items') as x(id text,incoming numeric,ending numeric)
      on conflict(day,drug) do update set incoming=excluded.incoming,ending=coalesce(excluded.ending,stock_report_lines.ending);
    return '{"ok":true}';
  end if;
  if action is distinct from 'stockSave' then raise exception 'Thao tác không hợp lệ.'; end if;
  perform 1 from drugs where id=drug_id and start<=dt::text and (removed_on is null or removed_on>dt) for update;
  if not found then raise exception 'Không tìm thấy thuốc.'; end if;
  rid := (payload->>'request_id')::uuid;
  select * into saved from stock_entries where request_id=rid;
  if found then return '{"ok":true}'; end if;
  select * into prev from stock_entries where drug=drug_id order by day desc,seq desc limit 1;
  if prev.day>dt or prev.seq is distinct from (payload->>'seq')::bigint then
    raise exception 'Số tồn đã thay đổi hoặc có lần ghi sau ngày này. Đóng phiếu và tải lại sổ.';
  end if;
  perform check_numbers(payload->'numbers',array['warehouse','moved','shelf']);
  wh := coalesce(prev.warehouse,(payload->'numbers'->>'warehouse')::numeric);
  wh := wh + unposted_receipts(drug_id,prev.day,dt);
  transfer := (payload->'numbers'->>'moved')::numeric;
  counted := (payload->'numbers'->>'shelf')::numeric;
  if wh is null or counted is null or transfer is null or transfer>wh then
    raise exception 'Kiểm tra tồn ban đầu, số đếm trên kệ và lượng chuyển ra kệ.';
  end if;
  insert into stock_entries(drug,day,warehouse,shelf,moved,request_id) values(drug_id,dt,wh-transfer,counted,transfer,rid);
  return '{"ok":true}';
end $$;

create or replace function public.tt_stock(action text,session_token text,payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,tt_inventory as $$
declare
 dt date := (payload->>'day')::date;
 data jsonb;
 entries jsonb;
 stamp text;
begin
 if not exists(select from sessions where token_hash=digest_text(session_token) and expires_at>now()) then
   return jsonb_build_object('unauthorized',true,'error','Vui lòng nhập mã khoa.');
 end if;
 if dt is null then raise exception 'Thiếu ngày kiểm.'; end if;
 if action in ('stockClose','stockImport','stockReceipt','stockManual','stockRemove','stockSave') then
   perform pg_advisory_xact_lock(72042,1);
 end if;
 select result into data from stock_closed_days where day=dt;
 if found then
   if action in ('stockDay','stockClose') then return data; end if;
   raise exception 'Ngày kiểm đã chốt.';
 end if;
 if action in ('stockImport','stockReceipt','stockManual','stockRemove','stockSave') and exists(select from stock_closed_days where day>dt) then
   raise exception 'Đã có ngày sau được chốt. Không thể sửa tồn trước ngày đó.';
 end if;
 if action not in ('stockDay','stockClose') then
   return tt_inventory.tt_stock(action,session_token,payload);
 end if;
 data:=tt_inventory.tt_stock('stockDay',session_token,payload);
 stamp:=md5((data->'rows')::text);
 if action='stockDay' then return data||jsonb_build_object('closed',false,'version',stamp); end if;
 if stamp is distinct from payload->>'version' then raise exception 'Số liệu vừa thay đổi. Tải lại trước khi chốt.'; end if;
 select jsonb_agg(r) into entries from jsonb_array_elements(data->'rows') r
 where r->>'day'=dt::text or r->>'incoming' is not null;
 if entries is null then raise exception 'Chưa có số liệu để chốt.'; end if;
 if exists(select from jsonb_array_elements(entries) r where r->>'day' is distinct from dt::text or r->>'ending' is null or r->>'shelf' is null) then
   raise exception 'Cần đủ số đếm ngoài kệ và Tồn cuối trong file cho từng thuốc đã ghi hoặc nhập file.';
 end if;
 data:=jsonb_build_object('closed',true,'rows',entries);
 insert into stock_closed_days values(dt,data);
 return data;
end $$;
