// Scope both saved counts and pending drafts to one demo tab. The app's own
// storage keys, catalogue, sessions, invitations and URL parameters are unused.
const KEY = 'portfolio-pharmacount-v1';
const DRAFT_KEY = KEY + ':draft';
const guestToken = null;
const memory = new Map();
let tab;
try {
  tab = window.sessionStorage;
  tab.setItem(KEY + ':check', '1');
  tab.removeItem(KEY + ':check');
} catch { tab = null; }
const sessionStorage = {
  getItem: key => tab ? tab.getItem(key) : memory.get(key) ?? null,
  setItem: (key, value) => tab ? tab.setItem(key, value) : memory.set(key, value),
  removeItem: key => tab ? tab.removeItem(key) : memory.delete(key)
};
// The demo keeps only a single inventory and its draft, not reusable pack settings.
const localStorage = {
  getItem: key => key === KEY ? sessionStorage.getItem(KEY) : null,
  setItem: (key, value) => { if (key === KEY) sessionStorage.setItem(KEY, value) },
  removeItem: () => {}
};
function sampleInventory() {
  // Area, generic name, strength, unit, pack size, expected stock, actual count.
  const entries = [
    ['Kháng sinh', 'Vancomycin', '500 mg', 'lọ', 10, 48, 44],
    ['Kháng sinh', 'Meropenem', '1 g', 'lọ', 10, 36, null],
    ['Kháng sinh', 'Ceftriaxon', '1 g', 'lọ', 10, 68, 68],
    ['Kháng sinh', 'Amikacin', '500 mg', 'ống', 5, 35, 36],
    ['Thuốc uống', 'Paracetamol', '500 mg', 'viên', 100, 320, 312],
    ['Thuốc uống', 'Amlodipin', '5 mg', 'viên', 30, 156, 156],
    ['Thuốc uống', 'Metformin', '850 mg', 'viên', 50, 103, null],
    ['Thuốc uống', 'Omeprazol', '20 mg', 'viên', 30, 72, 72],
    ['Dịch truyền', 'Natri clorid', '0,9%', 'chai', 20, 84, 87],
    ['Dịch truyền', 'Glucose', '5%', 'chai', 20, 86, null],
    ['Dịch truyền', 'Ringer lactat', '500 mL', 'chai', 20, 40, 40],
    ['Thuốc tiêm', 'Furosemid', '20 mg', 'ống', 10, 42, 42],
    ['Thuốc tiêm', 'Adrenalin', '1 mg', 'ống', 10, 30, null],
    ['Thuốc tiêm', 'Ondansetron', '4 mg', 'ống', 5, 25, 25],
    ['Thuốc tiêm', 'Pantoprazol', '40 mg', 'lọ', 10, 32, 30]
  ];
  const items = [], counts = {}, rows = [];
  const groups = [...new Set(entries.map(entry => entry[0]))];
  entries.forEach(([sourceSheet, name, strength, unit, size, stock, actual], i) => {
    const group = groups.indexOf(sourceSheet);
    const id = 'DEMO-' + String(i + 1).padStart(2, '0');
    const lot = 'M' + (101 + i);
    const pack = [{name:'Hộp',factor:size},{name:'Đơn vị lẻ',factor:1}];
    if (unit === 'viên') pack.push({name:'Vỉ',factor:10});
    const packText = unit === 'viên' ? 'Hộp ' + size/10 + ' vỉ x 10 viên' : 'Hộp ' + size + ' ' + unit;
    items.push({id, code:id, name, unit, strength, sourceSheet, sourceSheetIndex:group, stock,
      shelf:'Kệ ' + 'ABCD'[group], expiry:'12/2030', lot, pack, packText, catalog:{name, strength, unit},
      inventoryFileName:'4 khu · Kệ A đến D', drugCatalogFileName:'15 dòng thuốc giả lập'});
    rows.push({code:id.toLowerCase(), lot:lot.toLowerCase(), amount:stock, label:name});
    if (actual == null) return;
    const values = [Math.floor(actual/size), actual % size];
    if (unit === 'viên') {
      values.push(Math.floor(values[1]/10));
      values[1] %= 10;
    }
    const record = {values, actual, pack, note:'', checkedAt:new Date(Date.now() - (i+1)*120000).toISOString(),
      by:'Nhóm ' + (1 + (i % 2))};
    record.history = [localHistoryEntry(record, pack, false)];
    counts[id] = record;
  });
  return {localId:'stocktake-demo-v1', name:'Kiểm kê kho mẫu', source:'local', items, counts,
    nxtReport:{name:'Báo cáo NXT giả lập', rows}};
}
let state, storedStateText = localStorage.getItem(KEY);
try {
  state = inventoryStorage.validateBackup(JSON.parse(storedStateText));
  if (state.source !== 'local' || state.localId !== 'stocktake-demo-v1' || !state.nxtReport) throw Error();
} catch { state = sampleInventory(); }
// sessionStorage is tab-scoped, so no cross-tab locking is necessary.
const localPersistence = inventoryStorage.create({storage:localStorage, key:KEY, initialText:storedStateText,
  locks:{request:(_name, _options, write) => write()}});
$('demoReset').onclick = () => {
  if (!confirm('Đặt lại dữ liệu mẫu và xóa các lượt thử trong thẻ này?')) return;
  countDraftEdited = false;
  sessionStorage.removeItem(KEY);
  sessionStorage.removeItem(DRAFT_KEY);
  location.reload();
};
