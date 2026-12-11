-- Run on an isolated test database with the ward migrations applied.
begin;
do $test$
declare
  token text := gen_random_uuid()::text;
  dt date := '2198-04-12';
  base jsonb := jsonb_build_object('day',dt);
  item text;
  data jsonb;
  line jsonb;
  n integer;
  request jsonb;
begin
  insert into tt_inventory.sessions values(tt_inventory.digest_text(token),now()+interval '1 minute');
  perform tt_inventory.add_drugs(dt,jsonb_build_array(jsonb_build_object('name',token,'unit','Viên','scope','shelf')));
  select id into strict item from tt_inventory.drugs where name=token;
  base := base||jsonb_build_object('drug',item);

  -- A change replaces the adjustment for this day, it does not accumulate.
  foreach n in array array[-50,-65,10,-65] loop
    request := base||jsonb_build_object('request_id',gen_random_uuid(),'seq',line->'seq',
      'adjustment',n,'numbers',jsonb_build_object('warehouse',500,'shelf',5));
    data := public.tt_stock_sync('stockSave',token,request);
    select value into strict line from jsonb_array_elements(data->'rows') where value->>'id'=item;
    assert (line->>'warehouse')::numeric=500+n;
    assert (line->>'adjustment')::numeric=n;
  end loop;

  -- The daily report and warehouse receipts can be resubmitted in either order.
  foreach n in array array[9,9,6] loop
    request := base||jsonb_build_object('source','main','items',jsonb_build_array(jsonb_build_object('id',item,'incoming',n)));
    perform public.tt_stock_sync('stockReceipt',token,request);
    data := public.tt_stock_sync('stockReceipt',token,base||jsonb_build_object('source','report',
      'items',jsonb_build_array(jsonb_build_object('id',item,'incoming',17,'ending',42))));
    select value into strict line from jsonb_array_elements(data->'rows') where value->>'id'=item;
    assert (line->>'warehouse')::numeric=435+n;
    assert (line->>'adjustment')::numeric=-65;
    assert (line->>'returned')::numeric=17-n;
    assert (line->>'ending')::numeric=42;
  end loop;

  request := base||jsonb_build_object('request_id',gen_random_uuid(),'numbers',jsonb_build_object('amount',2));
  perform public.tt_stock_sync('stockManual',token,request);
  data := public.tt_stock_sync('stockManual',token,request);
  select value into strict line from jsonb_array_elements(data->'rows') where value->>'id'=item;
  assert (line->>'warehouse')::numeric=443;
  assert (line->>'returned')::numeric=9;
end $test$;
rollback;
