'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../groups.js');
const {allocate} = require('../rounds.js');
const session = require('../round-session.js');
const {active, started, label, prepare, validate, liveGroups, report} = session;
const selected = globalThis.pharmaGroups.labels[0];
const display = item => ({name:item.name, strength:item.strength, manufacturer:'Hãng mẫu'});
const count = (actual, by = 'NV 01') => ({actual, values:[actual], by, checkedAt:'2026-01-01T08:00:00Z', note:'Ghi chú '+by});

function fixture() {
  // Keep the same display name on all rows. Two also share code and strength
  // but belong to distinct lots. Linking by any of these fields loses counts.
  const base = [
    ['a','A','L1','5 mg',10,selected], ['b','B','L1','10 mg',0,selected],
    ['c','A','L2','5 mg',null,selected], ['d','C','L1','5 mg',7,'Khác']
  ].map(([id,code,lot,strength,stock,inventoryGroup]) => ({
    id, code, lot, strength, stock, inventoryGroup, name:'Thuốc mẫu', unit:'Viên', roundInside:true,
    pack:[{name:'Đơn vị lẻ',factor:1}], raw:{'Dòng nguồn':id}
  }));
  const extra = allocate(base, [selected], ['NV 01','NV 02'], display);
  const items = prepare(base, extra);
  const byBase = Object.fromEntries(items.filter(row=>row.roundBase).map(row=>[row.roundBase,row]));
  return {base, extra, items, byBase};
}

test('ordinary runs stay ordinary, inside runs show provisional quantities before outside work starts', () => {
  const {base}=fixture(), ordinary=base.map(({roundInside,...rest})=>rest);
  assert.equal(globalThis.inventoryRoundSession,session);
  assert.equal(active(ordinary),false);
  assert.equal(label(ordinary[0]),'');
  assert.doesNotThrow(()=>validate(ordinary));
  assert.equal(active(base),true);
  assert.equal(started(base),false);
  assert.match(label(base[0]),/Trong nhà/);
  const result=report(base, {a:count(2), b:count(0), d:count(7)}, display);
  assert.equal(result.completed,0);
  assert.equal(result.details.length,3);
  assert.deepEqual(result.assignments,[]);
  assert.deepEqual(result.diff.map(r=>r['Mã kiểm kê']),['a']);
  assert.deepEqual(result.summary.map(r=>r['Thực kiểm']),[2,0,'',7]);
  assert.deepEqual(result.summary.map(r=>r['Chênh lệch']),[-8,0,'',0]);
  assert.deepEqual(result.summary.map(r=>r['Trạng thái']),[
    'Tạm tính · Chưa mở đợt Lẻ','Tạm tính · Chưa mở đợt Lẻ','Chưa mở đợt Lẻ','Tạm tính · Chưa mở đợt Lẻ']);
});

test('launch freezes one link per selected id and prefers the latest pack over a stale preview', () => {
  const {base, extra}=fixture();
  const own=base[0];
  own.pack=[{name:'Hộp',factor:12},...own.pack];
  const before=structuredClone({base, extra});
  const combined=prepare(base,extra);
  assert.deepEqual({base,extra},before);
  assert.equal(started(combined),true);
  assert.equal(combined.length,7);
  assert.deepEqual(combined.slice(0,4),base);
  assert.deepEqual(combined.find(r=>r.roundBase===own.id).pack,own.pack);
  assert.ok(combined.slice(4).every(r=>r.roundSize===3 && !r.roundInside && /Ngoài kệ/.test(label(r))));
  assert.doesNotThrow(()=>validate(JSON.parse(JSON.stringify(combined)).reverse()));
  assert.throws(()=>prepare(combined,extra));
  assert.throws(()=>prepare(base,[]));
  assert.throws(()=>prepare([{...own,roundInside:false}],extra));
  assert.throws(()=>prepare(Array(20000).fill(own),extra),/20.000/);
  for (const change of [{roundBase:'unknown'}, {code:'Changed'}, {inventoryGroup:'Khác'},
    {name:'Tên mới'}, {lot:'L99'}, {strength:'500 mg'}, {unit:'Lọ'}])
    assert.throws(()=>prepare(base,[{...extra[0],...change},...extra.slice(1)]));
});

