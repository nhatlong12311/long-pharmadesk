'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
function section(start, end) {
  const a = html.indexOf(start), b = html.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'Missing controller: ' + start);
  return html.slice(a, b);
}
const controller = section('let cloudConnectionPending=', "$('ownerLoginForm').onsubmit=")
  + '\n' + section('async function createCloudRun(', "$('copyJoinLink').onclick=");
const RUN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RUN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CREATED = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const clone = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {resolve = yes; reject = no;});
  return {promise, resolve, reject};
}
function item() {return {id: 'drug-A', code: 'A', name: 'Thuốc A', shelf: 'Kệ 1', pack: [{name: 'Viên', factor: 1}]};}
function localRun() {return {source: 'local', localId: 'local-A', sessionId: null, name: 'Đợt hiện tại', items: [item()], counts: {}};}
function element() {
  const classes = new Set();
  return {value: '', textContent: '', disabled: false, classList: {
    add: value => classes.add(value), remove: value => classes.delete(value),
    toggle(value, enabled) {if (enabled) classes.add(value); else classes.delete(value);},
  }};
}
function harness({connected = true} = {}) {
  const h = {calls: [], alerts: [], confirmations: [], saves: [], clears: 0, draftPrompts: 0,
    recoveryPrompts: 0, approveDraft: true, approveRecovery: true, approveConfirm: true,
    clients: [], responses: {getUser: [], signOut: [], create: [], session: [], items: [], counts: []}};
  const elements = new Map();
  h.queue = (stage, result) => h.responses[stage].push(result);
  const response = (stage, fallback) => h.responses[stage].length ? h.responses[stage].shift() : fallback;
  const owner = {id: 'owner', email: 'owner@example.test'};
  const makeClient = () => {
    const connection = {callbacks: [], auth: {}, executions: 0};
    connection.auth.getUser = () => {
      h.calls.push({stage: 'getUser', connection});
      return Promise.resolve(response('getUser', {data: {user: owner}}));
    };
    connection.auth.onAuthStateChange = callback => {
      const record = {callback, unsubscribed: false}; connection.callbacks.push(record);
      return {data: {subscription: {unsubscribe() {record.unsubscribed = true;}}}};
    };
    connection.auth.signOut = () => {
      h.calls.push({stage: 'signOut', connection});
      return Promise.resolve(response('signOut', {error: null}));
    };
    connection.rpc = (name, payload) => {
      assert.equal(name, 'pc_create_session');
      h.calls.push({stage: 'create', connection, payload});
      const result = response('create', {data: CREATED, error: null});
      // Supabase query builders execute when assimilated; count every execution.
      return {then(yes, no) {connection.executions++; return Promise.resolve(result).then(yes, no);}};
    };
    connection.from = table => {
      assert.equal(table, 'inventory_sessions');
      const query = {select() {return this;}, eq(column, id) {this.id = id; return this;}, single() {return this;},
        then(yes, no) {
          h.calls.push({stage: 'session', connection, id: this.id});
          return Promise.resolve(response('session', {data: {name: 'Đợt chung', owner_id: 'owner', pack_revision: 0, closed_at: null}})).then(yes, no);
        }};
      return query;
    };
    h.clients.push(connection); return connection;
  };
  const ctx = {
    state: localRun(), client: connected ? makeClient() : null, user: connected ? owner : null,
    lock: false, joiningCloud: false, countDraftEdited: false, draftConfirmed: false, recoveredDraft: null,
    pendingCountOperation: null, selected: 0, validJoinFromUrl: null, cachedSessionId: null, CONFIG: 'config',
    $: id => {if (!elements.has(id)) elements.set(id, element()); return elements.get(id);},
    localStorage: {setItem() {}, removeItem() {}},
    cloudRequest: query => Promise.resolve(query), queueMicrotask,
    alert: message => h.alerts.push(message),
    confirm: message => {h.confirmations.push(message); return h.approveConfirm;},
    startAccountSession() {h.calls.push({stage: 'account'});},
    renderGuestSharing() {}, renderCountConnection() {}, renderCount() {}, showFinalizeControls() {},
    stopCloudSync() {h.calls.push({stage: 'stopSync'});}, startCloudSync() {h.calls.push({stage: 'startSync'});},
    setCountConnection(phase, run) {assert.equal(run, ctx.state); h.calls.push({stage: 'connection', phase});},
    clearCloudRun() {h.clears++; ctx.state = localRun();},
    save() {h.saves.push(clone(ctx.state));}, show(tab) {h.calls.push({stage: 'show', tab});},
    readNxt: () => null, nxtKey: () => 'nxt', resetGuestSharing() {}, manageGuestLink: async () => {},
    countFromSnapshot: row => row,
    canLeaveCountDraft() {
      if (!ctx.countDraftEdited || ctx.draftConfirmed) return true;
      h.draftPrompts++;
      if (!h.approveDraft) return false;
      ctx.countDraftEdited = false; return true;
    },
    discardRecoveredDraft() {
      h.recoveryPrompts++;
      if (!h.approveRecovery) return false;
      ctx.recoveredDraft = null; return true;
    },
    handleCloudAccessError() {h.clears++; ctx.state = localRun(); return true;},
    fetchCloudRows: async (table, columns, id) => {
      h.calls.push({stage: 'items', connection: ctx.client, id});
      return response('items', [{drug: item()}]);
    },
    fetchCloudCountSnapshot: async id => {
      h.calls.push({stage: 'counts', connection: ctx.client, id});
      return response('counts', []);
    },
  };
  ctx.window = {supabase: {createClient: makeClient}};
  ctx.$('sbUrl').value = 'https://example.supabase.co'; ctx.$('sbKey').value = 'public-key';
  vm.createContext(ctx); vm.runInContext(controller, ctx);
  h.ctx = ctx;
  h.emit = (connection, event, user) => connection.callbacks.forEach(record => {
    if (!record.unsubscribed) record.callback(event, user ? {user} : null);
  });
  h.stages = stage => h.calls.filter(call => call.stage === stage);
  return h;
}

