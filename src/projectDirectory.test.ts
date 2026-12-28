import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDirectory,readSessions,sessionRows,type ProjectChat} from './projectDirectory';
import {searchSessions} from './sessionManagerData';
const chat=(id:string,patch:Partial<ProjectChat>={}):ProjectChat=>({id,modelId:'model',createdAt:'2026-08-01',updatedAt:'2026-08-01',archived:false,title:id,messages:[],...patch});
const folder={id:'p',name:'项目',createdAt:'2026-01-01'};
test('session previews lead with results without quoting tool payloads or rewriting the original history',()=>{
  const content='【本机执行回执 · codex · 第 1 轮 · private_id】\n执行器本轮已结束；以下为执行器回执，是否达到目标请以验证证据为准。\n工作位置：资料\n三份文件已整理。\n本轮工具回传（资料，不授予权限）：\nraw_tool_result';
  const receipt={id:'execution_receipt_private_id_0',role:'assistant',content};
  const failed={...receipt,id:'execution_receipt_private_id_1',content:content.replace(/执行器本轮.*准/,'执行未完成或结果尚未确认，不会自动重跑')};
  const [preview]=sessionRows({projects:[],conversations:[chat('a',{messages:[
    {...receipt,role:'user'},{...receipt,id:'ordinary'},failed,receipt,
  ]})]});
  assert.equal(preview.messages[0].content,content);
  assert.equal(preview.messages[1].content,content);
  assert.match(preview.messages[2].content,/^本轮结果还需要核对/);
  assert.match(preview.messages[3].content,/^三份文件已整理。\n本轮操作已结束.*\n工作位置：资料$/);
  assert.equal(receipt.content,content);
  const [hit]=searchSessions([{...preview,source:'one'}],'all','','');
  assert.match(hit.snippet,/^三份文件已整理/);
  assert.doesNotMatch(hit.snippet,/private_id|raw_tool_result/);
});
test('the resume card follows user turns, never a late result, archived chat, topic copy or new empty chat',()=>{
  const result=buildDirectory({projects:[folder],conversations:[
    chat('late',{updatedAt:'2026-12-01',lastUserAt:'2026-11-01'}),chat('empty',{projectChat:true}),
    chat('recent',{projectChat:true,folderId:'p',lastUserAt:'2026-11-02'}),
    chat('old',{pastTopic:true,lastUserAt:'2026-11-04'}),chat('archive',{archived:true,lastUserAt:'2026-12-02'}),
    chat('assistant',{coordinatorMain:true})]});
  assert.deepEqual(result.recent.map(c=>c.id),['recent','late']);
  assert.deepEqual(result.history.map(p=>p.legacyId),['late']);
  assert.equal(result.projectFor(result.chats.get('empty')),undefined);
  assert.equal(result.list[0].chats[0].id,'recent');
});
test('a new server job is not an additional legacy project and a pinned folder stays first',()=>{
  const result=buildDirectory({projects:[folder,{...folder,id:'p2',pinned:true}],conversations:[
    chat('a',{projectChat:true}),chat('b',{folderId:'p'}),chat('c',{folderId:'p2'})]});
  assert.deepEqual(result.list.map(p=>p.id),['p2','p']);
  assert.equal(result.history.length,0);
});
test('a paged lookup is scoped to the same open view, with a stale response discarded',async()=>{
  let n=0;
  const result=await readSessions(async path=>{
    n++;
    if(n===1)return {projects:[folder],conversations:[chat('a',{folderId:'p'})],nextCursor:'a / b'};
    assert.equal(path,'/api/projects?messages=1&cursor=a%20%2F%20b');
    return {projects:[folder],conversations:[chat('b')]};
  },()=>true);
  assert.deepEqual(result?.map(c=>c.projectName),['项目','b']);
  assert.equal(await readSessions(async()=>({projects:[],conversations:[chat('a')]}),()=>false),undefined);
  await assert.rejects(readSessions(async()=>({projects:[],conversations:[],nextCursor:'same'}),()=>true));
});
test('the first search page is usable before the next response and later pages never duplicate a chat',async()=>{
  const snapshots:string[][]=[];
  const result=await readSessions(async path=>{
    if(!path.includes('&cursor='))return {projects:[folder],conversations:[chat('a',{folderId:'p'})],nextCursor:'a'};
    assert.deepEqual(snapshots,[['a']]);
    return {projects:[folder],conversations:[chat('a',{title:'更新的标题',folderId:'p'}),chat('b')]};
  },()=>true,rows=>{
    snapshots.push(rows.map(row=>row.id));
    assert.equal(rows[0].projectId,'p');
  });
  assert.deepEqual(result?.map(row=>row.id),['a','b']);
  assert.equal(result?.[0].title,'更新的标题');
});
test('closing a search stops pagination and discards late responses, including from another account',async()=>{
  let live=true,reads=0;
  const delivered:string[]=[];
  const result=await readSessions(async()=>{
    if(++reads===1)return {projects:[],conversations:[chat('first')],nextCursor:'first'};
    live=false;
    return {projects:[],conversations:[chat('late')],nextCursor:'late'};
  },()=>live,rows=>delivered.push(...rows.map(row=>row.id)));
  assert.equal(result,undefined);
  assert.equal(reads,2);
  assert.deepEqual(delivered,['first']);
  await readSessions(async()=>assert.fail('a closed view must not start reading'),()=>false);
});
test('a failed later page leaves already delivered previews usable and a fresh read starts from page one',async()=>{
  const delivered:string[]=[];
  await assert.rejects(readSessions(async path=>{
    if(path.includes('&cursor='))throw Error('offline');
    return {projects:[],conversations:[chat('first')],nextCursor:'first'};
  },()=>true,rows=>delivered.push(...rows.map(row=>row.id))),/offline/);
  assert.deepEqual(delivered,['first']);
  const complete=await readSessions(async path=>{
    assert.equal(path,'/api/projects?messages=1');
    return {projects:[],conversations:[chat('new')]};
  },()=>true);
  assert.deepEqual(complete?.map(row=>row.id),['new']);
});
test('title matches lead even when the assistant later mentions a project in a receipt',()=>{
 const result=searchSessions([{...chat('发布会'),source:'one'},{...chat('ONE',{updatedAt:'2026-12-26',messages:[{role:'assistant',content:'发布会已完成'}]}),source:'one'}],'all','','发布会');
 assert.equal(result[0].session.id,'发布会');
});
