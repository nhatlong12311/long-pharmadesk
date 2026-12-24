'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const start = html.indexOf('async function exportXlsx(){');
const end = html.indexOf("$('exportBtn').onclick=exportXlsx;", start);
assert.ok(start >= 0 && end > start, 'Missing runtime export function');
const code = html.slice(start, end);
const copy = value => JSON.parse(JSON.stringify(value));
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => {resolve = yes; reject = no;});
  return {promise, resolve, reject};
};

function runtime(options = {}) {
  const state = {source: 'cloud', sessionId: 'run-a', packRevision: 'pack-a', packEditing: true,
    closedAt: null, name: 'Đợt thử', items: [{id: 'A', code: 'SYNTHETIC-A', name: 'Thuốc thử A',
      unit: 'viên', stock: 23, raw: {'Ghi chú gốc': 'Danh mục ban đầu'},
      pack: [{name: 'Hộp', factor: 10}, {name: 'Đơn vị lẻ', factor: 1}]}], counts: {}};
  const records = options.records || [
    {id: 1, item_id: 'A', counter_key: 'user:an', actual: 10, values: [1, 0],
      recorded_values: [1, 0], recorded_actual: 10, users_email: 'an@example.invalid', note: 'Lần đầu', created_at: '2026-12-05T01:00:00Z'},
    {id: 2, item_id: 'A', counter_key: 'user:binh', actual: 3, values: [0, 3],
      users_email: 'binh@example.invalid', note: '', created_at: '2026-12-05T01:01:00Z'},
    {id: 3, item_id: 'A', counter_key: 'user:an', actual: '20', values: [1, 0],
      recorded_values: [1, 0], recorded_actual: 10, users_email: 'an@example.invalid', note: 'Kiểm lại', created_at: '2026-12-05T01:02:00Z'}
  ];
  const sessions = options.sessions || [
    {data: {pack_revision: 'pack-a', closed_at: null}},
    {data: {pack_revision: 'pack-a', closed_at: null}}
  ];
  const sheets = [], outputs = [], alerts = [], accessErrors = [], queries = [], nxtInputs = [];
  let sessionReads = 0, auditReads = 0;
  const client = {from(table) {
    assert.equal(table, 'inventory_sessions');
    const builder = {
      select(columns) {assert.equal(columns, '*'); return builder;},
      eq(column, value) {assert.equal(column, 'id'); assert.equal(value, 'run-a'); return builder;},
      maybeSingle() {
        const index = sessionReads++;
        if (index >= sessions.length) throw Error('Unexpected automatic export retry');
        return Promise.resolve(typeof sessions[index] === 'function' ? sessions[index]() : sessions[index]);
      }
    };
    return builder;
  }};
  const context = {state, client, user: {id: 'owner-a'},
    XLSX: {utils: {book_new: () => ({}), json_to_sheet: rows => rows,
      book_append_sheet: (_book, rows, name) => sheets.push({name, rows})},
      writeFile: (_book, filename) => outputs.push(filename)},
    $: () => ({}), alert: message => alerts.push(message),
    cloudRequest: query => Promise.resolve(query),
    refreshCloudCounts: async () => true,
    fetchCloudRows: async (...args) => {
      auditReads++; queries.push(args);
      return options.audit ? options.audit(context) : records;
    },
    handleCloudAccessError: error => {accessErrors.push(error); return error.code === '42501';},
    drugDisplay: item => ({name: item.name, unit: item.unit, strength: '', manufacturer: ''}),
    drugNxtName: row => row.label,
    readNxt: () => options.nxt || null,
    compareNxt: (_report, run, counts) => {
      nxtInputs.push({items: copy(run.items), counts: copy(counts)});
      return [{code: 'synthetic-a', label: 'Thuốc thử A', lot: '', amount: 23,
        actual: counts.A.actual, delta: counts.A.actual - 23, reason: 'Khớp'}];
    },
    sum: (item, values) => item.pack.reduce((total, unit, i) => total + unit.factor * values[i], 0)};
  vm.createContext(context); vm.runInContext(code, context);
  return {context, state, records, sheets, outputs, alerts, accessErrors, queries, nxtInputs,
    sheet: name => sheets.find(sheet => sheet.name === name)?.rows,
    get sessionReads() {return sessionReads;}, get auditReads() {return auditReads;}};
}

