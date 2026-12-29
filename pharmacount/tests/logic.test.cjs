'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const base=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(base,'index.html'),'utf8');
const worker=fs.readFileSync(path.join(base,'pack-worker.js'),'utf8');
const script=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(Boolean);
function slice(a,b){const i=script.indexOf(a),j=script.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,'Missing code section '+a);return script.slice(i,j)}
const cloudWriteCode=slice('function countFromSnapshot(r){','async function cloudRequest(')+
 slice('async function cloudWrite(','async function fetchCloudRows(');
function parser(){const code=slice('const num=v=>','const latest=i=>')+'\n'+slice('function normalize(s){','function importRows(');const context={XLSX:{SSF:{parse_date_code:()=>({d:30,m:7,y:2027})}}};vm.createContext(context);vm.runInContext(code+'\nthis.exports={parseRows,sum,integer,countQuantity}',context);return context.exports}
test('app and worker script syntax',()=>{assert.doesNotThrow(()=>new vm.Script(script));assert.doesNotThrow(()=>new vm.Script(worker))});
test('hospital XLSX keeps separate lots, null stock and readable expiry',()=>{const a=parser().parseRows([{'Mã dược':'A','Tên thuốc':'Thuốc A','Số lô':'L1','Hạn dùng':46598,'Kệ':'A','ĐVT':'Viên'},{'Mã dược':'A','Tên thuốc':'Thuốc A','Số lô':'L2','Hạn dùng':46598,'Kệ':'A','ĐVT':'Viên'}]);assert.equal(a.length,2);assert.notEqual(a[0].id,a[1].id);assert.equal(a[0].stock,null);assert.equal(a[0].expiry,'30/07/2027')});
test('3 boxes of 100 plus 5 loose units equals 305',()=>{const f=parser();assert.equal(f.sum({pack:[{factor:100},{factor:1}]},[3,5]),305);assert.equal(f.integer('abc'),0)});
test('signed counts subtract loose units and reject fractional input',()=>{
 const {sum,integer,countQuantity}=parser();
 const item={pack:[{factor:10},{factor:1}]};
 assert.equal(sum(item,[2,-3]),17);
 assert.equal(sum(item,[-1,3]),-7);
 assert.equal(countQuantity('-3'),-3);
 assert.ok(Number.isNaN(countQuantity('-1.5')));
 assert.equal(countQuantity(''),0);
 assert.equal(countQuantity('  '),0);
 assert.equal(countQuantity('−3'),-3);
 for(const bad of ['-', '−', '2x', '--3',undefined,null])assert.ok(Number.isNaN(countQuantity(bad)));
 assert.equal(integer(-3),0);
});
test('catalog worker detects ambiguous multiple pack sizes',()=>{const rows=[['STT','MÃ','TÊN DƯỢC, VTYT, HC','','','','','','ĐVT','','QUY CÁCH ĐÓNG GÓI'],[1,'A','Drug A','','','','','','Viên','','Hộp 10 vỉ x 10 viên'],[2,'B','Drug B','','','','','','Viên','','Hộp 3 vỉ x 10 viên, hộp 10 vỉ x 10 viên'],[3,'C','Drug C','','','','','','Lọ','','Hộp 1 lọ'],[4,'X','Other','','','','','','Viên','','Hộp 100 viên']];const messages=[];const ctx={self:{postMessage:m=>messages.push(m)},inventoryCatalog:require("../catalog.js"),importScripts:()=>{},XLSX:{read:()=>({SheetNames:['Sheet2'],Sheets:{Sheet2:{'!ref':'A1:K5'}}}),utils:{decode_range:()=>({e:{r:4,c:10}}),sheet_to_json:()=>rows}}};vm.createContext(ctx);vm.runInContext(worker,ctx);ctx.self.onmessage({data:{buffer:new ArrayBuffer(1),codes:['A','B','C']}});const result=messages.find(m=>m.type==='done');assert.ok(result,JSON.stringify(messages));assert.deepEqual(Array.from(result.entries,e=>e.factor),[100,0,1])});
test('catalog worker extracts display data even without a packaging column',()=>{
 const rows=[['MÃ','TÊN DƯỢC, VTYT, HC','Hàm lượng','ĐVT','Hãng sản xuất','MÃ HOẠT CHẤT','TÊN HOẠT CHẤT'],
   ['A-1','Thuốc mẫu','500 mg','Viên','Hãng giả','HC-01','Dược chất A'],['A/1','Thuốc khác','5 mg','Lọ','Hãng khác']];
 const messages=[];
 const ctx={self:{postMessage:message=>messages.push(message)},inventoryCatalog:require("../catalog.js"),importScripts:()=>{},
   XLSX:{read:()=>({SheetNames:['Danh mục'],Sheets:{'Danh mục':{'!ref':'A1:G3'}}}),
    utils:{decode_range:()=>({e:{r:2,c:6}}),sheet_to_json:()=>rows}}};
 vm.createContext(ctx);vm.runInContext(worker,ctx);
 ctx.self.onmessage({data:{buffer:new ArrayBuffer(1),codes:['A-1']}});
 const records=messages.find(message=>message.type==='done').entries;
 assert.equal(records.length,1);
 assert.equal(records[0].name,'Thuốc mẫu');
 assert.equal(records[0].strength,'500 mg');
 assert.equal(records[0].unit,'Viên');
 assert.equal(records[0].manufacturer,'Hãng giả');
 assert.equal(records[0].ingredient,'Dược chất A');
 rows[0].pop();
 rows[0][1]='Tên thuốc, nồng độ, hàm lượng';
 rows[0][2]='';
 ctx.self.onmessage({data:{buffer:new ArrayBuffer(1),codes:['A-1']}});
 const noIngredient=messages.at(-1).entries[0];
 assert.equal(noIngredient.ingredient,'');
 assert.equal(noIngredient.strength,'');
});

test('inventory reads explicit ingredient and manufacturer names and skips codes or combined drug names',()=>{
 const [full,partial]=parser().parseRows([
  {'Tên thuốc':'Mẫu','Tên hoạt chất':'Chất A','Hãng SX':'Hãng thử'},
  {'Tên thuốc, nồng độ, hàm lượng':'Mẫu 10 mg','Mã hoạt chất':'HC-12','Mã nhà sản xuất':'SX-12'}
 ]);
 assert.equal(full.ingredient,'Chất A');
 assert.equal(full.manufacturer,'Hãng thử');
 assert.equal(partial.ingredient,'');
 assert.equal(partial.manufacturer,'');
});

