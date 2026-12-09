const reportAliases={
 code:['ma thuoc','ma duoc','ma vat tu','ma hang','ma hang hoa','ma sp','ma','drug code','sku'],
 name:['ten thuoc','ten duoc','ten hang hoa','ten hang','ten san pham','ten vat tu','thuoc','drug name'],
 unit:['don vi tinh','dvt','don vi','unit'],
 returns:['nhap tra','nhap hoan tra','nhap hoan','so luong nhap tra','nhap','nhap trong ky','sl nhap','so luong nhap','tong nhap'],
 issued:['xuat','xuat trong ky','sl xuat','so luong xuat','tong xuat','xuat trong ngay'],
 qty:['ton cuoi ky','so luong ton cuoi','so luong ton','ton cuoi ngay','ton cuoi','sl ton','ton kho','ton','ending stock']
};
const reportFields={code:'Mã thuốc',name:'Tên thuốc',unit:'Đơn vị đếm',qty:'Tồn cuối trên máy',returns:'Nhập (nhập trả)',issued:'Xuất trong file'};
const importKey=v=>norm(String(v??'').trim()).replace(/[^a-z0-9]+/g,' ').trim();
const exactName=v=>String(v??'').normalize('NFC').toLocaleLowerCase('vi').replace(/\s+/g,' ').trim();
function quantity(value,locale){
 if(typeof value==='number')return value;
 const s=String(value??'').trim().replace(/[\s\u00a0]/g,'');
 if(!s)return NaN;
 const pattern=locale==='vi'?/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,3})?$/:/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,3})?$/;
 if(!pattern.test(s))return NaN;
 return Number(locale==='vi'?s.replaceAll('.','').replace(',','.'):s.replaceAll(',',''));
}
function makePreview({raw,formatted,header,mapping,inventory,scope,locale,sumLots}){
 const items=new Map(),issues=[],skipped=[],byCode=new Map(),byName=new Map();
 for(const drug of inventory){
   if(drug.code)byCode.set(exactName(drug.code),drug);
   const n=exactName(drug.name);if(!byName.has(n))byName.set(n,[]);byName.get(n).push(drug);
 }
 for(let i=header+1;i<raw.length;i++){
   const line=raw[i]||[],show=formatted[i]||[];
   const code=mapping.code<0?'':exactName(show[mapping.code]??line[mapping.code]);
   const name=mapping.name<0?'':exactName(show[mapping.name]??line[mapping.name]);
   if(!code&&!name)continue;
   const unit=mapping.unit<0?'':exactName(show[mapping.unit]??line[mapping.unit]);
   const options=code?(byCode.has(code)?[byCode.get(code)]:[]):byName.get(name)||[];
   if(!options.length){skipped.push({line:i+1,reason:'ngoài danh mục'});continue;}
   const matches=unit?options.filter(d=>exactName(d.unit)===unit):options;
   if(matches.length!==1){issues.push('Dòng '+(i+1)+': '+(matches.length?'trùng tên, cần mã thuốc':'đơn vị khác danh mục')+'.');continue;}
   const drug=matches[0];
   if(scope==='shelf'&&drug.scope==='whole'){skipped.push({line:i+1,reason:'thuốc kiểm toàn kho'});continue;}
   const prior=items.get(drug.id);
   if(prior&&!sumLots){issues.push('Dòng '+(i+1)+': '+drug.name+' xuất hiện nhiều lần.');continue;}
   const keys=drug.scope==='shelf'?['qty','returns','issued']:['qty'];
   const values={};
   for(const key of keys){
     const col=mapping[key];
     if(col==null||col<0)continue;
     const cell=line[col];
     if(cell==null||String(cell).trim()===''){values[key]=globalThis.ttDaily&&key==='returns'?0:null;continue;}
     const n=quantity(cell,locale);
     if(!Number.isFinite(n)||n<0||n>999999999||Math.abs(n*1000-Math.round(n*1000))>0.00015){
       issues.push('Dòng '+(i+1)+': '+reportFields[key]+' của '+drug.name+' không hợp lệ.');continue;
     }
     values[key]=n;
   }
   if(Object.keys(values).length===0){skipped.push({line:i+1,reason:'thiếu cột cho phạm vi kiểm'});continue;}
   const entry={id:drug.id,name:drug.name,unit:drug.unit,scope,drugScope:drug.scope};
   for(const key of Object.keys(values)){
     // Missing values in any lot leave that total unknown, including on later lots.
     entry[key]=values[key]==null||(prior&&prior[key]==null)?null:rnd((prior?.[key]??0)+values[key]);
     if(entry[key]>999999999)issues.push('Dòng '+(i+1)+': tổng '+reportFields[key]+' vượt giới hạn.');
   }
   items.set(drug.id,entry);
 }
 for(const entry of items.values()){
   if(globalThis.ttDaily && (entry.drugScope==='shelf'?entry.issued:entry.qty)==null){
     issues.push(entry.name+': thiếu '+(entry.drugScope==='shelf'?'số Xuất':'tồn cuối')+' để đối chiếu.');continue;
   }
   if([entry.qty,entry.returns,entry.issued].every(n=>n==null))issues.push(entry.name+': các cột số liệu đã chọn còn trống hoặc thiếu số ở một lô.');
 }
 return {items:[...items.values()],issues,skipped};
}
let readerPromise;
function sheetReader(){
 if(globalThis.XLSX)return Promise.resolve(globalThis.XLSX);
 if(!readerPromise)readerPromise=new Promise((resolve,reject)=>{
  const tag=document.createElement('script');tag.src=globalThis.ttDaily?'../xlsx.full.min.js':'/sheet-reader.js';
  tag.onload=()=>globalThis.XLSX?resolve(globalThis.XLSX):(readerPromise=null,reject(Error('Chưa tải được bộ đọc Excel.')));
  tag.onerror=()=>{readerPromise=null;reject(Error('Chưa tải được bộ đọc Excel. Vui lòng thử lại.'));};
  document.head.append(tag);
 });return readerPromise;
}
const selectField=(id,title,options)=>'<label class="field selectfield">'+title+'<select id="'+id+'">'+options+'</select></label>';
function startImport(){
 if(!ready||demo)return;
 const date=dayInput.value,version=dayReport?.revision??0;
 let book=null,raw=[],formatted=[],preview=null,filename='',generation=0,sheetApi;
 openDialog('Nhập file tồn kho','Ngày đối chiếu '+dateFmt(date),
 '<div class="fileblock"><label class="field">Chọn file từ điện thoại hoặc máy tính<input id="reportFile" type="file" accept=".xlsx,.xls,.csv,.tsv"></label><p class="hint">Excel hoặc CSV, tối đa 12 MB. Thuốc ngoài kệ dùng cột Nhập (nhập trả) và Xuất. Thuốc toàn kho dùng cột Tồn cuối. Ô trống là chưa có số liệu.</p></div><div id="mapping"></div><div id="preview"></div>',
 'Lưu số liệu từ file');
 const save=$('#form button[type=submit]');save.disabled=true;
 function showIssue(msg){$('#formErr').textContent=msg;}
 function detectHeader(){
   let best=0,score=0;for(let i=0;i<Math.min(100,formatted.length);i++){
     const labels=(formatted[i]||[]).map(importKey);
     const points=Object.values(reportAliases).filter(a=>a.some(x=>labels.includes(x))).length;
     if(points>score){score=points;best=i;}
   }return best;
 }
 function setColumns(){
   const h=Number($('#headerRow').value)-1;
   if(!Number.isInteger(h)||h<0||h>=formatted.length){$('#columnPane').innerHTML='';$('#preview').innerHTML='';preview=null;save.disabled=true;return;}
   const heads=formatted[h]||[];
   const options='<option value="-1">Bỏ qua</option>'+Array.from({length:Math.min(heads.length,200)},(_,i)=>'<option value="'+i+'">'+esc(heads[i]||'Cột '+(i+1))+'</option>').join('');
   $('#columnPane').innerHTML='<h3>Chọn cột trong file</h3><div class="mapgrid">'+Object.entries(reportFields).map(([k,t])=>selectField('col_'+k,t,options)).join('')+'</div>';
   for(const [k,aliases] of Object.entries(reportAliases)){
    const keys=heads.map(importKey);let found=-1;
    for(const alias of aliases){const index=keys.indexOf(alias);if(index>=0){found=index;break;}}
    const el=$('#col_'+k);el.value=String(found);el.onchange=recalculate;
   }
   recalculate();
 }
 function recalculate(){
   showIssue('');save.disabled=true;preview=null;const target=$('#preview');
   const c={};for(const k of Object.keys(reportAliases))c[k]=Number($('#col_'+k)?.value??-1);
   if((c.qty<0&&c.returns<0&&c.issued<0)||(c.code<0&&c.name<0)){target.innerHTML='<p class="import-warning">Chọn mã hoặc tên thuốc và ít nhất một cột số liệu. Với phiếu ngoài kệ, chọn Nhập (nhập trả) và Xuất trong file.</p>';return;}
   const picked=Object.values(c).filter(x=>x>=0);
   if(new Set(picked).size!==picked.length){target.innerHTML='<p class="import-warning">Mỗi ô ánh xạ cần một cột riêng.</p>';return;}
   preview=makePreview({raw,formatted,header:Number($('#headerRow').value)-1,mapping:c,inventory:rows,scope:$('#fileScope').value,locale:$('#numLocale').value,sumLots:$('#sumLots').checked});
   const {items,issues,skipped}=preview;
   target.innerHTML='<h3>Xem trước · '+items.length+' thuốc</h3>'+(!items.length?'<p class="import-warning">Chưa ghép được thuốc. Kiểm tra danh mục, mã thuốc và cột đã chọn.</p>':'<div class="previewlist">'+items.map(i=>'<div><span>'+esc(i.name)+' ('+esc(i.unit)+')</span><b>'+(i.drugScope==='shelf'?'Nhập trả '+fmt(globalThis.ttDaily?(i.returns??0):i.returns)+' · Xuất '+fmt(i.issued)+(i.qty!=null?' · Tồn '+fmt(i.qty):''):'Tồn '+fmt(i.qty))+'</b></div>').join('')+'</div>')+
    (skipped.length?'<details class="hint"><summary>Bỏ qua '+skipped.length+' dòng ngoài phạm vi nhập</summary>'+skipped.slice(0,12).map(x=>'Dòng '+x.line+' · '+esc(x.reason)).join('<br>')+'</details>':'')+
    (issues.length?'<div class="import-warning">'+issues.length+' dòng cần kiểm tra.<br>'+issues.slice(0,8).map(esc).join('<br>')+'</div>':'')+
    (version?'<p class="import-warning">Khi lưu, các số liệu từ file cũ ngày '+dateFmt(date)+' sẽ được thay bằng danh sách trên. Số thực đếm và ghi chú được giữ nguyên.</p>':'');
   save.disabled=!!issues.length||!items.length;
 }
 function loadSheet(){
   const sheet=book.Sheets[book.SheetNames[Number($('#sheetTabs').value)]];
   if(!sheet||!sheet['!ref'])throw Error('Trang tính trống.');
   const range=sheetApi.utils.decode_range(sheet['!fullref']||sheet['!ref']);
   if(range.e.r>=30000||range.e.c>=200)throw Error('Trang tính quá lớn. Chọn trang có tối đa 30.000 dòng và 200 cột.');
   const opts={header:1,defval:'',blankrows:true,range:{s:{r:0,c:0},e:range.e}};
   raw=sheetApi.utils.sheet_to_json(sheet,{...opts,raw:true});
   formatted=sheetApi.utils.sheet_to_json(sheet,{...opts,raw:false});
   $('#headerRow').max=String(raw.length);$('#headerRow').value=String(detectHeader()+1);setColumns();
 }
 const chooseSheet=()=>{try{loadSheet();}catch(e){save.disabled=true;preview=null;$('#columnPane').innerHTML='';$('#preview').innerHTML='';showIssue(e.message);}};
 $('#reportFile').onchange=async e=>{
   const file=e.target.files[0];const current=++generation;save.disabled=true;preview=null;$('#mapping').innerHTML='';$('#preview').innerHTML='';showIssue('');if(!file)return;
   try{
    if(file.size>12*1024*1024)throw Error('File vượt quá 12 MB.');
    if(!/\.(xlsx?|csv|tsv)$/i.test(file.name))throw Error('Chọn file XLSX, XLS, CSV hoặc TSV.');
    sheetApi=await sheetReader();const bytes=await file.arrayBuffer();if(current!==generation||!modal.open)return;
    const txt=/\.(csv|tsv)$/i.test(file.name);
    const source=txt?new TextDecoder(new Uint8Array(bytes)[0]===255?'utf-16le':'utf-8').decode(bytes):bytes;
    const parsed=sheetApi.read(source,{type:txt?'string':'array',raw:true,sheetRows:30001,cellHTML:false,cellFormula:false});
    if(!parsed.SheetNames.length)throw Error('File không có trang tính.');
    book=parsed;filename=file.name;
    $('#mapping').innerHTML='<h3>Đọc báo cáo</h3><div class="mapgrid">'+selectField('sheetTabs','Trang tính',book.SheetNames.map((n,i)=>'<option value="'+i+'">'+esc(n)+'</option>').join(''))+
    '<label class="field">Dòng tiêu đề<input id="headerRow" type="number" min="1" step="1"></label>'+selectField('fileScope','Phạm vi tồn trong file','<option value="total">Tổng cả kho và kệ</option><option value="shelf">Chỉ ngoài kệ</option>')+
    selectField('numLocale','Cách ghi số dạng chữ','<option value="vi">1.234,5 (Việt Nam)</option><option value="en">1,234.5 (quốc tế)</option>')+'</div><div id="columnPane"></div><label class="hint"><input id="sumLots" type="checkbox"> Cộng các dòng cùng thuốc nếu file tách theo lô</label>';
    $('#sheetTabs').onchange=chooseSheet;$('#headerRow').oninput=setColumns;
    for(const id of ['#fileScope','#numLocale','#sumLots'])$(id).onchange=recalculate;
    chooseSheet();
   }catch(err){if(current===generation){showIssue(err.message||'Không đọc được file.');save.disabled=true;}}
 };
 postForm(async()=>{
   if(!preview?.items.length||preview.issues.length)throw Error('Cần xem trước file hợp lệ.');
   const n=preview.items.length;await request('/api/report',{day:date,revision:version,filename,items:preview.items.map(({id,qty,scope,returns,issued})=>({id,qty,scope,returns,issued}))});
   modal.close();await refresh();toast('Đã nhập số liệu từ file cho '+n+' thuốc.');
 });
}
$('#import').onclick=startImport;