test('summary and NXT use the server totals of each latest contribution and retain original audit values', async () => {
  const h = runtime({nxt: {name: 'NXT tổng hợp.xlsx', rows: []}});
  const original = copy(h.records);
  await h.context.exportXlsx();
  assert.deepEqual(h.alerts, []);
  assert.equal(h.outputs.length, 1);
  assert.match(h.outputs[0], /_TAM_/);
  assert.equal(h.sheet('Tổng hợp')[0]['Thực kiểm'], 23, 'Do not recalculate 13 from a potentially stale local factor');
  assert.equal(h.sheet('Tổng hợp')[0]['Chênh lệch'], 0);
  assert.equal(h.sheet('Đối chiếu NXT')[0]['Thực kiểm'], 23);
  assert.equal(h.sheet('Lịch sử kiểm').length, 3);
  assert.equal(h.sheet('Lịch sử kiểm')[2]['Tổng thực kiểm'], 10);
  assert.deepEqual(h.records, original, 'Export must not rewrite recorded history');
  assert.equal(h.auditReads, 1);
  assert.equal(h.sessionReads, 2);
});

test('a pack revision newer than the frozen catalog cancels before requesting the audit', async () => {
  const h = runtime({sessions: [{data: {pack_revision: 'pack-b', closed_at: null}}]});
  await h.context.exportXlsx();
  assert.equal(h.auditReads, 0);
  assert.equal(h.outputs.length, 0);
  assert.match(h.alerts[0], /Quy cách thuốc vừa thay đổi/);
});

test('a packaging change during the audit cancels once instead of exporting mixed versions or retrying', async () => {
  const h = runtime({sessions: [
    {data: {pack_revision: 'pack-a', closed_at: null}},
    {data: {pack_revision: 'pack-b', closed_at: null}}
  ]});
  await h.context.exportXlsx();
  assert.equal(h.outputs.length, 0);
  assert.equal(h.sheets.length, 0);
  assert.equal(h.auditReads, 1);
  assert.equal(h.sessionReads, 2);
  assert.match(h.alerts[0], /Quy cách thuốc vừa thay đổi/);
});

test('a background refresh cannot mutate the catalog snapshot used by summary, details and NXT', async () => {
  const h = runtime({nxt: {name: 'NXT tổng hợp.xlsx', rows: []}, audit: context => {
    context.state.items[0].name = 'Tên từ lần cập nhật khác';
    context.state.items[0].pack[0].factor = 99;
    context.state.items[0].raw['Ghi chú gốc'] = 'Đã đổi';
    return h.records;
  }});
  await h.context.exportXlsx();
  assert.equal(h.outputs.length, 1);
  assert.equal(h.sheet('Tổng hợp')[0]['Tên thuốc'], 'Thuốc thử A');
  assert.equal(h.sheet('Tổng hợp')[0]['Ghi chú gốc'], 'Danh mục ban đầu');
  assert.equal(h.sheet('Chi tiết kiểm')[0]['Hộp (x10)'], 1);
  assert.equal(h.sheet('Chi tiết kiểm')[0]['Hộp (x99)'], undefined);
  assert.equal(h.nxtInputs[0].items[0].pack[0].factor, 10);
  assert.equal(h.state.items[0].pack[0].factor, 99, 'Export must not roll back a live refresh');
});

test('finalization during the audit cannot label an earlier read as a finalized report', async () => {
  const h = runtime({sessions: [
    {data: {pack_revision: 'pack-a', closed_at: null}},
    {data: {pack_revision: 'pack-a', closed_at: '2026-12-05T02:00:00Z'}}
  ]});
  await h.context.exportXlsx();
  assert.equal(h.outputs.length, 0);
  assert.match(h.alerts[0], /Đợt vừa được chốt/);
  assert.equal(h.auditReads, 1);
});

test('an already finalized, unchanged session exports the locked report', async () => {
  const session = {data: {pack_revision: 'pack-a', closed_at: '2026-12-05T02:00:00Z'}};
  const h = runtime({sessions: [session, session]});
  await h.context.exportXlsx();
  assert.equal(h.outputs.length, 1);
  assert.match(h.outputs[0], /_CHOT_/);
  assert.equal(h.sheet('Thông tin đợt').find(row => row['Thông tin'] === 'Trạng thái đợt')['Giá trị'], 'ĐÃ CHỐT');
});

