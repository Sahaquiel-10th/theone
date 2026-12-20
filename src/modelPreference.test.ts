import test from 'node:test';
import assert from 'node:assert/strict';
import {createModelPreference,draftModel,modelInUse} from './modelPreference';

const choices=[{id:'one',name:'模型一',kind:'chat'},{id:'two',name:'模型二',kind:'chat'},{id:'image',name:'生成图片',kind:'image'}] as const;
const catalogue=(id='one')=>({models:[...choices],defaultModelId:id});
function setup(){
  const calls:{url:string;method:string;body:unknown}[]=[];
  let server='one';
  let post:(id:string)=>Promise<unknown>=async id=>({modelId:server=id});
  let get:()=>Promise<unknown>=async()=>catalogue(server);
  const controller=createModelPreference(async<T>(url:string,init?:RequestInit)=>{
    const method=init?.method??'GET',body=init?.body?JSON.parse(String(init.body)):undefined;
    calls.push({url,method,body});
    return await(method==='PATCH'?post(body.modelId):get()) as T;
  });
  return {controller,calls,set post(fn:typeof post){post=fn;},set get(fn:typeof get){get=fn;},set server(value:string){server=value;}};
}
test('an acknowledged preference applies to the next ordinary message while explicit drafts stay pinned',async()=>{
  const f=setup(),c=f.controller;await c.refresh();
  const phases:string[]=[];const off=c.subscribe(()=>phases.push(c.getSnapshot().phase));
  await c.select('two');off();
  assert.equal(draftModel(c.getSnapshot(),''),'two');
  assert.equal(draftModel(c.getSnapshot(),'one'),'one');
  assert.equal(draftModel(c.getSnapshot(),'missing'),'two');
  assert.deepEqual(phases,['saving','confirmed']);
  await c.select('two');await c.select('image');await c.select('missing');
  assert.deepEqual(f.calls.slice(1),[{url:'/api/me/model',method:'PATCH',body:{modelId:'two'}}]);
});
test('a failed save reads back the actual setting. Only user retry can issue another write',async()=>{
  const f=setup(),c=f.controller;await c.refresh();f.post=async()=>{throw Error('503');};
  await c.select('two');
  assert.equal(c.getSnapshot().defaultModelId,'one');assert.equal(c.getSnapshot().phase,'unchanged');
  assert.deepEqual(f.calls.map(x=>x.method),['GET','PATCH','GET']);
  f.post=async id=>({modelId:id});await c.select('two');
  assert.equal(c.getSnapshot().defaultModelId,'two');
});
test('a lost response or mismatched acknowledgement is verified without repeating the PATCH',async()=>{
  for(const lost of [true,false]){
    const f=setup(),c=f.controller;await c.refresh();
    f.post=async id=>{f.server=id;if(lost)throw Error('timeout');return {modelId:'wrong'};};
    await c.select('two');assert.equal(c.getSnapshot().phase,'confirmed');
    assert.equal(draftModel(c.getSnapshot(),''),'two');
    assert.deepEqual(f.calls.map(x=>x.method),['GET','PATCH','GET']);
  }
});
test('an inconclusive read preserves the last confirmed selection and checking again is read-only',async()=>{
  const f=setup(),c=f.controller;await c.refresh();
  f.post=async()=>({});f.get=async()=>catalogue('not-returned');await c.select('two');
  assert.equal(c.getSnapshot().phase,'unknown');assert.equal(c.getSnapshot().defaultModelId,'one');
  f.get=async()=>catalogue('two');await c.check();
  assert.equal(c.getSnapshot().phase,'confirmed');assert.equal(c.getSnapshot().defaultModelId,'two');
  assert.deepEqual(f.calls.map(x=>x.method),['GET','PATCH','GET','GET']);
});
test('old refresh, simultaneous clicks and another account cannot change the confirmed selection',async()=>{
  const f=setup(),c=f.controller,other=setup().controller;await c.refresh();await other.refresh();
  let finish!:(data:unknown)=>void;
  f.get=()=>new Promise(resolve=>{finish=resolve;});const slow=c.refresh();
  let accept!:(value:unknown)=>void;f.post=()=>new Promise(resolve=>{accept=resolve;});
  const saving=c.select('two');await c.select('two');await c.refresh();
  assert.equal(c.getSnapshot().defaultModelId,'one');assert.equal(c.getSnapshot().phase,'saving');
  accept({modelId:'two'});await saving;finish(catalogue('one'));await slow;
  assert.equal(c.getSnapshot().defaultModelId,'two');assert.equal(other.getSnapshot().defaultModelId,'one');
  assert.equal(f.calls.filter(x=>x.method==='PATCH').length,1);
});

const routed=(selection:'one'|'chosen'|'unavailable',id='one')=>({
  ...catalogue(id),selection,oneChatModelId:'two',oneTaskModelId:'one',
});
test('choosing the fallback explicitly and resetting to ONE change mode even with the same default model ID',async()=>{
  const f=setup(),c=f.controller;
  f.get=async()=>routed('one');await c.refresh();
  assert.equal(modelInUse(c.getSnapshot(),'chat')?.id,'two');
  assert.equal(modelInUse(c.getSnapshot(),'task')?.id,'one');
  f.post=async id=>({modelId:id,catalogue:routed(id?'chosen':'one')});
  await c.select('one');
  assert.equal(c.getSnapshot().selection,'chosen');
  assert.equal(modelInUse(c.getSnapshot(),'chat')?.id,'one');
  assert.equal(draftModel(c.getSnapshot(),'two'),'two');
  await c.select('');
  assert.equal(c.getSnapshot().selection,'one');
  assert.equal(modelInUse(c.getSnapshot(),'chat')?.id,'two');
  assert.deepEqual(f.calls.filter(c=>c.method==='PATCH').map(c=>c.body),[{modelId:'one'},{modelId:null}]);
});
test('do not claim the fallback was explicitly selected if the response was lost or the model was disabled',async()=>{
  const f=setup(),c=f.controller;
  f.get=async()=>routed('one');await c.refresh();
  f.post=async()=>{throw Error('lost')};
  await c.select('one');
  assert.equal(c.getSnapshot().phase,'unchanged');
  f.get=async()=>routed('chosen');await c.refresh();
  f.get=async()=>{throw Error('offline')};
  await c.select('');
  assert.equal(c.getSnapshot().phase,'unknown');
  f.get=async()=>routed('one');await c.check();
  assert.equal(c.getSnapshot().phase,'confirmed');
  assert.equal(f.calls.filter(c=>c.method==='PATCH').length,2);
  f.get=async()=>({...routed('unavailable'),oneChatModelId:'',models:[choices[0]]});
  await c.refresh();
  assert.equal(modelInUse(c.getSnapshot(),'chat'),undefined);
  assert.equal(c.getSnapshot().selection,'unavailable');
});
test('an image-only catalogue never becomes an implicit chat selection, and an initial outage can be checked again',async()=>{
  const f=setup(),c=f.controller;
  f.get=async()=>{throw Error('offline')};
  await assert.rejects(c.refresh());assert.equal(c.getSnapshot().phase,'unavailable');
  f.get=async()=>({models:[choices[2]],defaultModelId:'',selection:'one',oneChatModelId:'',oneTaskModelId:''});
  await c.check();
  assert.equal(c.getSnapshot().phase,'idle');
  assert.equal(draftModel(c.getSnapshot(),''),'');
  assert.equal(draftModel(c.getSnapshot(),'image'),'image');
  assert.equal(modelInUse(c.getSnapshot(),'task'),undefined);
  assert.ok(f.calls.every(c=>c.method==='GET'));
});
