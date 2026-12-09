-- All business data stays in the ward's existing private schema.
create table tt_inventory.day_state (
  day date primary key,
  revision bigint not null default 0,
  closed boolean not null default false
);
create table tt_inventory.daily_differences (
  day date not null references tt_inventory.day_state(day),
  drug text not null references tt_inventory.drugs(id),
  delta numeric not null,
  primary key (day, drug)
);
alter table tt_inventory.day_state enable row level security;
alter table tt_inventory.daily_differences enable row level security;
revoke all on tt_inventory.day_state, tt_inventory.daily_differences from public, anon, authenticated, service_role;

create function tt_inventory.digest_text(value text) returns text
language sql immutable strict set search_path = '' as $$
  select encode(sha256(convert_to(value,'UTF8')),'hex')
$$;

create function tt_inventory.login(code text) returns jsonb
language plpgsql set search_path = pg_catalog, tt_inventory as $$
declare
  bucket text;
  n integer;
  token text;
  headers jsonb := nullif(current_setting('request.headers',true),'')::jsonb;
begin
  if code is null or length(code) not between 1 and 64 then
    return jsonb_build_object('error','Nhập mã khoa để mở sổ.');
  end if;
  delete from code_attempts where expires_at <= now();
  delete from sessions where expires_at <= now();
  -- Cap attempts both per address and across the single shared ward gate.
  foreach bucket in array array['ward',digest_text('ip:'||coalesce(headers->>'cf-connecting-ip',headers->>'x-real-ip','unknown'))] loop
    insert into code_attempts(ip_hash,attempts,expires_at) values(bucket,1,now()+interval '5 minutes')
    on conflict(ip_hash) do update set attempts=least(code_attempts.attempts+1,1000)
    returning attempts into n;
    if n > (case when bucket='ward' then 200 else 12 end) then
      return jsonb_build_object('error','Đã thử nhiều lần. Vui lòng thử lại sau 5 phút.');
    end if;
  end loop;
  if not exists (select 1 from access_config where id=1 and code_hash in
    (digest_text(trim(code)),digest_text(upper(regexp_replace(trim(code),'[[:space:]-]','','g'))))) then
    return jsonb_build_object('error','Mã khoa chưa đúng.');
  end if;
  token := gen_random_uuid()::text || gen_random_uuid()::text;
  insert into sessions values(digest_text(token),now()+interval '30 days');
  delete from code_attempts where ip_hash=bucket;
  return jsonb_build_object('token',token);
end $$;

-- One row per catalog item. A missing operand is distinct from a confirmed zero.
create function tt_inventory.worksheet(p_day date)
returns table(id text, name text, code text, unit text, scope text, draft jsonb, ref jsonb,
              touched boolean, delta numeric)
language sql stable set search_path = pg_catalog, tt_inventory as $$
  with inputs as (
    select d.*, c.data::jsonb as v, r.lines::jsonb -> d.id as f
    from drugs d
    left join counts c on c.drug=d.id and c.day=p_day::text
    left join daily_reports r on r.day=p_day::text
    where d.start<=p_day::text
  )
  select id,name,code,unit,scope,coalesce(v,'{}'),f,(v is not null or f is not null),
    case when scope='shelf' then (v->>'opening')::numeric - (v->>'actual')::numeric
      + coalesce((f->>'returns')::numeric,0) + coalesce((v->>'dutyIssued')::numeric,0) - (f->>'issued')::numeric
    else (v->>'actual')::numeric - coalesce((f->>'qty')::numeric,(v->>'machine')::numeric) end
  from inputs
$$;

create function tt_inventory.read_day(p_day date) returns jsonb
language plpgsql stable set search_path = pg_catalog, tt_inventory as $$
declare
  state day_state;
  items jsonb;
  report jsonb;
begin
  select * into state from day_state where day=p_day;
  if state.closed then
    select jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'code',d.code,'unit',d.unit,
      'scope',d.scope,'delta',f.delta) order by d.name,d.code) into items
    from daily_differences f join drugs d on d.id=f.drug where f.day=p_day;
  else
    select jsonb_agg(to_jsonb(w) order by w.name,w.code) into items from worksheet(p_day) w;
    select jsonb_build_object('filename',filename,'revision',revision,
      'count',(select count(*) from jsonb_object_keys(lines::jsonb))) into report
      from daily_reports where day=p_day::text;
  end if;
  return jsonb_build_object('closed',coalesce(state.closed,false),'revision',coalesce(state.revision,0),
                             'rows',coalesce(items,'[]'),'report',report);
