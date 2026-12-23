'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
require('../groups.js');
const plans=require('../group-plan.js');
const codec=require('../group-codec.js');
const {create,project}=require('../group-sync.js');
const profile=name=>plans.create().edit({type:'add',name}).plan;
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));
const user={id:'alice',email:'alice@example.test'};
const storage=()=>{
  const map=new Map();
  return {getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value)};
};
function service() {
  const server={revision:0,plan:null,offline:false,reads:0,writes:0};
  server.client={rpc:async(name,args)=>{
    if(server.offline)throw Error('offline');
    if(name==='pc_save_group_plan') {
      server.writes++;
      if(args.p_expected!==server.revision)return {data:{revision:server.revision,plan:server.plan,conflict:true}};
      server.plan=args.p_plan;server.revision++;
    }else {assert.equal(name,'pc_read_group_plan');server.reads++}
    return {data:{revision:server.revision,plan:server.plan}};
  }};
  return server;
}
async function device(server,store=storage(),who=user) {
  const sync=create({storage:store,request:async q=>q});
  sync.account(server.client,who,'project');
  await tick();
  await sync.refresh();
  return sync;
}
test('offline edits survive reload and account changes, reconnect saves only the owning plan',async()=>{
  const server=service(),store=storage();
  let sync=await device(server,store);
  server.offline=true;
  const local=profile('Kệ A');
  await sync.save(sync.session(),local);
  assert.equal(sync.session().phase,'error');
  assert.equal(sync.session().record.dirty,true);
  assert.equal(server.writes,0);
  sync.account(null,null,'project');
  assert.equal(sync.planFor({}),undefined);
  sync=await device(server,store,{id:'bob'});
  assert.equal(sync.planFor({groupPlan:local}),null);
  sync=await device(server,store);
  assert.deepEqual(sync.planFor({}),local);
  server.offline=false;
  await sync.refresh();
  assert.equal(sync.session().phase,'synced');
  assert.deepEqual(server.plan,local);
  assert.equal(server.writes,1);
});
test('stale devices retain unsent edits until the user chooses a version',async()=>{
  for(const choice of ['remote','local']){
    const server=service(),a=await device(server),b=await device(server);
    await a.save(a.session(),profile('Máy A'));
    await b.save(b.session(),profile('Máy B'));
    assert.equal(b.session().phase,'conflict');
    assert.equal(server.writes,1);
    assert.deepEqual(b.planFor({}),profile('Máy B'));
    await b.refresh(choice);
    assert.equal(b.session().phase,'synced');
    assert.deepEqual(server.plan,profile(choice==='remote'?'Máy A':'Máy B'));
    assert.deepEqual(b.planFor({}),server.plan);
  }
});
test('a failed inventory commit never writes preferences and a delayed response is discarded after sign out',async()=>{
  const server=service(),sync=await device(server);
  await assert.rejects(sync.save(sync.session(),profile('Mới'),async()=>{throw Error('quota')}),/quota/);
  assert.equal(server.writes,0);
  let finish;
  server.client.rpc=()=>new Promise(resolve=>finish=resolve);
  const pending=sync.refresh();
  await tick();
  sync.account(null,null,'project');
  finish({data:{revision:1,plan:profile('A')}});
  await pending;
  assert.equal(sync.session(),null);
});
test('a denied RPC does not fall back to Auth, and guests never read account plans',async()=>{
  let calls=0;
  const server={client:{rpc:async()=>{calls++;return {error:{code:'42501'}}},auth:{getUser:()=>assert.fail('auth fallback')}}};
  const sync=await device(server,storage(),{...user,is_anonymous:true});
  assert.equal(sync.session(),null);
  assert.equal(calls,0);
  const denied=await device(server);
  assert.equal(denied.session().phase,'error');
  assert.equal(denied.session().record,null);
});
test('when the table is first enabled, migrate the current user’s compact settings once',async()=>{
  const server=service();
  const plan=profile('Quầy cấp cứu');
  const packed=await codec.encode(plan);
  const account={...user,user_metadata:{pharmacount_groups_v1:packed}};
  server.client.auth={getUser:async()=>({data:{user:account}})};
  const sync=await device(server,storage(),account);
  assert.equal(server.revision,1);
  assert.deepEqual(server.plan,plan);
  await sync.refresh();
  assert.equal(server.writes,1);
});
test('local item projection keeps explicit file groups, count keys and source names, and reverses on logout',()=>{
  const {plan}=plans.create(profile('Quầy B')).edit({type:'assign',code:'MICHRT203',name:'Quầy B'});
  const row={id:'r1',code:'MICHRT203',stock:58,raw:{'Tên theo báo cáo':'Mẫu, 5 mg'}};
  const explicit={id:'r2',code:'MICHRT203',inventoryGroup:'Khu 1'};
  const next=project([row,explicit],plan,true);
  assert.equal(next[0].inventoryGroup,'Quầy B');
  assert.equal(next[0].stock,58);
  assert.equal(next[0].id,'r1');
  assert.equal(next[0].raw['Tên theo báo cáo'],'Mẫu, 5 mg');
  assert.equal(next[1],explicit);
  assert.equal(globalThis.pharmaGroups.forItem(project(next,null,false)[0]),'Kháng sinh 1.3');
});

test('reading an old account plan keeps the revision stable until a user edits it',async()=>{
  const server=service();
  server.revision=7;
  server.plan={builtin:[...globalThis.pharmaGroups.legacy],custom:['Kệ B'],assignments:[['A','Kệ B']]};
  const sync=await device(server);
  const model=plans.create(sync.planFor({}));
  assert.equal(model.info('MICHRT203'),'Kháng sinh 1.3');
  assert.equal(server.writes,0);
  await sync.save(sync.session(),model.edit({type:'rename',from:'Kệ B',name:'Quầy'}).plan);
  assert.equal(server.revision,8);
  assert.equal(server.plan.builtin.length,11);
  assert.equal(plans.create((await device(server)).planFor({})).info('A'),'Quầy');
});
