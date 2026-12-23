'use strict';

// Shared by the Excel worker and the inventory importer. Codes may differ only
// by punctuation or internal spaces, so do not remove those characters.
const inventoryCatalog = (() => {
  const key = value => String(value ?? '').trim().toLowerCase();
  const label = value => key(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/đ/g,'d').replace(/\s+/g,' ').trim();

  function parsePack(description, unit, explicit = '') {
    const none = {factor: 0, blister: 0};
    const text = label(description).replace(/×/g,'x').replace(/^(hop|thung)\s*\/\s*/, '$1 ');
    const base = label(unit);
    let factor = 0, blister = 0;
    const strips = text.match(/^(?:hop\s*)?(\d{1,7})\s*vi\s*x\s*(\d{1,7})\s*vien(?: nang cung| nang mem| nen)?$/);
    const mixed = text.match(/^hop (\d+) vien \((\d+) vi (\d+) vien \+ (\d+) vi (\d+) vien\)$/);
    const direct = text.match(/^(?:hop|thung) (\d{1,7}) (vien|lo|ong|chai|goi|tui|tuyp|bom tiem|but tiem|binh)(?: (?:x )?\d+(?:[.,]\d+)?\s*(?:ml|mg|g|l))?$/);
    if (strips && base === 'vien') {
      factor = Number(strips[1]) * Number(strips[2]);
      blister = Number(strips[2]);
    } else if (mixed && base === 'vien' && mixed.slice(1).every(n => Number(n) > 0) &&
               Number(mixed[1]) === mixed[2]*mixed[3] + mixed[4]*mixed[5]) {
      // Two different blister sizes can define a box total but no single blister factor.
      factor = Number(mixed[1]);
    } else if (direct && direct[2] === base) {
      factor = Number(direct[1]);
    }
    if (String(explicit ?? '').trim()) {
      if (Number(explicit) !== factor) blister = 0;
      factor = Number(explicit);
    }
    if (!Number.isSafeInteger(factor) || factor < 1 || factor > 100000000) return none;
    return {factor, blister};
  }

  function create(rows) {
    const byCode = new Map();
    for (const [code,name,ingredient,strength,unit,packText,manufacturer] of rows) {
      const id = key(code);
      if (!id || !name || !unit) continue;
      const record = {code,name,ingredient,strength,unit,packText,manufacturer};
      if (byCode.has(id)) {
        if (JSON.stringify(byCode.get(id)) !== JSON.stringify(record)) byCode.set(id,null);
      } else byCode.set(id,record);
    }
    function find(item) {
      const record = byCode.get(key(item.code));
      if (!record || (item.unit && item.unit !== 'đơn vị' && label(item.unit) !== label(record.unit))) return null;
      return record;
    }
    // Only new, uncounted rows may acquire conversion factors. Never reinterpret
    // saved values or an active cloud session using an updated catalog.
    function prepare(item) {
      const record = find(item);
      if (!record) return item;
      const {name,ingredient,strength,unit,packText,manufacturer} = record;
      const updated = {...item, unit, catalog:{name,ingredient,strength,unit,manufacturer}};
      if (item.packText || item.pack.some(p => p.name !== 'Đơn vị lẻ') || !packText) return updated;
      updated.packText = packText;
      const {factor,blister} = parsePack(packText,unit);
      if (factor > 1) {
        updated.pack = [{name:'Hộp',factor},{name:'Đơn vị lẻ',factor:1}];
        if (blister) updated.pack.push({name:'Vỉ',factor:blister});
      }
      return updated;
    }
    const records = [...byCode.values()].filter(Boolean);
    return {find,prepare,size:records.length,entries:()=>records.values()};
  }
  return {create,parsePack};
})();
if (typeof module !== 'undefined') module.exports = inventoryCatalog;
