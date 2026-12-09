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
  if result ? 'error' or action = 'stockClose' then return result; end if;
  if action = 'stockDay' then
    if result->>'version' = payload->>'knownVersion' then
      return '{"unchanged":true}'::jsonb;
    end if;
    return result;
  end if;
  return public.tt_stock('stockDay', session_token, jsonb_build_object('day', payload->'day'));
end $$;
revoke all on function public.tt_stock_sync(text,text,jsonb) from public, authenticated, service_role;
grant execute on function public.tt_stock_sync(text,text,jsonb) to anon;
