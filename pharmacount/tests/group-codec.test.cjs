'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {gzipSync} = require('node:zlib');
require('../groups.js');
require('../group-plan.js');
const codec = require('../group-codec.js');
const {encode, decode} = codec;
const defaults = globalThis.pharmaGroups.labels.slice(0, -1);
const base = () => ({builtin:[...defaults], custom:[], assignments:[]});
const compressed = data => '1z' + gzipSync(data).toString('base64');

test('default labels are implicit and no group settings round-trip as null', async () => {
  assert.equal(codec, globalThis.inventoryGroupCodec);
  assert.equal(await decode(await encode(null)), null);
  const text = await encode(base());
  assert.equal(text.slice(0, 2), '2:');
  assert.ok(Buffer.byteLength(text) < 20);
  assert.deepEqual(await decode(text), base());
});

test('version one keeps the five original family and custom label indexes on old accounts', async () => {
  const payload = '[[],["Kệ A"],["A",1,"B",6]]';
  const old = {builtin:[...globalThis.pharmaGroups.legacy], custom:['Kệ A'],
    assignments:[['A','Nhóm 1 · Kháng sinh'],['B','Kệ A']]};
  assert.deepEqual(await decode(compressed(payload)), old);
  assert.deepEqual(await decode('1:' + payload), old);
  assert.equal(await encode(old), '1:' + payload);
  assert.deepEqual((await decode('2:' + payload)).assignments, [['A','Kháng sinh 1.1'],['B','Tiêu hóa 2.3']]);
});

test('renamed and retired slots, explicit Khác and custom labels preserve exact codes and order', async () => {
  const plan = {
    builtin:['Tủ lạnh riêng', null, ...defaults.slice(2)],
    custom:['Kệ “A”'],
    assignments:[['A  /B.001','Tủ lạnh riêng'], ['0009','Kệ “A”'], ['__PROTO__','Khác'], ['Đ-01',defaults[3]]]
  };
  const before = structuredClone(plan);
  const text = await encode(plan);
  assert.deepEqual(await decode(text), before);
  assert.deepEqual(plan, before);
  assert.ok(!text.includes(defaults[3]));
  assert.equal(globalThis.inventoryGroupPlan.create(await decode(text)).info('0009'), 'Kệ “A”');
});

test('a large plan uses gzip when this saves bytes and needs no drug catalog', async () => {
  const plan = {...base(), custom:['Nhóm điều trị']};
  for (let i = 0; i < 850; i++) plan.assignments.push(['D' + String(i).padStart(8, '0'), plan.custom[0]]);
  const text = await encode(plan);
  assert.equal(text.slice(0, 2), '2z');
  assert.ok(Buffer.byteLength(text) <= 2600);
  assert.deepEqual(await decode(text), plan);
});

test('the preference limit counts UTF-8 bytes exactly, even without native compression', async t => {
  const original = globalThis.CompressionStream;
  t.after(() => { globalThis.CompressionStream = original; });
  globalThis.CompressionStream = undefined;
  const plan = {...base(), custom:['Đ'.repeat(1200)]};
  const first = await encode(plan);
  plan.custom[0] += 'X'.repeat(2600 - Buffer.byteLength(first));
  const full = await encode(plan);
  assert.equal(Buffer.byteLength(full), 2600);
  assert.deepEqual(await decode(full), plan);
  plan.custom[0] += 'X';
  await assert.rejects(encode(plan), {code:'GROUP_PLAN_TOO_LARGE'});
  await assert.rejects(decode(full + ' '), /không hợp lệ/);
});

test('a catalog-sized plan that remains too large after compression is rejected without truncation', async () => {
  const plan = base();
  for (let i = 0; i < 5700; i++) plan.assignments.push(['DRUG-' + i, defaults[i % defaults.length]]);
  await assert.rejects(encode(plan), {code:'GROUP_PLAN_TOO_LARGE', message:/dung lượng/});
  assert.equal(plan.assignments.length, 5700);
});

test('invalid plans, unknown versions, damaged gzip and unbounded expansion are refused', async () => {
  await assert.rejects(encode({...base(), assignments:[['A','unknown']]}), /không hợp lệ/);
  for (const text of [undefined, null, {}, '', '3:[[],[],[]]', '1:[]', '1:[1,2,3]', '1:[[],[],["A"]]',
    '1:[[null],[],["X",1]]', '1:[[],[],["X",-1]]', '1:[[],[],["X","1"]]', '1:[[],[],["X",99]]',
    '1:[[],[],["A",1,"A",2]]', '1:[[],["Khác"],[]]', '1z!', '1zAAAA',
    compressed('not json'), compressed(' '.repeat(300000) + 'null')]) {
    await assert.rejects(decode(text), /không hợp lệ/);
  }
});
