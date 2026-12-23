'use strict';

// One physical count ID per location. The base row owns the stock target and
// stays the only catalogue entry in the summary, regardless of who counted.
globalThis.inventoryRoundSession = (() => {
  const active = items => items.some(row => row.roundInside || row.roundBase);
  const started = items => items.some(row => row.roundBase);
  const label = row => row?.roundBase ? 'Lẻ · Ngoài kệ' : row?.roundInside ? 'Chẵn · Trong nhà' : '';
  function validate(items) {
    if (!active(items) && !items.some(x=>x.roundWorker || x.roundShelf || x.roundSize)) return;
    const base = new Map(items.filter(x => !x.roundBase).map(x => [x.id,x]));
    const ids = new Set();
    const invalid = () => { throw Error('Danh mục hai đợt không khớp. Hãy tải lại danh mục đầy đủ.'); };
    for (const row of items) {
      if (!row.roundBase) {
        if (row.roundInside !== true || row.id.startsWith('pc-le:')) invalid();
        continue;
      }
      const original = base.get(row.roundBase);
      if (!original || row.roundInside || original.code !== row.code || original.unit !== row.unit ||
          original.name !== row.name || original.lot !== row.lot || original.strength !== row.strength ||
          !/^pc-le:\d+$/.test(row.id) || ids.has(row.id) ||
          (row.roundSize != null && row.roundSize !== items.length - base.size)) invalid();
      ids.add(row.id);
    }
    for (let i=0; i<ids.size; i++) if (!ids.has('pc-le:'+i)) invalid();
    globalThis.inventoryRounds.pairs(items,{});
  }

  function prepare(items, outside) {
    if (!items.length || started(items) || !items.every(x=>x.roundInside) || !outside.length)
      throw Error('Hãy mở đợt Chẵn trước và chọn nhóm cho đợt Lẻ.');
    if (items.length+outside.length>20000)
      throw Error('Hai đợt vượt giới hạn 20.000 dòng kiểm đếm.');
    const base = new Map(items.map(row=>[row.id,row]));
    const extra = outside.map(row => {
      const original = base.get(row.roundBase);
      if (!original || original.code !== row.code || original.name !== row.name ||
          original.unit !== row.unit || original.lot !== row.lot || original.strength !== row.strength ||
          globalThis.pharmaGroups.forItem(original) !== globalThis.pharmaGroups.forItem(row))
        throw Error('Danh mục vừa thay đổi. Hãy mở lại bảng phân công.');
      // Always take the current pack from the original medicine.
      const {roundInside, ...item} = original;
      return {...item, id:row.id,roundBase:row.roundBase,roundShelf:row.roundShelf,
        roundWorker:row.roundWorker,roundSize:outside.length};
    });
    const combined = [...items,...extra];
    validate(combined);
    return combined;
  }

  function liveGroups(items, groups) {
    const extras=new Map(items.filter(x=>x.roundBase).map(x=>[x.roundBase,x.id]));
    const used=new Set();
    const expanded=groups.map(row=>{
      if (!Array.isArray(row?.ids)) return row;
      const ids=new Set(row.ids);
      for (const id of row.ids) if (extras.has(id)) ids.add(extras.get(id));
      for (const id of ids) used.add(id);
      return {...row,ids:[...ids]};
    });
    for(const item of items) {
      if (!used.has(item.id) && extras.has(item.id) && Number.isFinite(item.stock))
        expanded.push({ids:[item.id,extras.get(item.id)],amount:item.stock});
    }
    return expanded;
  }

  function report(items,counts,display) {
    validate(items);
    const opened=started(items),summary=[],details=[],diff=[],assignments=[];
    const rows=globalThis.inventoryRounds.pairs(items,counts);
    for (const pair of rows) {
      const {item,outside,insideCount:a,outsideCount:b}=pair;
      const profile=display(item);
      const complete=opened && pair.complete;
      const total=complete ? pair.actual : '';
      const delta=complete && item.stock!=null ? total-item.stock : '';
      const status=!opened ? 'Chưa mở đợt Lẻ' : !a && outside && !b ? 'Chưa kiểm' :
        !a ? 'Thiếu Trong nhà' : outside && !b ? 'Thiếu Ngoài kệ' :
        delta==='' ? 'Đã kiểm (chưa có tồn máy)' : delta ? 'Cần kiểm lại' : 'Khớp';
      const identity={'Mã dược':item.code,'Tên thuốc':profile.name,'Hàm lượng':profile.strength||'',
        'ĐVT':item.unit,'Phân nhóm':globalThis.pharmaGroups.forItem(item),
        'Kệ kiểm lẻ':outside?.roundShelf||'','Phân công kiểm lẻ':outside?.roundWorker||''};
      const result={...identity,'Tồn máy':item.stock??'','Trong nhà':a?.actual??'','Ngoài kệ':b?.actual??'',
        'Thực kiểm':pair.partial??'','Chênh lệch':delta,'Trạng thái':status,
        'Kiểm lẻ':!opened?'Chưa phân công':outside?'Có':'Không áp dụng',
        'Người kiểm chẵn':a?.by||'','Người kiểm lẻ':b?.by||'',
        'Ghi chú chẵn':a?.note||'','Ghi chú lẻ':b?.note||'',
        'Giờ kiểm chẵn':a?.checkedAt||'','Giờ kiểm lẻ':b?.checkedAt||'',
        'Số lô':item.lot||'','Hạn dùng':item.expiry||'','Hãng sản xuất':profile.manufacturer||'',
        'Mã kiểm kê':item.id,'Vị trí kệ':item.shelf||'','Sheet nguồn':item.sourceSheet||''};
      for (const [key,value] of Object.entries(item.raw??{}))
        if (!(key in result) && !['Thực đếm','Tổng thực kiểm'].includes(key)) result[key]=value;
      summary.push(result);
      if (delta!=='' && delta!==0) diff.push(result);
      if (outside) assignments.push({...identity,'Mã kiểm kê':item.id,'Ngoài kệ':b?.actual??'',
        'Trạng thái':b?'Đã kiểm':'Chưa kiểm'});
      for (const [entry,count] of [[item,a],[outside,b]]) {
        if(!entry || !count) continue;
        details.push({...identity,'Đợt':label(entry),'Mã kiểm kê':entry.id,
          'Số lô':entry.lot||'','Kết quả':count.actual,'Người kiểm':count.by||'',
          'Thời gian kiểm':count.checkedAt||'','Ghi chú':count.note||'',
          ...Object.fromEntries(entry.pack.map((p,i)=>[p.name+' (x'+p.factor+')',count.values[i]]))});
      }
    }
    return {summary,details,diff,assignments,completed:opened?rows.filter(row=>row.complete).length:0};
  }
  return {active,started,label,prepare,validate,liveGroups,report};
})();
if (typeof module!=='undefined') module.exports=globalThis.inventoryRoundSession;