test('concurrent connect calls share initialization and a failed attempt can reconnect', async () => {
  const h = harness({connected: false}), auth = deferred();
  h.queue('getUser', auth.promise);
  const first = h.ctx.connect(), second = h.ctx.connect(); await tick();
  assert.equal(h.clients.length, 1); assert.equal(h.stages('getUser').length, 1);
  const rejected = Promise.all([assert.rejects(first, {message: 'offline'}), assert.rejects(second, {message: 'offline'})]);
  auth.resolve({error: {name: 'NetworkError', message: 'offline'}});
  await rejected;
  assert.equal(h.ctx.client, null); assert.ok(h.clients[0].callbacks[0].unsubscribed);
  await h.ctx.connect();
  assert.equal(h.clients.length, 2); assert.equal(h.ctx.user.id, 'owner');
});

test('a newer auth event cannot be overwritten by the older getUser result', async () => {
  const h = harness({connected: false}), auth = deferred(); h.queue('getUser', auth.promise);
  const pending = h.ctx.connect(); await tick();
  h.emit(h.ctx.client, 'SIGNED_IN', {id: 'new-account', email: 'new@example.test'});
  auth.resolve({data: {user: {id: 'old-account', email: 'old@example.test'}}}); await pending;
  assert.equal(h.ctx.user.id, 'new-account');
});

test('disconnect during initialization ignores late auth responses and old callbacks', async () => {
  const h = harness({connected: false}), auth = deferred(); h.queue('getUser', auth.promise);
  const pending = h.ctx.connect(); await tick();
  const old = h.ctx.client, callback = old.callbacks[0].callback;
  assert.equal(await h.ctx.disconnect(), true);
  auth.resolve({data: {user: {id: 'owner'}}}); await pending;
  callback('SIGNED_IN', {user: {id: 'owner'}}); await tick();
  assert.equal(h.ctx.client, null); assert.equal(h.ctx.user, null);
  assert.ok(old.callbacks[0].unsubscribed); assert.equal(h.stages('session').length, 0);
});

