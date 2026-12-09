const json = (data, status=200) => Response.json(data,{status, headers:{'Cache-Control':'no-store'}});
const fail = (message,status=400) => json({error:message},status);
async function api(request,env) {
  const url=new URL(request.url), db=env.DB;
  if (request.method==='POST' && request.headers.get('Origin') && request.headers.get('Origin')!==url.origin) return fail('Nguồn yêu cầu không hợp lệ.',403);
  if (url.pathname.startsWith('/api/day/') && request.method==='GET') {
    const day=url.pathname.slice('/api/day/'.length);
    if(!validDay(day)) return fail('Ngày kiểm không hợp lệ.');
    const {results}=await db.prepare(`SELECT d.*, c.data, c.revision, p.data AS previous FROM drugs d
      LEFT JOIN counts c ON c.drug=d.id AND c.day=?
      LEFT JOIN counts p ON p.drug=d.id AND p.day=?
      WHERE d.start<=? ORDER BY d.name COLLATE NOCASE, d.code`).bind(day,priorDay(day),day).all();
    return json({rows:results.map(({data,revision,previous,label_key,...drug})=>{
      const prev=previous?JSON.parse(previous):null;
      return {...drug,data:data?JSON.parse(data):{...blank(),opening:prev?.actual??null,basis:prev?.basis??(drug.scope==='shelf'?'total':'direct')},revision:revision??0,previous:prev?.actual??null};
    })});
  }
  if(url.pathname==='/api/history' && request.method==='GET') {
    const {results}=await db.prepare('SELECT day,data FROM counts ORDER BY day DESC').all();
    const days=new Map();
    for(const row of results){const tally=days.get(row.day)||{day:row.day,total:0,ok:0,diff:0,wait:0}; tally.total++; tally[result(JSON.parse(row.data)).status]++; days.set(row.day,tally);}
    return json({days:[...days.values()]});
  }
  if(request.method!=='POST') return fail('Không tìm thấy.',404);
  let b;
  try {b=await request.json();} catch {return fail('Dữ liệu không hợp lệ.');}
  if(!b || typeof b!=='object' || !validDay(b.day)) return fail('Ngày không hợp lệ.');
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
    const params=[JSON.stringify(d),b.drug,b.day];
    const q=b.revision===0?db.prepare('INSERT INTO counts(data,drug,day) VALUES(?,?,?) ON CONFLICT DO NOTHING').bind(...params):
      db.prepare('UPDATE counts SET data=?, revision=revision+1 WHERE drug=? AND day=? AND revision=?').bind(...params,b.revision);
    const write=await q.run();
    if(!write.meta.changes)return fail('Phiếu vừa được sửa ở nơi khác. Sao chép số liệu cần giữ rồi đóng và mở lại phiếu.',409);
    return json({saved:true});
  }
  return fail('Không tìm thấy.',404);
}
export default {async fetch(request,env){
  const path=new URL(request.url).pathname;
  if(path.startsWith('/api/')){try{return await api(request,env);}catch(e){console.error('inventory api',e.message);return fail('Chưa truy cập được sổ kiểm. Vui lòng thử lại.',503);}}
  if(path==='/'||path==='/index.html')return new Response(PAGE,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
  return new Response('Not found',{status:404});
}};
