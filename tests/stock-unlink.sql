-- Synthetic ward data only. Run after the stock migrations in an isolated database.
begin;
do $test$
declare
  token text := gen_random_uuid()::text;
  dt date := date '2198-04-12';
  yesterday jsonb := jsonb_build_object('day',dt-1);
  today jsonb := jsonb_build_object('day',dt);
  item text;
  untouched text;
  data jsonb;
  frozen jsonb;
  report jsonb;
  line jsonb;
  count_seq jsonb;
  result jsonb;
begin
  insert into tt_inventory.sessions values(tt_inventory.digest_text(token),now()+interval '1 minute');
  perform tt_inventory.add_drugs(dt-1,'[
    {"name":"Unlink A","code":"DROP.1 | DROP.2","unit":"Lọ","scope":"shelf"},
    {"name":"Unlink B","code":"DROP.3","unit":"Lọ","scope":"shelf"}
  ]');
  select id into strict item from tt_inventory.drugs where name='Unlink A';
  select id into strict untouched from tt_inventory.drugs where name='Unlink B';

  -- Freeze a counted row before the global catalog changes.
  perform public.tt_stock_sync('stockSave',token,yesterday||jsonb_build_object(
    'drug',item,'request_id',gen_random_uuid(),'adjustment',0,'numbers','{"warehouse":100,"shelf":10}'::jsonb));
  data := public.tt_stock_sync('stockReceipt',token,yesterday||jsonb_build_object(
    'source','report','items',jsonb_build_array(jsonb_build_object('id',item,'incoming',0,'ending',110))));
  frozen := public.tt_stock_sync('stockClose',token,yesterday||jsonb_build_object('version',data->'version'));
  assert frozen @> '{"closed":true,"rows":[{"name":"Unlink A","ending":110,"warehouse":100,"shelf":10}]}';

  -- Today's physical total is 115, but the file alias incorrectly maps 1,845.
  data := public.tt_stock_sync('stockSave',token,today||jsonb_build_object(
    'drug',item,'request_id',gen_random_uuid(),'seq',frozen#>'{rows,0,seq}',
    'adjustment',-2,'numbers','{"shelf":12}'::jsonb));
  select value->'seq' into strict count_seq from jsonb_array_elements(data->'rows') where value->>'id'=item;
  perform public.tt_stock_sync('stockManual',token,today||jsonb_build_object(
    'drug',item,'request_id',gen_random_uuid(),'numbers','{"amount":5}'::jsonb));
  report := today||jsonb_build_object('source','report','items',jsonb_build_array(
    jsonb_build_object('id',item,'incoming',8,'ending',1845)));
  data := public.tt_stock_sync('stockReceipt',token,report||jsonb_build_object(
    'items',(report->'items')||jsonb_build_array(jsonb_build_object('id',untouched,'incoming',1,'ending',200))));
  assert data->'rows' @> '[{"name":"Unlink A","warehouse":103,"shelf":12,"incoming":5,"file_incoming":8,"ending":1845}]';

  -- A name-only change and a different ordering of the same codes preserve the file.
  data := public.tt_stock_sync('stockSettings',token,today||jsonb_build_object(
    'catalogVersion',data->'catalogVersion','labels',jsonb_build_array(
      jsonb_build_object('id',item,'name','Renamed A','code','DROP.1 | DROP.2'))));
  assert data->'rows' @> '[{"name":"Renamed A","ending":1845,"file_incoming":8,"returned":3}]';
  data := public.tt_stock_sync('stockSettings',token,today||jsonb_build_object(
    'catalogVersion',data->'catalogVersion','labels',jsonb_build_array(
      jsonb_build_object('id',item,'name','Renamed A','code','drop.2| DROP.1'),
      jsonb_build_object('id',untouched,'name','Unlink B','code',''))));
  assert data->'rows' @> '[{"name":"Renamed A","ending":1845,"returned":3},
    {"name":"Unlink B","report_stale":true,"ending":null,"file_incoming":null,"returned":null,"incoming":null}]';

  -- Removing even one of several codes invalidates the aggregate, never the count.
  data := public.tt_stock_sync('stockSettings',token,today||jsonb_build_object(
    'catalogVersion',data->'catalogVersion','labels',jsonb_build_array(
      jsonb_build_object('id',item,'name','Renamed A','code','DROP.2'))));
  select value into strict line from jsonb_array_elements(data->'rows') where value->>'id'=item;
  assert line @> '{"report_stale":true,"ending":null,"file_incoming":null,"returned":null,
    "warehouse":103,"shelf":12,"adjustment":-2,"incoming":5}';
  assert line->'seq'=count_seq;
  assert exists(select from tt_inventory.stock_report_lines
    where drug=item and day=dt and report_stale and ending=1845 and file_incoming=8 and incoming=5);
  assert exists(select from tt_inventory.stock_report_lines
    where drug=item and day=dt-1 and not report_stale and ending=110);

  -- Reimporting even the exact same numbers validates this row alone.
  data := public.tt_stock_sync('stockReceipt',token,report||jsonb_build_object('catalogVersion',data->'catalogVersion'));
  assert data->'rows' @> '[{"name":"Renamed A","ending":1845,"file_incoming":8,"returned":3},
    {"name":"Unlink B","report_stale":true,"ending":null}]';
  assert not (data->'rows' @> '[{"name":"Renamed A","report_stale":true}]');

  -- Removing the last code must also survive a manual warehouse delivery and a reload.
  data := public.tt_stock_sync('stockSettings',token,today||jsonb_build_object(
    'catalogVersion',data->'catalogVersion','labels',jsonb_build_array(
      jsonb_build_object('id',item,'name','Renamed A','code',''))));
  assert data->'rows' @> '[{"name":"Renamed A","code":"","report_stale":true,"ending":null,"incoming":5}]';
  perform public.tt_stock_sync('stockManual',token,today||jsonb_build_object(
    'drug',item,'request_id',gen_random_uuid(),'numbers','{"amount":2}'::jsonb));
  data := public.tt_stock_sync('stockDay',token,today);
  select value into strict line from jsonb_array_elements(data->'rows') where value->>'id'=item;
  assert line @> '{"report_stale":true,"ending":null,"file_incoming":null,"returned":null,
    "warehouse":105,"shelf":12,"adjustment":-2,"incoming":7}';
  assert line->'seq'=count_seq;
  begin
    result := public.tt_stock_sync('stockClose',token,today||jsonb_build_object('version',data->'version'));
    assert result ? 'error', 'Closed with a stale machine balance for a counted drug';
  exception when raise_exception then null;
  end;

  -- A single report transaction can remap and replace the old balance.
  data := public.tt_stock_sync('stockReceipt',token,today||jsonb_build_object(
    'source','report','catalogVersion',data->'catalogVersion',
    'labels',jsonb_build_array(jsonb_build_object('id',item,'name','Renamed A','code','DROP.4')),
    'items',jsonb_build_array(jsonb_build_object('id',item,'incoming',9,'ending',117))));
  select value into strict line from jsonb_array_elements(data->'rows') where value->>'id'=item;
  assert line @> '{"code":"DROP.4","ending":117,"file_incoming":9,"returned":2,"incoming":7,"warehouse":105,"shelf":12}';
  assert line->'seq'=count_seq and not (line @> '{"report_stale":true}');
  result := public.tt_stock_sync('stockClose',token,today||jsonb_build_object('version',data->'version'));
  assert result @> '{"closed":true,"rows":[{"code":"DROP.4","ending":117}]}';
  assert jsonb_array_length(result->'rows')=1, 'Stale report-only row included in close';
  assert public.tt_stock_sync('stockDay',token,yesterday)->'rows'=frozen->'rows';
end $test$;
rollback;
