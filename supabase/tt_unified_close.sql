create table tt_inventory.stock_closed_days(day date primary key, result jsonb not null);
alter table tt_inventory.stock_closed_days enable row level security;
revoke all on tt_inventory.stock_closed_days from public,anon,authenticated,service_role;
alter function public.tt_stock(text,text,jsonb) set schema tt_inventory;
revoke all on function tt_inventory.tt_stock(text,text,jsonb) from public,anon,authenticated,service_role;

create function public.tt_stock(action text,session_token text,payload jsonb)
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
 if action in ('stockClose','stockImport','stockSave') then
   perform pg_advisory_xact_lock(72042,1);
 end if;
 select result into data from stock_closed_days where day=dt;
 if found then
   if action in ('stockDay','stockClose') then return data; end if;
   raise exception 'Ngày kiểm đã chốt.';
 end if;
 if action in ('stockImport','stockSave') and exists(select from stock_closed_days where day>dt) then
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
 where r->>'day'=dt::text or r->>'ending' is not null;
 if entries is null then raise exception 'Chưa có số liệu để chốt.'; end if;
 if exists(select from jsonb_array_elements(entries) r where r->>'day' is distinct from dt::text or r->>'ending' is null or r->>'shelf' is null) then
   raise exception 'Cần đủ số đếm ngoài kệ và Tồn cuối trong file cho từng thuốc đã ghi hoặc nhập file.';
 end if;
 data:=jsonb_build_object('closed',true,'rows',entries);
 insert into stock_closed_days values(dt,data);
 return data;
end $$;
revoke all on function public.tt_stock(text,text,jsonb) from public,authenticated,service_role;
grant execute on function public.tt_stock(text,text,jsonb) to anon;
