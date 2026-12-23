'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../groups.js');
const rounds = require('../rounds.js');
const {readRoster, shelf, defaults, allocate, pairs} = rounds;
const {labels, legacy} = globalThis.pharmaGroups;
const standard = labels.filter(defaults);
const staff = n => Array.from({length:n}, (_,i) => 'NV ' + (i+1));
const sample = sizes => sizes.flatMap((size,s) => Array.from({length:size}, (_,i) => ({
  id:'r'+s+'_'+i, name:'Thuốc '+(size-i), inventoryGroup:legacy[s], stock:i,
  pack:[{name:'Đơn vị lẻ', factor:1}], deviceGroup:null, roundInside:true
})));
const loads = (rows,names) => names.map(n => rows.filter(r => r.roundWorker === n).length);
function balanced(rows, names) {
  const sizes = loads(rows,names);
  assert.ok(Math.max(...sizes)-Math.min(...sizes) <= 1);
}
function contiguous(rows) {
  const chunks = rows.filter((r,i) => !i || rows[i-1].roundWorker !== r.roundWorker);
  assert.equal(chunks.length,new Set(rows.map(r => r.roundWorker)).size);
}

test('roster reads only marked names from Sheet2 with headers in either order', () => {
  const headers = ['Tham gia kiểm','Cột khác','  Họ và tên '];
  const Sheet2 = [['Danh sách'],headers,[' x ','',' NV 1 '],['X','','NV 2'],['xx','','NV 3'],
    [true,'','NV 4'],['','','NV 1'],['✓','','NV 5']];
  const book = {Sheets:{get Sheet1() { throw Error('Unexpected read'); }, Sheet2}};
  const XLSX = {utils:{sheet_to_json:(sheet,opts) => {
    assert.equal(sheet,Sheet2);
    assert.equal(opts.header,1);
    return sheet;
  }}};
  assert.deepEqual(readRoster(book,XLSX), ['NV 1','NV 2']);
  assert.equal(globalThis.inventoryRounds, rounds);
});

test('missing, unmarked, incomplete and duplicate roster rows fail before allocation', () => {
  const XLSX = {utils:{sheet_to_json:s => s}}, header = ['Họ và tên','Tham gia kiểm'];
  for (const Sheet2 of [null, [], [header], [['Tên','Tham gia kiểm'],['NV 1','x']],
    [header,['NV 1','']], [header,['','x']], [header,['NV 1','x'],[' nv  1 ','X']],
    [[...header,'Họ và tên'],['NV 1','x','NV 2']]]) {
    assert.throws(() => readRoster({Sheets:{Sheet2}},XLSX));
  }
});

test('standard subdivisions share shelves, user groups remain separate and optional', () => {
  assert.deepEqual(standard.map(shelf), ['Kệ 1','Kệ 1','Kệ 1','Kệ 2','Kệ 2','Kệ 2',
    'Kệ 3','Kệ 3','Kệ 3','Dịch','Tủ lạnh']);
  assert.deepEqual(legacy.map(shelf), ['Kệ 1','Kệ 2','Kệ 3','Dịch','Tủ lạnh']);
  for (const label of ['Khác','Phòng số 2','Nhóm 2 · Khu riêng']) {
    assert.equal(defaults(label),false);
    assert.equal(shelf(label),label);
  }
  assert.equal(shelf('1.3'),'Kệ 1');
  assert.equal(shelf('Dịch'),'Dịch');
});

test('allocation sorts the display name, strength and code within a shelf across selected subgroups', () => {
  const rows = [
    [labels[4],'A','10mg','A'],[labels[0],'Thuốc 10','10mg','A'],[labels[1],'Thuốc 2','10mg','A'],
    [labels[0],'Thuốc 2','2mg','A10'],[labels[1],'Thuốc 2','2mg','A2'],[labels[2],'A','1mg','A'],
    ['Khác','B','1mg','B']
  ].map(([inventoryGroup,title,dose,code],i) => ({...sample([1])[0],id:'row'+i,
    inventoryGroup,title,dose,code,raw:{source:i}}));
  const before=structuredClone(rows);
  const out = allocate(rows,[labels[1],labels[4],labels[0]],staff(2),r=>({name:r.title,strength:r.dose}));
  assert.deepEqual(rows,before);
  assert.deepEqual(out.map(r=>r.roundBase),['row4','row3','row2','row1','row0']);
  assert.deepEqual(out.map(r=>r.id),['pc-le:0','pc-le:1','pc-le:2','pc-le:3','pc-le:4']);
  for (const item of out) {
    const original=rows.find(r=>r.id===item.roundBase);
    const {roundInside,deviceGroup,...rest}=original;
    assert.deepEqual(item,{...rest,id:item.id,roundBase:original.id,
      roundWorker:item.roundWorker,roundShelf:shelf(original.inventoryGroup)});
  }
});

