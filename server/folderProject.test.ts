import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test, { type TestContext } from 'node:test';
import express from 'express';
import { WebSocket } from 'ws';
import type { Store } from './db.js';
import { auth, requireOneKeySession } from './middleware.js';
import { FeatureConfigError } from './officialFeatures.js';
import { computerHash } from './oneKeyMedia.js';
import { OneKeyPresence } from './oneKeyPresence.js';
import { projectFolderCapability, projectStorageKey, selectedFolderName } from './projectFolder.js';
import { installProjectRoutes } from './projectRoutes.js';
import { signToken } from './security.js';
import type { Database } from './types.js';

const scope = {workspaceId:'space', userId:'alice', deviceId:'key', installationId:'a'.repeat(32)};
const owner = {workspaceId:scope.workspaceId, userId:scope.userId};
type Request = {type:string; requestId:string; taskId:string; change:boolean; projectKey:string};

// A local signed launcher peer exercises the actual protected HTTP route, WS
// challenge and picker protocol. It cannot read files or create directories.
async function fixture(t: TestContext, platform: 'macos'|'windows'='macos', support=true, legacy=false) {
  const pair = crypto.generateKeyPairSync('ed25519');
  const secret = crypto.randomUUID();
  const device: Database['oneKeyDevices'][number] = {...owner, id:scope.deviceId, status:'active',
    ...(legacy ? {serialNumber:'ONE-USB-legacy'} : {
      serialNumber:'ONE-USB-F260101-0123', volumeUUID:'0000-0123', trustedInstallations:[computerHash(scope.installationId)]
    }),
    createdAt:new Date().toISOString(), publicKey:pair.publicKey.export({type:'spki',format:'pem'}).toString()};
  const db = {
    users: ['alice','bob'].map(id=>({id,enabled:true,role:'user'})),
    workspaces: ['space','other'].map(id=>({id,status:'active'})),
    workspaceMembers:[{...owner},{...owner,userId:'bob'},{...owner,workspaceId:'other'}],
    oneKeyDevices:[device], conversationFolders:[], conversations:[], executionTasks:[], auditLogs:[]
  } as unknown as Database;
  const state = {
    beforeCommit:()=>{}, onRequest:(_frame: Request):void=>{},
    answer:(_frame: Request):object | null => ({type:'local_ready',targetName:'/private-parent/新项目'}),
    proofs:0, requests:[] as Request[], writes:0,
  };
  const store: Store = { read:async()=>db, mutate:async fn=>{ state.writes++; state.beforeCommit(); return fn(db); }};
  const presence = new OneKeyPresence(store);
  const app = express();
  app.use(express.json());
  installProjectRoutes(app, [auth(secret,{store,oneKeyPresence:presence}), requireOneKeySession], store, presence);
  app.use((err: Error & {code?:string},_req: express.Request,res:express.Response,_next: express.NextFunction)=>{
    res.status(err instanceof FeatureConfigError ? err.status : 400).json({error:err.message,code:err.code});
  });
  const server = createServer(app);
  presence.attach(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address!=='string');
  const host = '127.0.0.1:'+address.port;
  const socket = new WebSocket('ws://'+host+'/api/one-key/launcher?deviceId=key&installationId='+scope.installationId);
  t.after(async()=>{
    socket.terminate();
    await presence.close();
    server.closeAllConnections();
    server.close();
  });
  const [first] = await once(socket, 'message');
  const challenge = JSON.parse(String(first));
  const signature = (nonce:string)=>crypto.sign(null,Buffer.from(nonce,'base64url'),pair.privateKey).toString('base64url');
  socket.send(JSON.stringify({type:'auth_response',challengeId:challenge.challengeId,signature:signature(challenge.nonce),
    capabilities:['local_configuration_v1',...(support?[projectFolderCapability]:[])], platform,
    architecture: platform==='macos'?'arm64':'amd64', launcherVersion:legacy?'0.4.32':'0.4.35',updateProtocol:1,volumeUUID:device.volumeUUID}));
  assert.equal(JSON.parse(String((await once(socket,'message'))[0])).type,'ready');
  const respond = (f:Request, answer:object)=>socket.send(JSON.stringify({...answer,requestId:f.requestId,taskId:f.taskId}));
  socket.on('message',raw=>{
    const frame = JSON.parse(String(raw));
    if (frame.type === 'request_challenge') {
      state.proofs++;
      socket.send(JSON.stringify({type:'proof_response',challengeId:frame.challengeId,signature:signature(frame.nonce)}));
      return;
    }
    assert.equal(frame.type, 'local_configuration');
    state.requests.push(frame);
    state.onRequest(frame);
    const answer = state.answer(frame);
    if (answer) respond(frame,answer);
  });
  const call = async (body:unknown={}, identity:Record<string,unknown>={}, suffix='')=>{
    const token = signToken({sub:owner.userId,workspaceId:owner.workspaceId,deviceId:scope.deviceId,installationId:scope.installationId,...identity}, secret);
    const response = await fetch('http://'+host+'/api/projects/from-folder'+suffix,{
      method:'POST', headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      body:JSON.stringify(body),signal:AbortSignal.timeout(5000)
    });
    const payload = await response.json();
    assert.doesNotMatch(JSON.stringify(payload),/private-parent|userId|workspaceId|projectKey|targetName/);
    return {status:response.status,...payload};
  };
  return {db,state,call,device,presence,respond};
}

