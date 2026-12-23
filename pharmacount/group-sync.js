'use strict';

// Account preferences are independent of the active inventory, its JSON backups,
// and the items already shared with a team. Only the validated plan goes online.
globalThis.inventoryGroupSync = (() => {
  const field = 'pharmacount_groups_v1';
  const check = value => globalThis.inventoryGroupPlan.validate(value);
  const fingerprint = plan => plan ? JSON.stringify([plan.builtin,plan.custom,plan.assignments]) : '';
  const same = (a,b) => fingerprint(a)===fingerprint(b);
  const changed = () => Error('Tài khoản hoặc phân nhóm đã thay đổi. Hãy mở lại danh mục.');
  const invalid = () => Error('Dữ liệu phân nhóm không hợp lệ.');
  // Materialize groups only on the local catalog. Preserve explicit spreadsheet
  // groups and the device's previous values for sign-out on a shared browser.
  function project(items,plan,signedIn) {
    const model=globalThis.inventoryGroupPlan.create(plan);
    let changed=false;
    const next=items.map(item=>{
      const managed=Object.hasOwn(item,'deviceGroup');
      if (!signedIn && !managed) return item;
      const original=managed ? item.deviceGroup : item.inventoryGroup||item.raw?.['Phân nhóm']||null;
      const fromFile=!item.raw?.['Tên theo báo cáo'] && !managed &&
        (item.inventoryGroup||item.raw?.['Phân nhóm']) && item.shelf!=='Thêm thủ công';
      if (fromFile) return item;
      const group=signedIn ? model.info(item.code) : original;
      if (signedIn && group===globalThis.pharmaGroups.forItem(item)) return item;
      changed=true;
      const row={...item,inventoryGroup:group,raw:{...item.raw,'Phân nhóm':group}};
      if (signedIn) row.deviceGroup=original;
      else {
        delete row.deviceGroup;
        if (!group) {delete row.inventoryGroup;delete row.raw['Phân nhóm'];}
      }
      return row;
    });
    return changed ? next : items;
  }
  const readPlan = data => {
    if (!Number.isSafeInteger(data?.revision) || data.revision<0 ||
        (data.revision===0 ? data.plan!==null : !data.plan)) throw invalid();
    return {plan:check(data.plan),revision:data.revision};
  };

  function create({storage,request,notify=()=>{}}) {
    let active=null;
    function guard(ctx) {
      if (!ctx || ctx!==active) throw changed();
    }
    function report(ctx,phase,message='') {
      if (ctx!==active) return;
      ctx.phase=phase;
      ctx.message=message;
      notify(ctx);
    }
    // Each account has its own outbox. Check the cached value before writing
    // so a background tab cannot replace another tab's unacknowledged edits.
    function cache(ctx,record) {
      guard(ctx);
      if (ctx.raw!==storage.getItem(ctx.key)) throw changed();
      const raw=JSON.stringify(record);
      if (ctx.raw!==raw) storage.setItem(ctx.key,raw);
      ctx.raw=raw;
      ctx.record=record;
    }
    function account(connection,user,project) {
      const id=user?.is_anonymous ? null : user?.id;
      if (id && active?.id===id && active.client===connection && active.project===project) return;
      const previous=active;
      active=null;
      if (!id || !connection) {notify(null);return;}
      if (previous) notify(null);
      const key='pharmacount-groups-v1:'+JSON.stringify([project,id]);
      const ctx=active={client:connection,id,project,key,email:user.email,raw:null,record:null,
        conflict:null,task:null,phase:'loading',message:'',legacy:!!user.user_metadata?.[field]};
      try {
        ctx.raw=storage.getItem(key);
        if (ctx.raw) {
          const data=JSON.parse(ctx.raw);
          check(data.plan);check(data.base);
          if (typeof data.dirty!=='boolean' || (data.dirty&&!data.plan)) throw invalid();
          ctx.record=data;
        }
      } catch {ctx.record=null}
      notify(ctx);
      // Never issue another SDK call while Supabase is holding the auth lock.
      setTimeout(()=>{if (active===ctx) void refresh()},0);
    }
    async function authProfile(ctx) {
      guard(ctx);
      const {data,error}=await request(ctx.client.auth.getUser(),9000);
      guard(ctx);
      if (error) throw error;
      const owner=data?.user;
      if (!owner || owner.id!==ctx.id || owner.is_anonymous) throw changed();
      const packed=owner.user_metadata?.[field];
      const plan=packed==null ? null : await globalThis.inventoryGroupCodec.decode(packed);
      return {plan,packed};
    }
    async function read(ctx) {
      guard(ctx);
      const {data,error}=await request(ctx.client.rpc('pc_read_group_plan'),9000);
      guard(ctx);
      // Older deployments support bounded account settings through GoTrue.
      // Never fall back on a denied, timed out or otherwise failed table read.
      if (error?.code==='PGRST202') return {...await authProfile(ctx),profile:true};
      if (error) throw error;
      const remote=readPlan(data);
      if (!remote.revision && (ctx.legacy||ctx.record?.profile)) {
        const {plan}=await authProfile(ctx);
        if (plan) return {revision:0,plan,promote:true};
      }
      return remote;
    }
    async function write(ctx,remote,plan) {
      guard(ctx);
      if (!remote.profile) {
        const {data,error}=await request(ctx.client.rpc('pc_save_group_plan',{
          p_expected:remote.revision,p_plan:plan
        }),10000);
        if (error) throw error;
        return readPlan(data);
      }
      const packed=await globalThis.inventoryGroupCodec.encode(plan);
      const latest=await authProfile(ctx);
      guard(ctx);
      if (latest.packed!==remote.packed) return {...latest,profile:true};
      const {data,error}=await request(ctx.client.auth.updateUser({data:{[field]:packed}}),10000);
      guard(ctx);
      if (error) throw error;
      if (data?.user?.id!==ctx.id || data.user.user_metadata?.[field]!==packed) throw invalid();
      return {...await authProfile(ctx),profile:true};
    }

    async function synchronize(ctx,choice) {
      if (ctx!==active) return;
      report(ctx,'loading');
      try {
        if (globalThis.navigator?.onLine===false) throw Error('offline');
        const record=ctx.record;
        let remote=await read(ctx);
        guard(ctx);
        if (record!==ctx.record || ctx.raw!==storage.getItem(ctx.key)) throw changed();
        const local=record?.plan;
        const useRemote=choice==='remote' && same(ctx.conflict?.plan,remote.plan);
        const useLocal=choice==='local' && same(ctx.conflict?.plan,remote.plan);
        const conflict=()=>{
          ctx.conflict=remote;
          report(ctx,'conflict');
        };
        if (record?.dirty && !useRemote && !same(local,remote.plan)) {
          if (!useLocal && !same(record.base,remote.plan)) return conflict();
          remote=await write(ctx,remote,local);
          guard(ctx);
          if (!same(local,remote.plan)) return conflict();
        } else if (remote.promote) {
          remote=await write(ctx,remote,remote.plan);
          guard(ctx);
        }
        const plan=same(local,remote.plan) ? local??null : remote.plan;
        cache(ctx,{plan,base:plan,dirty:false,profile:!!remote.profile});
        ctx.conflict=null;
        report(ctx,'synced');
      } catch(error) {
        if (active!==ctx) return;
        let reason=error?.code==='GROUP_PLAN_TOO_LARGE' ? error.message : '';
        try {
          if (ctx.raw!==storage.getItem(ctx.key)) reason='Phân nhóm đã đổi ở thẻ khác. Hãy tải lại trang.';
        } catch {reason='Không đọc được phân nhóm trên thiết bị.'}
        report(ctx,'error',reason);
      }
    }
    function refresh(choice) {
      const ctx=active;
      if (!ctx || ctx.saving) return Promise.resolve();
      if (ctx.task) return ctx.task;
      ctx.task=Promise.resolve().then(()=>synchronize(ctx,choice)).finally(()=>{ctx.task=null});
      return ctx.task;
    }
    async function save(ctx,plan,commit=async()=>{}) {
      guard(ctx);
      check(plan);
      if (!plan || ctx.saving || ctx.task || ctx.phase==='conflict' || ctx.raw!==storage.getItem(ctx.key)) throw changed();
      if (!ctx.record) throw Error('Chưa tải được phân nhóm của tài khoản. Hãy kết nối mạng và thử lại.');
      const before=ctx.record;
      ctx.saving=true;
      try {
        await commit();
        guard(ctx);
        if (before!==ctx.record) throw changed();
        if (!same(plan,before.plan)) {
          cache(ctx,{...before,plan,dirty:true});
          report(ctx,'pending');
        }
      } finally {ctx.saving=false}
      if (ctx.record.dirty) await refresh();
    }
    const planFor = run => active ? active.record?.plan??null : run.groupPlan;
    return {account,refresh,save,planFor,session:()=>active};
  }
  return {create,same,project};
})();
if (typeof module!=='undefined') module.exports=globalThis.inventoryGroupSync;
