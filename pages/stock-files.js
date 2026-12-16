// One short-lived worker per file keeps XLSX parsing off the counting screen.
importScripts('../xlsx.full.min.js');

const key=value=>String(value??'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('đ','d').replace(/\s+/g,' ');
const sttKey=value=>String(value??'').trim().toUpperCase();
const maxQuantity=999999999;

function quantity(value,line){
  const raw=String(value??'').trim();
  const n=typeof value==='number'?value:/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,3})?$/.test(raw)
    ?Number(raw.replaceAll('.','').replace(',','.')):NaN;
  if(!Number.isFinite(n)||n<0||n>maxQuantity)throw Error('Số lượng không hợp lệ tại dòng '+line+'.');
  // Excel numeric cells can include floating-point noise. Reject extra digits
  // before summing lots so an invalid amount never silently becomes zero.
  const rounded=Math.round(n*1000)/1000;
  if(Math.abs(n-rounded)>4*Number.EPSILON*Math.max(1,n)){
    throw Error('Số lượng tại dòng '+line+' chỉ được có tối đa 3 chữ số thập phân.');
  }
  return rounded;
}

function addQuantities(group,row,columns,line,receiptsOnly){
  for(const field of receiptsOnly?['incoming']:['incoming','ending']){
    group[field]=Math.round((group[field]+quantity(row[columns[field]],line))*1000)/1000;
    if(group[field]>maxQuantity)throw Error('Tổng số lượng vượt quá 999.999.999 tại dòng '+line+'.');
  }
}

function checkUnit(expected,value,line){
  const unit=String(value??'').trim();
  if(unit && expected && key(unit)!==key(expected)){
    throw Error('Sai đơn vị tính tại dòng '+line+'. Cần '+expected+', trong file là '+unit+'.');
  }
  return expected||unit;
}

function addStockName(names,code,value){
  const name=String(value??'').trim().replace(/\s+/g,' ');
  if(!code || !name)return;
  if(!names.has(code))names.set(code,new Set());
  names.get(code).add(name);
}

function pivotStt(lines,header,columns,receiptsOnly){
  const groups=new Map(),stockNames=new Map();
  let missing=0;
  for(let i=header+1;i<lines.length;i++){
    const row=lines[i];
    if(!String(row[columns.incoming]??'').trim() && (receiptsOnly||!String(row[columns.ending]??'').trim()))continue;
    const code=sttKey(row[columns.stt]);
    if(!code){missing++;continue;}
    const group=groups.get(code)??{code,incoming:0,ending:0};
    group.unit=checkUnit(group.unit,row[columns.unit],i+1);
    addStockName(stockNames,code,row[columns.name]);
    addQuantities(group,row,columns,i+1,receiptsOnly);
    groups.set(code,group);
  }
  if(!groups.size)throw Error('Không có dòng STT và số lượng hợp lệ.');
  return {groups,missing,stockNames};
}

function catalogNames(book){
  const names=new Map();
  for(const sheetName of book.SheetNames){
    const sheet=book.Sheets[sheetName],range=XLSX.utils.decode_range(sheet['!ref']||'A1');
    if(range.e.c<15)continue;
    range.s.c=0;
    range.e.c=15;
    const rows=XLSX.utils.sheet_to_json(sheet,{header:1,range,defval:''});
    const header=rows.findIndex(r=>key(r[15])==='ma thong tu' && key(r[5])==='ham luong');
    if(header<0)continue;
    for(let i=header+1;i<rows.length;i++){
      const r=rows[i],code=sttKey(r[15]),name=String(r[2]??'').trim(),strength=String(r[5]??'').trim();
      if(!code||!name||/^\d+$/.test(name))continue;
      const labels=names.get(code)??new Set();
      labels.add([name,strength].filter(Boolean).join(' '));
      names.set(code,labels);
    }
  }
  if(!names.size)throw Error('Danh mục cần cột C tên dược, F hàm lượng và P mã thông tư.');
  return names;
}