test('disconnect respects a declined draft prompt and cannot clear a replacement client', async () => {
  const h = harness(); h.ctx.countDraftEdited = true; h.approveDraft = false;
  assert.equal(await h.ctx.disconnect(), false); assert.equal(h.stages('signOut').length, 0);
  h.ctx.countDraftEdited = false;
  const signOut = deferred(); h.queue('signOut', signOut.promise);
  const pending = h.ctx.disconnect(), replacement = {different: true};
  h.ctx.client = replacement; h.ctx.user = {id: 'other'};
  signOut.resolve({error: null}); await pending;
  assert.equal(h.ctx.client, replacement); assert.equal(h.ctx.user.id, 'other');
});

test('create uses one immutable catalog snapshot and preserves edits made while waiting', async t => {
  const mutations = {
    rename: run => {run.name = 'Tên mới';},
    'replace items': run => {run.items = [{...item(), id: 'drug-B', code: 'B'}];},
    'edit pack in place': run => {run.items[0].pack[0].factor = 100;},
    'save a local count': run => {run.counts['drug-A'] = {values: [5], actual: 5};},
  };
  for (const [name, mutate] of Object.entries(mutations)) await t.test(name, async () => {
    const h = harness(), answer = deferred(), run = h.ctx.state, initial = clone(run);
    h.queue('create', answer.promise);
    const pending = h.ctx.createCloudRun(); mutate(run); const changed = clone(run);
    answer.resolve({data: CREATED, error: null}); assert.equal(await pending, false);
    assert.equal(h.ctx.state, run); assert.deepEqual(clone(h.ctx.state), changed);
    assert.deepEqual(clone(h.stages('create')[0].payload), {p_name: initial.name, p_items: initial.items});
    assert.equal(h.ctx.$('cloudId').value, CREATED); assert.match(h.alerts.at(-1), /Dữ liệu đang mở vẫn được giữ nguyên/);
    assert.equal(h.saves.length, 0); assert.equal(h.ctx.client.executions, 1);
  });
});

test('create adopts the matching server run and a draft typed while waiting prevents adoption', async () => {
  const complete = harness(); assert.equal(await complete.ctx.createCloudRun(), true);
  assert.equal(complete.ctx.state.source, 'cloud'); assert.equal(complete.ctx.state.sessionId, CREATED);
  assert.equal(complete.ctx.createCloudRun.pendingOperation, null);
  const h = harness(), answer = deferred(), run = h.ctx.state; h.queue('create', answer.promise);
  const pending = h.ctx.createCloudRun(); h.ctx.countDraftEdited = true;
  answer.resolve({data: CREATED}); await pending;
  assert.equal(h.ctx.state, run); assert.equal(h.ctx.countDraftEdited, true); assert.equal(h.draftPrompts, 0);
});

test('uncertain create executes once, blocks duplicates and reports a late UUID without switching runs', async () => {
  const h = harness(), answer = deferred(), run = h.ctx.state; h.queue('create', answer.promise);
  h.ctx.cloudRequest = () => Promise.reject(Object.assign(new Error('timeout'), {code: 'PC_TIMEOUT'}));
  assert.equal(await h.ctx.createCloudRun(), false); await tick();
  assert.equal(h.ctx.client.executions, 1);
  assert.equal(await h.ctx.createCloudRun(), false); assert.equal(h.stages('create').length, 1);
  run.name = 'Đợt tiếp tục làm cục bộ'; answer.resolve({data: CREATED, error: null}); await tick();
  assert.equal(h.ctx.state, run); assert.equal(h.ctx.state.source, 'local');
  assert.equal(h.ctx.$('cloudId').value, CREATED); assert.match(h.alerts.at(-1), new RegExp(CREATED));
  assert.equal(h.ctx.client.executions, 1); assert.equal(h.saves.length, 0);
});

test('a server rejection allows an explicit retry but an unknown network outcome does not', async () => {
  const rejected = harness(); rejected.queue('create', {error: {code: '42501', message: 'permission denied'}});
  assert.equal(await rejected.ctx.createCloudRun(), false);
  assert.equal(await rejected.ctx.createCloudRun(), true); assert.equal(rejected.stages('create').length, 2);
  const unknown = harness(); unknown.queue('create', {error: {code: '', message: 'Failed to fetch'}});
  await unknown.ctx.createCloudRun(); await unknown.ctx.createCloudRun();
  assert.equal(unknown.stages('create').length, 1);
});

