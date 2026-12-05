'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const dashboard = require('../dashboard.js');

const item = (id, options = {}) => ({id, name: id, shelf: 'A', stock: null,
  unit: 'Viên', pack: [{name: 'Hộp', factor: 10}, {name: 'Lẻ', factor: 1}], ...options});

test('browser script exposes the same helper without a CommonJS runtime', () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../dashboard.js'), 'utf8')
    + '\nthis.summary = inventoryDashboard.summarize([], {});', context);
  assert.equal(context.summary.total, 0);
  assert.equal(context.summary.percent, 0);
});

test('progress counts original rows and treats saved zero differently from unentered', () => {
  const items = [item('a', {code: 'SAME', stock: 0}), item('b', {code: 'SAME', stock: 10}),
    item('c', {stock: null}), item('d', {stock: undefined})];
  const summary = dashboard.summarize(items, {a: {actual: 0}, c: {actual: 0}, d: {actual: 4},
    deleted: {actual: 99}});
  assert.deepEqual([summary.total, summary.done, summary.left, summary.percent], [4, 3, 1, 75]);
  assert.deepEqual([summary.compared, summary.diff], [1, 0]);
  assert.equal(summary.areas[0].total, 4);
});

test('almost complete inventory stays below 100 percent until its last row is counted', () => {
  const items = Array.from({length: 1000}, (_, index) => item(String(index)));
  const counts = Object.fromEntries(items.slice(0, -1).map(row => [row.id, {actual: 0}]));
  const pending = dashboard.summarize(items, counts);
  assert.deepEqual([pending.done, pending.left, pending.percent], [999, 1, 99]);
  assert.equal(pending.areas[0].percent, 99);

  counts[items.at(-1).id] = {actual: 0};
  const complete = dashboard.summarize(items, counts);
  assert.deepEqual([complete.done, complete.left, complete.percent], [1000, 0, 100]);
  assert.equal(complete.areas[0].percent, 100);
});

test('combined actual takes precedence over one contributor values and signed pack fallback works', () => {
  const items = [item('a', {stock: 30}), item('b', {stock: 17}), item('c', {stock: 0})];
  const summary = dashboard.summarize(items, {
    a: {actual: 30, values: [1, 0]}, b: {values: [2, -3]}, c: {values: [0, -2]},
  });
  assert.deepEqual([summary.done, summary.compared, summary.diff], [3, 3, 1]);
});

test('all five named areas and an unassigned area survive summary without normalization or truncation', () => {
  const items = ['Khu E', 'Khu B', 'Khu D', 'Khu A', 'Khu C', ''].map((shelf, i) => item(String(i), {shelf}));
  const summary = dashboard.summarize(items, {'0': {actual: 0}});
  assert.deepEqual(summary.areas.map(area => area.name), ['Chưa phân kệ', 'Khu A', 'Khu B', 'Khu C', 'Khu D', 'Khu E']);
  assert.equal(summary.areas.find(area => area.name === 'Khu E').percent, 100);
  assert.equal(summary.areas.reduce((total, area) => total + area.total, 0), items.length);
  assert.equal(dashboard.summarize([item('x', {shelf: ' A '}), item('y', {shelf: 'A'})]).areas.length, 2);
});

test('group names prefer exact source worksheets and support older inventory metadata', () => {
  assert.equal(dashboard.groupName(item('a', {sourceSheet: ' Sheet A ',
    raw: {'Sheet nguồn': 'Older sheet'}, shelf: 'Shelf 1'})), ' Sheet A ');
  assert.equal(dashboard.groupName(item('b', {sourceSheet: ' ',
    raw: {'Sheet nguồn': 'Sheet B'}, shelf: 'Shelf 1'})), 'Sheet B');
  assert.equal(dashboard.groupName(item('c', {shelf: ' Shelf C '})), ' Shelf C ');
  assert.equal(dashboard.groupName({sourceSheet: '', shelf: ''}), 'Chưa phân kệ');
});

test('catalog files distinguish an empty inventory from older rows with no source filename', () => {
  assert.deepEqual(dashboard.catalogFiles(),
    {inventory: '', drugs: '', hasInventory: false, hasDrugCatalog: false});
  assert.deepEqual(dashboard.catalogFiles([item('legacy', {name: 'Đợt tháng 11',
    packText: 'Hộp 10 viên', raw: {'Tên file': 'not-the-inventory-source.xlsx'}})]),
    {inventory: '', drugs: '', hasInventory: true, hasDrugCatalog: false});
});

