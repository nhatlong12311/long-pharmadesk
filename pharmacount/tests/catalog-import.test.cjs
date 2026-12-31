'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const script = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
  .map(match => match[1]).find(Boolean);

function section(start, end) {
  const from = script.indexOf(start), to = script.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, 'Missing import section: ' + start);
  return script.slice(from, to);
}
const numbers = section('const num=v=>', 'const latest=i=>');
const parserCode = numbers + section('function normalize(s){', 'function importRows(');
const plain = value => JSON.parse(JSON.stringify(value));
function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
function existingRun() {
  const items = freeze(['A', 'B'].map(id => ({id, code: '00' + id, name: 'Thuốc ' + id,
    unit: 'Viên', shelf: 'Kệ 1', sourceSheet: 'Nhóm thử', sourceSheetIndex: 0,
    inventoryFileName: 'Kiểm kê trước.xlsx', drugCatalogFileName: 'Thuốc trước.xlsx',
    packText: 'Hộp 100 viên', pack: [{name: 'Hộp', factor: 100}, {name: 'Đơn vị lẻ', factor: 1}],
    raw: {'Mã thuốc': '00' + id, 'File danh mục kiểm kê': 'Kiểm kê trước.xlsx'}})));
  const counts = freeze({A: {values: [0, 0], actual: 0, by: 'Người kiểm',
    history: [10, 0, -3].map((actual, index) => ({actual, quantities: [0, actual],
      entered_at: '2026-01-01T00:00:0' + index + 'Z', person: 'Người kiểm',
      pack: [{name: 'Hộp', factor: 10}, {name: 'Đơn vị lẻ', factor: 1}], updated: index > 0}))}});
  return {source: 'local', localId: 'old-local', sessionId: null, items, counts};
}

test('parser preserves the exact inventory filename and does not invent it for legacy rows', () => {
  const rows = freeze([
    {'Mã thuốc': '001', 'Tên thuốc': 'Thuốc A', 'File danh mục kiểm kê': 'DM kiểm kê tháng 12.xlsx'},
    {'Mã thuốc': '002', 'Tên thuốc': 'Thuốc B'},
    {'Mã thuốc': '003', 'Tên thuốc': 'Thuốc C', 'File danh mục kiểm kê': {name: 'not a filename'}}
  ]);
  const before = JSON.stringify(rows), context = {};
  vm.createContext(context);
  vm.runInContext(parserCode, context);
  const parsed = context.parseRows(rows);
  assert.deepEqual(Array.from(parsed, row => row.inventoryFileName), ['DM kiểm kê tháng 12.xlsx', '', '']);
  assert.equal(parsed[0].raw, rows[0]);
  assert.equal(JSON.stringify(rows), before);
});

function inventoryHarness(confirmations = [true, true], options = {}) {
  const filename = 'Danh mục kiểm kê tháng 12.xlsx';
  const fallbackRows = freeze([{'Tên hàng': 'Thuốc B', 'ĐVT': 'Lọ', 'File danh mục kiểm kê': 'Tên trong ô.xlsx'}]);
  const grids = freeze({
    'Nhóm A': [['Mã dược', 'Tên thuốc', 'ĐVT', 'File danh mục kiểm kê'],
      ['000123', 'Thuốc A', 'Viên', 'Tên cũ.xlsx']],
    'Nhóm B': [['Tên hàng', 'ĐVT', 'File danh mục kiểm kê'], ['Thuốc B', 'Lọ', 'Tên trong ô.xlsx']]
  });
  const elements = {excel: {files: [{name: filename, arrayBuffer: async () => new ArrayBuffer(1)}]},
    importBtn: {}, importInfo: {textContent: ''}};
  const saves = [], views = [], alerts = [], prompts = [];
  let renders = 0;
  const context = {state: existingRun(), selected: 1, inventoryNxt: require("../nxt.js"), inventoryStorage: require("../storage.js"), localStorage: {getItem: () => null}, $: id => elements[id],
    confirm: message => {prompts.push(message); return confirmations.shift() ?? false;},
    alert: message => alerts.push(message), crypto: {randomUUID: () => 'new-local'},
    newData: () => ({source: 'local', localId: 'new-local', sessionId: null, name: 'Đợt mới', items: [], counts: {}}),
    commitLocalState: async next => {
      if(options.commitError)throw Error('Không lưu được trên thiết bị');
      context.state = next; saves.push(plain(next));
    },
    renderStats: () => {}, renderCount: () => {renders++;}, show: tab => {views.push(tab); if(tab==='count')context.renderCount();},
    XLSX: {read: () => ({SheetNames: Object.keys(grids),
      Sheets: Object.fromEntries(Object.keys(grids).map(name => [name, {name}]))}),
      utils: {sheet_to_json: (sheet, options) => options.header === 1 ? grids[sheet.name] : fallbackRows}}};
  vm.createContext(context);
  vm.runInContext(numbers + section('function packLabel(', 'function remapQuantities(')
    + section('function normalize(s){', "$('sampleBtn').onclick="), context);
  return {context, elements, saves, views, alerts, prompts, grids, fallbackRows, filename,
    get renders() {return renders;}};
}

