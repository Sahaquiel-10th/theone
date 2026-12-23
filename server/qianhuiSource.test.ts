import assert from 'node:assert/strict';
import test from 'node:test';
import type { Store } from './db.js';
import type { Database } from './types.js';
import { ImaService } from './knowledge/imaService.js';
import { QianhuiSourceService } from './qianhuiSource.js';
import { encryptCredential, knowledgeCredentialContext } from './knowledge/credentialCipher.js';

const admin = {id:'admin',workspaceId:'aw',sessionRole:'admin' as const};
const customer = {id:'buyer',workspaceId:'bw'};
const fileName = '千汇朋友圈人设素材库.pdf';
const titleQuery = '千汇朋友圈人设素材库';
type FileInfo = {media_id:string;title:string;highlight_content?:string;knowledge_base_id?:string};

function fixture() {
  const db = {
    users: [
      {id:'admin',username:'马超',role:'admin',enabled:true,defaultWorkspaceId:'aw'},
      {id:'buyer',username:'千汇',role:'user',enabled:true,defaultWorkspaceId:'bw'},
      {id:'other',username:'other',role:'user',enabled:true,defaultWorkspaceId:'ow'}
    ], workspaceMembers: ['aw','bw','ow'].map((workspaceId,i) => ({ workspaceId, userId:['admin','buyer','other'][i], role:'owner' })),
    workspaces:['aw','bw','ow'].map(id => ({id,status:'active'})), auditLogs:[], settings:{}, knowledgeConnections:[{
      id:'ica',workspaceId:'aw',provider:'ima',status:'connected',credentialOwnerUserId:'admin',
      encryptedClientId:encryptCredential('synthetic-client',knowledgeCredentialContext('aw','ima','client_id')),
      encryptedApiKey:encryptCredential('synthetic-secret',knowledgeCredentialContext('aw','ima','api_key')),
      retrievalScope:{
        selectedIds:['base','empty'], knowledgeBases:[{id:'base',name:'嘿哈主教的知识库'},{id:'empty',name:'空库'},{id:'unselected',name:'不可用'}]
      }
    }]
  } as unknown as Database;
  const store = { read:async()=>db, mutate:async<T>(f:(db:Database)=>T)=>f(db) } as Store;
  const calls:{path:string;library?:string;query?:string}[]=[];
  let beforeResponse:(()=>void)|undefined;
  const searchResults:Record<string,FileInfo[]> = {
    base:[{media_id:'file',title:fileName,highlight_content:'千汇方法正文：先盘资产，再定内容。'},
      {media_id:'secret',title:'同库保密资料',highlight_content:'严禁共享的内容'},
      {media_id:'outside',title:fileName,knowledge_base_id:'foreign',highlight_content:'错误知识库返回'},
      {media_id:'wrong-format',title:'千汇朋友圈人设素材库.xlsx',highlight_content:'未授权的文件格式'}],
    empty:[]
  };
  const fetcher:typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname.split('/').at(-1)!;
    const body = JSON.parse(String(init?.body)) as {query?:string;knowledge_base_id?:string;media_id?:string};
    calls.push({path,library:body.knowledge_base_id,query:body.query});
    beforeResponse?.();
    if (path==='get_media_info') return Response.json({code:0,data:{media_type:1,url_info:{url:'invalid://',headers:{}}}});
    assert.equal(path,'search_knowledge', 'Never search personal notes, fetch arbitrary media or call other APIs');
    return Response.json({code:0,data:{info_list:searchResults[body.knowledge_base_id!]??[],is_end:true}});
  };
  const service=new QianhuiSourceService(store,new ImaService(store,fetcher));
  return {db,service,calls,searchResults,setBeforeResponse:(f?:()=>void)=>{beforeResponse=f;}};
}

test('first eligible user resolves and pins just the named material from the administrator selected libraries',async()=>{
  const f=fixture();
  const status=await f.service.status(customer);
  assert.equal(status.ready,true); assert.equal(status.fileName,fileName);
  assert.deepEqual(status.libraries,[]); assert.equal(status.libraryId,undefined);
  assert.equal(f.db.settings.qianhuiSource?.mediaId,'file');
  assert.deepEqual(f.calls.map(c=>[c.library,c.query]),[['base',titleQuery]]);
  f.calls.length=0;
  const {items,binding}=await f.service.search(customer,'先盘资产');
  assert.deepEqual(items,[{title:fileName,content:'千汇方法正文：先盘资产，再定内容。'}]);
  assert.deepEqual(f.calls.map(c=>[c.path,c.library]),[['search_knowledge','base']]);
  await f.service.verify(customer,binding);
  assert.deepEqual((await f.service.status(admin)).libraries.map(l=>l.id),['base']);
  assert.equal((await f.service.status(admin)).libraryId,'base');
});

