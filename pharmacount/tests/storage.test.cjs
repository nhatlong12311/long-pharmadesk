'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const storage = require('../storage.js');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
function section(start, end) {
  const from = html.indexOf(start), to = html.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, 'Missing storage section: ' + start);
  return html.slice(from, to);
}
const copy = value => JSON.parse(JSON.stringify(value));
function initialRun() {
  return {source: 'local', localId: 'local-a', sessionId: null, name: 'Đợt thử',
    items: [{id: 'A', code: '0001', name: 'Thuốc A', stock: null, unit: 'Lọ',
      pack: [{name: 'Hộp', factor: 10}, {name: 'Đơn vị lẻ', factor: 1}], raw: {}}],
    counts: {A: {values: [1, -3], actual: 7, note: 'Gốc', history: [
      {actual: 10, quantities: [1, 0], pack: [{name: 'Hộp', factor: 10}, {name: 'Đơn vị lẻ', factor: 1}]},
      {actual: 7, quantities: [1, -3], pack: [{name: 'Hộp', factor: 10}, {name: 'Đơn vị lẻ', factor: 1}], updated: true}
    ]}}};
}
function memory(run = initialRun()) {
  const data = new Map([['pharmacount-v1', JSON.stringify(run)]]);
  return {data, fail: false, writes: 0, getItem: key => data.get(key) ?? null,
    setItem(key, value) {if (this.fail) throw Error('QuotaExceededError'); this.writes++; data.set(key, value);}};
}
function locks() {
  let queue = Promise.resolve();
  return {request(name, options, operation) {
    assert.equal(name, 'pharmacount-v1:write');
    assert.equal(options.mode, 'exclusive');
    const result = queue.then(operation);
    queue = result.catch(() => {});
    return result;
  }};
}
function adapter(store, mutex = locks()) {
  return storage.create({storage: store, locks: mutex, key: 'pharmacount-v1',
    initialText: store.getItem('pharmacount-v1')});
}
function runtime(store = memory()) {
  const elements = new Map(), alerts = [], renders = [];
  const context = {state: JSON.parse(store.getItem('pharmacount-v1')), localPersistence: adapter(store),
    inventoryStorage: storage, guestToken: null, localStorage: store, lock: false, joiningCloud: false,
    selected: 0, $: id => {if (!elements.has(id)) elements.set(id, {}); return elements.get(id);},
    alert: message => alerts.push(message), confirm: () => true,
    renderStats: () => renders.push('stats'), renderCount: () => renders.push('count'), show: () => {},
    newData: () => ({source: 'local', localId: 'restored-local', sessionId: null, name: 'Đợt mới', items: [], counts: {}})};
  vm.createContext(context);
  vm.runInContext(section('async function persistState(', 'const safe='), context);
  return {context, store, elements, alerts, renders};
}

test('exclusive commits reject a stale second tab instead of replacing the first tab history', async () => {
  const store = memory(), mutex = locks(), a = adapter(store, mutex), b = adapter(store, mutex);
  const first = initialRun(), second = initialRun();
  first.counts.A.actual = 8; first.counts.A.values = [1, -2]; first.counts.A.history.push({actual: 8});
  second.counts.A.actual = 9; second.counts.A.values = [1, -1]; second.counts.A.history.push({actual: 9});
  const outcomes = await Promise.allSettled([a.commit(first), b.commit(second)]);
  assert.equal(outcomes[0].status, 'fulfilled');
  assert.equal(outcomes[1].status, 'rejected');
  assert.equal(outcomes[1].reason.code, 'STORAGE_STALE');
  assert.deepEqual(JSON.parse(store.getItem('pharmacount-v1')).counts.A.history, first.counts.A.history);
  assert.equal(store.writes, 1);
});

test('identical local candidates from stale tabs are still conflicts, while repeated cloud pointers are harmless', async () => {
  const store = memory(), mutex = locks(), a = adapter(store, mutex), b = adapter(store, mutex);
  const same = {...initialRun(), name: 'Cùng tên mới'};
  await a.commit(same);
  await assert.rejects(b.commit(same), {code: 'STORAGE_STALE'});
  const first = adapter(store, mutex), second = adapter(store, mutex);
  const pointer = {source: 'cloud', sessionId: 'run-a', items: [], counts: {}};
  await first.commit(pointer);
  await second.commit(pointer);
  assert.deepEqual(JSON.parse(store.getItem('pharmacount-v1')), pointer);
});

