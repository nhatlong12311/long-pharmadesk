const el=id=>document.getElementById(id);
const modal=document.querySelector('dialog'), form=modal.querySelector('form');
const day=el('day'), api=globalThis.ttDaily.request;
day.value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
const selectedDay=new URLSearchParams(location.search).get('day');
if(selectedDay && /^\d{4}-\d{2}-\d{2}$/.test(selectedDay)){
  const today=day.value;day.value=selectedDay;if(!day.value)day.value=today;
}
const alphabet=new Intl.Collator('vi',{sensitivity:'accent',numeric:true});
let revision, catalog=[], displayedDay='', closedDay=false;
let generation=0, pending, writing=false, lastSync=0, save;

function controls(enabled, hasRows){
  for(const id of ['receive','closeDay','import'])el(id).disabled=!enabled || !hasRows;
  el('closeDay').hidden=closedDay;
  el('printDay').hidden=!closedDay || !hasRows;
  el('manage').disabled=!enabled;
  el('manage').options[2].disabled=!enabled || !hasRows;
  el('catalogForm').inert=!enabled;
  el('removeForm').inert=!enabled;
}
function showStatus(){
  el('retry').hidden=true;
  el('msg').textContent=closedDay?'Đã chốt ngày '+day.value:catalog.length?'':'Chưa có thuốc trong ngày này.';
}
let cardNotes={};
const sttSettings='kiem-ke-tt.stt-names.v1';
function savedStockNames(){
  try{return JSON.parse(localStorage.getItem(sttSettings)||'{}')??{};}catch{return {};}
}
function applyStockNames(rows){
  const names=savedStockNames();
  return rows.map(row=>names[row.id]?{...row,...names[row.id]}:row);
}
function renderDay(date,data){
  const notesChanged=data.notes && JSON.stringify(cardNotes)!==JSON.stringify(data.notes);
  if(data.notes)cardNotes=data.notes;
  lastSync=Date.now();
  if(data.unchanged || (data.version && revision===data.version && displayedDay===date && closedDay===!!data.closed)){
    showStatus();
    if(notesChanged){renderCards();if(closedDay)renderPrintReport();}
    return;
  }
  const {rows,closed}=data;
  displayedDay=date;
  closedDay=!!closed;
  revision=data.version;
  catalog=applyStockNames(rows).sort((a,b)=>alphabet.compare(a.name,b.name)||alphabet.compare(a.code??'',b.code??''));
  controls(!closed,rows.length);
  if(closed||!rows.length)hideRemove();
  if(!el('removeForm').hidden)fillRemoveChoices();
  if(closed)resetEditor();
  showStatus();
  renderCards();
  if(closedDay)renderPrintReport();
}
function countedStock(row,date){
  const shelf=row.day===date ? row.shelf : null;
  const total=shelf!=null && row.warehouse!=null ? Math.round((row.warehouse+shelf)*1000)/1000 : null;
  const delta=total!=null && row.ending!=null ? Math.round((total-row.ending)*1000)/1000 : null;
  return {shelf,total,delta};
}
function renderPrintReport(){
  const printable=closedDay && displayedDay===day.value && catalog.length>0;
  document.body.classList.toggle('tt-printing',printable);
  const body=el('reportRows');
  if(!printable){
    body.replaceChildren();
    el('reportDate').textContent='';
    return;
  }
  const [year,month,dayNumber]=displayedDay.split('-');
  el('reportDate').textContent='Ngày '+dayNumber+' tháng '+month+' năm '+year;
  const quantity=value=>value==null?'—':value.toLocaleString('vi-VN');
  const rows=document.createDocumentFragment();
  for(const drug of catalog){
    const {shelf,total,delta}=countedStock(drug,displayedDay);
    const difference=delta>0?'+'+quantity(delta):quantity(delta);
    const tr=document.createElement('tr');
    for(const value of [[drug.name,drug.code].filter(Boolean).join(' · '),drug.unit,
        quantity(shelf),quantity(drug.warehouse),quantity(total),quantity(drug.ending),
        difference,cardNotes[drug.id]??'']){
      tr.insertCell().textContent=value;
    }
    rows.append(tr);
  }
  body.replaceChildren(rows);
}
function printClosedDay(){
  if(closedDay && displayedDay===day.value && catalog.length)window.print();
}
el('printDay')?.addEventListener('click',printClosedDay);
function renderCards(){
  const list=document.createDocumentFragment();
  for(const r of catalog){
    const line=document.createElement('div'), text=document.createElement('span'), detail=document.createElement('small'), button=document.createElement('button');
    const name=document.createElement('strong');name.className='drug-name';
    name.textContent=[r.name,r.code].filter(Boolean).join(' · ');text.className='stock-summary';text.append(name);
    const {shelf,total,delta}=countedStock(r,day.value);
    const quantity=value=>value==null?'—':value.toLocaleString('vi-VN')+' '+r.unit;
    const metrics=document.createElement('div');metrics.className='stock-metrics';
    for(const [label,value] of [['Ngoài kệ',shelf],['Trong nhà',r.warehouse],['Tồn thực tế',total]]){
      const cell=document.createElement('div'),caption=document.createElement('small'),number=document.createElement('strong');
      caption.textContent=label;number.textContent=quantity(value);cell.append(caption,number);metrics.append(cell);
    }
    text.append(metrics);
    detail.textContent='Tồn máy · '+quantity(r.ending);
    const badge=document.createElement('b');
    badge.className='reconciliation '+(delta==null?'pending':delta===0?'matched':'different');
    badge.textContent=r.ending==null?'Chờ nhập tồn máy':total==null?'Chờ kiểm đếm':delta===0?'Khớp':(delta>0?'Thừa ':'Thiếu ')+quantity(Math.abs(delta));
    detail.append(' ',badge);
    if(r.incoming!=null)detail.append(' · Nhập từ kho chính '+quantity(r.incoming));
    text.append(detail);
    if(cardNotes[r.id]?.trim()){
      const preview=document.createElement('small');
      preview.className='card-note';
      preview.textContent='Ghi chú · '+cardNotes[r.id];
      text.append(preview);
    }
    line.dataset.search=key(r.name)+' '+key(r.code);
    line.append(text);
    if(!closedDay){
      const open=document.createElement('button');
      open.className='open-count';
      open.setAttribute('aria-label','Kiểm kê '+r.name);
      open.onclick=()=>edit(r);
      line.append(open);
    }
    button.textContent='Ghi chú';button.className='secondary note-button';
    button.onclick=()=>openNote(r);line.append(button);
    list.append(line);
  }
  el('items').replaceChildren(list);
  filterRows();
}
let firstLoadRetry;
async function load(retryInitial=true){
  const date=day.value;
  if(!date || writing || !ttDaily.hasSession() || pending?.date===date)return;
  clearTimeout(firstLoadRetry);
  const id=++generation;
  pending={date,id};
  if(displayedDay!==date){
    displayedDay='';catalog=[];cardNotes={};revision=undefined;closedDay=false;
    controls(false,false);
    renderPrintReport();
    el('items').replaceChildren();
    el('noMatches').hidden=true;
    el('retry').hidden=true;
    el('msg').textContent='Đang tải số tồn…';
  }
  try{
    const data=await api('/api/stockDay',{day:date,knownVersion:revision,includeNotes:true});
    if(id===generation && date===day.value)renderDay(date,data);
  }catch(error){
    if(id===generation && date===day.value){
      el('msg').textContent=(displayedDay?'Đang hiển thị số đã tải. ':'')+error.message;
      el('retry').hidden=false;
      if(!displayedDay && retryInitial===true){
        firstLoadRetry=setTimeout(()=>{
          if(generation===id && day.value===date)load(false);
        },1000);
      }
    }
  }finally{
    if(pending?.id===id)pending=null;
  }
}
async function write(action,payload){
  if(writing)throw Error('Đang ghi số liệu.');
  writing=true;
  ++generation;pending=null;
  day.disabled=true;
  document.querySelector('.tt-catalog').inert=true;
  el('receive').disabled=true;
  el('logout').disabled=true;
  try{
    const data=await api(action,payload);
    if(data.rows && payload.day===day.value)renderDay(payload.day,data);
    return data;
  }finally{
    writing=false;
    day.disabled=false;
    document.querySelector('.tt-catalog').inert=false;
    el('receive').disabled=closedDay || !catalog.length;
    el('logout').disabled=false;
  }
}
function refreshWhenIdle(){
  if(!document.hidden && !modal.open && !writing && !closedDay &&
     el('removeForm').hidden && el('catalogForm').hidden && Date.now()-lastSync>2500)load();
}
el('retry').onclick=load;
window.addEventListener('focus',refreshWhenIdle);
window.addEventListener('online',refreshWhenIdle);
document.addEventListener('visibilitychange',refreshWhenIdle);
window.setInterval(refreshWhenIdle,15000);
function begin(title){
  form.querySelector('.primary').textContent='Ghi';
  form.querySelector('.primary').hidden=false;
  el('title').textContent=title;el('fields').replaceChildren();el('err').textContent='';if(!modal.open)modal.showModal();
}
function field(label,type,value=''){
  const wrap=document.createElement('label'), input=document.createElement('input');
  wrap.className='stock-field';const caption=document.createElement('span');caption.textContent=label;wrap.append(caption);input.type=type;input.value=value;input.required=true;
  if(type==='number'){input.inputMode='decimal';input.min=0;input.step='0.001';input.max=999999999;}
  wrap.append(input);el('fields').append(wrap);return input;
}
async function showPrevious(drug,date,line){
  const previous=new Date(date+'T12:00:00Z');
  previous.setUTCDate(previous.getUTCDate()-1);
  const day=previous.toISOString().slice(0,10);
  const label='Chênh lệch hôm trước ('+day+') · ';
  line.textContent=label+'Đang tải…';
  try{
    const data=await api('/api/stockDay',{day});
    const r=data.rows.find(row=>row.id===drug.id);
    let result='Chưa đủ số liệu';
    if(r?.day===day && [r.warehouse,r.shelf,r.ending].every(v=>v!=null)){
      const delta=Math.round((r.warehouse+r.shelf-r.ending)*1000)/1000;
      result=delta===0?'Khớp':(delta>0?'Thừa ':'Thiếu ')+Math.abs(delta).toLocaleString('vi-VN')+' '+r.unit;
    }
    line.textContent=label+result;
  }catch{line.textContent=label+'Chưa tải được';}
}
async function openNote(r){
  const date=day.value;
  begin('Ghi chú · '+r.name);
  const label=document.createElement('label'),note=document.createElement('textarea');
  label.className='stock-field';label.textContent='Ghi chú ngày '+date;
  note.maxLength=2000;note.rows=2;label.append(note);el('fields').append(label);
  note.disabled=true;form.querySelector('.primary').hidden=true;
  save=()=>{throw Error('Chưa tải được ghi chú.');};
  try{
    const data=await api('/api/noteRead',{day:date,drug:r.id});
    if(!note.isConnected || !modal.open)return;
    note.value=data.note??'';note.disabled=false;note.readOnly=closedDay;
    form.querySelector('.primary').hidden=closedDay;
    save=async()=>{
      const saved=await write('/api/noteSave',{day:date,drug:r.id,previous:data.note,note:note.value});
      if(displayedDay===date){
        cardNotes[r.id]=saved.note;
        renderCards();
      }
    };
    note.focus();
  }catch(error){if(note.isConnected)el('err').textContent=error.message;}
}
function readAdjustment(input){
  const text=input.value.trim().replace(',', '.');
  if(text==='' || text==='-')return 0;
  if(!/^[+-]?(?:\d+(?:\.\d{1,3})?|\.\d{1,3})$/.test(text) || Math.abs(Number(text))>999999999){
    throw Error('Điều chỉnh trong nhà cần là số có tối đa 3 chữ số thập phân, từ -999999999 đến 999999999.');
  }
  return Number(text);
}
function edit(r){
  begin(r.name+' · '+r.unit);
  const prior=document.createElement('p');el('fields').append(prior);
  showPrevious(r,day.value,prior);
  const shelf=field('Ngoài kệ · số đếm thực tế','number',r.day===day.value?r.shelf??'':'');
  const initial=r.seq==null?field('Trong nhà · tồn ban đầu trước lượng nhập từ file','number'):null;
  const adjustment=field('Trong nhà · điều chỉnh cả ngày (+/−)','text',r.adjustment || '-');
  adjustment.required=false;
  adjustment.inputMode='decimal';
  const placeAfterMinus=()=>{if(adjustment.value==='-')adjustment.setSelectionRange(1,1);};
  adjustment.onfocus=placeAfterMinus;
  adjustment.onclick=placeAfterMinus;
  shelf.focus();
  const request_id=crypto.randomUUID(),date=day.value;
  save=()=>write('/api/stockSave',{day:date,drug:r.id,seq:r.seq,request_id,adjustment:readAdjustment(adjustment),numbers:{
    warehouse:initial?.valueAsNumber??null,shelf:shelf.valueAsNumber}});
}
form.onsubmit=async e=>{
  e.preventDefault();const button=form.querySelector('.primary');if(button.disabled)return;
  const label=button.textContent;
  button.disabled=true;el('cancel').disabled=true;button.textContent='Đang ghi…';el('err').textContent='';
  el('fields').inert=true;
  try{
    const result=await save();
    modal.close();
    if(result?.closed)printClosedDay();
  }catch(err){
    el('err').textContent=err.message;
    lastSync=0;
  }finally{
    button.disabled=false;el('cancel').disabled=false;el('fields').inert=false;button.textContent=label;
  }
};
modal.addEventListener('cancel',event=>{if(writing)event.preventDefault();});
modal.addEventListener('close',refreshWhenIdle);
el('cancel').onclick=()=>modal.close();
day.required=true;
day.onchange=()=>{if(!day.value){day.value=displayedDay || new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());}hideRemove();resetEditor();const url=new URL(location.href);url.searchParams.set('day',day.value);history.replaceState(null,'',url);load();};
el('closeDay').onclick=()=>{
  const date=day.value,version=revision;
  begin('Chốt ngày '+date);
  el('fields').textContent='Sau khi chốt, số kiểm kê của ngày này sẽ được khóa và phiếu in sẽ mở.';
  form.querySelector('.primary').textContent='Chốt và in';
  save=()=>write('/api/stockClose',{day:date,version,includeNotes:true});
};
el('logout').onclick=async()=>{try{await api('/api/exit',{});location.replace('enter.html');}catch(e){el('msg').textContent=e.message;}};

