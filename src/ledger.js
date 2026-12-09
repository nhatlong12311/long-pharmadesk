// The most recent physical count anchors the next day, including gaps between shifts.
// Only complete, explicitly recorded movements can advance an uncounted balance.
async function dayRows(db,day){
  const {results:drugs}=await db.prepare(`SELECT d.id,d.code,d.name,d.unit,d.scope,d.start,
    c.data,c.revision,p.day AS previousDay,p.data AS anchor FROM drugs d
    LEFT JOIN counts c ON c.drug=d.id AND c.day=?
    LEFT JOIN counts p ON p.drug=d.id AND p.day=(SELECT MAX(h.day) FROM counts h
      WHERE h.drug=d.id AND h.day<? AND json_type(h.data,'$.actual') IN ('integer','real'))
    WHERE d.start<=? ORDER BY d.name COLLATE NOCASE,d.code`).bind(day,day,day).all();
  const {results:movements}=await db.prepare(`SELECT c.drug,c.day,c.data FROM counts c
    WHERE c.day<? AND json_extract(c.data,'$.actual') IS NULL AND NOT EXISTS
    (SELECT 1 FROM counts a WHERE a.drug=c.drug AND a.day>c.day AND a.day<? AND json_type(a.data,'$.actual') IN ('integer','real'))
    ORDER BY c.drug,c.day`).bind(day,day).all();
  const byDrug=new Map();for(const m of movements){if(!byDrug.has(m.drug))byDrug.set(m.drug,[]);byDrug.get(m.drug).push(JSON.parse(m.data));}
  const report=await db.prepare('SELECT * FROM daily_reports WHERE day=?').bind(day).first();
  const lines=report?JSON.parse(report.lines):{};
  const rows=drugs.map(({data,revision,anchor,previousDay,...drug})=>{
    const last=anchor?JSON.parse(anchor):null, previous=last?.actual??null;
    let opening=previous;
    for(const m of byDrug.get(drug.id)||[]){
      if(m.opening!=null&&!m.autoOpening)opening=m.opening;
      if(m.method==='shelfIssue'){opening=null;continue;}
      if(m.outgoing!=null)opening=opening==null?null:rnd(opening+(m.incoming||0)+(m.returned||0)-m.outgoing);
      else if(m.incoming||m.returned)opening=null;
    }
    const value=data?JSON.parse(data):{...blank(),opening,basis:last?.basis??(drug.scope==='shelf'?'total':'direct')};
    if(value.autoOpening)value.opening=opening;
    const reference=lines[drug.id]||null;
    if(reference?.qty!=null){value.machine=reference.qty;value.basis=reference.scope==='total'&&drug.scope==='shelf'?'total':'direct';}
    return {...drug,data:value,revision:revision??0,previous,previousDay,suggestedOpening:opening,reference};
  });
  return {rows,report:report?{filename:report.filename,at:report.imported_at,revision:report.revision,count:Object.keys(lines).length}:null};
}
function validReportQuantity(n){
  return Number.isFinite(n)&&n>=0&&n<=999999999&&Math.abs(n*1000-Math.round(n*1000))<=0.00015;
}
async function applyReport(db,b){
  const entries=b.items;
  if(!Array.isArray(entries)||!entries.length||entries.length>300||!Number.isInteger(b.revision)||b.revision<0||typeof b.filename!=='string'||!b.filename.trim()||b.filename.length>220)
    return fail('File hoặc phiên bản dữ liệu không hợp lệ.');
  const catalog=(await db.prepare('SELECT id,scope FROM drugs WHERE start<=?').bind(b.day).all()).results;
  const valid=new Map(catalog.map(x=>[x.id,x.scope])),lines=Object.create(null);
  for(const e of entries){
    if(!e||!valid.has(e.id)||Object.hasOwn(lines,e.id)||!['total','shelf'].includes(e.scope)||(e.scope==='shelf'&&valid.get(e.id)!=='shelf'))
      return fail('Có thuốc trùng hoặc sai phạm vi kiểm.');
    const keys=valid.get(e.id)==='shelf'?['qty','returns','issued']:['qty'];
    const entry={scope:e.scope};
    for(const key of keys){
      const value=e[key];
      if(value==null)continue;
      if(!validReportQuantity(value))return fail('Số liệu trong file không hợp lệ.');
      entry[key]=value;
    }
    if(keys.every(key=>entry[key]==null))return fail('Dòng thuốc chưa có số liệu để nhập.');
    lines[e.id]=entry;
  }
  const values=[b.filename.trim(),new Date().toISOString(),JSON.stringify(lines),b.day];
  const stmt=b.revision===0?db.prepare('INSERT INTO daily_reports(filename,imported_at,lines,day) VALUES(?,?,?,?) ON CONFLICT DO NOTHING').bind(...values):
    db.prepare('UPDATE daily_reports SET filename=?,imported_at=?,lines=?,revision=revision+1 WHERE day=? AND revision=?').bind(...values,b.revision);
  const write=await stmt.run();if(!write.meta.changes)return fail('Điện thoại khác vừa nhập file cho ngày này. Đóng, tải lại và soát lại file.',409);
  return json({count:entries.length});
}
async function monthHistory(db,month){
  if(!/^\d{4}-(0[1-9]|1[012])$/.test(month))return fail('Tháng không hợp lệ.');
  const start=month+'-01',end=month+'-31';
  const initial=await dayRows(db,start);
  const balances=new Map(initial.rows.map(x=>[x.id,x.suggestedOpening]));
  const {results:records}=await db.prepare('SELECT drug,day,data FROM counts WHERE day BETWEEN ? AND ? ORDER BY day').bind(start,end).all();
  const {results:reports}=await db.prepare('SELECT day,lines FROM daily_reports WHERE day BETWEEN ? AND ? ORDER BY day').bind(start,end).all();
  const {results:catalog}=await db.prepare('SELECT id,scope FROM drugs').all();
  const scopes=new Map(catalog.map(x=>[x.id,x.scope]));
  const days=new Map();
  function record(day){if(!days.has(day))days.set(day,new Map());return days.get(day);}
  for(const r of records)record(r.day).set(r.drug,{data:JSON.parse(r.data)});
  for(const r of reports)for(const [id,ref] of Object.entries(JSON.parse(r.lines))){
    const d=record(r.day);d.set(id,{...d.get(id),ref});
  }
  const series=[];
  for(const day of [...days.keys()].sort()){
    const tally={day,total:0,ok:0,diff:0,wait:0};
    for(const [id,{data,ref}] of days.get(day)){
      let opening=balances.get(id)??null;
      const v=data?{...data}:{...blank(),opening};
      if(v.autoOpening)v.opening=opening;
      if(ref?.qty!=null){v.machine=ref.qty;v.basis=ref.scope==='total'&&scopes.get(id)==='shelf'?'total':'direct';}
      tally.total++;tally[comparison({scope:scopes.get(id),data:v,revision:data?1:0,reference:ref}).status]++;
      if(data){
        if(v.opening!=null&&!v.autoOpening)opening=v.opening;
        if(v.actual!=null)opening=v.actual;
        else if(v.method==='shelfIssue')opening=null;
        else if(v.outgoing!=null)opening=opening==null?null:rnd(opening+(v.incoming||0)+(v.returned||0)-v.outgoing);
        else if(v.incoming||v.returned)opening=null;
        balances.set(id,opening);
      }
    }
    series.push(tally);
  }
  return json({days:series.reverse()});
}
