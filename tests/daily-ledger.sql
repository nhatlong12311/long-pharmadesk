-- Exercise the production RPC in an isolated transaction. No ward data is committed.
begin;
do $test$
declare
  token text := gen_random_uuid()::text || gen_random_uuid()::text;
  day_key text := '2198-04-12';
  base jsonb := jsonb_build_object('day',day_key);
  medicine text;
  line jsonb;
  data jsonb;
  rev integer;
  rejected boolean;
begin
  assert (public.tt_daily_ledger('day','',base)->>'unauthorized')::boolean;
  assert not has_table_privilege('anon','tt_inventory.daily_differences','select');
  assert not has_schema_privilege('anon','tt_inventory','usage');
  insert into tt_inventory.sessions values(tt_inventory.digest_text(token), now()+interval '1 minute');
  perform public.tt_daily_ledger('drugs',token,base||jsonb_build_object('items',jsonb_build_array(
    jsonb_build_object('name','TT regression '||token,'unit','viên','scope','shelf'))));
  select id into strict medicine from tt_inventory.drugs where name='TT regression '||token;
  base := base||jsonb_build_object('drug',medicine);
  perform public.tt_daily_ledger('count',token,base||'{"patch":{"opening":100}}');
  perform public.tt_daily_ledger('count',token,base||'{"patch":{"actual":81}}');
  perform public.tt_daily_ledger('count',token,base||'{"patch":{"opening":101}}');
  line := jsonb_build_object('id',medicine,'issued',18);
  perform public.tt_daily_ledger('report',token,base||jsonb_build_object('items',jsonb_build_array(line),'filename','test.csv','revision',0));
  data := public.tt_daily_ledger('day',token,base);
  assert (select (r->>'delta')::numeric=2 from jsonb_array_elements(data->'rows') r where r->>'id'=medicine);
  rev := (data->>'revision')::integer;
  perform public.tt_daily_ledger('count',token,base||'{"patch":{"dutyIssued":3}}');
  perform public.tt_daily_ledger('report',token,base||jsonb_build_object('items',jsonb_build_array(line||'{"returns":1,"issued":25}'),'filename','test.csv','revision',1));
  rejected := false;
  begin
    perform public.tt_daily_ledger('close',token,base||jsonb_build_object('revision',rev));
  exception when raise_exception then rejected := true; end;
  assert rejected;
  perform public.tt_daily_ledger('count',token,base||'{"patch":{"actual":null}}');
  data := public.tt_daily_ledger('day',token,base);
  rejected := false;
  begin
    perform public.tt_daily_ledger('close',token,base||jsonb_build_object('revision',data->'revision'));
  exception when raise_exception then rejected := true; end;
  assert rejected;
  assert exists(select from tt_inventory.counts where day=day_key);
  perform public.tt_daily_ledger('count',token,base||'{"patch":{"actual":81}}');
  data := public.tt_daily_ledger('day',token,base);
  perform public.tt_daily_ledger('close',token,base||jsonb_build_object('revision',data->'revision'));
  -- Retrying a close after losing the response is safe.
  perform public.tt_daily_ledger('close',token,base||jsonb_build_object('revision',data->'revision'));
  assert not exists(select from tt_inventory.counts where day=day_key);
  assert not exists(select from tt_inventory.daily_reports where day=day_key);
  assert (select delta=-1 from tt_inventory.daily_differences where day=day_key::date and drug=medicine);
  data := public.tt_daily_ledger('day',token,base);
  assert (data->>'closed')::boolean and jsonb_array_length(data->'rows')=1;
  assert not ((data->'rows'->0) ?| array['draft','ref','opening','actual','issued','returns']);
  assert public.tt_daily_ledger('history',token,'{"month":"2198-04"}')->'days'->0->>'diff'='1';
  rejected := false;
  begin
    perform public.tt_daily_ledger('count',token,base||'{"patch":{"actual":85}}');
  exception when raise_exception then rejected := true; end;
  assert rejected;
end $test$;
rollback;
