'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const nxt = require('../nxt.js');
const worker = fs.readFileSync(path.join(__dirname, '../pack-worker.js'), 'utf8');

test('NXT reads all recognized sheets including mixed hospital and ordinary layouts', () => {
  const grids = {
    'Bìa': [['Báo cáo']],
    'Kho A': [['Mã thuốc', 'Số lô', 'ĐVT', 'Tồn cuối'], ['A', 'LOT1', 'Viên', 10]],
    'Kho B': [['', 'STT', 'Mã dược', 'Tên thuốc', 'ĐVT', '', '', '', '', '', '', '', 'S.Lượng', 'Thành tiền'],
      [1, 'B', 'Thuốc B', '', 'Lọ', '', '', '', '', '', '', '', 0, 0]],
    'Kho C': [['Mã thuốc', 'Số lô', 'ĐVT', 'Tồn cuối'], ['A', 'LOT1', 'Viên', -3]]
  };
  const rows = nxt.read({SheetNames: Object.keys(grids),
    Sheets: Object.fromEntries(Object.keys(grids).map(name => [name, {name}]))},
    {utils: {sheet_to_json: sheet => grids[sheet.name]}});
  assert.deepEqual(rows.map(({code, amount}) => [code, amount]), [['a', 10], ['b', 0], ['a', -3]]);
  const compared = nxt.compare(rows, [{id: 'A', code: 'A', lot: 'LOT1', unit: 'Viên'},
    {id: 'B', code: 'B', unit: 'Lọ'}], {A: {actual: 7}, B: {actual: 0}});
  assert.deepEqual(compared.map(row => [row.amount, row.delta, row.reason]), [[7, 0, 'Khớp'], [0, 0, 'Khớp']]);
});

test('pack inference never treats intermediate containers as base units or guesses ambiguous descriptions', () => {
  const fixtures = [
    ['A', 'Viên', 'Hộp 2 chai x 100 viên', '', 0],
    ['B', 'Viên', 'Hộp 10 gói x 10 viên', '', 0],
    ['C', 'Viên', 'Hộp 10 lọ', '', 0],
    ['D', 'Viên', 'Hộp 10 vỉ x 10 viên', '', 100],
    ['E', 'Lọ', 'Hộp 1 lọ', '', 1],
    ['F', 'Viên', 'Hộp 10 viên, 20 viên', '', 0],
    ['G', 'Viên', 'Hộp 10 viên', '1.5', 0],
    ['H', 'Viên', 'Hộp 2 chai x 100 viên', 200, 200]
  ];
  const rows = [['Mã thuốc', 'Tên thuốc', 'ĐVT', 'Quy cách', 'Hệ số quy đổi'],
    ...fixtures.map(([code, unit, pack, explicit]) => [code, 'Thuốc thử', unit, pack, explicit])];
  const messages = [];
  const context = {self: {postMessage: message => messages.push(message)}, inventoryCatalog: require("../catalog.js"), importScripts: () => {},
    XLSX: {read: () => ({SheetNames: ['Danh mục'], Sheets: {'Danh mục': {'!ref': 'A1:E9'}}}),
      utils: {decode_range: () => ({e: {r: 8, c: 4}}), sheet_to_json: () => rows}}};
  vm.createContext(context); vm.runInContext(worker, context);
  context.self.onmessage({data: {buffer: new ArrayBuffer(1), codes: fixtures.map(row => row[0])}});
  const result = messages.find(message => message.type === 'done');
  assert.ok(result);
  assert.deepEqual(Array.from(result.entries, entry => entry.factor), fixtures.map(row => row[4]));
  assert.equal(result.entries.find(entry => entry.code === 'D').blister, 10);
});
