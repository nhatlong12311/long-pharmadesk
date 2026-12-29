const el=id=>document.getElementById(id);
const modal=el('stockEditor'), form=modal.querySelector('form');
const calculator=el('countCalculator'), calculatorButton=el('openCalculator');
const day=el('day'), api=globalThis.ttDaily.request;
day.value=todayVN();
const selectedDay=new URLSearchParams(location.search).get('day');
if(selectedDay && /^\d{4}-\d{2}-\d{2}$/.test(selectedDay)){
  const today=day.value;day.value=selectedDay;if(!day.value)day.value=today;
}
const alphabet=new Intl.Collator('vi',{sensitivity:'accent',numeric:true});
let revision, catalogVersion, catalog=[], displayedDay='', closedDay=false;
let generation=0, pending, writing=false, lastSync=0, save;

const sampleDrugs=[
  {"name": "Auropen 3.0", "unit": "Lọ", "codes": ["Q139.822"], "labels": ["Auropennz 3.0 2g + 1g (ngoài file tồn mẫu)"]},
  {"name": "Cefamandol 0,5g", "unit": "Lọ", "codes": ["Q139.893"], "labels": ["Cefamandol 0,5g 0,5g"]},
  {"name": "Cefamandol 2g", "unit": "Lọ", "codes": ["Q139.1866", "Q1572.1421"], "labels": ["Cefamandol 2g 2g (ngoài file tồn mẫu)", "Cefamandol 2G 2000mg (ngoài file tồn mẫu)"]},
  {"name": "Cefoxitin 2000 Tenamyd", "unit": "Lọ", "codes": ["Q139.151"], "labels": ["Cefoxitin 2000 2g"]},
  {"name": "Cefopefast 2g", "unit": "Lọ", "codes": [], "labels": []},
  {"name": "Ceftibiotic 2g", "unit": "Lọ", "codes": ["Q139.924"], "labels": ["Ceftibiotic 2000 2g"]},
  {"name": "Ceftibiotic 1g", "unit": "Lọ", "codes": ["Q139.923"], "labels": ["Ceftibiotic 1000 1g"]},
  {"name": "Ciproven 10mg/ml 20ml", "unit": "Lọ", "codes": ["Q139.1925"], "labels": ["Ciproven 10 mg/ml 10mg/ml; 20ml"]},
  {"name": "Colirex 3MIU", "unit": "Lọ", "codes": ["Q139.1967", "Q1572.1502"], "labels": ["Colirex 3 MIU 3.000.000IU (ngoài file tồn mẫu)", "Colirex 3MIU 3MIU (ngoài file tồn mẫu)"]},
  {"name": "Colistimed 2MIU", "unit": "Lọ", "codes": ["Q2907.283", "Q139.1964", "Q1572.1499"], "labels": ["Colistimed 2.000.000IU (ngoài file tồn mẫu)", "Colistimed 2.000.000IU (ngoài file tồn mẫu)", "Colistimed 2 MIU (ngoài file tồn mẫu)"]},
  {"name": "Colistimed 3MIU", "unit": "Lọ", "codes": ["Q139.1966"], "labels": ["Colistimed 3.000.000IU"]},
  {"name": "Foximcz - 1000 1g", "unit": "Lọ", "codes": ["Q139.914"], "labels": ["Foximcz - 1000 1g"]},
  {"name": "Keyuni 150mg", "unit": "Túi", "codes": ["Q139.2564"], "labels": ["Keyuni 150 3mg/ml; 50ml"]},
  {"name": "Meronem 1g", "unit": "Lọ", "codes": ["Q140.108"], "labels": ["Meronem 1000mg"]},
  {"name": "Tenafathin 2g", "unit": "Lọ", "codes": ["Q2907.152"], "labels": ["Tenafathin 2000 2g"]},
  {"name": "Fentanyl Kalceks 0.1mg/ 2ml", "unit": "Ống", "totalOnly": true, "codes": ["Q994.5"], "labels": ["Fentanyl Kalceks 0,05mg/ml 0.1mg/ 2ml; 2ml"]},
  {"name": "Fentanyl 2ml Braun", "unit": "Ống", "totalOnly": true, "codes": ["Q139.278"], "labels": ["Fentanyl B.Braun 0.1mg/2ml 0,05mg/ml; 2ml"]},
  {"name": "Morphin 10mg/ml A", "unit": "Ống", "totalOnly": true, "codes": ["Q139.2485", "Q1572.1879"], "labels": ["MORPHIN 10mg/ml; 1ml / Morphin (Morphin hydroclorid 10mg/ml) 10mg/ml; 1ml", "Morphin (Morphin hydroclorid 10mg/ml) 10mg/1ml"]},
  {"name": "Morphin 30mg VIÊN", "unit": "Viên", "totalOnly": true, "codes": ["Q139.2486"], "labels": ["Morphin 30mg 30mg"]},
  {"name": "Opiphine 10mg/ml", "unit": "Ống", "totalOnly": true, "codes": ["Q994.1"], "labels": ["Opiphine 10mg/ml"]},
  {"name": "Pethidine 100mg/ 2ml", "unit": "Ống", "totalOnly": true, "codes": ["Q994.2", "Q1572.444"], "labels": ["Pethidine-hameln 50mg/ml 100mg/2ml", "Pethidine-hameln 50mg/ml 100mg/2ml; 2ml"]},
  {"name": "Diazepam 10mg/2ml VN", "unit": "Ống", "totalOnly": true, "codes": ["Q139.2010", "Q139.3086"], "labels": ["Diazepam 10mg/2ml 5mg/ml; 2ml", "Diazepam 10mg/2ml 5mg/ml; 2ml"]},
  {"name": "Diazepam 5mg", "unit": "Viên", "totalOnly": true, "codes": ["Q139.2009", "Q1572.1538", "Q1572.2350"], "labels": ["Diazepam 5mg 5mg (ngoài file tồn mẫu)", "Diazepam 5mg 5mg (ngoài file tồn mẫu)", "Diazepam 5mg 5mg (ngoài file tồn mẫu)"]},
  {"name": "Ephedrine 30mg/ml", "unit": "Ống", "totalOnly": true, "codes": ["Q139.247"], "labels": ["Ephedrine Aguettant 30mg/ml 30mg/ml; 1ml"]},
  {"name": "Ephedrine 3mg/ml 10ml", "unit": "Bơm tiêm", "totalOnly": true, "codes": ["Q139.248"], "labels": ["Ephedrine Aguettant 3mg/ml 3mg/ml; 10ml (ngoài file tồn mẫu)"]},
  {"name": "Etomidate-Lipuro 2mg/ml", "unit": "Ống", "totalOnly": true, "codes": ["Q139.261"], "labels": ["Etomidate-Lipuro 2mg/ml; 10ml"]},
  {"name": "Seduxen 5mg", "unit": "Viên", "totalOnly": true, "codes": ["Q139.212"], "labels": ["Seduxen 5 mg 5mg"]},
  {"name": "Zodalan 5mg/1ml", "unit": "Ống", "totalOnly": true, "codes": ["Q139.2468"], "labels": ["Zodalan 5mg/1ml"]},
  {"name": "FLEXBUMIN", "unit": "Túi", "totalOnly": true, "codes": ["Q139.34"], "labels": ["Flexbumin 20% 10g/50ml"]},
  {"name": "Lovenox 0,4", "unit": "Bơm tiêm", "codes": ["Q2908.44"], "labels": ["Lovenox 4000 anti-Xa IU/0,4ml tương đương 40mg/0,4ml"]},
  {"name": "Lovenox 0,6", "unit": "Bơm tiêm", "codes": ["Q140.104"], "labels": ["Lovenox 6000 anti-Xa IU/0,6ml tương đương 60mg/0,6ml"]},
  {"name": "Noradrenalin ( Pháp)", "unit": "Ống", "codes": ["Q139.500"], "labels": ["Noradrenaline Base Aguettant 1mg/ml 4mg/4ml"]},
  {"name": "SaVi Tenofovir 300mg", "unit": "Viên", "codes": ["Q139.1355"], "labels": ["SaVi Tenofovir 300 300mg"]},
  {"name": "A.T Granisetron 1mg/ml", "unit": "Ống", "codes": ["Q139.2223", "Q139.2222"], "labels": ["A.T Granisetron Inj 1 mg/ml 1mg/ml; 3ml", "A.T Granisetron Inj 1 mg/ml 1mg/ml"]},
  {"name": "Nexium Mups 40mg", "unit": "Viên", "codes": ["Q140.120"], "labels": ["Nexium Mups 40mg"]},
  {"name": "Pantoloc i.v 40mg", "unit": "Lọ", "codes": ["Q140.133", "Q1573.97"], "labels": ["Pantoloc i.v 40mg (ngoài file tồn mẫu)", "PANTOLOC I.V 40mg (ngoài file tồn mẫu)"]},
  {"name": "Pradaxa 110mg", "unit": "Viên", "codes": ["Q140.137"], "labels": ["Pradaxa 110mg"]},
  {"name": "Pradaxa 150mg", "unit": "Viên", "codes": ["Q139.197", "Q140.138"], "labels": ["Pradaxa 150mg", "Pradaxa 150mg"]},
  {"name": "Jardiance 25mg", "unit": "Viên", "codes": ["Q139.241"], "labels": ["Jardiance 25mg"]},
  {"name": "Xarelto 20mg", "unit": "Viên", "codes": ["Q140.191", "Q1573.153"], "labels": ["Xarelto 20 mg (ngoài file tồn mẫu)", "Xarelto 20 mg (ngoài file tồn mẫu)"]},
  {"name": "Pacephene 500mg/50ml", "unit": "Chai", "codes": ["Q139.2626"], "labels": ["Pacephene 500mg/50ml"]}
];
function controls(enabled, hasRows){
  if(el('settings'))el('settings').disabled=!enabled||!hasRows;
  for(const id of ['receive','closeDay','import','catalogManager'])el(id).disabled=!enabled || !hasRows;
  el('closeDay').hidden=closedDay;
  syncTestPrint(enabled && hasRows);
  el('printDay').hidden=!closedDay || !hasRows;
  el('excelDay').hidden=!closedDay || !hasRows;
  el('manage').disabled=!enabled;
  el('manage').querySelector('[value=remove]').disabled=!enabled || !hasRows;
  el('catalogForm').inert=!enabled;
  el('removeForm').inert=!enabled;
}
function showStatus(){
  el('retry').hidden=true;
  el('msg').textContent=closedDay?'Đã chốt ngày '+dateVN(day.value):catalog.length?'':'Chưa có thuốc trong ngày này.';
}
let noticeTimer;
function savedNotice(message=''){
  clearTimeout(noticeTimer);
  el('countSaved').textContent=message;
  if(message)noticeTimer=setTimeout(()=>savedNotice(),2500);
}
let cardNotes={};
// Older browsers may have private STT drafts. Only copy them to the shared
// catalog after an explicit review and save.
function localStockLabels(){
  try{return JSON.parse(localStorage.getItem('kiem-ke-tt.stt-names.v1')||'{}')??{};}
  catch{return {};}
}
// Closed snapshots from before total_only still use the original identifiers.
const directSamples=sampleDrugs.filter(entry=>entry.totalOnly);
const directCodes=new Set(directSamples.flatMap(entry=>entry.codes));
let directNames;
function usesTotalOnly(row){
  if(row.total_only!=null)return row.total_only;
  directNames??=new Set(directSamples.map(entry=>key(entry.name).replaceAll(' ','')));
  return directNames.has(key(row.name).replaceAll(' ','')) ||
    stockCodes(row.code).some(code=>directCodes.has(code));
}
const sortDrugs=(a,b)=>alphabet.compare(a.name,b.name)||alphabet.compare(a.code??'',b.code??'');
function renderDay(date,data){
  const notesChanged=data.notes && JSON.stringify(cardNotes)!==JSON.stringify(data.notes);
  if(data.notes)cardNotes=data.notes;
  lastSync=Date.now();
  if(data.unchanged || (data.version && revision===data.version && displayedDay===date && closedDay===!!data.closed)){
    showStatus();
    if(notesChanged){renderCards();if(closedDay)renderPrintReport();}
    else if(catalog.length)refreshPriorLabels(date);
    return;
  }
  const {rows,closed}=data;
  displayedDay=date;
  closedDay=!!closed;
  revision=data.version;
  catalogVersion=data.catalogVersion;
  catalog=rows.map(row=>({...row,total_only:usesTotalOnly(row)})).sort(sortDrugs);
  controls(!closed,rows.length);
  if(closed||!rows.length)hideRemove();
  if(!el('removeForm').hidden)fillRemoveChoices();
  if(closed)resetEditor();
  showStatus();
  renderCards();
  if(closedDay){
    renderPrintReport();
    resetPrintStatus();
    checkPrintStatus();
  }
}
function countedStock(row,date){
  const shelf=row.day===date ? row.shelf : null;
  const warehouse=row.total_only ? row.warehouse??0 : row.warehouse;
  const total=shelf!=null && warehouse!=null ? Math.round((warehouse+shelf)*1000)/1000 : null;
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
  const rows=document.createDocumentFragment();
  for(const row of reportValues({print:true})){
    const tr=document.createElement('tr');
    for(const value of row)tr.insertCell().textContent=value==null?'—':String(value);
    rows.append(tr);
  }
  body.replaceChildren(rows);
}
function openSampleDrugs(){
  const date=day.value;
  begin('Thêm thuốc từ mẫu KK hằng ngày');
  const choices=[];
  for(const entry of sampleDrugs){
    const box=document.createElement('fieldset'),legend=document.createElement('legend');
    legend.textContent=entry.name;box.append(legend);el('fields').append(box);
    const exists=catalog.some(row=>stockCodes(row.code).some(code=>entry.codes.includes(code)) || key(row.name)===key(entry.name));
    if(exists){legend.append(' · Đã có trong sổ');continue;}
    const inputs=(entry.codes.length?entry.codes:['']).map((code,i)=>{
      const label=document.createElement('label'),input=document.createElement('input');
      input.type='checkbox';input.value=code;input.style.cssText='display:inline-block;width:auto;min-height:0;margin-right:6px';
      label.append(input,code?code+' · '+entry.labels[i]:'Thêm thuốc chưa ghép mã STT');box.append(label);return input;
    });
    choices.push({entry,inputs});
  }
  save=async()=>{
    const items=[];
    for(const {entry,inputs} of choices){
      const codes=inputs.filter(input=>input.checked).map(input=>input.value);
      if(codes.length)items.push({name:entry.name,unit:entry.unit,code:codes.join(' | '),scope:'shelf'});
    }
    if(!items.length)throw Error('Chọn thuốc cần thêm.');
    validateStockCodes([...catalog,...items]);
    await write('/api/drugs',{day:date,items});await load();
    return {notice:'Đã thêm '+items.length+' thuốc'};
  };
}
// Print and export use the first matching sample, even for a row with multiple codes.
const sampleNames=new Map(),sampleCodes=new Map();
function reportRows(){
  if(!sampleNames.size)sampleDrugs.forEach((drug,index)=>{
    const name=key(drug.name);
    if(!sampleNames.has(name))sampleNames.set(name,index);
    for(const code of drug.codes)if(!sampleCodes.has(code))sampleCodes.set(code,index);
  });
  const ranks=new Map();
  for(const row of catalog){
    let rank=sampleNames.get(key(row.name))??sampleDrugs.length;
    for(const code of stockCodes(row.code))rank=Math.min(rank,sampleCodes.get(code)??rank);
    ranks.set(row.id,rank);
  }
  return [...catalog].sort((a,b)=>ranks.get(a.id)-ranks.get(b.id));
}
function reportValues({print=false}={}){
  return reportRows().map(row=>{
    const {total,delta}=countedStock(row,displayedDay);
    const values=[row.name,total,row.ending??null];
    // Match the warehouse receipt, keeping the existing Excel columns intact.
    if(print)values.push(delta==null?null:(delta>0?'+':'')+String(delta));
    values.push(cardNotes[row.id]??'');
    return values;
  });
}
el('excelDay')?.addEventListener('click',async()=>{
  if(!closedDay || day.value!==displayedDay)return;
  const date=displayedDay,values=reportValues(),button=el('excelDay');
  button.disabled=true;
  try{
    const XLSX=await loadSpreadsheet();
    const [year,month,dayNumber]=date.split('-');
    const rows=[['KIỂM KÊ HÀNG NGÀY'],['Ngày '+dayNumber+' tháng '+month+' năm '+year],[],
      ['Tên thuốc','Tồn TT','Tồn máy','Ghi chú'],...values.map(([name,actual,machine,note])=>[name,actual??'—',machine,note])];
    const sheet=XLSX.utils.aoa_to_sheet(rows,{sheetStubs:true});
    sheet['!cols']=[{wch:42},{wch:15},{wch:15},{wch:35}];
    sheet['!merges']=[XLSX.utils.decode_range('A1:D1'),XLSX.utils.decode_range('A2:D2')];
    const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'kiemke');
    const zip=XLSX.CFB.read(new Uint8Array(XLSX.write(book,{type:'array',bookType:'xlsx'})),{type:'array'});
    const file=XLSX.CFB.find(zip,'/xl/worksheets/sheet1.xml');
    const xml=new DOMParser().parseFromString(new TextDecoder().decode(file.content),'application/xml');
    const ns=xml.documentElement.namespaceURI;
    for(const row of xml.getElementsByTagNameNS(ns,'row')){
      const n=Number(row.getAttribute('r'));
      if(n>=4){
        for(const col of ['A','B','C','D']){
          const address=col+n;
          let cell=row.querySelector('[r="'+address+'"]');
          if(!cell){
            cell=xml.createElementNS(ns,'c');cell.setAttribute('r',address);
            const next=[...row.children].find(c=>c.getAttribute('r')>address);
            row.insertBefore(cell,next??null);
          }
        }
      }
      for(const cell of row.children)cell.setAttribute('s',n===1?'1':n===2?'2':n===4?'3':'4');
      if(n===1){row.setAttribute('ht','25');row.setAttribute('customHeight','1');}
    }
    const setup=xml.createElementNS(ns,'pageSetup');
    setup.setAttribute('paperSize','9');setup.setAttribute('orientation','portrait');
    setup.setAttribute('fitToWidth','1');setup.setAttribute('fitToHeight','0');
    xml.documentElement.append(setup);
    let props=xml.getElementsByTagNameNS(ns,'sheetPr')[0];
    if(!props){props=xml.createElementNS(ns,'sheetPr');xml.documentElement.prepend(props);}
    const fit=xml.createElementNS(ns,'pageSetUpPr');fit.setAttribute('fitToPage','1');props.append(fit);
    const put=(path,data)=>{
      const part=XLSX.CFB.find(zip,'/'+path);part.content=new TextEncoder().encode(data);part.size=part.content.length;
    };
    put('xl/worksheets/sheet1.xml',new XMLSerializer().serializeToString(xml));
    const fonts=[['12',false],['16',true],['12',true]].map(([size,bold])=>'<font>'+(bold?'<b/>':'')+'<sz val="'+size+'"/><name val="Times New Roman"/></font>').join('');
    const sides=['left','right','top','bottom'].map(side=>'<'+side+' style="thin"/>').join('');
    const xf=(font,border,alignment)=>'<xf numFmtId="0" fontId="'+font+'" fillId="0" borderId="'+border+'" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center" wrapText="1" '+alignment+'/></xf>';
    put('xl/styles.xml','<styleSheet xmlns="'+ns+'"><fonts count="3">'+fonts+'</fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="2"><border/><border>'+sides+'</border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5">'+[xf(0,0,''),xf(1,0,'horizontal="center"'),xf(2,0,'horizontal="center"'),xf(2,1,'horizontal="center"'),xf(2,1,'')].join('')+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
    const data=XLSX.CFB.write(zip,{type:'buffer',fileType:'zip',compression:true});
    const url=URL.createObjectURL(new Blob([data],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
    const link=document.createElement('a');link.href=url;link.download='KK-hang-ngay-'+date+'.xlsx';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }catch(error){el('msg').textContent='Chưa xuất được Excel. '+error.message;}
  finally{button.disabled=false;}
});

// Keep only the pending test ID, so a reload or a lost reply never sends a new copy.
const testButton=el('printTest'),testProgress=el('testProgress'),cancelTest=el('cancelTest');
const testKey=date=>'kiem-ke-tt.pending-test.'+date;
let testJob,testTimer;
function testMessage(message,warning=false){
  testProgress.hidden=false;
  testProgress.toggleAttribute('data-alert',warning);
  el('testStatus').textContent=message;
}
function syncTestPrint(available){
  testButton.hidden=!available;
  if(!available){
    clearTimeout(testTimer);
    if(closedDay)sessionStorage.removeItem(testKey(displayedDay));
    testJob=null;
    testProgress.hidden=cancelTest.hidden=true;
    return;
  }
  if(testJob)return;
  const requestId=sessionStorage.getItem(testKey(displayedDay));
  testButton.disabled=!!requestId;
  if(requestId){
    testJob={day:displayedDay,requestId};
    testMessage('Đang kiểm tra lệnh in thử…');
    checkTestPrint();
  }
}
function finishTestPrint(){
  sessionStorage.removeItem(testKey(testJob.day));
  testJob=null;
  testButton.disabled=false;
  cancelTest.hidden=true;
}
function checkTestPrint(){
  if(!document.hidden && testJob && !testJob.retry)requestTestPrint('printTestStatus');
}
async function requestTestPrint(action){
  const job=testJob;
  if(!job || job.busy || closedDay || displayedDay!==job.day || day.value!==job.day)return;
  clearTimeout(testTimer);
  job.busy=true;
  job.retry=false;
  testButton.disabled=cancelTest.disabled=true;
  const payload={day:job.day,requestId:job.requestId};
  if(action==='printTest'){
    payload.version=revision;
    payload.printOrder=reportRows().map(row=>row.id);
    testMessage('Đang gửi phiếu in thử đến kho…');
  }
  try{
    const result=await api('/api/'+action,payload);
    if(testJob!==job)return;
    const {state,requestId,online}=result;
    if(!requestId || ![null,'queued','printing','sent','attention','cancelled','expired'].includes(state))throw Error();
    // Concurrent tests can share one canonical job returned by the server.
    job.requestId=requestId;
    sessionStorage.setItem(testKey(job.day),requestId);
    const messages={
      queued:(online?'Đang chờ trạm kho nhận phiếu thử.':'Trạm kho đang ngoại tuyến.')+' Lệnh in thử hết hạn sau 2 phút nếu trạm chưa nhận.',
      printing:'Trạm kho đang xử lý phiếu in thử.',
      sent:'Đã gửi phiếu in thử vào hàng đợi Windows. Kiểm tra bản giấy tại kho.',
      attention:'Chưa xác nhận được kết quả in thử. Kiểm tra máy in kho trước khi thử lại.',
      cancelled:'Đã hủy lệnh in thử.',
      expired:'Lệnh in thử đã hết hạn. Kiểm tra trạm kho rồi chọn “In thử” để gửi lại.',
      null:'Chưa tìm thấy lệnh in thử. Chọn “In thử” để gửi lại cùng lệnh.'
    };
    testMessage(messages[state],state===null || state==='attention' || state==='expired'||(state==='queued'&&!online));
    cancelTest.hidden=state!=='queued';
    if(state===null){
      job.retry=true;
      testButton.disabled=false;
    }else if(state!=='queued' && state!=='printing')finishTestPrint();
  }catch(error){
    if(testJob!==job)return;
    cancelTest.hidden=true;
    if(action==='printTest' && error.uncertain===false){
      testMessage(error.message,true);
      finishTestPrint();
      return;
    }
    testMessage('Chưa xác nhận được lệnh in thử. Sổ sẽ tự kiểm tra lại.',true);
  }finally{
    if(testJob===job){
      job.busy=cancelTest.disabled=false;
      if(!job.retry && !document.hidden)testTimer=setTimeout(checkTestPrint,4000);
    }
  }
}
testButton.onclick=()=>{
  if(writing || closedDay || !catalog.length || day.value!==displayedDay || (testJob&&!testJob.retry))return;
  const date=displayedDay.split('-').reverse().join('/');
  if(!confirm('In 1 phiếu có chữ “IN THỬ” tại kho với số liệu đã lưu ngày '+date+'? Ô chưa kiểm sẽ hiện “—”. Ngày kiểm kê vẫn mở.'))return;
  testJob??={day:displayedDay,requestId:crypto.randomUUID()};
  sessionStorage.setItem(testKey(displayedDay),testJob.requestId);
  requestTestPrint('printTest');
};
cancelTest.onclick=()=>{
  if(confirm('Hủy lệnh in thử đang chờ ở kho?'))requestTestPrint('printTestCancel');
};
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)clearTimeout(testTimer);
  else checkTestPrint();
});
window.addEventListener('online',checkTestPrint);