test('late create results never replace another account or run', async t => {
  for (const mutation of ['account', 'client', 'run', 'source', 'session']) await t.test(mutation, async () => {
    const h = harness(), answer = deferred(); h.queue('create', answer.promise);
    const pending = h.ctx.createCloudRun();
    if (mutation === 'account') h.ctx.user = {id: 'other'};
    if (mutation === 'client') h.ctx.client = {other: true};
    if (mutation === 'run') h.ctx.state = {...localRun(), localId: 'local-B'};
    if (mutation === 'source') h.ctx.state.source = 'cloud';
    if (mutation === 'session') h.ctx.state.sessionId = RUN_B;
    const current = h.ctx.state, before = clone(current);
    answer.resolve({data: CREATED}); await pending;
    assert.equal(h.ctx.state, current); assert.deepEqual(clone(current), before); assert.equal(h.saves.length, 0);
  });
});

test('join stops at each asynchronous boundary after its identity or source changes', async t => {
  const cases = [
    ['session', h => {h.ctx.user = {id: 'other'};}, {data: {name: 'Target', owner_id: 'owner'}}, 'items'],
    ['items', h => {h.ctx.client = {other: true};}, [{drug: item()}], 'startSync'],
    ['counts', h => {h.ctx.state.sessionId = RUN_A;}, [], 'startSync'],
  ];
  for (const [stage, mutate, result, forbidden] of cases) await t.test(stage, async () => {
    const h = harness(), read = deferred(); h.queue(stage, read.promise);
    const pending = h.ctx.joinCloudById(RUN_B); await tick();
    mutate(h); const current = h.ctx.state; read.resolve(result);
    assert.equal(await pending, false); assert.equal(h.ctx.state, current);
    assert.equal(h.stages(forbidden).length, 0); assert.equal(h.saves.length, 0);
  });
});

test('rename, local count and catalog changes while joining preserve current work', async t => {
  for (const mutation of ['name', 'counts', 'items']) await t.test(mutation, async () => {
    const h = harness(), read = deferred(), run = h.ctx.state; h.queue('items', read.promise);
    const pending = h.ctx.joinCloudById(RUN_B); await tick();
    if (mutation === 'name') run.name = 'New name';
    if (mutation === 'counts') run.counts['drug-A'] = {values: [7]};
    if (mutation === 'items') run.items = [{...item(), id: 'drug-B'}];
    read.resolve([{drug: item()}]); assert.equal(await pending, false);
    assert.equal(h.ctx.state, run); assert.equal(h.stages('counts').length, 1);
    assert.equal(h.stages('session').length, 1, 'No final check or publish after the source changed');
    assert.equal(h.stages('startSync').length, 0);
    assert.match(h.ctx.$('cloudState').textContent, /vừa thay đổi/);
  });
});

test('unauthorized join cannot discard a draft or revoke the different run currently open', async () => {
  const h = harness(); h.ctx.state = {...localRun(), source: 'cloud', sessionId: RUN_A};
  const run = h.ctx.state; h.ctx.countDraftEdited = true; h.ctx.recoveredDraft = {itemId: 'drug-A'};
  h.queue('session', {error: {code: '42501', message: 'denied'}});
  assert.equal(await h.ctx.joinCloudById(RUN_B), false);
  assert.equal(h.ctx.state, run); assert.equal(h.ctx.countDraftEdited, true);
  assert.equal(h.draftPrompts, 0); assert.equal(h.recoveryPrompts, 0); assert.equal(h.clears, 0);
});