test('rejects wrong account and workspace, expired member, unrelated library and non-admin binding before retrieval',async()=>{
  const f=fixture();
  for(const actor of [{id:'other',workspaceId:'ow'}, {...customer,workspaceId:'aw'}, {id:'admin',workspaceId:'bw'}]) {
    await assert.rejects(f.service.status(actor),/使用权限/);
    await assert.rejects(f.service.search(actor,'主题'),/使用权限/);
  }
  await assert.rejects(f.service.bind(customer,'base'),/管理员/);
  await assert.rejects(f.service.bind(admin,'unselected'),/已授权/);
  await assert.rejects(f.service.bind(admin,'empty'),/已授权/);
  assert.equal(f.calls.length,0);
  f.db.workspaceMembers.find(m=>m.userId===customer.id)!.status='disabled';
  await assert.rejects(f.service.search(customer,'主题'),/使用权限/);
});

test('personal Key on an admin account cannot discover, search or bind the privileged source',async()=>{
  const f=fixture();
  for (const sessionRole of ['user',undefined] as const) {
    const actor={...admin,sessionRole};
    await assert.rejects(f.service.status(actor), {status:403});
    await assert.rejects(f.service.search(actor,'主题'), {status:403});
    await assert.rejects(f.service.bind(actor,'base'), {status:403});
  }
  assert.equal(f.calls.length,0);
  assert.equal(f.db.settings.qianhuiSource,undefined);
  assert.equal((await f.service.status(admin)).canConfigure,true);
  assert.equal((await f.service.status({...customer,sessionRole:'user'})).canConfigure,false);
});

test('refuses ambiguous files and never switches sources when a pinned ID or credentials change',async()=>{
  const f=fixture();
  f.searchResults.base.push({media_id:'file2',title:fileName});
  assert.equal((await f.service.status(customer)).ready,false); assert.equal(f.db.settings.qianhuiSource,undefined);
  await assert.rejects(f.service.bind(admin,'base'), /多个同名/);
  f.searchResults.base.pop();
  await f.service.bind(admin,'base');
  f.searchResults.base = [{media_id:'replacement',title:fileName,highlight_content:'来自另一个文件'}];
  await assert.rejects(f.service.search(customer,'主题'),/不在原知识库/);
  const previous = f.db.settings.qianhuiSource;
  f.db.knowledgeConnections[0].encryptedApiKey='changed';
  assert.equal((await f.service.status(admin)).ready,false);
  await assert.rejects(f.service.search(customer,'主题'),/管理员/);
  assert.deepEqual(previous,f.db.settings.qianhuiSource);
});

test('revocation during recall discards the result and never falls back to other files', async()=>{
  const f=fixture(); await f.service.bind(admin,'base');
  f.setBeforeResponse(()=>{f.db.workspaceMembers.find(m=>m.userId==='buyer')!.status='disabled';});
  await assert.rejects(f.service.search(customer,'盘资产'),/使用权限/);
  f.setBeforeResponse(); f.db.workspaceMembers.find(m=>m.userId==='buyer')!.status='active';
  const {binding}=await f.service.search(customer,'盘资产');
  f.db.knowledgeConnections[0].retrievalScope!.selectedIds=[];
  assert.throws(()=>f.service.verifySnapshot(f.db,customer,binding),/授权已变化/);
});

test('filename match alone never becomes cited material and only the pinned file can be fetched',async()=>{
  const f=fixture(); await f.service.bind(admin,'base');
  f.searchResults.base[0].highlight_content=fileName;
  f.calls.length=0;
  await assert.rejects(f.service.search(customer,'效果'),/未读到可用的素材正文/);
  assert.deepEqual(f.calls.map(c=>[c.path,c.query]),[['search_knowledge','效果'],['search_knowledge',titleQuery],['get_media_info',undefined]]);
});

test('generation tries the method term then the filename when the pinned highlight is unrelated, keeping the customer brief local', async()=>{
  const f=fixture(); await f.service.bind(admin,'base'); f.calls.length=0;
  await assert.rejects(f.service.search(customer,'内容选题','PRIVATE_CUSTOMER_LAUNCH_BRIEF'), /未读到可用的素材正文/);
  assert.deepEqual(f.calls.map(c=>[c.path,c.query]), [['search_knowledge','内容选题'],['search_knowledge',titleQuery],['get_media_info',undefined]]);
  assert.doesNotMatch(JSON.stringify(f.calls),/PRIVATE_CUSTOMER_LAUNCH_BRIEF/);
});

test('generation uses relevant pinned ima highlights first without reading the full PDF or sending private terms',async()=>{
  const f=fixture(); await f.service.bind(admin,'base'); f.calls.length=0;
  const result=await f.service.search(customer,'内容选题','先盘资产');
  assert.deepEqual(result.items.map(item=>item.title),[fileName]);
  assert.deepEqual(f.calls.map(c=>[c.path,c.query]), [['search_knowledge','内容选题']]);
});
