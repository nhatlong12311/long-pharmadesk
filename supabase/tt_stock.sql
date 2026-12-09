create table tt_inventory.stock_entries (
  seq bigint generated always as identity primary key,
  drug text not null references tt_inventory.drugs(id),
  day date not null,
  warehouse numeric not null check(warehouse>=0),
  shelf numeric not null check(shelf>=0),
  moved numeric not null check(moved>=0),
  request_id uuid not null unique
);
create index on tt_inventory.stock_entries(drug,day desc,seq desc);
alter table tt_inventory.stock_entries enable row level security;
revoke all on tt_inventory.stock_entries from public,anon,authenticated,service_role;

create function public.tt_stock(action text, session_token text, payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,tt_inventory as $$
declare
  dt date := (payload->>'day')::date;
  prev stock_entries;
  saved stock_entries;
  wh numeric;
  transfer numeric;
  counted numeric;
  rid uuid;
  drug_id text := payload->>'drug';
begin
  if not exists(select from sessions where token_hash=digest_text(session_token) and expires_at>now()) then
    return jsonb_build_object('unauthorized',true,'error','Vui lòng nhập mã khoa.');
  end if;
  if dt is null then raise exception 'Thiếu ngày ghi.'; end if;
  if action='stockDay' then
    return jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.name,r.code) from
      (select d.id,d.name,d.unit,d.code,s.warehouse,s.shelf,s.day,s.seq
       from drugs d left join lateral (select * from stock_entries e where e.drug=d.id and e.day<=dt order by day desc,seq desc limit 1) s on true
       where d.start<=dt::text) r),'[]'));
  end if;
  if action is distinct from 'stockSave' then raise exception 'Thao tác không hợp lệ.'; end if;
  perform 1 from drugs where id=drug_id and start<=dt::text for update;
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
  transfer := (payload->'numbers'->>'moved')::numeric;
  counted := (payload->'numbers'->>'shelf')::numeric;
  if wh is null or counted is null or transfer is null or transfer>wh then
    raise exception 'Kiểm tra tồn ban đầu, số đếm trên kệ và lượng chuyển ra kệ.';
  end if;
  insert into stock_entries(drug,day,warehouse,shelf,moved,request_id) values(drug_id,dt,wh-transfer,counted,transfer,rid);
  return '{"ok":true}';
end $$;
revoke all on function public.tt_stock(text,text,jsonb) from public,authenticated,service_role;
grant execute on function public.tt_stock(text,text,jsonb) to anon;
