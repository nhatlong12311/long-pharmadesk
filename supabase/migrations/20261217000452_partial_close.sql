CREATE OR REPLACE FUNCTION public.tt_stock(action text, session_token text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'tt_inventory'
AS $function$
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
 if jsonb_array_length(entries)=0 then raise exception 'Chưa có thuốc để chốt.'; end if;
 -- Retain every drug, without reusing a count from a previous day.
 select jsonb_agg(case when r->>'day'=dt::text then r
   else r || '{"shelf":null}'::jsonb end order by n)
 into entries from jsonb_array_elements(entries) with ordinality as rows(r,n);
 data:=jsonb_build_object('closed',true,'rows',entries);
 insert into stock_closed_days values(dt,data);
 return data;
end $function$
;