test('revocation after the audit prevents download even when the count query returned data', async () => {
  const h = runtime({sessions: [{data: {pack_revision: 'pack-a', closed_at: null}}, {data: null}]});
  await h.context.exportXlsx();
  assert.equal(h.outputs.length, 0);
  assert.equal(h.accessErrors.length, 1);
  assert.equal(h.accessErrors[0].code, '42501');
  assert.match(h.alerts[0], /hết hạn hoặc bị thu hồi/);
});

for (const change of ['run', 'account', 'client']) {
  test('a late audit after changing ' + change + ' neither downloads nor clears the newly opened context', async () => {
    const started = deferred(), response = deferred();
    const h = runtime({audit: () => {started.resolve(); return response.promise;}});
    const pending = h.context.exportXlsx();
    await Promise.race([started.promise, pending.then(() => {
      throw Error('Export ended before requesting the audit: ' + h.alerts.join(' '));
    })]);
    if (change === 'run') h.context.state = {...h.state, sessionId: 'run-b', counts: {new: {actual: 4}}};
    if (change === 'account') h.context.user = {id: 'owner-b'};
    if (change === 'client') h.context.client = {name: 'new-client'};
    const current = h.context.state;
    response.resolve(h.records);
    await pending;
    assert.equal(h.outputs.length, 0);
    assert.equal(h.sessionReads, 1, 'Do not continue old-run requests');
    assert.equal(h.accessErrors.length, 0, 'Do not apply old access errors to a new context');
    assert.equal(h.context.state, current);
    assert.match(h.alerts[0], /Đợt hoặc phiên đăng nhập đã thay đổi/);
  });
}

test('a rejected audit is canceled and an active-run access error is handled', async () => {
  const h = runtime({audit: async () => {throw {code: '42501', message: 'Permission revoked'};}});
  await h.context.exportXlsx();
  assert.equal(h.outputs.length, 0);
  assert.equal(h.accessErrors[0].code, '42501');
  assert.equal(h.sessionReads, 1);
});

for (const actual of [null, undefined, 'not-a-number', 1.5]) {
  test('an invalid authoritative actual ' + String(actual) + ' is rejected instead of inferred from quantities', async () => {
    const h = runtime({records: [{id: 1, item_id: 'A', counter_key: 'user:an', values: [1, 0], actual}]});
    await h.context.exportXlsx();
    assert.equal(h.outputs.length, 0);
    assert.match(h.alerts[0], /Số đếm trên máy chủ không khớp/);
  });
}

test('an aggregate beyond the safe integer range does not silently round the exported total', async () => {
  const h = runtime({records: [
    {id: 1, item_id: 'A', counter_key: 'user:an', values: [0, Number.MAX_SAFE_INTEGER], actual: Number.MAX_SAFE_INTEGER},
    {id: 2, item_id: 'A', counter_key: 'user:binh', values: [0, 1], actual: 1}
  ]});
  await h.context.exportXlsx();
  assert.equal(h.outputs.length, 0);
  assert.match(h.alerts[0], /vượt giới hạn xuất chính xác/);
});

test('local export requires no cloud revision query and preserves its count history', async () => {
  const h = runtime();
  h.state.source = 'local'; h.state.sessionId = null;
  h.state.counts.A = {values: [2, 3], actual: 23, history: [{quantities: [2, 3], actual: 23}]};
  const before = copy(h.state);
  await h.context.exportXlsx();
  assert.equal(h.outputs.length, 1);
  assert.match(h.outputs[0], /_CUCBO_/);
  assert.equal(h.sheet('Tổng hợp')[0]['Thực kiểm'], 23);
  assert.equal(h.sessionReads, 0);
  assert.equal(h.auditReads, 0);
  assert.deepEqual(h.state, before);
});

test('a reference changed during export cancels the workbook instead of mixing versions',async()=>{
  const h=runtime({sessions:[
    {data:{pack_revision:'pack-a',closed_at:null,previous_revision:null}},
    {data:{pack_revision:'pack-a',closed_at:null,previous_revision:'new-reference'}}
  ]});
  await h.context.exportXlsx();
  assert.equal(h.auditReads,1);
  assert.equal(h.outputs.length,0);
  assert.match(h.alerts[0],/Báo cáo hôm trước vừa thay đổi/);
});
