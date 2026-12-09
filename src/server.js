const json = (data, status=200) => Response.json(data,{status, headers:{'Cache-Control':'no-store'}});
const fail = (message,status=400) => json({error:message},status);
async function api(request,env) {
  const url=new URL(request.url), db=env.DB;
  if (request.method==='POST' && request.headers.get('Origin') && request.headers.get('Origin')!==url.origin) return fail('Nguồn yêu cầu không hợp lệ.',403);
  if (url.pathname.startsWith('/api/day/') && request.method==='GET') {
    const day=url.pathname.slice('/api/day/'.length);
    if(!validDay(day)) return fail('Ngày kiểm không hợp lệ.');
    return json(await dayRows(db,day));
  }
  if(url.pathname.startsWith('/api/history/') && request.method==='GET')return monthHistory(db,url.pathname.slice('/api/history/'.length));
  if(request.method!=='POST') return fail('Không tìm thấy.',404);
  let b;
  try {b=await request.json();} catch {return fail('Dữ liệu không hợp lệ.');}
  if(!b || typeof b!=='object' || !validDay(b.day)) return fail('Ngày không hợp lệ.');
  if(url.pathname==='/api/report')return applyReport(db,b);
  if(url.pathname==='/api/drugs') {
    if(!Array.isArray(b.items)||!b.items.length||b.items.length>100) return fail('Mỗi lần có thể thêm 1 đến 100 thuốc.');
    const statements=[];
    for(const item of b.items){
      if (!item || typeof item!=='object') return fail('Dòng thuốc không hợp lệ.');
      const name=String(item.name??'').trim(), code=String(item.code??'').trim(), unit=String(item.unit??'').trim(), scope=item.scope;
      if(!name||name.length>150||!unit||unit.length>32||code.length>60||!['shelf','whole'].includes(scope)) return fail('Kiểm tra lại tên, đơn vị và phạm vi của từng thuốc.');
      const key=JSON.stringify([name,unit,code].map(s=>s.normalize('NFC').toLocaleLowerCase('vi')));
      statements.push(db.prepare('INSERT INTO drugs(id,name,code,unit,scope,start,label_key) VALUES(?,?,?,?,?,?,?)').bind(crypto.randomUUID(),name,code,unit,scope,b.day,key));
    }
    try{await db.batch(statements);}catch(e){if(/unique constraint/i.test(String(e)))return fail('Tên và đơn vị hoặc mã thuốc bị trùng. Danh sách vừa nhập chưa được thêm.',409);throw e;}
    return json({saved:true},201);
  }
  if(url.pathname==='/api/count') {
    if(typeof b.drug!=='string'||!Number.isInteger(b.revision)||b.revision<0||!b.data) return fail('Phiếu không hợp lệ.');
    const drug=await db.prepare('SELECT scope FROM drugs WHERE id=? AND start<=?').bind(b.drug,b.day).first();
    if(!drug)return fail('Không tìm thấy thuốc trong ngày đang chọn.',404);
    const d=blank();
    for(const k of ['opening','incoming','returned','outgoing','actual','machine','reserve']){
      const n=b.data[k]; if(n!==null && (typeof n!=='number'||!Number.isFinite(n)||n<0||n>999999999||Math.abs(n*1000-Math.round(n*1000))>0.00015))return fail('Số lượng phải từ 0 đến 999999999 và có tối đa 3 chữ số thập phân.');
      d[k]=n;
    }
    if(!['direct','total','sales'].includes(b.data.basis)||(drug.scope==='whole'&&b.data.basis==='total'))return fail('Cách đối chiếu không hợp lệ.');
    d.basis=b.data.basis; d.note=String(b.data.note??'').trim();
    if(d.note.length>1200)return fail('Ghi chú tối đa 1.200 ký tự.');
    if(d.basis==='sales')d.machine=null;
    if(d.basis!=='total')d.reserve=null;
    d.autoOpening=b.data.autoOpening===true;
    const reportVersion=b.reportRevision??0;
    if(!Number.isInteger(reportVersion)||reportVersion<0)return fail('Phiên bản file không hợp lệ.');
    const saved=await db.prepare(`SELECT c.data,r.lines FROM drugs d LEFT JOIN counts c ON c.drug=d.id AND c.day=?
      LEFT JOIN daily_reports r ON r.day=? WHERE d.id=?`).bind(b.day,b.day,b.drug).first();
    const original=saved?.data?JSON.parse(saved.data):null;
    if(b.data.method==='shelfIssue'){
      if(drug.scope!=='shelf'||(b.data.dutyIssued!==null&&!validReportQuantity(b.data.dutyIssued)))return fail('Số xuất trực không hợp lệ.');
      d.method='shelfIssue';
      d.dutyIssued=b.data.dutyIssued;
      d.autoOpening=false;
    }else if(original?.method==='shelfIssue'){
      return fail('Vui lòng tải lại trang và mở phiếu xuất kệ mới nhất.',409);
    }
    if(saved?.lines&&JSON.parse(saved.lines)[b.drug]?.qty!=null){
      d.machine=original?.machine??null;
      d.basis=original?.basis??(drug.scope==='shelf'?'total':'direct');
    }
    const params=[JSON.stringify(d),b.drug,b.day];
    const q=b.revision===0?db.prepare('INSERT INTO counts(data,drug,day) SELECT ?,?,? WHERE COALESCE((SELECT revision FROM daily_reports WHERE day=?),0)=? ON CONFLICT DO NOTHING').bind(...params,b.day,reportVersion):
      db.prepare('UPDATE counts SET data=?, revision=revision+1 WHERE drug=? AND day=? AND revision=? AND COALESCE((SELECT revision FROM daily_reports WHERE day=?),0)=?').bind(...params,b.revision,b.day,reportVersion);
    const write=await q.run();
    if(!write.meta.changes)return fail('Phiếu hoặc file tồn vừa được cập nhật ở máy khác. Ghi lại số cần giữ, đóng phiếu rồi mở lại để đối chiếu.',409);
    return json({saved:true});
  }
  return fail('Không tìm thấy.',404);
}
export default {async fetch(request,env){
  const url=new URL(request.url),path=url.pathname;
  try{
    if(request.method==='POST' && (request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin || !request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')))return fail('Yêu cầu không hợp lệ.',403);
    if(path==='/api/enter'&&request.method==='POST')return await enter(request,env);
    const authorized=await signedIn(request,env);
    if(path==='/api/exit'&&request.method==='POST')return Response.json({ok:true},{headers:{'Set-Cookie':sessionHeader('',0),'Cache-Control':'no-store'}});
    if(path.startsWith('/api/'))return authorized?await api(request,env):fail('Vui lòng nhập mã khoa để mở sổ.',401);
    if(path==='/sheet-reader.js'&&authorized)return new Response(SHEET_READER,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'private, max-age=86400','X-Content-Type-Options':'nosniff'}});
    if(path==='/'||path==='/index.html')return new Response(authorized?PAGE:GATE,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'}});
    return new Response('Not found',{status:404});
  }catch(e){console.error('inventory service',e.message);return fail('Chưa truy cập được sổ kiểm. Vui lòng thử lại.',503);}
}};