test('new project is invisible until normal native selection, fresh proof and exact readback succeed',async t=>{
  const {db,state,call,presence} = await fixture(t);
  state.onRequest = frame=>{
    assert.equal(db.conversationFolders.length,0);
    assert.equal(state.writes,0);
    assert.match(frame.projectKey,/^[0-9a-f]{64}$/);
  };
  const result = await call();
  assert.equal(result.status,200);
  assert.equal(result.project.name,'新项目');
  assert.equal(result.project.pinned,false);
  assert.match(result.project.id,/^fld_/);
  assert.deepEqual(db.conversationFolders,[{...owner,id:result.project.id,name:'新项目',createdAt:result.project.createdAt}]);
  assert.equal(state.proofs,3);
  assert.deepEqual(state.requests.map(f=>f.change),[true,false]);
  const project = {...scope,projectId:result.project.id};
  const key = projectStorageKey(project);
  assert.ok(key && state.requests.every(f=>f.projectKey===key));
  state.onRequest=()=>{};
  await presence.localConfiguration(project,false);
  assert.equal(state.requests.at(-1)?.projectKey,key);
  await assert.rejects(()=>presence.localConfiguration({...scope,projectId:'not-created'},true));
  assert.equal(state.requests.length,3);
});

test('Windows picker supports an explicit display name or the actual folder name, scoped to distinct grants',async t=>{
  const {db,state,call} = await fixture(t,'windows');
  state.answer = ()=>({type:'local_ready',targetName:'D:\\private-parent\\资料 🐈'});
  assert.equal((await call({name:'  工作  '})).project.name,'工作');
  assert.equal((await call({name:'  '})).project.name,'资料 🐈');
  assert.notEqual(state.requests[0].projectKey,state.requests[2].projectKey);
  assert.doesNotMatch(JSON.stringify(db.conversationFolders),/private-parent/);
});

test('unauthorized scopes and forged IDs or paths never reach the picker',async t=>{
  const {db,state,call} = await fixture(t);
  for(const identity of [{sub:'bob'},{workspaceId:'other'},{deviceId:'other'},{installationId:'b'.repeat(32)},{deviceId:undefined}]){
    assert.equal((await call({},identity)).status,428);
  }
  for(const body of [{id:'existing'},{projectId:'existing'},{projectKey:'0'.repeat(64)},{path:'/any'},{targetName:'/any'},
    {userId:'bob'},{workspaceId:'other'},{deviceId:'other'},{name:'foo/bar'},{name:'a'.repeat(49)},{name:'a\n'},{name:9},[]]){
    assert.equal((await call(body)).status,400);
  }
  assert.equal((await call({}, {}, '?projectId=existing')).status,400);
  assert.deepEqual(state.requests,[]);
  assert.deepEqual(db.conversationFolders,[]);
});

test('old launcher cannot receive an unscoped grant',async t=>{
  const {state,call} = await fixture(t,'macos',false);
  assert.equal((await call()).code,'ONE_KEY_UPGRADE_REQUIRED');
  assert.deepEqual(state.requests,[]);
});

test('an older signed Key without a bound volume works with a project-capable launcher',async t=>{
  const {state,call} = await fixture(t,'macos',true,true);
  assert.equal((await call()).status,200);
  assert.equal(state.proofs,3);
  assert.ok(state.requests.every(f=>f.projectKey));
});

