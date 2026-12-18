import test from 'node:test';
import assert from 'node:assert/strict';
import {ApiError,type api} from './oneApi';
import {executionWatch,watchMessage,type ExecutionReadIssue} from './executionWatch';

const task={id:'t',workspaceId:'w',userId:'u',conversationId:'c',updatedAt:'2026-12-18T10:00:00.000Z',status:'running'};
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
function setup(read:(signal:AbortSignal)=>Promise<typeof task[]>){
 const timers=new Map<()=>void,number>();
 const received:(typeof task)[][]=[];
 const issues:(ExecutionReadIssue|null)[]=[];
 const calls:unknown[][]=[];
 let visible=true;
 const monitor=executionWatch<typeof task>({
  userId:'u',workspaceId:'w',receive:tasks=>received.push(tasks),issue:i=>issues.push(i),
  visible:()=>visible,
  api:(async (path:string,options:RequestInit)=>{
    calls.push([path,options.method,options.cache,options.body]);
    return {tasks:await read(options.signal!)};
  }) as typeof api,
  timer:(fn,ms)=>{timers.set(fn,ms);return ()=>{timers.delete(fn);};},
 });
 monitor.start();
 return {monitor,received,issues,calls,delays:()=>[...timers.values()],
   async fire(ms:number){
     const entry=[...timers].find(([,delay])=>ms===delay);
     assert.ok(entry,'missing timer '+ms);
     timers.delete(entry[0]);entry[0]();await flush();
   },
   visible(value:boolean){visible=value;monitor.visibility();},
 };
}

test('a lost progress read gets three bounded checks and then requires an explicit reread, never a task submission',async()=>{
 let outage=true;
 const h=setup(async()=>{if(outage)throw new ApiError('offline',undefined,503);return [task];});
 h.monitor.poll(true);
 await h.monitor.check();
 for(const delay of [3000,8000,20000]){
   assert.deepEqual(h.delays(),[delay]);
   assert.match(watchMessage(h.issues.at(-1)!),new RegExp(delay/1000+' 秒'));
   await h.fire(delay);
 }
 h.monitor.streamLost();h.visible(false);h.visible(true);h.monitor.poll(true);await flush();
 assert.equal(h.calls.length,4);assert.deepEqual(h.delays(),[]);
 assert.match(watchMessage(h.issues.at(-1)!),/暂停自动查询/);
 outage=false;
 await h.monitor.check();
 assert.deepEqual(h.received,[[task]]);assert.equal(h.issues.at(-1),null);
 assert.deepEqual(h.delays(),[3000]);await h.fire(3000);
 assert.deepEqual(h.calls,Array(6).fill(['/api/executions','GET','no-store',undefined]));
 h.monitor.dispose();assert.deepEqual(h.delays(),[]);
});

test('a missing key, changed login or denied workspace pauses even the normal heartbeat',async()=>{
 for(const [status,code,kind] of [[401,undefined,'access'],[403,undefined,'access'],[428,undefined,'key'],[undefined,'SESSION_CHANGED','access'],[404,undefined,'unavailable']] as const){
   const h=setup(async()=>{throw new ApiError('denied',undefined,status,code);});
   h.monitor.poll(true);await h.monitor.check();
   assert.deepEqual(h.issues,[{kind}]);assert.deepEqual(h.delays(),[]);
   h.monitor.streamLost();await flush();assert.equal(h.calls.length,1);
 }
});

test('a mixed workspace, different owner or corrupt snapshot is never applied, even partially',async()=>{
 for(const change of [{workspaceId:'other'},{userId:'other'},{conversationId:''},{status:'invented'}]){
  const h=setup(async()=>[task,{...task,...change}]);await h.monitor.check();
  assert.deepEqual(h.received,[]);assert.equal(h.issues.at(-1)?.kind,'network');
 }
});

test('manual, stream and visibility checks share one read, ignore late completions after switching accounts',async()=>{
 let release!:()=>void;
 let signal!:AbortSignal;
 const h=setup(async s=>{signal=s;await new Promise<void>(resolve=>{release=resolve;});return [task];});
 const first=h.monitor.check();h.monitor.streamLost();h.visible(true);assert.equal(first,h.monitor.check());
 await flush();assert.equal(h.calls.length,1);assert.deepEqual(h.delays(),[12000]);
 h.monitor.dispose();h.monitor.start();assert.equal(signal.aborted,true);release();await first;
 assert.deepEqual(h.received,[]);assert.deepEqual(h.issues,[]);assert.deepEqual(h.delays(),[]);
});

test('read deadline aborts the original request and hidden tabs wait until visible before checking again',async()=>{
 const h=setup(async s=>new Promise((_,reject)=>s.addEventListener('abort',()=>reject(new Error('timeout')))));
 const first=h.monitor.check();await flush();await h.fire(12000);await first;
 assert.deepEqual(h.delays(),[3000]);
 h.visible(false);assert.deepEqual(h.delays(),[]);
 h.visible(true);await flush();assert.equal(h.calls.length,2);
 h.monitor.dispose();await flush();assert.deepEqual(h.delays(),[]);
});

test('new main-chat receipts coalesce into one fresh read after an already pending snapshot',async()=>{
 let release!:()=>void;
 let count=0;
 const h=setup(async()=>{if(++count===1){await new Promise<void>(resolve=>{release=resolve;});return [task];}return [{...task,status:'completed'}];});
 const first=h.monitor.check();await flush();h.monitor.receipt();h.monitor.receipt();release();await first;await flush();
 assert.equal(count,2);assert.equal(h.received.at(-1)?.[0].status,'completed');
});
