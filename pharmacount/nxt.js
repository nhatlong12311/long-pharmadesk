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

  // Never use the loose header normalizer for strengths or brand names.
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
  // Keep decimal marks, salts, dosage forms and release modifiers. Only
  // remove a trailing country in a report, not arbitrary text after a comma.
  const country=/,\s*(?:việt nam|vietnam|đức|germany|pháp|france|ấn độ|india|hàn quốc|korea|mỹ|usa|ý|italy|tây ban nha|thụy sĩ|thụy sỹ|bỉ|hy lạp|anh|áo|ba lan|hà lan|nhật bản|thái lan|đài loan|taiwan|thổ nhĩ kỳ|úc|trung quốc)$/u;
  const cleanDose=value=>exact(value).replace(/(\d),(?=\d)/g,'$1.')
    .replace(/(\d)\s+(?=(?:mcg|mg|ml|g|iu|µg|lít|l)\b|%)/gu,'$1')
    .replace(/\s*([+;/()])\s*/g,'$1').replace(/\s*,\s*/g,',');
  const volumePattern=/(\d+(?:[.,]\d+)?)\s*(ml|lít|lit|l)(?![\p{L}\p{N}])/gu;
  function volumes(text){
    const result=new Set();
    for(const m of exact(text).matchAll(volumePattern)){
      const ml=Number(m[1].replace(',','.'))*(m[2]==='ml'?1:1000);
      if(ml>0 && Number.isFinite(ml))result.add(+ml.toFixed(6));
    }
    return [...result].sort((a,b)=>a-b);
  }
  const catalogFor=(code,unit)=>globalThis.pharmaCatalog?.find({code,unit});
  const lookupStrength=(code,unit)=>String(catalogFor(code,unit)?.strength??'').trim();

  // A concentration per ml is not the volume of an ampoule. Prefer the
  // primary pack, ignoring the number of containers per outer box.
  function packVolume(pack){
    const values=volumes(exact(pack).split(/(?:dung môi|nước cất)/)[0]);
    return values.length===1?values[0]:null;
  }
  function reportStrength(label,unit,code){
    const dose=lookupStrength(code,unit);
    if(dose)return dose;
    const product=presentation(label,unit,'',code);
    if(product==='glypressin-1mg')return '1mg (tương đương Terlipressin 0,86mg)';
    if(product)return label.split(',')[1].trim();
    // For a new code a duplicated dose such as "Cefamandol 1g, 1g"
    // or an explicit dose per container is usable without a catalogue hit.
    const name=cleanDose(exact(label).replace(country,''));
    const withFill=name.match(/(?:^|[ ,])(\d+(?:\.\d+)?(?:mcg|mg|g|iu|µg)\/ml[;,](?:lọ |ống |chai |túi )?\d+(?:\.\d+)?ml)$/u);
    if(withFill)return withFill[1];
    const match=name.match(/(?:^|[ ,])(\d+(?:\.\d+)?(?:mcg|mg|g|iu|µg)(?:\/\d+(?:\.\d+)?ml)?)$/);
    if(match && (match[1].includes('/') || name.slice(0,match.index).endsWith(' '+match[1])))return match[1];
    return '';
  }

  function stockId(label,unit,strength,code,pack){
    if(strength===undefined)return JSON.stringify(['name',exact(label),exact(unit)]);
    const cat=catalogFor(code,unit);
    const box=pack||cat?.packText;
    const size=packVolume(box);
    const product=presentation(label,unit,strength,code);
    if(product)return JSON.stringify(['presentation',product,size]);
    const u=title(unit);
    let name=cleanDose(exact(label).replace(country,''));
    let dose=cleanDose(strength);
    const shown=volumes((name+' '+dose).replace(/\/1ml\b/g,''));
    const volume=size??(shown.length===1?shown[0]:null);
    const liquid=/^(ong|lo|chai|tui|binh|but tiem|bom tiem|ong tiem|ong uong)$/.test(u);
    const concentration=/(?:\/(?:1?ml|l)|%)/.test(dose+' '+name);
    const separate=!dose || (liquid && !volume && concentration) ||
      (liquid && volumes(box).length>1) || (u==='hop' && !box);
    // A matching printed dose can be repeated after a comma, with the
    // country omitted on pharmacy surplus rows. Do not trim other numbers.
    if(dose && name.endsWith(','+dose))name=name.slice(0,-dose.length-1);
    else if(dose && name.endsWith(' '+dose) &&
      (!cat || cleanDose(cat.name)===name.slice(0,-dose.length-1)))
      name=name.slice(0,-dose.length-1);
    // A product whose name already includes the full dose and fill volume
    // may report the total dose alone in the separate strength field.
    if(size && dose.endsWith('/'+size+'ml') && name.endsWith(' '+dose))
      dose=dose.split('/')[0];
    return JSON.stringify(['stock',name,u,dose,volume,u==='hop'?exact(box):'',separate?key(code):'']);
  }

  // Code matches may ignore spelling separators, never a different brand,
  // dosage, release form, unit or fill. Do not use the Q number as a key.
  function codeSignature(label,unit,strength,code,pack){
    const dose=cleanDose(strength);
    let printed=cleanDose(exact(label).replace(country,''));
    if(dose && (printed.endsWith(','+dose)||printed.endsWith(' '+dose)))
      printed=printed.slice(0,-dose.length-1);
    const spelling=printed.replace(/[\s,]+(?=\d)/g,' ')
      .replace(/(?<=\p{L})[.-](?=\p{L})/gu,'').replace(/\s+/g,'');
    const box=pack||catalogFor(code,unit)?.packText;
    return JSON.stringify([key(code),title(unit),dose,volumes(box),title(unit)==='hop'?exact(box):'',spelling]);
  }

  // Resolve both identities before summing. If two labels for A occur
  // alongside B with the same name, the total must not depend on row order.
  // An existing inventory can look up a group but must never join two of them.
  function stockIndex(rows){
    const parents=new Map(),byCode=new Map(),keys=new Map();
    function root(id){
      while(parents.has(id)){
        const next=parents.get(id);
        if(parents.has(next))parents.set(id,parents.get(next));
        id=next;
      }
      return id;
    }
    for(const row of rows){
      const {label,unit,strength,code,packaging}=row;
      const id=stockId(label,unit,strength,code,packaging);
      keys.set(row,id);
      if(strength===undefined)continue;
      const signature=codeSignature(label,unit,strength,code,packaging);
      const other=byCode.get(signature);
      if(other && root(id)!==root(other))parents.set(root(id),root(other));
      byCode.set(signature,id);
    }
    return {
      rowId:row=>root(keys.get(row)),
      itemId(label,unit,strength,code,pack){
        const nameId=root(stockId(label,unit,strength,code,pack));
        const bySignature=byCode.get(codeSignature(label,unit,strength,code,pack));
        return bySignature?root(bySignature):nameId;
      }
    };
  }

  // Flat closing-balance exports may have real headers instead of the
  // shifted hospital layout. Never collapse a physical shelf/lot inventory.
  function flatLayout(grid){
    const header=grid.findIndex(values=>{
      const fields=values.map(title);
      return fields.includes('ma duoc') && fields.includes('ten thuoc') &&
        fields.some(x=>/^(dvt|don vi tinh)$/.test(x)) &&
        fields.some(x=>/^(ton cuoi|ton cuoi ky|ton kho|ton may)$/.test(x)) &&
        fields.every(x=>/^(|stt|ma duoc|ten thuoc|dvt|don vi tinh|ton cuoi|ton cuoi ky|ton kho|ton may|ham luong|nong do ham luong|(?:the tich|dung tich)(?: ml| l)?|quy cach|quy cach dong goi)$/.test(x));
    });
    if(header<0)return null;
    const fields=grid[header].map(title);
    const col=re=>fields.findIndex(x=>re.test(x));
    const volume=col(/^(the tich|dung tich)( ml| l)?$/);
    if(fields.filter(field=>field.startsWith('ton ')).length!==1)return null;
    return {header,stt:col(/^stt$/),code:col(/^ma duoc$/),name:col(/^ten thuoc$/),unit:col(/^(dvt|don vi tinh)$/),
      stock:col(/^ton /),dose:col(/ham luong$/),volume,volumeUnit:fields[volume]?.match(/ (ml|l)$/)?.[1],pack:col(/^quy cach/)};
  }

  // TON KHO MAU prints "Mã dược" over the name in column D.
  // Identify this layout before either generic importer interprets the headings.
  function stockCategory(section,code,stt,hasVaccineSection) {
    const groups=globalThis.pharmaGroups;
    if(section==='vaccine' || (!hasVaccineSection && groups?.isVaccine?.({code})))return 'vaccine';
    if(groups?.isOncology?.({code,stt}))return 'oncology';
    return '';
  }
  function tonKho(sources,stats={}){
    const entries=[];
    stats.excluded=0;
    const layouts=sources.map(s=>flatLayout(s.grid));
    const flat=layouts.length>0&&layouts.every(Boolean);
    let recognized=false;
    for(const [pos,{name,index,grid}] of sources.entries()){
      const columns=flat?layouts[pos]:null;
      const header=columns?columns.header:grid.findIndex(values=>{
        const h=values.map(title);
        return h[2]==='stt'&&h[3]==='ma duoc'&&h[4]==='dvt'&&
          (h[8]==='xuat'||h[9]==='ton cuoi');
      });
      if(header<0)continue;
      recognized=true;
      if(!columns&&title(grid[header][9])!=='ton cuoi')throw Error(name+' thiếu cột J (Tồn cuối).');
      const vaccineHeading=value=>/^(?:vaccins?|vaccines?|vac xin|vacxin)(?: |$)/.test(title(value));
      const hasVaccineSection=!columns && grid.some(r=>!r[1]&&!r[3]&&vaccineHeading(r[0]));
      let section='';
      for(let i=header+1;i<grid.length;i++){
        const row=grid[i], serial=quantity(row[0]);
        if(columns){
          if(!row.some(v=>key(v))||/^(tong|tong cong|cong|total)$/.test(title(row[0])))continue;
        }else if(!Number.isInteger(serial)||serial<1){
          if(serial===null && !row[1] && !row[3])
            section=vaccineHeading(row[0])?'vaccine':'';
          continue;
        }
        const code=key(row[columns?.code??1]),amount=quantity(row[columns?.stock??9]);
        const unit=String(row[columns?.unit??4]??'').trim(),label=String(row[columns?.name??3]??'').trim();
        const at=name+', dòng '+(i+1);
        if(!code||!unit||!label)throw Error(at+' thiếu mã dược, tên thuốc hoặc ĐVT.');
        // FPT can append a second block directly after VAT without a heading.
        if(section==='vaccine' && (title(row[2])==='thu kho'||code==='soinjt201'))section='';
        const category=stockCategory(section,code,columns?row[columns.stt]:row[2],hasVaccineSection);
        if(section==='vaccine' && code==='vatt')section='';
        if(!Number.isSafeInteger(amount)||amount<0)throw Error(at+' có tồn cuối không hợp lệ'+(columns?'.':' ở cột J.'));
        const fileStrength=columns&&String(row[columns.dose]??'').trim();
        const strength=fileStrength||reportStrength(label,unit,code);
        let volume=columns&&String(row[columns.volume]??'').trim();
        if(volume && columns.volumeUnit && /^\d+(?:[.,]\d+)?$/.test(volume))volume+=columns.volumeUnit;
        if(volume && !packVolume(volume))throw Error(at+' cần ghi rõ thể tích kèm đơn vị ml hoặc lít.');
        const pack=columns&&String(row[columns.pack]??'').trim();
        if(volume && packVolume(pack) && packVolume(volume)!==packVolume(pack))
          throw Error(at+' có thể tích khác quy cách đóng gói.');
        const packaging=volume||pack||catalogFor(code,unit)?.packText;
        const fill=packVolume(packaging);
        entries.push({code,label,unit,strength,amount,sourceSheet:name,sourceSheetIndex:index,sourceRow:i+1,
          packaging:packaging||'',fill,...(columns?{flat:true,fileStrength,pack}:{}),...(hasVaccineSection?{vaccine:category==='vaccine'}:{}),...(category?{[category]:true}:{})});
      }
    }
    if(!recognized)return null;
    const result=pivot(entries,true);
    if(!result.length)throw Error('Báo cáo tồn kho không có dòng thuốc.');
    return result;
  }

  // New imports have a single key. Mark saved reports so old backups retain
  // their original interpretation, even after a browser reload.
  function pivot(entries,stock=false){
    const groups=new Map();
    for(const row of entries){
      const code=key(row.code);
      if(!code)throw Error('Thiếu mã dược.');
      if(!groups.has(code))groups.set(code,{...row,code,lot:'',amount:0,pivotBy:'code',
        ...(stock?{codes:[code],sourceCount:0}:{})});
      const group=groups.get(code);
      if(group.unit && row.unit && title(group.unit)!==title(row.unit))
        throw Error('Mã '+code.toUpperCase()+' có nhiều đơn vị tính. Kiểm tra lại file.');
      group.unit ||= row.unit;
      if(stock)group.sourceCount+=row.sourceCount??1;
      if(row.vaccine)group.vaccine=true;
      if(row.oncology)group.oncology=true;
      group.amount+=row.amount;
      if(!Number.isFinite(group.amount)||Math.abs(group.amount)>Number.MAX_SAFE_INTEGER)
        throw Error('Mã '+code.toUpperCase()+' có tổng tồn cuối quá lớn.');
    }
    return [...groups.values()];
  }

  function pivotCatalog(items){
    const groups=new Map(),result=[];
    for(const item of items){
      const code=key(item.code);
      if(!code){result.push(item);continue;}
      if(!groups.has(code)){
        groups.set(code,item);
        result.push(item);
        continue;
      }
      const first=groups.get(code);
      if(globalThis.pharmaGroups?.isVaccine?.(item))first.vaccine=true;
      if(item.oncology)first.oncology=true;
      if(title(first.unit)!==title(item.unit))
        throw Error('Mã '+code.toUpperCase()+' có nhiều đơn vị tính. Kiểm tra lại file.');
      if([first.stock,item.stock].some(n=>n!=null&&(!Number.isSafeInteger(n)||n<0)))
        throw Error('Mã '+code.toUpperCase()+' có tồn máy không hợp lệ.');
      if(item.stock!=null)first.stock=(first.stock??0)+item.stock;
      if(first.lot!==item.lot)first.lot='';
      if(first.expiry!==item.expiry)first.expiry='';
      first.raw={...first.raw,'Số dòng gộp':(Number(first.raw['Số dòng gộp'])||1)+1,
        'Số lô':first.lot,'Hạn dùng':first.expiry,'Tồn máy':first.stock};
    }
    return result;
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
    if(output.length)return pivot(output);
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
    if(rows[0]?.pivotBy==='code'){
      for(const item of items){
        const code=key(item.code);
        if(!byCode.has(code))byCode.set(code,[]);
        byCode.get(code).push(item);
      }
      return pivot(rows,rows[0].sourceCount!==undefined).map(row=>{
        const code=key(row.code), matches=byCode.get(code)||[];
        const units=new Set(row.unit?[title(row.unit)]:[]);
        const problem=!matches.length?'Không tìm thấy mã dược':
          matches.some(item=>item.raw?.['Mã gộp'])?'Danh mục cũ gộp nhiều mã, cần kiểm riêng':'';
        return {...row,id:JSON.stringify([code,'']),matches,units,
          ...compareCounts(matches,counts,row.amount,pending,problem,units)};
      });
    }
    // Legacy reports only. Never apply historical name or presentation
    // aliases to a newly uploaded file.
    const byName=rows[0]?.sourceCount!==undefined;
    const byStrength=byName&&rows[0].strength!==undefined;
    const variants=new Map(), disputed=new Set(),index=byName?stockIndex(rows):null;
    const merged=byName?null:mergedCodes(items,rows);
    for(const original of rows){
      const owner=merged?.get(key(original.code));
      const row=owner&&!original.qCode&&!original.lot?{...original,code:owner}:original;
      const id=byName?index.rowId(row):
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
        const strength=byStrength?(saved || (!source&&(item.strength||item.catalog?.strength)) ||
          reportStrength(source||item.name||'',item.unit,code)):undefined;
        // A previous combined count cannot be apportioned to new strengths or volumes.
        if(byStrength&&source&&item.raw['Số dòng gộp']>1){
          const codes=String(item.raw['Mã gộp']||'').split(' + ').map(key).filter(Boolean);
          const split=new Set(codes.flatMap(c=>[...(aliases.get(c)||[])]));
          const sizes=new Set(codes.map(c=>packVolume(catalogFor(c,item.unit)?.packText)).filter(Boolean));
          const sameName=variants.get(stockId(source,item.unit));
          if(((!codes.length && item.raw['Bao bì đối chiếu']===undefined) || saved===undefined) && sameName?.size>1){
            for(const id of sameName)split.add(id);
          }
          if(split.size>1 || sizes.size>1){
            for(const id of split)disputed.add(id);
            continue;
          }
        }
        const pack=item.raw?.['Bao bì đối chiếu']??item.packText;
        const id=index.itemId(source||item.name,item.unit,strength,code,pack);
        if(groups.has(id)){
          if(!names.has(id))names.set(id,[]);
          names.get(id).push(item);
          continue;
        }
        if(source)continue;
        if(byStrength && aliases.get(code)?.size===1){
          const candidate=groups.get([...aliases.get(code)][0]);
          const stockSize=packVolume(candidate.packaging)||packVolume(catalogFor(code,item.unit)?.packText);
          const itemSize=packVolume(pack)||volumes(item.name)[0];
          if(itemSize && stockSize && stockSize!==itemSize)continue;
          if((strength||saved!==undefined)&&cleanDose(candidate.strength)!==cleanDose(strength))continue;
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
      const problem=disputed.has(group.id)?'Số đếm cũ đã gộp nhiều hàm lượng hoặc thể tích, cần kiểm riêng':
        ambiguous?(byName?'Mã dược thuộc nhiều tên hoặc đơn vị':'Mã dược thuộc nhiều mã Q'):
        overlap?'NXT có cả dòng tổng và dòng theo lô':!matches.length?'Không tìm thấy mã/lô':'';
      output.push({...group,matches,...compareCounts(matches,counts,group.amount,pending,problem,group.units)});
    }
    return output;
  }
  return {sheets,tonKho,read,compare,compareCounts,pivotCatalog};
})();

if(typeof module!=='undefined')module.exports=inventoryNxt;
