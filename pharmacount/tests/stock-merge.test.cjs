'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const nxt=require('../nxt.js');
global.inventoryCatalog=require('../catalog.js');
require('../catalog-data.js');
const fleet205=['FLENET205','Fleet Enema, (19g + 7g)/118ml;118ml, Mỹ','Chai',48];
const fleet207=['FLENET207','Fleet Enema, (19g+7g)/118ml; 133ml, Mỹ','Chai',190];
const stock=(...rows)=>nxt.tonKho([{name:'Kho',index:0,grid:[
  ['','','STT','Mã dược','ĐVT','','','','Xuất','Tồn cuối'],
  ...rows.map(([code,name,unit,n],i)=>[i+1,code,'',name,unit,0,0,0,0,n])
]}]);
const item={id:'ke',code:fleet207[0],unit:'Chai',name:fleet207[1],stock:235,
  raw:{'Tên theo báo cáo':fleet207[1],'Hàm lượng tra cứu':'(19g+7g)/118ml; 133ml',
       'Số dòng gộp':2,'Mã gộp':'FLENET207 + FLENET205'}};
test('Fleet uses just the incoming balances, whichever code is still in stock',()=>{
 for(const rows of [stock(fleet205,fleet207),stock(fleet207,fleet205),[...stock(fleet207),...stock(fleet205)]]){
  const result=nxt.compare(rows,[item],{ke:{actual:240}});
  assert.equal(result.length,1);
  const [r]=result;
  assert.deepEqual([r.amount,r.actual,r.delta,r.sourceCount,r.codes.length],[238,240,2,2,2]);
 }
 assert.equal(stock(fleet205,fleet207).length,1);
 for(const row of [fleet205,fleet207,[...fleet205.slice(0,3),0]]){
  const [result]=nxt.compare(stock(row),[item],{ke:{actual:240}});
  assert.equal(result.amount,row[3]);
  assert.equal(result.actual,240);
 }
});
test('Plain NXT uses stored members once and keeps lot and unit protections',()=>{
 const rows=[{code:'flenet205',unit:'chai',lot:'',amount:48},{code:'flenet207',unit:'chai',lot:'',amount:187}];
 const counts={ke:{actual:240}};
 const result=nxt.compare(rows,[item],counts);
 assert.equal(result.length,1);
 assert.equal(result[0].delta,5);
 assert.equal(nxt.compare([{...rows[0],unit:'lọ'},rows[1]],[item],counts)[0].actual,null);
 assert.equal(nxt.compare([{...rows[0],lot:'abc'},rows[1]],[item],counts).length,2);
});
test('Only exact verified presentations merge, even without catalogue strength',()=>{
 const pair=(codes,name,unit)=>stock(...codes.map(c=>[c,name,unit,1]));
 assert.equal(pair(['SUGAMT207','SUGAMT209'],'Sugam-BFS, 100mg/ml, Việt Nam','Ống').length,2);
 assert.equal(pair(['ERVCPT203','ERVCPT205'],'Ertapenem VCP, 1g, Việt Nam','Lọ').length,1);
 assert.equal(stock(fleet207,[fleet205[0],fleet205[1].replace('118ml;118','118ml;250'),'Chai',1]).length,2);
 assert.equal(stock(fleet205,[fleet207[0],fleet207[1],'Lọ',3]).length,2);
 assert.equal(stock(['KACLOT211','Kali clorid 10%, 1g/10ml, Việt Nam','Ống',172],
  ['POCHLT205','Potassium Chloride Proamp 0,10g/ml, 1g/10ml, Pháp','Ống',11262],
  ['KACLOT215','Kali Clorid, 500mg, Việt Nam','Viên',59355]).length,3);
});
test('Merged reports survive backup validation when the representative lacks a catalogue entry',()=>{
 const storage=require('../storage.js');
 const rows=stock(['ERVCPT205','Ertapenem VCP, 1g, Việt Nam','Lọ',131],
                  ['ERVCPT203','Ertapenem VCP, 1g, Việt Nam','Lọ',0]);
 assert.equal(rows[0].strength,'1g');
 assert.doesNotThrow(()=>storage.validateNxt({name:'Kho',rows}));
});
test('Glypressin groups both spellings, including a single-code inventory and split rows',()=>{
 const a=['GLYPRT203','Glypressin, 1mg (tương đương Terlipressin 0,86mg), ĐỨC','Lọ',46];
 const b=['GLYPRT205','Glypressin 1mg (tương đương Terlipressin 0,86mg)','Lọ',118];
 const old={id:'ke',code:a[0],name:a[1],unit:a[2],stock:33};
 const counts={ke:{actual:180}};
 const rows=stock(a,[a[0],b[1],'Lọ',138],b);
 assert.equal(rows.length,1);
 assert.equal(rows[0].sourceCount,3);
 assert.equal(rows[0].amount,302);
 for(const data of [stock(a,b),stock(b,a),[...stock(b),...stock(a)],
  [a,b].map(([code,label,unit,amount])=>({code:code.toLowerCase(),unit,lot:'',amount,label}))]){
  const result=nxt.compare(data,[old],counts);
  assert.equal(result.length,1);
  assert.deepEqual([result[0].amount,result[0].actual,result[0].delta],[164,180,16]);
 }
 assert.equal(nxt.compare(stock(b),[old],counts)[0].amount,118);
 assert.equal(stock(a,[b[0],b[1].replace('1mg','2mg'),'Lọ',8]).length,2);
 assert.equal(stock(a,[b[0],b[1],'Ống',8]).length,2);
});
