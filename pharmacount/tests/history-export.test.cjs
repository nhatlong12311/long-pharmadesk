'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const script = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(match => match[1]).find(Boolean);

function section(start, end) {
  const from = script.indexOf(start), to = script.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, 'Missing export section: ' + start);
  return script.slice(from, to);
}
const cloudRequestCode = section('async function cloudRequest(', 'async function cloudWrite(');
const exportCode = cloudRequestCode + section('function localHistoryEntry(', 'function upgradeLocalBlisters(')
  + section('function localCountHistory(', 'let historyRequest=');
const plain = value => JSON.parse(JSON.stringify(value));
function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
function deferred() {
  let resolve;
  const promise = new Promise(done => {resolve = done;});
  return {promise, resolve};
}
const item = (id = 'A') => ({id, code: '000123', name: 'Thuốc thử', lot: '000045',
  expiry: '30/07/2027', unit: 'Viên', sourceSheet: 'Nhóm thử', shelf: 'Kệ 1',
  raw: {'Tên thuốc': 'Tên trong file gốc'}, pack: [{name: 'Hộp', factor: 200}, {name: 'Lẻ', factor: 1}]});
const event = (id, options = {}) => ({event_id: String(id), item_id: 'A',
  entered_at: new Date(Date.UTC(2026, 0, 1) + Number(id) * 1000).toISOString(),
  person: 'Người kiểm thử', quantities: [0, Number(id)],
  pack: [{name: 'Hộp', factor: 100}, {name: 'Lẻ', factor: 1}], actual: Number(id),
  note: 'Ghi chú ' + id, updated: Number(id) > 1, ...options});
const events = count => Array.from({length: count}, (_, index) => event(count - index));

function harness(options = {}) {
  const state = options.state || {source: 'cloud', sessionId: 'run-A', name: 'Đợt thử', items: [item()], counts: {}};
  const attributes = {};
  const elements = {exportHistory: {disabled: false,
    setAttribute: (key, value) => {attributes[key] = value;},
    removeAttribute: key => {delete attributes[key];}}, historyExportStatus: {textContent: ''}};
  const sheets = [], writes = [], accessErrors = [];
  const context = {state, client: options.client ?? null, user: options.user ?? {id: 'owner'},
    AbortController, setTimeout, clearTimeout,
    $: id => elements[id], handleCloudAccessError: error => {accessErrors.push(error); return false;},
    XLSX: {utils: {
      book_new: () => ({}), json_to_sheet: rows => ({rows, '!ref': 'A1:T' + (rows.length + 1)}),
      book_append_sheet: (book, sheet, name) => {sheets.push({name, rows: sheet.rows});},
    }, writeFile: (book, name) => {writes.push({book, name});}}};
  vm.createContext(context);
  vm.runInContext(exportCode, context);
  return {context, sheets, writes, elements, attributes, accessErrors};
}
function pagingClient(records, calls) {
  return {rpc: async (method, args) => {
    calls.push({method, ...args});
    return {data: records.filter(row => args.p_before === null || BigInt(row.event_id) < BigInt(args.p_before)).slice(0, 50)};
  }};
}
function assertReset(view) {
  assert.equal(view.elements.exportHistory.disabled, false);
  assert.equal(view.attributes['aria-busy'], undefined);
  assert.equal(vm.runInContext('historyExporting', view.context), false);
}

test('history export reads all 121 cloud events with cursor paging and leaves source records unchanged', async () => {
  const records = freeze(events(121)), before = JSON.stringify(records), calls = [];
  const view = harness({client: pagingClient(records, calls)});
  const runBefore = JSON.stringify(view.context.state);
  await view.context.exportCountHistory();
  assert.deepEqual(calls.map(call => call.p_before), [null, '72', '22']);
  assert.ok(calls.every(call => call.method === 'pc_count_history' && call.p_session === 'run-A'));
  const rows = view.sheets.find(sheet => sheet.name === 'Lịch sử nhập').rows;
  assert.equal(rows.length, 121);
  assert.equal(new Set(rows.map(row => row['Mã lượt nhập'])).size, 121);
  assert.deepEqual(Array.from(rows, row => row['Mã lượt nhập']), records.map(row => row.event_id));
  assert.equal(view.writes.length, 1);
  assert.equal(JSON.stringify(records), before);
  assert.equal(JSON.stringify(view.context.state), runBefore);
  assertReset(view);
});

