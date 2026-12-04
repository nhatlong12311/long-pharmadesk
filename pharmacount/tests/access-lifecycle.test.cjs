'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const start = html.indexOf('let teamMembersRequest=0,teamInviteRequest=0;');
const end = html.indexOf('const joinFromUrl=', start);
assert.ok(start >= 0 && end > start, 'Missing team access controller');
const controller = html.slice(start, end);

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {resolve = yes; reject = no;});
  return {promise, resolve, reject};
}

function element() {
  return {
    value: '', disabled: false, dataset: {}, buttons: [], _html: '', _text: '',
    set textContent(value) {this._text = value; this._html = ''; this.buttons = [];},
    get textContent() {return this._text;},
    set innerHTML(value) {
      this._html = value; this._text = '';
      this.buttons = Array.from(value.matchAll(/data-remove-member="(\d+)"/g), match => {
        const button = element(); button.dataset.removeMember = match[1]; return button;
      });
    },
    get innerHTML() {return this._html;},
    querySelectorAll() {return this.buttons;},
  };
}

function harness() {
  const elements = new Map(), calls = [], responses = new Map(), alerts = [], confirmations = [];
  const client = {from(table) {
    const call = {table, action: 'read', filters: []};
    const query = {
      select(columns) {call.columns = columns; return this;},
      order(column) {call.order = column; return this;},
      single() {call.single = true; return this;},
      delete() {call.action = 'delete'; return this;},
      insert(payload) {call.action = 'insert'; call.payload = JSON.parse(JSON.stringify(payload)); return this;},
      eq(column, value) {call.filters.push([column, value]); return this;},
      then(yes, no) {
        calls.push(call);
        const key = table + ':' + call.action, queue = responses.get(key);
        if (!queue?.length) return Promise.reject(new Error('Unexpected request: ' + key)).then(yes, no);
        return Promise.resolve(queue.shift()).then(yes, no);
      },
    };
    return query;
  }};
  const ctx = {
    client, user: {id: 'owner'}, state: {source: 'cloud', sessionId: 'run-A', ownerId: 'owner', counts: {}},
    $: id => {if (!elements.has(id)) elements.set(id, element()); return elements.get(id);},
    safe: value => String(value ?? ''), alert: message => alerts.push(message), cloudRequest: query => Promise.resolve(query),
    confirm: message => {confirmations.push(message); return true;},
  };
  vm.createContext(ctx); vm.runInContext(controller, ctx);
  const queue = (table, action, response) => {
    const key = table + ':' + action;
    if (!responses.has(key)) responses.set(key, []);
    responses.get(key).push(response);
  };
  const members = (emails, response) => {
    queue('inventory_members', 'read', response ?? {data: emails.map(email => ({email})), error: null});
    queue('inventory_sessions', 'read', {data: {owner_id: 'owner'}, error: null});
  };
  const move = (id = 'run-B') => {ctx.state = {source: 'cloud', sessionId: id, ownerId: 'owner', counts: {}};};
  return {ctx, queue, members, move, calls, alerts, confirmations};
}

test('an older run member list cannot replace a newly opened run', async () => {
  const h = harness(), old = deferred();
  h.members([], old.promise);
  const pending = h.ctx.loadTeamMembers();
  h.move(); h.members(['b@example.test']); await h.ctx.loadTeamMembers();
  old.resolve({data: [{email: 'a@example.test'}], error: null}); await pending;
  assert.match(h.ctx.$('membersList').innerHTML, /b@example\.test/);
  assert.doesNotMatch(h.ctx.$('membersList').innerHTML, /a@example\.test/);
  assert.deepEqual(h.calls.map(call => call.filters[0][1]), ['run-A', 'run-A', 'run-B', 'run-B']);
});

test('two member refreshes in the same run keep only the newer result', async () => {
  const h = harness(), old = deferred();
  h.members([], old.promise); const pending = h.ctx.loadTeamMembers();
  h.members(['new@example.test']); await h.ctx.loadTeamMembers();
  old.resolve({data: [{email: 'old@example.test'}]}); await pending;
  assert.match(h.ctx.$('membersList').innerHTML, /new@example\.test/);
  assert.doesNotMatch(h.ctx.$('membersList').innerHTML, /old@example\.test/);
});

test('late member responses are ignored after identity, client, source or session changes', async t => {
  const mutations = {
    'sign out': ctx => {ctx.user = null;},
    'switch account': ctx => {ctx.user = {id: 'different-owner'};},
    'replace client': ctx => {ctx.client = {};},
    'change source': ctx => {ctx.state.source = 'local';},
    'change session on the same object': ctx => {ctx.state.sessionId = 'run-B';},
  };
  for (const [name, mutate] of Object.entries(mutations)) await t.test(name, async () => {
    const h = harness(), read = deferred();
    h.members([], read.promise); const pending = h.ctx.loadTeamMembers();
    mutate(h.ctx); h.ctx.$('membersList').textContent = 'Current screen';
    read.resolve({data: [{email: 'old@example.test'}]});
    await assert.doesNotReject(pending);
    assert.equal(h.ctx.$('membersList').textContent, 'Current screen');
    assert.deepEqual(h.alerts, []);
  });
});

