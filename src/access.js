const sessionCookie = '__Host-khoa';
const lifetime = 30 * 24 * 60 * 60;
const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
const normalizedCode = s => String(s||'').trim().toUpperCase().replace(/[\s-]/g,'');
async function signature(env,message){
  const key=await crypto.subtle.importKey('raw',encoder.encode(env.SESSION_KEY+'|'+env.WARD_CODE),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(await crypto.subtle.sign('HMAC',key,encoder.encode(message)));
}
function equalText(a,b){
  if(a.length!==b.length)return false;
  let mismatch=0;for(let i=0;i<a.length;i++)mismatch|=a.charCodeAt(i)^b.charCodeAt(i);
  return mismatch===0;
}
function sessionHeader(value,age){
  return sessionCookie+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age;
}
async function signedIn(request,env){
  const source=(request.headers.get('Cookie')||'').split(/;\s*/).find(x=>x.startsWith(sessionCookie+'='));
  if(!source||!env.SESSION_KEY||!env.WARD_CODE)return false;
  const token=source.slice(sessionCookie.length+1);
  if(!/^\d{10}\.[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(token))return false;
  const [expiry,nonce,mac]=token.split('.');
  return Number(expiry)>Date.now()/1000 && equalText(mac,await signature(env,'session:'+expiry+'.'+nonce));
}
async function enter(request,env){
  if(!env.SESSION_KEY||!env.WARD_CODE)return fail('Chưa cấu hình được mã khoa.',503);
  let value;try{value=await request.json();}catch{return fail('Mã không hợp lệ.');}
  const now=Math.floor(Date.now()/1000),ip=request.headers.get('cf-connecting-ip')||'local';
  const key=await signature(env,'attempt:'+ip);
  const attempt=await env.DB.prepare('SELECT attempts,expires FROM code_attempts WHERE key=?').bind(key).first();
  if(attempt?.expires>now&&attempt.attempts>=12)return fail('Đã thử sai nhiều lần. Vui lòng thử lại sau 5 phút.',429);
  if(!equalText(normalizedCode(value?.code),normalizedCode(env.WARD_CODE))){
    await env.DB.prepare(`INSERT INTO code_attempts(key,attempts,expires) VALUES(?,1,?)
      ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN expires<=? THEN 1 ELSE attempts+1 END,
      expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END`).bind(key,now+300,now,now).run();
    return fail('Mã khoa chưa đúng. Hãy kiểm tra và nhập lại.',401);
  }
  await env.DB.prepare('DELETE FROM code_attempts WHERE key=? OR expires<=?').bind(key,now).run();
  const stamp=(now+lifetime)+'.'+crypto.randomUUID();
  return Response.json({ok:true},{headers:{'Set-Cookie':sessionHeader(stamp+'.'+await signature(env,'session:'+stamp),lifetime),'Cache-Control':'no-store'}});
}
