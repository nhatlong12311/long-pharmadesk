'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const inventoryNxt=require('../nxt.js');
require('../groups.js');
const inventoryRounds=require('../rounds.js');
const inventoryRoundSession=require('../round-session.js');

const html=readFileSync(require.resolve('../index.html'),'utf8');
function section(start,end) {
  const a=html.indexOf(start), b=html.indexOf(end,a+1);
  assert.ok(a>=0&&b>a,start);
  return html.slice(a,b);
}
const script=section('function stockGroups(run,report){','const stockControls=')
  +section('let stockByItem=', 'function stockLine(')
  +section('function nxtKey(run){','function nxtAction(')
  +section('async function exportXlsx(){',"$('exportBtn').onclick=exportXlsx;");
const count=actual=>({actual,values:[actual]});
const name=code=>'Thuốc '+code;
const medicine=(code,group=pharmaGroups.labels[0])=>({
  id:code,code,unit:'Viên',stock:99,roundInside:true,inventoryGroup:group,
  name:name(code),lot:'',strength:'5 mg',pack:[{name:'Viên',factor:1}]
});
const stockRow=(code,amount)=>({code:code.toLowerCase(),codes:[code.toLowerCase()],lot:'',label:name(code),
  unit:'Viên',strength:'5 mg',amount,sourceCount:1});
function harness(){
  const base=[medicine('A'),medicine('B'),medicine('C','Khác')];
  const extra=inventoryRounds.allocate(base,[pharmaGroups.labels[0]],['NV 01']);
  const items=inventoryRoundSession.prepare(base,extra);
  const state={items,source:'local',localId:'local',counts:{A:count(8),B:count(0),C:count(0)},
    nxtReport:{name:'Mới.xlsx',rows:[stockRow('A',10),stockRow('B',0)]}};
  const outside=Object.fromEntries(extra.map(x=>[x.roundBase,x.id]));
  state.counts[outside.A]=count(2);
  const sheets={};
  const ctx={state,user:null,client:null,inventoryNxt,inventoryRoundSession,inventoryRounds,
    latest:i=>state.counts[state.items[i].id],alert:assert.fail,localStorage:{getItem:()=>null},
    drugDisplay:x=>x,drugNxtName:x=>x.label,XLSX:{utils:{book_new:()=>({}),json_to_sheet:r=>r,
      book_append_sheet:(_wb,rows,label)=>{sheets[label]=rows}},writeFile(){}}};
  vm.createContext(ctx);
  vm.runInContext(script,ctx);
  const check=index=>vm.runInContext('stockByItem=buildStockIndex(state); stockComparison('+index+')',ctx);
  return {base,state,outside,sheets,ctx,check};
}

test('a new closing balance replaces stale catalogue stock in filters and both Excel sheets even with live balances off',async()=>{
  const {state,outside,sheets,ctx,check}=harness();
  const original=structuredClone(state);
  assert.equal(check(0).tone,'match');
  assert.equal(check(0).total,10);
  assert.equal(check(1).total,0,'An explicit zero is enough for a provisional comparison');
  assert.equal(check(2),null,'Unmatched rows do not reuse stale stock');
  await ctx.exportXlsx();
  assert.deepEqual(state,original);
  const [a,b,c]=sheets['Tổng hợp'];
  assert.deepEqual([a['Tồn máy'],a['Thực kiểm'],a['Chênh lệch']],[10,10,0]);
  assert.deepEqual([b['Tồn máy'],b['Chênh lệch'],b['Trạng thái']],[0,0,'Tạm tính · Thiếu Ngoài kệ']);
  assert.deepEqual([c['Tồn máy'],c['Chênh lệch']],['','']);
  const [first,second]=sheets['Đối chiếu tồn kho'];
  assert.deepEqual([first['Trong nhà'],first['Ngoài kệ'],first['Thực kiểm'],first['Chênh lệch']],[8,2,10,0]);
  assert.deepEqual([second['Trong nhà'],second['Ngoài kệ'],second['Thực kiểm'],second['Chênh lệch']],[0,'',0,0]);
  assert.equal(second['Kết quả'],'Tạm tính · Khớp');
  assert.equal(sheets['Cần kiểm lại'][0]['Thông báo'],'Không có dữ liệu');
  state.nxtReport.rows[0].amount=12;
  state.counts[outside.B]=count(0);
  await ctx.exportXlsx();
  assert.equal(check(0).tone,'under');
  assert.equal(check(1).total,0);
  assert.equal(sheets['Cần kiểm lại'].length,1);
  assert.equal(sheets['Cần kiểm lại'][0]['Chênh lệch'],-2);
  assert.equal(sheets['Đối chiếu tồn kho'][1]['Chênh lệch'],0);
  assert.equal(sheets['Đối chiếu tồn kho'][1]['Kết quả'],'Khớp');
});