// A close queues one official sheet. Further copies require an explicit
// confirmation and the current server-issued version of that exact print job.
const printProgress=el('printProgress'),printButton=el('printDay');
const reprintButton=el('reprint');
let printState,printVersion,printTimer,printCheckId=0,changingPrint=false;
const isClosed=date=>closedDay && displayedDay===date && day.value===date && catalog.length>0;
function resetPrintStatus(){
  ++printCheckId;
  clearTimeout(printTimer);
  printState=printVersion=undefined;
  reprintButton.hidden=true;
  changingPrint=false;
  printProgress.hidden=!closedDay;
  printProgress.removeAttribute('data-alert');
  el('printStatus').textContent='Đang kiểm tra lệnh in ở kho…';
  el('printCheck').hidden=true;
  printButton.textContent='In phiếu';
  printButton.disabled=true;
}
async function warehouseStatus(date){
  const data=await api('/api/printStatus',{day:date,includeVersion:true});
  if(typeof data.paired!=='boolean' || typeof data.online!=='boolean' ||
    ![null,'queued','printing','sent','attention','cancelled'].includes(data.state))throw Error();
  return data;
}
function showPrintStatus({state,paired,online,version}){
  const messages={
    queued:online?'Phiếu đang chờ trạm in kho nhận.':'Trạm in kho đang ngoại tuyến. Phiếu sẽ tự in khi trạm kết nối lại.',
    printing:'Trạm kho đang xử lý phiếu. Vui lòng chờ xác nhận.',
    sent:'Trạm kho đã gửi phiếu vào hàng đợi Windows. Kiểm tra bản giấy trước khi in lại.',
    attention:'Chưa xác nhận được kết quả in. Kiểm tra máy in kho trước khi in lại.',
    cancelled:'Đã hủy lệnh in ở kho. Có thể in phiếu tại đây.',
    null:paired?'Ngày này không có lệnh in ở kho.':'Chưa kết nối máy in kho. Chọn “In phiếu” để in tại đây.'
  };
  printState=state;
  printVersion=version;
  reprintButton.hidden=!paired || !version || state==='queued' || state==='printing';
  reprintButton.disabled=false;
  reprintButton.textContent=state===null?'Gửi in cho trạm':'Gửi in lại cho trạm';
  printProgress.toggleAttribute('data-alert',state==='attention'||(state==='queued'&&!online));
  el('printStatus').textContent=messages[state];
  el('printCheck').hidden=true;
  printButton.disabled=state==='printing';
  printButton.textContent=paired || state?'In tại đây':'In phiếu';
}
async function checkPrintStatus(){
  const date=displayedDay;
  if(!isClosed(date) || document.hidden || changingPrint)return;
  clearTimeout(printTimer);
  const id=++printCheckId;
  try{
    const data=await warehouseStatus(date);
    if(id!==printCheckId || !isClosed(date))return;
    showPrintStatus(data);
    if(data.state==='queued'||data.state==='printing')printTimer=setTimeout(checkPrintStatus,5000);
  }catch{
    if(id!==printCheckId || !isClosed(date))return;
    printState=printVersion=undefined;
    reprintButton.hidden=true;
    printButton.disabled=true;
    printProgress.setAttribute('data-alert','');
    el('printStatus').textContent='Đã chốt ngày. Chưa kiểm tra được lệnh in ở kho.';
    el('printCheck').hidden=false;
    printTimer=setTimeout(checkPrintStatus,15000);
  }
}
el('printCheck').onclick=checkPrintStatus;
reprintButton.onclick=async()=>{
  const date=displayedDay,version=printVersion;
  if(!isClosed(date)||!version||changingPrint||reprintButton.hidden||reprintButton.disabled)return;
  const question=printState==='sent'||printState==='attention'?
    'Phiếu có thể đã in. Gửi thêm một bản ngày '+dateVN(date)+' đến trạm kho?':
    'Gửi phiếu đã chốt ngày '+dateVN(date)+' đến trạm kho?';
  if(!confirm(question))return;
  const id=++printCheckId;
  clearTimeout(printTimer);
  changingPrint=printButton.disabled=reprintButton.disabled=true;
  el('printStatus').textContent='Đang gửi phiếu đến trạm in kho…';
  try{
    const result=await api('/api/printReprint',{day:date,version,printOrder:reportRows().map(row=>row.id)});
    if(result.state!=='queued')throw Error('Chưa xác nhận được lệnh in.');
  }catch(error){
    if(id===printCheckId && isClosed(date))savedNotice(error.uncertain?
      'Chưa nhận được phản hồi. Kiểm tra trạm trước khi gửi lại.':error.message);
  }finally{
    if(id===printCheckId && isClosed(date)){
      changingPrint=false;
      reprintButton.hidden=true;
      printState=printVersion=undefined;
      checkPrintStatus();
    }
  }
};
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)clearTimeout(printTimer);
  else checkPrintStatus();
});
window.addEventListener('online',checkPrintStatus);
printButton.onclick=async()=>{
  const date=displayedDay;
  if(!isClosed(date)||printState===undefined||printState==='printing'||changingPrint)return;
  if(printState==='queued'){
    if(!confirm('Hủy lệnh đang chờ ở kho để in phiếu trên thiết bị này?'))return;
    const id=++printCheckId;
    clearTimeout(printTimer);
    changingPrint=printButton.disabled=true;
    try{
      const result=await api('/api/printCancel',{day:date});
      if(id!==printCheckId || !isClosed(date))return;
      if(result.state!=='cancelled')throw Error();
      showPrintStatus(result);
      printTimer=setTimeout(checkPrintStatus,1000);
    }catch{
      if(id!==printCheckId || !isClosed(date))return;
      changingPrint=false;
      savedNotice('Chưa xác nhận hủy lệnh. Hãy kiểm tra lại máy in kho.');
      checkPrintStatus();
      return;
    }finally{
      if(id===printCheckId)changingPrint=false;
    }
  }else if(printState==='sent'||printState==='attention'){
    if(!confirm('Phiếu có thể đã in ở kho. Bạn đã kiểm tra và muốn in thêm một bản tại đây?'))return;
  }
  if(isClosed(date))window.print();
};

