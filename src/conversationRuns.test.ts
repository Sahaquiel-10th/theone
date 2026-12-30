import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ConversationReply} from './ConversationReply';
import type {ConversationRunTurn} from '../server/conversationTurns';
import {buildDirectory,sessionRows,type ProjectChat} from './projectDirectory';
import {searchSessions} from './sessionManagerData';
import {mergeConversationRuns,visibleRunState,watchConversationRuns} from './conversationRuns';

const run:ConversationRunTurn={jobId:'j',taskId:'t',state:'running',originMessageId:'source',inputMessageId:'q',
  operationId:'op',topicId:'',title:'宣传册',canStop:true,updatedAt:'2026-12-31'};

test('an authoritative snapshot replaces only visible turns and discards stale stop buttons',()=>{
  const old={...run,jobId:'a',originMessageId:'earlier'};
  const other={...run,jobId:'other',taskId:'another'};
  const now={...run,state:'completed' as const,canStop:false};
  assert.deepEqual(watchConversationRuns([old,now,other,run]),['earlier','source']);
  assert.deepEqual(watchConversationRuns([now,{...run,originMessageId:'wrong?token'}]),[]);
  assert.deepEqual(mergeConversationRuns([old,run,other],[now],[{id:'source'}]),[old,now]);
  assert.deepEqual(mergeConversationRuns([old,run],[],[{id:'source'}]),[old]);
  assert.deepEqual(mergeConversationRuns([old,run],undefined,[]),[]);
  assert.equal(visibleRunState({state:'completed',resultOutcome:'partial'}),'partial');
  assert.equal(visibleRunState({state:'failed',verificationPending:true}),'reconciling');
  assert.equal(visibleRunState({state:'cancelled',verificationPending:true}),'cancelled');
});

test('only the exact assistant reply provides a body, a download and a citation',()=>{
  const complete={...run,resultMessageId:'answer',state:'completed' as const,canExportWord:true,
    resultMessage:{id:'answer',role:'assistant' as const,content:'已核实的回复',createdAt:'2026-12-31',
      sources:[{title:'参考文档',url:'https://example.org/source',snippet:'摘要'}]}};
  const render=(run:ConversationRunTurn)=>renderToStaticMarkup(createElement(ConversationReply,{run}));
  const html=render(complete);
  assert.match(html,/已核实的回复/);
  assert.match(html,/参考文档/);
  assert.match(html,/Word/);
  assert.doesNotMatch(render({...complete,resultMessageId:'wrong'}),/已核实的回复|Word|参考文档/);
  assert.doesNotMatch(render({...complete,resultMessage:{...complete.resultMessage,role:'user'}}),/已核实的回复|Word/);
});

test('a new inline branch stays searchable without creating a second recent chat or a legacy project',()=>{
  const chat:ProjectChat={id:'inline',title:'提纲',modelId:'one',createdAt:'1',updatedAt:'2',lastUserAt:'1',archived:false,
    inAssistant:true,messages:[{id:'a',role:'assistant',content:'樱花季提纲'}]};
  const data={projects:[],conversations:[chat,{...chat,id:'old',inAssistant:undefined,messages:[]}]};
  const directory=buildDirectory(data);
  assert.deepEqual(directory.recent.map(c=>c.id),['old']);
  assert.equal(directory.history.length,1);
  assert.equal(directory.chats.get('inline')?.title,'提纲');
  const rows=sessionRows(data).map(c=>({...c,source:'one' as const}));
  assert.deepEqual(searchSessions(rows,'all','','').map(r=>r.session.id),['old']);
  assert.deepEqual(searchSessions(rows,'all','','樱花季').map(r=>r.session.id),['inline']);
});

test('only a real transition produces an offscreen result link, never paging or a manual stop',async()=>{
  const {newlySettledTurns}=await import('./conversationRuns');
  const first=newlySettledTurns(new Set(),[{id:run.jobId,state:run.state},{id:'other',state:'queued'},{id:'verify',state:'reconciling'}]);
  const settled=newlySettledTurns(first.watching,[{id:run.jobId,state:'completed'},{id:'verify',state:'needs_input'},
    {id:'older',state:'completed'},{id:'other',state:'cancelled'}]);
  assert.deepEqual(settled.settled,['j','verify']);
  assert.equal(settled.watching.size,0);
});