test('inventory upload carries the selected filename through both sheet paths, confirmation and saved state', async () => {
  const view = inventoryHarness();
  const inputBefore = JSON.stringify([view.grids, view.fallbackRows]);
  await view.elements.importBtn.onclick();
  assert.deepEqual(view.alerts, []);
  assert.equal(view.prompts.length, 2);
  assert.equal(view.saves.length, 1);
  const saved = view.saves[0];
  assert.deepEqual(saved.items.map(row => row.inventoryFileName), [view.filename, view.filename]);
  assert.deepEqual(saved.items.map(row => row.raw['File danh mục kiểm kê']), [view.filename, view.filename]);
  assert.deepEqual(saved.items.map(row => row.sourceSheet), ['Nhóm A', 'Nhóm B']);
  assert.deepEqual(saved.items.map(row => row.sourceSheetIndex), [0, 1]);
  assert.equal(saved.items[0].code, '000123');
  assert.ok(saved.items.every(row => row.drugCatalogFileName === undefined));
  assert.deepEqual(saved.counts, {}, 'A confirmed replacement starts a fresh inventory run');
  assert.equal(saved.localId, 'new-local');
  assert.equal(view.renders, 1);
  assert.deepEqual(view.views, ['count']);
  assert.equal(JSON.stringify([view.grids, view.fallbackRows]), inputBefore);
});

test('inventory with multiple code columns uses Mã dược for the medicine group', async () => {
  const view=inventoryHarness();
  view.context.XLSX.utils.sheet_to_json = () => [
    ['Mã hàng','Mã thuốc','Mã dược','Tên thuốc','ĐVT'],
    ['internal','Q139.907','CEFOPT201','Cefoperazone','Lọ']
  ];
  await view.elements.importBtn.onclick();
  assert.equal(view.saves[0].items[0].code,'CEFOPT201');
  assert.equal(view.saves[0].items[0].raw['Mã thuốc'],'Q139.907');
});

test('inventory reads Phân nhóm by header and keeps Chẵn/Lẻ separate from machine stock', async () => {
  const view = inventoryHarness();
  view.context.XLSX.utils.sheet_to_json = sheet => sheet.name === 'Nhóm A' ? [
    ['STT', 'Mã dược', 'Tên thuốc, nồng độ, \nhàm lượng', 'ĐVT ', 'Số lượng', '', 'Phân nhóm'],
    ['', '', '', '', 'Chẵn', 'Lẻ', ''],
    [1, '0001', 'Mẫu A', 'Viên', 12, 4, '3. Tim mạch'],
    [2, '0002', 'Mẫu B', 'Viên', 0, 0, '  ']
  ] : [
    ['STT', '  PHÂN \n NHÓM  ', 'Mã dược', 'Tên thuốc', 'ĐVT', 'Số lượng', ''],
    ['', '', '', '', '', 'Chẵn', 'Lẻ'],
    [1, ' Khác ', '0001', 'Mẫu A', 'Viên', 3, 1]
  ];
  await view.elements.importBtn.onclick();
  assert.deepEqual(view.alerts, []);
  const {items} = view.saves[0];
  assert.deepEqual(items.map(row => [row.code, row.inventoryGroup, row.stock,
    row.raw['Chẵn file gốc'], row.raw['Lẻ file gốc']]), [
    ['0001', '3. Tim mạch', null, 12, 4],
    ['0002', undefined, null, 0, 0],
  ]);
  assert.match(view.prompts[0], /Phân nhóm từ file 1\/2 dòng/);
  assert.match(view.elements.importInfo.textContent, /Phân nhóm từ file 1\/2 dòng/);
});

test('canceling either inventory confirmation preserves both filenames and saved counts', async t => {
  for (const answers of [[false], [true, false]]) await t.test(JSON.stringify(answers), async () => {
    const view = inventoryHarness(answers.slice()), run = view.context.state;
    const before = JSON.stringify(run), items = run.items, counts = run.counts;
    await view.elements.importBtn.onclick();
    assert.equal(JSON.stringify(run), before);
    assert.equal(run.items, items);
    assert.equal(run.counts, counts);
    assert.equal(view.saves.length, 0);
    assert.equal(view.renders, 0);
    assert.deepEqual(view.views, []);
    assert.deepEqual(view.alerts, []);
  });
});

test('an inventory storage failure leaves the previous inventory and history visible without success feedback', async () => {
  const view = inventoryHarness([true, true], {commitError: true});
  const original = view.context.state, before = JSON.stringify(original);
  await view.elements.importBtn.onclick();
  assert.equal(view.context.state, original);
  assert.equal(JSON.stringify(original), before);
  assert.deepEqual(view.alerts, ['Không lưu được trên thiết bị']);
  assert.equal(view.elements.importInfo.textContent, '');
  assert.equal(view.saves.length, 0);
  assert.equal(view.renders, 0);
});

const mergeResult = () => ({type: 'done', identifiedSheets: 1, scanned: 2,
  entries: ['A', 'B'].map(id => ({code: '00' + id, name: 'Tên danh mục ' + id,
    strength: '5 mg', ingredient: 'Hoạt chất thử', unit: 'Viên', manufacturer: 'Hãng thử', packText: 'Hộp 20 viên', factor: 20}))});
