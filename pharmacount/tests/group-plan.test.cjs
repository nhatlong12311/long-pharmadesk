'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../groups.js');
const api = require('../group-plan.js');
const {create, validate} = api;
const {labels, legacy, forItem} = globalThis.pharmaGroups;
const runtimeLabels = [...labels.slice(0,-1), 'Ung thư', 'Vắc xin', 'Khác'];
const antibiotics = labels[2], digestion = labels[4], cardiac = labels[6];
const reload = state => create(JSON.parse(JSON.stringify(state.plan)), state.items);

test('uses the existing groups for codes and explicit file groups, including prior raw rows', () => {
  assert.equal(globalThis.inventoryGroupPlan, api);
  assert.deepEqual(create().labels, runtimeLabels);
  const model = create(null, [{inventoryGroup:' Tủ   10 '}, {raw:{'Phân nhóm':'Tủ 2'}}]);
  assert.deepEqual(model.labels, [...labels.slice(0, -1), 'Tủ 2', 'Tủ 10', 'Ung thư', 'Vắc xin', 'Khác']);
  assert.equal(model.info('  michrt203 '), antibiotics);
  assert.equal(model.info('unknown'), 'Khác');
  assert.equal(model.group({code:'MICHRT203', inventoryGroup:'2.1'}), 'Tiêu hóa 2.1');
  assert.equal(model.group({code:'MICHRT203', raw:{'Phân nhóm':'Khác'}}), 'Khác');
  assert.equal(model.group({code:'MICHRT203', inventoryGroup:'#N/A'}), antibiotics);
});

test('five-slot backups split unchanged families without losing explicit assignments or existing rows', () => {
  const old = {builtin:[...legacy], custom:['Kệ A'], assignments:[['A',legacy[0]],['B','Kệ A'],['C','Khác']]};
  const before = structuredClone(old);
  assert.equal(validate(old), old);
  const model = create(old);
  assert.equal(model.info('DIMGT241'), 'Kháng sinh 1.1');
  assert.equal(model.info('MICHRT203'), antibiotics);
  assert.equal(model.group({code:'MICHRT203',raw:{'Phân nhóm':legacy[0]}}), legacy[0]);
  const state = model.edit({type:'add',name:'Tủ D'});
  assert.deepEqual(state.plan.builtin, labels.slice(0,-1));
  assert.deepEqual(state.plan.assignments, old.assignments);
  assert.equal(reload(state).info('A'), legacy[0]);
  assert.equal(reload(state).info('B'), 'Kệ A');
  assert.equal(reload(state).info('C'), 'Khác');
  assert.deepEqual(old, before);
});

test('retired and renamed families span all their new slots and remain editable as one group', () => {
  const old = {builtin:['Tủ A',null,legacy[2],legacy[3],'Kho lạnh'], custom:[], assignments:[['X','Tủ A']]};
  const model = create(old);
  assert.equal(model.labels.filter(name=>name==='Tủ A').length, 1);
  for (const code of ['STREST207','DUPHAT215','ELPEST201']) assert.equal(model.info(code), 'Khác');
  assert.equal(model.info('HUTHAT213'), 'Kho lạnh');
  assert.equal(model.info('NUCATT215'), legacy[3]);
  const renamed = model.edit({type:'rename',from:'Tủ A',name:'Tủ 1'});
  const removed = reload(renamed).edit({type:'remove',from:'Tủ 1'});
  for (const code of ['DIMGT241','A.AMIT201','MICHRT203','X']) {
    assert.equal(model.info(code),'Tủ A');
    assert.equal(reload(renamed).info(code),'Tủ 1');
    assert.equal(reload(removed).info(code),'Khác');
  }
  assert.equal(reload(removed).info('KACLOT215'), cardiac);
});

test('assign and reset change all lots of one code, preserve unrelated fields and never mutate old data', () => {
  const items = [
    {id:'1', code:' vaec t201 ', lot:'A', inventoryGroup:'Khác', raw:{'Phân nhóm':'Khác', x:1}, stock:23},
    {id:'2', code:'VAEC T201', lot:'B', raw:{'Phân nhóm':'3.1'}, pack:[{name:'Hộp', factor:12}]},
    {id:'3', code:'VAECT201', lot:'A'}
  ];
  const before = structuredClone(items);
  const added = create(null, items).edit({type:'add', name:' Tủ   cấp cứu '});
  const originalPlan = structuredClone(added.plan);
  const model = reload(added);
  const assigned = model.edit({type:'assign', code:'vaec t201', name:'Tủ cấp cứu'});
  assert.deepEqual(added.plan, originalPlan);
  assert.equal(model.info('VAEC T201'), antibiotics);
  assert.deepEqual(items, before);
  assert.deepEqual(assigned.items, [
    {...items[0], inventoryGroup:'Tủ cấp cứu', raw:{x:1, 'Phân nhóm':'Tủ cấp cứu'}},
    {...items[1], inventoryGroup:'Tủ cấp cứu', raw:{'Phân nhóm':'Tủ cấp cứu'}}, items[2]
  ]);
  const after = reload(assigned);
  assert.equal(after.group({code:'VAEC T201'}), 'Tủ cấp cứu');
  assert.equal(after.group({code:'VAECT201'}), 'Khác');
  assert.equal(after.group({code:'VAEC T201', raw:{'Phân nhóm':'Khác'}}), 'Khác');
  assert.equal(after.group({code:'VAEC T201', inventoryGroup:'3.1'}), cardiac);
  const reset = after.edit({type:'reset', code:' VAEC T201 '});
  assert.deepEqual(reset.items.map(forItem), [antibiotics, antibiotics, 'Khác']);
  assert.equal(reset.items[1].raw['Phân nhóm'], antibiotics);
  assert.deepEqual(reset.plan.assignments, []);
  assert.equal(after.info('VAEC T201'), 'Tủ cấp cứu');
});

