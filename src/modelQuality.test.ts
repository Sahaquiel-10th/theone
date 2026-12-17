import test from 'node:test';
import assert from 'node:assert/strict';
import {changeQuality,readQuality,type QualityRequest} from './modelQuality';

test('only an authenticated read can confirm a missing preference receipt, never a second write',async()=>{
  const calls:string[]=[];
  const request:QualityRequest=async<T>(url:string,init?:RequestInit)=>{
    assert.equal(url,'/api/me/model-quality');
    calls.push(init?.method??'GET');
    if(init?.method==='PATCH'){
      assert.deepEqual(JSON.parse(String(init.body)),{enabled:true,revision:'v1'});
      throw Error('timeout');
    }
    return {enabled:true,active:true,revision:'v1',reason:'ready'} as T;
  };
  assert.equal((await changeQuality(request,true,'v1')).active,true);
  assert.deepEqual(calls,['PATCH','GET']);
});
test('unknown and inconsistent states are never treated as saved',async()=>{
  for(const body of [null,{}, {enabled:true,active:true,reason:'fixed'},{enabled:false,active:true,reason:'ready',revision:'v1'}]){
    const invalid:QualityRequest=async<T>()=>body as T;
    await assert.rejects(readQuality(invalid));
    await assert.rejects(changeQuality(invalid,false));
  }
});