const key=v=>String(v??'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('đ','d').replace(/\s+/g,' ');
el('import').onclick=()=>openImport(false);
let spreadsheetLoad;
function loadSpreadsheet(){
  if(window.XLSX)return Promise.resolve(window.XLSX);
  if(!spreadsheetLoad){
    spreadsheetLoad=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='../xlsx.full.min.js';
      script.onload=()=>resolve(window.XLSX);
      script.onerror=()=>{
        script.remove();spreadsheetLoad=null;
        reject(Error('Chưa tải được trình đọc file. Hãy chọn lại file để thử lại.'));
      };
      document.head.append(script);
    });
  }
  return spreadsheetLoad;
}
function sttKey(value){return String(value??'').trim().toUpperCase();}
function sttQuantity(value,line){
  const raw=typeof value==='number'?value:String(value).trim();
  const parsed=typeof raw==='number'?raw:/^\d+(?:,\d{1,3})?$/.test(raw)?Number(raw.replace(',','.')):NaN;
  if(!Number.isFinite(parsed)||parsed<0)throw Error('Số lượng không hợp lệ tại dòng '+line+'.');
  return parsed;
}
function pivotStt(lines,header){
  const columns=lines[header].map(key);
  const id=columns.indexOf('stt'),incoming=columns.indexOf('nhap'),ending=columns.indexOf('ton cuoi'),unit=columns.indexOf('dvt');
  const groups=new Map();let missing=0;
  for(let i=header+1;i<lines.length;i++){
    const row=lines[i];
    if([row[incoming],row[ending]].every(v=>v==null||v===''))continue;
    const code=sttKey(row[id]);
    if(!code){missing++;continue;}
    const group=groups.get(code)??{code,incoming:0,ending:0,unit:String(row[unit]??'').trim()};
    if(key(group.unit)!==key(row[unit]))throw Error('STT '+code+' có nhiều đơn vị tính.');
    group.incoming=Math.round((group.incoming+sttQuantity(row[incoming],i+1))*1000)/1000;
    group.ending=Math.round((group.ending+sttQuantity(row[ending],i+1))*1000)/1000;
    groups.set(code,group);
  }
  return {groups,missing};
}
function catalogNames(xlsx,book){
  const names=new Map();
  for(const sheetName of book.SheetNames){
    const sheet=book.Sheets[sheetName],range=xlsx.utils.decode_range(sheet['!ref']||'A1');
    range.e.c=Math.min(range.e.c,15);
    const rows=xlsx.utils.sheet_to_json(sheet,{header:1,range,defval:''});
    const header=rows.findIndex(r=>key(r[15])==='ma thong tu' && key(r[5])==='ham luong');
    if(header<0)continue;
    for(const r of rows.slice(header+1)){
      const code=sttKey(r[15]),name=String(r[2]??'').trim(),strength=String(r[5]??'').trim();
      if(!code||!name||/^\d+$/.test(name))continue;
      const labels=names.get(code)??new Set();
      labels.add([name,strength].filter(Boolean).join(' '));names.set(code,labels);
    }
  }
  if(!names.size)throw Error('Danh mục cần cột C tên dược, F hàm lượng và P mã thông tư.');
  return names;
}
function reviewStt(container,groups,names,inventory,receiptsOnly){
  const picks=[];
  for(const drug of inventory){
    const fieldset=document.createElement('fieldset'),legend=document.createElement('legend');
    legend.textContent=drug.name+' · '+drug.unit;fieldset.append(legend);
    const select=document.createElement('select');select.setAttribute('aria-label','STT cho '+drug.name);
    select.add(new Option('Bỏ qua thuốc này',''));
    const sameUnit=[...groups.values()].filter(g=>!g.unit||key(g.unit)===key(drug.unit));
    const compact=s=>key(s).replace(/[^a-z0-9]/g,'');
    const target=compact(drug.name);
    function similar(g){return [...(names.get(g.code)??[])].some(label=>target.length>=3 && (compact(label).includes(target)||target.includes(compact(label))));}
    const suggested=sameUnit.filter(similar);
    const rest=sameUnit.filter(g=>!similar(g));
    for(const [list,title] of [[suggested,'Tên tương tự'],[rest,'STT cùng đơn vị']]){
      if(!list.length)continue;
      const group=document.createElement('optgroup');group.label=title;
      for(const g of list){
        const label=[...(names.get(g.code)??[])].join(' / ');
        group.append(new Option(g.code+(label?' · '+label:''),g.code));
      }
      select.append(group);
    }
    select.value=groups.has(sttKey(drug.code))?sttKey(drug.code):'';
    const alias=document.createElement('input');alias.maxLength=150;alias.setAttribute('aria-label','Tên hiển thị');
    const qty=document.createElement('small');
    function update(){
      const g=groups.get(select.value);
      alias.hidden=receiptsOnly||!g;alias.disabled=!g;qty.textContent='';
      if(!g)return;
      const choices=[...(names.get(g.code)??[])];
      alias.value=g.code===sttKey(drug.code)?drug.name:(choices[0]??drug.name);
      qty.textContent='Nhập trả: '+g.incoming+' · Tồn cuối: '+g.ending+(choices.length>1?' · Nhiều tên cùng STT: '+choices.join(' / '):'');
    }
    select.onchange=update;update();fieldset.append(select,alias,qty);container.append(fieldset);
    picks.push({drug,select,alias});
  }
  return ()=>{
    const items=[],seen=new Set();
    for(const {drug,select,alias} of picks){
      const g=groups.get(select.value);if(!g)continue;
      if(seen.has(g.code))throw Error('STT '+g.code+' đã chọn cho hai thuốc.');
      if(!receiptsOnly && g.code!==sttKey(drug.code) && !names.has(g.code))throw Error('Cần file danh mục có mã '+g.code+' để ghép lần đầu.');
      if(!receiptsOnly && !alias.value.trim())throw Error('Điền tên hiển thị cho '+g.code+'.');
      seen.add(g.code);
      items.push(receiptsOnly?{id:drug.id,incoming:g.incoming}:{id:drug.id,stt:g.code,name:alias.value.trim(),previousName:drug.name,previousCode:drug.code,incoming:g.incoming,ending:g.ending});
    }
    if(!items.length)throw Error('Chọn STT cho ít nhất một thuốc cần kiểm.');
    return items;
  };
}

