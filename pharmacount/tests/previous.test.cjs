'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const previous = require('../previous.js');

// Synthetic SheetJS grids. Only the masked identifier case uses a range offset.
function read(sheets) {
  return previous.read({SheetNames:Object.keys(sheets), Sheets:sheets}, {utils:{
    sheet_to_json:sheet => sheet.grid || sheet,
    decode_range:() => ({s:{r:2,c:1}}),
    encode_cell:({r,c}) => String.fromCharCode(65+c)+(r+1)
  }});
}
const header = ['Mã dược','Tên thuốc','Chênh lệch'];
const row = (overrides={}) => ({code:'001',name:'Thuốc Đỏ',unit:'',strength:'',lot:'',delta:-3,...overrides});
const item = (overrides={}) => ({id:'a',code:'001',name:'Thuốc Đỏ',unit:'Viên',strength:'5 mg',lot:'L1',...overrides});
const match = (rows,items) => previous.match(rows,items,x=>x);

test('hospital layout keeps names without a code and distinguishes blank from zero', () => {
  const {rows}=read({Sheet1:[['STT','Mã dược','Tên thuốc, Vật tư, Hoá chất','Lệch'],
    [1,'','Thuốc Đỏ',-1],[2,'A B','Thuốc Xanh',0],[3,'AB','Thuốc Vàng','']]});
  assert.deepEqual(rows.map(r=>[r.code,r.delta]),[['',-1],['A B',0],['AB',null]]);
  const matches=match(rows,[item(),item({id:'b',code:'AB'}),item({id:'c',code:'A B'})]);
  assert.equal(matches.get('a').byName,true);
  assert.equal(matches.get('b').row.delta,null);
  assert.equal(matches.get('c').row.delta,0);
});

test('distinct lot suffixes are summed only for one whole-drug row, with details kept for lookup', () => {
  const a=row({name:'Mẫu 5mg (Hãng thử) 001-X-01/01/2030',delta:-6});
  const b=row({name:'Mẫu 5mg (Hãng thử) 002-02/01/2030',delta:2});
  const all=match([a,b],[item({lot:''})]).get('a');
  assert.deepEqual(all.sources,[a,b]);
  assert.equal(all.row.delta,-4);
  const separate=match([a,b],[item({lot:'001-X'}),item({id:'b',lot:'002'})]);
  assert.equal(separate.get('a').row.delta,-6);
  assert.equal(separate.get('b').row.delta,2);
  for(const other of [a,{...b,code:'002'},{...b,name:'Khác 002-02/01/2030'},{...b,delta:null},{...b,unit:'Hộp'}])
    assert.equal(previous.combinedLots([a,other]),null);
  assert.equal(match([a,b],[item({lot:'L3'})]).size,0);
});

test('only Tổng hợp contributes, using the current delta even when an older reference precedes it', () => {
  const duplicate = [header,['001','Thuốc Đỏ',99]];
  const report = read({
    'Cần kiểm lại':duplicate,
    'Tổng hợp':[['Báo cáo kiểm kê'],[],['Mã thuốc','Tên thuốc','Lệch hôm trước','Chênh lệch','Thực kiểm','Tồn máy'],
      ['001','Thuốc Đỏ',99,'−3',7,10],['002','Thuốc Xanh',99,'+4',14,10],
      ['003','Thuốc Vàng',99,0,10,10],['004','Chưa đủ hai đợt',99,'',5,10]],
    'Vắc xin':duplicate
  });
  assert.equal(report.sheet,'Tổng hợp');
  assert.deepEqual(report.rows[0],row());
  assert.deepEqual(report.rows.map(r=>r.delta),[-3,4,0,null]);
});

test('detects a report after an unrelated sheet and preserves masked drug and lot identifiers', () => {
  const sheet = {'!ref':'B3:E4',B4:{w:'0001'},D4:{w:'007'},
    grid:[['MA DUOC','Tên thuốc','Số lô','SL Chênh lệch'],[1,'Thuốc Đỏ',7,'+1.234,00']]};
  const report = read({'Hướng dẫn':[['Ghi chú']],Kho:sheet});
  assert.deepEqual(report.rows,[row({code:'0001',lot:'007',delta:1234})]);
});

test('without a delta column, subtracts stock from actual only for complete pairs', () => {
  const report = read({Kho:[['Tên thuốc','Tồn cuối','Thực kiểm'],
    ['A',10,7],['B',0,4],['C',0,0],['D','',0],['E',8,'']]});
  assert.deepEqual(report.rows.map(r=>r.delta),[-3,4,0,null,null]);
  assert.throws(()=>read({Kho:[['Tên thuốc','Chênh lệch','Thực kiểm','Tồn máy'],['A','',3,5]]}),/chưa có thuốc/);
});