test('catalog files prefer explicit inventory provenance and preserve the exact filenames', () => {
  const row = item('a', {inventoryFileName: ' dmkk11.xlsx ',
    raw: {'File danh mục kiểm kê': 'outdated.xlsx'}, drugCatalogFileName: ' DM thuốc + quy cách.xlsx '});
  assert.deepEqual(dashboard.catalogFiles([row]), {inventory: ' dmkk11.xlsx ',
    drugs: ' DM thuốc + quy cách.xlsx ', hasInventory: true, hasDrugCatalog: true});
  assert.equal(dashboard.catalogFiles([item('fallback', {inventoryFileName: ' \t',
    raw: {'File danh mục kiểm kê': 'dmkk12.xlsx'}})]).inventory, 'dmkk12.xlsx');
});

test('catalog files ignore non-string or empty filename metadata instead of inventing file names', () => {
  const rows = [item('a', {inventoryFileName: true, drugCatalogFileName: false}),
    item('b', {inventoryFileName: 123, drugCatalogFileName: {name: 'not-a-stored-name.xlsx'}}),
    item('c', {inventoryFileName: '', raw: {'File danh mục kiểm kê': ' \t'},
      drugCatalogFileName: '\n', file: 'C:\\fakepath\\not-source-metadata.xlsx'})];
  assert.deepEqual(dashboard.catalogFiles(rows),
    {inventory: '', drugs: '', hasInventory: true, hasDrugCatalog: false});
});

test('older catalog and display profiles identify a drug catalog without fabricating its filename', () => {
  for (const metadata of [{catalog: {name: 'Tên thuốc chuẩn'}}, {display: {name: 'Tên cũ'}}]) {
    assert.deepEqual(dashboard.catalogFiles([item('legacy', metadata)]),
      {inventory: '', drugs: '', hasInventory: true, hasDrugCatalog: true});
  }
  assert.deepEqual(dashboard.catalogFiles([item('unmatched', {drugCatalogFileName: 'danh-muc.xlsx'})]),
    {inventory: '', drugs: 'danh-muc.xlsx', hasInventory: true, hasDrugCatalog: true});
});

test('catalog source filenames survive JSON storage and remain stable across cloud row order', () => {
  const rows = [item('r2', {inventoryFileName: 'Kho 10.xlsx', drugCatalogFileName: 'Quy cách 10.xlsx'}),
    item('r10', {raw: {'File danh mục kiểm kê': 'Kho 2.xlsx'}, drugCatalogFileName: 'Quy cách 2.xlsx'}),
    item('r1', {inventoryFileName: 'Kho 10.xlsx', drugCatalogFileName: 'Quy cách 10.xlsx'})];
  const before = JSON.stringify(rows);
  const expected = {inventory: 'Kho 2.xlsx · Kho 10.xlsx', drugs: 'Quy cách 2.xlsx · Quy cách 10.xlsx',
    hasInventory: true, hasDrugCatalog: true};
  assert.deepEqual(dashboard.catalogFiles(rows), expected);
  const restored = JSON.parse(before);
  assert.deepEqual(dashboard.catalogFiles([restored[2], restored[0], restored[1]]), expected);
  assert.equal(JSON.stringify(rows), before);
});

test('all worksheet groups remain distinct across shared shelves and combine shelves within one sheet', () => {
  const items = Array.from({length: 7}, (_, index) => item(String(index), {
    sourceSheet: 'Nhóm ' + (7 - index), shelf: 'Kệ chung', stock: 0,
  }));
  items.push(item('extra', {sourceSheet: 'Nhóm 1', shelf: 'Kệ phụ', unit: 'Hộp', stock: 0}));
  const summary = dashboard.summarize(items, {'0': {actual: 0}, '6': {actual: 0}});
  assert.equal(summary.areas.length, 7);
  assert.deepEqual(summary.areas.map(area => area.name),
    ['Nhóm 7', 'Nhóm 6', 'Nhóm 5', 'Nhóm 4', 'Nhóm 3', 'Nhóm 2', 'Nhóm 1']);
  const first = summary.areas.find(area => area.name === 'Nhóm 1');
  const last = summary.areas.find(area => area.name === 'Nhóm 7');
  assert.deepEqual([first.total, first.done, first.left, first.percent], [2, 1, 1, 50]);
  assert.deepEqual([last.total, last.done, last.percent], [1, 1, 100]);
  assert.deepEqual([summary.total, summary.done, summary.compared, summary.diff], [8, 2, 2, 0]);
});

