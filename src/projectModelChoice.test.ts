import assert from 'node:assert/strict';
import test from 'node:test';
import {ApiError,type api as Api} from './oneApi';
import type {ProjectChat} from './projectDirectory';
import {saveProjectModel,readProjectModel} from './projectModelChoice';

const chat:ProjectChat={id:'c',folderId:'p',modelId:'first',projectChat:true,title:'新对话',archived:false,createdAt:'',updatedAt:'',messages:[]};
const next={...chat,modelId:'second'};

test('a project selection only patches the scoped conversation and its expected project/model',async()=>{
  const calls:string[]=[];
  const api=(async(path:string,options:RequestInit)=>{
    calls.push(path);
    assert.equal(options.method,'PATCH');
    assert.deepEqual(JSON.parse(String(options.body)),{modelId:'second',expectedModelId:'first',expectedProjectId:'p'});
    return {conversation:next};
  }) as typeof Api;
  assert.deepEqual(await saveProjectModel(api,chat,'second'),{phase:'confirmed',modelId:'second'});
  assert.deepEqual(calls,['/api/projects/chats/c/model']);
});

test('a rejected selection retains its concrete explanation and cannot patch the account',async()=>{
  let writes=0;
  const api=(async()=>{writes++;throw new ApiError('请等这段对话处理完再切换。',undefined,409);}) as typeof Api;
  assert.deepEqual(await saveProjectModel(api,chat,'second'),{phase:'unchanged',modelId:'first',description:'请等这段对话处理完再切换。'});
  assert.equal(writes,1);
});

test('a lost project selection response confirms only the same conversation and folder by readback',async()=>{
  for(const result of [next,chat,{...next,id:'foreign'},{...next,archived:true},{...next,folderId:'other'},{...next,projectChat:false},null]){
    const calls:string[]=[];
    const api=(async(path:string,options:RequestInit)=>{
      calls.push(path);
      if(options.method==='PATCH')throw new Error('timeout');
      assert.equal(options.cache,'no-store');
      if(!result)throw new Error('offline');
      return {conversations:[result]};
    }) as typeof Api;
    const update=await saveProjectModel(api,chat,'second');
    assert.equal(update.phase,result===next?'confirmed':'unknown');
    assert.deepEqual(calls,['/api/projects/chats/c/model','/api/projects']);
  }
});

test('an unrelated acknowledgement cannot unlock the composer and a fresh check can recover',async()=>{
  let checks=0;
  const api=(async(_path:string,options:RequestInit)=>{
    if(options.method==='PATCH')return {conversation:{...next,id:'wrong'}};
    return {conversations:checks++===0?[]:[next]};
  }) as typeof Api;
  assert.equal((await saveProjectModel(api,chat,'second')).phase,'unknown');
  assert.equal(await readProjectModel(api,chat),'second');
});