function mergeHarness(options = {}) {
  const filename = 'Danh mục thuốc tháng 12.xlsx';
  const elements = {packExcel: {files: [{name: filename, arrayBuffer: async () => {
    if (options.fileError) throw Error('Không đọc được tệp');
    return new ArrayBuffer(1);
  }}]}, mergePacks: {disabled: false}, packInfo: {textContent: ''}, downloadPackIssues: {disabled: false},
    count: {classList: {contains: () => false}}};
  const saves = [], workers = [], prompts = [], posts = [], timers = new Set();
  let renders = 0;
  const context = {state: existingRun(), packIssues: [{status: 'Vấn đề cũ'}], $: id => elements[id],
    alert: message => assert.fail(message),
    confirm: message => {prompts.push(message); return options.confirm !== false;},
    commitLocalState: async (next, run) => {
      if(options.commitError)throw Error('Không lưu được trên thiết bị');
      Object.assign(run, next); saves.push(plain(run));
    }, renderStats: () => {}, renderCount: () => {renders++;},
    setTimeout: () => {timers.add(1); return 1;}, clearTimeout: timer => timers.delete(timer),
    Worker: class {
      constructor(url) {assert.equal(url, './pack-worker.js?v=4'); workers.push(this); this.terminated = false;}
      postMessage(message) {
        posts.push(message);
        queueMicrotask(() => this.onmessage({data: options.result || mergeResult()}));
      }
      terminate() {this.terminated = true;}
    }};
  vm.createContext(context);
  vm.runInContext(section('function normalize(s){', 'function localHistoryEntry(')
    + section("$('mergePacks').onclick = async () =>", "$('downloadPackIssues').onclick="), context);
  return {context, elements, saves, workers, prompts, posts, timers, filename, get renders() {return renders;}};
}
function assertMergeReset(view) {
  assert.equal(view.elements.mergePacks.disabled, false);
  assert.equal(view.timers.size, 0);
  assert.ok(view.workers.every(worker => worker.terminated));
}

test('confirmed drug merge stores its filename while preserving inventory source, zero counts and original history', async () => {
  const view = mergeHarness(), run = view.context.state;
  const originalItems = run.items, itemsBefore = JSON.stringify(originalItems);
  const counts = run.counts, countsBefore = JSON.stringify(counts);
  await view.elements.mergePacks.onclick();
  assert.equal(view.prompts.length, 1);
  assert.equal(view.saves.length, 1);
  assert.equal(view.renders, 1);
  assert.deepEqual(Array.from(run.items, row => row.drugCatalogFileName), [view.filename, view.filename]);
  assert.ok(run.items.every(row => row.inventoryFileName === 'Kiểm kê trước.xlsx'));
  assert.ok(run.items.every(row => row.raw['File danh mục kiểm kê'] === 'Kiểm kê trước.xlsx'));
  assert.equal(run.items[0].pack, originalItems[0].pack, 'A saved zero is counted and must retain its conversion');
  assert.equal(run.items[1].pack[0].factor, 20, 'An uncounted item can receive the new conversion');
  assert.equal(run.items[0].catalog.name, 'Tên danh mục A');
  assert.equal(run.items[0].catalog.ingredient, 'Hoạt chất thử');
  assert.equal(run.counts, counts);
  assert.equal(JSON.stringify(run.counts), countsBefore);
  assert.equal(JSON.stringify(originalItems), itemsBefore);
  assert.equal(view.saves[0].items[0].drugCatalogFileName, view.filename);
  assert.deepEqual(view.saves[0].counts.A.history.map(row => row.actual), [10, 0, -3]);
  assertMergeReset(view);
});

test('canceled and failed drug merges leave filenames, catalog items, counts and history unchanged', async t => {
  const scenarios = [
    ['confirmation canceled', {confirm: false}, /Đã hủy/],
    ['file read failed', {fileError: true}, /Lỗi: Không đọc được tệp/],
    ['worker rejected workbook', {result: {type: 'error', message: 'Excel không hợp lệ'}}, /Lỗi: Excel không hợp lệ/],
    ['storage write failed', {commitError: true}, /Không lưu được trên thiết bị/],
    ['headers unrecognized', {result: {...mergeResult(), identifiedSheets: 0}}, /Không nhận diện/],
    ['no matching codes', {result: {...mergeResult(), entries: [{code: 'different'}]}}, /không tìm thấy mã trùng/]
  ];
  for (const [name, options, status] of scenarios) await t.test(name, async () => {
    const view = mergeHarness(options), run = view.context.state;
    const before = JSON.stringify(run), items = run.items, counts = run.counts, issues = view.context.packIssues;
    await view.elements.mergePacks.onclick();
    assert.equal(JSON.stringify(run), before);
    assert.equal(run.items, items);
    assert.equal(run.counts, counts);
    assert.equal(view.context.packIssues, issues);
    assert.equal(view.elements.downloadPackIssues.disabled, false);
    assert.equal(view.saves.length, 0);
    assert.equal(view.renders, 0);
    assert.match(view.elements.packInfo.textContent, status);
    assertMergeReset(view);
  });
});

