const el=id=>document.getElementById(id);
const modal=document.querySelector('dialog'), form=modal.querySelector('form');
const day=el('day'), api=globalThis.ttDaily.request;
day.value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
let generation=0, save;
async function load(){
  const version=++generation;
  el('items').replaceChildren();
  try{
    const {rows}=await api('/api/stockDay',{day:day.value});
    if(version!==generation)return;
    el('msg').textContent=rows.length?'':'Chưa có thuốc trong ngày này.';
    for(const r of rows){
      const line=document.createElement('div'), text=document.createElement('span'), detail=document.createElement('small'), button=document.createElement('button');
      text.textContent=[r.name,r.code].filter(Boolean).join(' · ');
      detail.textContent=r.seq==null?'Chưa ghi tồn ban đầu':('Trong kho '+r.warehouse+' · Ngoài kệ '+r.shelf+' · Tổng '+(Math.round((r.warehouse+r.shelf)*1000)/1000)+' '+r.unit+' · Lần ghi '+r.day);
      text.append(detail);button.textContent='Nhập số';button.className='secondary';button.onclick=()=>edit(r);
      line.append(text,button);el('items').append(line);
    }
  }catch(e){if(version===generation)el('msg').textContent=e.message;}
}
function begin(title){
  el('title').textContent=title;el('fields').replaceChildren();el('err').textContent='';modal.showModal();
}
function field(label,type,value=''){
  const wrap=document.createElement('label'), input=document.createElement('input');
  wrap.className='field gap';wrap.textContent=label;input.type=type;input.value=value;input.required=true;
  if(type==='number'){input.min=0;input.step='0.001';input.max=999999999;}
  wrap.append(input);el('fields').append(wrap);return input;
}
function edit(r){
  begin(r.name+' · '+r.unit);
  const initial=r.seq==null?field('Tồn trong kho ban đầu','number'):null;
  const moved=field('Lượng vừa chuyển từ kho ra kệ','number',0);
  const shelf=field('Tổng số vừa đếm ngoài kệ','number');
  const request_id=crypto.randomUUID(),date=day.value;
  save=()=>api('/api/stockSave',{day:date,drug:r.id,seq:r.seq,request_id,numbers:{
    warehouse:initial?.valueAsNumber??null,moved:moved.valueAsNumber,shelf:shelf.valueAsNumber}});
}
el('add').onclick=()=>{
  begin('Thêm thuốc');
  const name=field('Tên thuốc','text'),unit=field('Đơn vị','text'),code=field('Mã thuốc (nếu có)','text');
  code.required=false;
  save=()=>api('/api/drugs',{day:day.value,items:[{name:name.value,code:code.value,unit:unit.value,scope:'shelf'}]});
};
form.onsubmit=async e=>{
  e.preventDefault();const button=form.querySelector('.primary');if(button.disabled)return;
  button.disabled=true;
  try{await save();modal.close();await load();}catch(err){el('err').textContent=err.message;}finally{button.disabled=false;}
};
el('cancel').onclick=()=>modal.close();
day.onchange=load;
window.addEventListener('focus',()=>{if(!modal.open)load();});
el('logout').onclick=async()=>{try{await api('/api/exit',{});location.replace('enter.html');}catch(e){el('msg').textContent=e.message;}};
load();