function headings(row){
  const h=row.map(key),index=(...labels)=>h.findIndex(v=>labels.includes(v));
  return {
    stt:index('stt'),unit:index('dvt','don vi tinh','don vi'),
    code:index('ma','ma thuoc','ma duoc','ma hang','ma vat tu','ma hang hoa'),
    name:index('ten thuoc','ten hang','ten hang hoa','ten duoc','ten vat tu','ten duoc pham','ten thuoc, ham luong','ten thuoc - ham luong'),
    incoming:index('nhap','sl nhap','so luong nhap','nhap trong ky','tong nhap'),
    ending:index('ton cuoi','ton cuoi ky','ton cuoi ngay','sl ton cuoi','so luong ton cuoi')
  };
}

// Older exports use a drug code or name and sometimes a separate row counter.
function legacyRows(sheet,lines,header,c,inventory,receiptsOnly){
  const byCode=new Map(),byName=new Map(),totals=new Map(),stockNames=new Map();
  const units=new Map();
  const index=(map,value,row)=>map.set(value,map.has(value)?null:row);
  for(const row of inventory){
    for(const code of row.codes)index(byCode,code,row);
    index(byName,key(row.name),row);
  }
  const formatted=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:false});
  let skipped=0;
  for(let i=header+1;i<lines.length;i++){
    const row=lines[i],code=sttKey(formatted[i][c.code]),name=key(row[c.name]);
    if(!code&&!name)continue;
    const drug=code?byCode.get(code):byName.get(name);
    if(drug===undefined){skipped++;continue;}
    if(drug===null)throw Error('Dòng '+(i+1)+' trùng tên hoặc mã. Kiểm tra lại danh mục.');
    units.set(drug.id,checkUnit(units.get(drug.id) || drug.unit,row[c.unit],i+1));
    addStockName(stockNames,code,row[c.name]);
    const item=totals.get(drug.id)??{id:drug.id,incoming:0,...(receiptsOnly?{}:{ending:0})};
    addQuantities(item,row,c,i+1,receiptsOnly);
    totals.set(drug.id,item);
  }
  if(!totals.size)throw Error('Chưa ghép được thuốc nào với danh mục.');
  return {items:[...totals.values()],skipped,stockNames};
}

function stockFile(book,inventory=[],receiptsOnly=false){
  for(const name of book.SheetNames){
    const sheet=book.Sheets[name],lines=XLSX.utils.sheet_to_json(sheet,{header:1,defval:''});
    for(let i=0;i<lines.length;i++){
      const c=headings(lines[i]);
      if(c.incoming<0||(!receiptsOnly&&c.ending<0))continue;
      if(c.stt>=0){
        if(!receiptsOnly||c.ending>=0||c.code<0)return pivotStt(lines,i,c,receiptsOnly);
        const codes=new Set(inventory.flatMap(row=>row.codes));
        const body=lines.slice(i+1);
        const counter=body.some(r=>codes.has(sttKey(r[c.code]))) &&
          !body.some(r=>/\D/.test(sttKey(r[c.stt]))||codes.has(sttKey(r[c.stt])));
        if(!counter)return pivotStt(lines,i,c,receiptsOnly);
      }
      if(c.code>=0||c.name>=0)return {name,...legacyRows(sheet,lines,i,c,inventory,receiptsOnly)};
    }
  }
  throw Error('Cần cột STT, mã hoặc tên thuốc kèm cột Nhập'+(receiptsOnly?'.':' và Tồn cuối.'));
}

self.onmessage=async({data:{file,master,inventory,receiptsOnly}})=>{
  try{
    const csv=/\.(csv|tsv)$/i.test(file.name);
    const contents=csv?await file.text():await file.arrayBuffer();
    const book=XLSX.read(contents,{type:csv?'string':'array',raw:true,dense:true,cellHTML:false,cellFormula:false});
    self.postMessage(master?{names:catalogNames(book)}:stockFile(book,inventory,receiptsOnly));
  }catch(error){
    self.postMessage({error:error.message});
  }
};