const printer=el('warehousePrinter'),printerState=el('printerState');
const pairPrinter=el('pairPrinter'),unpairPrinter=el('unpairPrinter'),printerCode=el('printerCode');
let printerRequest=0,codeExpiry;
function clearPrinterCode(){
  clearTimeout(codeExpiry);
  printerCode.textContent='';
  el('printerCodePanel').hidden=true;
  el('copyPrinterCode').textContent='Sao chép mã';
}
async function printerSettings(action){
  const id=++printerRequest;
  clearPrinterCode();
  pairPrinter.hidden=unpairPrinter.hidden=true;
  printerState.textContent='Đang kiểm tra kết nối…';
  try{
    const result=action==='printStatus'?await warehouseStatus(day.value):await api('/api/'+action,{});
    if(!printer.open||id!==printerRequest)return;
    if(action==='printPair'){
      if(!/^[a-f0-9]{32}$/i.test(result.code))throw Error();
      printerState.textContent='Đã tạo mã kết nối.';
      printerCode.textContent=result.code;
      el('printerCodePanel').hidden=false;
      codeExpiry=setTimeout(()=>printerSettings('printStatus'),600000);
      return;
    }
    if(action==='printUnpair' && result.paired!==false)throw Error();
    printerState.textContent=result.paired?(result.online?'Đã kết nối · Trạm đang trực tuyến':'Đã kết nối · Trạm đang ngoại tuyến'):'Chưa kết nối trạm in.';
    pairPrinter.hidden=false;
    pairPrinter.textContent=result.paired?'Đổi trạm in':'Tạo mã kết nối';
    unpairPrinter.hidden=!result.paired;
  }catch{
    if(printer.open && id===printerRequest)printerState.textContent='Chưa xác nhận được kết nối. Đóng và mở lại để kiểm tra.';
  }
}
el('printerSettings').onclick=()=>{
  printer.showModal();
  printerSettings('printStatus');
};
pairPrinter.onclick=()=>{
  if(!unpairPrinter.hidden && !confirm('Khi nhập mã ở trạm mới, trạm cũ sẽ ngừng nhận phiếu kiểm kê. Bạn muốn đổi trạm?'))return;
  printerSettings('printPair');
};
unpairPrinter.onclick=()=>{
  if(confirm('Ngắt kết nối sẽ hủy các phiếu đang chờ ở kho. Phiếu đã được trạm nhận có thể vẫn in. Bạn muốn ngắt kết nối?'))printerSettings('printUnpair');
};
el('copyPrinterCode').onclick=async()=>{
  try{
    await navigator.clipboard.writeText(printerCode.textContent);
    el('copyPrinterCode').textContent='Đã sao chép';
  }catch{
    getSelection().selectAllChildren(printerCode);
    printerState.textContent='Hãy sao chép mã đang chọn.';
  }
};
el('closePrinter').onclick=()=>printer.close();
printer.onclose=()=>{
  ++printerRequest;
  clearPrinterCode();
  checkPrintStatus();
};
window.addEventListener('pagehide',()=>printer.close());
const dateVN=date=>date.split('-').reverse().join('/');
function todayVN(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());}
const recentDays=new Map();
// The strip only changes the native date field. No prefetches or second ledger state.
function offsetDate(date,days){
  const d=new Date(date+'T12:00:00Z');
  d.setUTCDate(d.getUTCDate()+days);
  return d.toISOString().slice(0,10);
}
function chooseDay(value){
  if(writing || day.disabled || value===day.value)return;
  day.value=value;
  day.dispatchEvent(new Event('change'));
}
const quickDays=el('quickDays');
const weekdays=['CN','T2','T3','T4','T5','T6','T7'];
const dateLabel=new Intl.DateTimeFormat('vi-VN',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
for(let i=0;i<7;i++){
  const button=document.createElement('button');
  button.type='button';
  button.append(document.createElement('small'),document.createElement('b'));
  button.onclick=()=>chooseDay(button.value);
  quickDays.append(button);
}
el('prevDate').onclick=()=>chooseDay(offsetDate(day.value,-1));
el('nextDate').onclick=()=>chooseDay(offsetDate(day.value,1));
function syncDates(){
  const today=todayVN(), selected=day.value;
  el('dateText').textContent=dateVN(selected);
  el('dateText').toggleAttribute('data-today',selected===today);
  el('nextDate').disabled=selected===today;
  // Keep the seven targets stationary as the selection moves between them.
  const buttons=Array.from(quickDays.children);
  if(!buttons.some(button=>button.value===selected) || quickDays.dataset.today!==today){
    quickDays.dataset.today=today;
    const recent=selected>=offsetDate(today,-6) && selected<=today;
    const end=recent?today:offsetDate(selected,3);
    buttons.forEach((button,i)=>{
      const date=offsetDate(end,i-6), instant=new Date(date+'T12:00:00Z');
      button.value=date;
      button.firstChild.textContent=date===today?'Nay':weekdays[instant.getUTCDay()];
      button.lastChild.textContent=date.slice(-2);
      button.setAttribute('aria-label',(date===today?'Hôm nay, ':'')+dateLabel.format(instant));
    });
  }
  buttons.forEach((button,i)=>{
    const active=button.value===selected;
    button.disabled=button.value>today && selected<=today;
    button.setAttribute('aria-pressed',String(active));
    if(active)quickDays.style.setProperty('--slot',i);
  });
}
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
function setMetric(id,value){
  const node=el(id);
  if(node.textContent===String(value))return;
  node.textContent=value;
  if(value!=='—' && !reducedMotion.matches){
    node.animate?.([{opacity:.4,transform:'translateY(5px)'},{opacity:1,transform:'none'}],
      {duration:260,easing:'cubic-bezier(.22,.82,.28,1)'});
  }
}
function updateSummary(){
  const loaded=displayedDay===day.value;
  const total=catalog.length;
  let done=0,less=0,more=0;
  for(const row of catalog){
    const {shelf,delta}=countedStock(row,day.value);
    if(shelf!=null)done++;
    if(delta<0)less++;
    if(delta>0)more++;
  }
  const percent=done && done===total?100:Math.min(99,Math.round(100*done/(total||1)));
  setMetric('count',loaded?done:'—');
  el('of').textContent=loaded?'/'+total:'';
  setMetric('percent',loaded?percent+'%':'—');
  const progress=el('bar').closest('.progress');
  if(loaded)progress.setAttribute('aria-valuenow',percent);
  else progress.removeAttribute('aria-valuenow');
  el('bar').style.transform='scaleX('+(total?done/total:0)+')';
  setMetric('diff',loaded?less+more:'—');
  el('diff').closest('button').classList.toggle('has-diff',less+more>0);
  el('less').textContent=loaded?less+' thiếu':'';
  el('more').textContent=loaded?more+' thừa':'';
  updateListTitle();
  el('dayState').hidden=!loaded;
  el('dayState').textContent=closedDay?'Đã chốt':!done?'Chưa kiểm':done===total?'Đã kiểm đủ':'Đang kiểm';
  syncDates();
  for(const button of document.querySelectorAll('[data-show]'))button.disabled=!total;
  if(loaded && displayedDay>=offsetDate(todayVN(),1-comparisonDays))recentDays.set(displayedDay,done+'/'+total+' đã kiểm'+(closedDay?' · Đã chốt':''));
}
const icons=new Map();
function rowIcon(kind){
  if(!icons.has(kind))icons.set(kind,el('rowIcons').content.querySelector('[data-icon="'+kind+'"] svg'));
  return icons.get(kind).cloneNode(true);
}
function part(tag,style,text){
  const node=document.createElement(tag);
  node.className=style;
  if(text!=null)node.textContent=text;
  return node;
}
const numberFormat=new Intl.NumberFormat('vi-VN');
const fmt=value=>value==null?'—':typeof value==='number'?numberFormat.format(value):String(value);
const unitIcons=new Map([
  ['lo','vial'],['ong','ampoule'],['vien','tablet'],['chai','bottle'],
  ['bom tiem','syringe'],['tui','bag']
]);
function makeCard(r){
  const {shelf,total,delta}=countedStock(r,day.value);
  const status=shelf==null?'pending':delta==null?'waiting':delta===0?'matched':delta<0?'shortage':'surplus';
  const note=cardNotes[r.id]?.trim(), codes=stockCodes(r.code);
  const line=part('div','med row');
  line.dataset.search=key([r.name,r.code,r.drug_name,note].join(' '));
  line.dataset.status=status==='pending'?'pending':delta?'different':'counted';
  line.dataset.outcome=status;
  line.dataset.id=r.id;
  line.dataset.recheckUnit=key(r.unit);
  if(!r.report_stale && r.ending>0 && shelf==null)line.dataset.uncheckedStock='1';
  if(!r.report_stale && Number.isFinite(delta))line.dataset.delta=String(delta);

  const heading=part('div','drug-heading');
  const name=part(closedDay?'strong':'button','drug-name',r.name);
  if(!closedDay){
    name.type='button';
    name.classList.add('open-count');
    name.setAttribute('aria-label','Kiểm kê '+r.name+' · '+r.unit);
    name.onclick=()=>edit(r);
  }
  heading.title=codes.length?'STT '+codes.join(', '):'Chưa có mã STT';
  const icon=unitIcons.get(key(r.unit))||'box';
  const marker=part('span','drug-symbol '+icon);
  marker.append(rowIcon(icon));
  const identity=part('div','drug-identity drug-label');
  identity.append(name,part('small','prior-mobile'),part('span','unit',r.unit+(codes.length?' · '+codes.join(', '):'')));
  heading.append(marker,identity);
  if(note)heading.append(part('small','card-note',note));
  if(r.main_known===false || r.incoming>0){
    const received=fmt(r.incoming)+' '+r.unit;
    heading.append(part('small','stock-receipts',r.main_known===false?
      'Số nhập cũ '+received+' chưa tách nguồn':'Kho chính '+received));
  }
  line.append(heading);

  const metrics=part('div','stock-metrics'+(r.total_only?' total-only':''));
  const values=[
    ['shelf','Kệ',shelf], ['house','Nhà',r.warehouse],
    ['real','Thực tế',total], ['machine-stock',r.dd_qty!=null?'Máy + DD':'Máy',r.ending]
  ];
  for(const [style,label,value] of values){
    if(r.total_only && (style==='shelf'||style==='house'))continue;
    const cell=part('span','qty '+style);
    cell.append(part('small','caption',label+' '),part('b','',fmt(value)));
    metrics.append(cell);
  }
  line.append(metrics);
  const badge=part('b','reconciliation '+status);
  const warning=r.report_stale?(codes.length?'Nhập lại file':'Chờ mã STT'):'Chờ file';
  if(status!=='waiting')badge.append(rowIcon(status));
  badge.append(status==='pending'?'Chưa kiểm':status==='waiting'?(total==null?'Thiếu số tồn':warning):
    status==='matched'?'Khớp':(delta>0?'Thừa ':'Thiếu ')+fmt(Math.abs(delta)));
  if(delta===0)badge.append(part('span','sr-only',' '+fmt(total)+' '+r.unit));
  else if(delta!=null)badge.append(part('span','sr-only',' '+r.unit));
  const outcome=part('div','outcome');
  outcome.append(badge);
  if(r.report_stale && status==='pending')outcome.append(part('small','stale',warning));
  outcome.append(part('small','prior-result'));
  line.append(outcome);

  const actions=part('div','drug-actions');
  const button=part('button','note-button'+(note?' has-note':''));
  button.type='button';button.title=note||'Ghi chú';
  button.setAttribute('aria-label','Ghi chú cho '+r.name+(note?' · '+note:''));
  button.setAttribute('aria-haspopup','dialog');
  button.append(rowIcon('note'),part('span','note-content',note||'Ghi chú'));
  button.onclick=()=>openNote(r);
  actions.append(button);
  if(!closedDay){
    const more=part('button','drug-more');
    more.type='button';more.title='Nhập kho, ghi chú, sửa tên và mã STT';
    more.setAttribute('aria-label','Thao tác cho '+r.name);
    more.setAttribute('aria-haspopup','dialog');
    more.append(rowIcon('dots'));
    more.onclick=()=>openDrugActions(r);
    actions.append(more);
  }
  line.append(actions);
  return line;
}

// Sorting only changes the visible list. Preserve the ledger's order for printing and exports.
let descending=false;
const orderKey='tt.daily.drug-order.v1';
function orderedDrugs(){
  if(descending)return [...catalog].reverse();
  let ids;
  try{ids=JSON.parse(localStorage.getItem(orderKey));}catch{return catalog;}
  if(!Array.isArray(ids) || !ids.length)return catalog;
  const rank=new Map(ids.map((id,i)=>[id,i]));
  const index=r=>rank.get(String(r.id))??ids.length;
  return [...catalog].sort((a,b)=>index(a)-index(b));
}
function saveOrder(ids){
  if(ids.length)localStorage.setItem(orderKey,JSON.stringify(ids));
  else localStorage.removeItem(orderKey);
}
function openOrder(){
  if(!catalog.length)return;
  const dialog=el('drugOrder'), list=el('orderList');
  const original=catalog.map(r=>String(r.id));
  const names=new Map(catalog.map(r=>[String(r.id),r.name]));
  let drag=null,frame;
  function draw(ids){
    list.replaceChildren();
    for(const id of ids){
      const item=part('li','order-item');
      item.dataset.id=id;
      item.append(part('span','',names.get(id)));
      for(const [label,icon,step] of [['Lên','↑',-1],['Xuống','↓',1],['Kéo','⠿',0]]){
        const button=part('button',step?'step':'grip',icon);
        button.type='button';
        button.setAttribute('aria-label',label+' '+names.get(id));
        if(step)button.onclick=()=>{
          const other=step<0?item.previousElementSibling:item.nextElementSibling;
          if(!other)return;
          if(step<0)other.before(item);else other.after(item);
          button.focus();item.scrollIntoView({block:'nearest'});
        };
        item.append(button);
      }
      list.append(item);
    }
  }
  function move(){
    if(!drag)return;
    const {item,y}=drag, rect=list.getBoundingClientRect();
    if(y<rect.top+38)list.scrollTop-=8;
    if(y>rect.bottom-38)list.scrollTop+=8;
    const target=document.elementFromPoint(rect.left+24,Math.max(rect.top+3,Math.min(rect.bottom-3,y)))?.closest('li');
    if(target && target!==item && target.parentNode===list){
      const box=target.getBoundingClientRect();
      if(y<box.top+box.height/2)target.before(item);else target.after(item);
    }
    frame=requestAnimationFrame(move);
  }
  list.onpointerdown=e=>{
    if(drag || e.button!==0 || !e.target.closest('.grip'))return;
    const item=e.target.closest('li');
    list.setPointerCapture(e.pointerId);
    drag={item,y:e.clientY,id:e.pointerId};
    item.classList.add('moving');
    move();
  };
  list.onpointermove=e=>{if(drag?.id===e.pointerId)drag.y=e.clientY;};
  function end(){
    cancelAnimationFrame(frame);
    drag?.item.classList.remove('moving');drag=null;
  }
  list.onlostpointercapture=end;
  dialog.onclose=end;
  el('orderCancel').onclick=()=>dialog.close();
  el('orderReset').onclick=()=>{draw(original);list.scrollTop=0;};
  draw(orderedDrugs().map(r=>String(r.id)));
  el('orderError').textContent='';
  el('orderSave').onclick=async()=>{
    const ids=Array.from(list.children,node=>node.dataset.id);
    const current=new Set(catalog.map(r=>String(r.id)));
    if(current.size!==ids.length || ids.some(id=>!current.has(id))){
      el('orderError').textContent='Danh mục đã thay đổi. Hãy mở lại để sắp xếp.';return;
    }
    try{
      await saveOrder(ids.every((id,i)=>id===original[i])?[]:ids);
      descending=false;
      el('sortName').setAttribute('aria-pressed','false');
      el('sortName').title='Đổi thứ tự tên thuốc';
      renderCards();dialog.close();
    }catch(error){el('orderError').textContent='Không lưu được thứ tự. '+error.message;}
  };
  dialog.showModal();list.scrollTop=0;
}

const cardStates=new WeakMap();
const pendingLabels=new Set();
function cardState(row){
  return JSON.stringify([row,closedDay,day.value,cardNotes[row.id]]);
}
function buildCard(row,state){
  const line=makeCard(row);
  cardStates.set(line,state);
  pendingLabels.add(line);
  return line;
}
const batchSize=16;
function renderCards(){
  const items=el('items'),previous=items.querySelectorAll('.row');
  const ordered=orderedDrugs();
  // Start the normal prior-day read before creating the list. Labels are applied
  // after the current synchronous render, even when the read is a cache hit.
  if(ordered.length)refreshPriorLabels(displayedDay);
  // Keep the existing DOM when a count, status or note changes.
  const regroup=previous.length!==ordered.length;
  if(regroup){
    pendingLabels.clear();
    items.replaceChildren();
  }
  const list=document.createDocumentFragment();
  let parent=list;
  for(const [i,r] of ordered.entries()){
    const state=cardState(r);
    let line=previous[i];
    if(cardStates.get(line)!==state){
      line=buildCard(r,state);
      if(!regroup)previous[i].replaceWith(line);
    }
    if(!regroup)continue;
    // A few groups cost less to lay out on iOS than a viewport check per row.
    if(ordered.length>2*batchSize && i%batchSize===0){
      parent=part('div','stock-batch');
      parent.style.setProperty('--rows',Math.min(batchSize,ordered.length-i));
      list.append(parent);
    }
    parent.append(line);
  }
  if(list.childElementCount)items.append(list);
  el('stockFilters').hidden=!catalog.length;
  updateSummary();
  filterRows();
  syncTrends();
}
el('sortName').onclick=()=>{
  descending=!descending;
  el('sortName').title=descending?'Về thứ tự đã lưu':'Xếp từ Z đến A';
  el('sortName').setAttribute('aria-pressed',String(descending));
  renderCards();
};
let firstLoadRetry;
async function load(retryInitial=true){
  const date=day.value;
  if(!date || writing || !ttDaily.hasSession() || pending?.date===date)return;
  clearTimeout(firstLoadRetry);
  const id=++generation;
  pending={date,id};
  if(displayedDay!==date){
    savedNotice();
    displayedDay='';catalog=[];cardNotes={};revision=undefined;catalogVersion=undefined;closedDay=false;
    priorLabels=undefined;
    pendingLabels.clear();
    pruneHistory(date);
    resetPrintStatus();
    controls(false,false);
    renderPrintReport();
    el('items').replaceChildren();
    el('stockFilters').hidden=true;
    activeFilter='all';
    clearTrends();
    updateSummary();
    filterRows();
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
  document.querySelector('.mint-frame').inert=true;
  el('receive').disabled=true;
  el('logout').disabled=true;
  try{
    const data=await api(action,payload);
    stockHistory.delete(payload.day);
    if(data.rows && payload.day===day.value)renderDay(payload.day,data);
    return data;
  }finally{
    writing=false;
    day.disabled=false;
    document.querySelector('.mint-frame').inert=false;
    el('receive').disabled=closedDay || !catalog.length;
    el('logout').disabled=false;
  }
}
// The server deduplicates counts and receipts by request ID. A retry after
// losing the response must describe the same drug and the same quantities.
function stockWriter(action,date){
  const base={day:date,request_id:crypto.randomUUID(),catalogVersion,includeNotes:true};
  let unconfirmed;
  return async entry=>{
    const signature=JSON.stringify(entry);
    if(unconfirmed && signature!==unconfirmed){
      throw Error('Lần ghi trước chưa được xác nhận. Đóng phiếu và kiểm tra số trong sổ trước khi đổi thuốc hoặc số lượng.');
    }
    try{
      const data=await write(action,{...base,...entry});
      const row=data.rows?.find(item=>item.id===entry.drug);
      if(!row){
        unconfirmed=signature;
        throw Error('Chưa xác nhận được số đã ghi. Đóng phiếu và kiểm tra lại sổ.');
      }
      return row;
    }catch(error){
      if(!error.uncertain)throw error;
      unconfirmed=signature;
      throw Error('Chưa xác nhận được lần ghi. Kiểm tra mạng rồi bấm Ghi lại với cùng số liệu.');
    }
  };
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
  savedNotice();
  calculatorButton.hidden=true;
  calculatorButton.onclick=null;
  form.querySelector('.primary').disabled=false;
  form.querySelector('.tt-form-body').scrollTop=0;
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
// Reuse a pending request and keep open days only for one refresh interval.
const stockHistory=new Map();
const comparisonDays=7;
// These are disposable, in-tab comparisons only. The current day lives in catalog.
// Keep at most the six preceding days and never delete ledger rows or warehouse balances.
function pruneHistory(date){
  const start=offsetDate(date,1-comparisonDays);
  for(const d of stockHistory.keys()){
    if(d<start || d>=date)stockHistory.delete(d);
  }
}
function expireHistory(){
  const start=offsetDate(todayVN(),1-comparisonDays);
  for(const d of recentDays.keys())if(d<start)recentDays.delete(d);
  for(const [d,entry] of stockHistory){
    // An older day can still be opened from the ledger. Release it after the active read.
    if(d<start && entry.expires<=Date.now())stockHistory.delete(d);
  }
}
window.setInterval(expireHistory,60000);
document.addEventListener('visibilitychange',expireHistory);
function stockComparison(row,date){
  const {total,delta}=countedStock({...row,total_only:usesTotalOnly(row)},date);
  if(delta==null || !Number.isFinite(delta) || row.report_stale)return null;
  const shortText=delta===0?'Khớp':(delta>0?'Thừa ':'Thiếu ')+fmt(Math.abs(delta));
  return {delta,total,ending:row.ending,unit:row.unit,shortText,
    state:delta===0?'matched':delta>0?'surplus':'shortage',
    text:delta===0?shortText:shortText+' '+row.unit};
}
const precedingDate=date=>offsetDate(date,-1);
function previousStock(date){
  const cached=stockHistory.get(date);
  if(cached && Date.now()<cached.expires)return cached.promise;
  const entry={expires:Infinity};
  stockHistory.delete(date);
  stockHistory.set(date,entry);
  pruneHistory(day.value);
  entry.promise=api('/api/stockDay',{day:date,knownVersion:cached?.version}).then(data=>{
    if(data.unchanged && cached?.rows){
      entry.rows=cached.rows;
      entry.version=cached.version;
      entry.closed=cached.closed;
    }else{
      entry.rows=new Map();
      for(const r of data.rows){
        const comparison=stockComparison(r,date);
        if(comparison)entry.rows.set(String(r.id),comparison);
      }
      entry.version=data.version;
      entry.closed=data.closed;
    }
    entry.expires=Date.now()+(entry.closed?60000:15000);
    return entry.rows;
  }).catch(error=>{entry.expires=0;throw error;});
  return entry.promise;
}
let priorLabels;
async function refreshPriorLabels(date){
  const prior=precedingDate(date);
  const request=previousStock(prior);
  const rows=await request.catch(()=>null);
  if(displayedDay!==date || day.value!==date || request!==stockHistory.get(prior)?.promise)return;
  if(rows && trendWeek?.end===date && !trendWeek.loading && trendWeek.history.get(prior)!==rows){
    trendWeek.history.set(prior,rows);
    drawTrends(trendWeek);
  }
  const isToday=date===todayVN();
  // A version hit preserves the Map identity. Only new cards need those labels.
  const same=priorLabels?.rows===rows && priorLabels?.date===date && priorLabels?.isToday===isToday;
  const cards=same?pendingLabels:el('items').querySelectorAll('.row');
  priorLabels={date,rows,isToday};
  for(const card of cards){
    const label=card.querySelector('.prior-result');
    const previous=rows?.get(card.dataset.id);
    const mobile=card.querySelector('.prior-mobile');
    const shortText=previous?.shortText??'';
    if(mobile.textContent!==shortText){
      mobile.textContent=shortText;
      if(shortText)mobile.setAttribute('aria-label','Hôm trước · '+shortText);
      else mobile.removeAttribute('aria-label');
    }
    const result=previous?.text;
    const text=!result?'':isToday?'Hôm qua '+result[0].toLowerCase()+result.slice(1):dateVN(prior)+' · '+result;
    if(label.textContent!==text)label.textContent=text;
  }
  pendingLabels.clear();
  if(!same){
    updateRechecks();
    if(activeFilter==='recheck')applyFilters();
  }
}
async function showPrevious(drug,date,line){
  const prior=precedingDate(date);
  const badge=part('b','reconciliation pending','Đang tải…');
  line.title=dateVN(prior);
  line.append(part('span','','Chênh lệch hôm trước'),badge);
  try{
    const result=(await previousStock(prior)).get(String(drug.id));
    if(!result){badge.textContent='Chưa đủ số liệu';return;}
    badge.className='reconciliation '+result.state;
    badge.replaceChildren(rowIcon(result.state),result.text);
  }catch{badge.textContent='Chưa tải được';}
}
async function openNote(r){
  const date=day.value;
  begin('Ghi chú · '+r.name);
  const label=document.createElement('label'),note=document.createElement('textarea');
  label.className='stock-field';label.textContent=closedDay?'Ghi chú ngày '+date:'Ghi chú từ ngày '+dateVN(date);
  note.maxLength=2000;note.rows=2;label.append(note);
  if(!closedDay)label.append(part('small','','Giữ cho các ngày sau. Để trống rồi bấm Ghi để xóa.'));
  el('fields').append(label);
  // Show the last synchronized text while retrieving the server value for conflict checks.
  note.value=cardNotes[r.id]??'';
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
        const row=catalog.find(item=>item.id===r.id);
        const entry=searchRows.find(item=>item.line.dataset.id===String(r.id));
        if(row && entry){
          const line=buildCard(row,cardState(row));
          entry.line.replaceWith(line);
          Object.assign(entry,searchEntry(line));
          applyFilters();
          refreshPriorLabels(date);
        }
      }
      return {notice:saved.note?.trim()?'Đã lưu ghi chú · '+r.name:'Đã xóa ghi chú · '+r.name};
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
const dailySurplus=true;
function countFields(row,date){
  const note=cardNotes[row.id]??'';
  if(!dailySurplus || !/(?:^|[^\p{L}\p{N}])(?:dd|đđ|dược\s+dư)(?!\p{L})/iu.test(note)){
    return ordinaryFields(row,date);
  }
  const raw=row.machine_raw===undefined?row.ending:row.machine_raw;
  const draft={...row,ending:null};
  const base=ordinaryFields(draft,date);
  const dd=field('Dược dư · '+row.unit,'number',row.day===date?row.dd_qty??'':'');
  dd.id='dailySurplus';
  dd.placeholder='Nhập 0 nếu không có';
  const hint=part('small','count-helper');
  hint.setAttribute('role','status');
  dd.parentElement.after(hint);
  const fields=el('fields');
  const preview=fields.querySelector('.count-preview,.count-comparison');
  if(preview)preview.before(dd.parentElement,hint);
  function refresh(){
    const valid=dd.validity.valid;
    draft.ending=valid && raw!=null && !row.report_stale?Math.round((raw+dd.valueAsNumber)*1000)/1000:null;
    hint.textContent=raw==null || row.report_stale?'Chờ file kho để đối chiếu.':
      'Máy '+fmt(raw)+' + Dược dư '+(valid?fmt(dd.valueAsNumber)+' = '+fmt(draft.ending)+' '+row.unit:'…');
    base.inputs[0].dispatchEvent(new Event('input'));
    const status=fields.querySelector('.count-comparison');
    if(status && !valid && raw!=null && !row.report_stale)status.textContent='Chờ nhập Dược dư.';
  }
  dd.addEventListener('input',refresh);
  refresh();
  return {inputs:[...base.inputs,dd],values:()=>{
    if(!dd.reportValidity())throw Error('Kiểm tra số Dược dư.');
    return {...base.values(),dd_qty:dd.valueAsNumber};
  }};
}
function ordinaryFields(r,date){
  if(r.total_only){
    const total=field('Tồn thực tế','number',countedStock(r,date).total??'');
    const comparison=document.createElement('div');
    comparison.className='count-comparison';
    comparison.setAttribute('role','status');
    el('fields').append(comparison);
    function compare(){
      if(r.ending==null){
        comparison.textContent='Chờ file kho để đối chiếu.';
        return;
      }
      const qty=n=>n.toLocaleString('vi-VN')+' '+r.unit;
      const delta=total.validity.valid?Math.round((total.valueAsNumber-r.ending)*1000)/1000:null;
      const badge=document.createElement('b');
      badge.className='reconciliation '+(delta==null?'pending':delta===0?'matched':delta>0?'different':'shortage');
      badge.textContent=delta==null?'Chờ kiểm đếm':delta===0?'Khớp':(delta>0?'Thừa ':'Thiếu ')+qty(Math.abs(delta));
      comparison.replaceChildren('Đối chiếu hôm nay',badge);
    }
    total.addEventListener('input',compare);
    compare();
    return {inputs:[total],values:()=>({numbers:{total:total.valueAsNumber}})};
  }
  const shelf=field('Ngoài kệ · số đếm thực tế','number',r.day===date?r.shelf??'':'');
  const initial=r.seq==null?field('Trong nhà · tồn ban đầu trước khi nhận từ kho chính','number'):null;
  const adjustment=field('Trong nhà · điều chỉnh cả ngày','text',r.adjustment || '-');
  adjustment.required=false;
  adjustment.inputMode='decimal';
  const placeAfterMinus=()=>{if(adjustment.value==='-')adjustment.setSelectionRange(1,1);};
  adjustment.onfocus=()=>{if(adjustment.selectionStart===adjustment.selectionEnd)placeAfterMinus();};
  adjustment.onclick=placeAfterMinus;
  // The server already includes main-store receipts in warehouse. Remove
  // today's previous adjustment once before applying its replacement.
  const round=value=>Math.round(value*1000)/1000;
  if(initial){
    // Only the server knows all unposted receipts before the first count.
    el('fields').append(part('small','count-helper','Khi ghi lần đầu, sổ sẽ cộng các phiếu đã nhận từ kho chính.'));
  }else if(r.warehouse!=null){
    const base=round(r.warehouse-(r.adjustment??0));
    const hint=part('small','count-helper','Tồn gốc '+fmt(base)+' '+r.unit.toLowerCase()+'. Số mới sẽ thay lần điều chỉnh trước.');
    const preview=part('div','count-preview');
    preview.setAttribute('role','status');
    const house=part('strong',''),actual=part('strong','');
    const left=part('div','','Trong nhà'),right=part('div','','Tồn thực tế');
    left.append(house);right.append(actual);preview.append(left,right);
    el('fields').append(hint,preview);
    function recalculate(){
      let inside=null;
      try{inside=round(base+readAdjustment(adjustment));}catch{}
      house.textContent=fmt(inside);
      house.classList.toggle('negative',inside<0);
      actual.textContent=inside!=null && inside>=0 && shelf.validity.valid?fmt(round(shelf.valueAsNumber+inside)):'—';
    }
    shelf.addEventListener('input',recalculate);
    adjustment.addEventListener('input',recalculate);
    recalculate();
  }
  return {
    inputs:[shelf,initial,adjustment].filter(Boolean),
    values:()=>({adjustment:readAdjustment(adjustment),numbers:{
      warehouse:initial?.valueAsNumber??null,shelf:shelf.valueAsNumber}})
  };
}
function edit(r){
  begin('Kiểm kê thuốc');
  const identity=part('div','count-identity');
  identity.append(part('strong','',r.name),part('small','','Đơn vị · '+r.unit));
  const prior=part('p','count-prior');
  el('fields').append(identity,prior);
  const date=day.value,record=stockWriter('/api/stockSave',date);
  showPrevious(r,date,prior);
  const {inputs,values}=countFields(r,date);
  inputs[0].placeholder='Nhập số lượng';
  if(cardNotes[r.id]?.trim())el('fields').append(part('p','count-note','Ghi chú · '+cardNotes[r.id]));
  if(typeof inventoryCalculator!=='undefined'){
    calculatorButton.hidden=false;
    calculatorButton.onclick=()=>openCalculator(r,inputs[0]);
  }
  inputs.forEach((input,index)=>{
    const next=inputs[index+1];
    input.autocomplete='off';
    input.enterKeyHint=next?'next':'done';
    if(next)input.onkeydown=event=>{
      if(event.key!=='Enter' || event.isComposing)return;
      event.preventDefault();
      if(input.reportValidity())next.focus();
    };
  });

  // Some mobile keyboards cover the layout viewport instead of resizing it.
  const viewport=window.visualViewport;
  if(viewport){
    let frame;
    const setSize=(name,pixels)=>{
      const value=pixels+'px';
      if(modal.style.getPropertyValue(name)!==value)modal.style.setProperty(name,value);
    };
    const fit=()=>{
      frame=null;
      const {width,height,offsetTop,offsetLeft}=viewport;
      if(!modal.open||!height)return;
      const covered=Math.max(0,window.innerHeight-height-offsetTop);
      if(width>0){
        setSize('--count-width',width);
        setSize('--count-left',offsetLeft);
      }
      setSize('--count-height',height);
      setSize('--count-bottom',covered);
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(fit);};
    fit();
    viewport.addEventListener('resize',schedule);
    viewport.addEventListener('scroll',schedule);
    modal.addEventListener('close',()=>{
      if(frame)cancelAnimationFrame(frame);
      viewport.removeEventListener('resize',schedule);
      viewport.removeEventListener('scroll',schedule);
      modal.style.removeProperty('--count-width');
      modal.style.removeProperty('--count-left');
      modal.style.removeProperty('--count-height');
      modal.style.removeProperty('--count-bottom');
    },{once:true});
  }
  inputs[0].focus({preventScroll:true});
  inputs[0].select();
  save=async()=>{
    const entry=values();
    const row=await record({drug:r.id,seq:r.seq,...entry});
    const {shelf,total}=countedStock(row,date);
    const quantity=r.total_only?total:shelf;
    if((entry.dd_qty!=null && row.dd_qty!==entry.dd_qty) || quantity!==(entry.numbers.total??entry.numbers.shelf) ||
       (!r.total_only && row.adjustment!==entry.adjustment)){
      throw Error('Số trong sổ khác với phiếu này. Đóng phiếu và kiểm tra lại trước khi ghi.');
    }
    const where=r.total_only?' tồn thực tế':' ngoài kệ';
    return {drug:r.id,notice:'Đã lưu '+quantity.toLocaleString('vi-VN')+' '+row.unit+where+' · '+row.name};
  };
}

// PharmaCount exposes an integer value and shows exact decimals with a comma.
// TT accepts up to three decimal places. Never round a longer or repeating result.
function calculatorCount({expression,result,value,error}){
  if(error)return {error};
  if(!/[\d…]$/.test(expression))return {};
  if(result.startsWith('−'))return {error:'Số kiểm không được âm.'};
  if(value===null){
    if(!/^\d+,\d{1,3}$/.test(result))return {error:'Số kiểm chỉ nhận tối đa 3 chữ số thập phân.'};
    value=Number(result.replace(',','.'));
  }
  if(value>999999999)return {error:'Số kiểm vượt quá 999.999.999.'};
  return {value};
}
function openCalculator(r,input){
  if(!modal.open || closedDay || writing || !form.contains(input))return;
  const engine=inventoryCalculator.create();
  const hint='Điền vào ô '+(r.total_only?'Tồn thực tế':'Ngoài kệ')+' ('+r.unit+')';
  const apply=el('applyCalculator');
  el('calcDrug').textContent=r.name;
  function render(state){
    const {value,error}=calculatorCount(state);
    const line=el('calcExpression');
    line.textContent=state.expression;line.scrollLeft=line.scrollWidth;
    el('calcResult').textContent=state.result;
    el('calcResult').classList.toggle('long-number',state.result.length>11);
    el('calcHint').textContent=error||hint;
    el('calcHint').classList.toggle('calc-warning',!!error);
    apply.disabled=value==null;
  }
  el('calcKeys').onclick=event=>{
    const key=event.target.closest('[data-calc]')?.dataset.calc;
    if(key)render(engine.press(key));
  };
  calculator.onkeydown=event=>{
    if(event.ctrlKey || event.metaKey || event.altKey || event.isComposing)return;
    if(event.key==='Enter' && event.target.tagName!=='BUTTON'){
      event.preventDefault();apply.click();return;
    }
    const key=({Delete:'AC',',':'.',x:'*',X:'*','×':'*','÷':'/','−':'-'})[event.key]||event.key;
    if(!/^[0-9+*/.=-]$/.test(key) && key!=='Backspace' && key!=='AC')return;
    event.preventDefault();
    el('calcTitle').focus({preventScroll:true});
    render(engine.press(key));
  };
  apply.onclick=()=>{
    if(!calculator.open || !modal.open || closedDay || writing || !form.contains(input))return;
    const {value}=calculatorCount(engine.read());
    if(value==null)return;
    input.value=String(value);
    input.dispatchEvent(new Event('input',{bubbles:true}));
    calculator.close();
    input.scrollIntoView({block:'nearest'});
  };
  calculatorButton.focus({preventScroll:true});
  calculator.showModal();
  render(engine.read());
}
el('closeCalculator').onclick=()=>calculator.close();
modal.addEventListener('close',()=>calculator.close());
form.onsubmit=async e=>{
  e.preventDefault();const button=form.querySelector('.primary');
  if(button.disabled || button.hidden || !modal.open || writing)return;
  const label=button.textContent;
  button.disabled=el('cancel').disabled=calculatorButton.disabled=true;
  button.textContent='Đang ghi…';el('err').textContent='';
  el('fields').inert=true;
  form.setAttribute('aria-busy','true');
  try{
    const result=await save();
    modal.close();
    if(result?.notice)savedNotice(result.notice);
    if(result?.drug){
      const card=searchRows.find(({line})=>line.dataset.id===String(result.drug))?.line;
      if(card && !card.hidden && !reducedMotion.matches){
        card.classList.add('just-saved');
        card.onanimationend=event=>{
          if(event.target!==card)return;
          card.classList.remove('just-saved');
          card.onanimationend=null;
        };
      }
      const target=card && !card.hidden?card.querySelector('.open-count'):el('stockFilters').querySelector('[aria-pressed=true]');
      target?.focus({preventScroll:true});
    }
    if(result?.closed)printProgress.scrollIntoView({block:'center'});
  }catch(err){
    el('err').textContent=err.message;el('err').scrollIntoView({block:'nearest'});
    lastSync=0;
  }finally{
    form.removeAttribute('aria-busy');
    button.disabled=el('cancel').disabled=calculatorButton.disabled=false;
    el('fields').inert=false;button.textContent=label;
  }
};
modal.addEventListener('cancel',event=>{if(writing || form.hasAttribute('aria-busy'))event.preventDefault();});
modal.addEventListener('close',refreshWhenIdle);
el('cancel').onclick=()=>modal.close();
day.required=true;
day.onchange=()=>{
  if(!day.value)day.value=displayedDay || todayVN();
  hideRemove();resetEditor();
  const url=new URL(location.href);
  url.searchParams.set('day',day.value);
  history.replaceState(null,'',url);
  load();
};
// The stock ledger is addressed by day. Keep recent totals in memory in this tab only.
el('historyLink').onclick=()=>{
  if(writing)return;
  begin('Lịch sử kiểm kê');
  const picker=field('Chọn ngày xem','date',day.value);
  const switchDay=value=>{
    modal.close();
    el('search').value='';
    activeFilter='all';
    day.value=value;
    day.dispatchEvent(new Event('change'));
    filterRows();
    window.scrollTo(0,0);
  };
  const today=todayVN();
  const prior=precedingDate(today);
  expireHistory();
  const dates=new Set([today,prior,...Array.from(recentDays.keys()).reverse()]);
  for(const date of dates){
    const label=(date===today?'Hôm nay · ':date===prior?'Hôm qua · ':'')+dateVN(date);
    const info=recentDays.get(date);
    menuButton(info?label+' · '+info:label,()=>switchDay(date));
  }
  form.querySelector('.primary').textContent='Xem ngày';
  save=()=>switchDay(picker.value);
};
el('closeDay').onclick=()=>{
  const date=day.value,version=revision;
  begin('Chốt ngày '+dateVN(date));
  // Check the whole day's snapshot, including rows hidden by search or a filter.
  const pending=catalog.filter(r=>countedStock(r,date).shelf==null);
  const uncounted=pending.filter(r=>r.ending>0);
  if(pending.length){
    el('fields').append(part('p','',pending.length+' thuốc chưa kiểm sẽ hiện dấu “—” ở cột Tồn TT và Chênh lệch trên phiếu.'));
    menuButton('Xem thuốc chưa kiểm',()=>{modal.close();showList('pending');});
  }
  if(uncounted.length){
    const warning=part('section','close-warning');
    warning.setAttribute('role','alert');
    const list=document.createElement('ul');
    for(const row of uncounted){
      const item=document.createElement('li');
      item.append(part('span','',row.name),part('b','',fmt(row.ending)+' '+row.unit));
      list.append(item);
    }
    warning.append(part('strong','',uncounted.length+' thuốc có tồn máy nhưng chưa kiểm'),list);
    el('fields').prepend(warning);
  }
  el('fields').append(part('p','','Chốt ngày sẽ khóa số kiểm kê. Nếu đã kết nối trạm in, phiếu sẽ tự in tại kho.'));
  form.querySelector('.primary').textContent=pending.length?'Vẫn chốt và in':'Chốt và in';
  save=async()=>{
    const printOrder=reportRows().map(row=>row.id);
    await write('/api/stockClose',{day:date,version,includeNotes:true,printOrder});
    return {closed:closedDay};
  };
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
function stockCodes(value){
  return [...new Set(String(value??'').split('|').map(sttKey).filter(Boolean))];
}

// A display name may cover several STTs. Resolve each STT independently.
function stockDirectory(inventory,stockNames,masterNames){
  const directory=new Map();
  for(const drug of sampleDrugs){
    drug.codes.forEach((code,index)=>{
      const name=drug.labels[index].replace(' (ngoài file tồn mẫu)','');
      directory.set(code,{name,source:'sample'});
    });
  }
  for(const row of inventory){
    for(const code of stockCodes(row.code)){
      const saved=row.stt_names?.[code];
      if(saved?.name)directory.set(code,saved);
      else if(!directory.has(code))directory.set(code,{name:''});
    }
  }
  masterNames?.forEach((names,code)=>{
    if(directory.get(code)?.source!=='stock'){
      directory.set(code,{name:[...names].join(' / '),source:'catalog'});
    }
  });
  stockNames?.forEach((names,code)=>{
    directory.set(code,{name:[...names].join(' / '),source:'stock'});
  });
  return directory;
}

function changedCodeNames(row,codes,directory){
  const updates=[];
  for(const code of codes){
    const label=directory.get(code),previous=row.stt_names?.[code];
    if(!label?.name || label.source==='sample')continue;
    if(label.name!==previous?.name || label.source!==previous?.source)updates.push([code,label]);
  }
  return updates.length?Object.fromEntries(updates):undefined;
}

function codeLabel(code,name){
  return name?code+' | '+name:code;
}

function readFile(input,options,onChange){
  let worker;
  function stop(){
    worker?.terminate();
    worker=null;
    modal.removeEventListener('close',stop);
  }
  input.onchange=()=>{
    stop();
    const file=input.files[0];
    if(!file)return onChange({});
    if(file.size>12*1024*1024)return onChange({error:'File vượt quá 12 MB.'});
    onChange({loading:true});
    try{
      const current=new Worker(document.querySelector('script[data-reader]').dataset.reader);
      worker=current;
      modal.addEventListener('close',stop);
      const finish=data=>{
        if(worker!==current)return;
        stop();
        if(modal.open && input.isConnected)onChange(data);
      };
      current.onmessage=event=>finish(event.data);
      current.onerror=()=>finish({error:'Chưa đọc được file. Hãy tải lại trang và thử lại.'});
      current.postMessage({file,...options});
    }catch(error){stop();onChange({error:error.message});}
  };
}

function validateStockCodes(rows){
  const owners=new Map();
  for(const row of rows){
    for(const code of stockCodes(row.code)){
      if(owners.has(code))throw Error('Mã '+code+' đang ghép với cả '+owners.get(code)+' và '+row.name+'. Mỗi mã chỉ dùng cho một thuốc.');
      owners.set(code,row.name);
    }
  }
}

function codeChips(box,selected,directory,update,describe=()=>''){
  box.className='stt-chips';
  box.replaceChildren();
  for(const code of selected){
    const button=document.createElement('button');
    button.type='button';button.className='secondary';
    const name=directory.get(code)?.name;
    const label=codeLabel(code,name||'Chưa có tên kho')+describe(code);
    button.textContent=label;
    button.setAttribute('aria-label','Bỏ mã '+label);
    button.onclick=()=>{selected.delete(code);update(code);};
    box.append(button);
  }
}

const compact=s=>key(s).replace(/[^a-z0-9]/g,'');
function codeChoice(code,label,unit=''){
  return {code,label,unit:key(unit),search:key(code+' '+label),match:compact(label)};
}
// Only render a short list for the active drug, even with a large master catalog.
function codeSearch(container,choose,manual=false){
  const box=document.createElement('div'),input=document.createElement('input'),results=document.createElement('div');
  box.className='stt-search';
  input.type='search';input.autocomplete='off';input.placeholder='Mã STT hoặc tên';
  input.setAttribute('aria-label',manual?'Chọn hoặc nhập mã STT':input.placeholder);
  results.className='stt-results';
  box.append(input);container.append(box,results);
  if(manual){
    const add=document.createElement('button');
    add.type='button';add.className='secondary';add.textContent='Thêm mã';
    add.onclick=()=>choose(sttKey(input.value));box.append(add);
  }
  let options=[],selected,target;
  function draw(){
    results.replaceChildren();
    const query=key(input.value),exact=sttKey(input.value),words=query.split(' ');
    if(!query&&manual)return;
    let count=0;
    const preferred=[],others=[];
    for(const item of options){
      if(selected.has(item.code)||!words.every(word=>item.search.includes(word)))continue;
      count++;
      const match=query?item.code===exact:
        target.length>=3 && item.match.length>=3 && (item.match.includes(target)||target.includes(item.match));
      const bucket=match?preferred:others;
      if(bucket.length<12)bucket.push(item);
    }
    const matches=preferred.concat(others);
    for(const {code,label} of matches.slice(0,12)){
      const button=document.createElement('button');
      button.type='button';button.className='secondary';
      button.textContent=codeLabel(code,label);
      button.onclick=()=>choose(code);
      results.append(button);
    }
    if(!count || count>12){
      const hint=document.createElement('small');
      hint.textContent=count?'Có '+count+' mã. Gõ thêm để thu hẹp.':manual?'Chưa thấy mã phù hợp. Dùng Thêm mã nếu đây là mã mới.':'Không có mã phù hợp cùng đơn vị.';
      results.append(hint);
    }
  }
  input.oninput=draw;
  input.onkeydown=event=>{
    if(event.key!=='Enter')return;
    event.preventDefault();
    const code=sttKey(input.value);
    if(code && options.some(item=>item.code===code))choose(code);
    else if(results.querySelectorAll('button').length===1)results.querySelector('button').click();
    else if(manual && code && !results.querySelector('button'))choose(code);
  };
  return {input,show(items,codes,name,query=''){
    options=items;selected=codes;target=compact(name);input.value=query;draw();
  }};
}

function openCatalogManager(){
  if(closedDay||writing||!catalog.length)return;
  const snapshot=catalogVersion,date=day.value;
  begin('Quản lý danh mục');
  const search=field('Tìm mã STT, tên thuốc hoặc tên hiển thị','search');
  search.required=false;
  const hint=document.createElement('small');
  hint.textContent='Ngăn cách nhiều mã bằng dấu |. Bấm Ghi để cập nhật sổ chung.';
  const list=document.createElement('div');
  list.className='catalog-editor';
  el('fields').append(hint,list);
  const modified=new Set();
  const drafts=catalog.map(row=>{
    const box=document.createElement('fieldset');
    const legend=document.createElement('legend');
    legend.textContent=row.name+' · '+row.unit;
    box.append(legend);
    list.append(box);
    const original={code:row.code||'',drug_name:row.drug_name??row.name,name:row.name};
    const values={...original};
    const draft={box,row,values,search:null,changed:()=>Object.keys(values).some(k=>values[k]!==original[k])};
    for(const [k,title] of [['code','Mã STT'],['drug_name','Tên thuốc'],['name','Tên hiển thị']]){
      const label=document.createElement('label'),input=document.createElement('input');
      label.textContent=title;
      input.value=original[k];input.maxLength=k==='code'?4096:150;
      input.oninput=()=>{
        values[k]=input.value.trim();
        draft.search=null;
        if(draft.changed())modified.add(draft);
        else modified.delete(draft);
        const count=modified.size;
        form.querySelector('.primary').textContent=count?'Ghi ('+count+')':'Ghi';
      };
      label.append(input);box.append(label);
    }
    return draft;
  });
  search.oninput=()=>{
    const query=key(search.value);
    for(const d of drafts){
      d.search??=key(Object.values(d.values).join(' '));
      const hidden=!d.search.includes(query);
      if(d.box.hidden!==hidden)d.box.hidden=hidden;
    }
  };
  search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();search.blur();}};
  save=async()=>{
    const labels=[];
    for(const d of drafts){
      if(!d.changed())continue;
      const {name,drug_name,code}=d.values;
      if(!name||!drug_name)throw Error('Cần đủ hai tên cho '+d.row.name+'.');
      labels.push({id:d.row.id,name,drug_name,code:stockCodes(code).join(' | ')});
    }
    if(!labels.length)return;
    await write('/api/stockSettings',{day:date,catalogVersion:snapshot,labels,includeNotes:true});
    return {notice:'Đã cập nhật '+labels.length+' thuốc'};
  };
}

el('settings').onclick=()=>openStockSettings();
function openStockSettings(drugId){
  if(closedDay || writing || !catalog.length)return;
  begin('Tên hiển thị và mã STT');
  const area=el('fields'),date=day.value,snapshot=catalogVersion;
  const drafts=catalog.map(row=>({row,name:row.name,codes:new Set(stockCodes(row.code)),query:''}));
  const picker=document.createElement('select'),label=document.createElement('label');
  label.className='stock-field';label.textContent='Thuốc đang kiểm';label.append(picker);area.append(label);
  for(const {row} of drafts)picker.add(new Option('',row.id));
  if(drugId!=null)picker.value=drugId;
  const alias=field('Tên hiển thị','text');alias.maxLength=150;
  const chipLabel=document.createElement('small');
  chipLabel.textContent='Mã STT | Tên gốc trong kho · Bấm × để gỡ mã.';
  const chips=document.createElement('div');area.append(chipLabel,chips);
  const search=codeSearch(area,addCode,true);
  const file=field('Lấy thêm mã từ file danh mục','file');file.required=false;file.accept='.xlsx,.xls';
  const hint=document.createElement('small');hint.setAttribute('role','status');area.append(hint);
  let active,choices,directory,loading=false;
  function rebuild(names){
    directory=stockDirectory(catalog,null,names);
    choices=Array.from(directory,([code,label])=>codeChoice(code,label.name));
  }
  function changed(d){
    return d.name.trim()!==d.row.name || [...d.codes].join('|')!==stockCodes(d.row.code).join('|') ||
      !!changedCodeNames(d.row,d.codes,directory);
  }
  const modified=new Set();
  function describe(d,i){
    const dirty=changed(d);
    if(dirty)modified.add(d);
    else modified.delete(d);
    picker.options[i].textContent=(dirty?'• ':'')+(d.name.trim()||d.row.name)+' · '+d.row.unit+' · '+([...d.codes].join(', ')||'chưa ghép mã');
  }
  function showChanges(){
    describe(active,picker.selectedIndex);
    const count=modified.size;
    form.querySelector('.primary').textContent=count?'Ghi ('+count+')':'Ghi';
  }
  function update(removed){
    if(removed && sttKey(active.query)===removed)active.query='';
    showChanges();
    codeChips(chips,active.codes,directory,update);
    search.show(choices,active.codes,active.name,active.query);
  }
  function selectDrug(){
    active=drafts[picker.selectedIndex];
    alias.value=active.name;el('err').textContent='';update();
  }
  function addCode(code){
    if(!code)return;
    if(code.includes('|')||code.length>60){el('err').textContent='Nhập từng mã STT, tối đa 60 ký tự.';return;}
    if(!choices.some(item=>item.code===code) && choices.some(item=>key(item.label).includes(key(code)))){
      el('err').textContent='Chọn kết quả bên dưới hoặc nhập đầy đủ mã STT.';return;
    }
    active.codes.add(code);active.query='';el('err').textContent='';update();search.input.focus();
  }
  alias.oninput=()=>{
    // Editing the display name changes neither the attached codes nor search results.
    active.name=alias.value;
    showChanges();
  };
  search.input.addEventListener('input',()=>{active.query=search.input.value;});
  picker.onchange=selectDrug;
  rebuild();drafts.forEach(describe);selectDrug();
  const help='Đổi hoặc gỡ mã sẽ ngừng đối chiếu tồn máy cũ ở các ngày chưa chốt. Nhập lại file tồn sau khi ghép đúng mã.';
  const local=localStockLabels();
  const legacy=drafts.filter(({row})=>{
    const old=local[row.id];
    return typeof old?.name==='string' && typeof old.code==='string' &&
      (old.name!==row.name || stockCodes(old.code).join('|')!==stockCodes(row.code).join('|'));
  });
  if(legacy.length){
    const restore=document.createElement('button');
    restore.type='button';restore.className='secondary';
    restore.textContent='Xem lại tên và mã cũ trên máy ('+legacy.length+')';
    restore.onclick=()=>{
      for(const d of legacy){
        if(changed(d)||d.query)continue;
        d.name=local[d.row.id].name;
        d.codes=new Set(stockCodes(local[d.row.id].code));
      }
      picker.value=legacy[0].row.id;
      drafts.forEach(describe);selectDrug();restore.remove();
    };
    area.append(restore);
  }
  hint.textContent=help;
  readFile(file,{master:true},({names,error,loading:busy})=>{
    loading=!!busy;
    hint.textContent=loading?'Đang đọc danh mục…':(names?names.size+' mã trong danh mục. ':'')+help;
    el('err').textContent=error||'';
    rebuild(names);drafts.forEach(describe);update();
  });
  save=async()=>{
    if(loading)throw Error('Đang đọc danh mục.');
    for(const [i,d] of drafts.entries()){
      const code=sttKey(d.query);
      if(code && choices.some(item=>item.code===code)){d.codes.add(code);d.query='';describe(d,i);}
      if(!d.name.trim()||d.query.trim()){
        picker.selectedIndex=i;selectDrug();
        throw Error(!d.name.trim()?'Điền tên hiển thị.':'Chọn mã, bấm Thêm mã hoặc xóa nội dung tìm kiếm cho '+d.name+'.');
      }
    }
    update();
    const rows=drafts.map(d=>({
      id:d.row.id,name:d.name.trim(),code:[...d.codes].join(' | '),
      stt_names:changedCodeNames(d.row,d.codes,directory)
    }));
    validateStockCodes(rows);
    const labels=rows.filter((_,i)=>changed(drafts[i]));
    if(!labels.length)return;
    await write('/api/stockSettings',{day:date,catalogVersion:snapshot,labels,includeNotes:true});
    return {notice:'Đã cập nhật '+labels.length+' thuốc'};
  };
}

// The old sample listed these two products under a single STT. A shared
// strength or an ambiguous code must not merge their warehouse balances.
function mixedProducts(drug,codes,stockNames){
  const names=[];
  for(const code of codes)names.push(...(stockNames?.get(code)??[]));
  if(!names.length)return false;
  const labels=[drug.name,drug.drug_name,...names].map(key);
  return labels.some(s=>/^cefopefast(?:\s|$)/.test(s)) &&
    labels.some(s=>/^cefoperazone\s*2000(?:\D|$)/.test(s));
}
const mixedProductError='Cefopefast 2g và Cefoperazone 2000 là hai thuốc riêng. Kiểm tra lại mã STT trước khi ghi.';

function reviewStt(container,groups,inventory,receiptsOnly,stockNames,masterNames){
  const summary=document.createElement('p'),fields=document.createElement('div');
  summary.className='stt-summary';fields.className='stt-review';
  container.append(summary,fields);
  let names,options,active,directory;
  const choicesByUnit=new Map();
  const picks=[];
  const chooser=document.createElement('div');
  const search=codeSearch(chooser,code=>{
    const {selected,alias,drug}=active;
    if(!selected.size && alias.value===drug.name && !drug.code){
      alias.value=names.get(code)?.values().next().value??drug.name;
    }
    selected.add(code);active.update();
    openChoices(active);
    search.input.focus();
  });
  function openChoices(pick){
    if(active && active!==pick)active.button.textContent='Thêm mã';
    active=pick;
    pick.button.textContent='Ẩn tìm mã';
    pick.button.after(chooser);
    if(!choicesByUnit.has(pick.unit)){
      choicesByUnit.set(pick.unit,options.filter(item=>!item.unit||item.unit===pick.unit));
    }
    search.show(choicesByUnit.get(pick.unit),pick.selected,pick.drug.name);
  }
  function setNames(lookup){
    choicesByUnit.clear();
    names=lookup;
    directory=stockDirectory(inventory,stockNames,names);
    options=Array.from(groups.values(),g=>codeChoice(g.code,directory.get(g.code)?.name??'',g.unit));
    for(const pick of picks)pick.drawChips();
    if(active)openChoices(active);
  }
  setNames(masterNames??new Map());
  const total=(rows,field)=>Math.round(rows.reduce((n,g)=>n+g[field],0)*1000)/1000;
  function summarize(){
    const matched=picks.filter(p=>p.rows.length&&!p.wrongUnit&&!p.mixed).length;
    const wrong=picks.filter(p=>p.wrongUnit).length;
    summary.textContent='Khớp '+matched+'/'+picks.length+' thuốc'+(wrong?' · '+wrong+' thuốc khác đơn vị':'')+'. Chỉ ghi các thuốc khớp mã.';
    if(picks.some(p=>p.mixed))summary.textContent+=' '+mixedProductError;
  }
  for(const drug of inventory){
    const fieldset=document.createElement('fieldset'),legend=document.createElement('legend');
    legend.textContent=drug.name+' · '+drug.unit;fieldset.append(legend);
    const original=stockCodes(drug.code),selected=new Set(original),unit=key(drug.unit);
    const chips=document.createElement('div'),alias=document.createElement('input'),qty=document.createElement('small');
    const button=document.createElement('button');
    button.type='button';button.className='secondary stt-toggle';button.textContent='Thêm mã';
    button.setAttribute('aria-label','STT cho '+drug.name);
    alias.maxLength=150;alias.setAttribute('aria-label','Tên hiển thị');alias.value=drug.name;
    const pick={drug,unit,selected,original,alias,button,update,drawChips};
    const conflicts=g=>g?.unit && key(g.unit)!==unit;
    function drawChips(){
      codeChips(chips,selected,directory,()=>{
        update();
        if(active===pick)openChoices(pick);
      },code=>{
        const g=groups.get(code);
        return !g?' (ngoài file)':conflicts(g)?' (khác ĐVT · '+g.unit+')':'';
      });
    }
    function update(){
      const entries=Array.from(selected,code=>groups.get(code)).filter(Boolean);
      pick.rows=entries.filter(g=>!conflicts(g));
      pick.wrongUnit=entries.find(conflicts);
      pick.mixed=mixedProducts(drug,selected,stockNames);
      drawChips();
      const rows=pick.rows;
      alias.hidden=receiptsOnly||!rows.length;
      qty.textContent=pick.wrongUnit?'Kiểm tra đơn vị của mã '+pick.wrongUnit.code+'.':rows.length?'':'Chưa có mã khớp trong file.';
      if(!receiptsOnly && !rows.length && original.some(code=>!selected.has(code))){
        qty.textContent='Bấm Ghi để gỡ mã đã bỏ chọn và ngừng đối chiếu tồn máy cũ.';
      }
      if(pick.mixed)qty.textContent=mixedProductError;
      else if(rows.length && !pick.wrongUnit){
        qty.textContent=receiptsOnly?'Kho chính: '+total(rows,'incoming'):'Tồn cuối: '+total(rows,'ending');
      }
      fieldset.classList.toggle('stt-warning',!!pick.wrongUnit || pick.mixed);
      if(fieldset.isConnected)summarize();
    }
    button.onclick=()=>{
      if(active===pick){active=null;chooser.remove();button.textContent='Thêm mã';return;}
      openChoices(pick);search.input.focus();
    };
    update();fieldset.append(chips,button,alias,qty);fields.append(fieldset);picks.push(pick);
  }
  summarize();
  function collect(){
    const items=[];
    if(receiptsOnly)validateStockCodes(picks.map(p=>({name:p.drug.name,code:[...p.selected].join('|')})));
    for(const {drug,selected,original,alias,rows,wrongUnit,mixed} of picks){
      if(mixed)throw Error(mixedProductError);
      if(wrongUnit)throw Error('STT '+wrongUnit.code+' khác đơn vị của '+drug.name+'. Kiểm tra lại mã và đơn vị trước khi ghi.');
      if(!rows.length){
        // Only an explicit removal changes an unmatched drug. Missing file
        // rows alone must never clear a mapping or overwrite stock with zero.
        if(!receiptsOnly && original.some(code=>!selected.has(code))){
          items.push({id:drug.id,code:[...selected].join(' | '),name:drug.name});
        }
        continue;
      }
      for(const code of selected){
        if(!receiptsOnly && !original.includes(code) && !names.has(code))throw Error('Cần file danh mục có mã '+code+' để ghép lần đầu.');
      }
      if(!receiptsOnly && !alias.value.trim())throw Error('Điền tên hiển thị cho '+drug.name+'.');
      const item={id:drug.id,incoming:total(rows,'incoming')};
      if(!receiptsOnly)Object.assign(item,{code:[...selected].join(' | '),name:alias.value.trim(),ending:total(rows,'ending')});
      items.push(item);
    }
    if(!items.length)throw Error('Chọn STT cho ít nhất một thuốc cần kiểm.');
    if(!receiptsOnly){
      const changes=new Map(items.map(item=>[item.id,item]));
      validateStockCodes(inventory.map(row=>changes.get(row.id)??row));
    }
    return items;
  }
  return {collect,setNames};
}

function openImport(receiptsOnly){
  const date=day.value,inventory=catalog,snapshot=catalogVersion;
  begin((receiptsOnly?'Nhập từ kho chính':'Nhập file kho')+' · '+date);
  const file=field('File Excel hoặc CSV','file');
  file.accept='.xls,.xlsx,.csv,.tsv';
  const lookup=field(receiptsOnly?'Danh mục Excel (nếu cần tìm theo tên)':'Danh mục Excel (cần khi ghép STT mới)','file');
  lookup.required=false;lookup.accept='.xlsx,.xls';
  const status=document.createElement('small'),preview=document.createElement('small'),review=document.createElement('div');
  status.setAttribute('role','status');preview.setAttribute('role','status');el('fields').append(status,preview,review);
  let rows={},master={},mapping;
  function refresh(){
    el('err').textContent=rows.error||master.error||'';
    if(el('err').textContent)el('err').scrollIntoView({block:'nearest'});
    status.textContent=master.loading?'Đang đọc danh mục…':master.names?master.names.size+' mã trong danh mục.':'';
    status.hidden=!status.textContent;
    form.querySelector('.primary').disabled=!!(rows.loading||master.loading||rows.error||master.error);
  }
  readFile(lookup,{master:true},data=>{
    master=data;refresh();
    mapping?.setNames(master.names??new Map());
  });
  const codes=inventory.map(r=>({id:r.id,name:r.name,unit:r.unit,codes:stockCodes(r.code)}));
  const current=new Map(inventory.map(row=>[row.id,row]));
  readFile(file,{inventory:codes,receiptsOnly},data=>{
    rows=data;mapping=null;review.replaceChildren();refresh();
    preview.textContent=data.loading?'Đang đọc file…':'';
    if(data.groups){
      const {groups,missing}=data;
      preview.textContent=groups.size+' STT sau khi gộp · '+missing+' dòng thiếu STT được bỏ qua. '+
        (receiptsOnly?'Ghi tổng nhận từ kho chính trong ngày.':'Tên và mã STT đã ghép sẽ được lưu chung cho cả khoa.');
      mapping=reviewStt(review,groups,inventory,receiptsOnly,data.stockNames,master.names);
    }else if(data.items){
      preview.textContent='Trang '+data.name+' · '+data.items.length+' thuốc · bỏ qua '+data.skipped+' dòng ngoài danh mục. Các dòng cùng thuốc được cộng theo lô. '+(receiptsOnly?'Ghi tổng nhập trong ngày của các thuốc đã ghép.':'Bấm Ghi để thay toàn bộ số liệu file của ngày này.');
    }
  });
  save=async()=>{
    const selected=mapping?mapping.collect():rows.items;
    if(!selected?.length)throw Error('Hãy chọn file hợp lệ.');
    if(!mapping && selected.some(item=>{
      const drug=current.get(item.id);
      return mixedProducts(drug,stockCodes(drug.code),rows.stockNames);
    }))throw Error(mixedProductError);
    const items=selected.filter(item=>item.incoming!=null)
      .map(({id,incoming,ending})=>({id,incoming,...(receiptsOnly?{}:{ending})}));
    const action=receiptsOnly||mapping?'/api/stockReceipt':'/api/stockImport';
    const payload={day:date,items,source:receiptsOnly?'main':'report',catalogVersion:snapshot,includeNotes:true};
    if(!receiptsOnly){
      const directory=stockDirectory(inventory,rows.stockNames,master.names);
      const labels=[];
      for(const item of selected){
        const row=current.get(item.id);
        const name=item.name??row.name,code=item.code??row.code;
        const stt_names=changedCodeNames(row,stockCodes(code),directory);
        if(stt_names || row.name!==name || stockCodes(row.code).join(' | ')!==stockCodes(code).join(' | ')){
          labels.push({id:item.id,name,code,stt_names});
        }
      }
      if(!items.length && labels.length){
        await write('/api/stockSettings',{day:date,catalogVersion:snapshot,labels,includeNotes:true});
        return {notice:'Đã gỡ mã STT · '+labels.length+' thuốc'};
      }
      if(labels.length)payload.labels=labels;
    }
    await write(action,payload);
    return {notice:'Đã nhập file '+(receiptsOnly?'kho chính':'tồn kho')+' · '+items.length+' thuốc'};
  };
}

function menuButton(title,action){
  const button=document.createElement('button');
  button.type='button';button.className='secondary';button.textContent=title;button.onclick=action;
  el('fields').append(button);
}
function openDrugActions(r){
  begin(r.name);
  const submit=form.querySelector('.primary');
  submit.hidden=true;submit.disabled=true;
  menuButton('Nhập kho',()=>openReceipt(r.id));
  menuButton('Ghi chú',()=>openNote(r));
  menuButton('Sửa tên và mã STT',()=>openStockSettings(r.id));
  el('fields').firstElementChild.focus();
}
// A week ends on the ledger date. The list keeps its own day filter while charts are open.
const trends=el('trends'), trendView=el('trendView');
let trendWeek=null, trendFilter='all';

function updateListTitle(){
  el('listTitle').textContent=!trends.hidden?'Chênh lệch':closedDay?'Phiếu đã chốt':'Danh sách thuốc';
}
function setTrendView(show){
  trends.hidden=!show;
  trendView.closest('.tt-catalog').classList.toggle('trend-mode',show);
  trendView.setAttribute('aria-pressed',String(show));
  trendView.querySelector('span').textContent=show?'Danh sách':'Biểu đồ';
  el('trendFilters').hidden=!show;
  trendView.title=show?'Xem danh sách thuốc':'Xem biểu đồ chênh lệch 7 ngày';
  updateListTitle();
  if(show)syncTrends();
  else{
    clearTrends();
    applyFilters();
  }
}
function clearTrends(){
  trendWeek=null;
  el('trendCards').replaceChildren();
  el('trendEmpty').hidden=el('trendRetry').hidden=true;
  el('trendStatus').textContent=el('trendRange').textContent='';
}
trendView.onclick=()=>{
  setTrendView(trends.hidden);
  trendView.closest('.tt-catalog').scrollIntoView({block:'start'});
};
for(const button of el('trendFilters').querySelectorAll('button')){
  button.onclick=()=>{
    trendFilter=button.dataset.trendFilter;
    for(const option of el('trendFilters').children)option.setAttribute('aria-pressed',String(option===button));
    updateFinder();
  };
}
el('trendRetry').onclick=()=>readTrendWeek(trendWeek);

function syncTrends(){
  if(trends.hidden || !displayedDay || !catalog.length){
    if(trendWeek)clearTrends();
    return;
  }
  if(trendWeek?.end===displayedDay){
    if(!trendWeek.loading)drawTrends(trendWeek);
    return;
  }
  const dates=Array.from({length:comparisonDays},(_,i)=>offsetDate(displayedDay,i+1-comparisonDays));
  trendWeek={end:displayedDay,dates,history:new Map(),selected:new Map(),loading:false};
  el('trendRange').textContent='7 ngày · '+dateVN(dates[0])+' – '+dateVN(displayedDay);
  readTrendWeek(trendWeek);
}
async function readTrendWeek(week){
  if(!week || week.loading)return;
  week.loading=true;
  el('trendRetry').hidden=true;
  el('trendStatus').textContent='Đang tải chênh lệch 7 ngày…';
  const queue=week.dates.slice(0,-1).reverse().filter(date=>!week.history.has(date));
  // Two readers share the existing prior-day request. Stop queuing if the user moves on.
  async function readNext(){
    while(week===trendWeek && queue.length){
      const date=queue.shift();
      const rows=await previousStock(date).catch(()=>null);
      if(rows)week.history.set(date,rows);
    }
  }
  await Promise.all([readNext(),readNext()]);
  if(week!==trendWeek)return;
  week.loading=false;
  drawTrends(week);
}

const signedDelta=value=>value==null?'—':(value>0?'+':'')+fmt(value);
const deltaKind=value=>value==null?'missing':value<0?'negative':value>0?'positive':'even';
function trendSeries(row,week){
  const points=week.dates.map(date=>{
    const data=date===week.end?stockComparison(row,date):week.history.get(date)?.get(String(row.id));
    return data && key(data.unit)===key(row.unit)?data:null;
  });
  const values=points.map(point=>point?.delta??null);
  const changes=values.some((v,i)=>v!=null && values[i-1]!=null && values[i-1]!==v);
  // Only three consecutive measured days can demonstrate a one-day excursion.
  const spikes=values.map((v,i)=>v!=null && values[i-1]!=null && values[i-1]!==v && values[i-1]===values[i+1]);
  return {row,points,values,changes,spikes,lastSpike:spikes.lastIndexOf(true)};
}
function drawTrends(week){
  const failed=week.dates.slice(0,-1).filter(date=>!week.history.has(date));
  el('trendStatus').textContent=failed.length?'Không tải được ngày '+failed.map(dateVN).join(', ')+'.':'';
  el('trendRetry').hidden=!failed.length;
  const focused=el('trendCards').contains(document.activeElement)?document.activeElement:null;
  const focusId=focused?.closest('.trend-card')?.dataset.id;
  const focusDate=focused?.dataset.date;
  const series=orderedDrugs().map(row=>trendSeries(row,week));
  series.sort((a,b)=>b.lastSpike-a.lastSpike || Number(b.changes)-Number(a.changes));
  const cards=document.createDocumentFragment();
  for(const seriesItem of series)cards.append(trendCard(seriesItem,week));
  el('trendCards').replaceChildren(cards);
  filterTrends();
  if(focusId && focusDate){
    const card=Array.from(el('trendCards').children).find(c=>c.dataset.id===focusId);
    card?.querySelector('[data-date="'+focusDate+'"]')?.focus({preventScroll:true});
  }
}
function filterTrends(){
  const query=key(el('search').value), cards=el('trendCards').children;
  let visible=0;
  for(const card of cards){
    const match=trendFilter==='all' || card.dataset[trendFilter]==='true';
    card.hidden=!match || !card.dataset.search.includes(query);
    if(!card.hidden)visible++;
  }
  el('listCount').textContent=cards.length?(visible===cards.length?visible:visible+' / '+cards.length):'';
  el('trendEmpty').hidden=!cards.length || !!visible;
  el('trendEmpty').textContent=query?'Không có thuốc phù hợp với tìm kiếm và bộ lọc.':
    trendFilter==='spike'?'Chưa thấy thuốc lệch một ngày rồi trở về mức cũ.':'Chưa thấy biến động giữa các ngày liên tiếp.';
}
let plotSerial=0;
function trendCard({row,points,values,changes,spikes,lastSpike},week){
  const card=part('article','trend-card');
  const id=String(row.id);
  card.dataset.id=id;
  card.dataset.search=key([row.name,row.code,row.drug_name,cardNotes[row.id]].join(' '));
  card.dataset.change=changes;
  card.dataset.spike=lastSpike>=0;
  const header=part('div','trend-title'), identity=part('div','');
  const codes=stockCodes(row.code);
  identity.append(part('h4','',row.name),part('small','',[row.unit,...codes].join(' · ')));
  const latest=points[6];
  header.append(identity,part('span','trend-latest '+deltaKind(latest?.delta),
    latest?.shortText??(row.day===week.end && row.shelf!=null?'Chờ đối chiếu':'Chưa kiểm')));

  const plot=part('div','trend-plot');
  const detail=part('div','trend-detail');
  detail.setAttribute('role','status');
  const measured=values.filter(v=>v!=null);
  const high=Math.max(0,...measured),low=Math.min(0,...measured);
  const y=v=>high===low?50:12+76*(high-v)/(high-low);
  // SVG and seven equal hit areas share the same x coordinates. Break the path at every gap.
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 700 100');
  svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('aria-hidden','true');
  function path(d,style){
    const line=document.createElementNS(svg.namespaceURI,'path');
    line.setAttribute('d',d);
    line.setAttribute('class',style);
    svg.append(line);
  }
  path('M0 '+y(0)+'H700','zero-line');
  const fade='trendFade'+(++plotSerial);
  const gradient=document.createElementNS(svg.namespaceURI,'linearGradient');
  gradient.id=fade;
  gradient.setAttribute('x2','0');
  gradient.setAttribute('y2','100%');
  for(const [offset,opacity] of [[0,.25],[1,0]]){
    const stop=document.createElementNS(svg.namespaceURI,'stop');
    stop.setAttribute('offset',offset);
    stop.setAttribute('stop-color','#f58049');
    stop.setAttribute('stop-opacity',opacity);
    gradient.append(stop);
  }
  svg.append(gradient);
  // Horizontal tangents prevent overshoot. Close each continuous run independently.
  let d='',start;
  values.forEach((v,i)=>{
    if(v==null)return;
    const x=50+i*100, prev=values[i-1];
    if(prev==null){
      start=x;
      d='M'+x+' '+y(v);
    }else{
      d+='C'+(x-50)+' '+y(prev)+' '+(x-50)+' '+y(v)+' '+x+' '+y(v);
    }
    if(values[i+1]==null && x>start){
      path(d+'V100H'+start+'Z','trend-area');
      svg.lastChild.style.fill='url(#'+fade+')';
      path(d,'trend-line');
    }
  });
  plot.append(svg);
  const buttons=[];
  function selectPoint(i){
    const date=week.dates[i], point=points[i];
    buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(j===i)));
    const missing=date!==week.end && !week.history.has(date)?'Không tải được dữ liệu':'Chưa đủ số liệu để đối chiếu';
    detail.textContent=dateVN(date).slice(0,5)+' · '+(point?
      'Thực tế '+fmt(point.total)+' · Máy '+fmt(point.ending)+' · '+point.text:missing);
  }
  week.dates.forEach((date,i)=>{
    const v=values[i], label=dateVN(date).slice(0,5);
    const button=part('button','trend-point '+deltaKind(v)+(spikes[i]?' is-spike':''));
    button.type='button';
    button.dataset.date=date;
    button.dataset.delta=v??'';
    button.setAttribute('aria-pressed','false');
    button.setAttribute('aria-label',row.name+', '+dateVN(date)+', '+(points[i]?.text??'Chưa đủ số liệu')+
      (spikes[i]?', lệch một ngày rồi về mức trước':''));
    if(v!=null)button.style.setProperty('--level',y(v)+'%');
    button.append(part('b','',signedDelta(v)),part('span','trend-dot'),part('small','',label));
    button.onpointerenter=e=>{if(e.pointerType==='mouse')selectPoint(i)};
    button.onclick=()=>{
      week.selected.set(id,i);
      selectPoint(i);
    };
    plot.append(button);
    buttons.push(button);
  });
  if(week.selected.has(id))selectPoint(week.selected.get(id));
  else if(lastSpike>=0){
    const levels=values.slice(lastSpike-1,lastSpike+2).map(signedDelta).join(' → ');
    detail.append(part('strong','',dateVN(week.dates[lastSpike]).slice(0,5)+' · Lệch 1 ngày'), '  '+levels+' '+row.unit);
  }else if(measured.length && !changes && measured.every(v=>v===measured[0])){
    detail.textContent=points.find(Boolean).text+' · '+measured.length+'/7 ngày có số liệu';
  }else{
    detail.textContent=measured.length?'Có số liệu '+measured.length+'/7 ngày · Chạm để xem chi tiết':'Chưa có đủ số liệu đối chiếu';
  }
  card.append(header,plot,detail);
  return card;
}

