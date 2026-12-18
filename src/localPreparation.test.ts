import test from 'node:test';
import assert from 'node:assert/strict';
import type {api as Api} from './oneApi';
import type {LocalDeviceReadiness} from './localDeviceReadiness';
import {localDeviceReadinessResource, type LocalReadinessSnapshot} from './localDeviceReadinessStore';
import {localPreparationView, performLocalSetup} from './localPreparationState';

const mac:LocalDeviceReadiness={
  checkedAt:'2026-12-18T00:00:00.000Z',validForMs:5000,connected:true,platform:'macos',
  reason:'ready',ready:true,executor:{state:'ready',installedSource:'managed',installedVersion:'0.4.29'},
  folder:{state:'ready',targetName:'项目甲'}
};
const snapshot=(changes:Partial<LocalDeviceReadiness>={}):LocalReadinessSnapshot=>({
  status:'confirmed',value:{...mac,...changes},updatedAt:0
});
const offline=snapshot({ready:false,connected:false,reason:'offline',folder:{state:'unknown'},executor:{state:'unknown'}});
const setup=snapshot({ready:false,reason:'executor_unprepared',executor:{state:'unprepared'}});
const choose=snapshot({ready:false,reason:'folder_unselected',folder:{state:'unselected'}});
const error=snapshot({ready:false,reason:'unknown',executor:{state:'unknown'}});
const noWait=async()=>{};
const ignore=()=>{};
const fresh='/api/me/local-device/readiness?fresh=1';

test('local setup chooses only an available Mac Codex and never offers it on Windows or stale reads',()=>{
  assert.equal(localPreparationView(setup).action,'install');
  assert.equal(localPreparationView(error).action,'refresh');
  assert.equal(localPreparationView(error,{failedInstall:true}).action,'install');
  for(const platform of ['windows','unknown',undefined] as const){
    const view=localPreparationView(snapshot({...setup.value,platform}));
    assert.equal(view.action,'refresh');assert.doesNotMatch(view.message,/Codex/);
  }
  const builtin=snapshot({platform:'windows',executor:{state:'ready',installedSource:'builtin',installedVersion:'0.4.30'}});
  assert.equal(localPreparationView(builtin).action,'ready');
  assert.equal(localPreparationView(snapshot({executor:{state:'busy'},reason:'busy',ready:false})).action,'refresh');
  assert.equal(localPreparationView(offline).label,'检查连接');
  for(const status of ['error','idle','checking'] as const) {
    const view=localPreparationView({...snapshot(),status,error:'error with unreviewed data'});
    assert.notEqual(view.action,'ready');
    assert.doesNotMatch(view.message,/unreviewed/);
  }
});

test('a first-time native picker is available only on new explicit starts, and continuation cannot switch folders',()=>{
  assert.equal(localPreparationView(choose).action,'folder');
  assert.equal(localPreparationView(choose,{allowNativePicker:true}).action,'ready');
  const original={existingTarget:'项目乙',allowNativePicker:true};
  for(const fact of [snapshot(),choose]){
    const view=localPreparationView(fact,original);
    assert.equal(view.action,'folder');assert.match(view.message,/项目乙/);
  }
  assert.equal(localPreparationView(snapshot(),{existingTarget:'项目甲'}).action,'ready');
  for(const state of ['denied','unknown'] as const){
    assert.equal(localPreparationView(snapshot({ready:false,folder:{state}}),original).action,'refresh');
  }
  assert.equal(localPreparationView(offline,original).action,'refresh');
});

function fixture(...responses:unknown[]){
  const calls:string[]=[];
  const api=(async (path:string,opts:RequestInit={})=>{
    calls.push((opts.method??'GET')+' '+path);
    const response=responses.shift();
    if(response instanceof Error)throw response;
    return response;
  }) as typeof Api;
  return {api,calls,resource:localDeviceReadinessResource(api)};
}