test('exactly full pages require a final empty read, while an empty history creates no file', async t => {
  for (const count of [100, 0]) await t.test(String(count) + ' events', async () => {
    const calls = [], view = harness({client: pagingClient(events(count), calls)});
    await view.context.exportCountHistory();
    assert.deepEqual(calls.map(call => call.p_before), count ? [null, '51', '1'] : [null]);
    assert.equal(view.writes.length, count ? 1 : 0);
    if (count) assert.equal(view.sheets[0].rows.length, 100);
    else assert.match(view.elements.historyExportStatus.textContent, /Chưa có lượt nhập/);
    assertReset(view);
  });
});

test('local export includes all 125 history entries plus the surviving legacy record, with no synthetic empty history', async () => {
  const history = events(125).map(({event_id, item_id, ...row}) => row);
  const state = freeze({source: 'local', localId: 'local-A', name: 'Đợt cục bộ',
    items: [item('A'), item('B'), item('C')], counts: {
      A: {values: [9, 9], actual: 1809, history},
      B: {values: [0, 0], actual: 0, checkedAt: '2026-01-02T00:00:00Z', by: 'Người cũ', note: 'Giữ số không'},
      C: {values: [1, 0], actual: 200, history: []},
    }});
  const before = JSON.stringify(state), view = harness({state});
  await view.context.exportCountHistory();
  const rows = view.sheets[0].rows;
  assert.equal(rows.length, 126);
  assert.equal(rows.filter(row => row['Mã kiểm kê'] === 'A').length, 125);
  assert.equal(rows.filter(row => row['Mã kiểm kê'] === 'C').length, 0);
  const legacy = rows.find(row => row['Mã kiểm kê'] === 'B');
  assert.equal(legacy['Số lượng khi lưu'], 0);
  assert.equal(legacy['Loại lượt'], 'Kết quả cũ còn lưu');
  assert.equal(JSON.parse(legacy['Bản ghi gốc (JSON)']).legacy_snapshot, true);
  assert.equal(JSON.parse(legacy['Bản ghi gốc (JSON)']).pack, null);
  assert.equal(legacy['Quy cách khi nhập (JSON)'], 'null');
  assert.equal(JSON.stringify(state), before);
  assert.equal(view.writes.length, 1);
  assertReset(view);
});

test('a local history snapshot survives later edits to input quantities and packaging', () => {
  const view = harness();
  const record = {values: [1, -3], actual: 97, checkedAt: '2026-01-01T00:00:00Z', by: 'An', note: 'Lượt gốc'};
  const pack = [{name: 'Hộp', factor: 100}, {name: 'Lẻ', factor: 1}];
  const saved = view.context.localHistoryEntry(record, pack, false);
  record.values[0] = 8;
  pack[0].factor = 200;
  pack.push({name: 'Vỉ', factor: 10});
  assert.deepEqual(plain(saved.quantities), [1, -3]);
  assert.deepEqual(plain(saved.pack), [{name: 'Hộp', factor: 100}, {name: 'Lẻ', factor: 1}]);
  assert.equal(saved.actual, 97);
});

test('workbook rows retain every correction, original pack JSON, zero, negative amounts and text identifiers', () => {
  const view = harness();
  const rows = freeze([event(3, {actual: 10, quantities: [0, 10], updated: false}),
    event(2, {actual: 0, quantities: [0, 0]}), event(1, {actual: -3, quantities: [0, -3], updated: true}),
    event(4, {event_id: '9007199254740993123', actual: 1000000000000001,
      quantities: [1000000000000001], pack: null, note: 'Mã lớn được giữ nguyên'})]);
  const catalog = freeze([item()]), before = JSON.stringify({rows, catalog});
  const result = view.context.historyWorkbookRows(rows, catalog, 50);
  assert.deepEqual(Array.from(result, row => row['Số lượng khi lưu']), [10, 0, -3, '1000000000000001']);
  assert.deepEqual(Array.from(result, row => row['STT']), [51, 52, 53, 54]);
  assert.deepEqual(Array.from(result.slice(0, 3), row => row['Loại lượt']), ['Nhập lần đầu', 'Nhập lại', 'Nhập lại']);
  assert.equal(result[3]['Mã lượt nhập'], '9007199254740993123');
  assert.equal(result[0]['Mã thuốc'], '000123');
  assert.equal(result[0]['Số lô'], '000045');
  assert.equal(result[0]['Quy cách khi nhập (JSON)'], JSON.stringify(rows[0].pack));
  assert.equal(result[3]['Quy cách khi nhập (JSON)'], 'null');
  result.forEach((row, index) => {
    assert.deepEqual(JSON.parse(row['Bản ghi gốc (JSON)']), rows[index]);
    assert.equal(row['Số nhập gốc (JSON)'], JSON.stringify(rows[index].quantities));
  });
  assert.equal(JSON.stringify({rows, catalog}), before);
});

