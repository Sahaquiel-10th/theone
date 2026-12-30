import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { ApiError, type api } from './oneApi';
import { trackKey, type KeyShield } from './keyPresence';

const user = {id:'me',defaultWorkspaceId:'a',role:'user',enabled:true};
const access = {workspaceId:'a',keySessionId:'my-key',role:'personal'};

function fixture(t: TestContext) {
  const requests: {path:string;signal:AbortSignal;resolve:(value:unknown)=>void;reject:(error:Error)=>void}[]=[];
  const states:KeyShield[]=[];
  let changed=0, hidden=false, online=true, updating=false;
  const tracker=trackKey({
    owner:{...user,access},request:((path:string,options:RequestInit)=>new Promise<unknown>((resolve,reject)=>{
      options.signal!.addEventListener('abort',()=>reject(options.signal!.reason),{once:true});
      requests.push({path,signal:options.signal!,resolve,reject});
    })) as typeof api,
    display:state=>states.push(state), changed:()=>{changed++;},
    online:()=>online,hidden:()=>hidden,updating:()=>updating
  });
  tracker.resume();
  t.after(()=>tracker.dispose());
  return {tracker,states,requests,changed:()=>changed,hidden:(value:boolean)=>{hidden=value;tracker.resume();},
    online:(value:boolean)=>{online=value;tracker.resume();}, updating:()=>{updating=true;}};
}

test('idle loss locks and only live proof for this session can restore without replacing the draft',async t=>{
  const f=fixture(t);
  assert.equal(f.requests[0].path,'/api/me/key-presence');
  f.requests[0].resolve({state:'disconnected'});
  await setImmediate();
  assert.deepEqual(f.states,['missing']);
  f.tracker.resume();
  assert.equal(f.requests[1].path,'/api/me');
  f.requests[1].reject(new ApiError('lost',undefined,428,'ONE_KEY_REQUIRED'));
  await setImmediate();
  assert.equal(f.states.at(-1),'missing');
  f.tracker.resume();
  f.requests[2].resolve({user,access});
  await setImmediate();
  assert.equal(f.states.at(-1),null);
  assert.equal(f.changed(),0);
});

test('a changed Key, role, account or workspace must cross the session boundary',async t=>{
  for(const other of [{user,access:{...access,keySessionId:'other'}},{user,access:{...access,workspaceId:'other'}},
    {user:{...user,id:'other'},access},{user:{...user,role:'admin'},access},{user,access:undefined}]) {
    const f=fixture(t);
    f.tracker.missing();
    assert.equal(f.requests[0].signal.aborted,true);
    f.tracker.resume();
    f.requests[1].resolve(other);
    await setImmediate();
    assert.equal(f.changed(),1);
    assert.deepEqual(f.states,['missing']);
  }
});

test('transient disconnect recovers automatically with one signed identity read at a time, never a command',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=fixture(t);
  f.requests[0].resolve({state:'disconnected'});
  await setImmediate();
  for(const wait of [900,1500,3000,6000,8000]){
    const n=f.requests.length;
    t.mock.timers.tick(wait-1);
    assert.equal(f.requests.length,n);
    t.mock.timers.tick(1);
    assert.equal(f.requests.length,n+1);
    assert.equal(f.requests[n].path,'/api/me');
    assert.equal(f.states.at(-1),'missing');
    if(wait===8000)f.requests[n].resolve({user,access});
    else f.requests[n].reject(new ApiError('lost',undefined,428,'ONE_KEY_REQUIRED'));
    await setImmediate();
  }
  assert.equal(f.states.at(-1),null);
  t.mock.timers.tick(1);
  assert.equal(f.requests.at(-1)?.path,'/api/me/key-presence');
  assert.equal(f.changed(),0);
});

test('network / update / hidden tab failures do not unlock on late responses or report a successful action',async t=>{
  const f=fixture(t);
  f.online(false);
  assert.deepEqual(f.states,['offline']);
  f.online(true);
  f.hidden(true);
  f.requests[1].resolve({user,access});
  await setImmediate();
  assert.ok(!f.states.includes(null));
  f.hidden(false);
  f.updating();
  f.requests[2].reject(new ApiError('missing',undefined,428,'ONE_KEY_REQUIRED'));
  await setImmediate();
  assert.equal(f.states.at(-1),'updating');
  f.tracker.resume();
  f.requests[3].reject(new ApiError('expired',undefined,401));
  await setImmediate();
  assert.equal(f.changed(),1);
  assert.ok(!f.states.includes(null));
});
