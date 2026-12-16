-- Run against an isolated database with the Sổ TT migrations applied.
begin;
do $test$
declare
  token text := gen_random_uuid()::text;
  dt date := date '2198-04-12';
  base jsonb := jsonb_build_object('day',dt);
  item text;
  legacy text;
  request jsonb;
  data jsonb;
  line jsonb;
  bad jsonb;
  n integer;
begin
  insert into tt_inventory.sessions values(tt_inventory.digest_text(token),now()+interval '1 minute');
  perform tt_inventory.add_drugs(dt-1,'[
    {"name":"Test by code","code":"TEST | q139.2009","unit":"Viên","scope":"shelf"},
    {"name":"FLEXBUMIN","unit":"Túi","scope":"shelf"},
    {"name":"Diazepam 50mg","code":"Q139.20090","unit":"Viên","scope":"shelf"}
  ]');
  select id into strict item from tt_inventory.drugs where name='Test by code';
  select id into strict legacy from tt_inventory.drugs where name='FLEXBUMIN';
  insert into tt_inventory.stock_entries(drug,day,warehouse,shelf,moved,request_id)
    values(legacy,dt-1,8,3,0,gen_random_uuid());

  -- Exact code and exact name work independently. A similar strength/code stays split.
  data := public.tt_stock_sync('stockDay',token,base);
  assert data->'rows' @> '[{"name":"Test by code","total_only":true},
    {"name":"FLEXBUMIN","total_only":true},{"name":"Diazepam 50mg","total_only":false}]';
  base := base||jsonb_build_object('drug',item);
  for bad in select value from jsonb_array_elements('[
    {"numbers":{"shelf":2,"warehouse":3},"adjustment":0},
    {"numbers":{"total":1,"shelf":1}},{"numbers":{"total":1},"adjustment":1},
    {"numbers":{}},{"numbers":{"total":null}},{"numbers":{"total":"1"}},
    {"numbers":{"total":-1}},{"numbers":{"total":0.0001}},{"numbers":{"total":1000000000}}
  ]') loop
    begin
      perform public.tt_stock_sync('stockSave',token,base||bad||jsonb_build_object('request_id',gen_random_uuid()));
      assert false, 'Invalid count accepted: '||bad;
    exception when raise_exception then null;
    end;
  end loop;

  -- Receipt before first count, repeated save, and two corrections after counting.
  perform public.tt_stock_sync('stockManual',token,base||jsonb_build_object('request_id',gen_random_uuid(),
    'numbers',jsonb_build_object('amount',4)));
  request := base||jsonb_build_object('request_id',gen_random_uuid(),'numbers',jsonb_build_object('total',12.125));
  perform public.tt_stock_sync('stockSave',token,request);
  data := public.tt_stock_sync('stockSave',token,request);
  assert (select count(*)=1 from tt_inventory.stock_entries where drug=item);
  foreach n in array array[7,2] loop
    data := public.tt_stock_sync('stockReceipt',token,base||jsonb_build_object('source','main',
      'items',jsonb_build_array(jsonb_build_object('id',item,'incoming',n))));
    select value into strict line from jsonb_array_elements(data->'rows') where value->>'id'=item;
    assert line @> '{"shelf":12.125,"warehouse":0}' and (line->>'incoming')::numeric=n;
  end loop;

  -- A zero recount replaces the previous number and has its own sequence.
  request := base||jsonb_build_object('seq',line->'seq','request_id',gen_random_uuid(),'numbers',jsonb_build_object('total',0));
  data := public.tt_stock_sync('stockSave',token,request);
  assert data->'rows' @> '[{"name":"Test by code","shelf":0,"warehouse":0}]';
  begin
    perform public.tt_stock_sync('stockSave',token,request||jsonb_build_object('request_id',gen_random_uuid()));
    assert false, 'Stale sequence accepted';
  exception when raise_exception then null;
  end;

  -- The previous split count is dated, never carried into today's total.
  select value into strict line from jsonb_array_elements(data->'rows') where value->>'id'=legacy;
  assert (line->>'day')::date=dt-1;
  perform public.tt_stock_sync('stockSave',token,jsonb_build_object('day',dt,'drug',legacy,'seq',line->'seq',
    'request_id',gen_random_uuid(),'numbers',jsonb_build_object('total',5)));
  data := public.tt_stock_sync('stockDay',token,jsonb_build_object('day',dt-1));
  select value into strict line from jsonb_array_elements(data->'rows') where value->>'id'=legacy;
  assert (line->>'warehouse')::numeric+(line->>'shelf')::numeric=11;

  data := public.tt_stock_sync('stockReceipt',token,base||jsonb_build_object('source','report','items',jsonb_build_array(
    jsonb_build_object('id',item,'incoming',6,'ending',1),jsonb_build_object('id',legacy,'incoming',3,'ending',5))));
  data := public.tt_stock_sync('stockClose',token,base||jsonb_build_object('version',data->'version'));
  assert data @> '{"closed":true,"rows":[
    {"name":"Test by code","shelf":0,"warehouse":0,"ending":1,"returned":4},
    {"name":"FLEXBUMIN","shelf":5,"warehouse":0,"ending":5}
  ]}';
  assert public.tt_stock_sync('stockDay',token,base)=data;
end $test$;
rollback;