test('202 acknowledged only the native action. Observe progress and share the fresh scoped probe without submitting work',async()=>{
  const phases=['checking','confirming','downloading','verifying'].map(phase=>({available:true,phase,preparing:true}));
  const {api,calls,resource}=fixture(...phases,{available:true,preparing:false,installedVersion:'0.4.29'},mac);
  const other=fixture(offline.value);
  await other.resource.refresh();
  const notices:string[]=[];
  assert.equal(await performLocalSetup(api,'install',new AbortController().signal,m=>notices.push(m),noWait),'checked');
  assert.deepEqual(calls,['POST /api/me/executor',...Array(4).fill('GET /api/me/executor'),'GET '+fresh]);
  assert.match(notices.join(' '),/确认下载.*正在下载.*正在安装/);
  assert.equal(localPreparationView(resource.getSnapshot()).action,'ready');
  assert.equal(localPreparationView(other.resource.getSnapshot()).action,'refresh');
  assert.equal(other.calls.length,1);
});

test('a lost folder confirmation triggers only a read. The latest device and original task target still decide',async()=>{
  for(const response of [new Error('connection lost'),{targetName:'项目乙'}]){
    const {api,calls,resource}=fixture(response,mac);
    await performLocalSetup(api,'folder',new AbortController().signal,ignore,noWait);
    assert.deepEqual(calls,['POST /api/me/local-device','GET '+fresh]);
    assert.equal(localPreparationView(resource.getSnapshot(),{existingTarget:'项目乙'}).action,'folder');
  }
});

test('cancelled or interrupted downloads do not restart. Only a confirmed failed Mac installation can be prepared again',async()=>{
  for(const trigger of ['install','refresh'] as const){
    const declined={available:true,preparing:false,error:'unreviewed native reason'};
    const {api,resource,calls}=fixture(...(trigger==='install'?[{preparing:true},declined]:[]),error.value,declined);
    const notices:string[]=[];
    const outcome=await performLocalSetup(api,trigger,new AbortController().signal,m=>notices.push(m),noWait);
    assert.equal(outcome,'failedInstall');
    const view=localPreparationView(resource.getSnapshot(),{failedInstall:true});
    assert.equal(view.action,'install');
    assert.doesNotMatch([...notices,view.message].join(' '),/unreviewed/);
    assert.equal(calls.filter(c=>c.startsWith('POST')).length,trigger==='install'?1:0);
  }
  const lost=fixture(new Error('native error'),offline.value);
  assert.equal(await performLocalSetup(lost.api,'install',new AbortController().signal,ignore,noWait),'checkAgain');
  assert.deepEqual(lost.calls,['POST /api/me/executor','GET '+fresh]);
  assert.equal(localPreparationView(lost.resource.getSnapshot()).label,'检查连接');
});

test('two controls cannot issue concurrent setup writes, and leaving stops polls before any new requests',async()=>{
  let resume!:()=>void;
  const controller=new AbortController();
  const {api,calls}=fixture({preparing:true});
  const first=performLocalSetup(api,'install',controller.signal,ignore,()=>new Promise<void>(resolve=>{resume=resolve;}));
  await Promise.resolve();
  assert.equal(await performLocalSetup(api,'folder',controller.signal,ignore,noWait),'checkAgain');
  controller.abort();resume();await first;
  assert.deepEqual(calls,['POST /api/me/executor']);
});

test('a missing final download receipt has a fixed poll bound and cannot by itself grant readiness',async()=>{
  const {api,calls,resource}=fixture(...Array(181).fill({preparing:true}),offline.value);
  assert.equal(await performLocalSetup(api,'install',new AbortController().signal,ignore,noWait),'checkAgain');
  assert.equal(calls.filter(c=>c==='GET /api/me/executor').length,180);
  assert.equal(calls.filter(c=>c.startsWith('POST')).length,1);
  assert.equal(localPreparationView(resource.getSnapshot()).action,'refresh');
});
