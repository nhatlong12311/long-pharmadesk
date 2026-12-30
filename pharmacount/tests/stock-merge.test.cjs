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

test('Supplemental rows add to the original code without reusing a saved balance',()=>{
 const pairs=[
  ['ORSOFT201','Orkan SoftCapsule, 0,25mcg, Korea','Orkan SoftCapsule 0,25mcg','Viên',4727,5],
  ['NOVEWT209','Novewel 40, 40mg, Việt Nam','Novewel 40 40mg','Viên',6,33],
  ['SAVALT207','SaVi Valsartan Plus HCT 80/12.5, 80mg + 12,5mg, Việt Nam',
    'SaVi Valsartan Plus HCT 80/12.5 80mg + 12,5mg','Viên',2370,41],
  ['OPIPHT205','Opiphine, 10mg/ml, GERMANY','Opiphine 10mg/ml','Ống',10,207]
 ];
 for(const [code,label,other,unit,a,b] of pairs){
  const x=[code,label,unit,a],y=[code.toLowerCase(),other,unit,b];
  const item={id:'i',code,unit,stock:888,raw:{'Tên theo báo cáo':label,'Hàm lượng tra cứu':stock(x)[0].strength}};
  for(const data of [stock(x,y),stock(y,x),[...stock(x),...stock(y)]]){
   const rows=nxt.compare(data,[item],{i:{actual:a+b}});
   assert.equal(rows.length,1);
   assert.deepEqual([rows[0].amount,rows[0].sourceCount,rows[0].delta],[a+b,2,0]);
  }
  assert.equal(nxt.compare(stock(y),[item],{i:{actual:b}})[0].delta,0);
 }
});
test('Same trade name, dose, volume and unit allow new codes and representative changes',()=>{
 const a=['ADAGUT203','Adrenaline aguettant 0.1mg/ml, 1mg/10ml, Pháp','Bơm tiêm',68];
 const b=['ADAGUT201','Adrenaline aguettant 0.1mg/ml 1mg/10ml','Bơm tiêm',13];
 const [merged]=stock(a,b);
 assert.equal(merged.amount,81);
 const item={id:'i',code:a[0],unit:a[2],raw:{'Tên theo báo cáo':a[1],'Hàm lượng tra cứu':merged.strength}};
 assert.equal(nxt.compare(stock(b),[item],{i:{actual:13}})[0].delta,0);
 assert.equal(stock(['MIMG/T203','Mikrobiel 400mg/250ml, 400mg, Hy Lạp','Chai',164],
                    ['MIMG/T205','Mikrobiel 400mg/250ml, 400mg/250ml, Hy Lạp','Chai',328])[0].amount,492);
 assert.equal(stock(['CEGT281','Cefamandol 1g, 1g, Việt Nam','Lọ',20],
                    ['CEGT295','Cefamandol 1g, 1g, Việt Nam','Lọ',14])[0].amount,34);
});
test('Identical names and strengths do not erase container volumes or split old counts',()=>{
 const label='Dianeal Low Calcium (2.5mEq/l) Peritoneal Dialysis Solution with 2.5% Dextrose';
 const rows=stock(['DILOWT223',label,'Túi',22],['DILOWT221',label,'Túi',126]);
 assert.deepEqual(rows.map(x=>x.fill),[5000,2000]);
 const item={id:'i',code:'DILOWT223',unit:'Túi',name:label,raw:{'Tên theo báo cáo':label,
  'Hàm lượng tra cứu':rows[0].strength,'Số dòng gộp':2}};
 for(const ids of ['', 'DILOWT223 + DILOWT221']){
  item.raw['Mã gộp']=ids;
  assert.ok(nxt.compare(rows,[item],{i:{actual:148}}).every(r=>!r.matches.length && /kiểm riêng/.test(r.reason)));
 }
 assert.equal(stock(['BACOMT201','Bacom-BFS, 5mg/1ml','Ống',12],
                    ['BACOMT203','Bacom-BFS, 5mg/1ml','Ống',9]).length,2);
});
test('Flat files use the same rules for both imports, guard against dose, volume and unit conflicts',()=>{
 const grid=[['Mã dược','Tên thuốc','ĐVT','Hàm lượng','Thể tích (ml)','Tồn cuối'],
  ['T1','Mẫu','Ống','1,5 mg/ml',5,10],['T2','Mẫu','Ống','1.5mg/ml','5 ml',3],
  ['T1','Mẫu','Ống','1,5 mg/ml',10,23],['T1','Mẫu','Ống','15 mg/ml',5,22],
  ['T1','Mẫu','Lọ','1,5 mg/ml',5,19]];
 const rows=nxt.tonKho([{grid}]);
 assert.deepEqual(rows.map(x=>x.amount),[13,23,22,19]);
 assert.deepEqual(nxt.read({SheetNames:['Kho'],Sheets:{Kho:{}}},{utils:{sheet_to_json:()=>grid}})
    .map(x=>x.amount),[13,23,22,19]);
 const items=rows.map((x,i)=>({id:String(i),unit:x.unit,code:x.code,raw:{'Tên theo báo cáo':x.label,
    'Hàm lượng tra cứu':x.strength,'Bao bì đối chiếu':x.packaging}}));
 const totals=Object.fromEntries(rows.map((x,i)=>[i,{actual:x.amount}]));
 assert.ok(nxt.compare(rows,items,totals).every(r=>r.delta===0&&r.matches.length===1));
 assert.equal(nxt.tonKho([{grid:grid.map(row=>[...row,'Kệ'])}]),null);
});
test('An identical dose is not sufficient to merge conflicting brands or vials of unverified volume',()=>{
 assert.equal(stock(['X','Alpha, 5mg','Viên',4],['X','Beta, 5mg','Viên',7]).length,2);
 assert.equal(stock(['X','Alpha, 5mg/1ml','Ống',4],['Y','Alpha, 5mg/1ml','Ống',7]).length,2);
 assert.equal(stock(['X','Alpha, 5 mg','Viên',4],['X','Alpha 5mg','Viên',7])[0].amount,11);
 assert.equal(stock(['X','Alpha, 0,5 mg','Viên',4],['X','Alpha 5mg','Viên',7]).length,2);
});
test('Prior row counted in two positions contributes only once per position after import',()=>{
 const rows=stock(['ORSOFT201','Orkan SoftCapsule, 0,25mcg, Korea','Viên',4727],
  ['ORSOFT201','Orkan SoftCapsule 0,25mcg','Viên',5]);
 const first={id:'inside',code:'ORSOFT201',unit:'Viên',roundInside:true,
  raw:{'Tên theo báo cáo':'Orkan SoftCapsule 0,25mcg','Hàm lượng tra cứu':'0,25mcg'}};
 const outside={...first,id:'outside',roundInside:false,roundBase:'inside'};
 const counts={inside:{actual:4700},outside:{actual:32}};
 const [r]=nxt.compare(rows,[first,outside],counts);
 assert.deepEqual([r.matches.length,r.amount,r.actual,r.delta],[2,4732,4732,0]);
});
