'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {testDatabase, queryAs} = require('./test-db.cjs');
require('../groups.js');
const groups = require('../group-plan.js');

const account = email => ({sub: randomUUID(), email, is_anonymous: false});
const alice = account('a@example.test'), bob = account('b@example.test');
const guest = {...account(''), is_anonymous: true};
const pending = {...account('pending@example.test'), email_verified: false};
const empty = {revision: 0, plan: null};
const first = groups.create().edit({type: 'remove', from: 'Tim mạch 3.2'}).plan;
const second = groups.create(first).edit({type: 'add', name: 'Kệ A'}).plan;
const assigned = groups.create(second).edit({type: 'assign', code: '0001', name: 'Kệ A'}).plan;
let db;
test.before(async () => { db = await testDatabase([alice, bob, guest, pending]); });
test.after(async () => { if (db) await db.close(); });
const as = (user, sql, params) => queryAs(db, user, sql, params);
const read = async user => (await as(user, 'select public.pc_read_group_plan() result')).rows[0].result;
const save = async (user, expected, plan) => (await as(user,
  'select public.pc_save_group_plan($1,$2::jsonb) result', [expected, plan])).rows[0].result;

test('only a verified account can read or write its preferences, even before the first save', async () => {
  for (const user of [null, {}, guest, {...guest, is_anonymous: false}, {...alice, is_anonymous: true},
    {...pending, user_metadata: {email_verified: true}}]) {
    await assert.rejects(read(user), {code: '42501'});
    await assert.rejects(save(user, 0, first), {code: '42501'});
  }
});

test('first save and stale device retries return the winning plan and preserve account isolation', async () => {
  assert.deepEqual(await read(alice), empty);
  assert.deepEqual(await save(alice, 1, assigned), {...empty, conflict: true});
  const initial = {revision: 1, plan: first};
  assert.deepEqual(await save(alice, 0, first), initial);
  assert.deepEqual(await save(alice, 0, second), {...initial, conflict: true});
  assert.deepEqual(await read(bob), empty);
  assert.deepEqual(await save(bob, 0, second), {revision: 1, plan: second});
  const updated = {revision: 2, plan: assigned};
  assert.deepEqual(await save(alice, 1, assigned), updated);
  assert.deepEqual(await save(alice, 1, second), {...updated, conflict: true});
  assert.deepEqual(await read(alice), updated);
  assert.deepEqual(await read(bob), {revision: 1, plan: second});
  assert.deepEqual((await as(alice, 'select owner_id from pharmacount_private.group_plans')).rows,
    [{owner_id: alice.sub}]);
  assert.deepEqual((await as(alice, 'select * from public.pc_list_inventory_runs()')).rows, []);
});

test('authenticated clients cannot bypass revision checks with direct table writes', async () => {
  for (const sql of [
    'insert into pharmacount_private.group_plans values(auth.uid(),1,\'{}\')',
    'update pharmacount_private.group_plans set revision = 9',
    'delete from pharmacount_private.group_plans'
  ]) await assert.rejects(as(alice, sql), {code: '42501'});
  await assert.rejects(as(null, 'select * from pharmacount_private.group_plans'), {code: '42501'});
});

test('malformed requests leave the last valid revision untouched', async () => {
  const old = await read(bob);
  for (const revision of [-1, null]) await assert.rejects(save(bob, revision, assigned), {code: '22023'});
  for (const plan of [null, {}, [], {...first, extra: []}, {...first, builtin: []},
    {...first, builtin: [1, 2, 3, 4, 5]}, {...first, custom: [null]}, {...first, assignments: {}},
    {...first, assignments: [['A']]}, {...first, assignments: [['A', 'Khác', 1]]},
    {...first, assignments: [[1, 'Khác']]}]) {
    await assert.rejects(save(bob, old.revision, plan), {code: '22023'});
  }
  assert.deepEqual(await read(bob), old);
});

test('a five-slot account plan is still accepted and can be edited into eleven slots', async () => {
  const {revision} = await read(bob);
  const plan = {builtin:[...globalThis.pharmaGroups.legacy],custom:['Tủ A'],assignments:[['A','Tủ A']]};
  assert.deepEqual(await save(bob, revision, plan), {revision:revision+1, plan});
  const updated = groups.create((await read(bob)).plan).edit({type:'add',name:'Kệ B'}).plan;
  assert.equal(updated.builtin.length, 11);
  assert.deepEqual(updated.assignments, plan.assignments);
  assert.deepEqual(await save(bob, revision+1, updated), {revision:revision+2, plan:updated});
});