function openImport(receiptsOnly){
  const date=day.value, inventory=catalog;
  begin((receiptsOnly?'Nhập từ kho chính':'Nhập file kho')+' · '+date);
  const file=field('File Excel hoặc CSV','file');
  file.accept='.xls,.xlsx,.csv,.tsv';
  const lookup=field('Danh mục Excel (cần khi ghép STT mới)','file');lookup.required=false;lookup.accept='.xlsx,.xls';
  const preview=document.createElement('p'),review=document.createElement('div');el('fields').append(preview,review);
  let items=[],version=0,collect;
  lookup.onchange=()=>file.onchange();
  file.onchange=async()=>{
    items=[];collect=null;review.replaceChildren();preview.textContent='';el('err').textContent='';
    const id=++version;
    try{
      const f=file.files[0];if(!f)return;
      if(f.size>12*1024*1024)throw Error('File vượt quá 12 MB.');
      const csv=/\.(csv|tsv)$/i.test(f.name);
      preview.textContent='Đang đọc file…';
      const [xlsx,contents]=await Promise.all([loadSpreadsheet(),csv?f.text():f.arrayBuffer()]);
      if(id!==version || !file.isConnected || !modal.open)return;
      const book=xlsx.read(contents,{type:csv?'string':'array',raw:true});
      const byCode=new Map(),byName=new Map();
      for(const row of inventory){
        for(const [map,value] of [[byCode,row.code],[byName,row.name]]){
          const k=key(value);
          map.set(k,map.has(k)?null:row);
        }
      }
      if(id!==version)return;
      for(const name of book.SheetNames){
        const sheet=book.Sheets[name];
        const lines=xlsx.utils.sheet_to_json(sheet,{header:1,defval:''});
        const sttHeader=lines.findIndex(r=>['stt','ton cuoi','nhap'].every(label=>r.map(key).includes(label)));
        if(sttHeader>=0){
          const {groups,missing}=pivotStt(lines,sttHeader);
          const master=lookup.files[0];
          const names=master?catalogNames(xlsx,xlsx.read(await master.arrayBuffer(),{type:'array'})):new Map();
          if(id!==version || !file.isConnected || !modal.open)return;
          collect=reviewStt(review,groups,names,inventory,receiptsOnly);
          preview.textContent=groups.size+' STT sau khi gộp · '+missing+' dòng thiếu STT được bỏ qua. Chọn đúng STT cho từng thuốc cần kiểm. Chỉ các thuốc đã chọn được ghi. Trình duyệt này sẽ nhớ STT và tên hiển thị.';
          return;
        }
        const formatted=xlsx.utils.sheet_to_json(sheet,{header:1,defval:'',raw:false});
        const columns=(row)=>{
          const h=row.map(key),idx=(...labels)=>h.findIndex(v=>labels.includes(v));
          return {code:idx('ma','ma thuoc','ma duoc','ma hang','ma vat tu','ma hang hoa'),name:idx('ten thuoc','ten hang','ten hang hoa','ten duoc','ten vat tu'),incoming:idx('nhap','sl nhap','so luong nhap','nhap trong ky','tong nhap'),ending:idx('ton cuoi','ton cuoi ky','ton cuoi ngay','sl ton cuoi','so luong ton cuoi')};
        };
        const header=lines.findIndex(row=>{const c=columns(row);return Math.max(c.code,c.name)>=0&&c.incoming>=0&&(receiptsOnly||c.ending>=0);});
        if(header<0)continue;
        const c=columns(lines[header]), totals=new Map();let skipped=0;
        for(let i=header+1;i<lines.length;i++){
          const row=lines[i],code=key(formatted[i][c.code]),nm=key(row[c.name]);
          if(!code&&!nm)continue;
          const drug=code?byCode.get(code):byName.get(nm);
          if(drug===undefined){skipped++;continue;}
          if(drug===null)throw Error('Dòng '+(i+1)+' trùng tên. Hãy dùng mã thuốc.');
          const item=totals.get(drug.id)||{id:drug.id,incoming:0,...(c.ending<0?{}:{ending:0})};
          for(const k of (c.ending<0?['incoming']:['incoming','ending'])){
            const raw=row[c[k]],str=String(raw).trim();
            const n=typeof raw==='number'?raw:/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,3})?$/.test(str)?Number(str.replaceAll('.','').replace(',','.')):NaN;
            if(!Number.isFinite(n)||n<0)throw Error('Dòng '+(i+1)+' thiếu hoặc sai số '+(k==='incoming'?'Nhập':'Tồn cuối')+'.');
            item[k]=Math.round((item[k]+n)*1000)/1000;
          }
          totals.set(drug.id,item);
        }
        if(!totals.size)throw Error('Chưa ghép được thuốc nào với danh mục.');
        items=[...totals.values()];
        preview.textContent='Trang '+name+' · '+items.length+' thuốc · bỏ qua '+skipped+' dòng ngoài danh mục. Các dòng cùng thuốc được cộng theo lô. '+(receiptsOnly?'Ghi tổng nhập trong ngày của các thuốc đã ghép.':'Bấm Ghi để thay toàn bộ số liệu file của ngày này.');
        return;
      }
      if(receiptsOnly)throw Error('Cần mã hoặc tên thuốc và cột Nhập.');
      throw Error('Cần cột Mã hoặc Tên thuốc, Nhập và Tồn cuối.');
    }catch(e){if(id===version && file.isConnected && modal.open){preview.textContent='';el('err').textContent=e.message;file.value='';}}
  };
  save=async()=>{
    if(collect){
      const selected=collect();
      const quantities=selected.map(({id,incoming,ending})=>({id,incoming,...(receiptsOnly?{}:{ending})}));
      await write('/api/stockReceipt',{day:date,items:quantities,includeNotes:true});
      if(!receiptsOnly){
        const names=savedStockNames();
        for(const item of selected)names[item.id]={name:item.name,code:item.stt};
        try{localStorage.setItem(sttSettings,JSON.stringify(names));}
        catch{throw Error('Đã ghi số kho, nhưng trình duyệt không lưu được tên hiển thị.');}
        catalog=applyStockNames(catalog).sort((a,b)=>alphabet.compare(a.name,b.name));
        renderCards();
      }
      return;
    }
    if(!items.length)throw Error('Hãy chọn file hợp lệ.');return write(receiptsOnly?'/api/stockReceipt':'/api/stockImport',{day:date,items});};
};