test('a shared stock target set before Lẻ compares the same sum on a second phone without the workbook',()=>{
  const {base,state,ctx,check}=harness();
  state.source='cloud';
  state.countStock=ctx.stockGroups({items:base},state.nxtReport);
  state.nxtReport=null;
  const report=ctx.comparisonSource(state);
  assert.equal(report.shared,true);
  const [pending]=ctx.compareNxt(report,{items:base},state.counts);
  assert.deepEqual([pending.inside,pending.outside,pending.actual,pending.delta,pending.partial],[8,null,8,-2,true]);
  const [a,b]=ctx.compareNxt(report,state,state.counts);
  assert.deepEqual([a.inside,a.outside,a.actual,a.delta,a.partial],[8,2,10,0,false]);
  assert.deepEqual([b.inside,b.outside,b.actual,b.delta,b.partial],[0,null,0,0,true]);
  assert.equal(check(0).total,10);
  const summary=inventoryRoundSession.report(state.items,state.counts,x=>x,report.rows).summary;
  assert.equal(summary[0]['Chênh lệch'],0);
  assert.equal(summary[2]['Tồn máy'],'');
  state.countStock=null;
  assert.equal(ctx.comparisonSource(state),null);
});

test('both Excel reports compare completed and provisional subtotals against yesterday once',async()=>{
  const {ctx,state,sheets,check}=harness();
  ctx.inventoryPrevious=require('../previous.js');
  state.previousReport={name:'Mẫu.xlsx',sheet:'Sheet1',rows:['A','B'].map((code,i)=>({
    code,name:name(code),lot:'',unit:'viên',strength:'',delta:i===0?-3:0
  }))};
  await ctx.exportXlsx();
  assert.equal(check(0).delta,0);
  for(const sheet of ['Tổng hợp','Đối chiếu tồn kho']){
    const [a,b]=sheets[sheet];
    assert.deepEqual([a['Chênh lệch hôm trước'],a['Thay đổi so với hôm trước']],[-3,3]);
    assert.deepEqual([b['Chênh lệch hôm trước'],b['Thay đổi so với hôm trước']],[0,0]);
  }
});

test('NXT and shared balances agree as soon as either round saves, without fabricating the other count',()=>{
  const {base,state,outside,ctx}=harness();
  const source=state.nxtReport;
  const shared={shared:true,rows:ctx.stockGroups({items:base},source)};
  const cases=[
    [base,{A:count(2)},[2,null,2,-8,'Thiếu',true]],
    [state.items,{},[null,null,null,null,'Chưa kiểm đủ',false]],
    [state.items,{[outside.A]:count(0)},[null,0,0,-10,'Thiếu',true]],
    [state.items,{[outside.A]:count(14)},[null,14,14,4,'Thừa',true]],
    [state.items,{A:count(10)},[10,null,10,0,'Khớp',true]],
    [state.items,{A:count(10),[outside.A]:count(-2)},[10,-2,8,-2,'Thiếu',false]]
  ];
  for(const [items,counts,expected] of cases)for(const report of [source,shared]){
    const [row]=ctx.compareNxt(report,{items},counts);
    assert.deepEqual([row.inside,row.outside,row.actual,row.delta,row.reason,row.partial],expected);
  }
});

test('one target spanning multiple base rows is compared once and never charged against individual lots',()=>{
  const {state,outside}=harness();
  const groups=[{ids:['A','B',outside.A],amount:10}];
  state.counts[outside.B]=count(0);
  const [combined]=inventoryRoundSession.sharedRows(state.items,groups,state.counts);
  assert.equal(combined.matches.length,4);
  assert.equal(combined.delta,0);
  const report=inventoryRoundSession.report(state.items,state.counts,x=>x,groups);
  assert.deepEqual(report.diff,[]);
  assert.equal(report.summary[0]['Tồn máy'],'');
  assert.equal(report.summary[1]['Chênh lệch'],'');
});

