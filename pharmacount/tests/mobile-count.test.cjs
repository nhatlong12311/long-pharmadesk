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
  + section('function localHistoryEntry(', 'function upgradeLocalBlisters(')
  + section('function packLabel(', 'function remapQuantities(')
  + section('function ownCount(', 'function localCountHistory(')
  + section('let visibleItemIndices=[];', 'function countFromSnapshot(')
  + section('function countFromSnapshot(', 'async function cloudRequest(')
  + section('async function cloudWrite(', 'async function fetchCloudRows(')
  + section("$('confirm').onclick=async()=>", 'function renderReview(');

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
      open: false, showModal() {this.open = true;}, close() {this.open = false; this.onclose?.();},
      focus() {ui.focused = this.id;}, select() {this.selectedText = true;}, scrollIntoView() {},
      replaceChildren() {this.children = []; this._html = '';},
      querySelectorAll(selector) {
        const key = selector === '[data-n]' ? 'n' : selector === '[data-i]' ? 'i' : null;
        return key ? this.children.filter(child => Object.hasOwn(child.dataset, key)) : [];
      },
      querySelector(selector) {
        if (selector === 'input:not(:disabled)') return this.querySelectorAll('[data-n]').find(child => !child.disabled);
        const index = selector.match(/^\[data-i="(\d+)"\]$/)?.[1];
        return this.querySelectorAll('[data-i]').find(child => child.dataset.i === index);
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
    setTimeout() {}, clearTimeout() {},
    DRAFT_KEY, sessionStorage: session, navigator: {onLine: true}, ...surface,
    uuidPattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    crypto: {randomUUID: () => '11111111-1111-4111-8111-' + String(++uuid).padStart(12, '0')},
    confirm: message => {prompts.push(message); return answer;}, alert: message => alerts.push(message),
    drugTitle: item => item.name, drugManufacturer: () => '', drugDisplay: item => ({name: item.name, unit: item.unit}),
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
    input(index, value) {const control = surface.$('qty-' + index); control.value = String(value); control.oninput();}};
}
function enter(view, index = 1) {
  view.context.selectItem(index);
  view.input(0, 2); view.input(1, -3);
}

test('recovery resumes another drug with signed values, note, original version and the same uncertain operation ID', async () => {
  const first = harness({source: 'cloud', rpc: async () => {throw Error('Mất kết nối');}});
  enter(first);
  await assert.rejects(first.context.cloudWrite(first.context.state.items[1],
    {values: [2, -3], note: first.context.draftNote, pack: first.context.draftPack}, '5'), /Mất kết nối/);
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
  assert.equal(next.context.draftNote, 'Ghi chú đã lưu');
  assert.equal(next.context.state.counts.B.actual, 10);
  await next.$('confirm').onclick();
  assert.equal(next.requests.length, 1);
  assert.deepEqual(next.requests[0].payload.p_values, [2, -3]);
  assert.equal(next.requests[0].payload.p_note, 'Ghi chú đã lưu');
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
    assert.notEqual(view.context.draftNote, 'Ghi chú đã lưu');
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
  assert.equal(view.context.draftNote, 'Ghi chú đã lưu');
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
  view.input(0, 3);
  release(true); await pending;
  assert.equal(view.$('actual').textContent, '27 Viên');
  assert.equal(view.context.draftNote, 'Ghi chú đã lưu');
  assert.equal(view.dirty(), true);
  const kept = JSON.parse(view.session.getItem(DRAFT_KEY));
  assert.deepEqual(kept.values, ['3', '-3']);
  assert.equal(kept.note, 'Ghi chú đã lưu');
  assert.equal(kept.pack[0].factor, 10);
});

