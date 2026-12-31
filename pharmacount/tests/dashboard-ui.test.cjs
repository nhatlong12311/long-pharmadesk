'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const inventoryDashboard = require('../dashboard.js');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

function section(start, end) {
  const from = html.indexOf(start), to = html.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, 'Missing application section: ' + start);
  return html.slice(from, to);
}

// Only the DOM boundary is stubbed; the group click, filtering and timeline code are real.
function element() {
  return {value: '', innerHTML: '', dataset: {}, children: [], scrollLeft: 0,
    style: {setProperty() {}}, classList: {toggle() {}, contains() {return false;}},
    setAttribute() {}, removeAttribute() {}, focus() {}, querySelectorAll() {return [];},
    replaceChildren() {this.children = [];}, append(child) {this.children.push(child);}};
}

function view(items, counts = {}) {
  const elements = new Map();
  const state = {items, counts, source: 'local'};
  const context = {Option: class {constructor(text,value){Object.assign(this,{text,value});}}, state, selected: 0, inventoryDashboard, visibleItemIndices: [], shelfChartKey: undefined,
    dashboardScope: 'test-run', dashboardTimelineKey: '', dashboardHistory: {run: state, rows: []},
    dashboardActivityFollowsLatest: false, navigator: {onLine: true},
    document: {activeElement: null, createElement: element},
    $: id => {if (!elements.has(id)) elements.set(id, element()); return elements.get(id);},
    safe: value => String(value ?? ''),
    drugDisplay: item => item, drugTitle: item => item.name, drugManufacturer: () => '',
    lotLabel: value => value ? 'Lô ' + value : '', dashboardNumber: String,
    formatNxt: value => value === null ? '—' : String(value),
    latest: index => counts[items[index].id], sum: () => 0,
    show: tab => {context.shown = tab;}, openCountItem: index => {context.opened = index;},
    openDashboardItem() {}, focusCountQuantity() {}};
  vm.createContext(context);
  vm.runInContext(section('function normalize(s){', 'function field(')
    + section('function renderShelfChart(groups){', 'function renderStats(){')
    + section('function renderResults(', "$('resetFinder').onclick=")
    + section('function renderDashboardActivity(fetchUpdates=true){', 'async function refreshDashboardActivity('), context);
  return context;
}

const item = (id, sourceSheet, shelf = 'Kệ chung') => ({id, sourceSheet, shelf, name: id,
  code: id, stock: null, unit: 'Viên', pack: [{factor: 1}]});

test('one group filter spans multiple physical shelves and intersects with status', () => {
  const context = view([item('a', 'Sheet A'), item('b', 'Sheet A', 'Kệ phụ'),
    item('c', 'Sheet B')], {a: {actual: 0}});
  context.$('groupFilter').value = 'Sheet A';
  context.renderResults();
  assert.deepEqual(Array.from(context.visibleItemIndices), [0, 1]);
  context.$('statusFilter').value = 'pending';
  context.renderResults();
  assert.deepEqual(Array.from(context.visibleItemIndices), [1], 'Saved zero is not pending');
});

test('every source group gets a circle and opening a group clears stale filters', () => {
  const items = Array.from({length: 7}, (_, index) => item(String(index), 'Sheet ' + index));
  const context = view(items);
  context.renderShelfChart(inventoryDashboard.summarize(items).areas);
  const buttons = context.$('shelfProgress').children;
  assert.equal(buttons.length, 7);
  for (const id of ['quickSearch', 'groupFilter', 'statusFilter']) context.$(id).value = 'stale';
  buttons[5].onclick();
  assert.equal(context.shown, 'count');
  assert.equal(context.$('groupFilter').value, 'Sheet 5');
  assert.deepEqual(Array.from(context.visibleItemIndices), [5]);
  assert.equal(context.opened, 5);
  for (const id of ['quickSearch', 'statusFilter']) assert.equal(context.$(id).value, '');
});

test('horizontal timeline follows chronological order within a sheet and preserves saved quantities', () => {
  const items = [item('Older drug', 'Sheet A'), item('Newer drug', 'Sheet A'), item('Other sheet', 'Sheet B')];
  const counts = Object.fromEntries(items.map((row, index) => [row.id, {actual: 800, history: [{
    entered_at: '2026-12-05T0' + (index + 1) + ':00:00Z', person: 'Person ' + index,
    actual: [0, -3, 999][index], updated: index > 0,
  }]}]));
  const context = view(items, counts);
  context.$('activityArea').value = 'Sheet A';
  context.renderDashboardActivity(false);
  const output = context.$('activityTimeline').innerHTML;
  assert.ok(output.indexOf('Older drug') < output.indexOf('Newer drug'));
  assert.ok(!output.includes('Other sheet'));
  assert.match(output, /<b>0<\/b>/);
  assert.match(output, /<b>-3<\/b>/);
  assert.ok(!output.includes('<b>800</b>'));
  assert.match(output, /Person 1/);
  assert.match(output, /Điều chỉnh số đếm/);
  assert.equal(context.$('workspaceSavedPerson').textContent, 'Person 2', 'Sidebar shows the last saved event across all groups, independent of the timeline filter');
  assert.equal(context.$('workspaceSavedDrug').textContent, 'Other sheet');
});

