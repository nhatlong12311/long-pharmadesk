'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const sync=require('../roster-sync.js');
const field='pharmacount_roster_v1';
const sample=()=>({names:['NV 1','NV 2','NV 3'],selected:['NV 1','NV 3'],priority:['NV 2','NV 1']});
const user={id:'account-a'};
function service() {
  const server={owner:user,metadata:{language:'vi',pharmacount_groups_v1:'plan'},writes:[],reads:0};
  const snapshot=()=>({data:{user:{...server.owner,user_metadata:structuredClone(server.metadata)}}});
  server.client={auth:{
    getUser:async()=>{server.reads++;return snapshot()},
    updateUser:async({data})=>{
      server.writes.push(data);
      for (const [key,value] of Object.entries(data)) {
        if (value===null) delete server.metadata[key];
        else server.metadata[key]=structuredClone(value);
      }
      return snapshot();
    }
  }};
  return server;
}
function device(server) {
  const api=sync.create({request:async q=>q});
  const ctx=api.account(server.client,user,'project');
  assert.equal(ctx,api.session());
  return {api,ctx};
}

test('roster validation canonicalizes names and preserves order and unchecked priorities',()=>{
  assert.equal(globalThis.inventoryRosterSync,sync);
  const raw={names:[' NV 1 ',' NV Đo\u0309 '],selected:[],priority:['nv đỏ','NV 1'],extra:'unused'};
  const result=sync.validate(raw);
  assert.deepEqual(result,{names:['NV 1','NV Đỏ'],selected:[],priority:['NV Đỏ','NV 1']});
  result.names[0]='test';
  assert.equal(raw.names[0],' NV 1 ');
  assert.equal(sync.validate(null),null);
  for (const change of [
    {names:[]},{names:[' ']},{names:['NV 1','nv   1']},{names:['test\nnext']},
    {names:[1]},{names:['A'.repeat(121)]},{names:Array(2)},{names:Array(257).fill('A')},
    {selected:undefined},{priority:'NV 1'},{selected:['NV 2','nv 2']},
    {priority:['NV 1','NV 1']},{selected:['NV 4']},{priority:['NV 4']}
  ]) assert.throws(()=>sync.validate({...sample(),...change}),{code:'ROSTER_INVALID'});
});

test('one account can load, edit and clear on different devices without changing group settings',async()=>{
  const server=service(),a=device(server),b=device(server);
  assert.equal(await a.api.read(a.ctx),null);
  const data={...sample(),extra:'unused'};
  const saved=await a.api.save(a.ctx,data);
  assert.deepEqual(saved,sample());
  assert.deepEqual(server.writes,[{[field]:[sample().names,[0,2],[1,0]]}]);
  saved.names[0]='other';
  data.priority.pop();
  assert.deepEqual(await b.api.read(b.ctx),sample());
  const next={...sample(),priority:['NV 3','NV 2'],selected:[]};
  assert.deepEqual(await b.api.save(b.ctx,next),next);
  assert.deepEqual(await a.api.read(a.ctx),next);
  await a.api.save(a.ctx,next);
  assert.equal(server.writes.length,2);
  assert.equal(await a.api.save(a.ctx,null),null);
  assert.equal(await b.api.read(b.ctx),null);
  assert.deepEqual(server.metadata,{language:'vi',pharmacount_groups_v1:'plan'});
});

test('a stale device must re-read to replace a changed roster',async()=>{
  const server=service(),a=device(server),b=device(server);
  await assert.rejects(a.api.save(a.ctx,sample()),{code:'ROSTER_UNAVAILABLE'});
  await Promise.all([a.api.read(a.ctx),b.api.read(b.ctx)]);
  await a.api.save(a.ctx,sample());
  const updated={...sample(),priority:[]};
  await assert.rejects(b.api.save(b.ctx,updated),{code:'ROSTER_CONFLICT'});
  assert.equal(server.writes.length,1);
  assert.deepEqual(await b.api.read(b.ctx),sample());
  assert.deepEqual(await b.api.save(b.ctx,updated),updated);
  await assert.rejects(a.api.save(a.ctx,null),{code:'ROSTER_CONFLICT'});
  assert.deepEqual(await a.api.read(a.ctx),updated);
});