test('worksheet groups keep the imported workbook order instead of alphabetical order', () => {
  const names = ['Tt', 'Lạnh', 'Dịch', 'KS', 'UT', 'VC'];
  const items = names.flatMap((sourceSheet, index) => [
    item(index + '-a', {sourceSheet, shelf: 'Kệ 1'}),
    item(index + '-b', {sourceSheet, shelf: 'Kệ 2'}),
  ]);
  assert.deepEqual(dashboard.summarize(items).areas.map(area => area.name), names);
});

test('stored worksheet indices preserve workbook order when cloud item rows arrive shuffled', () => {
  const names = ['Tt', 'Lạnh', 'Dịch', 'KS', 'UT', 'VC'];
  const rows = names.map((sourceSheet, sourceSheetIndex) =>
    item('row-' + sourceSheetIndex, {sourceSheet, sourceSheetIndex, shelf: 'Kệ chung'}));
  const shuffled = [rows[2], rows[5], rows[0], rows[4], rows[1], rows[3]];
  shuffled.push(item('missing-index', {sourceSheet: 'Nhóm không có thứ tự', sourceSheetIndex: NaN}));
  shuffled.push(item('negative-index', {sourceSheet: 'Nhóm thứ tự không hợp lệ', sourceSheetIndex: -1}));
  const summary = dashboard.summarize(shuffled);
  assert.deepEqual(summary.areas.map(area => area.name),
    [...names, 'Nhóm không có thứ tự', 'Nhóm thứ tự không hợp lệ']);
  assert.deepEqual(shuffled.slice(0, 6).map(row => row.sourceSheet),
    ['Dịch', 'VC', 'Tt', 'UT', 'Lạnh', 'KS']);
});

test('invalid stock and malformed quantities do not become a zero comparison', () => {
  const items = [item('a', {stock: '0'}), item('b', {stock: Infinity}), item('c', {stock: 0}),
    item('d', {stock: 0})];
  const summary = dashboard.summarize(items, {a: {actual: 0}, b: {actual: 0},
    c: {values: ['oops', 0]}, d: {values: [Number.MAX_SAFE_INTEGER, 0]}});
  assert.equal(summary.done, 4);
  assert.equal(summary.compared, 0);
  assert.equal(summary.diff, 0);
});

test('NXT ranking uses absolute finite deltas, deterministic ties, and unresolved rows last', () => {
  const rows = [{id: 'pending', label: 'A', delta: null}, {id: 'small', label: 'C', delta: 1},
    {id: 'plus', label: 'B', code: '02', delta: 10}, {id: 'minus', label: 'A', delta: -10},
    {id: 'same', label: 'B', code: '01', delta: -10}, {id: 'match', label: 'A', delta: 0},
    {id: 'string', label: 'B', delta: '100'}, {id: 'infinite', label: 'C', delta: Infinity},
    {id: 'nan', label: 'D', delta: NaN}];
  const original = [...rows];
  const ranked = dashboard.rankNxt(rows);
  assert.deepEqual(ranked.map(row => row.id), ['minus', 'same', 'plus', 'small', 'match',
    'pending', 'string', 'infinite', 'nan']);
  assert.deepEqual(rows, original);
  assert.notEqual(ranked, rows);
});

test('timeline preserves history quantities, identities and updates in real chronological order', () => {
  const items = [item('a'), item('b')];
  const counts = {a: {actual: 99, checkedAt: '2099-01-01T00:00:00Z', history: [
    {entered_at: '2026-12-05T09:00:00+07:00', person: 'An', actual: 12, quantities: [1, 2], updated: false},
    {entered_at: '2026-12-05T02:15:00Z', person: 'An', actual: -3, quantities: [0, -3], updated: true},
  ]}, b: {history: [{entered_at: '2026-12-05T02:10:00Z', person: 'Bình', actual: 0, updated: false}]}};
  const before = JSON.stringify(counts);
  const events = dashboard.localActivity(items, counts);
  assert.deepEqual(events.map(event => event.actual), [-3, 0, 12]);
  assert.deepEqual(events.map(event => event.person), ['An', 'Bình', 'An']);
  assert.deepEqual(events.map(event => event.itemIndex), [0, 1, 0]);
  assert.deepEqual(events[0].quantities, [0, -3]);
  assert.equal(events[0].updated, true);
  assert.equal(events[0].entered_at, '2026-12-05T02:15:00Z');
  assert.equal(events[0].legacy, false);
  assert.equal(JSON.stringify(counts), before);
});