end $$;

create function tt_inventory.check_numbers(obj jsonb, allowed text[]) returns void
language plpgsql immutable set search_path = pg_catalog as $$
declare
  kv record;
  val numeric;
begin
  if jsonb_typeof(obj) is distinct from 'object' then raise exception 'Dòng số liệu không hợp lệ.'; end if;
  for kv in select * from jsonb_each(obj) loop
    if not kv.key=any(allowed) then raise exception 'Có trường không hợp lệ.'; end if;
    if kv.value='null' then continue; end if;
    if jsonb_typeof(kv.value)<>'number' then raise exception 'Số lượng không hợp lệ.'; end if;
    val := kv.value::text::numeric;
    if val<0 or val>999999999 or val<>round(val,3) then
      raise exception 'Số lượng phải từ 0 đến 999999999 và có tối đa 3 chữ số thập phân.';
    end if;
  end loop;
end $$;

create function tt_inventory.add_drugs(p_day date, items jsonb) returns void
language plpgsql set search_path = pg_catalog, tt_inventory as $$
declare
  item jsonb;
  nm text;
  un text;
  cd text;
begin
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 100 then
    raise exception 'Mỗi lần thêm từ 1 đến 100 thuốc.';
  end if;
  for item in select value from jsonb_array_elements(items) loop
    nm := trim(item->>'name'); un := trim(item->>'unit'); cd := trim(coalesce(item->>'code',''));
    if coalesce(length(nm),0) not between 1 and 150 or coalesce(length(un),0) not between 1 and 32
      or length(cd)>60 or coalesce(item->>'scope','') not in ('shelf','whole') then
      raise exception 'Kiểm tra lại tên, đơn vị và phạm vi của thuốc.';
    end if;
    insert into drugs(id,name,unit,code,scope,start,label_key) values
      (gen_random_uuid()::text,nm,un,cd,item->>'scope',p_day::text,jsonb_build_array(lower(nm),lower(un),lower(cd))::text);
  end loop;
exception when unique_violation then raise exception 'Mã hoặc tên và đơn vị thuốc bị trùng.';
end $$;

create function tt_inventory.patch_count(p_day date, drug_id text, patch jsonb) returns void
language plpgsql set search_path = pg_catalog, tt_inventory as $$
declare
  kind text;
begin
  select scope into strict kind from drugs where id=drug_id and start<=p_day::text;
  perform check_numbers(patch,case when kind='shelf' then array['opening','actual','dutyIssued'] else array['actual','machine'] end);
  if patch='{}' then return; end if;
  -- Only replace fields actually edited on this device.
  insert into counts(drug,day,data) values(drug_id,p_day::text,jsonb_strip_nulls(patch)::text)
  on conflict(drug,day) do update set data=jsonb_strip_nulls(counts.data::jsonb || patch)::text,revision=counts.revision+1;
  delete from counts where drug=drug_id and day=p_day::text and data::jsonb='{}';
exception when no_data_found then raise exception 'Không tìm thấy thuốc trong ngày đang chọn.';
end $$;

create function tt_inventory.import_report(p_day date, payload jsonb) returns void
language plpgsql set search_path = pg_catalog, tt_inventory as $$
declare
  items jsonb := payload->'items';
  fname text := trim(payload->>'filename');
  item jsonb;
  lines jsonb := '{}';
  nums jsonb;
  drug_id text;
  kind text;
  old_rev integer;
