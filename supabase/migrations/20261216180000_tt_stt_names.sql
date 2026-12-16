-- A warehouse code keeps its own name even when it moves to another display group.
create table tt_inventory.stock_stt_names (
  code text primary key check(length(code) between 1 and 60),
  name text not null check(length(btrim(name)) between 1 and 4096),
  source text not null check(source in ('stock','catalog'))
);
alter table tt_inventory.stock_stt_names enable row level security;
revoke all on tt_inventory.stock_stt_names from public,anon,authenticated,service_role;

create or replace function tt_inventory.stock_catalog(dt date) returns jsonb
language sql stable set search_path=pg_catalog,tt_inventory as $$
  select coalesce(jsonb_object_agg(d.id,jsonb_build_object(
    'original_name',d.name,'drug_name',coalesce(l.drug_name,d.name),
    'name',coalesce(l.name,d.name),'code',coalesce(l.code,d.code)
  ) || coalesce(names.labels,'{}'::jsonb)), '{}'::jsonb)
  from drugs d left join stock_labels l on l.drug=d.id
  left join lateral (
    select jsonb_build_object('stt_names',jsonb_object_agg(s.code,
      jsonb_build_object('name',s.name,'source',s.source))) as labels
    from unnest(string_to_array(coalesce(l.code,d.code),'|')) c
    join stock_stt_names s on s.code=upper(btrim(c))
    having count(*)>0
  ) names on true
  where d.start<=dt::text and (d.removed_on is null or d.removed_on>dt)
$$;
revoke all on function tt_inventory.stock_catalog(date) from public,anon,authenticated,service_role;

-- Keep the catalog lock, duplicate-code checks and report import in the same transaction.
alter function tt_inventory.save_stock_labels(date,jsonb) rename to save_stock_label_fields;
create function tt_inventory.save_stock_labels(dt date,labels jsonb) returns void
language plpgsql set search_path=pg_catalog,tt_inventory as $$
declare
  item record;
begin
  perform save_stock_label_fields(dt,labels);
  for item in
    select e->>'id' as drug, n.key as code, n.value as label
    from jsonb_array_elements(labels) e
    cross join lateral jsonb_each(e->'stt_names') n
  loop
    if jsonb_typeof(item.label->'name') is distinct from 'string'
       or jsonb_typeof(item.label->'source') is distinct from 'string'
       or item.label->>'source' not in ('stock','catalog')
       or length(btrim(item.label->>'name')) not between 1 and 4096
       or not exists (select 1 from stock_labels l where l.drug=item.drug
                      and item.code=any(string_to_array(l.code,' | '))) then
      raise exception 'Kiểm tra lại tên trong kho và mã STT đã chọn.';
    end if;
    insert into stock_stt_names(code,name,source)
    values(item.code,btrim(item.label->>'name'),item.label->>'source')
    on conflict(code) do update set name=excluded.name,source=excluded.source
      where excluded.source='stock' or stock_stt_names.source='catalog';
  end loop;
end $$;
revoke all on function tt_inventory.save_stock_labels(date,jsonb) from public,anon,authenticated,service_role;