test('numeric zero identifiers survive inventory import and match the NXT lot', () => {
  const view = inventoryHarness();
  const [item] = view.context.parseRows([{'Mã thuốc': 0, 'Tên thuốc': 'Mẫu', 'Số lô': 0, 'Kệ': 0, 'ĐVT': 'lọ'}]);
  assert.equal(item.code, '0');
  assert.equal(item.lot, '0');
  assert.equal(item.shelf, '0');
  const rows = [{code: '0', lot: '0', amount: 12, unit: 'lo'}];
  const [result] = require('../nxt.js').compare(rows, [item], {[item.id]: {actual: 12}});
  assert.equal(result.reason, 'Khớp');
});

test('preview reports the actual box factor even if loose units are first', async () => {
  const view = inventoryHarness();
  await view.context.importRows([{'Mã thuốc': 'A', 'Tên thuốc': 'Mẫu', 'ĐVT': 'viên',
    'Quy cách': 'Hộp 10 vỉ x 10 viên', 'Số lô': 0}]);
  assert.match(view.prompts[0], /hộp ×100/);
  assert.match(view.prompts[0], /Lô 0/);
});

test('movement and packaging quantities are not stock, and a combined name column is not a separate strength', () => {
  const view = inventoryHarness();
  const rows = view.context.parseRows([
    {'Mã dược': 'A', 'Tên thuốc, nồng độ, hàm lượng': 'Mẫu 100 mg', 'Số lượng nhập': 500, 'Số lượng xuất': 10},
    {'Mã dược': 'B', 'Tên thuốc': 'Mẫu B', 'Số lượng/hộp': 100, 'Tồn kho đầu kỳ': 80},
    {'Mã dược': 'C', 'Tên thuốc': 'Mẫu C', 'Số lượng nhập': 200, 'Tồn máy': 0},
    {'Mã dược': 'D', 'Tên thuốc': 'Mẫu D', 'Số lượng': 12},
    {'Mã dược': 'E', 'Tên thuốc': 'Mẫu E', 'SL tồn cuối kỳ': 14},
    {'Mã dược': 'F', 'Tên thuốc': 'Mẫu F', 'ĐVT': 'viên', 'Số lượng tồn (viên)': 50}
  ]);
  assert.equal(rows[0].strength, '');
  assert.deepEqual(Array.from(rows, row => row.stock), [null, null, 0, 12, 14, 50]);
});

test('new inventories use the shared catalog without importing a second file and pivot lots by code', async () => {
  const source = require('../catalog.js').create([['001','Mẫu','Thành phần','2mg','Viên','Hộp 3 vỉ x 10 viên','Hãng']]);
  const rows = freeze(['A','B'].map(lot => ({'Mã dược':'001','Tên dược':'Thuốc cũ','Số lô':lot,'ĐVT':'Viên'})));
  for (let i = 0; i < 2; i++) {
    const view = inventoryHarness();
    view.context.pharmaCatalog = source;
    await view.context.importRows(rows);
    assert.match(view.prompts[0], /Danh mục chung khớp 1\/1/);
    const [first, second] = view.saves[0].items;
    assert.equal(first.lot,'');
    assert.equal(second,undefined);
    assert.equal(first.catalog.name, 'Mẫu');
    assert.equal(first.catalog.ingredient, 'Thành phần');
    assert.deepEqual(first.pack.map(p => p.factor), [30,1,10]);
    assert.equal(first.packText, 'Hộp 3 vỉ x 10 viên');
  }
});

test('an unclear supplemental pack cannot erase a known conversion', async () => {
  const result = mergeResult();
  result.entries[1].factor = 0;
  result.entries[1].packText = 'Hộp 10 hoặc 20 viên';
  const view = mergeHarness({result});
  const before = view.context.state.items[1];
  await view.elements.mergePacks.onclick();
  const after = view.context.state.items[1];
  assert.equal(after.pack, before.pack);
  assert.equal(after.packText, before.packText);
  assert.equal(after.catalog.ingredient, 'Hoạt chất thử');
  assert.equal(view.context.packIssues.length, 1);
});

// The hospital report prints shifted labels. A is the serial, B the drug code,
// C is ignored, D the full name, E the unit and J the closing balance.
const stockHeader = ['Mã theo thông tư', 'Tên thuốc, nồng độ, hàm lượng', 'STT', 'Mã dược',
  'ĐVT ', 'Tồn đầu', 'Nhập', 'Tổng số', 'Xuất', 'Tồn cuối'];
const stockLine = (id, code, q, balance, label = 'Tên gốc', unit = 'Viên') =>
  [id, code, q, label, unit, 120, 0, 120, 99, balance];