test('same-identity conflict keeps typed fields until the user explicitly chooses to replace the newer result', async () => {
  const view = harness({source: 'cloud', rpc: async (_method, payload, number) => number === 1
    ? {data: {status: 'conflict', snapshot: {item_id: 'B', actual: 34, count_values: [3, 4],
      own_values: [3, 4], own_version: '6', own_note: 'Máy khác'}}}
    : {data: {status: 'saved', version: '7', snapshot: {item_id: 'B', actual: 17, count_values: payload.p_values,
      own_values: payload.p_values, own_version: '7', own_note: payload.p_note}}}});
  enter(view);
  view.$('results').children[1].onclick();
  await view.$('confirm').onclick();
  assert.equal(view.$('editor').open, true);
  assert.equal(view.context.state.counts.B.actual, 34);
  assert.equal(view.$('actual').textContent, '17 Viên');
  assert.equal(view.context.draftNote, 'Ghi chú đã lưu');
  assert.equal(view.context.draftVersion, '5');
  assert.equal(view.$('confirm').disabled, true);
  assert.equal(view.$('keepCountDraft').hidden, false);
  view.$('keepCountDraft').onclick();
  assert.equal(view.$('actual').textContent, '17 Viên');
  assert.equal(view.$('confirm').disabled, false);
  await view.$('confirm').onclick();
  assert.equal(view.$('editor').open, false);
  assert.match(view.$('countSaved').textContent, /17 Viên trên máy chủ/);
  assert.equal(view.requests[1].payload.p_expected, '6');
  assert.deepEqual(view.requests[1].payload.p_values, [2, -3]);
  assert.notEqual(view.requests[1].payload.p_operation, view.requests[0].payload.p_operation);
  assert.equal(view.context.state.counts.B.actual, 17);
  assert.equal(view.session.getItem(DRAFT_KEY), null);
});

test('back to list and rendering preserve dirty input, while canceling another item selection does not switch', () => {
  const view = harness(); enter(view, 0);
  assert.equal(view.$('editor').open, false);
  view.$('results').children[0].onclick();
  assert.equal(view.$('editor').open, true);
  assert.equal(view.ui.focused, 'qty-0');
  const before = view.session.getItem(DRAFT_KEY);
  view.$('closeCount').onclick(); view.context.renderCount();
  assert.equal(view.$('editor').open, false);
  assert.equal(view.ui.focused, 'button-0');
  assert.equal(view.context.openCountItem(0), true);
  assert.equal(view.$('actual').textContent, '17 Viên');
  assert.equal(view.context.draftNote, '');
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
  assert.doesNotMatch(view.$('quantityInputs').innerHTML, /data-sign|quantity-sign/);
  assert.equal(view.$('qty-0').attributes.inputmode, 'numeric');
  view.input(0, 2); view.input(1, -3);
  assert.equal(view.$('actual').textContent, '17 Viên');
  view.$('qty-0').onkeydown({key: 'Enter', preventDefault() {}});
  assert.equal(view.ui.focused, 'qty-1');
  view.$('qty-1').onkeydown({key: 'Enter', preventDefault() {}});
  assert.equal(view.ui.focused, 'confirm');
  await view.$('confirm').onclick();
  assert.equal(view.commits.length, 1);
  assert.deepEqual(view.commits[0].counts.A.values, [2, -3]);
  assert.equal(view.commits[0].counts.A.actual, 17);
  assert.equal(view.commits[0].counts.A.note, '');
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
  view.$('results').children[0].onclick();
  await view.$('confirm').onclick();
  assert.equal(view.$('editor').open, true);
  assert.equal(view.$('countSaved').textContent, '');
  assert.equal(view.commits.length, 0);
  assert.deepEqual(view.context.state.counts, {});
  assert.equal(view.$('actual').textContent, '17 Viên');
  assert.equal(view.context.draftNote, '');
  assert.equal(view.dirty(), true);
  assert.equal(view.$('confirm').disabled, false);
  assert.match(view.$('saveState').textContent, /Chưa xác nhận/);
  const kept = JSON.parse(view.session.getItem(DRAFT_KEY));
  assert.deepEqual(kept.values, ['2', '-3']);
  assert.equal(kept.note, '');
});

