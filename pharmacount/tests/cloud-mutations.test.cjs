'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
function section(start, end) {
  const from = html.indexOf(start), to = html.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, 'Missing mutation section: ' + start);
  return html.slice(from, to);
}
const code = section('async function cloudRequest(', 'async function cloudWrite(')
  + section('async function editCountUnit(', 'function remapQuantities(')
  + section("$('finalizeRun').onclick=async()=>", 'let teamMembersRequest=');
const copy = value => JSON.parse(JSON.stringify(value));
function deferred() {
  let resolve;
  const promise = new Promise(done => {resolve = done;});
  return {promise, resolve};
}
async function until(condition) {
  for (let turn = 0; turn < 12 && !condition(); turn++) await Promise.resolve();
  assert.ok(condition(), 'The handler must issue its bounded request');
}
function harness() {
  const elements = {}, requests = [], alerts = [], timers = new Map(), controls = [], answer = deferred();
  let timerId = 0, cleared = 0, signal, subscriptions = 0, refreshes = 0, saves = 0;
  const query = {abortSignal(value) {signal = value; return this;},
    then(yes, no) {subscriptions++; return answer.promise.then(yes, no);}};
  const context = {AbortController, selected: 0, lock: false, cloudCountEpoch: 0,
    state: {source: 'cloud', sessionId: 'run-a', ownerId: 'owner', packEditing: true, closedAt: null,
      items: [{id: 'A', code: 'A', name: 'Thuốc A', unit: 'Viên',
        pack: [{name: 'Hộp', factor: 10}, {name: 'Đơn vị lẻ', factor: 1}]}],
      counts: {A: {values: [1, -3], actual: 7}}},
    user: {id: 'owner'}, client: {rpc(method, payload) {requests.push({method, payload: copy(payload)}); return query;}},
    $: id => elements[id] || (elements[id] = {disabled: false, textContent: ''}),
    prompt: () => '20', confirm: () => true, alert: message => alerts.push(message),
    showFinalizeControls: () => controls.push(context.lock), handleCloudAccessError: () => false,
    refreshCloudCounts: async () => {refreshes++; return true;},
    save: () => {saves++;}, renderStats: () => {}, renderEditor: () => {},
    setTimeout(callback, milliseconds) {const id = ++timerId; timers.set(id, {callback, milliseconds}); return id;},
    clearTimeout(id) {cleared++; timers.delete(id);}};
  vm.createContext(context); vm.runInContext(code, context);
  return {context, elements, requests, alerts, controls, timers, answer,
    get signal() {return signal;}, get subscriptions() {return subscriptions;},
    get refreshes() {return refreshes;}, get saves() {return saves;}, get cleared() {return cleared;},
    start(kind) {return kind === 'pack' ? context.editCountUnit('Hộp') : context.$('finalizeRun').onclick();},
    expire() {assert.equal(timers.size, 1); const alarm = [...timers.values()][0]; assert.equal(alarm.milliseconds, 20000); alarm.callback();}};
}
const success = kind => kind === 'pack' ? {data: null, error: null}
  : {data: {status: 'finalized', closed_at: '2026-12-05T00:00:00Z'}, error: null};
function assertReleased(view) {
  assert.equal(view.context.lock, false);
  assert.equal(view.context.$('finalizeRun').disabled, false);
  assert.equal(view.timers.size, 0);
  assert.equal(view.cleared, 1);
}

for (const kind of ['pack', 'finalize']) {
  test(kind + ' timeout releases controls, reports an uncertain outcome and never retries or accepts a late acknowledgement', async () => {
    const view = harness(), before = JSON.stringify(view.context.state);
    const pending = view.start(kind);
    await until(() => view.subscriptions === 1);
    if (kind === 'pack') assert.equal(view.context.lock, true);
    else assert.equal(view.context.$('finalizeRun').disabled, true);
    assert.equal(view.signal.aborted, false);
    view.expire(); await pending;
    assertReleased(view);
    assert.equal(view.signal.aborted, true);
    assert.equal(JSON.stringify(view.context.state), before);
    assert.equal(view.alerts.length, 1);
    assert.match(view.alerts[0], /Chưa xác nhận/);
    assert.match(view.alerts[0], /có thể đã/);
    assert.match(view.alerts[0], /kiểm tra/);
    assert.equal(view.refreshes, kind === 'pack' ? 0 : 1, 'An uncertain mutation does not trigger another mutation or a speculative success refresh');
    view.answer.resolve(success(kind));
    await Promise.resolve(); await Promise.resolve();
    assert.equal(view.requests.length, 1);
    assert.equal(view.subscriptions, 1);
    assert.equal(view.saves, 0);
    assert.equal(JSON.stringify(view.context.state), before);
  });

  test(kind + ' acknowledgement before the deadline uses the captured request and clears its timer', async () => {
    const view = harness(), pending = view.start(kind);
    await until(() => view.subscriptions === 1);
    view.answer.resolve(success(kind)); await pending;
    assertReleased(view);
    assert.equal(view.signal.aborted, false);
    assert.equal(view.requests.length, 1);
    assert.equal(view.requests[0].payload.p_session, 'run-a');
    if (kind === 'pack') {
      assert.equal(view.requests[0].method, 'pc_edit_count_unit');
      assert.equal(view.requests[0].payload.p_factor, 20);
      assert.deepEqual(view.requests[0].payload.p_expected.map(unit => unit.factor), [10, 1]);
      assert.equal(view.refreshes, 1);
      assert.match(view.context.$('saveState').textContent, /Đã cập nhật/);
    } else {
      assert.equal(view.requests[0].method, 'pc_finalize_session');
      assert.equal(view.context.state.closedAt, '2026-12-05T00:00:00Z');
      assert.equal(view.saves, 1);
    }
  });

  test(kind + ' late responses cannot affect another run, session, account or client', async t => {
    const changes = {
      'run object': context => {context.state = {...copy(context.state), sessionId: 'run-b'};},
      'same object session': context => {context.state.sessionId = 'run-b';},
      'account': context => {context.user = {id: 'other-account'};},
      'client': context => {context.client = {rpc() {throw Error('Old completion must not use the new client');}};}
    };
    for (const [name, change] of Object.entries(changes)) await t.test(name, async () => {
      const view = harness(), pending = view.start(kind);
      await until(() => view.subscriptions === 1);
      change(view.context);
      const before = JSON.stringify(view.context.state);
      view.context.$('saveState').textContent = 'Nội dung đợt đang mở';
      view.context.$('cloudState').textContent = 'Nội dung đợt đang mở';
      view.answer.resolve(success(kind)); await pending;
      assertReleased(view);
      assert.equal(JSON.stringify(view.context.state), before);
      assert.deepEqual(view.alerts, []);
      assert.equal(view.requests.length, 1);
      assert.equal(view.refreshes, kind === 'pack' ? 0 : 1);
      assert.equal(view.saves, 0);
      assert.equal(view.context.$('saveState').textContent, 'Nội dung đợt đang mở');
      assert.equal(view.context.$('cloudState').textContent, 'Nội dung đợt đang mở');
    });
  });
}