test('timeline falls back only for legacy records and puts undated events last', () => {
  const events = dashboard.localActivity([item('a'), item('b'), item('c'), item('d')], {
    a: {values: [2, -3], checkedAt: '2026-12-05T02:00:00Z', by: 'An', note: 'Đã lưu'},
    b: {actual: 4, history: []}, c: {actual: 0, by: 'Bình'},
  });
  assert.equal(events.length, 2);
  assert.equal(events[0].actual, 17);
  assert.equal(events[0].person, 'An');
  assert.equal(events[0].note, 'Đã lưu');
  assert.equal(events[0].legacy, true);
  assert.equal(events[1].item_id, 'c');
  assert.equal(events[1].actual, 0);
});

test('workspace information counts shelf locations within groups and keeps zero counts distinct from pending', () => {
  assert.deepEqual(dashboard.workspaceInfo(), {groupCount: 0, shelfCount: 0,
    countedRows: 0, remainingRows: 0, latestSaved: null});
  const items = [item('a', {sourceSheet: 'Nhóm A', shelf: '01'}),
    item('b', {sourceSheet: 'Nhóm A', shelf: '01'}),
    item('c', {sourceSheet: 'Nhóm B', shelf: '01'}),
    item('d', {sourceSheet: 'Nhóm B', shelf: '02'}),
    item('e', {sourceSheet: 'Nhóm B', shelf: ''}),
    item('f', {sourceSheet: 'Nhóm B', shelf: 'Chưa phân kệ'})];
  const result = dashboard.workspaceInfo(items, {a: {actual: 0}, c: {actual: 12},
    removed: {actual: 99, checkedAt: '2099-01-01T00:00:00Z', by: 'Deleted item'}});
  assert.deepEqual(result, {groupCount: 2, shelfCount: 3,
    countedRows: 2, remainingRows: 4, latestSaved: null});
});

test('workspace latest snapshot compares valid timestamps without attributing the combined total to a person', () => {
  const items = [item('a'), item('b'), item('c'), item('d')];
  const result = dashboard.workspaceInfo(items, {
    a: {checkedAt: '2026-12-05T09:00:00+07:00', by: 'An', actual: 12},
    b: {checkedAt: '2026-12-05T02:01:00Z', by: 'Bình', actual: 30, values: [1, 0]},
    c: {checkedAt: 'not-a-date', by: 'Unknown', actual: 100},
    d: {checkedAt: null, actual: 100},
  });
  assert.deepEqual(result.latestSaved, {time: '2026-12-05T02:01:00.000Z', person: 'Bình',
    itemId: 'b', itemIndex: 1});
  assert.equal(result.countedRows, 4);
  assert.equal(result.remainingRows, 0);
});

test('workspace latest local event uses saved history rather than a current quantity or inferred audit event', () => {
  const items = [item('a'), item('b'), item('c')];
  const counts = {
    a: {actual: 99, checkedAt: '2099-01-01T00:00:00Z', by: 'Metadata', history: [
      {entered_at: '2026-12-05T02:00:00Z', person: 'An', actual: 12},
      {entered_at: '2026-12-05T02:03:00Z', person: 'An', actual: -3},
    ]},
    b: {actual: 0, checkedAt: '2026-12-05T02:02:00Z', by: 'Bình'},
    c: {checkedAt: '2099-01-01T00:00:00Z', actual: 100, history: []},
  };
  const before = JSON.stringify({items, counts});
  const result = dashboard.workspaceInfo(items, counts);
  assert.deepEqual(result.latestSaved, {time: '2026-12-05T02:03:00.000Z', person: 'An',
    itemId: 'a', itemIndex: 0});
  assert.equal(JSON.stringify({items, counts}), before);
});

test('workspace latest event leaves missing identities unknown and breaks ties deterministically', () => {
  const items = [item('a'), item('b')];
  const entered_at = '2026-12-05T02:03:00Z';
  const counts = {a: {history: [{entered_at, person: 'An', actual: 12}]},
    b: {history: [{entered_at, person: 'Bình', actual: 0}, {entered_at, actual: 'unknown'}]}};
  assert.deepEqual(dashboard.workspaceInfo(items, counts).latestSaved,
    {time: '2026-12-05T02:03:00.000Z', person: '', itemId: 'b', itemIndex: 1});
});
