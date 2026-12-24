'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {create,transient}=require('../count-queue.js');

const session=randomUUID();
const scope=person=>JSON.stringify(['cloud',session,person]);
const request=(id,amount)=>({p_session:session,p_operation:randomUUID(),p_item:id,
 p_values:[amount],p_expected:null,p_expected_pack:[{name:'Đơn vị lẻ',factor:1}],p_note:''});
function memory(){
 const data=new Map();
 return {get length(){return data.size},key:i=>Array.from(data.keys())[i],
  getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
}
test('preserve original UUID, expected version, zero, negatives, identity, round and review state after reload',()=>{
 const store=memory(),one=create(store),two=create(store),a=scope('guest:an'),b=scope('guest:bình');
 const x=request('base',0),y={...request('pc-le:0',-3),p_expected:'712'};
 one.put(a,x);two.put(a,y);one.put(b,request('base',16));
 const fresh=create(store);
 assert.deepEqual(fresh.list(a).map(row=>row.args),[x,y]);
 assert.deepEqual(fresh.list(b).map(row=>row.args.p_values),[[16]]);
 assert.equal(fresh.list(scope(randomUUID())).length,0);
 const [first,second]=fresh.list(a);
 one.remove(first);two.review(second,'conflict');
 fresh.invalidate();
 assert.deepEqual(fresh.list(a).map(row=>[row.args,row.issue]),[[y,'conflict']]);
 assert.equal(fresh.list(b).length,1);
});
test('reject untrusted payloads and do not claim a durable write if storage is full',()=>{
 const store=memory(),q=create(store),a=scope('guest:a'),args=request('drug',20);
 assert.equal(q.put(a,{...args,p_session:randomUUID()}),null);
 assert.equal(q.put(a,{...args,p_values:[0,1]}),null);
 assert.equal(q.put(a,{...args,p_values:[2.3]}),null);
 assert.equal(q.put(a,{...args,p_operation:'changed'}),null);
 store.setItem=()=>{throw Error('QuotaExceededError')};
 assert.equal(q.put(a,args),null);
 assert.deepEqual(q.list(a),[]);
});
test('retry connection failures, lost replies and throttling but stop on definitive rejection',()=>{
 for(const error of [{code:'PC_TIMEOUT'},{message:'TypeError: Failed to fetch'},{name:'AbortError'}])
  assert.equal(transient(error),true);
 for(const status of [0,408,429,502,503])assert.equal(transient({},status),true);
 for(const status of [400,401,403,409])assert.equal(transient({code:'42501'},status),false);
});