test('rotating extras bound the load spread globally and on every shelf, including short shelves', () => {
  for (const sizes of [[146,156,147,59,27],[3,1,2,3,1],[1,0,1,0,1]]) {
    const rows = sample(sizes).reverse();
    for (const n of [1,3,7,18]) {
      const names=staff(n), out=allocate(rows,legacy,names);
      assert.equal(out.length,rows.length);
      assert.equal(new Set(out.map(r => r.roundBase)).size,rows.length);
      balanced(out,names);
      for (const group of legacy) {
        const section=out.filter(r => r.roundShelf===shelf(group));
        balanced(section,names);
        contiguous(section);
      }
    }
  }
});

test('route keeps one A–Z block per person and shelf mode prioritizes a single shelf', () => {
  const items=sample([146,156,147,59,27]), names=staff(18);
  const route=allocate(items,legacy,names,undefined,'route');
  contiguous(route);
  assert.deepEqual(loads(route,names),[...Array(13).fill(30),...Array(5).fill(29)]);
  const byShelf=allocate(items,legacy,names,undefined,'shelf');
  assert.deepEqual(byShelf.map(r=>r.roundBase),route.map(r=>r.roundBase));
  assert.deepEqual(legacy.map(group=>new Set(byShelf.filter(r=>r.roundShelf===shelf(group))
    .map(r=>r.roundWorker)).size),[5,5,5,2,1]);
  for (const name of names) assert.equal(new Set(byShelf.filter(r=>r.roundWorker===name).map(r=>r.roundShelf)).size,1);
  const fewer=allocate(items,legacy,staff(3),undefined,'shelf');
  contiguous(fewer);
  balanced(fewer,staff(3));
  assert.equal(allocate(sample([1,1]),legacy,names,undefined,'shelf').length,2);
});

test('rejects bad input, second allocations, duplicate ids and generated id collisions', () => {
  const rows=sample([2]), names=staff(2);
  for (const invalid of [[],[{id:''}],[rows[0],rows[0]],[{...rows[0],id:'pc-le:0'}],
    [...rows,...allocate(rows,legacy,names)]]) assert.throws(()=>allocate(invalid,legacy,names));
  for (const bad of [[],[''],['x','X'],null]) assert.throws(()=>allocate(rows,legacy,bad));
  for (const bad of [[],[''],['Khác'],null]) assert.throws(()=>allocate(rows,bad,names));
  assert.throws(()=>allocate(rows,legacy,names,undefined,'unsupported'));
});

test('partial results never finalize a two-round total early, zero and signed counts are valid', () => {
  const [a,b] = sample([1,1]), [x] = allocate([a,b],[legacy[0]],staff(1));
  const rows = [x,a,b], counts = {[x.id]:{actual:0},[b.id]:{actual:7}};
  assert.deepEqual(pairs(rows,counts),[
    {item:a,outside:x,insideCount:null,outsideCount:counts[x.id],partial:0,actual:null,complete:false},
    {item:b,outside:null,insideCount:counts[b.id],outsideCount:null,partial:7,actual:7,complete:true}
  ]);
  counts[a.id]={actual:4};
  counts[x.id]={actual:-1};
  const [complete]=pairs(rows,counts);
  assert.equal(complete.actual,3);
  assert.equal(complete.partial,3);
  assert.equal(complete.complete,true);
  assert.equal(complete.insideCount,counts[a.id]);
  assert.equal(pairs(rows,{[a.id]:{actual:4}})[0].actual,null);
  assert.equal(pairs(rows,{[a.id]:{actual:4}})[0].partial,4);
  assert.ok(pairs(rows).every(r=>!r.complete && r.partial===null && r.actual===null));
  assert.throws(()=>pairs(rows,{[a.id]:{actual:Number.MAX_SAFE_INTEGER},[x.id]:{actual:1}}));
});

test('bad round links and duplicate row ids cannot silently combine unrelated counts', () => {
  const [a]=sample([1]), [x]=allocate([a],legacy,staff(1));
  for (const rows of [[a,a],[x],[a,x,{...x,id:'other'}],[a,{...x,roundBase:x.id}],
    [a,{...x,roundWorker:''}],[a,{...x,roundInside:true}],[a,{...x,roundBase:null}],
    [a,{...x,roundShelf:undefined}]]) assert.throws(()=>pairs(rows));
});
