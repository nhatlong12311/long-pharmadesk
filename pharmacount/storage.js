'use strict';

const inventoryStorage = (() => {
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const fail = (message, code) => Object.assign(new Error(message), {code});
  const packValid = pack => Array.isArray(pack) && pack.length > 0 && pack.every(unit =>
    object(unit) && typeof unit.name === 'string' && unit.name.trim() &&
    Number.isSafeInteger(unit.factor) && unit.factor > 0) &&
    new Set(pack.map(unit => unit.name)).size === pack.length;
  const quantitiesValid = values => Array.isArray(values) && values.every(Number.isSafeInteger);
  const total = (pack, values) => Number(pack.reduce((amount, unit, index) =>
    amount + BigInt(unit.factor) * BigInt(values[index]), 0n));

  function validStockGroup(row) {
    const byName = row.sourceCount !== undefined;
    if (!byName && row.qCode === undefined && row.codes === undefined) return true;
    if (!Array.isArray(row.codes) || !row.codes.includes(row.code) ||
        row.codes.some(code => typeof code !== 'string' || !code.trim())) return false;
    if (!byName) return typeof row.qCode === 'string';
    if (row.strength !== undefined && (typeof row.strength !== 'string' ||
        (!row.strength.trim() && row.codes.length !== 1))) return false;
    return row.qCode === undefined && Number.isSafeInteger(row.sourceCount) &&
      row.sourceCount >= row.codes.length && typeof row.label === 'string' && !!row.label.trim() &&
      typeof row.unit === 'string' && !!row.unit.trim();
  }

  function validateNxt(report) {
    if (report == null) return null;
    if (!object(report) || typeof report.name !== 'string' || !Array.isArray(report.rows) ||
        report.rows.some(row => !object(row) || typeof row.code !== 'string' || !row.code.trim() ||
          typeof row.lot !== 'string' || !Number.isFinite(row.amount) ||
          (row.unit != null && typeof row.unit !== 'string') ||
          (row.strength !== undefined) !== (report.rows[0].strength !== undefined) ||
          !validStockGroup(row)))
      throw fail('Bản sao lưu có báo cáo tồn kho không hợp lệ.', 'INVALID_BACKUP');
    return report;
  }

  function validateBackup(data) {
    if (!object(data) || !Array.isArray(data.items) || !object(data.counts) ||
        data.items.some(item => !object(item) || typeof item.id !== 'string' || !item.id ||
          typeof item.name !== 'string' || !packValid(item.pack) ||
          !(item.stock === null || Number.isSafeInteger(item.stock) && item.stock >= 0)) ||
        new Set(data.items.map(item => item.id)).size !== data.items.length)
      throw fail('Bản sao lưu có danh mục hoặc số đếm không hợp lệ.', 'INVALID_BACKUP');
    const items = new Map(data.items.map(item => [item.id, item]));
    for (const [id, count] of Object.entries(data.counts)) {
      const item = items.get(id);
      if (!item || !object(count) || !quantitiesValid(count.values) ||
          count.values.length !== item.pack.length)
        throw fail('Bản sao lưu có số đếm không hợp lệ: ' + id, 'INVALID_BACKUP');
      const actual = total(item.pack, count.values);
      if (!Number.isSafeInteger(actual) || (count.actual != null && count.actual !== actual))
        throw fail('Tổng số đếm không khớp quy cách trong bản sao lưu: ' + id, 'INVALID_BACKUP');
      if (count.history != null) {
        if (!Array.isArray(count.history))
          throw fail('Lịch sử trong bản sao lưu không đúng định dạng: ' + id, 'INVALID_BACKUP');
        for (const entry of count.history) {
          if (!object(entry) || !quantitiesValid(entry.quantities) ||
              (entry.actual != null && !Number.isSafeInteger(entry.actual)) ||
              (entry.pack != null && (!packValid(entry.pack) || entry.pack.length !== entry.quantities.length)))
            throw fail('Bản sao lưu có lượt nhập không hợp lệ: ' + id, 'INVALID_BACKUP');
        }
      }
    }
    if (data.groupPlan != null) {
      try { globalThis.inventoryGroupPlan.validate(data.groupPlan); }
      catch { throw fail('Bản sao lưu có phân nhóm không hợp lệ.', 'INVALID_BACKUP'); }
    }
    if (data.items.some(row => row.roundInside || row.roundBase || row.roundWorker || row.roundShelf)) {
      try { globalThis.inventoryRoundSession.validate(data.items); }
      catch { throw fail('Liên kết giữa hai đợt kiểm không hợp lệ.', 'INVALID_BACKUP'); }
    }
    validateNxt(data.nxtReport);
    if (data.previousReport != null && !globalThis.inventoryPrevious?.valid(data.previousReport))
      throw fail('Bản sao lưu có báo cáo hôm trước không hợp lệ.', 'INVALID_BACKUP');
    return data;
  }

  function create({storage, locks, key, initialText}) {
    let lastText = initialText;
    const recoveryKey = key + ':local-recovery';
    const lockName = key + ':write';
    const recovery = () => {
      const text = storage.getItem(recoveryKey);
      return text ? validateBackup(JSON.parse(text)) : null;
    };

    async function commit(candidate, {isCurrent = () => true, onCommit = () => {}} = {}) {
      if (!locks || typeof locks.request !== 'function')
        throw fail('Trình duyệt chưa hỗ trợ lưu cục bộ an toàn giữa các tab. Hãy mở bằng HTTPS trên trình duyệt đã cập nhật, hoặc dùng đợt chung.', 'STORAGE_UNSUPPORTED');
      // Snapshot before waiting for the lock; caller edits cannot alter this write.
      const text = JSON.stringify(candidate), staged = JSON.parse(text), expected = lastText;
      return locks.request(lockName, {mode: 'exclusive'}, () => {
        if (!isCurrent()) throw fail('Đợt kiểm kê đã thay đổi. Hãy mở lại thuốc trước khi lưu.', 'STORAGE_RUN_CHANGED');
        let previous;
        try {previous = storage.getItem(key);} catch {
          throw fail('Không đọc được bộ nhớ trình duyệt. Kiểm tra quyền lưu trữ và thử lại.', 'STORAGE_READ_FAILED');
        }
        const unchangedCloudPointer = staged.source === 'cloud' && previous === text;
        if (previous !== expected && !unchangedCloudPointer)
          throw fail('Dữ liệu đã được lưu từ tab khác. Phần nhập hiện tại chưa được ghi đè. Hãy sao lưu phần đang có rồi tải lại trang để nhận bản mới nhất.', 'STORAGE_STALE');
        try {
          if (previous !== text) {
            const old = previous ? JSON.parse(previous) : null;
            // Keep one recoverable local run before replacing it or opening a cloud run.
            if (old?.source === 'local' && (old.items?.length || Object.keys(old.counts || {}).length) &&
                (staged.source !== 'local' || old.localId !== staged.localId))
              storage.setItem(recoveryKey, previous);
            storage.setItem(key, text);
          }
        } catch {
          throw fail('Chưa lưu được trên thiết bị. Dữ liệu hiện tại chưa bị thay thế. Hãy sao lưu JSON, kiểm tra dung lượng hoặc quyền lưu trữ rồi thử lại.', 'STORAGE_WRITE_FAILED');
        }
        lastText = text;
        onCommit(staged);
        return staged;
      });
    }
    return {commit, recovery};
  }

  function packKey(item) {
    return 'pharmacount-pack-v1:' + JSON.stringify([item.code, item.unit].map(v => String(v || '').trim().toLowerCase()));
  }
  function rememberPacks(storage, items, missingOnly = false) {
    const records = new Map();
    for (const item of items) {
      if (!item.code?.trim() || !item.unit || !packValid(item.pack)) continue;
      const key = packKey(item);
      const pack = JSON.stringify(item.pack);
      records.set(key, records.has(key) && records.get(key) !== pack ? null : pack);
    }
    for (const [key, pack] of records) {
      if (missingOnly && storage.getItem(key) !== null) continue;
      if (pack === null) storage.removeItem(key);
      else if (JSON.parse(pack).some(p => p.name !== 'Đơn vị lẻ')) storage.setItem(key, pack);
    }
  }
  function recallPack(storage, item) {
    if (!item.code || !item.unit || item.packText || item.pack.some(p => p.name !== 'Đơn vị lẻ')) return item;
    try {
      const pack = JSON.parse(storage.getItem(packKey(item)));
      return packValid(pack) ? {...item, pack} : item;
    } catch { return item; }
  }
  return {create, validateBackup, validateNxt, rememberPacks, recallPack};
})();

if (typeof module !== 'undefined') module.exports = inventoryStorage;
