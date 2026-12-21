'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../groups.js');
const dashboard = require('../dashboard.js');

test('Sheet2 codes are matched exactly apart from case and surrounding whitespace', () => {
  const group = code => dashboard.groupName({code, name:'MICHRT203', shelf:'Dịch'});
  assert.equal(group('  michrt203 '), 'Nhóm 1 · Kháng sinh');
  assert.equal(group('VAEC T201'), 'Nhóm 1 · Kháng sinh');
  assert.equal(group('VAECT201'), 'Khác');
  assert.equal(group('NEOTET203'), 'Khác', 'First occurrence wins for duplicate codes');
  for (const code of ['FORMAT201', '', 'not-in-catalog', null, undefined]) assert.equal(group(code), 'Khác');
});

test('progress groups preserve every lot, worksheet and shelf and follow numeric group order', () => {
  const items = ['unlisted','HUTHAT213','NUCATT215','NUCATT213','DUPHAT215','MICHRT203','MICHRT203']
    .map((code,i) => ({id:String(i), code, lot:'Lot '+i, shelf:'A', sourceSheet:i===6?'Sheet 2':'Sheet 1',
      sourceSheetIndex:i===6?1:0, stock:0}));
  const original = structuredClone(items);
  const counts = {'5':{actual:0}, '2':{actual:1}};
  const summary = dashboard.summarize(items, counts);
  assert.deepEqual(summary.areas.map(a=>a.name), ['Nhóm 1 · Kháng sinh', 'Nhóm 2 · Tiêu hóa',
    'Nhóm 3 · Tim mạch', 'Nhóm 4 · Dịch', 'Nhóm 5 · Tủ lạnh', 'Khác']);
  assert.equal(summary.areas[0].percent, 50);
  assert.equal(summary.areas[3].diff, 1);
  assert.equal(summary.total, 7);
  const info = dashboard.workspaceInfo(items, counts);
  assert.equal(info.shelfCount, 2);
  assert.equal(info.groupCount, 6);
  assert.deepEqual(items, original);
});
