alter table tt_inventory.stock_labels add column drug_name text check(length(drug_name) between 1 and 150);

create or replace function tt_inventory.stock_catalog(dt date) returns jsonb
language sql stable set search_path=pg_catalog,tt_inventory as $$
  select coalesce(jsonb_object_agg(d.id,jsonb_build_object(
    'drug_name',coalesce(l.drug_name,d.name),'name',coalesce(l.name,d.name),'code',coalesce(l.code,d.code)
  )), '{}'::jsonb)
  from drugs d left join stock_labels l on l.drug=d.id
  where d.start<=dt::text and (d.removed_on is null or d.removed_on>dt)
$$;
revoke all on function tt_inventory.stock_catalog(date) from public,anon,authenticated,service_role;

create or replace function tt_inventory.save_stock_labels(dt date, labels jsonb) returns void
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
    if entry ? 'drug_name' and (jsonb_typeof(entry->'drug_name') is distinct from 'string'
       or length(btrim(entry->>'drug_name')) not between 1 and 150) then
      raise exception 'Tên thuốc cần từ 1 đến 150 ký tự.';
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
    insert into stock_labels(drug,name,code,drug_name) values(entry->>'id',nm,cd,btrim(entry->>'drug_name'))
      on conflict(drug) do update set name=excluded.name,code=excluded.code,
        drug_name=coalesce(excluded.drug_name,stock_labels.drug_name);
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
