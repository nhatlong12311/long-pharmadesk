-- Fresh isolated Sổ TT database only. All jobs stay in the local transaction.
begin;
set local plpgsql.check_asserts = on;
do $test$
declare
  ward text := gen_random_uuid()::text;
  station text := tt_inventory.digest_text(gen_random_uuid()::text);
  dt date := date '2198-08-16';
  base jsonb := jsonb_build_object('day',dt);
  older jsonb := jsonb_build_object('day',dt-1);
  future jsonb := jsonb_build_object('day',dt+1);
  versioned jsonb := '{"includeVersion":true}';
  a text;
  b text;
  data jsonb;
  stamp text;
  request jsonb;
  pair jsonb;
  job jsonb;
  job_id text;
  previous_id text;
  claim jsonb;
  old_claim jsonb;
  wrong jsonb;
  original jsonb;
  frozen jsonb;
  historical jsonb;
begin
  assert not has_table_privilege('anon','tt_inventory.warehouse_print_history','select,insert,update,delete');
  assert not has_function_privilege('anon','tt_inventory.warehouse_print(text,text,jsonb)','execute');
  insert into tt_inventory.sessions values(tt_inventory.digest_text(ward),now()+interval '1 minute');
  perform tt_inventory.add_drugs(dt-1,'[
    {"name":"A split","code":"TEST.1","unit":"Viên","scope":"shelf"},
    {"name":"B direct","code":"Q139.34","unit":"Túi","scope":"shelf"}]');
  select id into strict a from tt_inventory.drugs where code='TEST.1';
  select id into strict b from tt_inventory.drugs where code='Q139.34';
  insert into tt_inventory.stock_entries(drug,day,warehouse,shelf,moved,request_id) values
    (a,dt-1,4,3,0,gen_random_uuid()),(b,dt-1,0,9,0,gen_random_uuid()),
    (b,dt,0,0,0,gen_random_uuid());
  insert into tt_inventory.stock_report_lines(day,drug,incoming,ending) values
    (dt-1,a,0,8),(dt-1,b,0,9),(dt,a,0,10),(dt,b,0,0);
  insert into tt_inventory.stock_notes values(dt-1,a,'Previous note'),(dt,b,'Current note');

  -- A day closed before pairing has a snapshot but no queued report.
  set local role anon;
  data := public.tt_stock_sync('stockDay',ward,older);
  historical := public.tt_stock_sync('stockClose',ward,older||jsonb_build_object('version',data->>'version'));
  assert historical->>'closed'='true';
  stamp := public.tt_warehouse_print('printStatus',ward,older||versioned)->>'version';
  assert public.tt_warehouse_print('printReprint',ward,older||jsonb_build_object('version',stamp)) ? 'error',
    'Unpaired station accepted a reprint';
  pair := public.tt_warehouse_print('printPair',ward,'{}');
  assert public.tt_warehouse_print('inventoryConnect',station,pair) @> '{"paired":true}';
  assert public.tt_warehouse_print('inventoryPoll',station,'{}')='{"job":null}';

  assert public.tt_warehouse_print('printReprint',ward,older||jsonb_build_object('version',stamp)) ? 'error',
    'Old confirmation accepted after pairing changed';
  stamp := public.tt_warehouse_print('printStatus',ward,future||versioned)->>'version';
  assert public.tt_warehouse_print('printReprint',ward,future||jsonb_build_object('version',stamp)) ? 'error',
    'Open day was reprinted';
  data := public.tt_stock_sync('stockDay',ward,base);
  frozen := public.tt_stock_sync('stockClose',ward,base||jsonb_build_object(
    'version',data->>'version','printOrder',jsonb_build_array(b,a)));
  assert frozen->>'closed'='true';
  assert public.tt_warehouse_print('printStatus',ward,base)='{"paired":true,"online":true,"state":"queued"}',
    'Legacy status shape changed';
  stamp := public.tt_warehouse_print('printStatus',ward,base||versioned)->>'version';
  assert public.tt_warehouse_print('printReprint',ward,base||jsonb_build_object('version',stamp)) ? 'error',
    'Duplicate while queued';
  job := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job';
  previous_id := job->>'id';
  assert job->>'day'=dt::text and previous_id is not null;
  claim := jsonb_build_object('jobId',previous_id,'claimToken',gen_random_uuid());
  original := public.tt_warehouse_print('inventoryClaim',station,claim)->'job'->'rows';
  assert original='[
    {"name":"B direct","actual":0,"ending":0,"note":"Current note"},
    {"name":"A split","actual":null,"ending":10,"note":""}]'::jsonb;
  stamp := public.tt_warehouse_print('printStatus',ward,base||versioned)->>'version';
  assert public.tt_warehouse_print('printReprint',ward,base||jsonb_build_object('version',stamp)) ? 'error',
    'Duplicate while printing';
  assert public.tt_warehouse_print('inventoryAck',station,claim)->>'state'='sent';
  old_claim := claim;

  -- Only a valid session and the current generation may request another copy.
  stamp := public.tt_warehouse_print('printStatus',ward,base||versioned)->>'version';
  assert length(stamp)>0;
  request := base||jsonb_build_object('version',stamp,'printOrder',jsonb_build_array(a,b),
    'rows','[{"name":"Forged","actual":99}]'::jsonb);
  assert public.tt_warehouse_print('printReprint','',request) ? 'error';
  assert public.tt_warehouse_print('printReprint',station,request) ? 'error';
  assert public.tt_warehouse_print('printReprint',ward,base) ? 'error';
  assert public.tt_warehouse_print('printReprint',ward,base||'{"version":"obsolete"}'::jsonb) ? 'error';
  assert public.tt_warehouse_print('inventoryPoll',station,'{}')='{"job":null}';
  assert public.tt_warehouse_print('printReprint',ward,request) @> '{"state":"queued"}';
  assert public.tt_warehouse_print('printReprint',ward,request) ? 'error';
  job_id := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job'->>'id';
  assert job_id<>previous_id;
  assert public.tt_warehouse_print('inventoryClaim',station,old_claim) @> '{"skipped":true}';
  assert public.tt_warehouse_print('inventoryAck',station,old_claim)=jsonb_build_object('id',previous_id,'state','sent');
  wrong := old_claim||jsonb_build_object('claimToken',gen_random_uuid());
  assert public.tt_warehouse_print('inventoryAck',station,wrong) ? 'error';
  assert public.tt_warehouse_print('inventoryFail',station,old_claim) ? 'error';
  assert public.tt_warehouse_print('inventoryAck',repeat('a',64),old_claim) ? 'error';
  assert public.tt_warehouse_print('printStatus',ward,base)->>'state'='queued';
  claim := jsonb_build_object('jobId',job_id,'claimToken',gen_random_uuid());
  assert public.tt_warehouse_print('inventoryClaim',station,claim)->'job'->'rows'=original,
    'Reprint did not preserve original values, ordering and notes';
  assert public.tt_warehouse_print('inventoryAck',station,claim)->>'state'='sent';
  assert public.tt_warehouse_print('printReprint',ward,request) ? 'error',
    'Lost response created a duplicate after ACK';
  assert public.tt_warehouse_print('inventoryPoll',station,'{}')='{"job":null}';

  -- A cancelled request is terminal. Reprinting it issues a new ID.
  stamp := public.tt_warehouse_print('printStatus',ward,base||versioned)->>'version';
  request := base||jsonb_build_object('version',stamp);
  assert public.tt_warehouse_print('printReprint',ward,request) @> '{"state":"queued"}';
  previous_id := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job'->>'id';
  assert previous_id<>job_id;
  assert public.tt_warehouse_print('printCancel',ward,base)->>'state'='cancelled';
  assert public.tt_warehouse_print('printReprint',ward,request) ? 'error';
  stamp := public.tt_warehouse_print('printStatus',ward,base||versioned)->>'version';
  request := base||jsonb_build_object('version',stamp);
  assert public.tt_warehouse_print('printReprint',ward,request) @> '{"state":"queued"}';
  job_id := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job'->>'id';
  assert job_id<>previous_id;
  old_claim := jsonb_build_object('jobId',previous_id,'claimToken',gen_random_uuid());
  assert public.tt_warehouse_print('inventoryClaim',station,old_claim) @> '{"skipped":true}';
  assert public.tt_warehouse_print('inventoryAck',station,old_claim) ? 'error';
  claim := jsonb_build_object('jobId',job_id,'claimToken',gen_random_uuid());
  assert public.tt_warehouse_print('inventoryClaim',station,claim)->'job'->'rows'=original;
  assert public.tt_warehouse_print('inventoryFail',station,claim)->>'state'='attention';
  old_claim := claim;

  -- Replay the earlier station's lost failure acknowledgement after a new job exists.
  stamp := public.tt_warehouse_print('printStatus',ward,base||versioned)->>'version';
  assert public.tt_warehouse_print('printReprint',ward,base||jsonb_build_object('version',stamp)) @> '{"state":"queued"}';
  previous_id := job_id;
  job_id := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job'->>'id';
  assert job_id<>previous_id;
  assert public.tt_warehouse_print('inventoryFail',station,old_claim)=jsonb_build_object('id',previous_id,'state','attention');
  assert public.tt_warehouse_print('inventoryClaim',station,old_claim) @> '{"skipped":true}';
  wrong := old_claim||jsonb_build_object('claimToken',gen_random_uuid());
  assert public.tt_warehouse_print('inventoryFail',station,wrong) ? 'error';
  assert public.tt_warehouse_print('inventoryAck',station,old_claim) ? 'error';
  assert public.tt_warehouse_print('printStatus',ward,base)->>'state'='queued';
  claim := jsonb_build_object('jobId',job_id,'claimToken',gen_random_uuid());
  assert public.tt_warehouse_print('inventoryClaim',station,claim)->'job'->'rows'=original;
  assert public.tt_warehouse_print('inventoryAck',station,claim)->>'state'='sent';
  assert public.tt_stock_sync('stockDay',ward,base)=frozen;

  -- With no original job, rebuild exclusively from the chosen day's closed records.
  stamp := public.tt_warehouse_print('printStatus',ward,older||versioned)->>'version';
  assert length(stamp)>0;
  request := older||jsonb_build_object('version',stamp,'rows','[{"name":"Forged","actual":99}]'::jsonb);
  assert public.tt_warehouse_print('printReprint',ward,request) @> '{"state":"queued"}';
  job := public.tt_warehouse_print('inventoryPoll',station,'{}')->'job';
  assert job->>'day'=(dt-1)::text;
  claim := jsonb_build_object('jobId',job->>'id','claimToken',gen_random_uuid());
  data := public.tt_warehouse_print('inventoryClaim',station,claim)->'job'->'rows';
  assert jsonb_array_length(data)=2 and data @> '[
    {"name":"A split","actual":7,"ending":8,"note":"Previous note"},
    {"name":"B direct","actual":9,"ending":9,"note":""}]';
  assert public.tt_warehouse_print('inventoryAck',station,claim)->>'state'='sent';
  assert public.tt_warehouse_print('printReprint',ward,request) ? 'error';
  assert public.tt_warehouse_print('inventoryPoll',station,'{}')='{"job":null}';
  assert public.tt_stock_sync('stockDay',ward,older)=historical;
  reset role;
end $test$;
rollback;
