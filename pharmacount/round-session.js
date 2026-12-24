'use strict';

// One physical count ID per location. The base row owns the stock target and
// stays the only catalogue entry in the summary, regardless of who counted.
globalThis.inventoryRoundSession = (() => {
  const nxt = typeof module==='undefined' ? inventoryNxt : require('./nxt.js');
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

  function liveGroups(items, groups, useCatalog=true) {
    const extras=new Map(items.filter(x=>x.roundBase).map(x=>[x.roundBase,x.id]));
    const used=new Set();
    const expanded=groups.map(row=>{
      if (!Array.isArray(row?.ids)) return row;
      const ids=new Set(row.ids);
      for (const id of row.ids) if (extras.has(id)) ids.add(extras.get(id));
      for (const id of ids) used.add(id);
      return {...row,ids:[...ids]};
    });
    if (useCatalog) for(const item of items) {
      if (!used.has(item.id) && extras.has(item.id) && Number.isFinite(item.stock))
        expanded.push({ids:[item.id,extras.get(item.id)],amount:item.stock});
    }
    return expanded;
  }

  // Ignore order and expand IDs saved before Lẻ opened. Comparing just the
  // amounts is insufficient if two lots have changed groups.
  function sameBalances(items, first, second) {
    if (first.length!==second.length) return false;
    const signatures=groups=>liveGroups(items,groups,false).map(group=>
      JSON.stringify([group?.amount,Array.isArray(group?.ids)?group.ids.sort():null])).sort();
    const expected=signatures(first);
    return signatures(second).every((key,index)=>key===expected[index]);
  }

  // A report can cover several lots. Never charge its whole balance against
  // each lot, and never substitute an old catalogue balance for a failed match.
  function targets(items, groups) {
    const rows=new Map(items.map(item=>[item.id,item]));
    const result=new Map();
    if (groups==null) {
      for (const item of items) if (!item.roundBase) result.set(item.id,item.stock);
      return result;
    }
    for (const group of groups) {
      if (!Array.isArray(group?.ids) || !Number.isFinite(group.amount) || group.ids.some(id=>!rows.has(id))) continue;
      const bases=new Set(group.ids.map(id=>rows.get(id).roundBase||id));
      for (const id of bases) result.set(id,bases.size===1&&!result.has(id)?group.amount:null);
    }
    return result;
  }

  // A second phone receives only authorised IDs and amounts, not the workbook.
  // Expand pre-existing links when Lẻ is opened after sharing the balances.
  function sharedRows(items, groups, counts) {
    const rows=new Map(items.map(item=>[item.id,item]));
    const expanded=liveGroups(items,groups,false), pending=active(items)&&!started(items);
    const used=new Set(),overlap=new Set();
    for (const group of expanded) {
      if (!Array.isArray(group?.ids)) continue;
      for (const id of group.ids) {
        if (used.has(id)) overlap.add(id);
        used.add(id);
      }
    }
    const result=[];
    for (const group of expanded) {
      if (!Array.isArray(group?.ids) || !group.ids.length || !Number.isFinite(group.amount)) continue;
      const matches=group.ids.map(id=>rows.get(id));
      if (matches.some(item=>!item)) continue;
      const first=matches[0];
      const problem=group.ids.some(id=>overlap.has(id))?'Dòng kiểm thuộc nhiều nhóm tồn':'';
      result.push({id:first.id,code:first.code||'',label:first.name,
        lot:matches.every(item=>item.lot===first.lot)?first.lot||'':'',
        units:new Set([first.unit]),amount:group.amount,matches,
        ...nxt.compareCounts(matches,counts,group.amount,pending,problem)});
    }
    return result;
  }

  function report(items,counts,display,groups=null) {
    validate(items);
    const opened=started(items),summary=[],details=[],diff=[],assignments=[];
    const rows=globalThis.inventoryRounds.pairs(items,counts), balances=targets(items,groups);
    for (const pair of rows) {
      const {item,outside,insideCount:a,outsideCount:b}=pair;
      const profile=display(item);
      const provisional=pair.actual!==null && !pair.complete;
      const stock=balances.get(item.id);
      const delta=pair.actual!==null && stock!=null ? Number((pair.actual-stock).toFixed(9)) : '';
      const status=!opened ? 'Chưa mở đợt Lẻ' : !a && outside && !b ? 'Chưa kiểm' :
        !a ? 'Thiếu Trong nhà' : outside && !b ? 'Thiếu Ngoài kệ' :
        groups && stock===null ? 'Đã kiểm (đối chiếu chung nhiều dòng)' :
        groups && stock===undefined ? 'Đã kiểm (chưa ghép được tồn cuối)' :
        delta==='' ? 'Đã kiểm (chưa có tồn máy)' : delta ? 'Cần kiểm lại' : 'Khớp';
      const identity={'Mã dược':item.code,'Tên thuốc':profile.name,'Hàm lượng':profile.strength||'',
        'ĐVT':item.unit,'Phân nhóm':globalThis.pharmaGroups.forItem(item),
        'Kệ kiểm lẻ':outside?.roundShelf||'','Phân công kiểm lẻ':outside?.roundWorker||''};
      const result={...identity,'Tồn máy':stock??'','Trong nhà':a?.actual??'','Ngoài kệ':b?.actual??'',
        'Thực kiểm':pair.actual??'','Chênh lệch':delta,'Trạng thái':provisional?'Tạm tính · '+status:status,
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
    return {summary,details,diff,assignments,completed:rows.filter(row=>row.complete).length};
  }
  return {active,started,label,prepare,validate,liveGroups,sameBalances,targets,sharedRows,report};
})();
if (typeof module!=='undefined') module.exports=globalThis.inventoryRoundSession;