test('cancellation, incomplete results, wrong reply and changed readback never create a project or replay a picker',async t=>{
  const {state,call,db} = await fixture(t);
  for(const error of ['已取消选择，原授权目录保持不变','没有选择本地文件夹']){
    state.answer=()=>({type:'local_error',error});
    const result = await call();
    assert.equal(result.status,409);
    assert.equal(result.code,'PROJECT_FOLDER_CANCELLED');
  }
  for(const answer of [{type:'local_ready'},{type:'local_ready',targetName:'/'},{type:'tool_result',targetName:'/private-parent/bad'},
    {type:'local_error',error:'/private-parent/error'}]){
    state.answer=()=>answer;
    assert.equal((await call({name:'name'})).status,409);
  }
  state.answer=f=>({type:'local_ready',targetName:f.change?'/private-parent/original':'/private-parent/changed'});
  assert.equal((await call()).status,409);
  assert.equal(state.requests.filter(f=>f.change).length,7);
  assert.deepEqual(db.conversationFolders,[]);
});

test('a pending picker holds no store lock and blocks concurrent pickers',async t=>{
  const {state,db,call,respond} = await fixture(t);
  let opened!: (frame: Request)=>void;
  const shown = new Promise<Request>(resolve=>{opened=resolve;});
  state.answer=f=>f.change?null:{type:'local_ready',targetName:'/private-parent/data'};
  state.onRequest=opened;
  const waiting=call();
  const frame=await shown;
  assert.equal(state.writes,0);
  assert.equal((await call()).code,'PROJECT_FOLDER_BUSY');
  assert.deepEqual(state.requests,[frame]);
  respond(frame,{type:'local_ready',targetName:'/private-parent/data'});
  assert.equal((await waiting).status,200);
  assert.equal(db.conversationFolders.length,1);
});

test('closing a request while the picker is open discards even a late successful acceptance',async t=>{
  const {state,db,presence,respond} = await fixture(t);
  const cancel = new AbortController();
  state.onRequest=()=>cancel.abort();
  state.answer=()=>null;
  await assert.rejects(()=>presence.createProjectFromFolder(scope, undefined, cancel.signal));
  respond(state.requests[0],{type:'local_ready',targetName:'/private-parent/late'});
  await presence.requireProof({...scope,method:'GET',path:'/api/projects'});
  assert.equal(state.writes,0);
  assert.equal(state.requests.length,1);
  assert.deepEqual(db.conversationFolders,[]);
});

test('loss of authority during selection or just before committing always aborts creation',async t=>{
  for(const phase of ['picker','commit']){
    for(const revoke of ['member','device','credential','volume','trust','workspace','user']){
      await t.test(phase+' '+revoke,async t=>{
        const {db,state,call,device}=await fixture(t);
        const invalidate=()=>{
          if(revoke==='member')db.workspaceMembers[0].status='disabled';
          if(revoke==='device')device.status='revoked';
          if(revoke==='credential')device.publicKey='replaced';
          if(revoke==='volume')device.volumeUUID='0000-9999';
          if(revoke==='trust')device.trustedInstallations=[];
          if(revoke==='workspace')db.workspaces[0].status='suspended';
          if(revoke==='user')db.users[0].enabled=false;
        };
        if(phase==='picker')state.onRequest=invalidate;
        else state.beforeCommit=invalidate;
        assert.notEqual((await call()).status,200);
        assert.deepEqual(db.conversationFolders,[]);
      });
    }
  }
});

test('folder names reject non-native or invalid paths, omit parent information and preserve Unicode boundaries',()=>{
  for(const path of [undefined,'','/','//server','/private-parent/..','/private-parent/ ', 'x','/a/../b','/a\u0000b','/x/\ud800'])
    assert.throws(()=>selectedFolderName(path,'macos'));
  for(const path of ['C:\\','C:temp','C:\\..\\secret','\\\\host\\share','\\\\?\\C:\\secret','D:\\x\\y?'])
    assert.throws(()=>selectedFolderName(path,'windows'));
  assert.equal(selectedFolderName('\\\\host\\share\\新建','windows'),'新建');
  assert.equal(selectedFolderName('/folder/'+'🐈'.repeat(49),'macos'),'🐈'.repeat(48));
});

test('Windows project selection needs the same folder and drive on readback, never a whole drive',async t=>{
  const {state,call,db}=await fixture(t,'windows');
  for(const selected of ['D:\\','E:\\','D:\\采购']){
    state.answer=f=>({type:'local_ready',targetName:f.change?selected:'E:\\采购'});
    assert.equal((await call()).status,409);
  }
  assert.equal(db.conversationFolders.length,0);
  state.answer=()=>({type:'local_ready',targetName:'E:\\采购'});
  assert.equal((await call()).project.name,'采购');
  assert.equal(db.conversationFolders.length,1);
});