test('report links by physical id across reordered rows, including zero counts and inside-only medicines', () => {
  const {items,byBase}=fixture();
  const counts={a:count(6), [byBase.a.id]:count(5,'NV 03'), b:count(0), [byBase.b.id]:count(0),
    c:count(9), [byBase.c.id]:count(-2), d:count(7)};
  const before=structuredClone({items,counts});
  const result=report([...items].reverse(),counts,display);
  assert.deepEqual({items,counts},before);
  assert.equal(result.completed,4);
  assert.equal(result.summary.length,4);
  assert.equal(result.details.length,7);
  assert.equal(result.assignments.length,3);
  assert.deepEqual(result.diff.map(r=>r['Mã kiểm kê']),['a']);
  const {a,b,c,d}=Object.fromEntries(result.summary.map(r=>[r['Mã kiểm kê'],r]));
  assert.deepEqual([a['Trong nhà'],a['Ngoài kệ'],a['Thực kiểm'],a['Chênh lệch']],[6,5,11,1]);
  assert.deepEqual([a['Mã dược'],a['Hàm lượng'],a['Số lô'],a['Dòng nguồn']],['A','5 mg','L1','a']);
  assert.equal(a['Người kiểm lẻ'],'NV 03');
  assert.equal(a['Phân công kiểm lẻ'],byBase.a.roundWorker);
  assert.equal(a['Ghi chú lẻ'],'Ghi chú NV 03');
  assert.deepEqual([b['Mã dược'],b['Tồn máy'],b['Thực kiểm'],b['Chênh lệch'],b['Trạng thái']],['B',0,0,0,'Khớp']);
  assert.deepEqual([c['Số lô'],c['Thực kiểm'],c['Chênh lệch'],c['Tồn máy']],['L2',7,'','']);
  assert.deepEqual([d['Kiểm lẻ'],d['Ngoài kệ'],d['Thực kiểm'],d['Chênh lệch']],['Không áp dụng','',7,0]);
  const outside=result.details.find(r=>r['Mã kiểm kê']===byBase.a.id);
  assert.equal(outside['Đơn vị lẻ (x1)'],5);
  assert.match(outside['Đợt'],/Ngoài kệ/);
});

test('partial, missing, and zero are distinct in the report and in assignments', () => {
  const {items,byBase}=fixture();
  const result=report(items,{a:count(0),[byBase.b.id]:count(3)},display);
  assert.equal(result.completed,0);
  assert.deepEqual(result.diff.map(r=>r['Mã kiểm kê']),['a','b']);
  assert.deepEqual(result.summary.map(r=>r['Thực kiểm']),[0,3,'','']);
  assert.deepEqual(result.summary.map(r=>r['Trạng thái']),['Tạm tính · Thiếu Ngoài kệ','Tạm tính · Thiếu Trong nhà','Chưa kiểm','Thiếu Trong nhà']);
  assert.deepEqual(result.summary.map(r=>r['Chênh lệch']),[-10,3,'','']);
  assert.equal(result.assignments.find(r=>r['Mã kiểm kê']==='b')['Ngoài kệ'],3);
  assert.equal(result.assignments.find(r=>r['Mã kiểm kê']==='a')['Ngoài kệ'],'');
});

test('shared comparisons reject conflicting targets and different units even with a known subtotal', () => {
  const {items,byBase}=fixture();
  const overlap=session.sharedRows(items,[{ids:['a'],amount:10},{ids:[byBase.a.id],amount:8}],{a:count(7)});
  assert.equal(overlap.length,2);
  assert.ok(overlap.every(row=>row.actual===null && row.delta===null && !row.partial));
  const units=session.sharedRows(items.map(item=>item.id==='d'?{...item,unit:'Hộp'}:item),
    [{ids:['a','d'],amount:10}],{a:count(7)});
  assert.equal(units[0].reason,'Đơn vị tính khác nhau');
  assert.equal(units[0].delta,null);
});

test('live stock includes both rounds of every matching lot once, preserves the target and falls back to known stock', () => {
  const {items,byBase}=fixture();
  const groups=[{amount:37,ids:['a','c']},{amount:7,ids:['d']}];
  const before=structuredClone(groups), expanded=liveGroups(items,groups);
  assert.deepEqual(groups,before);
  assert.deepEqual(expanded[0],{amount:37,ids:['a','c',byBase.a.id,byBase.c.id]});
  assert.deepEqual(expanded[1],groups[1]);
  assert.deepEqual(expanded[2],{amount:0,ids:['b',byBase.b.id]});
  assert.deepEqual(liveGroups(items,expanded),expanded);
  assert.deepEqual(liveGroups(items,[]),[{amount:10,ids:['a',byBase.a.id]},{amount:0,ids:['b',byBase.b.id]}]);
});

test('incomplete cloud snapshots, malformed IDs and mismatched item links cannot produce reports', () => {
  const {items,base}=fixture(), [first,second,last]=items.slice(base.length);
  const bad=[
    items.slice(0,-1), items.slice(1), [...items,base[0]],
    [...base,first,last], [...base,first,first,last],
    [{...base[0],roundInside:false},...base.slice(1)],
    [{...base[0],id:'pc-le:0'}], [{id:'old',roundWorker:'NV 01'}],
    ...[{id:'pc-le:3'}, {id:'outside'}, {roundBase:second.roundBase}, {roundSize:2},
      {roundWorker:''}, {roundShelf:''}, {name:'Khác'}, {lot:'L99'}, {code:'Z'}, {unit:'Lọ'}, {strength:'500 mg'}]
      .map(change=>[...base,{...first,...change},second,last])
  ];
  for (const rows of bad) {
    assert.throws(()=>validate(rows));
    assert.throws(()=>report(rows,{},display));
  }
});
