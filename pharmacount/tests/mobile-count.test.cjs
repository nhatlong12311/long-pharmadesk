'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const dashboard = require('../dashboard.js');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const script = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(match => match[1]).find(Boolean);
function section(start, end) {
  const from = script.indexOf(start), to = script.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, 'Missing count controller: ' + start);
  return script.slice(from, to);
}
const copy = value => JSON.parse(JSON.stringify(value));
const DRAFT_KEY = 'test-count-draft';
const core = section('const safe=', 'function lotLabel(')
  + section('function normalize(s){', 'function field(')
  + section('function drugTitleParts(item){', 'const pageTitles=')
  + section('function localHistoryEntry(', 'function upgradeLocalBlisters(')
  + section('function ownCount(', 'function localCountHistory(')
  + section('let visibleItemIndices=[];', 'function countFromSnapshot(')
  + section('function countFromSnapshot(', 'async function cloudRequest(')
  + section('async function cloudWrite(', 'async function fetchCloudRows(')
  + section("$('confirm').onclick=async()=>", 'function renderReview(')
  + section("$('backToList').onclick=", 'let shelfChartKey');

function classList(initial = []) {
  const names = new Set(initial);
  return {contains: name => names.has(name), add: name => names.add(name), remove: name => names.delete(name),
    toggle(name, active = !names.has(name)) {if (active) names.add(name); else names.delete(name); return active;}};
}
function dom() {
  const elements = new Map(), listeners = {window: {}, document: {}}, ui = {focused: null};
  function element(id = '') {
    const node = {id, value: '', textContent: '', hidden: false, disabled: false, readOnly: false,
      dataset: {}, attributes: {}, children: [], classList: classList(id === 'count' ? ['active'] : []),
      setAttribute(name, value) {this.attributes[name] = String(value);},
      removeAttribute(name) {delete this.attributes[name];},
      focus() {ui.focused = this.id;}, select() {this.selectedText = true;}, scrollIntoView() {},
      replaceChildren() {this.children = []; this._html = '';},
      querySelectorAll(selector) {
        const key = selector === '[data-n]' ? 'n' : selector === '[data-i]' ? 'i' : null;
        return key ? this.children.filter(child => Object.hasOwn(child.dataset, key)) : [];
      },
      querySelector(selector) {
        if (selector === 'input:not(:disabled)') return this.querySelectorAll('[data-n]').find(child => !child.disabled);
        return null;
      }};
    Object.defineProperty(node, 'innerHTML', {get() {return this._html || '';}, set(value) {
      this._html = value;
      if (id !== 'quantityInputs' && id !== 'results') return;
      this.children = [];
      for (const [, tag, contents] of value.matchAll(/<(input|button)\b([^>]*)>/g)) {
        const attrs = Object.fromEntries([...contents.matchAll(/([\w-]+)="([^"]*)"/g)].map(match => [match[1], match[2]]));
        if (!['data-n', 'data-i'].some(name => Object.hasOwn(attrs, name))) continue;
        const child = element(attrs.id || tag + '-' + this.children.length);
        child.attributes = attrs; child.value = attrs.value || '';
        for (const [name, value] of Object.entries(attrs)) if (name.startsWith('data-')) child.dataset[name.slice(5)] = value;
        this.children.push(child);
        if (attrs.id) elements.set(attrs.id, child);
      }
    }});
    return node;
  }
  const $ = id => {if (!elements.has(id)) elements.set(id, element(id)); return elements.get(id);};
  return {$, ui, listeners,
    window: {addEventListener: (name, handler) => {listeners.window[name] = handler;}, matchMedia: () => ({matches: true})},
    document: {body: {classList: classList()}, visibilityState: 'visible',
      addEventListener: (name, handler) => {listeners.document[name] = handler;}}};
}
function sessionStore() {
  const rows = new Map();
  return {rows, getItem: name => rows.get(name) ?? null, setItem: (name, text) => rows.set(name, text), removeItem: name => rows.delete(name)};
}
function run(source = 'local', factor = 10) {
  return {source, localId: 'local-a', sessionId: source === 'cloud' ? 'run-a' : null, name: 'Đợt thử',
    items: ['A', 'B'].map(id => ({id, code: '00' + id, name: 'Thuốc ' + id, unit: 'Viên', stock: null, shelf: id,
      pack: [{name: 'Hộp', factor}, {name: 'Đơn vị lẻ', factor: 1}]})),
    counts: source === 'cloud' ? {B: {actual: factor, values: [1, 0],
      own: {version: '5', values: [1, 0], note: 'Ghi chú đã lưu'}}} : {}};
}
function harness(options = {}) {
  const surface = dom(), session = options.session || sessionStore(), requests = [], alerts = [], commits = [], prompts = [];
  let uuid = options.uuidStart || 0, answer = true, refreshOK = true, refreshes = 0;
  const context = {state: options.state || run(options.source), user: options.user || {id: 'member-a', email: 'tester@example.invalid'},
    selected: 0, draft: {}, draftPack: [], draftNote: '', draftItemId: null, draftScope: '', draftConflict: null,
    recoveredDraft: null, draftVersion: null, draftConfirmed: false, revealed: false, lock: false,
    joiningCloud: false, cloudCountEpoch: 0, pendingCountOperation: null, guestDisplayName: '',
    countConnection: {run: null, phase: 'idle', at: null}, inventoryDashboard: dashboard,
    DRAFT_KEY, sessionStorage: session, navigator: {onLine: true}, ...surface,
    uuidPattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    crypto: {randomUUID: () => '11111111-1111-4111-8111-' + String(++uuid).padStart(12, '0')},
    confirm: message => {prompts.push(message); return answer;}, alert: message => alerts.push(message),
    drugManufacturer: () => '', drugDisplay: item => ({name: item.name, strength: item.strength || '', unit: item.unit}),
    lotLabel: value => value ? 'Lô ' + value : '', cloudRequest: query => query,
    handleCloudAccessError: () => false, save: () => {}, renderStats: () => {}, renderReview: () => {},
    showFinalizeControls: () => context.updateConfirmButton(),
    refreshCloudCounts: async () => {refreshes++; return typeof refreshOK === 'function' ? refreshOK() : refreshOK;},
    commitLocalState: async (candidate, original) => {
      if (options.commitError) throw Error('Dữ liệu đã thay đổi ở tab khác; chưa lưu bản nhập này.');
      commits.push(copy(candidate)); Object.assign(original, candidate);
    },
    fetchCloudCountSnapshot: async () => [],
    client: {rpc: async (method, payload) => {
      requests.push({method, payload: copy(payload)});
      if (options.rpc) return options.rpc(method, payload, requests.length);
      return {data: {status: 'saved', version: '6', snapshot: {item_id: payload.p_item,
        count_values: payload.p_values, actual: payload.p_values[0] * 10 + payload.p_values[1],
        own_values: payload.p_values, own_version: '6', own_note: payload.p_note}}};
    }}};
  context.window.confirm = context.confirm;
  vm.createContext(context);
  vm.runInContext("'use strict';\n" + core, context);
  context.renderCount();
  return {context, session, requests, alerts, commits, prompts, ...surface,
    answer(value) {answer = value;}, refresh(value) {refreshOK = value;},
    get refreshes() {return refreshes;}, dirty: () => vm.runInContext('countDraftEdited', context),
    input(index, value) {const control = surface.$('qty-' + index); control.value = String(value); control.oninput();},
    note(value) {surface.$('note').value = value; surface.$('note').oninput();}};
}
function enter(view, index = 1) {
  view.context.selectItem(index);
  view.input(0, 2); view.input(1, -3); view.note('Đếm lại · giữ số âm');
}

test('recovery resumes another drug with signed values, note, original version and the same uncertain operation ID', async () => {
  const first = harness({source: 'cloud', rpc: async () => {throw Error('Mất kết nối');}});
  enter(first);
  await assert.rejects(first.context.cloudWrite(first.context.state.items[1],
    {values: [2, -3], note: first.$('note').value, pack: first.context.draftPack}, '5'), /Mất kết nối/);
  const stored = JSON.parse(first.session.getItem(DRAFT_KEY)), operation = stored.operation.id;
  assert.equal(first.context.state.counts.B.actual, 10, 'An uncertain request must not pretend to be saved');
  assert.equal(stored.items, undefined, 'Draft storage contains no full cloud catalog');

  const next = harness({source: 'cloud', session: first.session, uuidStart: 100});
  assert.equal(next.context.selected, 0);
  assert.equal(next.$('draftRecovery').hidden, false);
  assert.equal(next.$('confirm').disabled, true);
  next.$('restoreDraft').onclick();
  assert.equal(next.context.state.items[next.context.selected].id, 'B');
  assert.equal(next.$('actual').textContent, '17 Viên');
  assert.equal(next.$('note').value, 'Đếm lại · giữ số âm');
  assert.equal(next.context.state.counts.B.actual, 10);
  await next.$('confirm').onclick();
  assert.equal(next.requests.length, 1);
  assert.deepEqual(next.requests[0].payload.p_values, [2, -3]);
  assert.equal(next.requests[0].payload.p_note, 'Đếm lại · giữ số âm');
  assert.equal(next.requests[0].payload.p_expected, '5');
  assert.equal(next.requests[0].payload.p_operation, operation);
  assert.equal(next.context.state.counts.B.actual, 17);
  assert.equal(next.session.getItem(DRAFT_KEY), null);
  assert.equal(next.dirty(), false);
});

test('recovery ignores another run or account and rejects malformed or missing-item drafts', async t => {
  const first = harness({source: 'cloud'}); enter(first);
  const original = first.session.getItem(DRAFT_KEY);
  const scenarios = [
    ['another run', null, state => {state.sessionId = 'run-b';}],
    ['another account', null, null, {id: 'member-b'}],
    ['missing item', value => {value.itemId = 'missing';}],
    ['invalid pack', value => {value.pack[0].factor = 0;}],
    ['missing quantity', value => {value.values.pop();}],
    ['wrong note type', value => {value.note = {};}],
    ['broken JSON', 'broken']
  ];
  for (const [name, change, changeRun, user] of scenarios) await t.test(name, () => {
    const session = sessionStore(), data = JSON.parse(original), state = run('cloud');
    if (typeof change === 'function') change(data);
    if (changeRun) changeRun(state);
    session.setItem(DRAFT_KEY, change === 'broken' ? '{' : JSON.stringify(data));
    const view = harness({session, state, user});
    assert.equal(view.context.readRememberedDraft(), null);
    assert.equal(view.$('draftRecovery').hidden, true);
    assert.equal(view.context.selected, 0);
    assert.notEqual(view.$('note').value, 'Đếm lại · giữ số âm');
    assert.equal(view.requests.length, 0);
  });
});

test('a recovered old packaging draft keeps its original amount and cannot save until explicitly reloaded', async () => {
  const first = harness({source: 'cloud'}); enter(first);
  const view = harness({session: first.session, state: run('cloud', 20)});
  view.$('restoreDraft').onclick();
  assert.equal(view.$('actual').textContent, '17 Viên');
  assert.equal(view.context.state.items[1].pack[0].factor, 20);
  assert.equal(view.$('confirm').disabled, true);
  await view.$('confirm').onclick();
  assert.equal(view.requests.length, 0);
  const before = view.session.getItem(DRAFT_KEY);
  view.answer(false);
  await view.$('reloadCount').onclick();
  assert.equal(view.session.getItem(DRAFT_KEY), before);
  assert.equal(view.$('actual').textContent, '17 Viên');
  view.answer(true);
  await view.$('reloadCount').onclick();
  assert.equal(view.$('actual').textContent, '20 Viên');
  assert.equal(view.context.draftPack[0].factor, 20);
  assert.equal(view.$('countConflict').hidden, true);
  view.input(0, 2); view.input(1, -3);
  assert.equal(view.$('actual').textContent, '37 Viên');
  assert.equal(view.$('confirm').disabled, false);
});

test('a failed refresh during explicit reload retains the unsaved draft and its recovery record', async () => {
  const first = harness({source: 'cloud'}); enter(first);
  const view = harness({session: first.session, state: run('cloud', 20)});
  view.$('restoreDraft').onclick(); view.refresh(false);
  const before = view.session.getItem(DRAFT_KEY);
  await view.$('reloadCount').onclick();
  assert.equal(view.refreshes, 1);
  assert.equal(view.session.getItem(DRAFT_KEY), before);
  assert.equal(view.dirty(), true);
  assert.equal(view.$('actual').textContent, '17 Viên');
  assert.equal(view.$('note').value, 'Đếm lại · giữ số âm');
  assert.equal(view.context.state.counts.B.actual, 20);
});

test('typing while a reload is pending is preserved when the refresh finishes', async () => {
  const first = harness({source: 'cloud'}); enter(first);
  const view = harness({session: first.session, state: run('cloud', 20)});
  view.$('restoreDraft').onclick();
  let release;
  view.refresh(() => new Promise(resolve => {release = resolve;}));
  const pending = view.$('reloadCount').onclick();
  assert.equal(view.refreshes, 1);
  view.input(0, 3); view.note('Sửa tiếp trong lúc chờ');
  release(true); await pending;
  assert.equal(view.$('actual').textContent, '27 Viên');
  assert.equal(view.$('note').value, 'Sửa tiếp trong lúc chờ');
  assert.equal(view.dirty(), true);
  const kept = JSON.parse(view.session.getItem(DRAFT_KEY));
  assert.deepEqual(kept.values, ['3', '-3']);
  assert.equal(kept.note, 'Sửa tiếp trong lúc chờ');
  assert.equal(kept.pack[0].factor, 10);
});

test('same-identity conflict keeps typed fields until the user explicitly chooses to replace the newer result', async () => {
  const view = harness({source: 'cloud', rpc: async (_method, payload, number) => number === 1
    ? {data: {status: 'conflict', snapshot: {item_id: 'B', actual: 34, count_values: [3, 4],
      own_values: [3, 4], own_version: '6', own_note: 'Máy khác'}}}
    : {data: {status: 'saved', version: '7', snapshot: {item_id: 'B', actual: 17, count_values: payload.p_values,
      own_values: payload.p_values, own_version: '7', own_note: payload.p_note}}}});
  enter(view);
  await view.$('confirm').onclick();
  assert.equal(view.context.state.counts.B.actual, 34);
  assert.equal(view.$('actual').textContent, '17 Viên');
  assert.equal(view.$('note').value, 'Đếm lại · giữ số âm');
  assert.equal(view.context.draftVersion, '5');
  assert.equal(view.$('confirm').disabled, true);
  assert.equal(view.$('keepCountDraft').hidden, false);
  view.$('keepCountDraft').onclick();
  assert.equal(view.$('actual').textContent, '17 Viên');
  assert.equal(view.$('confirm').disabled, false);
  await view.$('confirm').onclick();
  assert.equal(view.requests[1].payload.p_expected, '6');
  assert.deepEqual(view.requests[1].payload.p_values, [2, -3]);
  assert.notEqual(view.requests[1].payload.p_operation, view.requests[0].payload.p_operation);
  assert.equal(view.context.state.counts.B.actual, 17);
  assert.equal(view.session.getItem(DRAFT_KEY), null);
});

test('back to list and rendering preserve dirty input, while canceling another item selection does not switch', () => {
  const view = harness(); enter(view, 0);
  view.context.focusCountQuantity();
  assert.equal(view.$('count').dataset.mobileView, 'editor');
  const before = view.session.getItem(DRAFT_KEY);
  view.$('backToList').onclick(); view.context.renderCount();
  assert.equal(view.$('count').dataset.mobileView, 'list');
  assert.equal(view.context.openCountItem(0), true);
  assert.equal(view.$('actual').textContent, '17 Viên');
  assert.equal(view.$('note').value, 'Đếm lại · giữ số âm');
  view.answer(false);
  assert.equal(view.context.openCountItem(1), false);
  assert.equal(view.context.selected, 0);
  assert.equal(view.dirty(), true);
  assert.equal(view.session.getItem(DRAFT_KEY), before);
  assert.deepEqual(view.context.state.counts, {});
  view.answer(true);
  assert.equal(view.context.openCountItem(1), true);
  assert.equal(view.context.selected, 1);
  assert.equal(view.$('actual').textContent, '0 Viên');
  assert.equal(view.session.getItem(DRAFT_KEY), null);
});

test('numeric keyboard fields, direct signed entry and Enter navigation save an exact signed total and reject fractions', async () => {
  const view = harness();
  assert.doesNotMatch(view.$('quantityInputs').innerHTML, /data-sign/);
  assert.equal(view.$('qty-0').attributes.inputmode, 'numeric');
  view.input(0, 2); view.input(1, -3); view.note('Đã trừ ba viên');
  assert.equal(view.$('actual').textContent, '17 Viên');
  view.$('qty-0').onkeydown({key: 'Enter', preventDefault() {}});
  assert.equal(view.ui.focused, 'qty-1');
  view.$('qty-1').onkeydown({key: 'Enter', preventDefault() {}});
  assert.equal(view.ui.focused, 'confirm');
  await view.$('confirm').onclick();
  assert.equal(view.commits.length, 1);
  assert.deepEqual(view.commits[0].counts.A.values, [2, -3]);
  assert.equal(view.commits[0].counts.A.actual, 17);
  assert.equal(view.commits[0].counts.A.note, 'Đã trừ ba viên');
  assert.equal(view.commits[0].counts.A.history[0].actual, 17);
  assert.equal(view.session.getItem(DRAFT_KEY), null);
  view.input(1, '1.5');
  await view.$('confirm').onclick();
  assert.equal(view.commits.length, 1);
  assert.equal(view.context.state.counts.A.actual, 17);
  assert.equal(view.$('qty-1').value, '1.5');
  assert.match(view.alerts.at(-1), /số nguyên/);
});

test('a rejected local commit keeps the typed numbers and recovery record without reporting a saved count', async () => {
  const view = harness({commitError: true}); enter(view, 0);
  await view.$('confirm').onclick();
  assert.equal(view.commits.length, 0);
  assert.deepEqual(view.context.state.counts, {});
  assert.equal(view.$('actual').textContent, '17 Viên');
  assert.equal(view.$('note').value, 'Đếm lại · giữ số âm');
  assert.equal(view.dirty(), true);
  assert.equal(view.$('confirm').disabled, false);
  assert.match(view.$('saveState').textContent, /Chưa xác nhận/);
  const kept = JSON.parse(view.session.getItem(DRAFT_KEY));
  assert.deepEqual(kept.values, ['2', '-3']);
  assert.equal(kept.note, 'Đếm lại · giữ số âm');
});


test('editor emphasizes the drug name separately, preserves details and escapes imported text', () => {
  const state = run();
  state.items[0].name = 'Thuốc <A>';
  state.items[0].strength = '100mg';
  const view = harness({state});
  assert.equal(view.context.drugTitle(state.items[0]), 'Thuốc <A> · 100mg · Viên');
  assert.equal(view.$('drugTitle').innerHTML, '<span class="drug-name">Thuốc &lt;A&gt;</span> <span class="drug-details">100mg · Viên</span>');
  state.items[0].name = 'Thuốc A 100mg';
  view.context.renderEditor();
  assert.equal(view.$('drugTitle').innerHTML, '<span class="drug-name">Thuốc A 100mg</span> <span class="drug-details">Viên</span>');
});