test('manual join asks about a draft only after all target reads succeed', async () => {
  const h = harness(); h.ctx.countDraftEdited = true; h.approveDraft = false;
  const run = h.ctx.state; assert.equal(await h.ctx.joinCloudById(RUN_B), false);
  assert.equal(h.stages('counts').length, 1); assert.equal(h.draftPrompts, 1);
  assert.equal(h.ctx.state, run); assert.equal(h.ctx.countDraftEdited, true);
  h.approveDraft = true; assert.equal(await h.ctx.joinCloudById(RUN_B), true);
  assert.equal(h.ctx.state.sessionId, RUN_B); assert.equal(h.ctx.countDraftEdited, false);
  assert.equal(h.stages('connection').at(-1).phase, 'ready');
});

test('join rejects mixed pack revisions before asking to discard any draft', async () => {
  const h = harness(), run = h.ctx.state;
  h.ctx.countDraftEdited = true; h.ctx.recoveredDraft = {itemId: 'drug-A'};
  const metadata = {name: 'Target', owner_id: 'owner', closed_at: null};
  h.queue('session', {data: {...metadata, pack_revision: RUN_A}});
  h.queue('session', {data: {...metadata, pack_revision: RUN_B}});
  h.queue('counts', [{item_id: 'drug-A', values: [2], actual: 200}]);
  assert.equal(await h.ctx.joinCloudById(RUN_B), false);
  assert.equal(h.ctx.state, run); assert.equal(h.ctx.countDraftEdited, true);
  assert.equal(h.ctx.recoveredDraft.itemId, 'drug-A');
  assert.equal(h.draftPrompts, 0); assert.equal(h.recoveryPrompts, 0); assert.equal(h.saves.length, 0);
  assert.deepEqual(h.calls.map(call => call.stage), ['session', 'items', 'counts', 'session']);
  assert.match(h.ctx.$('cloudState').textContent, /bấm mở đợt chung lại/);
});

test('join accepts a stable pack revision and uses the latest verified metadata', async () => {
  const h = harness(), metadata = {name: 'Old title', owner_id: 'owner', pack_revision: RUN_A, closed_at: null};
  h.queue('session', {data: metadata});
  h.queue('session', {data: {...metadata, name: 'Current title', closed_at: '2026-12-05T09:00:00Z'}});
  assert.equal(await h.ctx.joinCloudById(RUN_B), true);
  assert.equal(h.ctx.state.name, 'Current title'); assert.equal(h.ctx.state.packRevision, RUN_A);
  assert.equal(h.ctx.state.closedAt, '2026-12-05T09:00:00Z'); assert.equal(h.stages('session').length, 2);
});

test('the final metadata check cannot adopt a run after the account changes', async () => {
  const h = harness(), verified = deferred(), run = h.ctx.state;
  const metadata = {name: 'Target', owner_id: 'owner', pack_revision: RUN_A, closed_at: null};
  h.queue('session', {data: metadata}); h.queue('session', verified.promise);
  const pending = h.ctx.joinCloudById(RUN_B); await tick();
  assert.equal(h.stages('session').length, 2);
  h.ctx.user = {id: 'another-account'}; h.ctx.countDraftEdited = true;
  verified.resolve({data: metadata}); assert.equal(await pending, false);
  assert.equal(h.ctx.state, run); assert.equal(h.ctx.countDraftEdited, true);
  assert.equal(h.draftPrompts, 0); assert.equal(h.saves.length, 0);
});

test('automatic join never discards a draft present initially or typed during its reads', async () => {
  const h = harness(); h.ctx.countDraftEdited = true;
  assert.equal(await h.ctx.joinCloudById(RUN_B, true), false); assert.equal(h.stages('session').length, 0);
  h.ctx.countDraftEdited = false; h.ctx.recoveredDraft = {itemId: 'drug-A'};
  assert.equal(await h.ctx.joinCloudById(RUN_B, true), false); assert.equal(h.stages('session').length, 0);
  h.ctx.recoveredDraft = null;
  const read = deferred(), run = h.ctx.state; h.queue('counts', read.promise);
  const pending = h.ctx.joinCloudById(RUN_B, true); await tick(); h.ctx.countDraftEdited = true;
  read.resolve([]); assert.equal(await pending, false);
  assert.equal(h.ctx.state, run); assert.equal(h.draftPrompts, 0); assert.equal(h.confirmations.length, 0);
});