test('reports missing columns and rejects invalid quantities instead of importing partial data', () => {
  assert.throws(()=>read({Kho:[['Mã dược','Chênh lệch'],['001',1]]}),/Tên thuốc/);
  assert.throws(()=>read({Kho:[header.slice(0,2),['001','Thuốc Đỏ']]}),/Chênh lệch/);
  for (const value of ['abc','1,5',1.25,true,Infinity,Number.MAX_SAFE_INTEGER+1]) {
    assert.throws(()=>read({Kho:[header,['A','Thuốc A',0],['B','Thuốc B',value]]}),/Kho, dòng 3/);
  }
  assert.throws(()=>read({Kho:[['Tên thuốc','Thực kiểm','Tồn máy'],['A',Number.MAX_SAFE_INTEGER,-1]]}),/dòng 2/);
});

test('persisted reports accept zero and incomplete rows but require at least one valid quantity', () => {
  const valid = {name:'Hôm trước.xlsx',sheet:'Tổng hợp',rows:[row({delta:0}),row({delta:null})]};
  assert.equal(previous.valid(valid),true);
  for (const invalid of [null,{}, {...valid,sheet:null}, {...valid,rows:[]}, {...valid,rows:[row({delta:null})]}]) {
    assert.equal(previous.valid(invalid),false);
  }
  for (const bad of [null,row({code:1}),row({name:'   '}),row({delta:'3'}),row({delta:0.5}),row({lot:[]})]) {
    assert.equal(previous.valid({...valid,rows:[row(),bad]}),false);
  }
});

test('exact code takes precedence over a matching name without conflating punctuation or leading zeros', () => {
  const coded = row({code:' 00a-1 ',name:'Tên cũ'});
  const matches = match([row({code:'A-1'}),row({code:'00A1'}),coded],[item({code:'00A-1'})]);
  assert.equal(matches.get('a').row,coded);
  assert.equal(matches.get('a').byName,false);
});

test('a unique full name may match across accents, case and spaces, but not partial names or changed doses', () => {
  const earlier = row({code:'OLD',name:'  THUOC   DO  '});
  assert.equal(match([earlier],[item()]).get('a').byName,true);
  assert.equal(match([earlier],[item({name:'Khác',raw:{'Tên theo báo cáo':'Thuốc đỏ'}})]).get('a').row,earlier);
  assert.equal(match([earlier],[item({name:'Thuốc Đỏ 10 mg'})]).size,0);
  assert.equal(match([row({code:'',name:'Mẫu 0.5 mg'})],[item({name:'Mẫu 05 mg'})]).size,0);
});

test('same name across strengths requires a unique compatible strength in both directions', () => {
  const items = [item(),item({id:'b',code:'002',strength:'10 mg'})];
  assert.deepEqual([...match([row()],items).keys()],['a'],'a name-only candidate cannot take a code match');
  const five = row({code:'',strength:'5mg'});
  const ten = row({code:'',strength:'10 mg',delta:2});
  assert.equal(match([row({code:''})],items).size,0);
  const matches = match([ten,five],items);
  assert.equal(matches.get('a').row,five);
  assert.equal(matches.get('b').row,ten);
  assert.equal(match([five,{...five}],items).size,0);
});

test('never charges an undivided reference to each lot or incompatible unit', () => {
  const items = [item(),item({id:'b',lot:'L2'})];
  assert.equal(match([row()],items).size,0);
  assert.equal(match([row({unit:'Hộp',lot:'L1'})],items).size,0);
  assert.deepEqual([...match([row({unit:'vien',lot:'l2'})],items).keys()],['b']);
  assert.equal(match([row({lot:'L3'})],items).size,0);
});

test('inside and outside counts have one reference under the base ID', () => {
  const matches = match([row()],[item({roundInside:true}),item({id:'pc-le:0',roundBase:'a'})]);
  assert.deepEqual([...matches.keys()],['a']);
  assert.equal(matches.get('a').row.delta,-3);
});

test('change is today minus yesterday and stays unknown when missing or unsafe', () => {
  assert.equal(previous.change(-2,-5),3);
  assert.equal(previous.change(-2,3),-5);
  assert.equal(previous.change(0,0),0);
  assert.equal(previous.change(0,2),-2);
  for (const pair of [[null,2],[0,null],['1',1],[1,0.5],[Number.MAX_SAFE_INTEGER,-1]]) {
    assert.equal(previous.change(...pair),null);
  }
});

test('sharing a restored backup sends only the reference columns',()=>{
  const row={code:'A',name:'Mẫu',unit:'Viên',strength:'',lot:'',delta:0};
  const input={name:'Test.xlsx',sheet:'Kho',rows:[{...row,raw:['unrelated']}],extra:true};
  assert.deepEqual(previous.forSharing(input),{name:input.name,sheet:input.sheet,rows:[row]});
});
