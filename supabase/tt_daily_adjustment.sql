alter table tt_inventory.stock_entries add column adjustment numeric;

-- The first balance includes that day's receipts, including later receipt corrections.
create function tt_inventory.stock_opening(item text, dt date) returns numeric
language sql stable set search_path=pg_catalog,tt_inventory as $$
  select warehouse-coalesce(adjustment,-moved) from stock_entries
  where drug=item and day=dt order by seq limit 1
$$;
revoke all on function tt_inventory.stock_opening(text,date) from public,anon,authenticated,service_role;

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
      (select d.id,d.name,d.unit,d.code,s.warehouse+unposted_receipts(d.id,s.day,dt) as warehouse, case when s.day=dt then s.warehouse-stock_opening(d.id,dt) else 0 end as adjustment,f.incoming,f.ending,s.shelf,s.day,s.seq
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