test('a newer shared balance supersedes a stale local workbook, including zero and a report with no matches',()=>{
  const {base,state,ctx,check}=harness();
  state.source='cloud';
  const original=structuredClone(state.nxtReport);
  state.countStock=ctx.stockGroups({items:base},state.nxtReport).reverse();
  assert.equal(ctx.comparisonSource(state),state.nxtReport,'Equivalent IDs before Lẻ keep the original labels');
  state.countStock.find(group=>group.ids[0]==='A').amount=0;
  const source=ctx.comparisonSource(state);
  assert.equal(source.shared,true);
  const a=ctx.compareNxt(source,state,state.counts).find(row=>row.code==='A');
  assert.deepEqual([a.actual,a.amount,a.delta],[10,0,10]);
  assert.equal(check(0).tone,'over');
  const report=inventoryRoundSession.report(state.items,state.counts,x=>x,ctx.stockGroups(state,source));
  assert.equal(report.summary[0]['Tồn máy'],0);
  assert.equal(report.summary[0]['Chênh lệch'],10);
  state.countStock=[];
  assert.equal(ctx.comparisonSource(state).rows.length,0);
  assert.equal(check(0),null,'An unmatched shared workbook cannot revive the stale target');
  assert.equal(ctx.stockGroups(state,null)[0].amount,99,'Only a missing workbook defaults to the original catalogue');
  assert.deepEqual(state.nxtReport,original);
});

test('both day labels share the saved Chẵn/Lẻ subtotal, without counting a missing shelf or an unrelated lot',()=>{
  const {ctx,state,outside,check}=harness();
  ctx.inventoryPrevious=require('../previous.js');
  ctx.safe=String;
  ctx.formatNxt=n=>n>0?'+'+n:String(n);
  state.previousReport={name:'Test',sheet:'Kho',rows:[
    {code:'A',name:name('A'),strength:'',unit:'Viên',lot:'',delta:-3}
  ]};
  vm.runInContext(section('let previousCache;', 'const pickerProfiles='),ctx);
  delete state.counts[outside.A];
  check(0);
  const partial=ctx.savedDayLine(0);
  assert.match(partial,/Hôm trước.*Thiếu -3.*Hôm nay · Tạm tính.*Thiếu -2.*Thay đổi \+1/);
  assert.equal(ctx.savedDayLine(state.items.findIndex(x=>x.id===outside.A)),partial);
  state.counts[outside.A]=count(2);
  check(0);
  assert.match(ctx.savedDayLine(0),/Hôm trước.*Thiếu -3.*Hôm nay.*Khớp 0.*Thay đổi \+3/);
  assert.doesNotMatch(ctx.savedDayLine(0),/Tạm tính/);
  state.countStock=[{ids:['A','B'],amount:20}];
  check(0);
  assert.match(ctx.savedDayLine(0),/Gộp nhiều dòng/);
  assert.doesNotMatch(ctx.savedDayLine(0),/Thay đổi/);
  assert.match(ctx.savedDayLine(1),/Hôm trước.*Chưa ghép/);
  state.countStock=[{ids:['B'],amount:5}];
  check(1);
  assert.match(ctx.savedDayLine(1),/Hôm trước.*Chưa ghép.*Hôm nay.*Thiếu -5/);
  assert.doesNotMatch(ctx.savedDayLine(1),/Thay đổi/);
  state.previousReport=null;
  assert.equal(ctx.savedDayLine(1),'');
});

test('live shortage includes untouched stock, then both positions and a replacement draft, without creating counts',()=>{
  const {state,ctx,outside,check}=harness();
  state.source='cloud';
  state.countStock=[{ids:['A'],amount:50}];
  state.counts={};
  assert.equal(check(0).delta,-50);
  assert.equal(check(0).partial,true);
  assert.match(check(0).text,/Thiếu -50/);
  assert.equal(check(1),null);
  const shared={shared:true,rows:state.countStock};
  const [pending]=ctx.compareNxt(shared,state,state.counts,true);
  assert.deepEqual([pending.actual,pending.delta,pending.partial,pending.reason],[null,-50,true,'Thiếu']);
  assert.deepEqual(state.counts,{});
  assert.equal(ctx.compareNxt(shared,state,state.counts)[0].delta,null,'saved export remains blank');
  state.counts.A={...count(600),own:{values:[400]}};
  assert.equal(check(0).delta,550);
  assert.equal(check(0).partial,true);
  state.counts[outside.A]=count(38);
  assert.equal(check(0).total,638);
  assert.equal(check(0).partial,false);
  ctx.sum=(_,values)=>values[0];ctx.draftConflict=null;
  assert.equal(ctx.stockComparison(0,{valid:true,personal:410}).total,648);
  assert.equal(state.counts.A.actual,600);
});