test('an invitation URL is consumed once and a manual selection overrides it', async () => {
  const h = harness(), targets = []; h.ctx.validJoinFromUrl = RUN_A;
  h.ctx.joinCloudById = (id, automatic) => targets.push({id, automatic});
  h.ctx.maybeAutoJoinCloud();
  h.ctx.state = {...localRun(), source: 'cloud', sessionId: RUN_B}; h.ctx.maybeAutoJoinCloud();
  assert.deepEqual(targets.map(target => target.id), [RUN_A, RUN_B]);
  const manual = harness(); manual.ctx.validJoinFromUrl = RUN_A;
  assert.equal(await manual.ctx.joinCloudById(RUN_B), true);
  assert.equal(manual.ctx.maybeAutoJoinCloud.invitationConsumed, true);
  manual.ctx.maybeAutoJoinCloud(); await tick();
  assert.equal(manual.ctx.state.sessionId, RUN_B); assert.equal(manual.stages('session').length, 2);
});

test('automatic restoration does not hide saved local counts without a manual choice', async () => {
  const h = harness(), run = h.ctx.state; run.counts['drug-A'] = {values: [4]};
  assert.equal(await h.ctx.joinCloudById(RUN_B, true), false);
  assert.equal(h.ctx.state, run); assert.equal(h.confirmations.length, 0);
  assert.match(h.ctx.$('cloudState').textContent, /kết quả cục bộ/);
});

test('repeated auth events preserve a single account picker until the identity changes', async () => {
  const h = harness({connected:false});
  await h.ctx.connect();
  const user = h.ctx.user;
  for (const event of ['INITIAL_SESSION','SIGNED_IN','TOKEN_REFRESHED','SIGNED_IN'])
    h.emit(h.ctx.client, event, user);
  await tick();
  assert.equal(h.stages('account').length,1);
  h.emit(h.ctx.client,'SIGNED_OUT',null);
  assert.equal(h.ctx.$('runEmail').textContent,'');
  assert.equal(h.ctx.$('accountLabel').textContent,'Đăng nhập');
  h.emit(h.ctx.client,'SIGNED_IN',{id:'second',email:'second@example.test'});
  await tick();
  assert.equal(h.stages('account').length,2);
  assert.equal(h.ctx.$('runEmail').textContent,'second@example.test');
});

test('closing the picker while a run loads keeps the original inventory and draft', async () => {
  const h = harness(), previous=h.ctx.state, response=deferred();
  h.ctx.countDraftEdited=true;
  h.queue('items',response.promise);
  let open=true;
  const pending=h.ctx.joinCloudById(RUN_B,false,()=>open);
  await tick();
  assert.equal(h.stages('items').length,1);
  open=false;
  response.resolve([{drug:item()}]);
  assert.equal(await pending,false);
  assert.equal(h.ctx.state,previous);
  assert.equal(h.ctx.countDraftEdited,true);
  assert.equal(h.draftPrompts,0);
  assert.equal(h.saves.length,0);
});

test('a new shared run carries the imported balances before inviting guests and retains local data if sharing fails',async()=>{
 for(const success of [true,false]){
  const h=harness(),local=h.ctx.state;
  local.countStock=[{ids:['drug-A'],amount:50}];
  const calls=[];
  h.ctx.client.from=table=>({
   update(value){calls.push([table,clone(value)]);return this},
   eq(field,value){calls.push([field,value]);return this},
   is(field,value){calls.push([field,value]);return this},
   select(field){calls.push(field);return this},
   single(){return success?{data:{count_stock:clone(local.countStock)}}:{error:{code:'42501'}}}
  });
  assert.equal(await h.ctx.createCloudRun(true),success);
  assert.deepEqual(calls,[['inventory_sessions',{count_stock:local.countStock}],['id',CREATED],['closed_at',null],'count_stock']);
  assert.equal(h.ctx.state.source,success?'cloud':'local');
  assert.deepEqual(h.ctx.state.countStock,local.countStock);
  if(!success)assert.equal(h.ctx.state,local);
 }
});