test('rapid changes use isolated input snapshots and an immediate reopen sees the last saved state',async()=>{
  const server=service(),{api,ctx}=device(server);
  await api.read(ctx);
  const roster=sample();
  const one=api.save(ctx,roster);
  roster.selected=[];
  const two=api.save(ctx,roster);
  const three=api.read(ctx);
  assert.deepEqual(await one,sample());
  assert.deepEqual(await two,roster);
  assert.deepEqual(await three,roster);
  assert.equal(server.writes.length,2);
});

test('anonymous, signed-out and changed users cannot read or write the previous account',async()=>{
  const server=service(),{api,ctx}=device(server);
  assert.equal(api.account(server.client,{...user},'project'),ctx);
  for (const login of [null,{...user,is_anonymous:true}]) {
    assert.equal(api.account(server.client,login,'project'),null);
    await assert.rejects(api.read(api.session()),{code:'ROSTER_CHANGED'});
    await assert.rejects(api.save(ctx,sample()),{code:'ROSTER_CHANGED'});
  }
  assert.equal(server.reads,0);
  const next=api.account(server.client,user,'other-project');
  assert.notEqual(next,ctx);
  await api.read(next);
  server.owner={id:'account-b'};
  await assert.rejects(api.save(next,sample()),{code:'ROSTER_CHANGED'});
  await assert.rejects(api.read(next),{code:'ROSTER_CHANGED'});
  assert.equal(server.writes.length,0);
});

test('logging out during a pre-write read discards pending and queued edits even after signing back in',async()=>{
  const server=service(),{api,ctx}=device(server);
  await api.read(ctx);
  const start=Promise.withResolvers(),release=Promise.withResolvers();
  const read=server.client.auth.getUser;
  server.client.auth.getUser=async()=>{
    start.resolve();
    await release.promise;
    return read();
  };
  const pending=api.save(ctx,sample());
  const queued=api.save(ctx,{...sample(),priority:[]});
  await start.promise;
  api.account(null,null,'project');
  const reconnected=api.account(server.client,user,'project');
  release.resolve();
  await assert.rejects(pending,{code:'ROSTER_CHANGED'});
  await assert.rejects(queued,{code:'ROSTER_CHANGED'});
  assert.equal(server.writes.length,0);
  assert.equal(await api.read(reconnected),null);
});

test('a write must be acknowledged and confirmed on re-read, and retries are idempotent',async()=>{
  const server=service(),{api,ctx}=device(server);
  await api.read(ctx);
  const write=server.client.auth.updateUser;
  server.client.auth.updateUser=async args=>{
    const result=await write(args);
    server.metadata[field]=[['NV 4'],[0],[]];
    return result;
  };
  await assert.rejects(api.save(ctx,sample()),{code:'ROSTER_CONFLICT'});
  assert.deepEqual((await api.read(ctx)).names,['NV 4']);
  server.client.auth.updateUser=async args=>{
    await write(args);
    throw Error('Session timeout');
  };
  await assert.rejects(api.save(ctx,sample()),{code:'ROSTER_UNAVAILABLE'});
  assert.deepEqual(await api.save(ctx,sample()),sample());
  assert.equal(server.writes.length,2);
  server.client.auth.updateUser=server.client.auth.getUser;
  await assert.rejects(api.save(ctx,null),{code:'ROSTER_UNAVAILABLE'});
});

test('invalid or oversized preferences are never truncated, replaced or misread as an empty account',async()=>{
  const server=service(),{api,ctx}=device(server);
  for (const value of [false,'bad',{},[],[[],[],[]],[['A'],[1],[]],[['A'],['0'],[]],
    [['A'],[0.5],[]],[['A'],[0],[0,0]],[['A','a'],[],[]],[['A'],[],[-1]]]) {
    server.metadata[field]=value;
    await assert.rejects(api.read(ctx),{code:'ROSTER_INVALID'});
  }
  delete server.metadata[field];
  await api.read(ctx);
  const roster={names:Array.from({length:40},(_,i)=>'Đ'.repeat(38)+i),selected:[],priority:[]};
  await assert.rejects(api.save(ctx,roster),{code:'ROSTER_TOO_LARGE'});
  server.metadata.pharmacount_groups_v1='a'.repeat(2600);
  roster.names.length=20;
  await assert.rejects(api.save(ctx,roster),{code:'ROSTER_TOO_LARGE'});
  server.client.auth.getUser=async()=>({error:{message:'sensitive server response'}});
  await assert.rejects(api.read(ctx),e=>e.code==='ROSTER_UNAVAILABLE'&&!e.message.includes('sensitive'));
  assert.equal(server.writes.length,0);
});
