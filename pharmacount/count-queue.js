// Only explicit confirmations enter this outbox. Each key is one immutable
// operation, so two tabs never rewrite a shared list or generate a new ID on retry.
(function(root){
 'use strict';
 const prefix='pharmacount-submit-v1:';
 const uuid=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
 function valid(args,session){
  const {p_session,p_item,p_operation,p_values,p_expected_pack,p_note,p_expected}=args||{};
  return session===p_session && uuid.test(p_session) && uuid.test(p_operation) &&
   typeof p_item==='string' && p_item.length>0 && p_item.length<=200 &&
   typeof p_note==='string' && p_note.length<=1000 &&
   (p_expected===null||typeof p_expected==='string'&&/^\d+$/.test(p_expected)) &&
   Array.isArray(p_values) && p_values.length>0 && p_values.length<=20 && p_values.every(Number.isSafeInteger) &&
   Array.isArray(p_expected_pack) && p_expected_pack.length===p_values.length &&
   p_expected_pack.every(unit=>typeof unit?.name==='string'&&Number.isSafeInteger(unit.factor)&&unit.factor>0);
 }
 function transient(error,status){
  return status===0||status===408||status===429||status>=500||
   ['PC_TIMEOUT','AbortError','TimeoutError'].includes(error?.code||error?.name)||
   /failed to fetch|load failed|network|mất kết nối|timed? ?out|abort|fetch failed|offline/i.test(error?.message||'');
 }
 function create(storage){
  let active=null, rows=[], memoryOnly=new Map();
  function list(scope){
   if(scope===active)return rows;
   active=scope;rows=[];
   const [,session]=JSON.parse(scope);
   const keyPrefix=prefix+scope+':';
   try{
    for(let i=0;i<storage.length;i++){
     const key=storage.key(i);
     if(!key?.startsWith(keyPrefix))continue;
     try{
      const row=JSON.parse(storage.getItem(key));
      if(row.scope===scope&&valid(row.args,session)&&key===keyPrefix+row.args.p_operation)rows.push(row);
     }catch{/* Ignore a corrupt entry without sending it or deleting its neighbours. */}
    }
   }catch{/* Browser storage denied. Never promise a durable save in this case. */}
   for(const row of rows)row.issue=memoryOnly.get(row.args.p_operation)||row.issue;
   return rows.sort((a,b)=>a.time-b.time);
  }
  function key(row){return prefix+row.scope+':'+row.args.p_operation}
  function put(scope,args){
   if(!valid(args,JSON.parse(scope)[1]))return null;
   const row={scope,args,time:Date.now(),issue:''};
   try{
    storage.setItem(key(row),JSON.stringify(row));
    active=null;return row;
   }catch{return null}
  }
  function remove(row){
   if(!row)return;
   try{storage.removeItem(key(row));memoryOnly.delete(row.args.p_operation)}
   catch{memoryOnly.set(row.args.p_operation,'storage')}
   active=null;
  }
  function review(row,issue){
   try{
    if(storage.getItem(key(row)))storage.setItem(key(row),JSON.stringify({...row,issue}));
   }catch{memoryOnly.set(row.args.p_operation,issue)}
   active=null;
  }
  return {put,list,remove,review,transient,prefix,invalidate(){active=null}};
 }
 if(typeof module==='object'&&module.exports)module.exports={create,transient};
 else root.inventoryCountQueue=create(root.localStorage);
})(globalThis);
