-- Two simulated ward sessions, isolated database only.
begin;
do $test$
declare
  a text := gen_random_uuid()::text;
  b text := gen_random_uuid()::text;
  dt date := date '2198-04-12';
  base jsonb := jsonb_build_object('day',dt);
  direct text;
  original jsonb;
  data jsonb;
  edit jsonb;
  report jsonb;
  frozen jsonb;
  result jsonb;
  who text;
begin
  insert into tt_inventory.sessions values
    (tt_inventory.digest_text(a),now()+interval '1 minute'),
    (tt_inventory.digest_text(b),now()+interval '1 minute');
  perform tt_inventory.add_drugs(dt,'[
    {"name":"FLEXBUMIN","code":"Q139.34","unit":"Túi","scope":"shelf"},
    {"name":"Test split","code":"TEST.1 | TEST.2","unit":"Viên","scope":"shelf"}
  ]');
  select id into strict direct from tt_inventory.drugs where name='FLEXBUMIN';
  original := public.tt_stock_sync('stockDay',a,base);
  assert jsonb_typeof(original->'catalogVersion')='string';
  edit := base||jsonb_build_object('catalogVersion',original->'catalogVersion','labels',jsonb_build_array(
    jsonb_build_object('id',direct,'name','Shared A','code','TEST.3')));
  assert public.tt_stock_sync('stockSettings','',edit) @> '{"unauthorized":true}';

  -- Counting on one device does not invalidate a catalog editor open on another.
  data := public.tt_stock_sync('stockSave',b,base||jsonb_build_object('drug',direct,
    'request_id',gen_random_uuid(),'numbers',jsonb_build_object('total',11)));
  assert data->'catalogVersion'=original->'catalogVersion' and data->'version'<>original->'version';
  data := public.tt_stock_sync('stockSettings',a,edit);
  assert data->'catalogVersion'<>original->'catalogVersion';
  assert data->'rows' @> '[{"name":"Shared A","code":"TEST.3","total_only":true,"shelf":11}]';
  result := public.tt_stock_sync('stockDay',b,base||jsonb_build_object('knownVersion',original->'version'));
  assert result->'rows'=data->'rows' and result->'catalogVersion'=data->'catalogVersion';

  -- A stale settings save or stale file cannot overwrite the new catalog.
  report := base||jsonb_build_object('source','report','items',jsonb_build_array(
    jsonb_build_object('id',direct,'incoming',8,'ending',12)));
  begin
    result := public.tt_stock_sync('stockSettings',b,edit||jsonb_build_object('labels',jsonb_build_array(
      jsonb_build_object('id',direct,'name','Stale','code','TEST.4'))));
    assert result ? 'error', 'Stale settings accepted';
  exception when raise_exception then null;
  end;
  begin
    result := public.tt_stock_sync('stockReceipt',b,report||jsonb_build_object('catalogVersion',original->'catalogVersion'));
    assert result ? 'error', 'Stale report accepted';
  exception when raise_exception then null;
  end;
  -- Check individual codes against unchanged rows, ignoring case and spacing.
  begin
    result := public.tt_stock_sync('stockSettings',b,base||jsonb_build_object(
      'catalogVersion',data->'catalogVersion','labels',jsonb_build_array(
        jsonb_build_object('id',direct,'name','Duplicate','code','TEST.4 | tEsT.2'))));
    assert result ? 'error', 'Duplicate STT accepted';
  exception when raise_exception then null;
  end;

  -- A failed import must roll back its pending edits too.
  report := report||jsonb_build_object('catalogVersion',data->'catalogVersion','labels',jsonb_build_array(
    jsonb_build_object('id',direct,'name','Shared B','code','TEST.4',
      'stt_names',jsonb_build_object('TEST.4',jsonb_build_object('name','Warehouse B','source','stock')))));
  begin
    result := public.tt_stock_sync('stockReceipt',a,jsonb_set(report,'{items,0,ending}','-1'));
    assert result ? 'error', 'Negative ending accepted';
  exception when raise_exception then null;
  end;
  result := public.tt_stock_sync('stockDay',b,base);
  assert result->'rows'=data->'rows' and result->'catalogVersion'=data->'catalogVersion';
  assert not exists(select from tt_inventory.stock_stt_names where code='TEST.4');
  data := public.tt_stock_sync('stockReceipt',a,report);
  assert data->'rows' @> '[{"name":"Shared B","code":"TEST.4","ending":12,"total_only":true}]';
  result := public.tt_stock_sync('stockDay',b,base);
  assert result->'rows' @> '[{"name":"Shared B","stt_names":{"TEST.4":{"name":"Warehouse B","source":"stock"}}}]';
  assert data->'catalogVersion'<>report->'catalogVersion';

  -- Both operators may record distinct deliveries without a catalog version.
  foreach who in array array[a,b] loop
    data := public.tt_stock_sync('stockManual',who,base||jsonb_build_object('drug',direct,
      'request_id',gen_random_uuid(),'numbers',jsonb_build_object('amount',3)));
  end loop;
  assert data->'rows' @> '[{"name":"Shared B","incoming":6,"shelf":11,"warehouse":0,"returned":2}]';
  frozen := public.tt_stock_sync('stockClose',b,base||jsonb_build_object('version',data->'version'));
  assert frozen @> '{"closed":true,"rows":[{"name":"Shared B","code":"TEST.4","ending":12}]}';
  begin
    result := public.tt_stock_sync('stockSettings',a,edit||jsonb_build_object('catalogVersion',data->'catalogVersion'));
    assert result ? 'error', 'Closed date accepted an edit';
  exception when raise_exception then null;
  end;

  -- Subsequent name/code changes do not rewrite the old printed report.
  data := public.tt_stock_sync('stockDay',b,jsonb_build_object('day',dt+1));
  assert data->'rows' @> '[{"name":"Shared B","code":"TEST.4","total_only":true},{"name":"Test split","total_only":false}]';
  data := public.tt_stock_sync('stockSettings',a,edit||jsonb_build_object('day',dt+1,'catalogVersion',data->'catalogVersion'));
  assert data->'rows' @> '[{"name":"Shared A","code":"TEST.3","total_only":true}]';
  assert not (data->'rows' @> '[{"name":"Shared A","stt_names":{"TEST.4":{}}}]');
  assert public.tt_stock_sync('stockDay',b,base)->'rows'=frozen->'rows';
end $test$;
rollback;
