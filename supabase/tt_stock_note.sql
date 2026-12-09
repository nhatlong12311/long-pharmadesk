create table tt_inventory.stock_notes (
  day date not null,
  drug text not null references tt_inventory.drugs(id),
  note text not null check (length(note)<=2000),
  primary key(day,drug)
);
alter table tt_inventory.stock_notes enable row level security;
revoke all on tt_inventory.stock_notes from public, anon, authenticated, service_role;

create function public.tt_stock_note(action text,session_token text,payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,tt_inventory as $$
declare
  dt date := (payload->>'day')::date;
  item text := payload->>'drug';
  previous text;
begin
  if not exists(select from sessions where token_hash=digest_text(session_token) and expires_at>now()) then
    return jsonb_build_object('unauthorized',true,'error','Vui lòng nhập mã khoa.');
  end if;
  if action='noteSave' then
    perform pg_advisory_xact_lock(72042,1);
    if exists(select from stock_closed_days where day>=dt) then raise exception 'Ngày này đã khóa.'; end if;
    if not exists(select from drugs where id=item and start<=dt::text and (removed_on is null or removed_on>dt)) then raise exception 'Thuốc không có trong ngày này.'; end if;
  elsif action is distinct from 'noteRead' then raise exception 'Thao tác không hợp lệ.';
  end if;
  select note into previous from stock_notes where day=dt and drug=item;
  if action='noteSave' then
    if previous is distinct from (payload->>'previous') then raise exception 'Ghi chú đã thay đổi. Hãy mở lại.'; end if;
    insert into stock_notes values(dt,item,payload->>'note') on conflict(day,drug) do update set note=excluded.note;
    previous:=payload->>'note';
  end if;
  return jsonb_build_object('note',previous);
end $$;
revoke all on function public.tt_stock_note(text,text,jsonb) from public,authenticated,service_role;
grant execute on function public.tt_stock_note(text,text,jsonb) to anon;
