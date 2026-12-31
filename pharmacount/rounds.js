'use strict';

globalThis.inventoryRounds = (() => {
  const clean = value => String(value ?? '').normalize('NFC').trim();
  const key = value => clean(value).replace(/\s+/g, ' ').toLowerCase();
  const text = value => typeof value === 'string' && !!value.trim();
  const compare = new Intl.Collator('vi', {numeric:true, sensitivity:'accent'}).compare;
  const shelves = ['Kệ 1', 'Kệ 2', 'Kệ 3', 'Dịch', 'Tủ lạnh'];

  function workers(values) {
    if (!Array.isArray(values) || !values.length) throw Error('Chưa có người tham gia kiểm.');
    if (!values.every(text)) throw Error('Thiếu họ tên người tham gia kiểm.');
    if (new Set(values.map(key)).size !== values.length)
      throw Error('Danh sách có người trùng họ tên. Hãy phân biệt tên trước khi chia việc.');
    return values.map(clean);
  }

  function rosterDetails(book, XLSX, includeInactive=false) {
    const sheet = book?.Sheets?.Sheet2;
    if (!sheet) throw Error('Không tìm thấy Sheet2 trong danh sách người kiểm.');
    const rows = XLSX.utils.sheet_to_json(sheet, {header:1, defval:'', blankrows:false});
    for (const [i, row] of rows.entries()) {
      const headers = row.map(key);
      const name = headers.indexOf('họ và tên'), mark = headers.indexOf('tham gia kiểm');
      if (name < 0 || mark < 0) continue;
      if (headers.lastIndexOf('họ và tên') !== name || headers.lastIndexOf('tham gia kiểm') !== mark)
        throw Error('Sheet2 có cột họ tên hoặc tham gia kiểm bị trùng.');
      const marked = row => key(row[mark]) === 'x';
      const entries = rows.slice(i+1).filter(row=>marked(row) || (includeInactive && text(row[name])));
      const names = workers(entries.map(r => r[name]));
      const column = headers.indexOf('ưu tiên nhóm riêng');
      const priority = column < 0 ? [] : entries.map((row,i) => ({name:names[i],rank:Number(row[column])}))
        .filter(person => Number.isSafeInteger(person.rank) && person.rank > 0)
        .sort((a,b) => a.rank-b.rank).map(person => person.name);
      return includeInactive ? {names,selected:names.filter((_,i)=>marked(entries[i])),priority} : {names,priority};
    }
    throw Error('Sheet2 cần có cột “Họ và tên” và “Tham gia kiểm”.');
  }
  const readRoster = (book,XLSX) => rosterDetails(book,XLSX).names;

  // A saved assignment contains only the workers who actually received rows.
  function rosterFromAssignments(rows) {
    const names=workers([...new Set(rows.map(row=>row.roundWorker))]);
    const separate=new Set(), regular=new Set();
    for (const row of rows) {
      const specialShelf=['Tủ lạnh','Trong nhà'].includes(row.roundShelf);
      (specialShelf ? separate : regular).add(clean(row.roundWorker));
    }
    // Older shelf-based assignments did not necessarily have a dedicated pair.
    const pair=names.filter(name=>separate.has(name) && !regular.has(name));
    return {names,selected:[...names],priority:pair.length===2 ? pair : []};
  }

  function family(name) {
    const groups = globalThis.pharmaGroups;
    const label = groups.forItem({inventoryGroup:name});
    const index = groups.labels.indexOf(label);
    return index >= 0 && index < 9 ? Math.floor(index/3) : groups.legacy.indexOf(label);
  }
  const indoors = name => key(name) === 'khác' || key(name) === 'trong nhà';
  const special = name => family(name) === 4 || indoors(name);
  const defaults = name => family(name) >= 0 || indoors(name) || key(name)==='vắc xin' || key(name)==='ung thư';
  const shelf = name => indoors(name) ? 'Trong nhà' : shelves[family(name)] ?? clean(name);
  function location(item) {
    const group = globalThis.pharmaGroups.forItem(item);
    if (indoors(group) && item.roundShelf==='Trong nhà') return 'Nhóm Khác (Trong nhà)';
    const index = globalThis.pharmaGroups.labels.indexOf(group);
    if (index>=0 && index<9 && shelf(group)===item.roundShelf) return 'Kệ '+group.split(' ').at(-1);
    return item.roundShelf;
  }
  const rank = label => shelves.includes(label) ? shelves.indexOf(label) : shelves.length;

  function checkIds(items) {
    const ids = new Set();
    if (!Array.isArray(items)) throw Error('Danh mục kiểm kê không hợp lệ.');
    for (const item of items) {
      if (!text(item?.id) || ids.has(item.id)) throw Error('Mã dòng kiểm kê bị thiếu hoặc trùng.');
      ids.add(item.id);
    }
    return ids;
  }
  const linked = item => ['roundBase','roundShelf','roundWorker'].some(k => Object.hasOwn(item,k));

  // Reserve a person per shelf, then fill the largest deficits relative to
  // proportional shares. A shelf cannot take more workers than it has rows.
  function shelfShares(lists, people, total) {
    const shares = lists.map(() => 1);
    for (let n = lists.length; n < people; n++) {
      let best = -1, largest = -Infinity;
      for (const [i, rows] of lists.entries()) {
        const gap = rows.length * people - shares[i] * total;
        if (gap > largest && shares[i] < rows.length) { best = i; largest = gap; }
      }
      shares[best]++;
    }
    return shares;
  }

  function allocate(items, selectedGroups, names, display = item => item, mode = 'sequential', separate = {}) {
    const ids = checkIds(items), people = workers(names);
    if (!Array.isArray(selectedGroups) || !selectedGroups.length || !selectedGroups.every(text))
      throw Error('Hãy chọn ít nhất một nhóm thuốc để chia việc.');
    if (!['sequential','balanced','shelf','route'].includes(mode) || typeof display !== 'function')
      throw Error('Cách chia việc không hợp lệ.');
    const selected = new Set(selectedGroups), buckets = new Map();
    for (const item of items) {
      if (linked(item)) throw Error('Danh sách đã có dòng kiểm lẻ.');
      const group = globalThis.pharmaGroups.forItem(item);
      if (!selected.has(group)) continue;
      const place = shelf(group), {name, strength} = display(item);
      // A walk through 1.1, 1.2, … sorts names within each subdivision,
      // never across a whole physical shelf before cutting the list.
      const bucket = mode === 'sequential' ? group : place;
      if (!buckets.has(bucket)) buckets.set(bucket, []);
      buckets.get(bucket).push({item, place, name:clean(name), strength:clean(strength)});
    }
    if (!buckets.size) throw Error('Không có thuốc trong các nhóm đã chọn.');
    const order = mode === 'sequential' ? globalThis.pharmaGroups.order :
      (a,b) => rank(a)-rank(b) || globalThis.pharmaGroups.order(a,b);
    const keys = [...buckets.keys()].sort(order);
    const lists = keys.map(bucket => buckets.get(bucket).sort((a,b) =>
      compare(a.name,b.name) || compare(a.strength,b.strength) ||
      compare(clean(a.item.code),clean(b.item.code)) || compare(a.item.id,b.item.id)));
    const result = [];
    function distribute(rows, team, offset = 0) {
      const base = Math.floor(rows.length / team.length), extra = rows.length % team.length;
      let cursor = 0;
      for (let i = 0; i < team.length; i++) {
        const size = base + ((i - offset + team.length) % team.length < extra ? 1 : 0);
        for (let k = 0; k < size; k++) {
          const {item, place} = rows[cursor++], id = 'pc-le:' + result.length;
          if (ids.has(id)) throw Error('Mã dòng kiểm lẻ trùng với danh mục hiện tại.');
          const {roundInside, deviceGroup, ...copy} = item;
          result.push({...copy, id, roundBase:item.id, roundShelf:place, roundWorker:team[i]});
        }
      }
      return (offset + extra) % team.length;
    }
    const dedicated = [], main = [];
    for (const batch of lists) {
      if (special(globalThis.pharmaGroups.forItem(batch[0].item))) dedicated.push(...batch);
      else main.push(batch);
    }
    const pair = dedicated.length ? separate.people : [];
    if (dedicated.length && (!Array.isArray(pair) || pair.length!==2 || pair[0]===pair[1] || !pair.every(name=>people.includes(name))))
      throw Error('Chọn hai người khác nhau có dấu X cho Tủ lạnh và Trong nhà.');
    const rest = people.filter(name=>!pair.includes(name));
    if (main.length && !rest.length)
      throw Error('Cần thêm người có dấu X để kiểm các kệ còn lại.');
    if (mode === 'balanced') {
      // Continue the remainder cycle across shelves while keeping each person's
      // rows together within a shelf. Both the shelf and total spread are <= 1.
      let offset = 0;
      for (const rows of main) offset = distribute(rows, rest, offset);
    } else if (main.length && (mode !== 'shelf' || rest.length < main.length)) {
      distribute(main.flat(), rest);
    } else if (main.length) {
      const total = main.reduce((sum, rows) => sum + rows.length, 0);
      const shares = shelfShares(main, Math.min(total, rest.length), total);
      let start = 0;
      main.forEach((rows,i) => {
        distribute(rows, rest.slice(start, start + shares[i]));
        start += shares[i];
      });
    }
    if (dedicated.length) distribute(dedicated,pair);
    return result;
  }

  function pairs(items, counts = {}) {
    checkIds(items);
    const outsideById = new Map(), bases = [];
    for (const item of items) {
      if (!linked(item)) { bases.push(item); continue; }
      if (item.roundInside || !text(item.roundBase) || !text(item.roundWorker) || !text(item.roundShelf) ||
          outsideById.has(item.roundBase)) throw Error('Liên kết dòng kiểm lẻ không hợp lệ hoặc bị trùng.');
      outsideById.set(item.roundBase, item);
    }
    const count = row => row && Object.hasOwn(counts, row.id) ? counts[row.id] ?? null : null;
    const opened = outsideById.size > 0;
    const result = bases.map(item => {
      const outside = outsideById.get(item.id) ?? null;
      outsideById.delete(item.id);
      const insideCount = count(item), outsideCount = count(outside);
      const known = [insideCount?.actual, outsideCount?.actual].filter(Number.isSafeInteger);
      // Before Lẻ is assigned we cannot know which medicines need a second
      // location. Display every saved subtotal but keep progress separate.
      const complete = (!item.roundInside || opened) && known.length === (outside ? 2 : 1);
      const partial = known.length ? known.reduce((a,b) => a+b) : null;
      if (partial !== null && !Number.isSafeInteger(partial)) throw Error('Tổng số kiểm vượt giới hạn.');
      return {item, outside, insideCount, outsideCount, actual:partial, partial, complete};
    });
    if (outsideById.size) throw Error('Không tìm thấy dòng kiểm gốc cho dòng kiểm lẻ.');
    return result;
  }
  return {readRoster, rosterDetails, rosterFromAssignments, shelf, defaults, special, indoors, location, allocate, pairs};
})();

if (typeof module !== 'undefined') module.exports = globalThis.inventoryRounds;
