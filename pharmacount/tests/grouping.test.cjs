'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../groups.js');
const dashboard = require('../dashboard.js');

test('Sheet2 codes are matched exactly apart from case and surrounding whitespace', () => {
  const group = code => dashboard.groupName({code, name:'MICHRT203', shelf:'Dịch'});
  assert.equal(group('  michrt203 '), 'Kháng sinh 1.3');
  assert.equal(group('VAEC T201'), 'Kháng sinh 1.3');
  assert.equal(group('VAECT201'), 'Khác');
  assert.equal(group('NEOTET203'), 'Khác', 'First occurrence wins for duplicate codes');
  for (const code of ['FORMAT201', '', 'not-in-catalog', null, undefined]) assert.equal(group(code), 'Khác');
});

test('Sheet2 column O resolves distinct subgroups in numeric order and accepts file aliases', () => {
  const {labels, name, forItem, order} = globalThis.pharmaGroups;
  const codes = ['DIMGT241','A.AMIT201','MICHRT203','STREST207','DUPHAT215','ELPEST201',
    'KACLOT215','NUCATT213','CACLOT203','NUCATT215','HUTHAT213','unknown'];
  assert.deepEqual(codes.map(name), ['Kháng sinh 1.1','Kháng sinh 1.2','Kháng sinh 1.3',
    'Tiêu hóa 2.1','Tiêu hóa 2.2','Tiêu hóa 2.3','Tim mạch 3.1','Tim mạch 3.2','Tim mạch 3.3',
    'Nhóm 4 · Dịch','Nhóm 5 · Tủ lạnh','Khác']);
  assert.deepEqual([...labels].reverse().sort(order), codes.map(name));
  const aliases = [1.1,'1,2','Nhóm 1.3','2.1 Tiêu hóa','TIÊU HÓA 2.2','2.3',
    '3.1','Nhóm 3.2 · Tim mạch',3.3,'4. Dịch','5. Tủ lạnh','Khác'];
  assert.deepEqual(aliases.map(inventoryGroup=>forItem({inventoryGroup})), labels);
});

test('progress groups preserve every lot, worksheet and shelf and follow numeric group order', () => {
  const items = ['unlisted','HUTHAT213','NUCATT215','NUCATT213','DUPHAT215','MICHRT203','MICHRT203']
    .map((code,i) => ({id:String(i), code, lot:'Lot '+i, shelf:'A', sourceSheet:i===6?'Sheet 2':'Sheet 1',
      sourceSheetIndex:i===6?1:0, stock:0}));
  const original = structuredClone(items);
  const counts = {'5':{actual:0}, '2':{actual:1}};
  const summary = dashboard.summarize(items, counts);
  assert.deepEqual(summary.areas.map(a=>a.name), ['Kháng sinh 1.3', 'Tiêu hóa 2.2',
    'Tim mạch 3.2', 'Nhóm 4 · Dịch', 'Nhóm 5 · Tủ lạnh', 'Khác']);
  assert.equal(summary.areas[0].percent, 50);
  assert.equal(summary.areas[3].diff, 1);
  assert.equal(summary.total, 7);
  const info = dashboard.workspaceInfo(items, counts);
  assert.equal(info.shelfCount, 2);
  assert.equal(info.groupCount, 6);
  assert.deepEqual(items, original);
});

test('file groups override the code per row and retain unfamiliar labels',()=>{
 const items=['3. Tim mạch','Khác','', 'Khu riêng'].map((inventoryGroup,i)=>({id:String(i),code:'MICHRT203',inventoryGroup}));
 assert.deepEqual(dashboard.summarize(items,{}).areas.map(g=>g.name),
  ['Kháng sinh 1.3','Nhóm 3 · Tim mạch','Khu riêng','Khác']);
});

test('an existing raw group, a custom numbered group, or a missing value respects file precedence',()=>{
 const code='MICHRT203';
 assert.equal(dashboard.groupName({code,raw:{'Phân nhóm':'3. Tim mạch'}}),'Nhóm 3 · Tim mạch');
 assert.equal(dashboard.groupName({code,inventoryGroup:' 2. Nhóm riêng '}),'2. Nhóm riêng');
 for (const inventoryGroup of ['   ','#N/A']) assert.equal(dashboard.groupName({code,inventoryGroup}),'Kháng sinh 1.3');
});
