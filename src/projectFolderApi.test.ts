import assert from 'node:assert/strict';
import test from 'node:test';
import type {api as Api} from './oneApi';
import {projectLocalApi} from './projectFolderApi';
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
