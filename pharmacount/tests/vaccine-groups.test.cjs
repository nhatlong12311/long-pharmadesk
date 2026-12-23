'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../groups.js');
const groups=globalThis.pharmaGroups;
const plan=require('../group-plan.js');
const {project}=require('../group-sync.js');
const {summarize}=require('../dashboard.js');

test('Sheet2 column N resolves exact codes independently of shelf assignments',()=>{
  assert.equal(groups.category(' AVU PT205 '),'Vaccin');
  assert.equal(groups.category('AVUPT205'),'');
  assert.equal(groups.category(' adacet201 '),'Vaccin');
  assert.equal(groups.category('VAHEPT205'),'','Vaxcel heparin is not a vaccine');
  assert.equal(groups.category(''),'');
  assert.equal(groups.category('UNKNOWN'),'');
  for(const [code,subgroup] of [
    ['CAPHAT203','HÓA CHẤT'],['GRAFAT201','THUỐC ĐIỀU HÒA MIỄN DỊCH'],
    ['ABEVMT211','THUỐC ĐIỀU TRỊ ĐÍCH'],['ONCOTT203','THUỐC ĐIỀU TRỊ NỘI TIẾT'],
    ['IDRONT201','THUỐC KHÁC']
  ])assert.equal(groups.category(code),'THUỐC ĐIỀU TRỊ UNG THƯ VÀ ĐIỀU HÒA MIỄN DỊCH - '+subgroup);
});

test('a vaccine by code or report category gets a separate dashboard filter even with an old shelf',()=>{
  const rows=[
    {id:'1',code:' adacet201 ',inventoryGroup:'Khác'},
    {id:'2',code:'UNLISTED',vaccine:true,inventoryGroup:'Tủ lạnh'},
    {id:'3',code:'OTHER',inventoryGroup:'Tủ lạnh'},
    {id:'4',code:'VAHEPT205',inventoryGroup:'Khác'}
  ];
  const before=structuredClone(rows);
  assert.equal(groups.name('ADACET201'),'Vắc xin');
  assert.deepEqual(rows.map(groups.forItem),['Vắc xin','Vắc xin','Nhóm 5 · Tủ lạnh','Khác']);
  assert.deepEqual(summarize(rows,{}).areas.map(area=>[area.name,area.total]),
    [['Nhóm 5 · Tủ lạnh',1],['Vắc xin',2],['Khác',1]]);
  assert.deepEqual(rows,before);
});

test('vaccine grouping respects old plan formats and survives account changes',()=>{
  for(const builtin of [groups.legacy,groups.labels.slice(0,-1)]) {
    const saved={builtin:[...builtin],custom:['Vắc xin'],assignments:[['ADACET201','Khác'],['CUSTOM','Vắc xin']]};
    const before=structuredClone(saved);
    const items=[{code:'ADACET201',inventoryGroup:'Khác'},{code:'NEW',vaccine:true}];
    const model=plan.create(saved,items);
    assert.deepEqual(model.labels.filter(x=>x==='Vắc xin'),['Vắc xin']);
    assert.equal(model.info('ADACET201'),'Vắc xin');
    assert.equal(model.info('CUSTOM'),'Vắc xin');
    assert.deepEqual(items.map(model.group),['Vắc xin','Vắc xin']);
    assert.deepEqual(project(items,saved,true).map(groups.forItem),['Vắc xin','Vắc xin']);
    assert.throws(()=>model.edit({type:'assign',code:'ADACET201',name:'Khác'}),/Vắc xin/);
    assert.throws(()=>model.edit({type:'remove',from:'Vắc xin'}),/Vắc xin/);
    const edit=model.edit({type:'add',name:'Nhóm mới'});
    assert.equal(edit.plan.builtin.length,11);
    assert.equal(plan.create(edit.plan).info('CUSTOM'),'Vắc xin');
    assert.deepEqual(saved,before);
  }
});
