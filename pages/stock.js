const el=id=>document.getElementById(id);
const modal=document.querySelector('dialog'), form=modal.querySelector('form');
const day=el('day'), api=globalThis.ttDaily.request;
day.value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
const selectedDay=new URLSearchParams(location.search).get('day');
if(selectedDay && /^\d{4}-\d{2}-\d{2}$/.test(selectedDay)){
  const today=day.value;day.value=selectedDay;if(!day.value)day.value=today;
}
const alphabet=new Intl.Collator('vi',{sensitivity:'accent',numeric:true});
let revision, catalog=[];
let generation=0, save;
async function load(){
  const version=++generation;
  el('remove').disabled=true;el('removeForm').inert=true;el('catalogForm').inert=true;el('receive').disabled=true;
  el('closeDay').disabled=true;el('add').disabled=true;el('import').disabled=true;
  el('items').replaceChildren();
  try{
    const {rows,closed,version:revisionId}=await api('/api/stockDay',{day:day.value});
    if(version!==generation)return;
    el('receive').disabled=closed||!rows.length;
    revision=revisionId;catalog=rows.sort((a,b)=>alphabet.compare(a.name,b.name)||alphabet.compare(a.code??'',b.code??''));el('catalogForm').inert=!!closed;
    el('remove').disabled=closed||!rows.length;el('removeForm').inert=!!closed;
    if(closed||!rows.length)hideRemove();
    if(!el('removeForm').hidden)fillRemoveChoices();
    if(closed)resetEditor();
    el('import').disabled=closed||!rows.length;
    el('closeDay').disabled=closed||!rows.length;el('add').disabled=closed;
    el('msg').textContent=closed?'Đã chốt ngày '+day.value:rows.length?'':'Chưa có thuốc trong ngày này.';
    for(const r of rows){
      const line=document.createElement('div'), text=document.createElement('span'), detail=document.createElement('small'), button=document.createElement('button');
      const name=document.createElement('strong');name.className='drug-name';
      name.textContent=[r.name,r.code].filter(Boolean).join(' · ');text.className='stock-summary';text.append(name);
      const counted=r.day===day.value && r.shelf!=null;
      const total=counted && r.warehouse!=null?Math.round((r.warehouse+r.shelf)*1000)/1000:null;
      const quantity=value=>value==null?'—':value.toLocaleString('vi-VN')+' '+r.unit;
      const metrics=document.createElement('div');metrics.className='stock-metrics';
      for(const [label,value] of [['Ngoài kệ',counted?r.shelf:null],['Trong nhà',r.warehouse],['Tồn thực tế',total]]){
        const cell=document.createElement('div'),caption=document.createElement('small'),number=document.createElement('strong');
        caption.textContent=label;number.textContent=quantity(value);cell.append(caption,number);metrics.append(cell);
      }
      text.append(metrics);
      const delta=r.ending!=null && total!=null?Math.round((total-r.ending)*1000)/1000:null;
      detail.textContent='Tồn máy · '+quantity(r.ending);
      const badge=document.createElement('b');
      badge.className='reconciliation '+(delta==null?'pending':delta===0?'matched':'different');
      badge.textContent=r.ending==null?'Chờ nhập tồn máy':total==null?'Chờ kiểm đếm':delta===0?'Khớp':(delta>0?'Thừa ':'Thiếu ')+quantity(Math.abs(delta));
      detail.append(' ',badge);
      if(r.incoming!=null)detail.append(' · Nhập từ kho chính '+quantity(r.incoming));
      text.append(detail);button.textContent='Nhập số';button.className='secondary';button.onclick=()=>edit(r);
      line.dataset.search=key(r.name)+' '+key(r.code);
      line.append(text);
      if(!closed)line.append(button);
      el('items').append(line);
    }
    filterRows();
  }catch(e){if(version===generation)el('msg').textContent=e.message;}
}
function begin(title){
  form.querySelector('.primary').hidden=false;
  el('title').textContent=title;el('fields').replaceChildren();el('err').textContent='';if(!modal.open)modal.showModal();
}
function field(label,type,value=''){
  const wrap=document.createElement('label'), input=document.createElement('input');
  wrap.className='field gap';wrap.textContent=label;input.type=type;input.value=value;input.required=true;
  if(type==='number'){input.min=0;input.step='0.001';input.max=999999999;}
  wrap.append(input);el('fields').append(wrap);return input;
}
function edit(r){
  begin(r.name+' · '+r.unit);
  const shelf=field('Ngoài kệ · số đếm thực tế','number');
  const initial=r.seq==null?field('Trong nhà · tồn ban đầu trước lượng nhập từ file','number'):null;
  const moved=field('Trong nhà · lượng lấy ra kệ (trừ khỏi tồn)','number',0);
  const machine=field('Tồn máy (Tồn cuối) · '+r.unit,'number',r.ending??'');
  machine.required=false;
  const request_id=crypto.randomUUID(),date=day.value;
  save=()=>api('/api/stockSave',{day:date,drug:r.id,seq:r.seq,request_id,...(machine.value!=='' && machine.valueAsNumber!==r.ending?{ending:machine.valueAsNumber}:{}),numbers:{
    warehouse:initial?.valueAsNumber??null,moved:moved.valueAsNumber,shelf:shelf.valueAsNumber}});
}
form.onsubmit=async e=>{
  e.preventDefault();const button=form.querySelector('.primary');if(button.disabled)return;
  button.disabled=true;
  try{await save();modal.close();await load();}catch(err){el('err').textContent=err.message;}finally{button.disabled=false;}
};
el('cancel').onclick=()=>modal.close();
day.onchange=()=>{hideRemove();resetEditor();const url=new URL(location.href);url.searchParams.set('day',day.value);history.replaceState(null,'',url);load();};
el('closeDay').onclick=()=>{
  const date=day.value,version=revision;
  begin('Chốt ngày '+date);
  el('fields').textContent='Ghi nhận tồn thực tế và kết quả đối chiếu với Tồn cuối. Sau khi chốt, ngày này chỉ còn để xem.';
  save=()=>api('/api/stockClose',{day:date,version});
};
window.addEventListener('focus',()=>{if(!modal.open)load();});
el('logout').onclick=async()=>{try{await api('/api/exit',{});location.replace('enter.html');}catch(e){el('msg').textContent=e.message;}};
load();

