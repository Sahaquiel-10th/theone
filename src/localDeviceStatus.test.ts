import test from 'node:test';
import assert from 'node:assert/strict';
import {localDeviceStatus,localExecutorOffer} from './localDeviceStatus';

test('only a confirmed managed update shows the online action and target version',()=>{
  const base={available:true,version:'0.180.0',installedVersion:'0.160.1',installedSource:'managed' as const,size:144450609,updateAvailable:true};
  const offer=localExecutorOffer(base)!;
  assert.match(offer.message,/0\.160\.1.*138 MB.*确认/);
  assert.equal(offer.label,'更新到 Codex 0.180.0');
  assert.equal(localExecutorOffer({...base,installedSource:'existing'})?.label,undefined);
  assert.match(localExecutorOffer({...base,installedSource:'existing'})!.message,/原安装方式/);
  assert.equal(localExecutorOffer({...base,installedSource:'builtin'}),undefined);
  assert.equal(localExecutorOffer({...base,preparing:true}),undefined);
  assert.equal(localExecutorOffer({...base,available:false}),undefined);
  assert.equal(localExecutorOffer({...base,installedVersion:'0.180.0'})?.label,undefined);
  assert.equal(localExecutorOffer({...base,installedVersion:'0.190.0',updateAvailable:false})?.label,undefined);
  assert.equal(localExecutorOffer({...base,updateAvailable:undefined})?.label,undefined);
  assert.equal(localExecutorOffer({available:true,version:'0.180.0'})?.label,'准备 Codex');
});

test('a downloadable executor is not presented as a ready local device',()=>{
  assert.equal(localDeviceStatus({available:true,version:'1.0'},false,false).state,'setup');
  assert.equal(localDeviceStatus({available:true,installedVersion:'1.0'},false,false).state,'ready');
});
test('connection errors and preparation take precedence over an older ready version',()=>{
  const old={available:true,installedVersion:'1.0'};
  assert.equal(localDeviceStatus(old,false,false,'connection unavailable').state,'unconfirmed');
  assert.equal(localDeviceStatus({...old,preparing:true,phase:'verifying'},false,false).state,'preparing');
  assert.equal(localDeviceStatus({...old,error:'verification failed'},false,false).state,'unconfirmed');
});
test('technical executor messages never become the primary readiness label',()=>{
  const status=localDeviceStatus({available:false,message:'INTERNAL_ENGINE_NOT_CONNECTED'},false,false);
  assert.equal(status.state,'unconfirmed');
  assert.doesNotMatch(status.title+status.description,/INTERNAL|工程|渠道/);
});

test('authenticated Windows built-in file tools are ready without claiming Codex installation',()=>{
  const builtin={available:true,installedVersion:'0.4.28',installedSource:'builtin' as const};
  const status=localDeviceStatus(builtin,false,false);
  assert.equal(status.state,'ready');
  assert.match(status.title,/内置文件工具/);
  assert.doesNotMatch(status.description,/Codex/);
  assert.equal(localDeviceStatus(builtin,true,false).state,'checking');
  assert.equal(localDeviceStatus(builtin,false,false,'Key disconnected').state,'unconfirmed');
  assert.equal(localDeviceStatus({...builtin,installedVersion:undefined},false,false).state,'setup');
});
