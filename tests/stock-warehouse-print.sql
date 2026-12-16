-- Run on an isolated Sổ TT database only. No printer or network required.
begin;
set local plpgsql.check_asserts = on;
do $test$
declare
  ward text := gen_random_uuid()::text;
  expired text := gen_random_uuid()::text;
  station text := tt_inventory.digest_text(gen_random_uuid()::text);
  replacement text := tt_inventory.digest_text(gen_random_uuid()::text);
  dt date := date '2198-05-12';
  base jsonb := jsonb_build_object('day', dt, 'includeNotes', true);
  split text;
  direct text;
  d date;
  pair jsonb;
  data jsonb;
  closing jsonb;
  frozen jsonb;
  job jsonb;
  claim jsonb;
  wrong jsonb;
  result jsonb;
  role_name text;
begin
  insert into tt_inventory.sessions values
    (tt_inventory.digest_text(ward),now()+interval '1 minute'),
    (tt_inventory.digest_text(expired),now()-interval '1 minute');
  perform tt_inventory.add_drugs(dt-1,'[
    {"name":"A kiểm tách","code":"TEST.1","unit":"Viên","scope":"shelf"},
    {"name":"B kiểm tổng","code":"Q139.34","unit":"Túi","scope":"shelf"}
  ]');
  select id into strict split from tt_inventory.drugs where name='A kiểm tách';
  select id into strict direct from tt_inventory.drugs where name='B kiểm tổng';
  foreach d in array array[dt-1,dt,dt+1,dt+2,dt+3,dt+4,dt+5] loop
    insert into tt_inventory.stock_entries(drug,day,warehouse,shelf,moved,request_id) values
      (split,d,8.125,1.25,0,gen_random_uuid()), (direct,d,0,3,0,gen_random_uuid());
    insert into tt_inventory.stock_report_lines(day,drug,incoming,ending) values
      (d,split,0,10), (d,direct,0,0);
  end loop;
  insert into tt_inventory.stock_notes values (dt,split,'Ghi chú thử'), (dt-1,split,'Ghi chú cũ');
  foreach role_name in array array['anon','authenticated','service_role'] loop
    assert not has_table_privilege(role_name,'tt_inventory.warehouse_station','select,insert,update,delete');
    assert not has_table_privilege(role_name,'tt_inventory.warehouse_print_jobs','select,insert,update,delete');
  end loop;

  -- Use the public RPC with the exact privilege level of the Pages app.
  set local role anon;
  assert current_user='anon';
  assert public.tt_warehouse_print('printStatus',ward,base)='{"paired":false,"online":false,"state":null}';
  assert public.tt_warehouse_print('printPair',expired,'{}') @> '{"unauthorized":true}';
  assert public.tt_warehouse_print('printPair','','{}') @> '{"unauthorized":true}';
  assert public.tt_warehouse_print('inventoryPoll',station,'{}') ? 'error';
  closing := jsonb_build_object('day',dt-1);
  data := public.tt_stock_sync('stockDay',ward,closing);
  assert public.tt_stock_sync('stockClose',ward,closing||jsonb_build_object('version',data->'version')) @> '{"closed":true}';

  pair := public.tt_warehouse_print('printPair',ward,'{}');
  reset role;
  assert (select pairing_hash=tt_inventory.digest_text(pair->>'code') from tt_inventory.warehouse_station);
  update tt_inventory.warehouse_station set pairing_expires=now()-interval '1 minute';
  set local role anon;
  assert public.tt_warehouse_print('inventoryConnect',station,pair) ? 'error';
  pair := public.tt_warehouse_print('printPair',ward,'{}');
  assert public.tt_warehouse_print('inventoryConnect',station,'{"code":"wrong"}') ? 'error';
  assert public.tt_warehouse_print('inventoryConnect',ward,pair) ? 'error';
  assert public.tt_warehouse_print('inventoryConnect',station,pair) @> '{"paired":true}';
  assert public.tt_warehouse_print('inventoryConnect',replacement,pair) ? 'error', 'Pair code reused';
  assert public.tt_warehouse_print('printUnpair',station,'{}') @> '{"unauthorized":true}';
  assert public.tt_warehouse_print('inventoryPoll',replacement,'{}') ? 'error';
  assert public.tt_warehouse_print('inventoryPoll',station,'{}')='{"job":null}', 'Historical print queued';
  assert public.tt_warehouse_print('printStatus',ward,base)='{"paired":true,"online":true,"state":null}';

  data := public.tt_stock_sync('stockDay',ward,base);
  assert data->'rows' @> '[{"name":"B kiểm tổng","total_only":true},{"name":"A kiểm tách","total_only":false}]';
  closing := base||jsonb_build_object('version',data->'version','printOrder',jsonb_build_array(direct,'unknown',direct),
    'rows','[{"name":"forged","actual":1000}]'::jsonb);
  assert public.tt_stock_sync('stockClose',expired,closing) @> '{"unauthorized":true}';
  begin
    result := public.tt_stock_sync('stockClose',ward,closing||'{"version":"stale"}'::jsonb);
    assert result ? 'error', 'Stale close accepted';
  exception when raise_exception then null;
  end;
  assert public.tt_warehouse_print('inventoryPoll',station,'{}')='{"job":null}', 'Failed close queued';
  frozen := public.tt_stock_sync('stockClose',ward,closing);
  assert frozen @> '{"closed":true}' and frozen->'notes'->>split='Ghi chú thử';
  assert public.tt_stock_sync('stockClose',ward,closing-'printOrder')=frozen;
  assert public.tt_warehouse_print('printStatus',ward,base)->>'state'='queued';

  -- Polling returns only a reference. A lost claim response can be retried
  -- using the same token. Only the successful claimant can finish the job.
  job := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job';
  assert job=jsonb_build_object('day',dt,'id',job->'id') and job->>'id' is not null;
  assert public.tt_warehouse_print('inventoryPoll',station,'{}')->'job'=job;
  claim := jsonb_build_object('jobId',job->'id','claimToken',gen_random_uuid());
  wrong := claim||jsonb_build_object('claimToken',gen_random_uuid());
  assert public.tt_warehouse_print('inventoryAck',station,claim) ? 'error';
  assert public.tt_warehouse_print('inventoryClaim',replacement,claim) ? 'error';
  result := public.tt_warehouse_print('inventoryClaim',station,claim);
  assert result->'job'=job||'{"rows":[
    {"name":"B kiểm tổng","actual":3,"ending":0,"note":""},
    {"name":"A kiểm tách","actual":9.375,"ending":10,"note":"Ghi chú thử"}
  ]}'::jsonb, 'Printed rows differ from the preview';
  assert public.tt_warehouse_print('inventoryClaim',station,claim)=result;
  assert public.tt_warehouse_print('inventoryClaim',station,wrong) @> '{"skipped":true}';
  assert public.tt_warehouse_print('inventoryPoll',station,'{}')='{"job":null}';
  assert public.tt_warehouse_print('printCancel',ward,base) ? 'error';
  assert public.tt_warehouse_print('inventoryAck',station,wrong) ? 'error';
  assert public.tt_warehouse_print('printStatus',ward,base)->>'state'='printing';
  result := public.tt_warehouse_print('inventoryAck',station,claim);
  assert result=jsonb_build_object('id',job->'id','state','sent');
  assert public.tt_warehouse_print('inventoryAck',station,claim)=result;
  assert public.tt_warehouse_print('inventoryFail',station,claim) ? 'error';
  assert public.tt_warehouse_print('inventoryClaim',station,claim) @> '{"skipped":true}';
  assert public.tt_stock_sync('stockClose',ward,closing)=frozen;
  assert public.tt_warehouse_print('inventoryPoll',station,'{}')='{"job":null}', 'Duplicate close requeued';

  reset role;
  assert (select token_hash=tt_inventory.digest_text(station) and pairing_hash is null
                 and pairing_expires is null from tt_inventory.warehouse_station);
  update tt_inventory.warehouse_station set last_seen=now()-interval '2 minutes';
  set local role anon;
  assert public.tt_warehouse_print('printStatus',ward,base) @> '{"paired":true,"online":false}';

  -- Five offline closes. Cancel before claim, mark uncertain jobs for review,
  -- then replace and revoke the station with another job still waiting.
  foreach d in array array[dt+1,dt+2,dt+3,dt+4,dt+5] loop
    closing := jsonb_build_object('day',d);
    data := public.tt_stock_sync('stockDay',ward,closing);
    assert public.tt_stock_sync('stockClose',ward,closing||jsonb_build_object('version',data->'version')) @> '{"closed":true}';
  end loop;
  job := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job';
  assert job->>'day'=(dt+1)::text;
  assert public.tt_warehouse_print('printStatus',ward,job) @> '{"online":true,"state":"queued"}';
  claim := jsonb_build_object('jobId',job->'id','claimToken',gen_random_uuid());
  assert public.tt_warehouse_print('printCancel',expired,job) @> '{"unauthorized":true}';
  assert public.tt_warehouse_print('printCancel',ward,job)->>'state'='cancelled';
  assert public.tt_warehouse_print('inventoryClaim',station,claim) @> '{"skipped":true}';

  job := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job';
  assert job->>'day'=(dt+2)::text;
  claim := jsonb_build_object('jobId',job->'id','claimToken',gen_random_uuid());
  result := public.tt_warehouse_print('inventoryClaim',station,claim);
  assert result->'job'->'rows'->0 @> '{"name":"A kiểm tách","note":""}';
  assert public.tt_warehouse_print('inventoryFail',station,claim)->>'state'='attention';
  assert public.tt_warehouse_print('inventoryFail',station,claim)->>'state'='attention';
  assert public.tt_warehouse_print('inventoryAck',station,claim) ? 'error';

  job := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job';
  assert job->>'day'=(dt+3)::text;
  claim := jsonb_build_object('jobId',job->'id','claimToken',gen_random_uuid());
  assert public.tt_warehouse_print('inventoryClaim',station,claim) ? 'job';
  pair := public.tt_warehouse_print('printPair',ward,'{}');
  assert public.tt_warehouse_print('inventoryConnect',replacement,pair) @> '{"paired":true}';
  assert public.tt_warehouse_print('inventoryPoll',station,'{}') ? 'error';
  assert public.tt_warehouse_print('printStatus',ward,job)->>'state'='attention';

  job := public.tt_warehouse_print('inventoryPoll',replacement,'{}')->'job';
  assert job->>'day'=(dt+4)::text;
  claim := jsonb_build_object('jobId',job->'id','claimToken',gen_random_uuid());
  assert public.tt_warehouse_print('inventoryClaim',replacement,claim) ? 'job';
  assert public.tt_warehouse_print('printUnpair',ward,'{}') @> '{"paired":false}';
  assert public.tt_warehouse_print('inventoryPoll',replacement,'{}') ? 'error';
  assert public.tt_warehouse_print('inventoryAck',replacement,claim) ? 'error';
  assert public.tt_warehouse_print('printStatus',ward,job)='{"paired":false,"online":false,"state":"attention"}';
  assert public.tt_warehouse_print('printStatus',ward,closing)->>'state'='cancelled';
  assert public.tt_warehouse_print('printStatus',ward,base)->>'state'='sent';
  reset role;
  assert (select count(*)=6 from tt_inventory.warehouse_print_jobs);
end $test$;
rollback;
