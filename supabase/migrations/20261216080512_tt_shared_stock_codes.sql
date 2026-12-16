-- Display names and STT mappings are shared by ward sessions. The original
-- catalog identifiers still determine the physical count mode.
create table tt_inventory.stock_labels (
  drug text primary key references tt_inventory.drugs(id),
  name text not null check (length(name) between 1 and 150),
  code text not null
);
alter table tt_inventory.stock_labels enable row level security;
revoke all on tt_inventory.stock_labels from public,anon,authenticated,service_role;

create function tt_inventory.stock_catalog(dt date) returns jsonb
language sql stable set search_path=pg_catalog,tt_inventory as $$
  select coalesce(jsonb_object_agg(d.id,jsonb_build_object(
    'name',coalesce(l.name,d.name),'code',coalesce(l.code,d.code)
  )), '{}'::jsonb)
  from drugs d left join stock_labels l on l.drug=d.id
  where d.start<=dt::text and (d.removed_on is null or d.removed_on>dt)
$$;
revoke all on function tt_inventory.stock_catalog(date) from public,anon,authenticated,service_role;

create function tt_inventory.save_stock_labels(dt date, labels jsonb) returns void
language plpgsql set search_path=pg_catalog,tt_inventory as $$
declare
  entry jsonb;
  nm text;
  cd text;
  duplicate_code text;
begin
  if jsonb_typeof(labels) is distinct from 'array' or jsonb_array_length(labels) not between 1 and 10000 then
    raise exception 'Chưa chọn thuốc cần đổi mã.';
  end if;
  if exists(select 1 from jsonb_array_elements(labels) x group by x->>'id' having count(*)>1) then
    raise exception 'Mỗi thuốc chỉ được sửa một lần trong danh sách.';
  end if;
  for entry in select value from jsonb_array_elements(labels) loop
    if not exists(select 1 from drugs where id=entry->>'id' and start<=dt::text and (removed_on is null or removed_on>dt)) then
      raise exception 'Thuốc không có trong danh mục ngày này.';
    end if;
    nm:=btrim(entry->>'name');
    cd:=upper(btrim(entry->>'code'));
    if jsonb_typeof(entry->'name') is distinct from 'string' or length(nm) not between 1 and 150
      or jsonb_typeof(entry->'code') is distinct from 'string' or length(cd)>4096
      or exists(select 1 from unnest(string_to_array(cd,'|')) x where length(btrim(x)) not between 1 and 60 or x ~ '[[:cntrl:]]') then
      raise exception 'Kiểm tra tên thuốc và mã STT. Mỗi mã tối đa 60 ký tự.';
    end if;
    select coalesce(string_agg(btrim(x),' | ' order by n),'') into cd
      from unnest(string_to_array(cd,'|')) with ordinality as codes(x,n);
    insert into stock_labels(drug,name,code) values(entry->>'id',nm,cd)
      on conflict(drug) do update set name=excluded.name,code=excluded.code;
  end loop;
  -- Check the entire resulting catalog, allowing code swaps within one save.
  select upper(btrim(c)) into duplicate_code
  from drugs d left join stock_labels l on l.drug=d.id
  cross join lateral unnest(string_to_array(coalesce(l.code,d.code),'|')) c
  where d.removed_on is null or d.removed_on>dt
  group by 1 having count(*)>1 limit 1;
  if found then raise exception 'Mã STT % bị trùng. Mỗi mã chỉ dùng cho một thuốc.', duplicate_code; end if;
end $$;
revoke all on function tt_inventory.save_stock_labels(date,jsonb) from public,anon,authenticated,service_role;

-- Use the existing ward gate and day lock for shared settings as well as receipts.
create or replace function public.tt_stock(action text,session_token text,payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,tt_inventory as $$
declare
 dt date := (payload->>'day')::date;
 data jsonb;
 entries jsonb;
 stamp text;
 catalog jsonb;
begin
 if not exists(select from sessions where token_hash=digest_text(session_token) and expires_at>now()) then
   return jsonb_build_object('unauthorized',true,'error','Vui lòng nhập mã khoa.');
 end if;
 if dt is null then raise exception 'Thiếu ngày kiểm.'; end if;
 if action in ('stockClose','stockImport','stockReceipt','stockManual','stockRemove','stockSave','stockSettings') then
   perform pg_advisory_xact_lock(72042,1);
 end if;
 select result into data from stock_closed_days where day=dt;
 if found then
   if action in ('stockDay','stockClose') then return data; end if;
   raise exception 'Ngày kiểm đã chốt.';
 end if;
 if action in ('stockImport','stockReceipt','stockManual','stockRemove','stockSave','stockSettings') and exists(select from stock_closed_days where day>dt) then
   raise exception 'Đã có ngày sau được chốt. Không thể sửa tồn trước ngày đó.';
 end if;
 if action='stockSettings' or payload ? 'labels' or payload ? 'catalogVersion' then
   if md5(stock_catalog(dt)::text) is distinct from payload->>'catalogVersion' then
     raise exception 'Tên hoặc mã STT đã đổi. Đóng phiếu và mở lại để kiểm tra.';
   end if;
   if action='stockSettings' or payload ? 'labels' then
     if action='stockSettings' then
       perform save_stock_labels(dt,payload->'labels');
       return '{"ok":true}';
     elsif action in ('stockImport','stockReceipt') and payload->>'source'='report' then
       -- Both the verified mappings and report quantities commit or roll back together.
       perform save_stock_labels(dt,payload->'labels');
     else
       raise exception 'Thao tác không hỗ trợ sửa mã STT.';
     end if;
   end if;
 end if;
 if action not in ('stockDay','stockClose') then
   return tt_inventory.tt_stock(action,session_token,payload);
 end if;
 data:=tt_inventory.tt_stock('stockDay',session_token,payload);
 catalog:=stock_catalog(dt);
 select coalesce(jsonb_agg(r || coalesce(catalog->(r->>'id'),'{}'::jsonb) order by n),'[]'::jsonb)
   into entries from jsonb_array_elements(data->'rows') with ordinality as rows(r,n);
 stamp:=md5(entries::text);
 if action='stockDay' then
   return jsonb_build_object('rows',entries,'closed',false,'version',stamp,'catalogVersion',md5(catalog::text));
 end if;
 if stamp is distinct from payload->>'version' then raise exception 'Số liệu vừa thay đổi. Tải lại trước khi chốt.'; end if;
 select jsonb_agg(r) into entries from jsonb_array_elements(entries) r
 where r->>'day'=dt::text or r->>'incoming' is not null;
 if entries is null then raise exception 'Chưa có số liệu để chốt.'; end if;
 if exists(select from jsonb_array_elements(entries) r where r->>'day' is distinct from dt::text or r->>'ending' is null or r->>'shelf' is null) then
   raise exception 'Cần đủ Tồn thực tế và Tồn cuối trong file cho từng thuốc đã ghi hoặc nhập file.';
 end if;
 data:=jsonb_build_object('closed',true,'rows',entries);
 insert into stock_closed_days values(dt,data);
 return data;
end $$;
revoke all on function public.tt_stock(text,text,jsonb) from public,authenticated,service_role;
grant execute on function public.tt_stock(text,text,jsonb) to anon;

create or replace function public.tt_stock_sync(action text, session_token text, payload jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  result jsonb;
begin
  if action is null or action not in ('stockDay', 'stockSave', 'stockClose', 'stockManual',
                                      'stockImport', 'stockReceipt', 'stockRemove', 'stockSettings') then
    raise exception 'Thao tác không hợp lệ.';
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