// Use the real code + unit lookup in both the report parser and controller.
// The ingredients and catalog names never determine a stock grouping.
function stockParser(context = {}) {
  context.pharmaCatalog = require('../catalog.js').create([
    ['00A', 'Mẫu A', 'Hoạt chất thử', '3 mg', 'Viên'],
    ['00B', 'Mẫu 3 mg', 'Hoạt chất thử', '3 mg', 'Viên', 'Hộp 2 vỉ x 10 viên', 'Hãng thử'],
    ['00D', 'Mẫu D', 'Hoạt chất thử', '3 mg', 'Hộp'],
    ...['A','B','C','D'].map(code => [code, 'Mẫu ' + code, '', '5 mg', 'Viên']),
    ['E', 'Mẫu E', '', '10 mg', 'Viên'],
    ['F', 'Mẫu F', '', '5   MG', 'Viên'],
    ['BLANK', 'Mẫu không hàm lượng', '', '', 'Viên'],
    ['OTHER', 'Mẫu khác đơn vị', '', '5 mg', 'Lọ']
  ]);
  context.inventoryNxt = vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../nxt.js'), 'utf8')
    + '\ninventoryNxt', {pharmaGroups: context.pharmaGroups, pharmaCatalog: context.pharmaCatalog});
  return context.inventoryNxt;
}

test('stock creates one item per drug code, keeping distinct codes and zero stock', async () => {
  const {context, elements, alerts, saves, prompts} = inventoryHarness();
  context.pharmaGroups = {
    name: code => code.toUpperCase() === '00B' ? 'Nhóm 2 · Tiêu hóa' : 'Khác',
    forItem(item) { return this.name(item.code); }
  };
  stockParser(context);
  vm.runInContext(section('function drugDisplay(item){', 'const pageTitles='), context);
  context.XLSX.utils.sheet_to_json = sheet => sheet.name === 'Nhóm A'
    ? [['Báo cáo tồn kho'], stockHeader, ['Thuốc thử'], stockLine(1, '00A', 'Q90.1', 5, 'Mẫu, 3 mg'),
       stockLine(2, 'Q123', 'Q90.1', 0, 'Mẫu, 6 mg'), ['Tổng cộng']]
    : [stockHeader, stockLine(3, '00B', 'Q90.2', 7, 'Mẫu, 3 mg'), stockLine(4, '00D', '', 4, 'Mẫu, 3 mg', 'Hộp')];
  await elements.importBtn.onclick();
  assert.deepEqual(alerts, []);
  const [run] = saves;
  assert.deepEqual(run.items.map(x => [x.raw['Tên theo báo cáo'], x.code, x.unit, x.stock]),
    [['Mẫu, 3 mg', '00B', 'Viên', 7], ['Mẫu, 3 mg', '00A', 'Viên', 5], ['Mẫu, 3 mg', '00D', 'Hộp', 4], ['Mẫu, 6 mg', 'Q123', 'Viên', 0]]);
  assert.deepEqual(run.items.map(x => x.raw['Hàm lượng tra cứu']), ['3 mg', '3 mg', '3 mg', '']);
  assert.deepEqual(run.nxtReport.rows.map(row => row.strength), ['3 mg', '', '3 mg', '3 mg']);
  assert.ok(run.items.every(x => !('Mã Q' in x.raw)));
  assert.equal(run.items[0].name, 'Mẫu, 3 mg');
  assert.equal(context.drugTitle(run.items[0]), 'Mẫu 3 mg · Viên');
  assert.deepEqual(run.items[0].pack.map(x => x.factor), [20, 1, 10]);
  assert.match(prompts[0], /Nhóm 2 · Tiêu hóa/);
  assert.match(prompts[0], /4 dòng kiểm kê/);
  assert.ok(run.nxtReport.rows.every(row => !('qCode' in row)));
  assert.deepEqual(run.nxtReport.rows.map(row => row.sourceCount), [1, 1, 1, 1]);
  assert.deepEqual(run.nxtReport.rows[0].codes, ['00a']);
  const counts = Object.fromEntries(run.items.map(item => [item.id, {actual: item.stock}]));
  const checked = context.inventoryNxt.compare(run.nxtReport.rows, run.items, counts);
  assert.deepEqual(Array.from(checked, row => row.delta), [0, 0, 0, 0]);
  assert.equal(context.inventoryStorage.validateBackup(run), run);
  const stale = plain(run);
  stale.nxtReport.rows[0].codes = ['wrong'];
  assert.throws(() => context.inventoryStorage.validateBackup(stale), {code: 'INVALID_BACKUP'});
});

test('replacing a legacy stock report preserves saved counts, history and catalog, and compares all member codes once', async () => {
  const {context, elements} = inventoryHarness();
  stockParser(context);
  const run = context.state;
  run.nxtReport = {name: 'old.xlsx', rows: [{code: '00a', lot: '', amount: 100}]};
  run.countStock = [];
  const snapshot = plain(run);
  Object.assign(elements, {nxtFile: elements.excel, nxtImport: {}, nxtStatus: {}, nxtSearch: {}, nxtFilter: {}});
  Object.assign(context, {user: null, renderStockControls() {}, renderResults() {}, renderNxtReview() {}, renderReview() {},
    commitLocalState: async next => Object.assign(run, next)});
  vm.runInContext(section('function canSetStock(run){', 'const stockControls=')
    + section('function nxtKey(run){', 'function nxtAction(')
    + section("$('nxtImport').onclick=", 'async function exportXlsx()'), context);
  let balance = '';
  context.XLSX.utils.sheet_to_json = sheet => sheet.name === 'Nhóm A'
    ? [stockHeader, stockLine(1, '00A', 'Q90.2', 2), stockLine(2, '00B', 'Q90.3', balance),
       stockLine(3, '00B', 'ignored', 1, '  TÊN   gốc ')] : [];
  await elements.nxtImport.onclick();
  assert.match(elements.nxtStatus.textContent, /cột J/);
  assert.deepEqual(plain(run), snapshot);
  balance = 4;
  await elements.nxtImport.onclick();
  assert.match(elements.nxtStatus.textContent, /2 dòng kiểm kê/);
  assert.deepEqual(plain(run.nxtReport.rows.map(r=>[r.code,r.sourceCount])),[['00a',1],['00b',2]]);
  assert.deepEqual(plain(run.items), snapshot.items);
  assert.deepEqual(plain(run.counts), snapshot.counts);
  assert.deepEqual(plain(run.countStock), [{ids:['A'],amount:2},{ids:['B'],amount:5}]);
  const result=context.compareNxt(run.nxtReport,run,{...run.counts,B:{actual:5}});
  assert.deepEqual(Array.from(result,r=>[r.actual,r.delta,r.reason]),[[0,-2,'Thiếu'],[5,0,'Khớp']]);
});

