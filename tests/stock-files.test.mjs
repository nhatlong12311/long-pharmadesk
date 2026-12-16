import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import * as XLSX from '@e965/xlsx';

const source=readFileSync(new URL('../pages/stock-files.js',import.meta.url),'utf8');
async function readSheet(rows,options={}){
  const book=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(rows),'Sheet1');
  const bytes=XLSX.write(book,{bookType:'xlsx',type:'array'});
  const file={name:'test.xlsx',arrayBuffer:async()=>bytes};
  let result;
  const self={postMessage:data=>{result=structuredClone(data);}};
  runInNewContext(source,{self,XLSX,importScripts:()=>{}});
  await self.onmessage({data:{file,...options}});
  return result;
}

test('STT groups lots, skips missing codes and preserves separate receipt/ending sums',async()=>{
  const {groups,missing}=await readSheet([
    ['Báo cáo'],['STT','ĐVT ','Nhập','Tồn cuối'],
    [' Q1 ','Viên',0,22],['q1','viên',3,'1.000,5'],['',null,6,10],['Q2','Ống',2,4]
  ]);
  assert.equal(missing,1);
  assert.equal(groups.size,2);
  assert.deepEqual(groups.get('Q1'),{code:'Q1',unit:'Viên',incoming:3,ending:1022.5});
});

test('a receipt only needs STT and Nhập and ignores Tồn cuối',async()=>{
  for(const ending of [[],['Tồn cuối']]){
    const data=await readSheet([['STT','Nhập',...ending],['Q1',2,'-'],['Q1',7,'-']],{receiptsOnly:true});
    assert.equal(data.groups.get('Q1').incoming,9);
  }
});

test('warehouse names stay attached to their STT across lots and shared display names',async()=>{
  const {stockNames,groups}=await readSheet([
    ['STT','Tên thuốc','Nhập','Tồn cuối'],
    [' q139.2222 ','A.T Granisetron 1 ml',0,2],
    ['Q139.2223','A.T Granisetron 3 ml',0,4],
    ['Q139.2222','A.T Granisetron 1 ml',2,1],
    ['Q139.2222','Tên khác cùng mã',1,1],
    ['Q4','',0,0]
  ]);
  assert.deepEqual([...stockNames.get('Q139.2222')],['A.T Granisetron 1 ml','Tên khác cùng mã']);
  assert.deepEqual([...stockNames.get('Q139.2223')],['A.T Granisetron 3 ml']);
  assert.equal(stockNames.has('Q4'),false);
  assert.equal(groups.get('Q139.2222').ending,4);
});

test('legacy files match individual codes and combine them under one drug',async()=>{
  const options={receiptsOnly:true,inventory:[{id:'a',name:'A',codes:['Q1','Q2']}]};
  const data=await readSheet([['STT','Mã thuốc','Nhập'],[1,'Q1',3],[2,'Q2',5]],options);
  assert.deepEqual(data.items,[{id:'a',incoming:8}]);
});

test('legacy matches check both the catalog unit and the units of other lots',async()=>{
  const drug={id:'a',name:'A',codes:['Q1','Q2']};
  const options={receiptsOnly:true,inventory:[{...drug,unit:'Lọ'}]};
  const header=['Mã thuốc','ĐVT','Nhập'];
  const mismatch=await readSheet([header,['Q1','Hộp',4],['Q2','Lọ',1]],options);
  assert.match(mismatch.error,/đơn vị tính tại dòng 2/);
  assert.equal(mismatch.items,undefined);
  const mixed=await readSheet([header,['Q1','Hộp',4],['Q2','Lọ',1]],{...options,inventory:[drug]});
  assert.match(mixed.error,/đơn vị tính tại dòng 3/);
  const byName=await readSheet([['Tên thuốc','Đơn vị tính','Nhập','Tồn cuối'],['A','Hộp',0,5]],{inventory:options.inventory});
  assert.match(byName.error,/đơn vị tính tại dòng 2/);
  const valid=await readSheet([header,['Q1','',0],['Q1',' LỌ ',4],['Q2','lo','1,5']],options);
  assert.deepEqual(valid.items,[{id:'a',incoming:5.5}]);
});

test('blank unit cells preserve the first known STT unit across lots',async()=>{
  const rows=[['STT','ĐVT','Nhập'],['Q1','',1],['Q1','Viên',2],['Q1','',3]];
  const options={receiptsOnly:true};
  const valid=await readSheet(rows,options);
  assert.deepEqual(valid.groups.get('Q1'),{code:'Q1',unit:'Viên',incoming:6,ending:0});
  assert.match((await readSheet([...rows,['Q1','Hộp',4]],options)).error,/đơn vị tính tại dòng 5/);
});

test('quantities allow Excel noise but never round extra decimal digits or exceed the daily limit',async()=>{
  const header=['STT','Nhập','Tồn cuối'];
  const valid=await readSheet([header,['Q1',0.1+0.2,'999.999.998,999'],['Q1','1,005',0.001]]);
  assert.deepEqual(valid.groups.get('Q1'),{code:'Q1',unit:'',incoming:1.305,ending:999999999});
  for(const values of [[0.0004,0],[0,1.0004],['0,0004',0],[0,1000000000]]){
    assert.match((await readSheet([header,['Q1',...values]])).error,/dòng 2/);
  }
  assert.match((await readSheet([header,['Q1',999999999,0],['Q1',0.001,0]])).error,/dòng 3/);
});

test('invalid cells and mixed units cannot become partial totals',async()=>{
  const header=['STT','ĐVT','Nhập','Tồn cuối'];
  const row=['Q1','Ống',2,5];
  assert.match((await readSheet([header,row,['Q1','Lọ',0,30]])).error,/đơn vị/);
  assert.match((await readSheet([header,row,['Q1','Ống','',8]])).error,/dòng 3/);
  assert.match((await readSheet([header,row,['Q1','Ống',1,-4]])).error,/dòng 3/);
});

test('master uses absolute C, F and P and retains multiple names per STT',async()=>{
  const row=(name,strength,code)=>{
    const values=[];values[2]=name;values[5]=strength;values[15]=code;return values;
  };
  const data=await readSheet([row('Tên dược','HÀM LƯỢNG','MÃ THÔNG TƯ'),row('A','5mg','q1'),row('B','5mg','Q1')],{master:true});
  assert.deepEqual([...data.names.get('Q1')],['A 5mg','B 5mg']);
});

test('numeric STT still has priority over a separate pharmacy code when linked',async()=>{
  const options={receiptsOnly:true,inventory:[{id:'a',name:'A',codes:['32','Q1']}]};
  const data=await readSheet([['STT','Mã thuốc','Nhập'],[32,'Q1',3]],options);
  assert.equal(data.groups.get('32').incoming,3);
});