const key=v=>String(v??'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('đ','d').replace(/\s+/g,' ');
el('import').onclick=()=>openImport(false);
function openImport(receiptsOnly){
  const date=day.value, inventory=catalog;
  begin((receiptsOnly?'Nhập từ kho chính':'Nhập file kho')+' · '+date);
  const file=field('File Excel hoặc CSV','file');
  file.accept='.xls,.xlsx,.csv,.tsv';
  const preview=document.createElement('p');el('fields').append(preview);
  let items=[],version=0;
  file.onchange=async()=>{
    items=[];preview.textContent='';el('err').textContent='';
    const id=++version;
    try{
      const f=file.files[0];if(!f)return;
      if(f.size>12*1024*1024)throw Error('File vượt quá 12 MB.');
      const csv=/\.(csv|tsv)$/i.test(f.name);
      const book=XLSX.read(csv?await f.text():await f.arrayBuffer(),{type:csv?'string':'array',raw:true});
      if(id!==version)return;
      for(const name of book.SheetNames){
        const sheet=book.Sheets[name];
        const lines=XLSX.utils.sheet_to_json(sheet,{header:1,defval:''});
        const formatted=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:false});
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
          const matches=inventory.filter(r=>code?key(r.code)===code:key(r.name)===nm);
          if(!matches.length){skipped++;continue;}
          if(matches.length!==1)throw Error('Dòng '+(i+1)+' trùng tên. Hãy dùng mã thuốc.');
          const drug=matches[0],item=totals.get(drug.id)||{id:drug.id,incoming:0,...(c.ending<0?{}:{ending:0})};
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
    }catch(e){el('err').textContent=e.message;}
  };
  save=()=>{if(!items.length)throw Error('Hãy chọn file hợp lệ.');return api(receiptsOnly?'/api/stockReceipt':'/api/stockImport',{day:date,items});};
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
  el('remove').setAttribute('aria-expanded','false');
}
el('remove').onclick=()=>{
  if(!el('removeForm').hidden){hideRemove();return;}
  resetEditor();fillRemoveChoices();el('removeForm').hidden=false;
  el('remove').setAttribute('aria-expanded','true');el('removeChoice').focus();
};
el('removeCancel').onclick=()=>{hideRemove();el('remove').focus();};
el('removeForm').onsubmit=async event=>{
  event.preventDefault();
  const submit=event.currentTarget.querySelector('[type=submit]');
  if(submit.disabled||!el('removeChoice').value)return;
  submit.disabled=true;
  try{
    await api('/api/stockRemove',{day:day.value,drug:el('removeChoice').value});
    hideRemove();await load();(el('remove').disabled?el('add'):el('remove')).focus();
  }catch(error){el('removeError').textContent=error.message;}
  finally{submit.disabled=false;}
};
function resetEditor(){
  el('catalogForm').reset();el('catalogForm').hidden=true;el('catalogError').textContent='';
}
el('add').onclick=()=>{hideRemove();el('catalogForm').hidden=false;el('catalogForm').elements.namedItem('name').focus();};
el('catalogCancel').onclick=()=>{resetEditor();el('add').focus();};
el('catalogForm').onsubmit=async event=>{
  event.preventDefault();
  const editor=event.currentTarget,submit=editor.querySelector('button');
  if(submit.disabled)return;
  submit.disabled=true;el('catalogError').textContent='';
  const item=Object.fromEntries(new FormData(editor));item.scope='shelf';
  try{await api('/api/drugs',{day:day.value,items:[item]});editor.reset();editor.hidden=true;await load();el('add').focus();}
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
  save=()=>api('/api/stockManual',{day:day.value,drug:select.value,request_id,numbers:{amount:amount.valueAsNumber}});
};