test('legacy report name and strength snapshots survive changed codes and override later display changes', () => {
  const nxt = stockParser();
  const rows = nxt.tonKho([{grid: [stockHeader, stockLine(1, 'A', 'Q90.3', 3),
    stockLine(2, 'E', 'Q90.3', 6)]}]);
  for(const r of rows)delete r.pivotBy; // Report saved before code pivot.
  assert.equal(rows.length, 2);
  assert.deepEqual(Array.from(rows, row => row.strength), ['5 mg', '10 mg']);
  const counts = {x: {actual: 3}, y: {actual: 6}};
  const items = [{id: 'x', code: 'OLD', unit: 'viên', name: 'Tên hiển thị', catalog: {strength:'10 mg'},
      raw: {'Tên theo báo cáo': 'TÊN   GỐC', 'Hàm lượng tra cứu': '5 MG'}},
    {id: 'y', code: 'OTHER-OLD', unit: 'Viên', raw: {'Tên theo báo cáo': 'Tên gốc', 'Hàm lượng tra cứu': '10 mg'}}];
  assert.deepEqual(Array.from(nxt.compare(rows, items, counts), row => row.delta), [0, 0]);
  items[1].unit = 'Hộp';
  assert.equal(nxt.compare(rows, items, counts)[1].delta, null);
  const older = [{id:'x', code:'OLD', name:'Tên gốc', unit:'Viên', catalog:{strength:'5 mg'}},
    {id:'y', code:'OTHER-OLD', name:'Tên gốc', unit:'Viên', strength:'10 mg'}];
  assert.deepEqual(Array.from(nxt.compare(rows, older, counts), row => row.delta), [0, 0]);
});

test('stock and reconciliation keep all sections including oncology and immune subgroups',()=>{
  const nxt=stockParser(), stats={};
  const heading='THUỐC ĐIỀU TRỊ UNG THƯ VÀ ĐIỀU HÒA MIỄN DỊCH - ';
  const grid=[stockHeader,[heading+'HÓA CHẤT'],stockLine(1,'A','',100),stockLine(2,'B','',200),
    [heading+'THUỐC ĐIỀU HÒA MIỄN DỊCH'],stockLine(3,'C','',4),
    [heading+'THUỐC ĐIỀU TRỊ ĐÍCH'],stockLine(4,'E','',11),
    [heading+'THUỐC ĐIỀU TRỊ NỘI TIẾT'],stockLine(5,'D','',1000),
    [heading+'THUỐC KHÁC'],stockLine(6,'D','',2000),
    ['THUỐC ĐƯỜNG TIÊU HÓA - THUỐC KHÁC'],stockLine(7,'F','',5)];
  const rows=nxt.tonKho([{name:'X',index:0,grid}],stats);
  assert.equal(stats.excluded,0);
  assert.deepEqual(plain(rows.map(r=>[r.code,r.amount])),[['a',100],['b',200],['c',4],['e',11],['d',3000],['f',5]]);
  const report={};
  assert.deepEqual(nxt.read({SheetNames:['X'],Sheets:{X:grid}},{utils:{sheet_to_json:s=>s}},report),rows);
  assert.equal(report.excluded,0);
  assert.equal(nxt.tonKho([{grid:grid.slice(0,4)}]).length,2);
});

test('stock resolves codes without headings, resets vaccine sections and does not guess from a brand prefix',()=>{
  require('../groups.js');
  const nxt=stockParser({pharmaGroups:globalThis.pharmaGroups}), stats={};
  const grid=[stockHeader,stockLine(1,'CAPHAT203','',11),stockLine(2,'IDRONT201','',23),
    stockLine(3,'GRAFAT201','',1),stockLine(4,'ADACET201','',2),
    ['Vắc-xin'],stockLine(5,'NEW','',3),['Thuốc khác'],stockLine(6,'VAHEPT205','',4,'Vaxcel Heparin'),
    stockLine(7,'UNLISTED','',5,'Vaccin mới')];
  const rows=nxt.tonKho([{grid}],stats);
  assert.equal(stats.excluded,0);
  assert.deepEqual(Array.from(rows.filter(r=>r.oncology),r=>r.code),['caphat203','idront201']);
  assert.deepEqual(Array.from(rows.filter(r=>r.vaccine),r=>r.code),['new']);
});