test('older inventory names separate manufacturer, lot and expiry without changing saved fields',()=>{
 const context={};
 vm.createContext(context);
 vm.runInContext(slice('function normalize(s){','function field(o,aliases)')+
   slice('function drugDisplay(item){','const pageTitles=')+
   '\nthis.labels={drugDisplay,drugTitle}',context);
 const {drugDisplay,drugTitle}=context.labels;
 const a={name:'PARTAMOL TAB. 500mg (Công ty Mẫu - Chi nhánh 1, Việt Nam), 680526, 22/05/2031',
   code:'TEST-A',lot:'680526',expiry:'22/05/2031',unit:'Viên'};
 const b={...a,name:a.name.replace('680526, 22/05/2031','760526, 27/05/2031'),lot:'760526',expiry:'27/05/2031'};
 for(const item of [a,b]){
   assert.equal(drugTitle(item),'PARTAMOL TAB. 500mg · Viên');
   assert.equal(drugDisplay(item).manufacturer,'Công ty Mẫu - Chi nhánh 1, Việt Nam');
   assert.ok(item.name.includes(item.lot));
 }
 assert.equal(drugTitle({...a,catalog:{name:'Tên chuẩn 250 mg',strength:'250mg',unit:'Lọ',manufacturer:'Hãng chuẩn'}}),'Tên chuẩn 250 mg · Lọ');
 assert.equal(drugTitle({...a,display:{name:'Tên chuẩn cũ',strength:'5 mg',unit:'Ống'}}),'Tên chuẩn cũ · 5 mg · Ống');
 assert.equal(drugTitle({name:'Thuốc 1 (XR), lô A, 27/05/2031',lot:'lô A',unit:'Viên'}),'Thuốc 1 (XR) · Viên');
});

function cloud(client,counts={}){
 const ctx={client,user:{id:'tester',email:'tester@example.org'},
  state:{source:'cloud',sessionId:'test-run',items:[{id:'A'}],counts},
  fetchCloudCountSnapshot:async(id,item)=>{const {data}=await client.rpc('pc_inventory_count_snapshot',{p_session:id,p_item:item});return data},
  cloudRequest:query=>query,handleCloudAccessError:()=>false,
  pendingCountOperation:null,crypto:{randomUUID:()=> 'same-op-id'},selected:0,saves:0,selections:0,
  draft:{0:'3',1:'5'},draftNote:'Bản đang gõ',draftVersion:'5',draftConflict:null,
  draftPack:[{name:'Hộp',factor:100},{name:'Đơn vị lẻ',factor:1}],
  rememberCountDraft:()=>{},renderCountConflict:()=>{},updateConfirmButton:()=>{},
  save(){ctx.saves++},selectItem(){ctx.selections++}};
 vm.createContext(ctx);vm.runInContext(cloudWriteCode+'\nthis.call=cloudWrite',ctx);return ctx;
}
test('retry of uncertain write reuses operation ID',async()=>{let n=0;const ops=[];const ctx=cloud({rpc:async(_,args)=>{ops.push(args.p_operation);return ++n===1?{error:{message:'timeout'}}:{data:{status:'saved',version:'5'}}}});await assert.rejects(ctx.call({id:'A'},{values:[3,5],note:'test'}),{message:'timeout'});assert.equal((await ctx.call({id:'A'},{values:[3,5],note:'test'})).version,'5');assert.deepEqual(ops,['same-op-id','same-op-id'])});
test('concurrent save under the same identity loads personal and group counts',async()=>{
 const row={id:7,count_values:[3,4],actual:304,own_values:[2,4],own_note:'mine',own_version:'6'};
 const ctx=cloud({rpc:async(name,input)=>{
  if(name==='pc_inventory_count_snapshot'){assert.equal(input.p_item,'A');return {data:[row]}}
  assert.equal(input.p_expected,'5');
  return {data:{status:'conflict',version:'6'}};
 }},{A:{own:{version:'5'}}});
 const entered=ctx.draft,pack=ctx.draftPack;
 await assert.rejects(ctx.call({id:'A'},{values:[3,5],note:'test'}),/Bản nhập vẫn được giữ/);
 assert.equal(ctx.state.counts.A.actual,304);
 assert.equal(ctx.state.counts.A.own.version,'6');
 assert.deepEqual(ctx.state.counts.A.own.values,[2,4]);
 assert.equal(ctx.selections,0,'A conflicting response must not reset the typed fields');
 assert.equal(ctx.draft,entered);
 assert.deepEqual(ctx.draft,{0:'3',1:'5'});
 assert.equal(ctx.draftPack,pack);
 assert.equal(ctx.draftNote,'Bản đang gõ');
 assert.equal(ctx.draftVersion,'5','The newer version requires an explicit user resolution');
 assert.equal(ctx.draftConflict,'count');
});

test('late count acknowledgement is ignored after the user changes runs',async()=>{
 let answer;
 const ctx=cloud({rpc:()=>new Promise(resolve=>{answer=resolve})});
 const pending=ctx.call({id:'A'},{values:[2],note:''});
 ctx.state={source:'cloud',sessionId:'other-run',counts:{}};
 answer({data:{status:'saved',version:'6'}});
 await assert.rejects(pending,/Đợt hoặc phiên đăng nhập đã thay đổi/);
 assert.deepEqual(ctx.state.counts,{});
});

