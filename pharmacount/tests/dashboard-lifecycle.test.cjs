'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const start = html.indexOf('async function refreshDashboardActivity(force=false){');
const end = html.indexOf("$('activityArea').onchange=", start);
assert.ok(start >= 0 && end > start, 'Dashboard history refresh must exist');
const refreshSource = html.slice(start, end);

function historyCache(run, rows = []) {
  return {run, rows, loading: false, error: '', updatedAt: 0, signature: ''};
}

function runtime(rpc) {
  const run = {source: 'cloud', sessionId: 'run-a', items: [{id: 'a'}],
    counts: {a: {actual: 12, checkedAt: '2026-12-05T03:00:00Z'}}};
  const calls = [], renders = [];
  const context = {
    state: run, dashboardHistory: historyCache(run), user: {id: 'member-a'},
    client: {rpc: async (...args) => {calls.push(args); return rpc(...args);}},
    dashboardVisible: true,
    $: () => ({classList: {contains: () => context.dashboardVisible}}),
    renderDashboardActivity: value => renders.push(value),
    handleCloudAccessError: () => false, cloudRequest: query => Promise.resolve(query)
  };
  vm.createContext(context);
  vm.runInContext(refreshSource + '\nthis.refresh = refreshDashboardActivity;', context);
  return {context, calls, renders, run};
}

test('dashboard history coalesces pending reads and refreshes when the count snapshot changes', async () => {
  let resolve;
  const response = new Promise(done => {resolve = done;});
  const {context, calls, renders} = runtime(() => response);
  const pending = context.refresh();
  await context.refresh();
  assert.equal(calls.length, 1);
  assert.equal(context.dashboardHistory.loading, true);
  assert.equal(calls[0][0], 'pc_count_history');
  assert.equal(calls[0][1].p_session, 'run-a');
  assert.equal(calls[0][1].p_before, null);

  const rows = [{event_id: '1', item_id: 'a', actual: 12}];
  resolve({data: rows});
  await pending;
  assert.equal(context.dashboardHistory.rows, rows);
  assert.equal(context.dashboardHistory.loading, false);
  assert.deepEqual(renders, [false, false]);
  await context.refresh();
  assert.equal(calls.length, 1, 'An unchanged recent snapshot should use cached history');
  context.state.counts.a.actual = 13;
  await context.refresh();
  assert.equal(calls.length, 2, 'A changed snapshot should request its new history');
});

test('dashboard ignores an old session history response after switching inventory runs', async () => {
  let resolve;
  const {context, renders} = runtime(() => new Promise(done => {resolve = done;}));
  const oldCache = context.dashboardHistory;
  const pending = context.refresh();
  context.state = {source: 'cloud', sessionId: 'run-b', items: [], counts: {}};
  const currentCache = historyCache(context.state);
  context.dashboardHistory = currentCache;
  resolve({data: [{event_id: 'private-old-event', item_id: 'a', actual: 12}]});
  await pending;
  assert.equal(context.dashboardHistory, currentCache);
  assert.equal(currentCache.rows.length, 0);
  assert.equal(oldCache.rows.length, 0);
  assert.equal(oldCache.loading, false);
  assert.deepEqual(renders, [false], 'Old completion must not repaint the new run');
});

test('dashboard ignores an in-flight response after authenticated identity changes', async () => {
  let resolve;
  const {context, renders} = runtime(() => new Promise(done => {resolve = done;}));
  const pending = context.refresh();
  context.user = {id: 'member-b'};
  resolve({data: [{event_id: 'member-a-event'}]});
  await pending;
  assert.equal(context.dashboardHistory.rows.length, 0);
  assert.equal(context.dashboardHistory.updatedAt, 0);
  assert.deepEqual(renders, [false]);
});

test('guest, local, signed-out and hidden views do not request shared dashboard history', async () => {
  for (const change of [
    context => {context.user = {id: 'guest', is_anonymous: true};},
    context => {context.user = null;},
    context => {context.client = null;},
    context => {context.state.source = 'local';},
    context => {context.dashboardVisible = false;}
  ]) {
    const {context, calls} = runtime(() => ({data: []}));
    change(context);
    await context.refresh(true);
    assert.equal(calls.length, 0);
  }
});

test('failed history refresh retains known events and can be retried without false success', async () => {
  let failed = true;
  const {context, calls} = runtime(() => failed
    ? {error: {message: 'Network unavailable'}} : {data: [{event_id: 'new'}]});
  const previous = [{event_id: 'previous'}];
  context.dashboardHistory.rows = previous;
  await context.refresh(true);
  assert.equal(context.dashboardHistory.rows, previous);
  assert.equal(context.dashboardHistory.updatedAt, 0);
  assert.match(context.dashboardHistory.error, /Chưa tải được/);
  assert.equal(context.dashboardHistory.loading, false);
  failed = false;
  await context.refresh(true);
  assert.equal(calls.length, 2);
  assert.equal(context.dashboardHistory.rows[0].event_id, 'new');
  assert.equal(context.dashboardHistory.error, '');
  assert.ok(context.dashboardHistory.updatedAt > 0);
});