test('one code with two labels is counted once', () => {
  const nxt = stockParser();
  const rows = nxt.tonKho([{grid: [stockHeader, stockLine(1, 'A', '', 3, 'Tên thứ nhất'),
    stockLine(2, 'A', '', 6, 'Tên thứ hai')]}]);
  const ambiguous = nxt.compare(rows, [{id:'x', code:'A', unit:'Viên'}], {x:{actual:3}});
  assert.equal(ambiguous.length, 1);
  assert.ok(ambiguous.every(row => row.delta === -6 && row.matches.length === 1));
});

test('different codes stay separate regardless of name or Q', () => {
  const rows = stockParser().tonKho([{grid: [stockHeader,
    stockLine(1, 'B', '', 1, 'Mẫu, 5 mg'), stockLine(2, 'A', 123, 4, 'mẫu,   5 mg'),
    stockLine(3, 'C', 'Q90.1', 2, 'Mau, 5 mg'), stockLine(4, 'D', 'Q90.1', 3, 'Mẫu 5 mg'),
    stockLine(5, 'F', 'Q90.2', 7, 'MẪU, 5 mg')]}]);
  assert.deepEqual(Array.from(rows, row => [row.code, row.amount]), [['b',1],['a',4],['c',2],['d',3],['f',7]]);
  assert.deepEqual(plain(rows[0].codes), ['b']);
  assert.equal(rows[0].sourceCount, 1);
});

test('unresolved strengths stay separate by drug code even when D and E match a known strength', () => {
  const nxt = stockParser();
  const rows = nxt.tonKho([{grid: [stockHeader, ...['A','UNKNOWN','BLANK','OTHER','unknown'].map(
    (code,i) => stockLine(i+1, code, '', i+1, 'Mẫu, 5 mg'))]}]);
  assert.deepEqual(Array.from(rows, row => [row.code, row.strength, row.amount]),
    [['a', '5 mg', 1], ['unknown', '', 7], ['blank', '', 3], ['other', '', 4]]);
  const items = rows.map(row => ({id:row.code, code:row.code, unit:row.unit, name:row.label,
    raw:{'Tên theo báo cáo':row.label, 'Hàm lượng tra cứu':row.strength}}));
  const counts = Object.fromEntries(rows.map(row => [row.code,{actual:row.amount}]));
  assert.deepEqual(Array.from(nxt.compare(rows, items, counts), row => row.delta), [0, 0, 0, 0]);
  items[1].code='UNRELATED';
  assert.equal(nxt.compare(rows, items, counts)[1].delta,null);
});

test('saved name-only reports without a strength still match their original name and unit', () => {
  const report = {name:'old.xlsx',rows:[{code:'a',codes:['a','e'],sourceCount:2,lot:'',
    label:'Tên gốc',unit:'Viên',amount:7}]};
  const items = [{id:'x',code:'OLD',unit:'Viên',catalog:{strength:'5 mg'},raw:{'Tên theo báo cáo':'Tên gốc'}}];
  assert.equal(require('../storage.js').validateNxt(report), report);
  assert.equal(stockParser().compare(report.rows, items, {x:{actual:7}})[0].delta, 0);
});

test('legacy strength splits cannot reuse an old combined count or a conflicting dosage matched by code', () => {
  const nxt = stockParser();
  const rows = nxt.tonKho([{grid:[stockHeader,stockLine(1,'A','',3),stockLine(2,'E','',4)]}]);
  for(const r of rows)delete r.pivotBy; // Legacy snapshot.
  const items = [{id:'s',code:'A',unit:'Viên',raw:{'Tên theo báo cáo':'Tên gốc','Số dòng gộp':2}}];
  const counts = {s:{actual:7}};
  const checks = nxt.compare(rows,items,counts);
  assert.ok(checks.every(row=>row.actual===null && row.delta===null && /kiểm riêng/.test(row.reason)));
  const changed = [{id:'s',code:'A',name:'Tên hiển thị',unit:'Viên',strength:'10 mg'}];
  assert.ok(nxt.compare(rows,changed,counts).every(row=>row.actual===null));
  const storage = require('../storage.js');
  for (const strength of [null,5,{},undefined]) {
    const invalid = {name:'x',rows:[rows[0],{...rows[1],strength}]};
    assert.throws(()=>storage.validateNxt(invalid),{code:'INVALID_BACKUP'});
  }
  assert.throws(()=>storage.validateNxt({name:'x',rows:[{...rows[0],strength:'',codes:['a','e'],sourceCount:2}]}),
    {code:'INVALID_BACKUP'});
});

test('saved Q-based reports remain readable and match older inventories by Q', () => {
  const report = {name: 'old.xlsx', rows: [
    {code: 'old', codes: ['old'], qCode: 'Q90.3', lot: '', label: 'Mẫu', unit: 'Viên', amount: 7}]};
  const items = [{id: 'x', code: 'NEW', unit: 'Viên', raw: {'Mã Q': 'Q90.3'}}];
  assert.equal(require('../storage.js').validateNxt(report), report);
  const [row] = require('../nxt.js').compare(report.rows, items, {x: {actual: 7}});
  assert.equal(row.delta, 0);
});