test('changing session, source or authentication during paging cancels the download and releases the button', async t => {
  const changes = {
    'new session object': context => {context.state = {...context.state, sessionId: 'run-B'};},
    'same object session ID': context => {context.state.sessionId = 'run-B';},
    'source switch': context => {context.state.source = 'local';},
    'sign out': context => {context.user = null;},
  };
  for (const [name, change] of Object.entries(changes)) await t.test(name, async () => {
    const started = deferred(), answer = deferred(), records = events(51);
    let calls = 0;
    const view = harness({client: {rpc: async () => {
      if (++calls === 1) return {data: records.slice(0, 50)};
      started.resolve(); return answer.promise;
    }}});
    const pending = view.context.exportCountHistory();
    await Promise.race([started.promise, pending.then(() => {
      throw Error('History export ended before requesting its second page: ' + view.elements.historyExportStatus.textContent);
    })]);
    assert.equal(view.elements.exportHistory.disabled, true);
    assert.equal(view.attributes['aria-busy'], 'true');
    change(view.context);
    answer.resolve({data: records.slice(50)});
    await pending;
    assert.equal(view.writes.length, 0);
    assert.match(view.elements.historyExportStatus.textContent, /thay đổi/);
    assertReset(view);
  });
});

test('a failed or repeated second page never produces a partial workbook', async t => {
  for (const mode of ['network error', 'repeated cursor']) await t.test(mode, async () => {
    const first = events(50);
    let calls = 0;
    const view = harness({client: {rpc: async () => ++calls === 1 ? {data: first}
      : mode === 'network error' ? {error: {message: 'Network failed'}} : {data: [first.at(-1)]}}});
    await view.context.exportCountHistory();
    assert.equal(calls, 2);
    assert.equal(view.writes.length, 0);
    assert.equal(view.sheets.length, 0);
    assert.match(view.elements.historyExportStatus.textContent, /Chưa xuất được file đầy đủ/);
    assertReset(view);
  });
});

test('guest export uses the permission-scoped history RPC and records its limited scope', async () => {
  const calls = [];
  const client = {rpc: async (method, args) => {calls.push({method, ...args}); return {data: [event(1)]};},
    from() {throw Error('Guest export must not read inventory tables directly');}};
  const view = harness({client, user: {id: 'guest-A', is_anonymous: true}});
  await view.context.exportCountHistory();
  assert.deepEqual(calls, [{method: 'pc_count_history', p_session: 'run-A', p_before: null}]);
  assert.equal(view.writes.length, 1);
  const metadata = view.sheets.find(sheet => sheet.name === 'Thông tin đợt').rows;
  assert.match(metadata.find(row => row['Thông tin'] === 'Phạm vi')['Giá trị'], /tài khoản khách hiện tại/);
  assertReset(view);
});

test('cloud timeout aborts one request without retrying or accepting a late acknowledgement', async () => {
  let alarm, timeout, signal, requests = 0, clears = 0;
  const answer = deferred();
  const context = {AbortController,
    setTimeout(callback, milliseconds) {alarm = callback; timeout = milliseconds; return 17;},
    clearTimeout(timer) {assert.equal(timer, 17); clears++;},
  };
  vm.createContext(context); vm.runInContext(cloudRequestCode, context);
  const builder = {
    abortSignal(value) {signal = value; return this;},
    then(yes, no) {requests++; return answer.promise.then(yes, no);},
  };
  const pending = context.cloudRequest(builder, 250);
  await Promise.resolve();
  assert.equal(requests, 1);
  assert.equal(timeout, 250);
  assert.equal(signal.aborted, false);
  const failed = assert.rejects(pending, error => error.code === 'PC_TIMEOUT' && /chưa xác nhận/.test(error.message));
  alarm(); await failed;
  assert.equal(signal.aborted, true);
  assert.equal(clears, 1);
  answer.resolve({data: {status: 'saved', version: 'late'}});
  await Promise.resolve();
  await assert.rejects(pending, error => error.code === 'PC_TIMEOUT');
  assert.equal(requests, 1, 'The request helper must never create an automatic retry');
});

test('cloud response before the timeout clears the deadline and returns the original payload', async () => {
  let clears = 0, signal;
  const result = {data: {status: 'saved', version: '1'}, error: null};
  const context = {AbortController, setTimeout() {return 23;},
    clearTimeout(timer) {assert.equal(timer, 23); clears++;},
  };
  vm.createContext(context); vm.runInContext(cloudRequestCode, context);
  const builder = {abortSignal(value) {signal = value; return Promise.resolve(result);}};
  assert.equal(await context.cloudRequest(builder), result);
  assert.equal(signal.aborted, false);
  assert.equal(clears, 1);
});
