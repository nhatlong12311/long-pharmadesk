const $=s=>document.querySelector(s);
const dayInput=$('#day'), modal=$('#modal'), body=$('#modalBody');
const shapes={calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>',check:'<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',alert:'<path d="m10.2 4.7-8 14A1.6 1.6 0 0 0 3.6 21h16.8a1.6 1.6 0 0 0 1.4-2.3l-8-14a2.1 2.1 0 0 0-3.6 0Z"/><path d="M12 9v4m0 3v.3"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',list:'<path d="M8 5h11v16H4V5h4"/><rect x="8" y="3" width="7" height="4" rx="1"/><path d="M8 11h7m-7 4h5"/>',plus:'<path d="M12 5v14M5 12h14"/>',search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',book:'<path d="M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1zM12 6v14"/>',chevron:'<path d="m6 9 6 6 6-6"/>',grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',box:'<path d="m12 3 9 5-9 5-9-5zM3 8v9l9 5 9-5V8m-9 5v9M7.5 5.5l9 5"/>',history:'<path d="M3 6v5h5M3.5 10a8.5 8.5 0 1 1 .7 7M12 7v5l4 2"/>',pill:'<path d="m4.5 12.5 8-8a5 5 0 0 1 7 7l-8 8a5 5 0 0 1-7-7zM8 9l7 7"/>',x:'<path d="m6 6 12 12M6 18 18 6"/>'};
const icon=n=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+shapes[n]+'</svg>';
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
const tabs={daily:['Kiểm kê hằng ngày','Theo dõi nhập, xuất và đối chiếu tồn cuối ngày.','grid'],catalog:['Danh mục thuốc','Quản lý thuốc theo đơn vị đếm và phạm vi kiểm kê.','box'],history:['Lịch sử kiểm kê','Mở một ngày để xem lại số liệu và ghi chú xử lý.','history']};
document.querySelectorAll('nav button').forEach(el=>{el.insertAdjacentHTML('afterbegin',icon(tabs[el.dataset.tab][2]));el.onclick=()=>{tab=el.dataset.tab;refresh();};});
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=v=>v==null?'—':Number(v).toLocaleString('vi-VN',{maximumFractionDigits:3});
const sfmt=v=>v>0?'+'+fmt(v):fmt(v);
const dateFmt=v=>v.split('-').reverse().join('/');
const norm=v=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replaceAll('đ','d');
const label={shelf:'Ngoài kệ',whole:'Toàn kho',wait:'Chờ số liệu',ok:'Khớp',diff:'Chênh lệch'};
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
dayInput.value=today;
$('#month').value=today.slice(0,7);
let dayReport=null;
let tab='daily',rows=[],history=[],loadId=0,ready=false,demo=false,started=false,toastTimer,addMode='one';
const mockRows=[
  ['P01','Paracetamol 500 mg','viên','shelf',{opening:32,incoming:20,returned:2,outgoing:14,actual:40,basis:'total',machine:240,reserve:200}],
  ['P02','Omeprazol 20 mg','viên','shelf',{opening:30,incoming:10,returned:0,outgoing:8,actual:30,basis:'total',machine:132,reserve:100,note:'Đếm lại kệ và kiểm tra số đã xuất.'}],
  ['P03','Natri clorid 0,9% 500 ml','chai','whole',{opening:56,incoming:12,returned:0,outgoing:8,actual:60,machine:60}],
  ['P04','Cetirizin 10 mg','viên','shelf',{opening:28,incoming:10,returned:0,basis:'total'}]
];
const mockDB=new Map();
function demoRows(day){return mockRows.map(([id,name,unit,scope,sample])=>{
 const previous=mockDB.get(priorDay(day)+'/'+id)?.actual??(priorDay(day)===today?sample.actual??null:null);
 const saved=mockDB.get(day+'/'+id);
 return {id,code:id,name,unit,scope,previous,revision:saved||day===today?1:0,data:saved??{...blank(),opening:previous,basis:scope==='shelf'?'total':'direct',...(day===today?sample:{})}};
});}
function demoHistory(){const days=new Set([today,...[...mockDB.keys()].map(k=>k.split('/')[0])]);return [...days].sort().reverse().map(day=>{const r=demoRows(day).filter(x=>x.revision);const h={day,total:r.length,ok:0,diff:0,wait:0};r.forEach(x=>h[result(x.data).status]++);return h;});}
async function request(path,data){
 const response=await fetch(path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{cache:'no-store'});
 const value=await response.json().catch(()=>({error:'Không đọc được dữ liệu. Hãy tải lại trang.'}));
 if(response.status===401){location.replace('/');throw Error('Phiên đã hết hạn.');}
 if(!response.ok||value.error) throw Error(value.error||'Chưa lưu được. Vui lòng thử lại.');return value;
}
function toast(msg){$('#toast').textContent=msg;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').textContent='',3300);}
function modeUI(){const btn=$('#modebtn');btn.textContent=demo?'Về sổ thật':'Xem mẫu';$('#demoflag').hidden=!demo;$('#add').innerHTML=icon('plus')+(demo?'Nhập thuốc thật':'Thêm thuốc');}
$('#datebox').insertAdjacentHTML('afterbegin','<button class="modebtn" id="modebtn">Xem mẫu</button>');
$('#heading').insertAdjacentHTML('afterend','<span class="demoflag" id="demoflag" hidden>Dữ liệu mẫu</span>');
$('#modebtn').onclick=()=>{demo=!demo;started=true;refresh();};
dayInput.onchange=()=>{if(!dayInput.value)dayInput.value=today;refresh();};
async function refresh(){
 const token=++loadId;const day=dayInput.value;ready=false;
 $('#heading').textContent=tabs[tab][0];$('#subtitle').textContent=tabs[tab][1];
 document.querySelectorAll('nav button').forEach(el=>{el.classList.toggle('active',el.dataset.tab===tab);el.setAttribute('aria-current',el.dataset.tab===tab?'page':'false');});
 $('#daily').hidden=tab!=='daily';$('#filters').hidden=tab==='history';$('#statusWrap').hidden=tab!=='daily';$('#add').hidden=tab==='history';$('#guide').hidden=tab!=='daily';
 $('#month').hidden=tab!=='history';dayInput.closest('label').hidden=tab==='history';
 $('#import').hidden=demo||tab!=='daily';$('#fileStatus').hidden=true;
 $('#listTitle').textContent={daily:'Bảng kiểm thuốc',catalog:'Danh sách thuốc',history:'Các ngày đã ghi sổ'}[tab];
 $('#errorbar').hidden=true;modeUI();$('#listing').innerHTML='<p class="loading">Đang tải sổ kiểm…</p>';
 try{
   started=true;
   let data,report=null;
   if(tab==='history')data=demo?demoHistory().filter(x=>x.day.startsWith($('#month').value)):(await request('/api/history/'+$('#month').value)).days;
   else if(demo)data=demoRows(day);
   else {const loaded=await request('/api/day/'+day);data=loaded.rows;report=loaded.report;}
   if(token!==loadId)return;if(tab==='history')history=data;else rows=data;
   dayReport=report;ready=true;modeUI();fileStatus();render();
 }catch(e){if(token!==loadId)return;rows=[];history=[];render();$('#listing').innerHTML='<p class="loading">Chưa tải được dữ liệu. <button class="linkbtn" id="retry">Thử lại</button></p>';$('#retry').onclick=refresh;$('#errorbar').textContent=e.message;$('#errorbar').hidden=false;}
}
const head=cols=>'<div class="scroller"><table><thead><tr>'+cols.map(x=>'<th scope="col">'+x+'</th>').join('')+'</tr></thead><tbody>';
const tableEnd='</tbody></table></div>';
const empty=(title,desc,n='box')=>'<div class="empty"><div class="empty-icon">'+icon(n)+'</div><h3>'+title+'</h3><p>'+desc+'</p></div>';
const badge=s=>'<span class="badge '+s+'">'+label[s]+'</span>';
function render(){
 const listing=$('#listing');
 if(tab==='history'){
 listing.innerHTML=history.length?head(['Ngày kiểm','Đã ghi','Khớp','Chênh lệch','Chờ số liệu',''])+history.map(h=>'<tr><td><b>'+dateFmt(h.day)+'</b></td><td>'+h.total+'</td><td>'+h.ok+'</td><td>'+h.diff+'</td><td>'+h.wait+'</td><td><button class="linkbtn" data-day="'+h.day+'">Xem ngày</button></td></tr>').join('')+tableEnd:empty('Chưa có ngày kiểm','Các ngày có phiếu đã lưu sẽ xuất hiện tại đây.','history');return;}
 const count={ok:0,diff:0,wait:0};rows.forEach(x=>count[result(x.data).status]++);const done=count.ok+count.diff,p=rows.length?Math.round(done/rows.length*100):0;
 $('#progressNum').innerHTML=(ready?done:'—')+' <small>/ '+(ready?rows.length:'—')+'</small>';$('#pct').textContent=p+'%';$('#progressRing').style.setProperty('--p',p+'%');
 for(const k of Object.keys(count))$('#'+k+'Count').textContent=ready?count[k]:'—';
 const query=norm($('#query').value.trim()),scope=$('#scope').value,status=tab==='daily'?$('#status').value:'';
 const list=rows.filter(x=>(!query||norm(x.name+' '+x.code).includes(query))&&(!scope||scope===x.scope)&&(!status||status===result(x.data).status));
 let html=head(tab==='daily'?['Thuốc / Đơn vị','Phạm vi','Tồn thực đếm','Tồn đối chiếu','Kết quả','']:['Tên thuốc','Mã thuốc','Đơn vị đếm','Phạm vi kiểm','']);
 for(const x of list){const a=result(x.data);const open='<td><button class="linkbtn" data-drug="'+esc(x.id)+'">'+(tab==='daily'?'Ghi kiểm':'Mở phiếu')+'</button></td>';
 html+=tab==='daily'?'<tr><td><b>'+esc(x.name)+'</b><small>'+esc([x.code,x.unit].filter(Boolean).join(' · '))+'</small></td><td>'+label[x.scope]+'</td><td>'+fmt(x.data.actual)+'</td><td>'+fmt(a.target)+'</td><td>'+badge(a.status)+(a.delta?'<small>'+sfmt(a.delta)+' '+esc(x.unit)+'</small>':'')+'</td>'+open+'</tr>':'<tr><td><b>'+esc(x.name)+'</b></td><td>'+esc(x.code||'—')+'</td><td>'+esc(x.unit)+'</td><td>'+label[x.scope]+'</td>'+open+'</tr>';}
 html+=tableEnd;
 if(tab==='daily'&&list.length)html+=mobileRows(list);
 if(!list.length)html+=rows.length?empty('Không tìm thấy thuốc','Hãy đổi từ khóa hoặc điều kiện lọc.','search'):empty('Chưa có thuốc trong ngày này','Chọn “Thêm thuốc” để nhập từng thuốc hoặc dán danh sách từ Excel.');
 html+='<div class="tablefoot">'+(demo?'Sổ mẫu':'Sổ kiểm')+' · '+dateFmt(dayInput.value)+' · '+list.length+' thuốc</div>';listing.innerHTML=html;
}
for(const s of ['#query','#scope','#status'])$(s).addEventListener('input',()=>{if(ready)render();});
document.querySelectorAll('[data-filter]').forEach(el=>el.onclick=()=>{$('#status').value=$('#status').value===el.dataset.filter?'':el.dataset.filter;render();});
$('#listing').onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.drug)edit(rows.find(x=>x.id===b.dataset.drug));if(b.dataset.day){dayInput.value=b.dataset.day;tab='daily';refresh();}};
function openDialog(title,desc,content,submitLabel){
 body.innerHTML='<form id="form"><div class="modalhead"><div><h2>'+esc(title)+'</h2><small>'+esc(desc)+'</small></div><button type="button" class="close" aria-label="Đóng">'+icon('x')+'</button></div><div class="modalmain">'+content+'<p class="formerror" id="formErr" role="alert"></p></div><div class="modalfoot"><button class="secondary closebtn" type="button">Đóng</button><button type="submit" class="primary">'+submitLabel+'</button></div></form>';
 body.querySelectorAll('.close,.closebtn').forEach(x=>x.onclick=()=>modal.close());if(!modal.open)modal.showModal();
}
function postForm(action){$('#form').onsubmit=async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;$('#formErr').textContent='';try{await action();}catch(err){$('#formErr').textContent=err.message;$('#formErr').scrollIntoView({block:'nearest'});}finally{button.disabled=false;}};}
const input=(id,title,val='',opts='')=>'<label class="field">'+title+'<input id="'+id+'" name="'+id+'" value="'+esc(val)+'" '+opts+'></label>';
function add(){
 const multi=addMode==='many';
 let content='<div class="modes"><button type="button" data-add="one" class="'+(!multi?'on':'')+'">Từng thuốc</button><button type="button" data-add="many" class="'+(multi?'on':'')+'">Dán từ Excel</button></div>';
 if(multi){
 content+='<p class="hint">Dán 4 cột theo thứ tự <b>Tên thuốc, Đơn vị, Phạm vi, Mã thuốc</b>. Mỗi thuốc một dòng. Nhập “Kệ” hoặc “Toàn kho” ở cột phạm vi. Có thể bỏ trống mã.</p><label class="field">Danh sách thuốc<textarea id="paste" class="paste" required placeholder="Tên thuốc&#9;viên&#9;Kệ&#9;Mã thuốc"></textarea></label>';
 }else content+=input('name','Tên thuốc','','required maxlength="150"')+'<div class="fields gap">'+input('unit','Đơn vị đếm','','required maxlength="32" placeholder="viên, ống, chai…"')+input('code','Mã thuốc (nếu có)','','maxlength="60"')+'</div><label class="field selectfield gap">Phạm vi kiểm<select id="newscope"><option value="shelf">Thuốc lẻ ngoài kệ</option><option value="whole">Toàn kho (kho và kệ)</option></select></label>';
 openDialog('Thêm vào sổ thật','Theo dõi từ ngày '+dateFmt(dayInput.value),content,'Thêm thuốc');
 body.querySelectorAll('[data-add]').forEach(x=>x.onclick=()=>{addMode=x.dataset.add;add();});
 postForm(async()=>{
 let items;if(!multi)items=[{name:$('#name').value,unit:$('#unit').value,code:$('#code').value,scope:$('#newscope').value}];
 else items=$('#paste').value.trim().split(/\r?\n/).filter(s=>s.trim()).map((line,i)=>{
 const delimiter=line.includes('\t')?'\t':';';const parts=line.split(delimiter).map(x=>x.trim());const [name,unit,scope,code='']=parts;
 const key=norm(scope||'');const options={'ke':'shelf','ngoai ke':'shelf','thuoc le ngoai ke':'shelf','toan kho':'whole','kho':'whole'};
 if(parts.length>4||!name||!unit||!options[key])throw Error('Dòng '+(i+1)+' chưa đúng định dạng. Kiểm tra tên, đơn vị và phạm vi.');return {name,unit,scope:options[key],code};
 });
 await request('/api/drugs',{day:dayInput.value,items});demo=false;started=true;$('#scope').value='';$('#query').value='';$('#status').value='';modal.close();await refresh();toast('Đã thêm '+items.length+' thuốc vào sổ thật.');
 });
}
$('#add').onclick=()=>{addMode='one';add();};
const numInput=(key,title,value)=>input(key,title,value??'','type="number" inputmode="decimal" min="0" max="999999999" step="0.001" placeholder="Chưa nhập"');
function edit(row){
 if(!row)return;const d={...row.data};const shelf=row.scope==='shelf';
 const scopeName=shelf?'kệ':'toàn kho';
 const compareOptions=[['direct','Tồn máy '+(shelf?'riêng ngoài kệ':'toàn kho')],...(shelf?[['total','Tồn máy tổng cả kho và kệ']]:[]),['sales','Số xuất trong ngày trên máy']];
 let content='<h3>Nhập, xuất trong ngày</h3><p class="hint">Ghi tổng lũy kế trong ngày theo đơn vị '+esc(row.unit)+'.</p><div class="fields">'+numInput('opening','Tồn đầu '+scopeName,d.opening)+numInput('incoming',shelf?'Chuyển từ kho ra kệ':'Nhập từ bên ngoài',d.incoming)+numInput('returned','Nhận hoàn trả',d.returned)+numInput('outgoing','Xuất trong ngày',d.outgoing)+'</div>';
 if(row.previous!=null)content+='<p class="hint">Lần đếm gần nhất'+(row.previousDay?' ('+dateFmt(row.previousDay)+')':'')+': '+fmt(row.previous)+' '+esc(row.unit)+'.</p>';
 if(!demo&&row.suggestedOpening==null&&row.previous!=null)content+='<p class="formerror">Có ngày ghi nhập hoặc hoàn nhưng chưa đủ số xuất. Kiểm tra lại tồn đầu trước khi ghi.</p>';
 if(row.reference)content+='<p class="hint">Tồn máy lấy từ file '+esc(dayReport?.filename)+'.</p>';
 content+='<div class="readout" id="flow"></div><h3>Đối chiếu cuối ngày</h3><label class="field selectfield">Số liệu dùng để đối chiếu<select id="basis">'+compareOptions.map(([v,t])=>'<option value="'+v+'" '+(v===d.basis?'selected':'')+'>'+t+'</option>').join('')+'</select></label><p class="hint" id="basisHint"></p><div class="fields">'+numInput('actual','Thực đếm cuối '+scopeName,d.actual)+numInput('machine','Tồn trên máy',d.machine)+numInput('reserve','Số còn trong kho (không gồm kệ)',d.reserve)+'</div><div class="readout" id="comparison" role="status"></div><label class="field gap">Ghi chú xử lý<textarea id="note" rows="2" maxlength="1200" placeholder="Nguyên nhân chênh lệch hoặc cách xử lý">'+esc(d.note)+'</textarea></label>';
 openDialog(row.name,[demo?'Sổ mẫu':'Phiếu kiểm',dateFmt(dayInput.value),label[row.scope],row.unit].join(' · '),content,demo?'Lưu phiếu mẫu':'Lưu phiếu');
 if(row.reference){$('#machine').readOnly=true;$('#basis').disabled=true;}
 const read=()=>{const values={...blank(),basis:$('#basis').value,note:$('#note').value};for(const k of ['opening','incoming','returned','outgoing','actual','machine','reserve'])values[k]=$('#'+k).value===''?null:$('#'+k).valueAsNumber;
 values.autoOpening=!demo&&row.suggestedOpening!=null&&values.opening===row.suggestedOpening;
 if(values.basis!=='total')values.reserve=null;if(values.basis==='sales')values.machine=null;return values;};
 const update=()=>{const v=read(),r=result(v);$('#machine').closest('label').hidden=v.basis==='sales';$('#reserve').closest('label').hidden=v.basis!=='total';
 $('#basisHint').textContent=v.basis==='total'?'Nhập tồn tổng trên máy và số còn trong kho tại cùng thời điểm. Tồn kệ đối chiếu = tồn tổng − số còn trong kho.':v.basis==='sales'?'Điền số xuất của đúng phạm vi từ báo cáo máy vào ô “Xuất trong ngày”. Phiếu sẽ so thực đếm với tồn dự kiến.':'Nhập tồn cuối trên máy của đúng phạm vi, cùng thời điểm với số đếm.';
 $('#flow').innerHTML='Có thể xuất: <b>'+fmt(r.available)+'</b> · Tồn dự kiến cuối ngày: <b>'+fmt(r.expected)+'</b>';
 const comp=$('#comparison');comp.className='readout '+r.status;
 let info=r.delta==null?'Chờ đủ số liệu đối chiếu.':r.delta===0?'Thực đếm khớp với '+(v.basis==='sales'?'tồn tính từ số xuất máy.':'tồn đối chiếu trên máy.'):(r.delta<0?'Thiếu ':'Thừa ')+fmt(Math.abs(r.delta))+' '+esc(row.unit)+' so với tồn đối chiếu.';
 comp.innerHTML='<b>'+label[r.status]+'</b><p>'+info+'</p>'+(r.target!=null?'<p>Tồn đối chiếu: '+fmt(r.target)+' '+esc(row.unit)+'</p>':'')+(r.flowDelta&&v.basis!=='sales'?'<p>Chênh so với sổ nhập xuất: '+sfmt(r.flowDelta)+' '+esc(row.unit)+'.</p>':'')+(r.invalid?'<p>Phép tính cho tồn âm. Kiểm tra lại số liệu nhập.</p>':'');
 };$('#form').addEventListener('input',update);update();
 postForm(async()=>{const data=read();if(demo)mockDB.set(dayInput.value+'/'+row.id,data);else await request('/api/count',{day:dayInput.value,drug:row.id,revision:row.revision,reportRevision:dayReport?.revision??0,data});modal.close();await refresh();toast(demo?'Đã cập nhật phiên mẫu.':'Đã lưu phiếu kiểm.');});
}