function menuButton(title,action){
  const button=document.createElement('button');
  button.type='button';button.className='secondary';button.textContent=title;button.onclick=action;
  el('fields').append(button);
}
function filterRows(){
  const query=key(el('search').value);
  const lines=Array.from(el('items').children);
  for(const line of lines)line.hidden=!line.dataset.search.includes(query);
  el('noMatches').hidden=!lines.length||lines.some(line=>!line.hidden);
}
el('search').oninput=filterRows;
function fillRemoveChoices(){
  const select=el('removeChoice'), previous=select.value;
  select.replaceChildren(new Option('Chọn thuốc…',''));
  for(const row of catalog)select.add(new Option([row.name,row.code,row.unit].filter(Boolean).join(' · '),row.id));
  if(catalog.some(row=>row.id===previous))select.value=previous;
}
function hideRemove(){
  el('removeForm').hidden=true;el('removeChoice').value='';el('removeError').textContent='';

}
function showRemove(){

  resetEditor();fillRemoveChoices();el('removeForm').hidden=false;
  el('removeChoice').focus();
};
el('removeCancel').onclick=()=>{hideRemove();el('manage').focus();};
el('removeForm').onsubmit=async event=>{
  event.preventDefault();
  const submit=event.currentTarget.querySelector('[type=submit]');
  if(submit.disabled||!el('removeChoice').value)return;
  submit.disabled=true;
  try{
    await write('/api/stockRemove',{day:day.value,drug:el('removeChoice').value});
    hideRemove();el('manage').focus();
  }catch(error){el('removeError').textContent=error.message;}
  finally{submit.disabled=false;}
};
function resetEditor(){
  el('catalogForm').reset();el('catalogForm').hidden=true;el('catalogError').textContent='';
}
el('manage').onchange=event=>{
  const action=event.target.value;
  event.target.value='';
  if(action==='remove'){showRemove();return;}
  if(action!=='add')return;
  hideRemove();el('catalogForm').hidden=false;el('catalogForm').elements.namedItem('name').focus();};