begin
  select revision into old_rev from daily_reports where day=p_day::text;
  if coalesce(old_rev,0) is distinct from (payload->>'revision')::int then
    raise exception 'File đã thay đổi. Tải lại và soát file trước khi nhập.';
  end if;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 300
    or coalesce(length(fname),0) not between 1 and 220 then raise exception 'File không hợp lệ (tối đa 300 thuốc).'; end if;
  for item in select value from jsonb_array_elements(items) loop
    drug_id := item->>'id';
    select scope into kind from drugs where id=drug_id and start<=p_day::text;
    if kind is null or lines ? drug_id then raise exception 'Có thuốc trùng hoặc ngoài danh mục.'; end if;
    nums := jsonb_strip_nulls(item - 'id' - 'scope');
    perform check_numbers(nums, array['issued','returns','qty']);
    if kind='shelf' and not nums ? 'issued' then raise exception 'Thiếu số Xuất của thuốc ngoài kệ.'; end if;
    if kind='whole' and not nums ? 'qty' then raise exception 'Thiếu tồn cuối của thuốc toàn kho.'; end if;
    lines := lines || jsonb_build_object(drug_id,case when kind='shelf' then nums - 'qty' else nums - 'issued' - 'returns' end);
  end loop;
  insert into daily_reports(day,filename,imported_at,lines) values(p_day::text,fname,now()::text,lines::text)
    on conflict(day) do update set filename=excluded.filename, imported_at=excluded.imported_at,
      lines=excluded.lines,revision=daily_reports.revision+1;
end $$;

create function tt_inventory.close_day(p_day date) returns void
language plpgsql set search_path = pg_catalog, tt_inventory as $$
begin
  if exists (select 1 from worksheet(p_day) where touched and delta is null) then
    raise exception 'Còn thuốc đã nhập file hoặc đã đếm nhưng thiếu số đối chiếu.';
  end if;
  insert into daily_differences(day,drug,delta)
    select p_day,id,delta from worksheet(p_day) where touched;
  if not found then raise exception 'Chưa có thuốc để chốt.'; end if;
  delete from counts where day=p_day::text;
  delete from daily_reports where day=p_day::text;
  update day_state set closed=true where day=p_day;
end $$;

create function public.tt_daily_ledger(action text, session_token text default '', payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = pg_catalog, tt_inventory as $$
declare
  target date;
  state day_state;
  summary jsonb;
begin
  if action='enter' then return login(payload->>'code'); end if;
  if length(session_token)<>72 or not exists (select 1 from sessions
    where token_hash=digest_text(session_token) and expires_at>now()) then
    return jsonb_build_object('unauthorized',true,'error','Vui lòng nhập mã khoa để mở sổ.');
  end if;
  if action='exit' then
    delete from sessions where token_hash=digest_text(session_token);
    return '{"ok":true}';
  end if;
  if action='history' then
    if coalesce(payload->>'month','') !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise exception 'Tháng không hợp lệ.'; end if;
    target := ((payload->>'month')||'-01')::date;
    select jsonb_agg(to_jsonb(h) order by h.day desc) into summary from
      (select d.day, count(*) as total, count(*) filter(where f.delta=0) as ok, count(*) filter(where f.delta<>0) as diff
       from day_state d join daily_differences f using(day) where d.closed and d.day>=target and d.day<target+interval '1 month'
       group by d.day) h;
    return jsonb_build_object('days',coalesce(summary,'[]'));
  end if;
  if coalesce(payload->>'day','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Ngày kiểm không hợp lệ.'; end if;
  target := (payload->>'day')::date;
  if action='day' then return read_day(target); end if;
  if action not in ('count','drugs','report','close') or action is null then raise exception 'Yêu cầu không hợp lệ.'; end if;
  insert into day_state(day) values(target) on conflict do nothing;
  select * into strict state from day_state where day=target for update;
  if state.closed then
    if action='close' then return '{"ok":true}'; end if;
    raise exception 'Ngày này đã chốt. Số liệu gốc đã được xóa.';
  end if;
  case action
    when 'drugs' then perform add_drugs(target,payload->'items');
    when 'count' then perform patch_count(target,payload->>'drug',payload->'patch');
    when 'report' then perform import_report(target,payload);
    when 'close' then
      if state.revision is distinct from (payload->>'revision')::bigint then
        raise exception 'Sổ vừa được cập nhật ở máy khác. Mở lại ngày để kiểm tra trước khi chốt.';
      end if;
      perform close_day(target);
  end case;
  update day_state set revision=revision+1 where day=target;
  return '{"ok":true}';
end $$;

revoke all on all functions in schema tt_inventory from public, anon, authenticated, service_role;
revoke all on function public.tt_daily_ledger(text,text,jsonb) from public, authenticated, service_role;
grant execute on function public.tt_daily_ledger(text,text,jsonb) to anon;