test('workspace latest save uses the audit person when a team snapshot has the same timestamp', () => {
  const stamp = '2026-12-05T03:00:00Z';
  const context = view([item('Shared drug', 'Tt'), item('Another drug', 'Tt')], {
    'Shared drug': {actual: 20, checkedAt: stamp, by: '2 người'},
  });
  context.state.source = 'cloud';
  context.dashboardHistory.rows = [
    {item_id: 'Shared drug', event_id: 8, entered_at: stamp, person: 'DS. An', actual: 10},
    {item_id: 'Another drug', event_id: 7, entered_at: stamp, person: 'DS. Bình', actual: 3},
  ];
  context.renderDashboardActivity(false);
  assert.equal(context.$('workspaceSavedPerson').textContent, 'DS. An');
  assert.equal(context.$('workspaceSavedDrug').textContent, 'Shared drug');
});

test('the total stock list sorts display names across groups and numeric strengths without moving stored counts', () => {
  const rows = [['Z','Zeta','1 mg','B'],['V','Alfa','25 mg','A'],['X','Alfa','5 mg','B'],
    ['T','Đỏ','1 mg','B'],['R','Dược','1 mg','A']].map(([code,name,strength,group])=>({
      ...item(code,group),name,strength,raw:{'Tên theo báo cáo':'Tên gốc '+code}
    }));
  const context = view(rows,{X:{actual:2}});
  const visible=()=>Array.from(context.visibleItemIndices,index=>rows[index].code);
  context.renderResults();
  assert.deepEqual(visible(),['X','V','R','T','Z']);
  assert.deepEqual(rows.map(row=>row.code),['Z','V','X','T','R']);
  context.$('groupFilter').value='B';
  context.renderResults();
  assert.deepEqual(visible(),['X','T','Z']);
  context.$('statusFilter').value='done';
  context.renderResults();
  assert.deepEqual(visible(),['X']);
  assert.match(context.$('results').innerHTML,/data-i="2"/);
});