el('catalogCancel').onclick=()=>{resetEditor();el('manage').focus();};
el('catalogForm').onsubmit=async event=>{
  event.preventDefault();
  const editor=event.currentTarget,submit=editor.querySelector('button');
  if(submit.disabled)return;
  submit.disabled=true;el('catalogError').textContent='';
  const item=Object.fromEntries(new FormData(editor));item.scope='shelf';
  try{await write('/api/drugs',{day:day.value,items:[item]});editor.reset();editor.hidden=true;await load();el('manage').focus();}
  catch(e){el('catalogError').textContent=e.message;}
  finally{submit.disabled=false;}
};
el('receive').onclick=()=>{
  begin('Nhập từ kho chính');
  menuButton('Nhập từ file',()=>openImport(true));
  const label=document.createElement('label'),select=document.createElement('select');
  label.textContent='Thuốc';for(const row of catalog)select.add(new Option([row.name,row.code,row.unit].filter(Boolean).join(' · '),row.id));
  label.append(select);el('fields').append(label);
  const amount=field('Số lượng vừa nhận từ kho chính','number');
  const request_id=crypto.randomUUID();
  save=()=>write('/api/stockManual',{day:day.value,drug:select.value,request_id,numbers:{amount:amount.valueAsNumber}});
};

if(!el('countLink') || !el('printDay') || el('compareLink')){
  const url=new URL(location.href);
  if(url.searchParams.get('so-tt-ui')!=='4'){
    url.searchParams.set('so-tt-ui','4');
    location.replace(url);
  }else{
    el('msg').textContent='Trang sổ chưa tải đủ. Hãy tải lại trang.';
  }
}else{
  load();
  window.addEventListener('pageshow',event=>{
    if(event.persisted && !modal.open)load();
  });
}
