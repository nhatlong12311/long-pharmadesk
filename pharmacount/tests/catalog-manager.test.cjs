'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../groups.js');
const rules = require('../group-plan.js');
const {apply} = require('../catalog-manager.js');
const {validateBackup} = require('../storage.js');
globalThis.pharmaCatalog = require('../catalog.js').create([
  ['TEST001','Thuốc mẫu','','1 mg','Viên','Hộp 2 vỉ x 10 viên','']
]);

const start = {source:'local',items:[],counts:{}};
const add = {type:'addDrug',code:' test001 ',drugName:'Thuốc mẫu',unit:'Viên',strength:'1 mg',name:'Khác'};

test('additions validate identities, stocks and existing catalog profiles before a write',()=>{
  const run=apply(start,add);
  const [item]=run.items;
  assert.equal(item.code,'TEST001');
  assert.equal(item.stock,null);
  assert.deepEqual(item.pack.map(x=>x.factor),[20,1,10]);
  const second=apply(run,{...add,code:'002',stock:'0'});
  assert.equal(second.items[1].stock,0);
  assert.notEqual(second.items[1].id,item.id);
  assert.equal(run.items.length,1);
  assert.throws(()=>apply(run,add),/đã có/);
  for(const fields of [{code:' '},{unit:''},{strength:'2 mg'},{drugName:'Tên khác'},{stock:-1},{stock:'1.5'}])
    assert.throws(()=>apply(start,{...add,...fields}));
  assert.deepEqual(start.items,[]);
});

test('group edits preserve saved zero counts, balances, history and original source names',()=>{
  const row=apply(start,add).items[0];
  row.raw['Tên theo báo cáo']='THUỐC MẪU, 1 mg';
  const run={...start,items:[row],counts:{[row.id]:{values:[0,0,0],actual:0,history:[]}},
    nxtReport:{name:'TON.xlsx',rows:[]}};
  const changed=apply(apply(run,{type:'add',name:'Tủ A'}),{type:'assign',code:row.code,name:'Tủ A'});
  assert.equal(changed.counts,run.counts);
  assert.equal(changed.nxtReport,run.nxtReport);
  assert.equal(changed.items[0].id,row.id);
  assert.equal(changed.items[0].raw['Tên theo báo cáo'],row.raw['Tên theo báo cáo']);
  const copy=validateBackup(JSON.parse(JSON.stringify(changed)));
  assert.equal(rules.create(copy.groupPlan).group({code:'TEST001'}),'Tủ A');
  assert.throws(()=>validateBackup({...copy,groupPlan:{}}),{code:'INVALID_BACKUP'});
  assert.throws(()=>apply(copy,{type:'deleteDrug',id:row.id}),/đã kiểm/);
});

test('rejects edits on shared or closed runs and creation of duplicate merged stock rows',()=>{
  for (const run of [{...start,source:'cloud'},{...start,closedAt:'today'}])
    assert.throws(()=>apply(run,add));
  const row={code:'a',codes:['a','test001'],label:'Tên trong báo cáo',unit:'viên',amount:12,sourceCount:2};
  const run={...start,items:[{id:'1',code:'A'}],nxtReport:{rows:[row]}};
  assert.throws(()=>apply(run,add),/đã được gộp/);
  assert.throws(()=>apply(run,{...add,code:'003',drugName:'Tên trong báo cáo'}),/đã được gộp/);
  const deleted=apply(run,{type:'deleteDrug',id:'1'});
  assert.equal(deleted.items.length,0);
  assert.equal(deleted.nxtReport,run.nxtReport);
  assert.equal(run.items.length,1);
});

test('same stock label can be added at a distinct strength without accepting a duplicate code',()=>{
  const row={code:'a',codes:['a','b'],label:add.drugName,unit:'viên',strength:'2 mg',amount:12,sourceCount:2};
  const run={...start,items:[{id:'1',code:'A'}],nxtReport:{rows:[row]}};
  assert.equal(apply(run,add).items[1].strength,'1 mg');
  assert.throws(()=>apply(run,{...add,code:'B'}),/đã được gộp/);
  assert.throws(()=>apply(run,{...add,code:'C',strength:'2 MG'}),/đã được gộp/);
});