test('recovery detects a newer local count for the same item after another tab saved', async () => {
  const first = harness();
  first.input(1, 37);
  const changed = run();
  changed.counts.A = {values: [5, 2], actual: 52, checkedAt: '2026-12-10T03:00:00Z'};
  const next = harness({state: changed, session: first.session});
  next.$('restoreDraft').onclick();
  assert.equal(next.$('actual').textContent, '37 Viên');
  assert.equal(next.$('countConflict').hidden, false);
  assert.match(next.$('countConflictText').textContent, /52 Viên/);
  assert.equal(next.$('confirm').disabled, true);
  await next.$('confirm').onclick();
  assert.equal(next.commits.length, 0);
  assert.equal(changed.counts.A.actual, 52);
  await next.$('reloadCount').onclick();
  assert.equal(next.$('actual').textContent, '52 Viên');
  assert.equal(next.session.getItem(DRAFT_KEY), null);
});

test('local recovery compares the saved item revision, including zero, and allows an explicit replacement', async () => {
  const first = harness();
  first.input(1, 0);
  await first.$('confirm').onclick();
  first.input(1, 3);
  const saved = copy(first.context.state);
  saved.counts.B = {values: [0, 8], actual: 8};
  const next = harness({state: saved, session: first.session});
  next.$('restoreDraft').onclick();
  assert.equal(next.$('countConflict').hidden, true);
  assert.equal(next.$('confirm').disabled, false);
  saved.counts.A = {values: [0, 4], actual: 4, checkedAt: '2026-12-11T08:00:00Z'};
  const last = harness({state: saved, session: first.session});
  last.$('restoreDraft').onclick();
  assert.equal(last.$('confirm').disabled, true);
  last.$('keepCountDraft').onclick();
  assert.equal(saved.counts.A.actual, 4);
  await last.$('confirm').onclick();
  assert.equal(last.commits.length, 1);
  assert.equal(saved.counts.A.actual, 3);
  assert.deepEqual(Array.from(saved.counts.A.history, entry => entry.actual), [4, 3]);
});

test('the shelf heading tracks the selected group, shelf and original list position', () => {
  const state = run();
  state.items[1].sourceSheet = 'Kho viên';
  const view = harness({state});
  assert.equal(view.$('position').textContent, 'Nhóm A · 1/2');
  view.$('quickSearch').value = 'thuoc b';
  view.context.renderResults();
  view.$('results').children[0].onclick();
  assert.equal(view.$('position').textContent, 'Nhóm Kho viên · B · 2/2');
});

test('the finder keeps filters for the current run and clears them when switching inventories', () => {
  const view = harness();
  view.$('statusFilter').value = 'pending';
  view.$('groupFilter').value = 'B';
  view.$('quickSearch').value = 'thuoc b';
  view.context.renderCount();
  assert.equal(view.$('results').children.length, 1);
  view.context.state = {...run(), localId: 'local-b'};
  view.context.renderCount();
  for (const key of ['quickSearch', 'groupFilter', 'statusFilter']) assert.equal(view.$(key).value, '');
  assert.equal(view.$('results').children.length, 2);
});

test('a finalized cloud run opens the quantity fields read-only', () => {
  const view = harness({state: {...run('cloud'), closedAt: '2026-12-11T08:00:00Z'}});
  view.context.selectItem(1);
  assert.equal(view.$('qty-0').readOnly, true);
  assert.equal(view.$('qty-1').readOnly, true);
  assert.equal(view.$('openCalculator').disabled, true);
  assert.equal(view.$('confirm').disabled, true);
});