test('a failed local commit leaves displayed state, history and persisted state unchanged and can be retried', async () => {
  const view = runtime(), run = view.context.state, before = JSON.stringify(run);
  const candidate = {...run, name: 'Tên mới', counts: {...run.counts, A: {...run.counts.A, note: 'Ghi chú mới'}}};
  view.store.fail = true;
  await assert.rejects(view.context.commitLocalState(candidate, run), {code: 'STORAGE_WRITE_FAILED'});
  assert.equal(view.context.state, run);
  assert.equal(JSON.stringify(run), before);
  assert.equal(view.store.getItem('pharmacount-v1'), before);
  view.store.fail = false;
  await view.context.commitLocalState(candidate, run);
  assert.equal(view.context.state, run, 'A same-run count commit preserves request identity');
  assert.equal(run.items, candidate.items);
  assert.equal(run.name, 'Tên mới');
  assert.equal(JSON.parse(view.store.getItem('pharmacount-v1')).counts.A.note, 'Ghi chú mới');
});

test('replacing a run or persisting a cloud pointer preserves a recoverable local copy without caching cloud inventory', async () => {
  const view = runtime(), old = copy(view.context.state), run = view.context.state;
  await view.context.commitLocalState(view.context.newData(), run);
  assert.notEqual(view.context.state, run, 'New runs invalidate pending responses to the replaced run');
  assert.deepEqual(view.context.localPersistence.recovery(), old);
  const cloud = {...copy(old), source: 'cloud', sessionId: 'cloud-a', nxtReport: {secret: 'NXT in memory'}};
  view.context.state = cloud;
  await view.context.persistState(cloud);
  const persisted = JSON.parse(view.store.getItem('pharmacount-v1'));
  assert.equal(persisted.source, 'cloud');
  assert.deepEqual(persisted.items, []);
  assert.deepEqual(persisted.counts, {});
  assert.equal(persisted.nxtReport, undefined);
  assert.deepEqual(view.context.localPersistence.recovery(), old);
});

test('unsupported lock API and a run changed while queued both fail before writing', async () => {
  const store = memory(), noLocks = adapter(store, null);
  await assert.rejects(noLocks.commit(initialRun()), {code: 'STORAGE_UNSUPPORTED'});
  const current = adapter(store);
  await assert.rejects(current.commit(initialRun(), {isCurrent: () => false}), {code: 'STORAGE_RUN_CHANGED'});
  assert.equal(store.writes, 0);
});

test('backup validation retains zero, negative and original history while rejecting broken current totals and history', () => {
  const good = initialRun();
  good.counts.A.history.push({actual: 0, quantities: [0, 0], pack: null}, {actual: -3, quantities: [0, -3]});
  const before = JSON.stringify(good);
  assert.equal(storage.validateBackup(good), good);
  assert.equal(JSON.stringify(good), before);
  for (const change of [
    run => {run.counts.A.history = {};},
    run => {run.counts.A.history = [null];},
    run => {run.counts.A.history[0].quantities = ['10'];},
    run => {run.counts.A.history[0].pack[0].factor = 0;},
    run => {run.counts.A.actual = 999;},
    run => {run.counts.A.values[0] = Number.MAX_SAFE_INTEGER + 1;}
  ]) {
    const bad = copy(good); change(bad);
    assert.throws(() => storage.validateBackup(bad), {code: 'INVALID_BACKUP'});
  }
});

function installRestore(view) {
  vm.runInContext(section('const num=v=>', 'const latest=i=>')
    + section('function normalize(s){', 'function parseRows(')
    + section('function nxtKey(run){', 'function compareNxt(')
    + section("$('backupBtn').onclick=", 'async function connect(){'), view.context);
}

test('JSON backup and restore carry the legacy NXT sidecar into the new local run', async () => {
  const view = runtime(), beforeCounts = copy(view.context.state.counts);
  const report = {name: 'NXT.xlsx', rows: [{code: '0001', lot: '', unit: 'lo', amount: 0}]};
  view.store.setItem('pharmacount-nxt:local:local-a', JSON.stringify(report));
  let backup;
  view.context.download = (_name, contents) => {backup = contents;};
  installRestore(view);
  view.context.$('backupBtn').onclick();
  assert.deepEqual(JSON.parse(backup).nxtReport, report);
  const input = {value: 'backup.json', files: [{text: async () => backup}]};
  await view.context.$('restore').onchange({target: input});
  assert.deepEqual(view.alerts, []);
  assert.equal(view.context.state.localId, 'restored-local');
  assert.deepEqual(copy(view.context.readNxt(view.context.state)), report);
  assert.deepEqual(copy(view.context.state.counts), beforeCounts);
  assert.deepEqual(JSON.parse(view.store.getItem('pharmacount-v1')).nxtReport, report);
  assert.equal(input.value, '');
});

