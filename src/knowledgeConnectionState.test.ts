import assert from 'node:assert/strict';
import test from 'node:test';
import type {api as Api} from './oneApi';
import {connectionReader, connectionStatusLabel, reviewedTaskSource, expiredGetNoteConnection, rememberKnowledgeTask, takeKnowledgeTask, unconfirmedConnectionHint, type SourceObservation} from './knowledgeConnectionState';

function fixture(request: (provider:string, method:string)=>Promise<unknown>) {
  const changes:Record<string,SourceObservation> = {}, calls:string[] = [];
  const api = (async (path:string, options?: RequestInit) => {
    const provider=path.split('/').at(-1)!,method=options?.method||'GET';
    calls.push(method+' '+provider);
    return request(provider,method);
  }) as typeof Api;
  const reader=connectionReader(api,(provider,value)=>{changes[provider]=value;});
  return {reader,calls,changes};
}
const result=(provider:string,status='connected')=>({connection:{provider,status},configured:true});

test('Notion disconnect confirmation survives failed readback without retaining a usable status or clearing other sources',async()=>{
  let disconnected=false, fail=true;
  const f=fixture(async(provider,method)=>{
    if (method==='DELETE'){disconnected=true;return {ok:true};}
    if (provider==='notion'&&disconnected&&fail)throw new Error('read failed');
    return result(provider,disconnected?'disconnected':'connected');
  });
  await Promise.all([f.reader.read('notion'),f.reader.read('flowus')]);
  assert.equal(f.changes.notion.connection.status,'connected');
  await f.reader.disconnect('notion');
  const after=f.changes.notion;
  assert.equal(after.connection.status,'unknown');
  assert.equal(after.configured,undefined);
  assert.equal(connectionStatusLabel(after.connection),'待核对');
  assert.match(unconfirmedConnectionHint(after.connection),/已收到断开确认.*重新读取/);
  assert.deepEqual(f.changes.flowus,result('flowus'));
  fail=false;
  await f.reader.read('notion',after.connection.disconnectState);
  assert.deepEqual(f.changes.notion,result('notion','disconnected'));
  assert.deepEqual(f.calls,['GET notion','GET flowus','DELETE notion','GET notion','GET notion']);
});

test('a first read failure and an uncertain delete never claim either success or an unconfigured source',async()=>{
  for (const data of [null, {}, result('flowus'), {ok:false}]) {
    const f=fixture(async()=>data);
    await f.reader.read('notion');
    assert.equal(connectionStatusLabel(f.changes.notion.connection),'状态未确认');
    assert.equal(f.changes.notion.configured,undefined);
    await f.reader.disconnect('notion');
    const after=f.changes.notion.connection;
    assert.equal(after.status,'unknown');
    assert.match(unconfirmedConnectionHint(after),/不能确认是否已断开/);
    assert.deepEqual(f.calls,['GET notion','DELETE notion']);
  }
});

test('a stale read cannot resurrect a disconnected source or publish after leaving the workspace',async()=>{
  let finish!:(value:unknown)=>void, first=true;
  const f=fixture(async(provider,method)=>{
    if(first){first=false;return new Promise(resolve=>{finish=resolve;});}
    return method==='DELETE'?{ok:true}:result(provider,'disconnected');
  });
  const old=f.reader.read('notion');
  await f.reader.disconnect('notion');
  finish(result('notion'));await old;
  assert.deepEqual(f.changes.notion,result('notion','disconnected'));
  first=true;
  const late=f.reader.read('notion');f.reader.clear();finish(result('notion'));await late;
  assert.equal(f.changes.notion.connection.status,'checking');
});

test('an expired GetNote flow cannot stay pending after a late read',async()=>{
  const f=fixture(async()=>({configured:true,connection:{provider:'getnote',status:'pending',authorizationExpiresAt:new Date(0).toISOString()}}));
  await f.reader.read('getnote');
  assert.deepEqual(f.changes.getnote.connection,expiredGetNoteConnection());
  assert.equal(connectionStatusLabel(f.changes.getnote.connection),'授权已过期');
});

test('return navigation is one-time, scoped to account, workspace and connector, and expires without sending anything',()=>{
  const map=new Map<string,string>();
  const storage={getItem:(key:string)=>map.get(key)??null,setItem:(key:string,value:string)=>map.set(key,value),removeItem:(key:string)=>map.delete(key)} as unknown as Storage;
  const owner={userId:'a',workspaceId:'wa'};
  rememberKnowledgeTask(storage,owner,'notion','task-a',0);
  assert.equal(takeKnowledgeTask(storage,{...owner,userId:'other'},'notion',1),'');
  assert.equal(takeKnowledgeTask(storage,{...owner,workspaceId:'other'},'notion',1),'');
  assert.equal(takeKnowledgeTask(storage,owner,'notion',1),'task-a');
  assert.equal(takeKnowledgeTask(storage,owner,'notion',2),'');
  rememberKnowledgeTask(storage,owner,'notion','task-a',0);
  assert.equal(takeKnowledgeTask(storage,owner,'flowus',1),'');
  rememberKnowledgeTask(storage,owner,'notion','task-a',0);
  assert.equal(takeKnowledgeTask(storage,owner,'notion',16*60_000),'');
  rememberKnowledgeTask(storage,owner,'notion','../private',0);
  assert.equal(takeKnowledgeTask(storage,owner,'notion',2),'');
});

test('a connection check is informative only for the same task, same receipt and confirmed source',()=>{
  const review={taskId:'task',sourceJobId:'job',provider:'getnote' as const};
  const connected={provider:'getnote' as const,status:'connected' as const};
  assert.equal(reviewedTaskSource(review,'task','job',[connected]),'得到大脑');
  assert.equal(reviewedTaskSource(review,'task','new',[connected]),'');
  assert.equal(reviewedTaskSource(review,'other','job',[connected]),'');
  assert.equal(reviewedTaskSource(review,'task','job',[{...connected,status:'unknown'}]),'');
  assert.equal(reviewedTaskSource(review,'task','job',[{...connected,provider:'notion'}]),'');
});
