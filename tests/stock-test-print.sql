-- Isolated Sổ TT database only. Emulate the ward and the Windows station.
begin;
set local plpgsql.check_asserts = on;
do $test$
declare
  ward text := gen_random_uuid()::text;
  expired text := gen_random_uuid()::text;
  station text := tt_inventory.digest_text(gen_random_uuid()::text);
  replacement text := tt_inventory.digest_text(gen_random_uuid()::text);
  dt date := date '2198-05-14';
  d date;
  split text;
  direct text;
  old text;
  base jsonb := jsonb_build_object('day',dt,'includeNotes',true);
  before_test jsonb;
  request jsonb;
  another jsonb;
  ref jsonb;
  close_args jsonb;
  pair jsonb;
  job jsonb;
  claim jsonb;
  wrong jsonb;
  reply jsonb;
  lines jsonb;
  role_name text;
begin
  insert into tt_inventory.sessions values
    (tt_inventory.digest_text(ward),now()+interval '1 minute'),
    (tt_inventory.digest_text(expired),now()-interval '1 minute');
  perform tt_inventory.add_drugs(dt-1,'[
    {"name":"A kiểm tách","code":"TEST.1","unit":"Viên","scope":"shelf"},
    {"name":"B kiểm tổng","code":"Q139.34","unit":"Túi","scope":"shelf"},
    {"name":"C chỉ kiểm hôm trước","code":"TEST.3","unit":"Lọ","scope":"shelf"}
  ]');
  select id into strict split from tt_inventory.drugs where name='A kiểm tách';
  select id into strict direct from tt_inventory.drugs where name='B kiểm tổng';
  select id into strict old from tt_inventory.drugs where name='C chỉ kiểm hôm trước';
  foreach d in array array[dt-1,dt,dt+1,dt+2] loop
    insert into tt_inventory.stock_entries(drug,day,warehouse,shelf,moved,request_id) values
      (split,d,8.125,1.25,0,gen_random_uuid()), (direct,d,0,3,0,gen_random_uuid());
    insert into tt_inventory.stock_report_lines(day,drug,incoming,ending) values
      (d,split,0,10), (d,direct,0,0);
  end loop;
  insert into tt_inventory.stock_entries(drug,day,warehouse,shelf,moved,request_id)
    values(old,dt-1,2,4,0,gen_random_uuid());
  insert into tt_inventory.stock_report_lines(day,drug,incoming,ending) values(dt-1,old,0,6);
  insert into tt_inventory.stock_notes values (dt,split,'Ghi chú thử'), (dt-1,split,'Ghi chú cũ');
  foreach role_name in array array['anon','authenticated','service_role'] loop
    assert not has_table_privilege(role_name,'tt_inventory.warehouse_test_prints','select,insert,update,delete');
    assert not has_table_privilege(role_name,'tt_inventory.warehouse_test_requests','select,insert,update,delete');
    assert not has_function_privilege(role_name,'tt_inventory.ward_test_print(text,text,jsonb)','execute');
    assert not has_function_privilege(role_name,'tt_inventory.warehouse_print(text,text,jsonb)','execute');
  end loop;

  set local role anon;
  before_test := public.tt_stock_sync('stockDay',ward,base);
  ref := jsonb_build_object('day',dt,'requestId',gen_random_uuid());
  request := ref||jsonb_build_object('version',before_test->'version',
    'printOrder',jsonb_build_array(direct,old,direct,'unknown'),
    'rows','[{"name":"forged","actual":1000}]'::jsonb);
  assert public.tt_warehouse_print('printTest',ward,request) ? 'error', 'Allowed unpaired trial';
  pair := public.tt_warehouse_print('printPair',ward,'{}');
  assert public.tt_warehouse_print('inventoryConnect',station,pair) @> '{"paired":true}';
  assert public.tt_warehouse_print('printTest',expired,request) @> '{"unauthorized":true}';
  assert public.tt_warehouse_print('printTestStatus',expired,ref) @> '{"unauthorized":true}';
  assert public.tt_warehouse_print('printTest',station,request) ? 'error';
  assert public.tt_warehouse_print('printTest',ward,request||'{"version":"stale"}'::jsonb) ? 'error';
  assert public.tt_warehouse_print('printTestStatus',ward,ref) @> '{"state":null}';

  -- An offline trial expires, even if the PC discovered its id before going away.
  reply := public.tt_warehouse_print('printTest',ward,request);
  assert reply @> '{"paired":true,"online":false,"state":"queued"}' and reply->'requestId'=ref->'requestId';
  job := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job';
  claim := jsonb_build_object('jobId',job->'id','claimToken',gen_random_uuid());
  reset role;
  assert (select expires_at-created_at=interval '2 minutes' from tt_inventory.warehouse_test_prints);
  update tt_inventory.warehouse_test_prints set created_at=now()-interval '3 minutes',expires_at=now()-interval '1 minute';
  assert not exists(select from tt_inventory.stock_closed_days);
  assert not exists(select from tt_inventory.warehouse_print_jobs);
  set local role anon;
  assert public.tt_warehouse_print('inventoryClaim',station,claim) @> '{"skipped":true}';
  assert public.tt_warehouse_print('printTestStatus',ward,ref)->>'state'='expired';
  assert public.tt_warehouse_print('inventoryPoll',station,'{}')='{"job":null}';
  assert public.tt_stock_sync('stockDay',ward,base)=before_test;

  -- A retry and a second tab both return the same active request.
  request := request||jsonb_build_object('requestId',gen_random_uuid());
  another := request||jsonb_build_object('requestId',gen_random_uuid());
  ref := jsonb_build_object('day',dt,'requestId',request->'requestId');
  reply := public.tt_warehouse_print('printTest',ward,request);
  assert reply @> '{"paired":true,"online":true,"state":"queued"}' and reply->'requestId'=ref->'requestId';
  assert public.tt_warehouse_print('printTest',ward,request)->'requestId'=ref->'requestId';
  assert public.tt_warehouse_print('printTest',ward,another)->'requestId'=ref->'requestId';
  assert public.tt_warehouse_print('printStatus',ward,base) @> '{"state":null}';
  assert public.tt_warehouse_print('printTestCancel',expired,ref) @> '{"unauthorized":true}';

  -- A real close takes priority over a trial, without inheriting trial labels.
  close_args := jsonb_build_object('day',dt-1);
  close_args := close_args||jsonb_build_object('version',public.tt_stock_sync('stockDay',ward,close_args)->'version');
  assert public.tt_stock_sync('stockClose',ward,close_args) @> '{"closed":true}';
  job := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job';
  assert job->>'day'=(dt-1)::text;
  claim := jsonb_build_object('jobId',job->'id','claimToken',gen_random_uuid());
  lines := public.tt_warehouse_print('inventoryClaim',station,claim)->'job'->'rows';
  assert lines->0 @> '{"name":"A kiểm tách","note":"Ghi chú cũ"}';
  assert public.tt_warehouse_print('inventoryAck',station,claim)->>'state'='sent';
  assert public.tt_warehouse_print('printTest',ward,close_args||jsonb_build_object('requestId',gen_random_uuid())) ? 'error';

  job := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job';
  assert job->>'day'=dt::text and not (job ? 'rows');
  claim := jsonb_build_object('jobId',job->'id','claimToken',gen_random_uuid());
  wrong := claim||jsonb_build_object('claimToken',gen_random_uuid());
  assert public.tt_warehouse_print('inventoryClaim',replacement,claim) ? 'error';
  assert public.tt_warehouse_print('inventoryAck',station,claim) ? 'error';
  reply := public.tt_warehouse_print('inventoryClaim',station,claim);
  lines := reply->'job'->'rows';
  assert jsonb_array_length(lines)=4 and lines->0->>'name'='IN THỬ — CHƯA CHỐT NGÀY';
  assert lines->1 @> '{"name":"B kiểm tổng","actual":3,"ending":0}';
  assert lines->2 @> '{"name":"C chỉ kiểm hôm trước","actual":null,"ending":null}';
  assert lines->3 @> '{"name":"A kiểm tách","actual":9.375,"ending":10}';
  assert lines->1->>'note' like 'IN THỬ%' and lines->2->>'note' like 'IN THỬ%'
    and lines->3->>'note' like 'IN THỬ%Ghi chú thử%';
  assert public.tt_warehouse_print('inventoryClaim',station,claim)=reply;
  assert public.tt_warehouse_print('inventoryClaim',station,wrong) @> '{"skipped":true}';
  assert public.tt_warehouse_print('inventoryAck',station,wrong) ? 'error';
  assert public.tt_warehouse_print('printTestStatus',ward,ref)->>'state'='printing';
  assert public.tt_warehouse_print('printTest',ward,another)->'requestId'=ref->'requestId';
  assert public.tt_warehouse_print('printTestCancel',ward,ref)->>'state'='printing';
  reply := public.tt_warehouse_print('inventoryAck',station,claim);
  assert reply=jsonb_build_object('id',job->'id','state','sent');
  assert public.tt_warehouse_print('inventoryAck',station,claim)=reply;
  assert public.tt_warehouse_print('inventoryClaim',station,claim) @> '{"skipped":true}';
  assert public.tt_warehouse_print('printTest',ward,request)->>'state'='sent';
  assert public.tt_warehouse_print('printTest',ward,another)->>'state'='sent', 'Retry from second tab requeued trial';
  assert public.tt_warehouse_print('printTestStatus',ward,another)->'requestId'=ref->'requestId';
  assert public.tt_warehouse_print('printTestStatus',ward,ref||jsonb_build_object('day',dt+1)) ? 'error';
  assert public.tt_warehouse_print('inventoryPoll',station,'{}')='{"job":null}';
  assert public.tt_stock_sync('stockDay',ward,base)=before_test;

  -- A fresh request after a successful trial is allowed. A late claim cannot
  -- revive either a manually cancelled trial or one cancelled by closing.
  request := request||jsonb_build_object('requestId',gen_random_uuid());
  assert public.tt_warehouse_print('printTest',ward,request)->>'state'='queued';
  job := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job';
  claim := jsonb_build_object('jobId',job->'id','claimToken',gen_random_uuid());
  assert public.tt_warehouse_print('printTestCancel',ward,request)->>'state'='cancelled';
  assert public.tt_warehouse_print('inventoryClaim',station,claim) @> '{"skipped":true}';
  request := request||jsonb_build_object('requestId',gen_random_uuid());
  assert public.tt_warehouse_print('printTest',ward,request)->>'state'='queued';
  job := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job';
  claim := jsonb_build_object('jobId',job->'id','claimToken',gen_random_uuid());
  close_args := base||jsonb_build_object('version',before_test->'version');
  assert public.tt_stock_sync('stockClose',ward,close_args) @> '{"closed":true}';
  assert public.tt_warehouse_print('printTestStatus',ward,request)->>'state'='cancelled';
  assert public.tt_warehouse_print('inventoryClaim',station,claim) @> '{"skipped":true}';
  assert public.tt_warehouse_print('printStatus',ward,base)->>'state'='queued';
  assert public.tt_warehouse_print('printCancel',ward,base)->>'state'='cancelled';

  -- A trial already printing can still complete after closing. Its ACK must
  -- never acknowledge the separate official job.
  close_args := jsonb_build_object('day',dt+1);
  close_args := close_args||jsonb_build_object('version',public.tt_stock_sync('stockDay',ward,close_args)->'version');
  request := close_args||jsonb_build_object('requestId',gen_random_uuid());
  assert public.tt_warehouse_print('printTest',ward,request)->>'state'='queued';
  job := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job';
  claim := jsonb_build_object('jobId',job->'id','claimToken',gen_random_uuid());
  assert public.tt_warehouse_print('inventoryClaim',station,claim) ? 'job';
  assert public.tt_stock_sync('stockClose',ward,close_args) @> '{"closed":true}';
  assert public.tt_warehouse_print('inventoryAck',station,claim)->>'state'='sent';
  assert public.tt_warehouse_print('printTestStatus',ward,request)->>'state'='sent';
  assert public.tt_warehouse_print('printStatus',ward,close_args)->>'state'='queued';
  assert public.tt_warehouse_print('printCancel',ward,close_args)->>'state'='cancelled';

  -- Never deliver trials to another PC or replay a failed spool.
  request := jsonb_build_object('day',dt+2,'requestId',gen_random_uuid());
  request := request||jsonb_build_object('version',public.tt_stock_sync('stockDay',ward,request)->'version');
  assert public.tt_warehouse_print('printTest',ward,request)->>'state'='queued';
  pair := public.tt_warehouse_print('printPair',ward,'{}');
  assert public.tt_warehouse_print('inventoryConnect',replacement,pair) @> '{"paired":true}';
  assert public.tt_warehouse_print('printTestStatus',ward,request)->>'state'='cancelled';
  assert public.tt_warehouse_print('inventoryPoll',replacement,'{}')='{"job":null}';
  request := request||jsonb_build_object('requestId',gen_random_uuid());
  assert public.tt_warehouse_print('printTest',ward,request)->>'state'='queued';
  assert public.tt_warehouse_print('printUnpair',ward,'{}') @> '{"paired":false}';
  assert public.tt_warehouse_print('printTestStatus',ward,request)->>'state'='cancelled';
  pair := public.tt_warehouse_print('printPair',ward,'{}');
  assert public.tt_warehouse_print('inventoryConnect',station,pair) @> '{"paired":true}';
  request := request||jsonb_build_object('requestId',gen_random_uuid());
  assert public.tt_warehouse_print('printTest',ward,request)->>'state'='queued';
  job := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job';
  claim := jsonb_build_object('jobId',job->'id','claimToken',gen_random_uuid());
  assert public.tt_warehouse_print('inventoryClaim',station,claim) ? 'job';
  assert public.tt_warehouse_print('inventoryFail',station,claim)->>'state'='attention';
  assert public.tt_warehouse_print('inventoryFail',station,claim)->>'state'='attention';
  assert public.tt_warehouse_print('inventoryAck',station,claim) ? 'error';
  assert public.tt_warehouse_print('inventoryPoll',station,'{}')='{"job":null}';
  assert public.tt_warehouse_print('printTestStatus',ward,request)->>'state'='attention';

  -- Simulate losing the first claim reply, then restarting after expiry.
  request := request||jsonb_build_object('requestId',gen_random_uuid());
  assert public.tt_warehouse_print('printTest',ward,request)->>'state'='queued';
  job := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job';
  claim := jsonb_build_object('jobId',job->'id','claimToken',gen_random_uuid());
  assert public.tt_warehouse_print('inventoryClaim',station,claim) ? 'job';
  reset role;
  update tt_inventory.warehouse_test_prints set expires_at=now()-interval '1 minute' where id=(job->>'id')::uuid;
  set local role anon;
  assert public.tt_warehouse_print('inventoryClaim',station,claim) @> '{"skipped":true}';
  assert public.tt_warehouse_print('printTestStatus',ward,request)->>'state'='attention';
  reset role;
  assert not exists(select from tt_inventory.warehouse_test_prints where report is not null);
  assert (select count(*)=3 from tt_inventory.stock_closed_days);
  assert (select count(*)=3 from tt_inventory.warehouse_print_jobs);
end $test$;
rollback;
