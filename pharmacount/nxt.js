'use strict';

const inventoryNxt = (() => {
  const key = value => String(value??'').normalize('NFKC').trim().toLowerCase();
  const title = value => key(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/đ/g,'d').replace(/[^a-z0-9]+/g,' ').trim();

  function quantity(value){
    if(typeof value==='number')return Number.isFinite(value)?value:null;
    const text=String(value??'').trim().replace(/\s/g,'');
    if(!text)return null;
    const normalized=/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)?text.replace(/\./g,'').replace(',','.'):text.replace(',','.');
    return /^-?\d+(\.\d+)?$/.test(normalized)&&Number.isFinite(Number(normalized))?Number(normalized):null;
  }

  function sheets(book,XLSX){
    return book.SheetNames.map((name,index)=>({name,index,sheet:book.Sheets[name],
      grid:XLSX.utils.sheet_to_json(book.Sheets[name],{header:1,defval:''})}));
  }

  // Keep accents, punctuation, doses and country as printed in D. The looser
  // header/search normalizer would also remove decimal separators and %.
  const exact=value=>String(value??'').normalize('NFC').trim().toLowerCase().replace(/\s+/g,' ');
  // Verified equivalent presentations only. Never infer equivalence from a
  // concentration alone (e.g. different ampoule volumes of the same brand).
  const verifiedCodes={
    'glypressin-1mg':['glyprt203','glyprt205'],
    'fleet-enema-133ml':['flenet205','flenet207'],
    'ertapenem-vcp-1g':['ervcpt203','ervcpt205']
  };
  function presentation(label,unit,strength,code){
    const name=exact(label).replace(/\s+/g,''), dose=exact(strength).replace(/\s+/g,'');
    if(verifiedCodes['glypressin-1mg'].includes(key(code)) && title(unit)==='lo' &&
       /^glypressin,?1mg\(tươngđươngterlipressin0,86mg\)(,đức)?$/.test(name) &&
       (!dose || dose==='1mg(tươngđươngterlipressin0,86mg)'))
      return 'glypressin-1mg';
    if(verifiedCodes['fleet-enema-133ml'].includes(key(code)) && title(unit)==='chai' &&
       /^fleetenema,\(19g\+7g\)\/118ml;(118|133)ml,mỹ$/.test(name) &&
       (!dose || /^\(19g\+7g\)\/118ml;(118|133)ml$/.test(dose)))
      return 'fleet-enema-133ml';
    if(verifiedCodes['ertapenem-vcp-1g'].includes(key(code)) && title(unit)==='lo' &&
       name==='ertapenemvcp,1g,việtnam' && (!dose || dose==='1g'))
      return 'ertapenem-vcp-1g';
    return '';
  }
  const stockId=(label,unit,strength,code)=>{
    const product=presentation(label,unit,strength,code);
    if(product)return JSON.stringify(['presentation',product]);
    const parts=['name',exact(label),exact(unit)];
    // Missing property = saved name-only report. Empty string = failed lookup:
    // never equate two different unverified medicines.
    if(strength!==undefined)parts.push(exact(strength)||null,exact(strength)?null:key(code));
    return JSON.stringify(parts);
  };
  const lookupStrength=(code,unit)=>String(globalThis.pharmaCatalog?.find({code,unit})?.strength??'').trim();

  // TON KHO MAU prints "Mã dược" over the name in column D.
  // Identify this layout before either generic importer interprets the headings.
  function stockCategory(section,code,label) {
    // Use the hospital section even when the drug code is new. For reports
    // without headings fall back to the catalogue's LOẠI DƯỢC column.
    const group = section || title(globalThis.pharmaGroups?.category?.(code));
    if (/\bung thu\b/.test(group) && !/\bthuoc dieu hoa mien dich$/.test(group)) return 'oncology';
    if (/^(?:vaccins?|vaccines?|vac xin|vacxin)(?: |$)/.test(group) ||
        /^(?:vaccins?|vaccines?|vac xin|vacxin)(?: |$)/.test(title(label)) ||
        globalThis.pharmaGroups?.isVaccine?.({code})) return 'vaccine';
    return '';
  }
  function tonKho(sources,stats={}){
    const groups=new Map();
    stats.excluded=0;
    const classified=code=>globalThis.pharmaGroups && globalThis.pharmaGroups.name(code)!=='Khác';
    let recognized=false;
    for(const {name,index,grid} of sources){
      const header=grid.findIndex(values=>{
        const h=values.map(title);
        return h[2]==='stt'&&h[3]==='ma duoc'&&h[4]==='dvt'&&
          (h[8]==='xuat'||h[9]==='ton cuoi');
      });
      if(header<0)continue;
      recognized=true;
      if(title(grid[header][9])!=='ton cuoi')throw Error(name+' thiếu cột J (Tồn cuối).');
      let section='';
      for(let i=header+1;i<grid.length;i++){
        const row=grid[i], serial=quantity(row[0]);
        if(!Number.isInteger(serial)||serial<1){
          if (serial===null && title(row[0]) && !row[1] && !row[3]) {
            const heading=title(row[0]);
            section=/\bung thu\b|^(?:vaccins?|vaccines?|vac xin|vacxin)(?: |$)/.test(heading)?heading:'';
          }
          continue;
        }
        const code=key(row[1]),amount=quantity(row[9]);
        const unit=String(row[4]??'').trim(),label=String(row[3]??'').trim();
        const at=name+', dòng '+(i+1);
        if(!code||!unit||!label)throw Error(at+' thiếu mã dược, tên thuốc hoặc ĐVT.');
        const category=stockCategory(section,code,label);
        if(category==='oncology'){stats.excluded++;continue}
        if(!Number.isSafeInteger(amount)||amount<0)throw Error(at+' có tồn cuối không hợp lệ ở cột J.');
        // A merged backup must retain a verified dose even if the local
        // catalogue lacks the representative code. Use only the printed dose.
        const strength=lookupStrength(code,unit) ||
          (presentation(label,unit,'',code)==='glypressin-1mg'?'1mg (tương đương Terlipressin 0,86mg)':
           presentation(label,unit,'',code)?label.split(',')[1].trim():'');
        const id=stockId(label,unit,strength,code);
        const candidate={code,label,unit,strength,sourceSheet:name,sourceSheetIndex:index,sourceRow:i+1};
        if(!groups.has(id))groups.set(id,{...candidate,codes:[],lot:'',amount:0,sourceCount:0});
        const group=groups.get(id);
        if(category==='vaccine')group.vaccine=true;
        // Keep the first code in a numbered group, otherwise the first in the report.
        if(!classified(group.code)&&classified(code))Object.assign(group,candidate);
        if(!group.codes.includes(code))group.codes.push(code);
        group.sourceCount++;
        group.amount+=amount;
        if(!Number.isSafeInteger(group.amount))throw Error(at+' có tổng tồn cuối quá lớn.');
      }
    }
    if(!recognized)return null;
    if(!groups.size)throw Error(stats.excluded?'Không còn thuốc kiểm kê sau khi loại '+stats.excluded+' dòng ung thư.':'Báo cáo tồn kho không có dòng thuốc.');
    return [...groups.values()];
  }

  function read(book,XLSX,stats={}){
    const sources=sheets(book,XLSX),stock=tonKho(sources,stats);
    if(stock)return stock;
    const output=[];
    for(const source of sources){
      const grid=source.grid.filter(row=>row.some(value=>key(value)));
      for(let index=0;index<Math.min(35,grid.length);index++){
        const row=grid[index].map(title);
        // The hospital export's printed column labels are shifted relative to its detail rows.
        if(row[1]==='stt'&&row[2]==='ma duoc'&&row[4]==='dvt'&&
           /^(s luong|sl|so luong)$/.test(row[12]??'')&&row[13]==='thanh tien'){
          const details=grid.slice(index+1).flatMap(values=>{
            const serial=quantity(values[0]),code=key(values[1]),amount=quantity(values[12]);
            if(!Number.isInteger(serial)||serial<1||!code||amount===null)return [];
            return [{code,lot:'',unit:title(values[4]),label:values[2]||'',amount}];
          });
          if(details.length){output.push(...details);break;}
          continue;
        }
        const code=row.includes('ma duoc')?row.indexOf('ma duoc'):
          row.findIndex(v=>/^(ma|ma thuoc|ma hang|ma vat tu|ma san pham|ma vt|ma vt hh|ma hang hoa|ma duoc pham)$/.test(v));
        if(code<0)continue;
        let stock=row.findIndex(v=>/^(ton cuoi ky|ton cuoi|ton kho cuoi ky|cuoi ky|sl ton cuoi ky|sl ton cuoi|so luong ton cuoi ky|so luong ton cuoi|sl cuoi ky|slck|ton kho|ton hien tai|ton)$/.test(v));
        if(stock<0)continue;
        const next=grid[index+1]?.map(title)??[];
        const quantityHeader=v=>/^(sl|so luong|sl ton|luong)$/.test(v);
        let from=index+1;
        if(quantityHeader(next[stock]))from++;
        else if(quantityHeader(next[stock+1])&&!row[stock+1]){stock++;from++;}
        else if(/tien|gia tri/.test(next[stock]??''))continue;
        if(from===index+1&&next.some(quantityHeader)&&!/^sl |^so luong |^slck$/.test(row[stock]))continue;
        const lot=row.findIndex(v=>/^(lo|so lo|lo san xuat|batch|lot)$/.test(v));
        const unit=row.findIndex(v=>/^(dvt|don vi|don vi tinh)$/.test(v));
        const label=row.findIndex(v=>/^ten(?: |$)/.test(v));
        for(const values of grid.slice(from)){
          const codeValue=key(values[code]);
          const amount=quantity(values[stock]);
          if(!codeValue||amount===null||/^(tong|tong cong|cong|total)$/.test(title(codeValue)))continue;
          output.push({code:codeValue,lot:key(values[lot]),unit:title(values[unit]),label:values[label]||'',amount});
        }
        break;
      }
    }
    if(output.length)return output;
    throw Error('Không tìm thấy mã dược và số lượng tồn cuối. Hãy chọn báo cáo TON KHO MAU.');
  }

  // Only used to reopen reports saved before grouping switched to names.
  function itemQ(item){
    const raw=item.raw;
    const q=key(raw?.['Mã Q']??(raw?.['Mã thuốc']||raw?.STT||item.code));
    return /^q\d[\w.-]*$/.test(q)?q.toUpperCase():'';
  }

  // A saved zero starts a comparison. Missing shelves do not contribute a
  // count, and the subtotal stays provisional until all positions are known.
  function compareCounts(matches,counts,amount,pending,problem='',stockUnits=new Set()){
    const unknown=reason=>({actual:null,delta:null,partial:false,reason});
    if(problem)return unknown(problem);
    const units=new Set(matches.map(item=>title(item.unit)).filter(Boolean));
    if(stockUnits.size>1||units.size>1||
        (stockUnits.size&&units.size&&![...stockUnits].every(unit=>units.has(unit))))
      return unknown('Đơn vị tính khác nhau');
    let saved=0,total=0n;
    for(const item of matches){
      const value=counts[item.id]?.actual;
      if(value==null)continue;
      if(!Number.isSafeInteger(value))return unknown('Số đếm không hợp lệ');
      saved++;
      total+=BigInt(value);
    }
    if(!saved)return unknown('Chưa kiểm đủ');
    const actual=Number(total),delta=Number((actual-amount).toFixed(9));
    if(!Number.isSafeInteger(actual)||!Number.isFinite(delta)||Math.abs(delta)>Number.MAX_SAFE_INTEGER)
      return unknown('Vượt giới hạn');
    return {actual,delta,partial:pending||saved<matches.length,reason:delta<0?'Thiếu':delta>0?'Thừa':'Khớp'};
  }

  // A plain NXT file has codes instead of the full TON KHO description.
  // Use saved or verified aliases, leaving lots and Q reports alone.
  function mergedCodes(items,rows){
    const map=new Map(),blocked=new Set();
    for(const row of rows)if(row.lot||row.qCode)blocked.add(key(row.code));
    for(const item of items){
      const code=key(item.code), raw=item.raw;
      const product=presentation(raw?.['Tên theo báo cáo']||item.name,item.unit,
        raw?.['Hàm lượng tra cứu']??item.strength,code);
      const codes=verifiedCodes[product]??(raw?.['Số dòng gộp']>1 ?
        String(raw['Mã gộp']||'').split(' + ').map(key).filter(Boolean):[]);
      if(!codes.includes(code))continue;
      for(const alias of codes){
        if(map.has(alias)&&map.get(alias)!==code)blocked.add(alias);
        map.set(alias,code);
      }
    }
    for(const item of items){
      const code=key(item.code);
      if(map.has(code)&&map.get(code)!==code)blocked.add(code);
    }
    for(const [alias,owner] of map)if(blocked.has(alias)||blocked.has(owner))map.delete(alias);
    return map;
  }

  function compare(rows,items,counts){
    const groups=new Map(), byCode=new Map(), byQ=new Map(), aliases=new Map();
    const pending=items.some(item=>item.roundInside)&&!items.some(item=>item.roundBase);
    const byName=rows[0]?.sourceCount!==undefined;
    const byStrength=byName&&rows[0].strength!==undefined;
    const variants=new Map(), disputed=new Set();
    const merged=byName?null:mergedCodes(items,rows);
    for(const original of rows){
      const owner=merged?.get(key(original.code));
      const row=owner&&!original.qCode&&!original.lot?{...original,code:owner}:original;
      const id=byName?stockId(row.label,row.unit,row.strength,row.code):
        row.qCode?JSON.stringify(['Q',row.qCode]):JSON.stringify([row.code,row.lot]);
      if(byStrength){
        const name=stockId(row.label,row.unit);
        if(!variants.has(name))variants.set(name,new Set());
        variants.get(name).add(id);
      }
      if(!groups.has(id))groups.set(id,{...row,id,amount:0,units:new Set(),...(byName?{sourceCount:0}:{})});
      const group=groups.get(id);
      if(byName){
        // Reopened reports may still contain separate rows from an older import.
        group.sourceCount+=row.sourceCount??1;
        group.codes=[...new Set([...(group.codes||[]),...(row.codes||[])])];
      }
      group.amount+=row.amount;
      if(row.unit)group.units.add(title(row.unit));
      for(const code of row.codes??[]){
        if(!aliases.has(code))aliases.set(code,new Set());
        aliases.get(code).add(id);
      }
    }
    const names=new Map();
    for(const item of items){
      const code=key(item.code);
      if(byName){
        // The original name remains stable even when the catalogue display name
        // or representative changes. Legacy lists can still match a member code.
        const source=item.raw?.['Tên theo báo cáo'];
        const saved=item.raw?.['Hàm lượng tra cứu'];
        const strength=byStrength?(saved??(item.strength||item.catalog?.strength||lookupStrength(code,item.unit))):undefined;
        if(byStrength&&source&&saved===undefined&&item.raw['Số dòng gộp']>1){
          // A previous combined count cannot be apportioned to new strengths.
          const split=variants.get(stockId(source,item.unit));
          if(split?.size>1){
            for(const id of split)disputed.add(id);
            continue;
          }
        }
        const id=stockId(source||item.name,item.unit,strength,code);
        if(groups.has(id)){
          if(!names.has(id))names.set(id,[]);
          names.get(id).push(item);
          continue;
        }
        if(source)continue;
        if(byStrength&&aliases.get(code)?.size===1){
          const candidate=groups.get([...aliases.get(code)][0]);
          if((strength||saved!==undefined)&&exact(candidate.strength)!==exact(strength))continue;
        }
      }else{
        const q=itemQ(item);
        if(q){
          if(!byQ.has(q))byQ.set(q,[]);
          byQ.get(q).push(item);
        }
      }
      if(!byCode.has(code))byCode.set(code,[]);
      byCode.get(code).push(item);
    }
    const output=[];
    for(const group of groups.values()){
      let ambiguous=disputed.has(group.id);
      const matches=byName?(names.get(group.id)??[]):group.codes?[...(byQ.get(group.qCode)??[])]:
        (byCode.get(group.code)??[]).filter(item=>!group.lot||key(item.lot)===group.lot);
      for(const code of new Set(group.codes)){
        for(const item of byCode.get(code)??[]){
          if(!byName&&itemQ(item))continue;
          if(aliases.get(code).size>1)ambiguous=true;
          else matches.push(item);
        }
      }
      const overlap=group.lot?groups.has(JSON.stringify([group.code,''])):
        matches.some(item=>key(item.lot)&&groups.has(JSON.stringify([group.code,key(item.lot)])));
      const problem=disputed.has(group.id)?'Số đếm cũ đã gộp nhiều hàm lượng, cần kiểm riêng':
        ambiguous?(byName?'Mã dược thuộc nhiều tên hoặc đơn vị':'Mã dược thuộc nhiều mã Q'):
        overlap?'NXT có cả dòng tổng và dòng theo lô':!matches.length?'Không tìm thấy mã/lô':'';
      output.push({...group,matches,...compareCounts(matches,counts,group.amount,pending,problem,group.units)});
    }
    return output;
  }
  return {sheets,tonKho,read,compare,compareCounts};
})();

if(typeof module!=='undefined')module.exports=inventoryNxt;
