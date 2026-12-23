'use strict';

// Private account preferences. Only a chosen worker's name is copied to an
// assigned inventory row by the rounds module. Never cache the roster by run.
globalThis.inventoryRosterSync = (() => {
  const field='pharmacount_roster_v1';
  const error=(code,message)=>Object.assign(Error(message),{code});
  const invalid=()=>error('ROSTER_INVALID','Danh sách nhân sự không hợp lệ. Hãy kiểm tra họ tên và thứ tự ưu tiên.');
  const changed=()=>error('ROSTER_CHANGED','Tài khoản đã thay đổi. Hãy mở lại phần phân công.');
  const conflict=()=>error('ROSTER_CONFLICT','Danh sách nhân sự đã thay đổi trên máy khác. Hãy tải lại danh sách từ tài khoản.');
  const unavailable=()=>error('ROSTER_UNAVAILABLE','Chưa đồng bộ được danh sách nhân sự. Hãy kiểm tra kết nối và thử lại.');
  const tooLarge=()=>error('ROSTER_TOO_LARGE','Danh sách nhân sự vượt dung lượng đồng bộ của tài khoản. Hãy rút gọn danh sách.');
  const size=value=>new TextEncoder().encode(JSON.stringify(value)).length;
  const key=name=>name.replace(/\s+/g,' ').toLowerCase();

  function validate(roster) {
    if (roster===null) return null;
    const all=new Map();
    function list(values,subset) {
      if (!Array.isArray(values) || values.length>256) throw invalid();
      const seen=new Set();
      return Array.from(values,raw=>{
        if (typeof raw!=='string') throw invalid();
        const name=raw.normalize('NFC').trim();
        if (!name || name.length>120 || /[\u0000-\u001f\u007f]/.test(name)) throw invalid();
        const k=key(name);
        if (seen.has(k)) throw error('ROSTER_INVALID','Danh sách nhân sự hoặc ưu tiên có họ tên trùng nhau.');
        seen.add(k);
        if (!subset) all.set(k,name);
        if (!all.has(k)) throw invalid();
        return all.get(k);
      });
    }
    const names=list(roster?.names,false);
    if (!names.length) throw invalid();
    return {names,selected:list(roster.selected,true),priority:list(roster.priority,true)};
  }

  // Store names once, retaining the order of both lists. A priority may be
  // unchecked for this round and eligible again next time.
  function pack(roster) {
    if (roster===null) return null;
    const {names,selected,priority}=validate(roster);
    const index=new Map(names.map((name,i)=>[name,i]));
    const value=[names,selected.map(n=>index.get(n)),priority.map(n=>index.get(n))];
    if (size(value)>2600) throw tooLarge();
    return value;
  }
  function unpack(value) {
    if (value==null) return null;
    if (!Array.isArray(value) || value.length!==3 || !Array.from(value).every(v=>Array.isArray(v) && v.length<=256)) throw invalid();
    const [names,selected,priority]=value;
    function name(i) {
      if (!Number.isSafeInteger(i) || i<0 || i>=names.length) throw invalid();
      return names[i];
    }
    const roster=validate({names,selected:selected.map(name),priority:priority.map(name)});
    if (size(value)>2600) throw invalid();
    return roster;
  }

  function create({request}) {
    let active=null,base,queue;
    function account(client,user,project) {
      const id=user?.is_anonymous ? null : user?.id;
      if (id && active?.id===id && active.client===client && active.project===project) return active;
      base=undefined;
      queue=Promise.resolve();
      active=client && id ? {client,id,project} : null;
      return active;
    }
    function guard(ctx) {
      if (!ctx || active!==ctx) throw changed();
    }
    // Serialize rapid checkbox edits and any subsequent reopen. Drop work
    // queued on a former login even when the next user has the same email.
    function run(ctx,action) {
      guard(ctx);
      const task=queue.then(()=>{guard(ctx);return action()});
      queue=task.then(()=>{},()=>{});
      return task;
    }
    async function profile(ctx,patch) {
      guard(ctx);
      const auth=ctx.client.auth;
      let result;
      try {
        result=await request(patch ? auth.updateUser({data:patch}) : auth.getUser(),10000);
      } catch {
        guard(ctx);
        throw unavailable();
      }
      guard(ctx);
      if (result?.error) throw unavailable();
      const user=result?.data?.user;
      if (!user || user.id!==ctx.id || user.is_anonymous) throw changed();
      const metadata=user.user_metadata??{};
      const roster=unpack(metadata[field]);
      return {roster,signature:JSON.stringify(metadata[field]??null),groups:metadata.pharmacount_groups_v1};
    }
    async function read(ctx) {
      return run(ctx,async()=>{
        const latest=await profile(ctx);
        guard(ctx);
        base=latest.signature;
        return latest.roster;
      });
    }
    async function save(ctx,roster) {
      guard(ctx);
      const value=pack(roster),expected=JSON.stringify(value);
      return run(ctx,async()=>{
        if (base===undefined) throw error('ROSTER_UNAVAILABLE','Hãy tải danh sách nhân sự từ tài khoản trước khi lưu.');
        let latest=await profile(ctx);
        guard(ctx);
        // A timed-out previous update may already have reached the server.
        if (latest.signature!==expected) {
          if (latest.signature!==base) throw conflict();
          // Older projects also keep their group plan in Auth metadata.
          // Bound the combined payload carried in account tokens.
          if (value && typeof latest.groups==='string' && size([latest.groups,value])>3800) throw tooLarge();
          const updated=await profile(ctx,{[field]:value});
          guard(ctx);
          if (updated.signature!==expected) throw unavailable();
          latest=await profile(ctx);
          guard(ctx);
          if (latest.signature!==expected) throw conflict();
        }
        base=latest.signature;
        return latest.roster;
      });
    }
    return {account,session:()=>active,read,save};
  }
  return {validate,create};
})();
if (typeof module!=='undefined') module.exports=globalThis.inventoryRosterSync;