test('actual hospital header with strength is recognized across sheets', async () => {
  const start=script.indexOf("$('importBtn').onclick=async()=>");
  const end=script.indexOf("$('sampleBtn').onclick=",start);
  assert.ok(start>=0&&end>start);
  let imported=null;let alertMessage=null;
  const workbook={
    SheetNames:['TT','UT'],
    Sheets:{TT:{index:0},UT:{index:1}}
  };
  const grids=[
    [['Danh mục'],['STT','Mã dược','Tên thuốc, nồng độ,\nhàm lượng','ĐVT','SỐ LÔ','Hạn dùng','Số lượng','','Kệ'],
      ['','','','','','','Chẵn','Lẻ'],[1,'TH001','Paracetamol 500mg','Viên','A1',46598,0,0,'Tủ 7']],
    [['Danh mục'],['STT','Mã dược','Tên thuốc, nồng độ,\nhàm lượng','ĐVT','SỐ LÔ','Hạn dùng','Số lượng'],
      ['','','','','','','Chẵn','Lẻ'],[1,'TH002','Ceftriaxon 1g','Lọ','A2',46598]]
  ];
  const excelInput={files:[{name:'Dmkk t10.xlsx',arrayBuffer:async()=>new ArrayBuffer(1)}]};
  const elements={excel:excelInput,importBtn:{}};
  const ctx={
    inventoryNxt:require("../nxt.js"),XLSX:{read:()=>workbook,utils:{sheet_to_json:sheet=>grids[sheet.index]}},
    $:id=>elements[id]||(elements[id]={}),
    normalize:s=>String(s??'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/[^a-z0-9]+/g,' '),
    importRows:rows=>{imported=rows},
    state:{source:'local'},alert:msg=>{alertMessage=msg}
  };
  vm.createContext(ctx);
  vm.runInContext(script.slice(start,end),ctx);
  await ctx.$('importBtn').onclick();
  assert.equal(alertMessage,null);
  assert.equal(imported.length,2);
  assert.equal(imported[0]['Mã dược'],'TH001');
  assert.equal(imported[0]['Kệ'],'Tủ 7');
  assert.equal(imported[1]['Kệ'],'UT');
  assert.equal(imported[0]['Sheet nguồn'],'TT');
  assert.equal(imported[1]['Sheet nguồn'],'UT');
  const items=parser().parseRows(imported);
  assert.equal(items[0].sourceSheet,'TT');
  assert.equal(items[0].shelf,'Tủ 7');
  assert.equal(items[1].sourceSheet,'UT');
  assert.equal(items[1].stock,null);
});

test('ordinary sheets with drug headers preserve the first row and separate source sheet from shelves', async()=>{
 const records={
  'Nhóm tiêm':[
   {'Mã dược':'A','Tên thuốc':'Thuốc A','Kệ':'01','ĐVT':'lọ','Tồn kho':12,'Sheet nguồn':'Tên cũ trong ô'},
   {'Mã dược':'B','Tên thuốc':'Thuốc B','Kệ':'02','ĐVT':'lọ','Tồn kho':0}
  ],
  'Nhóm uống':[{'Mã dược':'A','Tên thuốc':'Thuốc A','Location':'01','ĐVT':'viên','Tồn kho':8}],
  'Sheet trống':[]
 };
 const book={SheetNames:Object.keys(records),Sheets:Object.fromEntries(Object.keys(records).map(name=>[name,{name}]))};
 const elements={excel:{files:[{name:'Danh muc.xlsx',arrayBuffer:async()=>new ArrayBuffer(1)}]},importBtn:{}};
 let imported,alertMessage;
 const ctx={
  state:{source:'local'},$:id=>elements[id],alert:message=>{alertMessage=message},importRows:rows=>{imported=rows},
  inventoryNxt:require("../nxt.js"),XLSX:{read:()=>book,utils:{sheet_to_json:(sheet,options)=>{
   const rows=records[sheet.name];
   if(options.header!==1)return rows;
   if(!rows.length)return [];
   const headers=Object.keys(rows[0]);
   return [headers,...rows.map(row=>headers.map(header=>row[header]??''))];
  }}}
 };
 vm.createContext(ctx);
 vm.runInContext(slice('function normalize(s){','function inferBlisterPack(')+
  slice("$('importBtn').onclick=async()=>", "$('sampleBtn').onclick="),ctx);
 await elements.importBtn.onclick();
 assert.equal(alertMessage,undefined);
 assert.equal(imported.length,3);
 assert.deepEqual(Array.from(imported,row=>row['Mã dược']),['A','B','A']);
 const items=parser().parseRows(imported);
 assert.deepEqual(Array.from(items,item=>item.sourceSheet),['Nhóm tiêm','Nhóm tiêm','Nhóm uống']);
 assert.deepEqual(Array.from(items,item=>item.shelf),['01','02','01']);
 assert.deepEqual(Array.from(items,item=>item.stock),[12,0,8]);
 assert.equal(new Set(items.map(item=>item.id)).size,3);
 assert.equal(records['Nhóm tiêm'][0]['Sheet nguồn'],'Tên cũ trong ô','Import must not mutate input rows');
});

async function importSyntheticGrids(grids){
 const names=Object.keys(grids),book={SheetNames:names,Sheets:Object.fromEntries(names.map(name=>[name,{name}]))};
 const elements={excel:{files:[{name:'synthetic-count.xlsx',arrayBuffer:async()=>new ArrayBuffer(1)}]},importBtn:{}};
 let imported,alertMessage;
 const ctx={state:{source:'local'},$:id=>elements[id],alert:message=>{alertMessage=message},
  importRows:rows=>{imported=rows},inventoryNxt:require("../nxt.js"),XLSX:{read:()=>book,utils:{sheet_to_json:(sheet,options)=>
   options.header===1?grids[sheet.name]:[]}}};
 vm.createContext(ctx);
 vm.runInContext(slice('function normalize(s){','function inferBlisterPack(')+
  slice("$('importBtn').onclick=async()=>", "$('sampleBtn').onclick="),ctx);
 await elements.importBtn.onclick();
 assert.equal(alertMessage,undefined);
 return imported;
}

test('six-column split-count sheets skip category rows and never invent stock, lot or expiry',async()=>{
 const sheets=['Nhóm A','Nhóm B','Nhóm C','Nhóm D','Nhóm E','Nhóm F'];
 const grids=Object.fromEntries(sheets.map((name,index)=>[name,[
  ['KIỂM KÊ MẪU'],['STT','Mã dược','Tên thuốc, nồng độ, \nhàm lượng','ĐVT ','Số lượng',''],
  ['','','','','Chẵn','Lẻ'],['I','','Nhóm thuốc ví dụ'],
  [1,'SYN-'+index,'Thuốc kiểm thử '+index,'Viên',3,2],['II','','Nhóm khác'],
  ['','','','','',''],[2,'SYN-'+index+'-2','Thuốc kiểm thử phụ '+index,'Lọ','','']
 ]]));
 const rows=await importSyntheticGrids(grids),items=parser().parseRows(rows);
 assert.equal(items.length,12);
 assert.deepEqual(Array.from(items,item=>item.sourceSheet),sheets.flatMap(name=>[name,name]));
 assert.deepEqual(Array.from(items,item=>item.sourceSheetIndex),sheets.flatMap((_,index)=>[index,index]));
 assert.ok(items.every(item=>item.stock===null&&item.lot===''&&item.expiry===''));
 assert.equal(new Set(items.map(item=>item.id)).size,12);
 assert.equal(rows[0]['Chẵn file gốc'],3);
 assert.equal(rows[0]['Lẻ file gốc'],2);
 assert.equal(rows[0]['Dòng nguồn'],5);
 assert.equal(items[0].shelf,'Nhóm A');
});

test('split counts and optional lot, expiry, shelf and manufacturer map by header positions',async()=>{
 const rows=await importSyntheticGrids({'Sheet mẫu':[
  ['Tên nhà sản xuất','STT','Số lô','Tên thuốc, nồng độ,\nhàm lượng','Kệ','Mã dược','ĐVT','Hạn dùng','Số lượng',''],
  ['','','','','','','','','Chẵn','Lẻ'],
  ['Nhà SX giả',1,'LOT-X','Thuốc thử','Tủ 2','TEST-X','Viên',46598,2,5]
 ]});
 const [item]=parser().parseRows(rows);
 assert.equal(item.name,'Thuốc thử');
 assert.equal(item.code,'TEST-X');
 assert.equal(item.manufacturer,'Nhà SX giả');
 assert.equal(item.lot,'LOT-X');
 assert.equal(item.expiry,'30/07/2027');
 assert.equal(item.shelf,'Tủ 2');
 assert.equal(item.stock,null);
 assert.equal(item.sourceSheetIndex,0);
 assert.deepEqual([rows[0]['Chẵn file gốc'],rows[0]['Lẻ file gốc']],[2,5]);
});

test('lot-and-expiry sheets without split counts retain their first drug and separate repeated lots',async()=>{
 const header=['STT','Mã dược','Tên thuốc','ĐVT','Số lô','Hạn dùng'];
 const entries=[[1,'SYN-LOT','Thuốc thử theo lô','Viên','LOT-A',46598],
  [2,'SYN-LOT','Thuốc thử theo lô','Viên','LOT-B',46598]];
 const rows=await importSyntheticGrids({
  'Có tiêu đề':[['Danh mục tháng kế tiếp'],header,...entries],
  'Không tiêu đề':[header,...entries],
 });
 const items=parser().parseRows(rows);
 assert.equal(items.length,4);
 assert.deepEqual(Array.from(items,item=>item.lot),['LOT-A','LOT-B','LOT-A','LOT-B']);
 assert.ok(items.every(item=>item.code==='SYN-LOT'&&item.expiry==='30/07/2027'&&item.stock===null));
 assert.equal(new Set(items.map(item=>item.id)).size,4);
 assert.deepEqual([rows[0]['Dòng nguồn'],rows[2]['Dòng nguồn']],[3,2]);
 assert.ok(rows.every(row=>!Object.hasOwn(row,'Chẵn file gốc')&&!Object.hasOwn(row,'Lẻ file gốc')));
});

test('source sheet metadata preserves exact names without changing inventory row IDs',()=>{
 const {parseRows}=parser();
 const original={'Mã thuốc':'A','Tên thuốc':'Thuốc A','Kệ':'Kệ 1','ĐVT':'Viên'};
 const legacy=parseRows([original])[0];
 const current=parseRows([{...original,'Sheet nguồn':' Khu A ','Thứ tự sheet':4}])[0];
 assert.equal(legacy.sourceSheet,'');
 assert.equal(legacy.sourceSheetIndex,undefined);
 assert.equal(current.sourceSheet,' Khu A ');
 assert.equal(current.sourceSheetIndex,4);
 assert.equal(parseRows([{...original,'Thứ tự sheet':'4'}])[0].sourceSheetIndex,undefined);
 assert.equal(current.id,legacy.id);
 assert.equal(current.shelf,legacy.shelf);
});

test('duplicate import warnings distinguish sheets but still flag repeated rows inside one sheet',async()=>{
 const sample={'Mã thuốc':'A','Tên thuốc':'Thuốc A','Kệ':'01','Số lô':'LOT','ĐVT':'Viên'};
 const rows=[{...sample,'Sheet nguồn':'Nhóm A'},{...sample,'Sheet nguồn':'Nhóm B'},{...sample,'Sheet nguồn':'Nhóm B'}];
 const elements={importInfo:{}},prompts=[];
 const ctx={state:{source:'local',items:[],counts:{}},selected:0,inventoryStorage:require('../storage.js'),localStorage:{getItem:()=>null},parseRows:parser().parseRows,
  $:id=>elements[id],confirm:message=>{prompts.push(message);return true},
  crypto:{randomUUID:()=> 'new-local-run'},newData:()=>({source:'local',localId:'new-local-run',items:[],counts:{}}),
  commitLocalState:async candidate=>{ctx.state=candidate},renderStats:()=>{},renderCount:()=>{},show:()=>{}};
 vm.createContext(ctx);
 vm.runInContext(slice('function normalize(s){','function inferBlisterPack(')+
  slice('function packLabel(', 'function remapQuantities(')+
  slice('function importRows(',"$('importBtn').onclick="),ctx);
 await ctx.importRows(rows);
 assert.equal(ctx.state.items.length,3);
 assert.match(prompts[0],/1 dòng trùng sheet/);
 assert.match(elements.importInfo.textContent,/3 dòng từ 2 sheet/);
});
test('cloud submit keeps the version captured when a draft was opened', async()=>{
  let expectedVersion=null;
  const ctx=cloud({rpc:async(name,input)=>{
    if(name==='pc_inventory_count_snapshot')return {data:[]};
    expectedVersion=input.p_expected;
    return {data:{status:'conflict',version:'6'}};
  }},{A:{own:{version:'6'}}});
  await assert.rejects(ctx.call({id:'A'},{values:[3],note:'previous'},'5'),/Bản nhập vẫn được giữ/);
  assert.equal(expectedVersion,'5');
});
test('latest-count snapshot reads page 2, never uses global ID cursor',async()=>{
  const begin=script.indexOf('async function fetchCloudCountSnapshot(id,itemId=null){');
  const end=script.indexOf('async function refreshCloudCounts(force=false,itemIds=null)',begin);
  assert.ok(begin>0&&end>begin);
  const offsets=[];
  const ctx={
    client:{rpc:async(_,input)=>{
      offsets.push(input.p_offset);
      assert.equal(input.p_limit,750);
      return {data:input.p_offset===0?Array.from({length:750},(_,i)=>({item_id:'T'+i,id:i+1,count_values:[1]})):[{item_id:'T750',id:751,count_values:[2]}]};
    }},
    Error,cloudRequest:query=>query
  };
  vm.createContext(ctx);
  vm.runInContext(script.slice(begin,end)+'\nthis.getCounts=fetchCloudCountSnapshot',ctx);
  const result=await ctx.getCounts('test-session');
  assert.equal(result.length,751);
  assert.deepEqual(offsets,[0,750]);
});

test('forced refresh waits for the background refresh and reads a fresh snapshot',async()=>{
 const start=script.indexOf('async function refreshCloudCounts(force=false,itemIds=null)');
 const end=script.indexOf('function handleCloudAccessError(error)',start);
 let release,reads=0;
 const pending=new Promise(resolve=>{release=resolve});
 const ctx={
  client:{},user:{id:'owner'},state:{source:'cloud',sessionId:'session',counts:{},items:[]},selected:0,
  lock:false,cloudRefreshInFlight:null,cloudCountEpoch:0,
  countConnection:{phase:'idle'},setCountConnection:phase=>{ctx.countConnection.phase=phase},
  fetchCloudCountSnapshot:async()=>{reads++;return reads===1?pending:[]},
  loadCloudSessionStatus:async()=>{},save:()=>{},renderResults:()=>{},renderStats:()=>{},
  document:{getElementById:()=>({classList:{contains:()=>false}})}
 };
 vm.createContext(ctx);
 vm.runInContext(script.slice(start,end)+'\nthis.refresh=refreshCloudCounts',ctx);
 const background=ctx.refresh();
 const explicit=ctx.refresh(true);
 assert.equal(reads,1);
 release([]);
 assert.equal(await background,true);
 assert.equal(await explicit,true);
 assert.equal(reads,2);
});

test('cloud count cannot silently save locally after authentication expires',async()=>{
  const ctx=cloud(null,{});
  await assert.rejects(ctx.call({id:'A'},{values:[1],note:'test'}),/Phiên đăng nhập đã hết hạn/);
  assert.equal(Object.keys(ctx.state.counts).length,0);
});

test('shared invitation auto-opens only for signed-in invited-session user',()=>{
 const a=script.indexOf('function maybeAutoJoinCloud(');
 const b=script.indexOf("$('joinCloud').onclick=",a);
 assert.ok(a>=0&&b>a,'auto-join helper missing');
 const called=[];
 const context={
   user:{id:'u1'},joiningCloud:false,lock:false,countDraftEdited:false,draftConfirmed:false,recoveredDraft:null,
   validJoinFromUrl:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
   state:{source:'local',sessionId:null},
   joinCloudById:(id,automatic)=>{called.push({id,automatic})}
 };
 vm.createContext(context);
 vm.runInContext(script.slice(a,b)+'\nthis.trigger=maybeAutoJoinCloud',context);
 context.trigger();
 assert.equal(called.length,1);
 assert.equal(called[0].id,'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
 assert.equal(called[0].automatic,true);
 context.user=null;
 context.trigger();
 assert.equal(called.length,1);
});
test('guest link action stays visible when sign-in is needed',()=>{
 const controls={};
 const element=id=>controls[id]||(controls[id]={value:'',classList:{toggle(){}}});
 const context={state:{source:'local',items:[{}]},user:null,guestLinkBusy:false,$:element};
 vm.createContext(context);
 vm.runInContext(slice('function renderGuestSharing(){','function resetGuestSharing(){')+'\nthis.refresh=renderGuestSharing',context);
 context.refresh();
 assert.equal(element('copyGuestLink').textContent,'Tạo link kiểm kê');
 assert.equal(element('copyGuestLink').disabled,false);
 assert.match(element('guestLinkHint').textContent,/Đăng nhập email/);
 context.user={id:'owner'};
 context.refresh();
 assert.match(element('guestLinkHint').textContent,/danh mục hiện tại/);
 context.state={source:'cloud',ownerId:'another-owner',items:[{}]};
 context.refresh();
 assert.equal(element('copyGuestLink').disabled,true);
});

test('revoking team access clears locally visible cloud inventory',()=>{
 const a=script.indexOf('function handleCloudAccessError(error){');
 const b=script.indexOf('function startCloudSync()',a);
 assert.ok(a>=0&&b>a,'revoked-access handler missing');
 const elements={membersList:{textContent:'Team',replaceChildren(){this.textContent=''}},cloudId:{value:'test'}};
 const ctx={
   state:{source:'cloud',items:[{id:'A',name:'Drug'}],counts:{A:{values:[3]}}},
   selected:3,draft:{0:'3'},draftVersion:'5',pendingCountOperation:{id:'op'},revealed:true,
   cloudRefreshTimer:null,cloudChannel:null,user:{},newData:()=>({source:'local',items:[],counts:{},sessionId:null}),
   draftPack:[{factor:1}],draftScope:'cloud',draftItemId:'A',draftConflict:'count',countDraftEdited:true,
   clearedDrafts:0,clearRememberedDraft(){ctx.clearedDrafts++},
   resetGuestSharing:()=>{},save:()=>{},renderCount:()=>{},renderReview:()=>{},showFinalizeControls:()=>{},show:()=>{},
   $:id=>elements[id]||(elements[id]={textContent:''})
 };
 vm.createContext(ctx);
 vm.runInContext(script.slice(a,b)+'\nthis.revoke=handleCloudAccessError',ctx);
 assert.equal(ctx.revoke({code:'42501'}),true);
 assert.equal(ctx.state.items.length,0);
 assert.equal(Object.keys(ctx.state.counts).length,0);
 assert.equal(ctx.draftVersion,null);
 assert.equal(ctx.clearedDrafts,1);
 assert.equal(ctx.countDraftEdited,false);
 assert.equal(ctx.draftItemId,null);
 assert.equal(ctx.draftConflict,null);
 assert.equal(elements.membersList.textContent,'');
 assert.equal(elements.cloudId.value,'');
 assert.equal(ctx.revoke({code:'NETWORK_ERROR'}),false);
 ctx.state={source:'local',items:[{id:'LOCAL',name:'Unsynced'}],counts:{LOCAL:{values:[8]}}};
 assert.equal(ctx.revoke({code:'42501'}),false);
 assert.equal(ctx.state.counts.LOCAL.values[0],8);
});

test('session closing requires ownership and allows uncounted items',async()=>{
 const start=script.indexOf("$('finalizeRun').onclick=async()=>");
 const end=script.indexOf('async function loadTeamMembers(){',start);
 assert.ok(start>=0&&end>start,'finalization control not found');
 const elements={finalizeRun:{disabled:false}};
 let rpcCalls=0,lastAlert='';
 const ctx={
   client:{rpc:async()=>{rpcCalls++;return {data:{status:'finalized',closed_at:'2026-11-23T00:00:00Z'}}}},
   user:{id:'owner'},state:{source:'cloud',ownerId:'other',closedAt:null,sessionId:'session',items:[{id:'A'}],counts:{}},
   $:id=>elements[id]||(elements[id]={}),alert:message=>{lastAlert=message},
   confirm:()=>true,refreshCloudCounts:async()=>true,cloudRequest:query=>query,handleCloudAccessError:()=>false,
   save:()=>{},showFinalizeControls:()=>{},renderStats:()=>{},renderEditor:()=>{}
 };
 vm.createContext(ctx);
 vm.runInContext(script.slice(start,end),ctx);
 await ctx.$('finalizeRun').onclick();
 assert.equal(rpcCalls,0);
 assert.match(lastAlert,/chủ đợt/);
 ctx.state.ownerId='owner';
 await ctx.$('finalizeRun').onclick();
 assert.deepEqual(ctx.state.counts,{});
 assert.equal(rpcCalls,1);
 assert.equal(ctx.state.closedAt,'2026-11-23T00:00:00Z');
 assert.equal(elements.finalizeRun.disabled,false);
});
test('finalized runs block editing and server migration locks parent row',()=>{
 assert.ok(script.includes("if(state.source==='cloud'&&state.closedAt)return alert('Đợt kiểm kê đã chốt"));
 assert.ok(script.includes("button.disabled=lock||!!(state.source==='cloud'&&state.closedAt)"));
 const sql=fs.readFileSync(path.join(base,'supabase-finalization.sql'),'utf8');
 const guard=fs.readFileSync(path.join(base,'supabase-finalization-item-guard.sql'),'utf8');
 assert.match(sql,/pc_finalize_session/);
 assert.match(sql,/for update/i);
 assert.match(sql,/session_closed_at is not null/);
 assert.match(guard,/pc_guard_item_insert/);
 assert.match(guard,/finished_at is not null/);
});

test('finalized XLSX sums latest contributions and retains every audit event',async()=>{
 const a=script.indexOf('async function exportXlsx(){');
 const b=script.indexOf("$('exportBtn').onclick=exportXlsx;",a);
 assert.ok(a>=0&&b>a,'XLSX export handler missing');
 const sheets=[],outputs=[],alerts=[];
 const XLSX={
  utils:{book_new:()=>({}),json_to_sheet:rows=>rows,
   book_append_sheet:(_wb,rows,name)=>sheets.push({name,rows})},
  writeFile:(_wb,name)=>outputs.push(name)
 };
 const records=[
  {id:1,item_id:'A',counter_key:'guest:an',values:[1,0],actual:100,users_email:'a@example.invalid',created_at:'2026-11-23T01:00:00Z',note:''},
  {id:2,item_id:'A',counter_key:'guest:binh',values:[1,5],actual:105,users_email:'b@example.invalid',created_at:'2026-11-23T02:00:00Z',note:'kiểm lại'},
  {id:3,item_id:'B',counter_key:'guest:an',values:[10],actual:10,users_email:'a@example.invalid',created_at:'2026-11-23T02:10:00Z',note:''},
  {id:4,item_id:'C',counter_key:'guest:binh',values:[5],actual:5,users_email:'b@example.invalid',created_at:'2026-11-23T02:20:00Z',note:''},
  {id:5,item_id:'A',counter_key:'guest:an',values:[0,-10],actual:-10,counter_name:'AN',created_at:'2026-11-23T02:25:00Z',note:''}
 ];
 const state={source:'cloud',sessionId:'session',closedAt:'2026-11-23T03:00:00Z',
  items:[{id:'A',name:'Paracetamol',code:'P001',lot:'LOT1',sourceSheet:'Nhóm uống',shelf:'A',raw:{},stock:100,
   pack:[{name:'Hộp',factor:100},{name:'Viên',factor:1}]},
   {id:'B',name:'Mặt hàng giả B',raw:{},stock:10,pack:[{name:'Viên',factor:1}]},
   {id:'C',name:'Mặt hàng giả C',raw:{},stock:null,pack:[{name:'Viên',factor:1}]}],
  counts:{A:{values:[1,0],by:'a@example.invalid',checkedAt:'2026-11-23T01:00:00Z',note:''},
   B:{values:[10]},C:{values:[5]}}
 };
 const elems={exportBtn:{}};
 const ctx={XLSX,state,client:{from:()=>({select(){return this},eq(){return this},
   maybeSingle:async()=>({data:{closed_at:state.closedAt}})})},user:{},drugDisplay:item=>({name:item.name,strength:'',manufacturer:''}),
   cloudRequest:query=>query,handleCloudAccessError:()=>false,
   refreshCloudCounts:async()=>true,fetchCloudRows:async()=>records,readNxt:()=>null,
   sum:(item,values)=>item.pack.reduce((n,p,i)=>n+values[i]*p.factor,0),
   $:id=>elems[id]||(elems[id]={}),alert:message=>alerts.push(message)};
 vm.createContext(ctx);
 vm.runInContext(script.slice(a,b),ctx);
 await ctx.exportXlsx();
 assert.equal(alerts.length,0);
 assert.deepEqual(sheets.map(x=>x.name),
  ['Tổng hợp','Chi tiết kiểm','Cần kiểm lại','Lịch sử kiểm','Thông tin đợt']);
 assert.deepEqual(Array.from(sheets[2].rows,row=>row['Mã kiểm kê']),['A']);
 assert.equal(sheets[3].rows.length,5);
 assert.equal(sheets[3].rows[1]['Tổng thực kiểm'],105);
 assert.equal(sheets[3].rows[4]['Tổng thực kiểm'],-10);
 assert.equal(sheets[0].rows[0]['Thực kiểm'],95);
 assert.equal(sheets[0].rows[0]['Số lô'],'LOT1');
 assert.equal(sheets[0].rows[0]['Sheet nguồn'],'Nhóm uống');
 assert.equal(sheets[0].rows[0]['Khu vực'],'A');
 assert.equal(sheets[3].rows[0]['Sheet nguồn'],'Nhóm uống');
 assert.equal(sheets[3].rows[0]['Khu vực'],'A');
 assert.ok(outputs[0].includes('CHOT_'));
});

test('NXT reads hospital columns B and M and compares the total across all lots',()=>{
 const nxt=require('../nxt.js');
 const grid=[
  ['Báo cáo nhập xuất tồn'],
  ['', 'STT', 'Mã dược', 'Tên thuốc', 'ĐVT', '', '', '', '', '', '', '', 'S.Lượng', 'Thành tiền'],
  [1, 'A-1', 'Thuốc A', '', 'Viên', '', '', '', '', '', '', '', '1.200', '999999'],
  [2, 'B-1', 'Thuốc B', '', 'Lọ', '', '', '', '', '', '', '', 0, 0]
 ];
 const rows=nxt.read({SheetNames:['Kho'],Sheets:{Kho:{}}},{utils:{sheet_to_json:()=>grid}});
 assert.deepEqual(rows.map(({code,amount})=>[code,amount]),[['a-1',1200],['b-1',0]]);
 const items=[{id:'A1',code:'A-1',lot:'01',unit:'viên'},{id:'A2',code:'A-1',lot:'02',unit:'viên'}];
 const [empty]=nxt.compare(rows,items,{});
 assert.deepEqual([empty.actual,empty.delta,empty.reason,empty.partial],[null,null,'Chưa kiểm đủ',false]);
 const counts={A1:{actual:800}};
 const [partial]=nxt.compare(rows,items,counts);
 assert.deepEqual([partial.actual,partial.delta,partial.reason,partial.partial],[800,-400,'Thiếu',true]);
 counts.A2={actual:350};
 const [a,b]=nxt.compare(rows,items,counts);
 assert.deepEqual([a.actual,a.delta,a.reason,a.partial],[1150,-50,'Thiếu',false]);
 assert.equal(b.reason,'Không tìm thấy mã/lô');
});

test('NXT and the inventory both prioritize Mã dược over other identifiers',()=>{
 const nxt=require('../nxt.js');
 const grid=[['Mã thuốc','Mã dược','Tồn cuối'],['Q139.907','CEFOPT201',42]];
 const [row]=nxt.read({SheetNames:['Kho'],Sheets:{Kho:{}}},{utils:{sheet_to_json:()=>grid}});
 assert.equal(row.code,'cefopt201');
 assert.equal(row.amount,42);
});

test('NXT rejects invalid counts and unsafe subtotals before showing a provisional comparison',()=>{
 const nxt=require('../nxt.js');
 const rows=[{code:'a',lot:'',unit:'viên',amount:10}];
 const items=['x','y','z'].map(id=>({id,code:'A',unit:'Viên'}));
 for(const counts of [{x:{actual:2},y:{actual:0.5}}, {x:{actual:Number.MAX_SAFE_INTEGER},y:{actual:1}}]){
  const [result]=nxt.compare(rows,items,counts);
  assert.deepEqual([result.actual,result.delta,result.partial],[null,null,false]);
 }
});

test('NXT uses lot headers and flags duplicate scopes and mismatched units',()=>{
 const nxt=require('../nxt.js');
 const grid=[
  ['Mã thuốc','Số lô','ĐVT','Tồn cuối kỳ',''],
  ['','','','Số lượng','Thành tiền'],
  ['A-1','','Viên',15,999],
  ['A-1','L1','Viên',10,999],
  ['B-1','L3','Hộp',5,999],
  ['C-1','L4','Lọ',4,999]
 ];
 const rows=nxt.read({SheetNames:['Kho'],Sheets:{Kho:{}}},{utils:{sheet_to_json:()=>grid}});
 const items=[
  {id:'A',code:'A-1',lot:'L1',unit:'Viên'},
  {id:'B',code:'B-1',lot:'L3',unit:'Viên'},
  {id:'C',code:'C-1',lot:'L4',unit:'Lọ'}
 ];
 const compared=nxt.compare(rows,items,{A:{actual:10},B:{actual:5},C:{actual:4}});
 assert.deepEqual(compared.map(row=>row.reason),[
  'NXT có cả dòng tổng và dòng theo lô','NXT có cả dòng tổng và dòng theo lô','Đơn vị tính khác nhau','Khớp'
 ]);
 assert.ok(compared.slice(0,3).every(row=>row.actual===null && row.delta===null && !row.partial));
});

test('adding blisters preserves boxes and signed loose quantities',()=>{
 const context={};
 vm.runInNewContext(slice('function remapQuantities(','function ownCount(')+'\nthis.remap=remapQuantities',context);
 const box={name:'Hộp',factor:30}, loose={name:'Đơn vị lẻ',factor:1}, blister={name:'Vỉ',factor:10};
 const units=[box,loose,blister];
 assert.deepEqual(Array.from(context.remap([box,loose],units,[2,-1],0)),[2,-1,0]);
 assert.deepEqual(Array.from(context.remap([loose],[blister,loose],[-1],0)),[0,-1]);
 assert.equal(parser().sum({pack:units},[2,-1,3]),89);
});

test('Thyrozol shows a ten-tablet blister on import and keeps old box and loose counts',()=>{
 const code=slice('function inferBlisterPack(','function parseRows(');
 const ctx={};
 vm.runInNewContext(code+'\nthis.upgrade=upgradeLocalBlisters',ctx);
 const row={'Mã thuốc':'THMG T201','Tên thuốc':'Thyrozol 5mg','ĐVT':'Viên','Quy cách':'Hộp 10 vỉ x 10 viên','Số đơn vị/hộp':100};
 const [item]=parser().parseRows([row]);
 assert.deepEqual(Array.from(item.pack,p=>p.factor),[100,1,10]);
 item.pack=item.pack.slice(0,2);
 const counts={[item.id]:{values:[2,-3],actual:197}};
 const run={source:'local',items:[item],counts};
 ctx.upgrade(run);ctx.upgrade(run);
 assert.deepEqual(counts[item.id].values,[2,-3,0]);
 assert.equal(parser().sum(item,[2,-3,4]),237);
});

async function confirmWithSnapshot({switchItem=false,networkError=false}={}){
 const elements=new Map();
 const $=id=>{
  if(!elements.has(id))elements.set(id,{value:'',setAttribute(key,value){this[key]=value},classList:{contains:()=>false}});
  return elements.get(id);
 };
 const item={id:'A',name:'A',pack:[{name:'Đơn vị lẻ',factor:1}]};
 const calls=[];
 let respond;
 const response=new Promise(resolve=>{respond=resolve});
 const alerts=[];
 const ctx={$,state:{source:'cloud',sessionId:'run',items:[item],counts:{}},user:{id:'U'},selected:0,
  lock:false,cloudCountEpoch:0,guestDisplayName:'Kim',draft:{0:'3'},draftVersion:null,draftConfirmed:false,
  draftPack:item.pack.map(pack=>({...pack})),draftNote:'',draftItemId:'A',draftConflict:null,recoveredDraft:null,countDraftEdited:false,
  countRunScope:()=>JSON.stringify([ctx.state.source,ctx.state.sessionId,ctx.user.id]),
  rememberCountDraft:()=>{},clearRememberedDraft:()=>{},renderCountConnection:()=>{},cloudRequest:query=>query,
  pendingCountOperation:null,crypto:{randomUUID:()=> 'op'},countQuantity:Number,sum:(_,v)=>v[0],
  client:{rpc:async name=>{
   calls.push(name);
   return response;
  }},ownCount:()=>ctx.state.counts.A.own,save:()=>{},renderResults:()=>{},renderCompare:()=>{},showFinalizeControls:()=>vm.runInContext('updateConfirmButton()',ctx),
  revealed:false,alert:message=>alerts.push(message)};
 ctx.draftScope=ctx.countRunScope();
 vm.createContext(ctx);
 vm.runInContext(slice('let savingDraft=null;', 'function markCountEdited(){')+cloudWriteCode+
  slice("$('confirm').onclick=async()=>{","$('closeCount').onclick="),ctx);
 const saving=$('confirm').onclick();
 assert.equal($('confirm').textContent,'Đang lưu…');
 await Promise.resolve();
 assert.equal($('saveState').textContent,'Đang lưu…');
 vm.runInContext('updateConfirmButton()',ctx);
 assert.equal($('confirm')['aria-busy'],'true');
 if(switchItem){
  ctx.state.items.push({...item,id:'B',name:'B'});
  ctx.selected=1;
  $('saveState').textContent=''; // selectItem clears the previous item's message.
  ctx.draft={0:'0'};
  ctx.draftItemId='B';ctx.countDraftEdited=false;
  vm.runInContext('updateConfirmButton()',ctx);
  assert.equal($('confirm')['aria-busy'],'false');
 }
 if(networkError)respond(Promise.reject(new Error('Mất kết nối')));
 else respond({data:{status:'saved',version:'2',snapshot:{item_id:'A',actual:8,count_values:[8],own_values:[3],own_version:'2'}}});
 await saving;
 assert.equal($('confirm')['aria-busy'],'false');
 assert.deepEqual(calls,['pc_submit_count']);
 if(networkError){
  assert.equal(ctx.draftConfirmed,false);
  assert.equal($('confirm').disabled,false);
  assert.match($('saveState').textContent,/Chưa xác nhận được số đếm/);
  assert.equal(alerts.length,1);
  assert.equal(ctx.state.counts.A,undefined);
  return;
 }
 assert.deepEqual(alerts,[]);
 assert.equal(ctx.state.counts.A.actual,8);
 assert.equal(ctx.draftConfirmed,!switchItem);
 if(switchItem)assert.ok(!$('saveState').textContent);
 else {
  assert.equal($('confirm').textContent,'Đã lưu');
  assert.match($('saveState').textContent,/Đã lưu số đếm của A trên máy chủ/);
 }
 assert.equal(ctx.lock,false);
}
test('cloud confirmation uses the returned team total without a second read',()=>confirmWithSnapshot());
test('late receipt does not show a success message on another item',()=>confirmWithSnapshot({switchItem:true}));
test('a failed cloud request replaces pending feedback and allows a retry',()=>confirmWithSnapshot({networkError:true}));

test('realtime bursts coalesce, wait for a busy reader or writer and stop with the run',()=>{
 const pending=new Map();
 let events,reads=0,timer=0,requested;
 const channel={
  on(type,filter,handler){
   assert.equal(filter.filter,'session_id=eq.test');
   events=handler;
   return this;
  },
  subscribe(){return this}
 };
 const ctx={
  state:{source:'cloud',sessionId:'test'},user:{id:'member'},
  client:{channel:()=>channel,removeChannel(){}},lock:false,cloudRefreshInFlight:null,
  cloudChannel:null,cloudRefreshTimer:null,refreshCloudCounts(force,ids){reads++;requested=ids},
  setInterval:()=>++timer,clearInterval(){},
  setTimeout(fn){pending.set(++timer,fn);return timer},clearTimeout(id){pending.delete(id)}
 };
 vm.createContext(ctx);
 vm.runInContext(slice('let cloudEventTimer=',"$('confirm').onclick=async()=>"),ctx);
 function tick(){
  assert.equal(pending.size,1);
  const [[id,fn]]=pending;
  pending.delete(id);fn();
 }
 ctx.startCloudSync();
 for(let i=0;i<10;i++)events({new:{item_id:i%2?"B":"A"}});
 tick();
 assert.deepEqual([...requested],["A","B"]);
 assert.equal(reads,1);
 ctx.cloudRefreshInFlight=Promise.resolve();
 events();tick();
 ctx.cloudRefreshInFlight=null;
 ctx.lock=true;
 events();tick();
 assert.equal(reads,1);
 ctx.lock=false;
 tick();
 assert.equal(reads,2);
 assert.equal(requested,null);
 for(const item_id of ['A','B','C','D'])events({new:{item_id}});
 tick();
 assert.equal(requested,null);
 events();
 const old=events;
 ctx.startCloudSync();
 old();
 assert.equal(pending.size,0);
 events();
 ctx.stopCloudSync();
 assert.equal(pending.size,0);
});

test('targeted refresh preserves peers, handles zero and falls back for missing rows or a changed pack',async()=>{
 const run={source:'cloud',sessionId:'s',items:[],counts:{A:{actual:3},B:{actual:9}}};
 const row=(item_id,actual,version='1')=>({item_id,actual,own_version:version,own_values:[actual],count_values:[actual]});
 const reads=[];
 let missing=false,pack=false,version='1',delay;
 const ctx={client:{},state:run,user:{id:'user'},selected:0,lock:false,cloudCountEpoch:0,
  cloudRefreshInFlight:null,countConnection:{run,phase:'ready'},setCountConnection(){},
  document:{getElementById:()=>({classList:{contains:()=>false}})},$:()=>({}),
  renderStats(){},renderResults(){},showFinalizeControls(){},
  loadCloudSessionStatus:async()=>pack?{items:run.items}:null,
  async fetchCloudCountSnapshot(session,id){
   reads.push(id);
   if(delay)await delay;
   return id?(missing?[]:[row(id,0,version)]):[row('A',4),row('B',10)];
  }};
 vm.createContext(ctx);
 vm.runInContext(slice('function countFromSnapshot(r){','async function cloudRequest(')+
  slice('async function refreshCloudCounts(','function handleCloudAccessError(error)'),ctx);
 const read=()=>ctx.refreshCloudCounts(false,['A']);
 assert.equal(await read(),true);
 assert.deepEqual(reads,['A']);
 assert.equal(run.counts.B.actual,9);
 assert.equal(run.counts.A.actual,0);
 version='2';await read();
 assert.equal(run.counts.A.own.version,'2');
 missing=true;await read();
 assert.deepEqual(reads.slice(-2),['A',undefined]);
 assert.equal(run.counts.B.actual,10);
 missing=false;pack=true;await read();
 assert.deepEqual(reads.slice(-2),['A',undefined]);
 assert.equal(run.counts.A.actual,4);
 pack=false;await ctx.refreshCloudCounts(true,['A']);
 assert.equal(reads.at(-1),undefined);
 for(const change of [()=>ctx.cloudCountEpoch++,()=>{ctx.state={...run,sessionId:'other'}}]){
  let release;
  delay=new Promise(resolve=>release=resolve);
  const pending=read();
  change();release();
  assert.equal(await pending,false);
  assert.equal(run.counts.A.actual,4);
 }
});

test('catalog and counts change together only after a consistent second read',async()=>{
 const loose={name:'Đơn vị lẻ',factor:1},box={name:'Hộp',factor:10};
 const initial={id:'A',pack:[loose]},updated={id:'A',pack:[box,loose]};
 const run={source:'cloud',sessionId:'s',packEditing:true,packRevision:null,ownerId:'user',
  closedAt:null,countStock:null,previousRevision:null,items:[initial],counts:{A:{actual:20,values:[20]}}};
 const status={pack_revision:'next',owner_id:'user',closed_at:null,previous_revision:null};
 let mode='error',snapshots=0,applied=0;
 const ctx={client:{from(){return this},select(fields){this.fields=fields;return this},eq(){return this},
    async maybeSingle(){
     if(this.fields==='pack_revision'&&mode==='race')return {data:{pack_revision:'newer'}};
     return {data:status};
    }},
  state:run,user:{id:'user'},selected:0,lock:false,cloudCountEpoch:0,stockEpoch:0,stockWrite:null,
  cloudRefreshInFlight:null,countConnection:{run,phase:'ready'},setCountConnection(){},
  document:{getElementById:()=>({classList:{contains:()=>false}})},$:()=>({}),
  renderStats(){},renderResults(){},showFinalizeControls(){},syncCloudEditor(){applied++},
  handleCloudAccessError:()=>false,cloudRequest:query=>query,
  fetchCloudRows:async()=>[{id:'A',drug:updated}],
  async fetchCloudCountSnapshot(){
   if(++snapshots%2===0){
    if(mode==='error')throw Error('timeout');
    if(mode==='stale')ctx.cloudCountEpoch++;
   }
   return [{item_id:'A',actual:20,own_version:'1',own_values:[0,20],count_values:[0,20]}];
  }};
 vm.createContext(ctx);
 vm.runInContext(slice('function countFromSnapshot(r){','async function cloudRequest(')+
  slice('async function refreshCloudCounts(','function handleCloudAccessError(error)')+
  slice('async function outsideRoundOpened(',"$('finalizeRun').onclick="),ctx);
 for(mode of ['error','race','stale']){
  assert.equal(await ctx.refreshCloudCounts(true),false);
  assert.equal(run.items[0],initial);
  assert.equal(run.packRevision,null);
  assert.deepEqual(run.counts.A.values,[20]);
  assert.equal(applied,0);
 }
 mode='success';
 assert.equal(await ctx.refreshCloudCounts(true),true);
 assert.equal(run.items[0],updated);
 assert.equal(run.packRevision,'next');
 assert.deepEqual(run.counts.A.own.values,[0,20]);
 assert.equal(applied,1);
});

test('guest snapshot checks adjoining pages even if one insert shifts a previously saved item out of view', async()=>{
 const rows=Array.from({length:720},(_,i)=>({item_id:'T'+i,actual:10+i}));
 const changed=[...rows.slice(0,300),{item_id:'T299a',actual:2},...rows.slice(300)];
 for(const shifted of [false,true]){
  let retried=0;
  const ctx={
   client:{rpc:async(name,{p_session,p_offset,p_limit})=>{
    assert.equal(name,'pc_inventory_count_snapshot');
    assert.equal(p_session,'test');
    // The earlier of two concurrent pages observes an insert. The later
    // page was read before the insert, so deduplication alone misses a row.
    const source=shifted&&p_offset===p_limit-1?changed:rows;
    return {data:source.slice(p_offset,p_offset+p_limit)};
   }},
   cloudRequest:query=>query,fetchCloudCountSnapshot:()=>{retried++;return changed}
  };
  vm.runInNewContext(slice('async function guestRoundCounts(', 'async function refreshCloudCounts('),ctx);
  const result=await ctx.guestRoundCounts('test');
  assert.equal(retried,Number(shifted));
  assert.deepEqual(Array.from(result),shifted?changed:rows);
 }
});

test('a guest with a local draft or an offline save must load both rounds before recovery',()=>{
 const ctx={
  guestDisplayName:'Long',guestNameKey:name=>name.toLowerCase(),DRAFT_KEY:'draft',
  sessionStorage:{getItem:()=>null},inventoryCountQueue:{list:scope=>{
   assert.deepEqual(JSON.parse(scope),['cloud','session','guest:long']);
   return [];
  }}
 };
 vm.runInNewContext(slice('function canStageGuest(', 'async function guestRoundMarker('),ctx);
 assert.equal(ctx.canStageGuest('session'),true);
 ctx.sessionStorage.getItem=()=>'draft';
 assert.equal(ctx.canStageGuest('session'),false);
 ctx.sessionStorage.getItem=()=>null;
 ctx.inventoryCountQueue.list=()=>[{args:{p_item:'pc-le:0'}}];
 assert.equal(ctx.canStageGuest('session'),false);
});

test('only a missing team RPC permits a retry with the legacy snapshot signature',async()=>{
 const requests=[];
 const connection={rpc:async(_,args)=>{
  requests.push(args);
  return args.p_with_people?{error:{code:'PGRST202'}}:{data:[{actual:7}]};
 }};
 const ctx={cloudRequest:request=>request};
 vm.runInNewContext(slice('const legacySnapshotClients=', 'async function refreshCloudCounts('),ctx);
 const body={p_session:'demo',p_item:'A',p_offset:0,p_limit:1};
 assert.equal((await ctx.snapshotPage(connection,body)).data[0].actual,7);
 await ctx.snapshotPage(connection,body);
 assert.deepEqual(requests.map(row=>!!row.p_with_people),[true,false,false]);
 let denied=0;
 const reply=await ctx.snapshotPage({rpc:()=>{denied++;return {error:{code:'42501'}}}},body);
 assert.equal(reply.error.code,'42501');
 assert.equal(denied,1);
});
