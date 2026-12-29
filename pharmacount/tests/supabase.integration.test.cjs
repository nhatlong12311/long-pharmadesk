'use strict';

// Executes the repository migrations and RPCs in PostgreSQL/WASM. Auth claims and
// Supabase's default public-table grants are simulated; no live service is used.
const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {testDatabase, queryAs} = require('./test-db.cjs');

const account = (email, is_anonymous = false) => ({sub: randomUUID(), email, is_anonymous});
const owner = account('owner@example.test'), member = account('member@example.test');
const outsider = account('outsider@example.test'), guest = account('', true);
const boxPack = [{name: 'Hộp', factor: 100}, {name: 'Đơn vị lẻ', factor: 1}];
const loosePack = [{name: 'Đơn vị lẻ', factor: 1}];
const item = (id = 'A', pack = boxPack) => ({id, code: id, name: 'Synthetic drug ' + id,
  unit: 'Viên', pack, sourceSheet: 'Sheet A', sourceSheetIndex: 0,
  inventoryFileName: 'synthetic-inventory.xlsx', drugCatalogFileName: 'synthetic-drugs.xlsx'});
let db;

test.before(async () => { db = await testDatabase([owner, member, outsider, guest]); });
test.after(async () => { if (db) await db.close(); });
const as = (user, sql, params) => queryAs(db, user, sql, params);
async function create(items = [item()]) {
  return (await as(owner, 'select public.pc_create_session($1,$2::jsonb) id',
    ['Synthetic integration inventory', items])).rows[0].id;
}
async function submit(user, session, values, options = {}) {
  const {id = 'A', expected = null, operation = randomUUID(), note = '', pack = boxPack} = options;
  const receipt = (await as(user,
    'select public.pc_submit_count($1,$2,$3,$4,$5::jsonb,$6,$7::jsonb) receipt',
    [session, id, expected, operation, values, note, pack])).rows[0].receipt;
  return {...receipt, operation};
}
async function legacySubmit(user, session, values, options = {}) {
  const {id = 'A', expected = null, operation = randomUUID(), note = ''} = options;
  return (await as(user, 'select public.pc_submit_count($1,$2,$3,$4,$5::jsonb,$6) receipt',
    [session, id, expected, operation, values, note])).rows[0].receipt;
}
async function invite(session) {
  await as(owner, 'insert into inventory_members(session_id,email) values($1,$2)', [session, member.email]);
}
async function joinGuest(session) {
  const token = (await as(owner, 'select public.pc_share_inventory($1,true) token', [session])).rows[0].token;
  await as(guest, 'select public.pc_join_inventory($1,$2)', [token, 'Synthetic guest']);
}
async function history(user, session, before = null) {
  return (await as(user, 'select * from public.pc_count_history($1,$2::bigint)', [session, before])).rows;
}
async function countRows(session) {
  return Number((await db.query('select count(*) total from inventory_counts where session_id=$1', [session])).rows[0].total);
}
const codeIs = code => error => error.code === code;

test('real SQL preserves catalog metadata and applies membership and guest history scope', async () => {
  const session = await create();
  const stored = (await as(owner, 'select drug from inventory_items where session_id=$1', [session])).rows[0].drug;
  assert.equal(stored.inventoryFileName, 'synthetic-inventory.xlsx');
  assert.equal(stored.sourceSheetIndex, 0);
  await assert.rejects(() => submit(outsider, session, [1, 0]), codeIs('42501'));
  await assert.rejects(() => history(guest, session), codeIs('42501'));
  await assert.rejects(() => as(null, 'select * from public.pc_count_history($1,null)', [session]), codeIs('42501'));
  await invite(session);
  const first = await submit(owner, session, [1, 0]);
  assert.equal(first.snapshot.actual, 100);
  const second = await submit(member, session, [0, -3]);
  assert.equal(second.snapshot.actual, 97);
  assert.deepEqual(second.snapshot.own_values, [0, -3]);
  await joinGuest(session);
  const third = await submit(guest, session, [0, 5]);
  assert.equal(third.snapshot.actual, 102);
  assert.deepEqual(third.snapshot.count_values, [1, 2]);
  assert.equal((await history(owner, session)).length, 3);
  const ownHistory = await history(guest, session);
  assert.equal(ownHistory.length, 1);
  assert.equal(ownHistory[0].person, 'Synthetic guest');
  assert.equal(Number(ownHistory[0].actual), 5);
  assert.equal((await as(guest, 'select * from inventory_counts where session_id=$1', [session])).rows.length, 0);
});

