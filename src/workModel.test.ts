import test from 'node:test';
import assert from 'node:assert/strict';
import {changeWorkModel,readWorkModel} from './workModel';
const saved={models:[{id:'a',name:'A'}],defaultModelId:'a',selection:'chosen',selectedModelId:'a',revision:'fixture'};

test('a lost work preference response is reconciled by one read, never a replay',async()=>{
  const requests:string[]=[];
  const result=await changeWorkModel(async<T>(url:string,options?:RequestInit)=>{
    assert.equal(url,'/api/me/work-model');
    requests.push(options?.method??'GET');
    if(options?.method==='PATCH'){
      assert.deepEqual(JSON.parse(String(options.body)),{modelId:'a',revision:'first'});
      throw Error('connection reset');
    }
    return saved as T;
  },{modelId:'a',revision:'first'});
  assert.deepEqual(requests,['PATCH','GET']);
  assert.deepEqual(result,saved);
});
test('unrecognized IDs, partial receipts and missing default cannot masquerade as saved work model choices',async()=>{
  for(const status of [{},{...saved,revision:''},{...saved,selectedModelId:'b'},{...saved,defaultModelId:'c'},{...saved,selection:'one'}]){
    await assert.rejects(readWorkModel(async<T>()=>status as T));
  }
});
