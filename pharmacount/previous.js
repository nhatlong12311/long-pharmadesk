'use strict';

// One prior report is a read-only reference. Its quantities never become counts
// or stock targets, even if the same medicine occurs in both counting rounds.
globalThis.inventoryPrevious = (() => {
  const text = value => String(value ?? '').trim();
  const codeKey = value => text(value).normalize('NFKC').toUpperCase();
  const fold = value => text(value).normalize('NFD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
  const header = value => fold(value).replace(/[^a-z0-9]+/g,' ').trim();
  // Preserve punctuation in identity keys. In particular, 0.5 and 05 differ.
  const nameKey = value => fold(value).replace(/\s+/g,' ');
  const compact = value => fold(value).replace(/\s+/g,'');

  function quantity(value, location) {
    if (!text(value)) return null;
    let amount = value;
    if (typeof value === 'string') {
      const token = text(value).replace(/^−/,'-');
      if (/^[+-]?\d+(?:,0+)?$/.test(token)) amount = Number(token.split(',')[0]);
      else if (/^[+-]?\d{1,3}(?:\.\d{3})+(?:,0+)?$/.test(token))
        amount = Number(token.split(',')[0].replace(/\./g,''));
    }
    if (!Number.isSafeInteger(amount)) throw Error(location+' cần số nguyên hợp lệ.');
    return amount;
  }

  function columns(values) {
    const labels = values.map(header);
    const find = (...keys) => {
      for (const key of keys) if (labels.includes(key)) return labels.indexOf(key);
      return -1;
    };
    return {
      code:find('ma duoc','ma thuoc','ma hang','ma'),
      name:find('ten thuoc','ten thuoc vat tu hoa chat','ten duoc','ten hang','ten duoc pham'),
      unit:find('dvt','don vi tinh','don vi'), lot:find('so lo','lo'),
      strength:find('ham luong','nong do ham luong'),
      delta:find('chenh lech','so chenh lech','sl chenh lech','so luong chenh lech','lech','sl lech','thua thieu','thieu thua','chenh lech hom truoc','lech hom truoc'),
      actual:find('thuc kiem','thuc dem','tong thuc kiem','kiem thuc te'),
      stock:find('ton may','ton cuoi','ton cuoi nxt','ton tren may')
    };
  }

  function read(book, XLSX) {
    // PharmaCount repeats medicines on other sheets (vaccines, recounts,
    // history). Only the summary represents the whole run.
    const summary = book.SheetNames.find(name => header(name)==='tong hop');
    let foundNames = false;
    for (const sheetName of summary ? [summary] : book.SheetNames) {
      const sheet = book.Sheets[sheetName];
      const grid = XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',blankrows:true});
      const start = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']).s : {r:0,c:0};
      let col;
      const first = grid.findIndex(values => {
        col = columns(values);
        if (col.name<0) return false;
        foundNames = true;
        return col.delta>=0 || (col.actual>=0 && col.stock>=0);
      });
      if (first<0) continue;
      const rows = [];
      for (let i=first+1;i<grid.length;i++) {
        const values = grid[i], name = text(values[col.name]);
        if (!name) continue;
        const location = sheetName+', dòng '+(start.r+i+1);
        const identifier = index => {
          const value = values[index];
          // SheetJS returns raw numbers. Retain leading zeroes from Excel masks.
          if (typeof value==='number') {
            const formatted = sheet[XLSX.utils.encode_cell({r:start.r+i,c:start.c+index})]?.w;
            if (/^0\d+$/.test(formatted)) return formatted;
          }
          return text(value);
        };
        let delta;
        if (col.delta>=0) {
          // A blank summary delta can mean a partial Chẵn/Lẻ count.
          delta = quantity(values[col.delta],location);
        } else {
          const actual = quantity(values[col.actual],location);
          const stock = quantity(values[col.stock],location);
          delta = actual===null || stock===null ? null : quantity(actual-stock,location);
        }
        rows.push({code:identifier(col.code),name,unit:text(values[col.unit]),
          strength:text(values[col.strength]),lot:identifier(col.lot),delta});
      }
      if (!rows.some(row => row.delta!==null))
        throw Error('Trang “'+sheetName+'” chưa có thuốc nào đủ số liệu chênh lệch.');
      return {sheet:sheetName,rows};
    }
    throw Error(foundNames ? 'Cần cột Chênh lệch hoặc cả hai cột Thực kiểm và Tồn máy (Tồn cuối).'
      : 'Không tìm thấy cột Tên thuốc. Hãy kiểm tra hàng tiêu đề của báo cáo hôm trước.');
  }

  function valid(report) {
    return typeof report?.name==='string' && typeof report.sheet==='string' &&
      Array.isArray(report.rows) && report.rows.some(row => Number.isSafeInteger(row?.delta)) &&
      report.rows.every(row => row && typeof row.name==='string' && row.name.trim() &&
        ['code','unit','strength','lot'].every(key => typeof row[key]==='string') &&
        (row.delta===null || Number.isSafeInteger(row.delta)));
  }

  // Some hospital reports append "LOT-dd/mm/yyyy" after the manufacturer
  // instead of providing a separate lot column. Keep the original label for search.
  const suffix = /\s+([\w./-]+)-\d{1,2}\/\d{1,2}\/\d{4}$/;
  const lotOf = row => codeKey(row.lot || row.name.match(suffix)?.[1]);
  function combinedLots(rows) {
    if (rows.length<2) return null;
    const first=rows[0], lots=new Set(rows.map(lotOf));
    if (!first.code || lots.has('') || lots.size!==rows.length) return null;
    const identity = row => JSON.stringify([codeKey(row.code),nameKey(row.name.replace(suffix,'')),
      compact(row.strength),compact(row.unit)]);
    if (rows.some(row=>identity(row)!==identity(first) || row.delta==null)) return null;
    const total=Number(rows.reduce((sum,row)=>sum+BigInt(row.delta),0n));
    return Number.isSafeInteger(total) ? {...first,name:first.name.replace(suffix,''),lot:'',delta:total} : null;
  }

  function match(rows, items, display) {
    const byCode = new Map(), byName = new Map(), matches = new Map();
    const baseCodes = new Map();
    for (const item of items) {
      const key=codeKey(item.code);
      if (!item.roundBase && key) baseCodes.set(key,(baseCodes.get(key)||0)+1);
    }
    const add = (index,key,record) => {
      if (!key) return;
      if (!index.has(key)) index.set(key,[]);
      index.get(key).push(record);
    };
    for (const row of rows) {
      add(byCode,codeKey(row.code),row);
      if (!baseCodes.has(codeKey(row.code))) add(byName,nameKey(row.name),row);
    }
    // Check uniqueness in both directions. A single reference cannot be
    // charged separately to multiple lots, shelves, or strengths.
    const claims = new Map();
    for (const item of items) {
      if (item.roundBase) continue;
      const profile = display(item);
      const names = new Set([profile.name,item.name,item.raw?.['Tên theo báo cáo']].map(nameKey).filter(Boolean));
      const key=codeKey(item.code), coded=byCode.get(key);
      const wholeDrug=coded && baseCodes.get(key)===1 && !item.lot;
      const combined=wholeDrug && combinedLots(coded);
      let choices = coded || [...new Set([...names].flatMap(name => byName.get(name)||[]))];
      if (combined) choices=[combined];
      const compatible = (a,b) => !a || !b || compact(a)===compact(b);
      choices = choices.filter(row => compatible(row.unit,profile.unit) && compatible(row.strength,profile.strength) &&
        (!item.lot || !lotOf(row) || lotOf(row)===codeKey(item.lot)));
      if (coded && choices.length>1) choices = choices.filter(row => names.has(nameKey(row.name)));
      if (choices.length!==1) continue;
      const row = choices[0];
      add(claims,row,{id:item.id,byName:!coded,row,sources:combined?coded:[row]});
    }
    for (const owners of claims.values()) {
      if (owners.length!==1) continue;
      const match = owners[0];
      matches.set(match.id,match);
    }
    return matches;
  }

  function change(today, previous) {
    if (!Number.isSafeInteger(today) || !Number.isSafeInteger(previous)) return null;
    const diff = today-previous;
    return Number.isSafeInteger(diff) ? diff : null;
  }
  // A restored JSON backup may contain extra properties. Only share the
  // fields read from the reference sheet, never raw rows or other sheets.
  function forSharing({name,sheet,rows}) {
    return {name,sheet,rows:rows.map(({code,name,unit,strength,lot,delta})=>
      ({code,name,unit,strength,lot,delta}))};
  }
  return {read,valid,match,change,combinedLots,forSharing};
})();
if (typeof module!=='undefined') module.exports=globalThis.inventoryPrevious;