test('real SQL rejects a stale personal version without replacing either saved event', async () => {
  const session = await create();
  const first = await submit(owner, session, [1, 0]);
  const accepted = await submit(owner, session, [2, 0], {expected: first.version});
  const stale = await submit(owner, session, [3, 0], {expected: first.version});
  assert.equal(stale.status, 'conflict');
  assert.equal(stale.version, accepted.version);
  assert.equal(stale.snapshot.actual, 200);
  assert.deepEqual((await history(owner, session)).map(row => Number(row.actual)), [200, 100]);
  assert.equal(await countRows(session), 2);
});

test('a changed pack rejects a new stale draft but an original committed retry stays idempotent', async () => {
  const session = await create([item('A', loosePack)]);
  const first = await submit(owner, session, [7], {pack: loosePack, note: 'Original entry'});
  await as(owner, 'select public.pc_edit_count_unit($1,$2,$3::jsonb,$4,$5)',
    [session, 'A', loosePack, 'Hộp', 10]);
  const currentPack = [{name: 'Hộp', factor: 10}, ...loosePack];
  const retry = await submit(owner, session, [7],
    {pack: loosePack, operation: first.operation, note: 'Original entry'});
  assert.equal(retry.status, 'saved');
  assert.equal(retry.version, first.version);
  assert.deepEqual(retry.snapshot.own_values, [0, 7]);
  assert.equal(await countRows(session), 1);
  const stale = await submit(owner, session, [8], {expected: first.version, pack: loosePack});
  assert.equal(stale.status, 'pack_conflict');
  assert.deepEqual(stale.pack, currentPack);
  assert.ok(stale.pack_revision);
  assert.equal(await countRows(session), 1);
  await assert.rejects(() => submit(owner, session, [7],
    {pack: currentPack, operation: first.operation, note: 'Original entry'}), /Operation ID already used/);
  await assert.rejects(() => legacySubmit(owner, session, [0, 8], {expected: first.version}), /tải lại PharmaCount/);
  const legacyRetry = await legacySubmit(owner, session, [7], {operation: first.operation, note: 'Original entry'});
  assert.equal(legacyRetry.version, first.version);
  const rows = await history(owner, session);
  assert.deepEqual(rows[0].quantities, [7]);
  assert.deepEqual(rows[0].pack, loosePack);
  assert.equal(Number(rows[0].actual), 7);
});

test('same-length factor changes cannot silently reinterpret a frozen draft', async () => {
  const session = await create();
  const first = await submit(owner, session, [1, 0]);
  await as(owner, 'select public.pc_edit_count_unit($1,$2,$3::jsonb,$4,$5)',
    [session, 'A', boxPack, 'Hộp', 120]);
  const stale = await submit(owner, session, [1, 0], {expected: first.version});
  assert.equal(stale.status, 'pack_conflict');
  assert.equal(await countRows(session), 1);
  const freshPack = [{name: 'Hộp', factor: 120}, boxPack[1]];
  const accepted = await submit(owner, session, [1, 0], {expected: first.version, pack: freshPack});
  assert.equal(accepted.status, 'saved');
  assert.equal(accepted.snapshot.actual, 120);
  const rows = await history(owner, session);
  assert.deepEqual(rows.map(row => Number(row.actual)), [120, 100]);
  assert.deepEqual(rows[1].pack, boxPack);
});