test('a previous report round-trips through backup and a malformed reference cannot replace it',async()=>{
  require('../previous.js');
  const view=runtime(),report={name:'Mẫu.xlsx',sheet:'Kho',rows:[
    {code:'001',name:'Mẫu',unit:'Viên',lot:'',strength:'',delta:-1}
  ]};
  installRestore(view);
  const input={files:[{text:async()=>JSON.stringify({...initialRun(),previousReport:report})}]};
  await view.context.$('restore').onchange({target:input});
  assert.deepEqual(copy(view.context.state.previousReport),report);
  report.rows[0].delta='invalid';
  await view.context.$('restore').onchange({target:input});
  assert.match(view.alerts.at(-1),/báo cáo hôm trước/);
  assert.equal(view.context.state.previousReport.rows[0].delta,-1);
});

test('invalid history or failed restore write leaves the original run and history intact', async t => {
  for (const failure of ['history', 'quota']) await t.test(failure, async () => {
    const view = runtime(), original = view.context.state, before = JSON.stringify(original);
    installRestore(view);
    const backup = copy(original);
    if (failure === 'history') backup.counts.A.history = {};
    else view.store.fail = true;
    await view.context.$('restore').onchange({target: {value: 'x', files: [{text: async () => JSON.stringify(backup)}]}});
    assert.equal(view.context.state, original);
    assert.equal(JSON.stringify(original), before);
    assert.equal(view.store.getItem('pharmacount-v1'), before);
    assert.equal(view.alerts.length, 1);
    assert.deepEqual(view.renders, []);
  });
});

test('a packaging edit rejected by storage keeps quantities, history, pack and draft unchanged', async () => {
  const view = runtime(), run = view.context.state, before = JSON.stringify(run);
  view.context.draft = {0: '2', 1: '-3'};
  view.context.prompt = () => '20';
  view.context.draftNote = 'Bản nháp';
  view.store.fail = true;
  vm.runInContext(section('const num=v=>', 'const latest=i=>')
    + section('function localHistoryEntry(', 'function upgradeLocalBlisters(')
    + section('async function editCountUnit(', 'function ownCount('), view.context);
  await view.context.editCountUnit('Hộp');
  assert.equal(JSON.stringify(run), before);
  assert.deepEqual(copy(view.context.draft), {0: '2', 1: '-3'});
  assert.equal(view.context.draftNote, 'Bản nháp');
  assert.equal(view.alerts.length, 1);
  assert.deepEqual(view.renders, []);
});

test('a saved packaging edit updates frozen draft units without rewriting previous history or saving unsaved quantities', async () => {
  const view = runtime(), run = view.context.state, originalHistory = copy(run.counts.A.history);
  Object.assign(view.context, {draft: {0: '2', 1: '-3'}, draftPack: copy(run.items[0].pack),
    draftNote: 'Bản nháp', countDraftEdited: true, prompt: () => '20', renderResults: () => {}});
  let remembered = 0, renderedPack;
  view.context.rememberCountDraft = () => {remembered++;};
  view.context.renderEditor = () => {renderedPack = copy(view.context.draftPack);};
  vm.runInContext(section('const num=v=>', 'const latest=i=>')
    + section('function localHistoryEntry(', 'function upgradeLocalBlisters(')
    + section('async function editCountUnit(', 'function ownCount('), view.context);
  await view.context.editCountUnit('Hộp');
  assert.deepEqual(view.alerts, []);
  assert.equal(run.counts.A.actual, 17);
  assert.deepEqual(copy(run.counts.A.values), [1, -3]);
  assert.deepEqual(copy(run.counts.A.history), originalHistory);
  assert.deepEqual(copy(view.context.draft), ['2', '-3']);
  assert.deepEqual(renderedPack.map(unit => unit.factor), [20, 1]);
  assert.equal(view.context.draftNote, 'Bản nháp');
  assert.equal(remembered, 1);
});

test('new inventories recall package factors by drug code and unit, respecting new explicit packaging', () => {
  const store = memory(), drug = initialRun().items[0];
  const next = {...drug, id:'new-lot', pack:[{name:'Đơn vị lẻ',factor:1}]};
  storage.rememberPacks(store,[drug]);
  assert.deepEqual(storage.recallPack(store,next).pack,drug.pack);
  const edited = {...drug, pack:[{name:'Hộp',factor:28},{name:'Vỉ',factor:7},...next.pack]};
  storage.rememberPacks(store,[edited]);
  storage.rememberPacks(store,[drug],true);
  assert.deepEqual(storage.recallPack(store,next).pack,edited.pack);
  assert.equal(storage.recallPack(store,drug),drug);
  assert.deepEqual(storage.recallPack(store,{...next,unit:'Viên'}).pack,next.pack);
});
