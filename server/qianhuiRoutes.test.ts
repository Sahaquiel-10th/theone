import assert from 'node:assert/strict';
import { once } from 'node:events';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import express from 'express';
import type { Store } from './db.js';
import type { Database } from './types.js';
import { OneKeyPresenceError } from './oneKeyPresence.js';
import { QianhuiSourceError } from './qianhuiSource.js';
import { installQianhuiRoutes } from './qianhuiRoutes.js';

test('工作台 HTTP 隔离目录直链和提交。停用连接和掉线时不会调用上游',async t=>{
  const db={users:[{id:'admin',username:'管理员甲',role:'admin',enabled:true},{id:'customer',username:'千汇',role:'user',enabled:true},{id:'outsider',username:'同行',role:'user',enabled:true}],
    workspaces:[{id:'space',status:'active'}],workspaceMembers:['admin','customer','outsider'].map(userId=>({userId,workspaceId:'space',role:'owner'})),
    oneKeyDevices:[{id:'key',userId:'customer',workspaceId:'space',status:'active'}],
    knowledgeConnections:[{id:'personal',workspaceId:'space',credentialOwnerUserId:'customer',provider:'getnote',clientId:'app',encryptedApiKey:'mock',status:'connected'}]} as Database;
  const store:Store={read:async()=>db,mutate:async fn=>fn(db)};
  const app=express();
  app.use(express.json());
  let reads=0,online=true,enabled=true;
  const source={
    status:async()=>{reads++;return {ready:true,libraryName:'千汇素材库',canConfigure:false,libraries:[],message:'已连接'};},
    bind:async()=>{throw new QianhuiSourceError('QIANHUI_BIND_DENIED','只可由管理员绑定。',403);},
    search:async()=>{reads++;return {items:[{title:'素材',content:'已检索真实正文的合成样本'}],binding:'bound'};},
    verifySnapshot:()=>{},
  };
  const auth:express.RequestHandler=(req,res,next)=>{
    const personal=req.get('x-test-user')==='admin-personal';
    const user=db.users.find(u=>u.id===(personal?'admin':req.get('x-test-user')));
    if (!user) {res.sendStatus(401);return;}
    req.user=personal?{...user,role:'user'}:user;req.workspaceId='space';req.oneKeyDeviceId='key';next();
  };
  const noteReads:unknown[]=[];
  installQianhuiRoutes(app,[auth],store,source,async()=>{if(!online)throw new OneKeyPresenceError('请重新连接 ONE Key');},()=>enabled,{
    async recallNotes(scope,_query,options){
      noteReads.push([scope,options?.day,options?.recordingsOnly]);
      return {status:'no_match',chunks:[],failures:[]};
    }
  });
  const listener=app.listen(0,'127.0.0.1');await once(listener,'listening');
  t.after(async()=>{listener.closeAllConnections();await new Promise<void>(resolve=>listener.close(()=>resolve()));});
  const call=(user:string,method:string,path:string,body?:unknown)=>fetch('http://127.0.0.1:'+(listener.address() as AddressInfo).port+'/api/qianhui'+path,{
    method,headers:{'content-type':'application/json','x-test-user':user},body:body===undefined?undefined:JSON.stringify(body)
  });
  for(const [method,path] of [['GET','/source'],['POST','/source/test'],['PUT','/source'],['GET','/works'],['GET','/requests/fixture-request-0001'],['PATCH','/works/other'],['DELETE','/works/other'],['POST','/generate']]){
    for(const user of ['outsider','admin-personal']){
      const res=await call(user,method,path,method==='GET'?undefined:{query:'千汇',role:'admin',sessionRole:'admin',userId:'admin',username:'千汇'});
      assert.equal(res.status,403);assert.doesNotMatch(await res.text(),/已检索真实正文/);
    }
  }
  assert.equal(reads,0);
  const userStatus=await call('customer','GET','/source');
  assert.equal(userStatus.status,200);assert.equal(userStatus.headers.get('cache-control'),'no-store');assert.equal((await userStatus.json()).libraryName,'千汇素材库');
  online=false;
  assert.equal((await call('customer','POST','/source/test',{query:'素材'})).status,428);assert.equal(reads,1);
  online=true;
  assert.equal((await call('customer','PUT','/source',{libraryId:'admin-secret'})).status,403);
  const trial=await call('admin','POST','/source/test',{query:'素材'});assert.equal(trial.status,200);
  assert.equal((await trial.json()).items[0].title,'素材');
  const beforeDisabled=reads; enabled=false;
  assert.equal((await (await call('customer','GET','/source')).json()).ready,false);
  assert.equal((await call('customer','POST','/source/test',{query:'素材'})).status,409);
  const request={requestKey:'personal-0001',kind:'moments',topic:'把 2026-11-01 录的东西写个朋友圈',workspaceId:'other',userId:'admin'};
  online=false;
  assert.equal((await call('customer','POST','/generate',request)).status,428);
  assert.equal(noteReads.length,0);
  online=true;
  const result=await call('customer','POST','/generate',{...request,requestKey:'personal-0002'});
  assert.equal(result.status,422);
  assert.equal((await result.json()).code,'QIANHUI_NOTES_EMPTY');
  assert.deepEqual(noteReads,[[{workspaceId:'space',userId:'customer'},'2026-11-01',true]]);
  assert.equal((await call('customer','POST','/generate',{...request,useNotes:false,requestKey:'brand-0003'})).status,409);
  assert.equal(reads,beforeDisabled);
});