test('the picker separates name and unit from strength, maker, lot and expiry', () => {
  const first = {...item('a', 'Kho viên', 'A-01'), name: 'Mẫu', code: '001', lot: '01', strength: '500 mg',
    ingredient: 'Dược chất', manufacturer: 'Hãng thử', expiry: '12/2028'};
  const context = view([first, item('Khác', 'Kho viên', 'A-02')], {a: {actual: 0}});
  context.renderResults();
  const text = context.$('results').innerHTML;
  assert.ok(text.includes('<b>Mẫu</b><span> · Viên</span></span>'));
  assert.ok(text.includes('<span>500 mg · Hãng thử</span> · <span>Lô 01 · HSD 12/2028</span>'));
  assert.ok(text.includes('<b>Khác</b><span> · Viên</span></span><small class="muted picker-meta"><b class="picker-code">Khác</b></small>'));
  assert.ok(text.includes('data-state="done">Đã kiểm</small>'));
  assert.match(text, /picker-code">001/);
  assert.doesNotMatch(text, /Kho viên|A-01|A-02|Dược chất|picker-strength/);
  for (const text of ['Dược chất','Hãng thử','500mg','12/2028','Viên','Kho viên','A-01']) {
    context.$('quickSearch').value = text;
    context.renderResults();
    assert.deepEqual(Array.from(context.visibleItemIndices), [], text);
  }
});

test('the picker places the prior difference beside today’s and keeps the full comparison in the editor', () => {
  const drug = {...item('A', 'Kho'), name: 'Mẫu', stock: 99};
  const inside = {...drug, roundInside: true};
  const outside = {...drug, id: 'pc-le:0', roundBase: 'A', roundShelf: 'Kệ 1'};
  const counts = {A: {actual: 310}, 'pc-le:0': {actual: 11}};
  const ctx = view([inside, outside], counts);
  Object.assign(ctx, {
    inventoryRoundSession: require('../round-session.js'),
    inventoryRounds: {location: row => row.roundShelf},
    inventoryPrevious: require('../previous.js')
  });
  vm.runInContext(section('const formatNxt=', 'const drugNxtName=')
    + section('let stockByItem=', 'function renderLiveComparison('), ctx);
  const previous = delta => ({name: 'Hôm trước.xlsx', sheet: 'Kho', rows: [
    {code: 'A', name: 'Mẫu', strength: '', unit: 'Viên', lot: '', delta},
    {code: 'B', name: 'Khác', strength: '', unit: 'Viên', lot: '', delta: 42}
  ]});
  ctx.state.previousReport = previous(-53);
  const render = () => {
    ctx.renderResults();
    const html = ctx.$('results').innerHTML;
    assert.match(html, /aria-controls="countDetails"/);
    assert.doesNotMatch(html, /saved-rounds|round-people|previous-line|Chẵn|Lẻ|Tồn cuối|Tồn máy|Hôm nay|Thay đổi/);
    return html;
  };
  ctx.state.countStock = [{ids: ['A'], amount: 321}];
  const matched = render();
  const lines = matched.match(/<small class="stock-line[^"]*">.*?<\/small>/gs);
  assert.equal(lines?.length, 2, 'Both rounds should show the shared comparison');
  for (const line of lines) assert.match(line, /stock-delta match.*Khớp \(0\).*stock-previous.*Hôm trước -53/s);
  assert.doesNotMatch(matched, /\b(?:310|11|321)\b/);
  assert.match(ctx.savedDayLine(0), /Hôm trước.*Thiếu -53.*Hôm nay.*Khớp 0/);
  ctx.state.countStock[0].amount = 323;
  ctx.state.previousReport = previous(11);
  assert.match(render(), /stock-delta under.*Thiếu -2.*stock-previous.*Hôm trước \+11/s);
  delete counts['pc-le:0'];
  ctx.state.previousReport = previous(0);
  assert.match(render(), /Tạm tính.*Thiếu -13.*stock-previous.*Hôm trước 0/s);
  counts['pc-le:0'] = {actual: 0};
  const zero = render();
  assert.match(zero, /Thiếu -13/);
  assert.doesNotMatch(zero, /Tạm tính/);
  ctx.state.countStock[0].amount = 307;
  assert.match(render(), /Thừa \+3/);
  ctx.state.previousReport = previous(null);
  assert.doesNotMatch(render(), /stock-previous|Hôm trước/);
  ctx.state.previousReport = previous(-53);
  ctx.state.countStock = [];
  const priorOnly = render();
  assert.match(priorOnly, /stock-line.*stock-previous.*Hôm trước -53/s);
  assert.doesNotMatch(priorOnly, /stock-delta/);
  ctx.state.countStock = null;
  assert.match(render(), /stock-previous.*Hôm trước -53/s);
  ctx.state.previousReport = previous(-53);
  ctx.state.previousReport.rows.shift();
  assert.doesNotMatch(render(), /stock-line|stock-previous|Hôm trước/);
});

test('name search combines with group filters, and the done filter includes saved zero', () => {
  const first = {...item('a', 'Kho viên', 'A-01'), name: 'Mẫu', code: '001', lot: '01'};
  const second = {...first, id: 'b', sourceSheet: 'Nhóm khác', shelf: 'A-02'};
  const context = view([first, second], {b: {actual: 0}});
  context.$('statusFilter').value = 'done';
  context.renderResults();
  assert.deepEqual(Array.from(context.visibleItemIndices), [1]);
  context.$('statusFilter').value = 'ok';
  context.renderResults();
  assert.deepEqual(Array.from(context.visibleItemIndices), []);
  context.$('statusFilter').value = '';
  context.$('quickSearch').value = ' M  ẫ u  ';
  context.renderResults();
  assert.deepEqual(Array.from(context.visibleItemIndices), [0,1]);
  context.$('groupFilter').value = 'Nhóm khác';
  context.renderResults();
  assert.deepEqual(Array.from(context.visibleItemIndices), [1]);
  assert.equal(context.$('finderStatus').textContent, 'Tìm thấy 1 mặt hàng.');
});

test('a contiguous part of the display name or code matches after folding Vietnamese accents and spaces', () => {
  const context = view([{name:'Nước cất pha tiêm'}, {name:'Nước cất ống nhựa',ingredient:'Nước cất pha tiêm'},
    {name:'Mẫu B',code:'nuoccatphatiem'}, {name:'ONLY-CODE',code:'ONLY-CODE'}]);
  for (const query of ['nuoccatphatiem', ' nƯỚC   c ất pha Tiêm ', 'catpha', 'c a t p h a']) {
    context.$('quickSearch').value = query;
    context.renderResults();
    assert.deepEqual(Array.from(context.visibleItemIndices), [0,2], query);
  }
  context.$('quickSearch').value='only-code';context.renderResults();
  assert.deepEqual(Array.from(context.visibleItemIndices),[3]);
  for (const query of ['nuoc tiem', 'tiem nuoc']) {
    context.$('quickSearch').value = query;
    context.renderResults();
    assert.deepEqual(Array.from(context.visibleItemIndices), [], query);
  }
  context.$('quickSearch').value = '   ';
  context.renderResults();
  assert.equal(context.visibleItemIndices.length, 4);
});

test('retain strength in a brand name and omit only a duplicate on the lower line', () => {
  const context = view([]);
  for (const [name,strength,below] of [
    ['Utrogestan 200mg','200mg',''], ['Mẫu 200 mg XR','200mg',''],
    ['Mẫu 110mg','10mg','10mg'], ['Mẫu 0.5mg','5mg','5mg'],
    ['Mẫu 0,5mg','5 mg','5 mg'], ['Mẫu 10','100','100']
  ]) {
    const display=context.pickerDrug({name,strength});
    assert.equal(display.name,name);
    assert.equal(display.strength,below,name);
  }
});
