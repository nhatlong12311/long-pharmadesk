'use strict';

const inventoryDashboard = (() => {
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const saved = (counts, id) => counts && Object.prototype.hasOwnProperty.call(counts, id)
    ? counts[id] : null;
  const alphabetically = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), 'vi', {numeric: true})
    || (String(a ?? '') < String(b ?? '') ? -1 : String(a ?? '') > String(b ?? '') ? 1 : 0);

  function groupName(item) {
    return globalThis.pharmaGroups?.name(item?.code) ?? locationName(item);
  }

  function locationName(item) {
    // Older imports may only retain their shelf, so keep that usable fallback.
    return [item?.sourceSheet, item?.raw?.['Sheet nguồn'], item?.shelf]
      .find(name => typeof name === 'string' && name.trim()) || 'Chưa phân kệ';
  }

  function catalogFiles(items = []) {
    const inventory = new Set(), drugs = new Set();
    const filename = value => typeof value === 'string' && value.trim() ? value : '';
    let hasDrugCatalog = false;
    for (const item of items) {
      const inventoryName = filename(item?.inventoryFileName)
        || filename(item?.raw?.['File danh mục kiểm kê']);
      const drugName = filename(item?.drugCatalogFileName);
      if (inventoryName) inventory.add(inventoryName);
      if (drugName) drugs.add(drugName);
      hasDrugCatalog ||= Boolean(drugName || item?.catalog || item?.display);
    }
    // Cloud row order can differ from import order. Keep multiple source names stable.
    return {inventory: [...inventory].sort(alphabetically).join(' · '),
      drugs: [...drugs].sort(alphabetically).join(' · '),
      hasInventory: items.length > 0, hasDrugCatalog};
  }

  function actualOf(item, count) {
    // Cloud snapshots contain the combined total; values may describe only one count.
    if (finite(count?.actual)) return count.actual;
    if (!Array.isArray(item.pack) || !item.pack.length || !Array.isArray(count?.values)) return null;
    let total = 0n;
    for (let i = 0; i < item.pack.length; i++) {
      const factor = item.pack[i].factor;
      const text = String(count.values[i] ?? '').trim();
      const quantity = text === '' ? 0 : /^-?\d+$/.test(text) ? Number(text) : NaN;
      if (!Number.isSafeInteger(quantity) || !Number.isSafeInteger(factor) || factor < 1) return null;
      total += BigInt(quantity) * BigInt(factor);
    }
    const value = Number(total);
    return Number.isSafeInteger(value) ? value : null;
  }

  const progress = row => ({...row, left: row.total - row.done,
    percent: !row.total ? 0 : row.done === row.total ? 100
      : Math.min(99, Math.round(100 * row.done / row.total))});

  function summarize(items = [], counts = {}) {
    const areas = new Map(), sheetOrder = new Map();
    let hasSheetGroups = false;
    const result = {total: items.length, done: 0, compared: 0, diff: 0};
    for (const item of items) {
      // Keep original Excel rows and exact group names; never combine unlike units.
      const name = groupName(item);
      if (!areas.has(name)) areas.set(name, {name, total: 0, done: 0, compared: 0, diff: 0});
      const hasSheet = [item.sourceSheet, item.raw?.['Sheet nguồn']]
        .some(value => typeof value === 'string' && value.trim());
      if (!globalThis.pharmaGroups && hasSheet) {
        hasSheetGroups = true;
        // The server may return rows ordered by their string IDs, not workbook order.
        if (Number.isInteger(item.sourceSheetIndex) && item.sourceSheetIndex >= 0 &&
            (!sheetOrder.has(name) || item.sourceSheetIndex < sheetOrder.get(name)))
          sheetOrder.set(name, item.sourceSheetIndex);
      }
      const area = areas.get(name);
      area.total++;
      const count = saved(counts, item.id);
      if (!count || typeof count !== 'object') continue;
      result.done++;
      area.done++;
      const actual = actualOf(item, count);
      if (!finite(item.stock) || actual === null) continue;
      result.compared++;
      area.compared++;
      if (actual !== item.stock) {
        result.diff++;
        area.diff++;
      }
    }
    const ordered = [...areas.values()];
    if (globalThis.pharmaGroups) {
      const {labels} = globalThis.pharmaGroups;
      ordered.sort((a, b) => labels.indexOf(a.name) - labels.indexOf(b.name));
    } else if (!hasSheetGroups) ordered.sort((a, b) => alphabetically(a.name, b.name));
    else if (sheetOrder.size) ordered.sort((a, b) => {
      const aIndex = sheetOrder.get(a.name), bIndex = sheetOrder.get(b.name);
      if (aIndex === undefined || bIndex === undefined)
        return aIndex === bIndex ? 0 : aIndex === undefined ? 1 : -1;
      return aIndex - bIndex;
    });
    // Stable order preserves first appearance when no explicit worksheet order exists.
    return {...progress(result), areas: ordered.map(progress)};
  }

  function localActivity(items = [], counts = {}) {
    const events = [];
    items.forEach((item, itemIndex) => {
      const count = saved(counts, item.id);
      if (!count || typeof count !== 'object') return;
      const legacy = !Array.isArray(count.history);
      const history = legacy ? [{entered_at: count.checkedAt, person: count.by,
        quantities: Array.isArray(count.values) ? [...count.values] : [], pack: item.pack,
        actual: actualOf(item, count), note: count.note, updated: false}] : count.history;
      history.forEach((event, eventIndex) => {
        if (!event || typeof event !== 'object') return;
        const parsed = Date.parse(event.entered_at);
        events.push({row: {...event, item_id: item.id, itemIndex, item, eventIndex, legacy},
          time: Number.isFinite(parsed) ? parsed : -Infinity, order: events.length});
      });
    });
    // Source order breaks timestamp ties: a later saved local event appears first.
    return events.sort((a, b) => (a.time === b.time ? b.order - a.order : b.time - a.time))
      .map(event => event.row);
  }

  function workspaceInfo(items = [], counts = {}) {
    const groups = new Set(), shelves = new Set();
    let countedRows = 0, latestSaved = null, newestTime = -Infinity;
    items.forEach((item, itemIndex) => {
      const group = groupName(item);
      groups.add(group);
      // Shelf labels can repeat in different worksheet groups.
      if (typeof item.shelf === 'string' && item.shelf.trim() && item.shelf !== 'Chưa phân kệ')
        shelves.add(JSON.stringify([locationName(item), item.shelf]));
      const count = saved(counts, item.id);
      if (!count || typeof count !== 'object') return;
      countedRows++;
      const hasHistory = Array.isArray(count.history);
      const events = hasHistory ? count.history : [{entered_at: count.checkedAt, person: count.by}];
      for (const event of events) {
        if (!event || typeof event.entered_at !== 'string' || !event.entered_at.trim()) continue;
        const timestamp = Date.parse(event.entered_at);
        if (!Number.isFinite(timestamp) || timestamp < newestTime) continue;
        newestTime = timestamp;
        latestSaved = {time: new Date(timestamp).toISOString(),
          person: typeof event.person === 'string' ? event.person : '',
          itemId: item.id, itemIndex};
      }
    });
    return {groupCount: groups.size, shelfCount: shelves.size, countedRows,
      remainingRows: items.length - countedRows, latestSaved};
  }

  function rankNxt(rows = []) {
    return [...rows].sort((a, b) => {
      const aKnown = finite(a.delta), bKnown = finite(b.delta);
      if (aKnown !== bKnown) return aKnown ? -1 : 1;
      if (aKnown && Math.abs(a.delta) !== Math.abs(b.delta)) return Math.abs(b.delta) - Math.abs(a.delta);
      return alphabetically(a.label || a.name, b.label || b.name)
        || alphabetically(a.code, b.code) || alphabetically(a.lot, b.lot)
        || alphabetically(a.id, b.id);
    });
  }

  return {groupName, locationName, catalogFiles, summarize, localActivity, workspaceInfo, rankNxt};
})();

if (typeof module !== 'undefined') module.exports = inventoryDashboard;
