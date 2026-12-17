-- Use a fresh, isolated ledger. The print queue is local and the test rolls back.
begin;
set local plpgsql.check_asserts = on;
do $test$
declare
  dt date := date '2198-07-02';
  ward text := gen_random_uuid()::text;
  base jsonb := jsonb_build_object('day',dt,'includeNotes',true);
  prior text;
  zero_count text;
  no_file text;
  unchecked text;
  stale text;
  current_day jsonb;
  frozen jsonb;
  closing jsonb;
  sheet jsonb;
begin
  insert into tt_inventory.sessions values(tt_inventory.digest_text(ward),now()+interval '1 minute');
  perform tt_inventory.add_drugs(dt-1,'[
    {"name":"Previously counted","code":"TEST.1","unit":"Lọ","scope":"shelf"},
    {"name":"Confirmed zero","code":"Q139.34","unit":"Túi","scope":"shelf"},
    {"name":"No machine stock","code":"TEST.3","unit":"Viên","scope":"shelf"},
    {"name":"Not counted","code":"TEST.4","unit":"Ống","scope":"shelf"}]');
  select id into strict prior from tt_inventory.drugs where code='TEST.1';
  select id into strict zero_count from tt_inventory.drugs where code='Q139.34';
  select id into strict no_file from tt_inventory.drugs where code='TEST.3';
  select id into strict unchecked from tt_inventory.drugs where code='TEST.4';
  insert into tt_inventory.stock_entries(drug,day,warehouse,shelf,moved,request_id) values
    (prior,dt-1,500,65,0,gen_random_uuid()),(zero_count,dt,0,0,0,gen_random_uuid()),
    (no_file,dt,9,2,0,gen_random_uuid());
  insert into tt_inventory.stock_notes values(dt,unchecked,'Chưa đếm');
  update tt_inventory.warehouse_station set token_hash=tt_inventory.digest_text(gen_random_uuid()::text)
    where singleton;
  set local role anon;
  stale := public.tt_stock_sync('stockDay',ward,base)->>'version';
  current_day := public.tt_stock_sync('stockReceipt',ward,base||jsonb_build_object(
    'source','report','items',jsonb_build_array(
      jsonb_build_object('id',prior,'incoming',0,'ending',21),
      jsonb_build_object('id',zero_count,'incoming',0,'ending',9),
      jsonb_build_object('id',unchecked,'incoming',0,'ending',7))));
  assert current_day->'rows' @> '[{"name":"Previously counted","shelf":65,"ending":21}]';
  assert current_day->>'version'<>stale;
  closing := base||jsonb_build_object('version',current_day->'version',
    'printOrder',jsonb_build_array(prior,zero_count,no_file,unchecked));
  begin
    perform public.tt_stock_sync('stockClose',ward,closing||jsonb_build_object('version',stale));
    assert false, 'A stale closure was accepted';
  exception when raise_exception then
    assert sqlerrm like 'Số liệu vừa thay đổi%';
  end;
  frozen := public.tt_stock_sync('stockClose',ward,closing);
  assert frozen @> '{"closed":true}' and jsonb_array_length(frozen->'rows')=4;
  assert frozen->'rows' @> '[
    {"name":"Previously counted","shelf":null,"ending":21},
    {"name":"Confirmed zero","shelf":0,"ending":9},
    {"name":"No machine stock","shelf":2,"ending":null},
    {"name":"Not counted","shelf":null,"ending":7}]';
  assert frozen->'notes'->>unchecked='Chưa đếm';
  begin
    perform public.tt_stock_sync('stockSave',ward,base||jsonb_build_object('drug',unchecked,
      'request_id',gen_random_uuid(),'numbers',jsonb_build_object('warehouse',0,'shelf',7),'adjustment',0));
    assert false, 'Write after close was accepted';
  exception when raise_exception then
    assert sqlerrm like 'Ngày kiểm đã chốt%';
  end;
  assert public.tt_stock_sync('stockDay',ward,base)=frozen;
  assert public.tt_stock_sync('stockClose',ward,closing)=frozen;
  reset role;
  select report into strict sheet from tt_inventory.warehouse_print_jobs where day=dt and state='queued';
  assert sheet='[
    {"name":"Previously counted","actual":null,"ending":21,"note":""},
    {"name":"Confirmed zero","actual":0,"ending":9,"note":""},
    {"name":"No machine stock","actual":11,"ending":null,"note":""},
    {"name":"Not counted","actual":null,"ending":7,"note":"Chưa đếm"}]'::jsonb,
    'Partial counts changed when queued for printing';

  -- A day without a single count must not reuse any values from the preceding day.
  set local role anon;
  base := jsonb_build_object('day',dt+1);
  current_day := public.tt_stock_sync('stockDay',ward,base);
  frozen := public.tt_stock_sync('stockClose',ward,base||jsonb_build_object('version',current_day->'version'));
  assert frozen @> '{"closed":true}' and jsonb_array_length(frozen->'rows')=4;
  assert not exists(select from jsonb_array_elements(frozen->'rows') r where r->>'shelf' is not null);
  reset role;
  select report into strict sheet from tt_inventory.warehouse_print_jobs where day=dt+1;
  assert jsonb_array_length(sheet)=4;
  assert not exists(select from jsonb_array_elements(sheet) r where r->>'actual' is not null);
end $test$;
rollback;