test('stale remove controls and a context change during confirmation cannot revoke access', async () => {
  const h = harness(); h.members(['member@example.test']); await h.ctx.loadTeamMembers();
  const button = h.ctx.$('membersList').buttons[0];
  h.move(); await button.onclick();
  assert.equal(h.calls.filter(call => call.action === 'delete').length, 0);
  assert.equal(h.confirmations.length, 0);
  h.members(['member@example.test']); await h.ctx.loadTeamMembers();
  const current = h.ctx.$('membersList').buttons[0];
  h.ctx.confirm = () => {h.move('run-C'); return true;};
  await current.onclick();
  assert.equal(h.calls.filter(call => call.action === 'delete').length, 0);
});

test('an in-flight revocation uses the captured run and stays silent after switching runs', async () => {
  const h = harness(), removal = deferred();
  h.members(['member@example.test']); await h.ctx.loadTeamMembers();
  h.queue('inventory_members', 'delete', removal.promise);
  const button = h.ctx.$('membersList').buttons[0], pending = button.onclick();
  h.move(); h.ctx.$('membersList').textContent = 'Run B members';
  removal.resolve({error: null}); await pending;
  const deletes = h.calls.filter(call => call.action === 'delete');
  assert.equal(deletes.length, 1);
  assert.deepEqual(deletes[0].filters, [['session_id', 'run-A'], ['email', 'member@example.test']]);
  assert.equal(h.calls.length, 3, 'No stale reload should read the newly opened run');
  assert.equal(h.ctx.$('membersList').textContent, 'Run B members');
  assert.deepEqual(h.alerts, []);
  assert.equal(button.disabled, false);
});

test('successful revocation refreshes its run even if a list refresh occurred during the write', async () => {
  const h = harness(), removal = deferred();
  h.members(['member@example.test']); await h.ctx.loadTeamMembers();
  h.queue('inventory_members', 'delete', removal.promise);
  const pending = h.ctx.$('membersList').buttons[0].onclick();
  h.members(['member@example.test']); await h.ctx.loadTeamMembers();
  h.members([]); removal.resolve({error: null}); await pending;
  assert.equal(h.ctx.$('membersList').textContent, '');
  assert.equal(h.ctx.$('membersList').innerHTML, 'Chưa mời thành viên nào.');
  assert.match(h.alerts[0], /Đã thu hồi quyền của member@example\.test/);
  assert.ok(h.calls.every(call => call.filters[0]?.[1] === 'run-A'));
});

test('read and revoke failures are handled, and a failed revoke releases its control', async () => {
  const h = harness(), read = deferred();
  h.members([], read.promise); const reading = h.ctx.loadTeamMembers();
  read.reject(new Error('network read failed')); await reading;
  assert.match(h.ctx.$('membersList').textContent, /network read failed/);
  h.members(['member@example.test']); await h.ctx.loadTeamMembers();
  const removal = deferred(); h.queue('inventory_members', 'delete', removal.promise);
  const button = h.ctx.$('membersList').buttons[0], removing = button.onclick();
  removal.reject(new Error('network delete failed')); await removing;
  assert.equal(button.disabled, false);
  assert.match(h.alerts[0], /Không thu hồi được quyền: network delete failed/);
  assert.equal(h.alerts.length, 1);
});

test('an invite acknowledgement cannot report or reload after switching runs or signing out', async t => {
  for (const name of ['switch run', 'sign out', 'change session ID']) await t.test(name, async () => {
    const h = harness(), invite = deferred();
    h.ctx.$('inviteEmail').value = ' Member@Example.Test ';
    h.queue('inventory_members', 'insert', invite.promise);
    const pending = h.ctx.$('invite').onclick();
    if (name === 'switch run') h.move();
    else if (name === 'sign out') h.ctx.user = null;
    else h.ctx.state.sessionId = 'run-B';
    invite.resolve({error: null}); await pending;
    assert.deepEqual(h.calls[0].payload, {session_id: 'run-A', email: 'member@example.test'});
    assert.equal(h.calls.length, 1);
    assert.deepEqual(h.alerts, []);
    assert.equal(h.ctx.$('invite').disabled, false);
  });
});

test('a current successful invite refreshes only its own run and releases its button', async () => {
  const h = harness(); h.ctx.$('inviteEmail').value = ' Member@Example.Test ';
  h.queue('inventory_members', 'insert', {error: null});
  h.members(['member@example.test']); await h.ctx.$('invite').onclick();
  assert.deepEqual(h.calls[0].payload, {session_id: 'run-A', email: 'member@example.test'});
  assert.match(h.ctx.$('membersList').innerHTML, /member@example\.test/);
  assert.match(h.alerts[0], /Đã cấp quyền cho member@example\.test/);
  assert.equal(h.ctx.$('invite').disabled, false);
});

test('failed invites release controls while non-owners cannot send invites', async () => {
  const h = harness(), invite = deferred(); h.ctx.$('inviteEmail').value = 'member@example.test';
  h.queue('inventory_members', 'insert', invite.promise);
  const pending = h.ctx.$('invite').onclick();
  invite.reject(new Error('network insert failed')); await pending;
  assert.match(h.alerts[0], /Không mời được thành viên: network insert failed/);
  assert.equal(h.ctx.$('invite').disabled, false);
  h.ctx.user = {id: 'other'}; await h.ctx.$('invite').onclick();
  assert.equal(h.calls.length, 1);
  assert.match(h.alerts[1], /Chỉ chủ đợt/);
});