function mobileRows(list){
 return '<div class="phone-rows">'+list.map(r=>{
   const a=result(r.data);
   return '<button class="phone-row" data-drug="'+esc(r.id)+'"><span class="phone-title"><b>'+esc(r.name)+'</b>'+badge(a.status)+'</span><small>'+esc([r.code,label[r.scope],r.unit].filter(Boolean).join(' · '))+'</small><span class="phone-numbers"><span>Thực đếm <b>'+fmt(r.data.actual)+'</b></span><span>Đối chiếu <b>'+fmt(a.target)+'</b></span>'+(a.delta?'<strong>'+sfmt(a.delta)+' '+esc(r.unit)+'</strong>':'')+'</span></button>';
 }).join('')+'</div>';
}
function fileStatus(){
 const bar=$('#fileStatus');bar.hidden=tab!=='daily'||demo||!dayReport;
 if(!bar.hidden)bar.textContent='File ngày '+dateFmt(dayInput.value)+' · '+dayReport.filename+' · '+dayReport.count+' thuốc';
}
$('#month').onchange=()=>{if(!$('#month').value)$('#month').value=today.slice(0,7);refresh();};
$('#logout').onclick=async()=>{try{await request('/api/exit',{});location.replace('/');}catch(e){toast(e.message);}};
modal.addEventListener('close',()=>{if(!demo)refresh();});
async function syncVisible(){
 if(demo||tab!=='daily'||!ready||modal.open||document.hidden)return;
 const version=loadId,day=dayInput.value;
 try{const data=await request('/api/day/'+day);
   if(version===loadId&&!modal.open&&dayInput.value===day&&tab==='daily'&&!demo){
     dayReport=data.report;rows=data.rows;fileStatus();render();
   }
 }catch{}
}
window.addEventListener('focus',syncVisible);setInterval(syncVisible,25000);
refresh();