test('renaming and retiring a builtin affects existing rows, assigned codes and later imports', () => {
  const rows = [{code:'MICHRT203'}, {code:'B', inventoryGroup:'1.3'}, {code:'DUPHAT215'}];
  let state = create(null, rows).edit({type:'assign', code:'DUPHAT215', name:antibiotics});
  state = reload(state).edit({type:'rename', from:antibiotics, name:'Tủ xanh'});
  assert.deepEqual(state.items.map(forItem), ['Tủ xanh', 'Tủ xanh', 'Tủ xanh']);
  assert.equal(reload(state).info('VAEC T201'), 'Tủ xanh');
  assert.equal(reload(state).info('DUPHAT215'), 'Tủ xanh');
  assert.ok(!reload(state).labels.includes(antibiotics));
  state = reload(state).edit({type:'remove', from:'Tủ xanh'});
  assert.deepEqual(state.items.map(forItem), ['Khác','Khác','Khác']);
  const next = create(state.plan, [{code:'MICHRT203'}]);
  assert.ok(!next.labels.includes('Tủ xanh') && !next.labels.includes(antibiotics));
  assert.equal(next.info('VAEC T201'), 'Khác');
  assert.equal(next.info('DIMGT241'), 'Kháng sinh 1.1');
  assert.equal(next.info('DUPHAT215'), 'Khác');
  assert.equal(reload(next.edit({type:'reset', code:'DUPHAT215'})).info('DUPHAT215'), digestion);
  assert.equal(globalThis.pharmaGroups.name('MICHRT203'), antibiotics);
});

test('custom group from a file survives assignment, rename, removal and safe JSON round trips', () => {
  let state = create(null, [{code:'A', raw:{'Phân nhóm':'Tủ 7'}}])
    .edit({type:'assign', code:'__proto__', name:'Tủ 7'});
  assert.equal(create(state.plan).info('__proto__'), 'Tủ 7');
  state = reload(state).edit({type:'rename', from:'Tủ 7', name:'Kệ A'});
  assert.equal(reload(state).info('__proto__'), 'Kệ A');
  assert.equal(state.items[0].raw['Phân nhóm'], 'Kệ A');
  state = reload(state).edit({type:'remove', from:'Kệ A'});
  assert.equal(reload(state).info('__proto__'), 'Khác');
  assert.equal(state.items[0].inventoryGroup, 'Khác');
  assert.deepEqual(reload(state).labels, runtimeLabels);
});

test('rejects duplicate, empty, reserved and unknown group names and invalid operations', () => {
  const model = create(null, [{inventoryGroup:'Kệ A'}]);
  for (const name of ['', '  ', 'Khác', 'khác', '#N/A', 'kệ  A ', 'Nhóm 1', '1.3', 'Kháng sinh', null]) {
    assert.throws(() => model.edit({type:'add', name}));
    assert.throws(() => model.edit({type:'rename', from:cardiac, name}));
  }
  for (const action of [{type:'rename', from:'Khác', name:'Tủ 1'}, {type:'remove', from:'Khác'},
    {type:'assign', code:'A', name:'Không có'}, {type:'reset', code:' '}, {type:'remove', from:'Không có'},
    {type:'unknown'}]) assert.throws(() => model.edit(action));
});

test('invalid saved plans fail before an edit can affect the inventory', () => {
  const {plan} = create().edit({type:'add', name:'Kệ A'});
  assert.equal(validate(plan), plan);
  assert.equal(validate(null), null);
  for (const bad of [false, 1, [], {}, {...plan, builtin:[]}, {...plan, builtin:[...labels]},
    {...plan, custom:['Khác']}, {...plan, custom:['Kệ A','kệ a']}, {...plan, custom:['1.3']},
    {...plan, assignments:[['A','No such group']]}, {...plan, assignments:[['','Khác']]},
    {...plan, assignments:[['X','Khác'],['X','Kệ A']]}, {...plan, assignments:{}}]) {
    assert.throws(() => validate(bad));
    assert.throws(() => create(bad));
  }
});
