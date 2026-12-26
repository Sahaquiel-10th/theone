import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDirectory,readSessions,type ProjectChat} from './projectDirectory';
import {searchSessions} from './sessionManagerData';
const chat=(id:string,patch:Partial<ProjectChat>={}):ProjectChat=>({id,modelId:'model',createdAt:'2026-08-01',updatedAt:'2026-08-01',archived:false,title:id,messages:[],...patch});
const folder={id:'p',name:'项目',createdAt:'2026-01-01'};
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
test('title matches lead even when the assistant later mentions a project in a receipt',()=>{
 const result=searchSessions([{...chat('发布会'),source:'one'},{...chat('ONE',{updatedAt:'2026-12-26',messages:[{role:'assistant',content:'发布会已完成'}]}),source:'one'}],'all','','发布会');
 assert.equal(result[0].session.id,'发布会');
});
