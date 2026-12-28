import assert from 'node:assert/strict';
import test from 'node:test';
import type {api as Api} from './oneApi';
import {createFolderProject,projectLocalApi,UnconfirmedProjectCreation} from './projectFolderApi';
import {localDeviceReadinessResource} from './localDeviceReadinessStore';

test('project-specific setup and inspection share a readiness snapshot only for the same account and project',async()=>{
  const urls:string[]=[];
  const api=(async(url:string)=>{urls.push(url);return {};}) as typeof Api;
  const a=projectLocalApi(api,'a');
  assert.equal(a,projectLocalApi(api,'a'));
  assert.equal(api,projectLocalApi(api));
  assert.notEqual(localDeviceReadinessResource(a),localDeviceReadinessResource(api));
  assert.notEqual(localDeviceReadinessResource(a),localDeviceReadinessResource(projectLocalApi(api,'b')));
  assert.notEqual(localDeviceReadinessResource(a),localDeviceReadinessResource(projectLocalApi(api.bind(null),'a')));
  await a('/api/me/local-device/readiness?fresh=1');
  await a('/api/me/local-device',{method:'POST'});
  await a('/api/me/executor');
  assert.deepEqual(urls,['/api/me/local-device/readiness?fresh=1&projectId=a','/api/me/local-device?projectId=a','/api/me/executor']);
  for(const invalid of ['', 'legacy/x','a?projectId=b'])assert.throws(()=>projectLocalApi(api,invalid)('/api/me/local-device'));
  assert.equal(urls.length,3);
});

test('a new project requests a native picker with only an optional display name',async()=>{
  const calls:unknown[]=[];
  const api=(async(url:string,options:RequestInit)=>{
    assert.equal(url,'/api/projects/from-folder');
    assert.equal(options.method,'POST');
    assert.ok(options.signal);
    calls.push(JSON.parse(String(options.body)));
    return {project:{id:'fld_1',name:'设计'}};
  }) as typeof Api;
  assert.equal((await createFolderProject(api,'  ')).project.name,'设计');
  await createFolderProject(api,'  设计  ');
  assert.deepEqual(calls,[{},{name:'设计'}]);
});

test('cancel, old launcher and key loss never fall back to creating an empty project',async()=>{
  for(const [code,copy] of [['PROJECT_FOLDER_CANCELLED',/已取消选择，没有创建/],['ONE_KEY_UPGRADE_REQUIRED',/更新 ONE 启动器/],['ONE_KEY_REQUIRED',/插好 ONE Key/]] as const){
    let calls=0;
    const api=(async()=>{calls++;throw Object.assign(new Error('failed'),{code,status:409});}) as typeof Api;
    await assert.rejects(createFolderProject(api,''),copy);
    assert.equal(calls,1);
  }
});

test('lost or malformed create receipts require review without another POST',async()=>{
  for(const outcome of [new Error('timeout'),{},{project:{id:'../wrong',name:'设计'}}]){
    let calls=0;
    const api=(async()=>{calls++;if(outcome instanceof Error)throw outcome;return outcome;}) as typeof Api;
    await assert.rejects(createFolderProject(api,'设计'),UnconfirmedProjectCreation);
    assert.equal(calls,1);
  }
});