test('stock import rejects missing J and invalid balances before creating a catalog', () => {
  const nxt = stockParser();
  const parse = (...grid) => nxt.tonKho([{name: 'Kho', index: 0, grid}]);
  assert.throws(() => parse(stockHeader.slice(0, 9), stockLine(1, 'A', 'Q90.1', 3)), /cột J/);
  for (const amount of ['', 'n/a', -1, 0.5]) {
    assert.throws(() => parse(stockHeader, stockLine(1, 'A', 'Q90.1', amount)), /cột J/);
  }
});

test('Closing-stock catalogue preserves explicit pack and displays volumes in both flows',async()=>{
 const {context,elements,saves,alerts}=inventoryHarness();
 stockParser(context);
 vm.runInContext(section('function drugDisplay(item){','const pageTitles='),context);
 const grid=[['Mã dược','Tên thuốc','ĐVT','Hàm lượng','Thể tích (ml)','Quy cách','Tồn cuối'],
  ['P1','Nhãn thử','Ống','10mg/ml',2,'Hộp 5 ống x 2ml',12],
  ['P2','Nhãn thử','Ống','10mg/ml',2,'Hộp 10 ống x 2ml',3],
  ['P3','Nhãn thử','Ống','10mg/ml',5,'Hộp 5 ống x 5ml',17]];
 context.XLSX.read=()=>({SheetNames:['Kho'],Sheets:{Kho:{}}});
 context.XLSX.utils.sheet_to_json=()=>grid;
 await elements.importBtn.onclick();
 assert.deepEqual(alerts,[]);
 const [run]=saves;
 assert.equal(run.items.length,3);
 const two=run.items.find(x=>x.code==='P1');
 assert.equal(two.packText,'Hộp 5 ống x 2ml');
 assert.equal(two.raw['Mã gộp'],undefined);
 assert.match(context.drugTitle(two),/2 ml/);
 const compared=context.inventoryNxt.compare(run.nxtReport.rows,run.items,
    Object.fromEntries(run.items.map(x=>[x.id,{actual:x.stock}])));
 assert.deepEqual(Array.from(compared,r=>[r.amount,r.delta]),[[12,0],[3,0],[17,0]]);
 assert.equal(context.inventoryStorage.validateBackup(run),run);
});

test('Vaccin starts at the file heading and ends at VAT, including supplies and zero balances',()=>{
  require('../groups.js');
  const nxt=stockParser({pharmaGroups:globalThis.pharmaGroups});
  const grid=[stockHeader,stockLine(1,'GLYPRT203','',46),stockLine(2,'NEW','Q139.3258',5),
    ['Vaccin'],stockLine(723,'ABRYST201','',10),stockLine(724,'SUPPLY','',0,'Bơm kim tiêm'),
    stockLine(757,'VATT','',980,'VAT (CTR)'),stockLine(758,'SOINJT201','Thủ kho',5),
    stockLine(759,'GLYPRT203','',138),stockLine(760,'LOVENT215','',40)];
  const rows=nxt.tonKho([{grid,name:'X',index:0}]);
  assert.deepEqual(Array.from(rows.filter(r=>r.vaccine),r=>r.code),['abryst201','supply','vatt']);
  assert.deepEqual(Array.from(rows.filter(r=>r.oncology),r=>r.code),['new']);
  assert.equal(rows[0].amount,184);
  assert.equal(rows.length,7);
  assert.deepEqual(nxt.read({SheetNames:['X'],Sheets:{X:grid}},{utils:{sheet_to_json:x=>x}}),rows);
});

test('file-defined vaccine block retains all 35 lines and the next 21 ordinary rows remain outside it',async()=>{
  require('../groups.js');
  const {context,elements,saves,alerts}=inventoryHarness();
  context.pharmaGroups=globalThis.pharmaGroups;
  stockParser(context);
  vm.runInContext(section('function drugDisplay(item){','const pageTitles='),context);
  const vaccines=Array.from({length:35},(_,i)=>stockLine(723+i,i===34?'VATT':'VX'+i,'',i,'Vật tư','Cây'));
  const regular=Array.from({length:21},(_,i)=>stockLine(758+i,i?'MED'+i:'SOINJT201',i?'':'Thủ kho',i,'Thuốc'));
  const grid=[stockHeader,stockLine(722,'UT','Q139.3258',10),['Vaccin'],...vaccines,...regular];
  context.XLSX.read=()=>({SheetNames:['Kho'],Sheets:{Kho:{}}});
  context.XLSX.utils.sheet_to_json=()=>grid;
  await elements.importBtn.onclick();
  assert.deepEqual(alerts,[]);
  const {items}=saves[0], group=globalThis.pharmaGroups.forItem;
  assert.equal(items.length,57);
  assert.equal(items.filter(r=>group(r)==='Vắc xin').length,35);
  assert.equal(group(items.find(r=>r.code==='UT')),'Ung thư');
  assert.equal(group(items.find(r=>r.code==='VATT')),'Vắc xin');
  assert.equal(items.filter(r=>/^MED|^SOINJT/.test(r.code)&&['Vắc xin','Ung thư'].includes(group(r))).length,0);
});