let activeFilter='all';
const filterButtons=el('stockFilters').querySelectorAll('button');
let searchRows=[], batches=[], hasWaiting=false, finderFrame=0;
function searchEntry(line){
  const {search,status,outcome}=line.dataset;
  return {line,search,status,outcome};
}
function filterRows(){
  // Search keys already include the normalized name, codes and note.
  batches=el('items').querySelectorAll('.stock-batch');
  searchRows=Array.from(el('items').querySelectorAll('.row'),searchEntry);
  hasWaiting=searchRows.some(item=>item.outcome==='waiting');
  updateRechecks();
  applyFilters();
}
function needsRecheck(card,prior){
  const yesterday=prior?.get(card.dataset.id);
  if(!yesterday || key(yesterday.unit)!==card.dataset.recheckUnit)return null;
  const before=yesterday.delta;
  const now=Number(card.dataset.delta);
  if(!Number.isFinite(before)||!Number.isFinite(now))return null;
  return before!==now;
}
function updateRechecks(){
  const prior=priorLabels?.date===day.value?priorLabels.rows:undefined;
  let count=0;
  if(prior){
    for(const {line} of searchRows)if(needsRecheck(line,prior))count++;
  }
  setMetric('todo',prior?count:'—');
  el('continue').textContent=prior===null?'Thử lại':'Xem thuốc';
  el('todo').closest('button').title=prior===null?'Không tải được ngày trước':
    'Mức chênh lệch thay đổi so với '+dateVN(precedingDate(day.value));
}
const includePending=el('includePending');
includePending.onchange=()=>applyFilters();
function applyFilters(){
  if(finderFrame)cancelAnimationFrame(finderFrame);
  finderFrame=0;
  if(!trends.hidden){filterTrends();return;}
  const query=key(el('search').value);
  if(!hasWaiting && activeFilter==='waiting')activeFilter='all';
  const recheck=activeFilter==='recheck';
  const prior=priorLabels?.date===day.value?priorLabels.rows:undefined;
  if(!recheck)includePending.checked=false;
  el('items').classList.toggle('rechecking',recheck);
  let visible=0,missing=0,unchecked=0,changed=0;
  for(const {line,search,status,outcome} of searchRows){
    const change=recheck?needsRecheck(line,prior):false;
    const found=search.includes(query);
    if(recheck && found){
      if(line.dataset.uncheckedStock)unchecked++;
      else if(change===null)missing++;
      else if(change)changed++;
    }
    const extra=recheck && includePending.checked && line.dataset.uncheckedStock;
    const matches=change===true || extra || activeFilter==='all' || activeFilter===status || activeFilter===outcome;
    const hidden=!matches || !found;
    if(line.hidden!==hidden)line.hidden=hidden;
    if(!hidden)visible++;
  }
  for(const batch of batches){
    const empty=!batch.querySelector('.row:not([hidden])');
    if(batch.hidden!==empty)batch.hidden=empty;
    // Partial results have variable height. Never leave estimated space for hidden rows.
    batch.classList.toggle('partial',!empty && !!batch.querySelector('.row[hidden]'));
  }
  for(const button of filterButtons){
    button.hidden=button.dataset.filter==='waiting' && !hasWaiting;
    button.setAttribute('aria-pressed',String(activeFilter===button.dataset.filter));
  }
  const total=searchRows.length;
  el('columns').hidden=!visible;
  el('listCount').textContent=total?(visible===total?visible:visible+' / '+total):'';
  el('tail').textContent=visible?visible+' / '+total+' thuốc':'';
  const info=el('recheckInfo');
  info.hidden=!recheck;
  if(recheck){
    el('recheckSummary').textContent=prior===undefined?'Đang tải số liệu ngày trước…':
      prior===null?'Không tải được ngày trước. Bấm “Thử lại” trên ô Cần kiểm lại.':
      changed+' thuốc thay đổi mức chênh lệch so với '+dateVN(precedingDate(day.value))+'.'+
      (missing?' '+missing+' thuốc khác chưa đủ dữ liệu để so sánh.':'');
    includePending.parentElement.hidden=!unchecked;
    el('pendingCaption').textContent='Hiện thêm '+unchecked+' thuốc có tồn máy chưa kiểm';
  }
  el('noMatches').hidden=!total || !!visible || (recheck && !prior);
  if(!el('noMatches').hidden){
    el('noMatches').classList.toggle('complete',!query && activeFilter==='pending');
    el('noResultsText').textContent=recheck?(!prior?'Chưa thể so sánh.':query?'Không có thuốc cần kiểm lại phù hợp với tìm kiếm.':'Không có thuốc cần kiểm lại theo dữ liệu hiện có.'):query?'Không có thuốc phù hợp với tìm kiếm và bộ lọc.':
      activeFilter==='pending'?'Đã kiểm hết thuốc trong ngày.':
      activeFilter==='matched'?'Chưa có thuốc khớp với tồn máy.':'Chưa có dòng chênh lệch để hiển thị.';
  }
}
function updateFinder(){
  // Check sticky positioning before changing rows to avoid forcing layout.
  if(window.scrollY>0 && (!trends.hidden || el('noMatches').hidden)){
    const bottom=el('search').closest('.stock-finder').getBoundingClientRect().bottom;
    const top=(trends.hidden?el('items'):trends).getBoundingClientRect().top;
    if(top<bottom)window.scrollBy(0,Math.floor(top-bottom-8));
  }
  applyFilters();
}
function showList(filter){
  if(!trends.hidden)setTrendView(false);
  activeFilter=filter;
  includePending.checked=false;
  el('search').value='';
  filterRows();
  document.querySelector('.tt-catalog').scrollIntoView({block:'start'});
}
for(const button of document.querySelectorAll('[data-show]'))button.onclick=()=>{
  if(button.dataset.show==='recheck' && priorLabels?.rows===null){
    refreshPriorLabels(displayedDay);
    return;
  }
  showList(button.dataset.show);
};
for(const button of filterButtons){
  button.onclick=()=>{
    activeFilter=button.dataset.filter;
    updateFinder();
  };
}
// Keep one date picker and one set of actions across screen sizes.
const wideDay=matchMedia('(min-width:800px)');
function positionDayControls(){
  const frame=el('kiem-ke'), header=frame.querySelector('.day-head');
  const title=frame.querySelector('h1'), date=day.closest('.date');
  const actions=el('closeDay').closest('.list-actions');
  const listTitle=el('listTitle').closest('.list-title');
  if(wideDay.matches){
    header.querySelector('.day-info').prepend(title);
    header.querySelector('.day-meta').prepend(date);
    frame.querySelector('.stock-finder').prepend(listTitle);
    header.append(actions);
  }else{
    frame.querySelector('.hero').prepend(title);
    frame.querySelector('.numbers').after(date);
    actions.prepend(listTitle);
    frame.querySelector('.tt-catalog').prepend(actions);
  }
}
wideDay.addEventListener('change',positionDayControls);
positionDayControls();