test('finalization allows incomplete counts and remains owner-only, immutable, and retryable', async () => {
  const session = await create();
  await invite(session);
  const empty = await create();
  await as(owner, 'select public.pc_finalize_session($1)', [empty]);
  assert.equal(await countRows(empty), 0);
  const first = await submit(owner, session, [1, 0]);
  await assert.rejects(() => as(member, 'select public.pc_finalize_session($1)', [session]), codeIs('42501'));
  const close = async () => (await as(owner, 'select public.pc_finalize_session($1) result', [session])).rows[0].result;
  const initial = await close(), repeated = await close();
  assert.equal(initial.status, 'finalized');
  assert.deepEqual(repeated, initial);
  const retry = await submit(owner, session, [1, 0], {operation: first.operation});
  assert.equal(retry.version, first.version);
  await assert.rejects(() => submit(owner, session, [2, 0], {expected: first.version}), /finalized/);
  await assert.rejects(() => as(owner, 'select public.pc_edit_count_unit($1,$2,$3::jsonb,$4,$5)',
    [session, 'A', boxPack, 'Hộp', 120]), /chốt/);
  await assert.rejects(() => as(owner, 'update inventory_sessions set closed_at=null where id=$1', [session]), /cannot be edited/);
  await assert.rejects(() => as(owner, 'insert into inventory_items(session_id,id,drug) values($1,$2,$3::jsonb)',
    [session, 'late-item', item('late-item')]), /finalized/);
  await assert.rejects(() => as(owner,
    'insert into inventory_counts(session_id,item_id,user_id,values,actual) values($1,$2,$3,$4::jsonb,$5)',
    [session, 'A', owner.sub, [2, 0], 200]), codeIs('42501'));
  assert.equal(await countRows(session), 1);
});

test('revoked member and guest permissions stop new reads and writes', async () => {
  const session = await create();
  await invite(session);
  await joinGuest(session);
  await submit(member, session, [1, 0]);
  const guestReceipt = await submit(guest, session, [0, 1]);
  await as(owner, 'delete from inventory_members where session_id=$1 and email=$2', [session, member.email]);
  await as(owner, 'select public.pc_share_inventory($1,false)', [session]);
  for (const person of [member, guest]) {
    await assert.rejects(() => history(person, session), codeIs('42501'));
    await assert.rejects(() => submit(person, session, [1, 0]), codeIs('42501'));
  }
  await assert.rejects(() => submit(guest, session, [0, 1], {operation: guestReceipt.operation}), codeIs('42501'));
  assert.equal(await countRows(session), 2);
});

test('history pagination returns all committed events with exact bigint cursors and original values', async () => {
  const session = await create([item('A', loosePack)]);
  await db.query("select setval(pg_get_serial_sequence('public.inventory_counts','id'),$1::bigint,true)",
    ['9007199254740992']);
  let expected = null;
  for (let i = 0; i < 121; i++)
    expected = (await submit(owner, session, [i - 60], {pack: loosePack, expected})).version;
  const rows = [], sizes = [];
  let cursor = null;
  while (true) {
    const page = await history(owner, session, cursor);
    sizes.push(page.length);
    rows.push(...page);
    if (page.length < 50) break;
    cursor = page.at(-1).event_id;
  }
  assert.deepEqual(sizes, [50, 50, 21]);
  assert.equal(rows.length, 121);
  assert.equal(new Set(rows.map(row => row.event_id)).size, 121);
  assert.equal(rows[0].event_id, expected);
  assert.ok(BigInt(rows.at(-1).event_id) > BigInt(Number.MAX_SAFE_INTEGER));
  assert.ok(rows.every((row, i) => typeof row.event_id === 'string' &&
    (!i || BigInt(row.event_id) < BigInt(rows[i - 1].event_id))));
  assert.deepEqual(rows.map(row => Number(row.actual)), Array.from({length: 121}, (_, i) => 60 - i));
  assert.equal(rows.at(-1).updated, false);
  assert.equal(rows[0].updated, true);
});

test('numeric bounds reject overflowing combined totals and pack edits roll back atomically', async () => {
  const session = await create([item('A', loosePack)]);
  await invite(session);
  await submit(owner, session, [Number.MAX_SAFE_INTEGER], {pack: loosePack});
  await assert.rejects(() => submit(member, session, [1], {pack: loosePack}), /Combined count total out of range/);
  assert.equal(await countRows(session), 1);
  const boxed = await create();
  await submit(owner, boxed, [90071992547409, 0]);
  await assert.rejects(() => as(owner, 'select public.pc_edit_count_unit($1,$2,$3::jsonb,$4,$5)',
    [boxed, 'A', boxPack, 'Hộp', 101]), codeIs('23514'));
  const unchanged = (await db.query('select drug from inventory_items where session_id=$1', [boxed])).rows[0].drug;
  assert.deepEqual(unchanged.pack, boxPack);
  const audit = (await db.query('select recorded_values,recorded_actual from inventory_counts where session_id=$1', [boxed])).rows[0];
  assert.equal(audit.recorded_values, null);
  assert.equal(audit.recorded_actual, null);
});

