create or replace function public.tt_stock_note(action text,session_token text,payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,tt_inventory as $$
declare
  dt date := (payload->>'day')::date;
  item text := payload->>'drug';
  previous text;
begin
  if not exists(select from sessions where token_hash=digest_text(session_token) and expires_at>now()) then
    return jsonb_build_object('unauthorized',true,'error','Vui lòng nhập mã khoa.');
  end if;
  if action='noteList' then
    return coalesce((select jsonb_object_agg(drug,note) from stock_notes where day=dt and note<>''),'{}'::jsonb);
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

-- The ward RPC still validates the session, date, stock revision and quantities.
create or replace function public.tt_stock_sync(action text, session_token text, payload jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  result jsonb;
begin
  if action is null or action not in ('stockDay', 'stockSave', 'stockClose', 'stockManual',
                                      'stockImport', 'stockReceipt', 'stockRemove') then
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
