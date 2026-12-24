'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {testDatabase, queryAs} = require('./test-db.cjs');

const owner = {sub:randomUUID(),email:'owner@example.test'};
const member = {sub:randomUUID(),email:'member@example.test'};
const guest = {sub:randomUUID(),email:'',is_anonymous:true};
const outsider = {sub:randomUUID(),email:'outsider@example.test'};
const item = {id:'A',code:'001',name:'Thuốc mẫu',unit:'Viên',pack:[{name:'Đơn vị lẻ',factor:1}]};
const report = {name:'synthetic.xlsx',sheet:'Tổng hợp',rows:[
  {code:item.code,name:item.name,unit:item.unit,strength:'',lot:'',delta:-3}
]};
let db;
test.before(async () => { db = await testDatabase([owner,member,guest,outsider]); });
test.after(async () => { await db?.close(); });
const as = async (user,sql,params) => (await queryAs(db,user,sql,params)).rows;
const read = async (user,id) => (await as(user,
  'select previous_report,previous_revision from inventory_sessions where id=$1',[id]))[0];
const write = (user,id,data) => as(user,
  'update inventory_sessions set previous_report=$2::jsonb where id=$1 returning previous_revision',[id,data]);
const create = async (user,data,items=[item]) => (await as(user,
  'select pc_create_session_with_previous($1,$2::jsonb,$3::jsonb) result',
  ['Synthetic report',items,data]))[0].result;

test('existing sessions support owner edits and clears, scoped reads and unchanged counts',async () => {
  const [{id}] = await as(owner,'select pc_create_session($1,$2::jsonb) id',['Existing run',[item]]);
  assert.deepEqual(await read(owner,id),{previous_report:null,previous_revision:null});
  await as(owner,'insert into inventory_members(session_id,email) values($1,$2)',[id,member.email]);
  const [{token}] = await as(owner,'select pc_share_inventory($1,true) token',[id]);
  assert.equal(await read(guest,id),undefined);
  await as(guest,'select pc_join_inventory($1,$2)',[token,'Khách thử']);
  await as(member,'select pc_submit_count($1,$2,null,$3,$4::jsonb,$5,$6::jsonb)',
    [id,item.id,randomUUID(),[7],'Count',item.pack]);
  const counts = () => as(owner,'select * from inventory_counts where session_id=$1',[id]);
  const before = await counts();
  assert.equal(before.length,1);
  const [{previous_revision:first}] = await write(owner,id,report);
  assert.ok(first);
  for (const user of [member,guest]) {
    assert.deepEqual(await read(user,id),{previous_report:report,previous_revision:first});
    assert.deepEqual(await write(user,id,null),[]);
  }
  for (const user of [null,outsider]) assert.equal(await read(user,id),undefined);
  await assert.rejects(as(owner,'update inventory_sessions set previous_revision=$2 where id=$1',
    [id,randomUUID()]),{code:'42501'});
  const [{previous_revision:next}] = await write(owner,id,report);
  assert.notEqual(next,first);
  const stale = await as(owner,
    'update inventory_sessions set previous_report=null where id=$1 and previous_revision=$2 returning id',[id,first]);
  assert.deepEqual(stale,[]);
  const [{previous_revision:cleared}] = await write(owner,id,null);
  assert.ok(cleared && cleared!==next);
  assert.deepEqual(await read(guest,id),{previous_report:null,previous_revision:cleared});
  assert.deepEqual(await counts(),before);
  await as(owner,'select pc_share_inventory($1,false)',[id]);
  await as(owner,'delete from inventory_members where session_id=$1',[id]);
  for (const user of [guest,member]) assert.equal(await read(user,id),undefined);
});

test('atomic creation returns the stored revision and unrelated session updates leave it unchanged',async () => {
  const {id,previous_revision} = await create(owner,report);
  assert.ok(id && previous_revision);
  const expected = {previous_report:report,previous_revision};
  assert.deepEqual(await read(owner,id),expected);
  assert.deepEqual(await as(owner,'select drug from inventory_items where session_id=$1',[id]),[{drug:item}]);
  await db.exec(readFileSync(require.resolve('../supabase-previous-report.sql'),'utf8'));
  await as(owner,'update inventory_sessions set count_stock=$2::jsonb where id=$1',[id,[]]);
  await as(owner,'select pc_edit_count_unit($1,$2,$3::jsonb,$4,$5)',[id,item.id,item.pack,'Hộp',10]);
  await as(owner,'select pc_finalize_session($1)',[id]);
  assert.deepEqual(await read(owner,id),expected);
  await assert.rejects(write(owner,id,null),/cannot be edited/);
  await assert.rejects(write(owner,id,report),/cannot be edited/);
  assert.deepEqual(await read(owner,id),expected);
});

test('invalid or unauthorized creation leaves no session or items behind',async () => {
  const totals = () => db.query('select (select count(*) from inventory_sessions) runs, (select count(*) from inventory_items) items')
    .then(result => result.rows[0]);
  const before = await totals();
  for (const user of [null,guest]) await assert.rejects(create(user,report),{code:'42501'});
  await assert.rejects(create(owner,report,[item,item]),/Duplicate item/);
  await assert.rejects(create(owner,null),{code:'22023'});
  for (const invalid of [{}, {rows:report.rows}, {...report,name:1}, {...report,sheet:null},
    {...report,rows:[]}, {...report,rows:{}}]) {
    await assert.rejects(create(owner,invalid),{code:'23514'});
  }
  assert.deepEqual(await totals(),before);
});