test('the run picker lists multiple owned runs and only active permissions, excluding guest links', async () => {
  const first = await create([item('A'),item('B')]), second = await create();
  const runs = async user => (await as(user, 'select * from public.pc_list_inventory_runs()')).rows
    .filter(row=>[first,second].includes(row.id));
  await invite(first);
  await joinGuest(first);
  await submit(owner, first, [1, 0]);
  await submit(member, first, [2, 0]);
  await as(owner, 'select pc_finalize_session($1)', [second]);
  const owned = await runs(owner);
  assert.deepEqual(owned.map(row=>row.id),[first,second]);
  assert.ok(owned[1].closed_at);
  assert.equal(Number(owned[0].total),2);
  assert.equal(Number(owned[0].counted),1);
  assert.deepEqual((await runs(member)).map(row=>row.id),[first]);
  assert.deepEqual(await runs(outsider),[]);
  assert.deepEqual(await runs(guest),[]);
  await assert.rejects(()=>runs(null),codeIs('42501'));
  await as(owner, 'delete from inventory_members where session_id=$1 and email=$2', [first,member.email]);
  assert.deepEqual(await runs(member),[]);
});

test('live comparison is opt-in per session, owner controlled, visible to participants and immutable after closing', async () => {
  const session = await create(), other = await create();
  await invite(session);
  await joinGuest(session);
  const read = async (user, id=session) => (await as(user,
    'select count_stock from inventory_sessions where id=$1', [id])).rows[0]?.count_stock;
  const set = async (user, value) => (await as(user,
    'update inventory_sessions set count_stock=$2::jsonb where id=$1 returning id',
    [session, value === null ? null : JSON.stringify(value)])).rows.length;
  assert.equal(await read(owner), null);
  const totals = [{ids:['A'],amount:0}];
  assert.equal(await set(owner, totals), 1);
  assert.equal(await read(owner, other), null);
  for (const user of [member, guest]) {
    assert.deepEqual(await read(user), totals);
    assert.equal(await set(user, null), 0);
  }
  assert.equal(await read(outsider), undefined);
  await assert.rejects(() => set(owner, {bad:true}), codeIs('23514'));
  assert.equal(await set(owner, null), 1);
  assert.equal(await read(guest), null);
  await as(owner, 'select pc_finalize_session($1)', [session]);
  await assert.rejects(() => set(owner, []), /Finalized/);
});

test('shared breakdown is scoped to the inventory and keeps only current quantities, including a corrected zero', async () => {
  const session=await create([item(),item('B'),item('C')]);
  await invite(session);
  await joinGuest(session);
  const first=await submit(guest,session,[2,0],{note:'private'});
  await submit(owner,session,[4,0]);
  await submit(member,session,[0,13]);
  await submit(guest,session,[0,0],{expected:first.version});
  await submit(guest,session,[0,25],{id:'B'});
  await submit(owner,session,[1,0],{id:'C',note:'account note'});
  const guestItem=await as(guest,'select note,users_email,people from public.pc_inventory_count_snapshot($1,0,1,$2,true)',[session,'C']);
  assert.doesNotMatch(JSON.stringify(guestItem.rows),/account note|@example/);
  const snapshot=async user=>(await as(user,
    'select item_id,actual,people from public.pc_inventory_count_snapshot($1,0,10,null,true)',[session])).rows;
  const rows=await snapshot(guest);
  assert.deepEqual(await snapshot(member),rows);
  assert.deepEqual(await snapshot(owner),rows);
  assert.deepEqual(rows.map(row=>Number(row.actual)),[413,25,100]);
  assert.deepEqual(rows[0].people.map(p=>p.amount),[400,13,0]);
  assert.deepEqual(rows[1].people,[{name:'Synthetic guest',amount:25}]);
  assert.doesNotMatch(JSON.stringify(rows),/@|private|counter_key|user_id/);
  await assert.rejects(()=>snapshot(outsider),codeIs('42501'));
  await assert.rejects(()=>snapshot(null),codeIs('42501'));
  await as(owner,'select pc_share_inventory($1,false)',[session]);
  await assert.rejects(()=>snapshot(guest),codeIs('42501'));
});