el('foldNav').onclick=()=>{
  const folded=el('kiem-ke').classList.toggle('folded');
  el('foldNav').setAttribute('aria-expanded',String(!folded));
  el('foldNav').setAttribute('aria-label',folded?'Mở rộng thanh bên':'Thu gọn thanh bên');
};
el('countLink').onclick=el('clearFilters').onclick=()=>showList('all');
el('search').oninput=()=>{
  if(!finderFrame)finderFrame=requestAnimationFrame(updateFinder);
};
el('search').onkeydown=event=>{
  if(event.key==='Enter' && !event.isComposing)event.currentTarget.blur();
};
function fillRemoveChoices(){
  const select=el('removeChoice'), previous=select.value;
  select.replaceChildren(new Option('Chọn thuốc…',''));
  for(const row of catalog)select.add(new Option([row.name,row.unit].filter(Boolean).join(' · '),row.id));
  if(catalog.some(row=>row.id===previous))select.value=previous;
}
function hideRemove(){
  el('removeForm').hidden=true;el('removeChoice').value='';el('removeError').textContent='';
}
function showRemove(){
  resetEditor();fillRemoveChoices();el('removeForm').hidden=false;
  el('removeChoice').focus();
}
el('removeCancel').onclick=()=>{hideRemove();el('manage').focus();};
el('removeForm').onsubmit=async event=>{
  event.preventDefault();
  const submit=event.currentTarget.querySelector('[type=submit]');
  if(submit.disabled||!el('removeChoice').value)return;
  submit.disabled=true;
  try{
    await write('/api/stockRemove',{day:day.value,drug:el('removeChoice').value,catalogVersion,includeNotes:true});
    savedNotice('Đã xóa thuốc khỏi danh sách');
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
  if(action==='order'){openOrder();return;}
  if(action==='catalog'){openCatalogManager();return;}
  if(action==='sample'){openSampleDrugs();return;}
  if(action==='remove'){showRemove();return;}
  if(action!=='add')return;
  hideRemove();el('catalogForm').hidden=false;el('catalogForm').elements.namedItem('name').focus();
};
el('catalogCancel').onclick=()=>{resetEditor();el('manage').focus();};
el('catalogForm').onsubmit=async event=>{
  event.preventDefault();
  const editor=event.currentTarget,submit=editor.querySelector('button');
  if(submit.disabled)return;
  submit.disabled=true;el('catalogError').textContent='';
  const item=Object.fromEntries(new FormData(editor));item.scope='shelf';
  try{
    validateStockCodes([...catalog,item]);
    await write('/api/drugs',{day:day.value,items:[item]});
    editor.reset();editor.hidden=true;
    await load();el('manage').focus();
    savedNotice('Đã thêm '+item.name);
  }
  catch(e){el('catalogError').textContent=e.message;}
  finally{submit.disabled=false;}
};
el('receive').onclick=()=>openReceipt();
function openReceipt(drugId){
  if(closedDay || writing || !catalog.length)return;
  const inventory=catalog,record=stockWriter('/api/stockManual',day.value);
  begin('Nhập từ kho chính');
  menuButton('Nhập từ file',()=>openImport(true));
  const label=document.createElement('label'),select=document.createElement('select');
  label.className='stock-field';label.textContent='Thuốc';
  for(const row of inventory)select.add(new Option([row.name,row.unit,row.code].filter(Boolean).join(' · '),row.id));
  if(drugId!=null)select.value=drugId;
  label.append(select);el('fields').append(label);
  const amount=field('Số lượng vừa nhận từ kho chính','number');
  const summary=document.createElement('small');summary.setAttribute('role','status');el('fields').append(summary);
  function describeReceipt(){
    const row=inventory[select.selectedIndex];
    form.querySelector('.primary').disabled=row.main_known===false;
    if(row.main_known===false){
      summary.textContent='Số nhập cũ chưa tách nguồn. Nhập file kho chính trước khi ghi thêm.';
      return;
    }
    const received=row.incoming??0;
    summary.textContent='Đã nhận trong ngày · '+received.toLocaleString('vi-VN')+' '+row.unit+
      (row.total_only?' · Số nhận không cộng vào Tồn thực tế.':'');
  }
  select.onchange=()=>{amount.value='';describeReceipt();};
  describeReceipt();
  save=async()=>{
    const row=await record({drug:select.value,numbers:{amount:amount.valueAsNumber}});
    return {notice:'Đã lưu · Tổng nhập kho chính '+row.incoming.toLocaleString('vi-VN')+' '+row.unit+' · '+row.name};
  };
}

if(!el('countLink') || !el('excelDay') || el('compareLink')){
  const url=new URL(location.href);
  if(url.searchParams.get('so-tt-ui')!=='5'){
    url.searchParams.set('so-tt-ui','5');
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