test('a calculator cannot apply its result to a different draft or a newly closed run', () => {
  const view = harness({source:'cloud'});
  view.context.inventoryCalculator = require('../calculator.js');
  view.$('results').children[0].onclick();
  view.$('openCalculator').onclick();
  view.context.pressCalculator('7');
  assert.equal(view.$('countCalculator').open, true);
  view.context.selectItem(1);
  assert.equal(view.$('countCalculator').open, false);
  view.$('applyCalculator').onclick();
  assert.equal(view.$('qty-1').value, '0');
  view.$('openCalculator').onclick();
  view.context.pressCalculator('9');
  assert.equal(view.$('countCalculator').open, true);
  view.context.state.closedAt = '2026-12-15T10:00:00Z';
  view.context.updateConfirmButton();
  assert.equal(view.$('countCalculator').open, false);
  assert.equal(view.$('openCalculator').disabled, true);
  assert.equal(view.$('qty-1').value, '0');
});

test('cleared counts recover as zero and save consistently to a shared run', async () => {
  const view=harness({source:'cloud'});
  view.input(0,'  ');
  view.input(1,'-3');
  assert.equal(view.$('actual').textContent,'-3 Viên');
  assert.equal(view.$('qty-0').attributes['aria-invalid'],'false');
  assert.deepEqual(JSON.parse(view.session.getItem(DRAFT_KEY)).values,['0','-3']);
  const next=harness({source:'cloud', session:view.session});
  next.$('restoreDraft').onclick();
  assert.equal(next.$('qty-0').value,'0');
  assert.equal(next.$('qty-1').value,'-3');
  next.input(0,'');
  await next.$('confirm').onclick();
  assert.deepEqual(next.requests[0].payload.p_values,[0,-3]);
  assert.equal(next.context.state.counts.A.actual,-3);
});

test('a sign before the first digit is editable but cannot be saved as a blank count', async () => {
  const view=harness();
  view.$('results').children[0].onclick();
  view.input(0,'-');
  await view.$('confirm').onclick();
  assert.equal(view.commits.length,0);
  assert.match(view.alerts[0],/số nguyên/);
  assert.equal(view.$('editor').open,true);
  view.input(0,'');
  view.$('qty-0').onblur();
  assert.equal(view.$('qty-0').value,'0');
  assert.equal(view.$('actual').textContent,'0 Viên');
});

test('a late save preserves later edits and blocks navigation while a send is in progress', async () => {
  for (const action of ['edit', 'leave']) {
    let release;
    const view = harness({source:'cloud',rpc:()=>new Promise(resolve=>{release=resolve;})});
    view.$('results').children[0].onclick();
    view.input(1, 7);
    const pending = view.$('confirm').onclick();
    assert.equal(view.$('editor').open, true);
    if (action === 'edit') view.input(1, 12);
    else {
      assert.equal(view.$('closeCount').disabled, true);
      view.$('closeCount').onclick();
      assert.equal(view.$('editor').open, true);
      view.$('results').children[1].onclick();
      assert.equal(view.context.selected, 0);
      assert.deepEqual(JSON.parse(view.session.getItem(DRAFT_KEY)).values,['0','7']);
    }
    release({data:{status:'saved',version:'6',snapshot:{item_id:'A',actual:7,
      count_values:[0,7],own_values:[0,7],own_version:'6'}}});
    await pending;
    assert.equal(view.context.state.counts.A.actual, 7);
    if (action==='leave') {
      assert.equal(view.$('editor').open, false);
      assert.match(view.$('countSaved').textContent, /7 Viên trên máy chủ/);
      continue;
    }
    assert.equal(view.$('editor').open, true);
    assert.equal(view.$('countSaved').textContent, '');
    if (action === 'edit') {
      assert.equal(view.$('qty-1').value, '12');
      assert.equal(view.dirty(), true);
    }
  }
});

test('a quota failure cannot resurrect an older partial input',()=>{
  const view=harness();
  view.input(1,4);
  assert.equal(JSON.parse(view.session.getItem(DRAFT_KEY)).values[1],'4');
  view.session.setItem=()=>{throw Error('QuotaExceededError')};
  view.input(1,49);
  assert.equal(view.$('qty-1').value,'49');
  assert.match(view.$('saveState').textContent,/không giữ được bản nháp/);
  assert.equal(view.session.getItem(DRAFT_KEY),null);
});
