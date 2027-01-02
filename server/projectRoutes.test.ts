import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import JSZip from 'jszip';
import {wordReplyRequested,readWordReply} from './wordReply.js';
import {taskInputContentDigest} from './taskInputSource.js';
import test, { type TestContext } from 'node:test';
import { once } from 'node:events';
import express from 'express';
import type { Database, Conversation, ExecutionTask } from './types.js';
import type { Store } from './db.js';
import { installProjectRoutes, checkLocalProjectChange } from './projectRoutes.js';
import { FeatureConfigError } from './officialFeatures.js';
import { ChatOperationError } from './chatOperations.js';
import {installCoordinatorRoutes} from './coordinatorRoutes.js';
import { CoordinatorService } from './coordinatorService.js';
import { saveExecutionInput } from './executionService.js';
import { defaultTaskValues, updateTaskConfig } from './aiTaskConfig.js';
import { ModelDeadlineError, ModelRequestError, type ToolChatResult, type ToolModelOptions } from './modelGateway.js';

const scope = {workspaceId: 'wa', userId: 'alice'};
const otherWorkspace = {workspaceId: 'wb', userId: 'alice'};
const teammate = {workspaceId: 'wa', userId: 'bob'};

function chat(id: string, overrides: Partial<Conversation> = {}): Conversation {
  return {
    ...scope, id, modelId: 'alpha', archived: false, title: id, createdAt: '2026-01-01', updatedAt: '2026-01-03',
    messages: [
      {id: 'u', role: 'user', content: '要修改的合同', createdAt: '2026-01-01'},
      {id: 'a', role: 'assistant', content: '合同已保存', createdAt: '2026-01-02', requestId: 'private-request'},
    ], ...overrides,
  };
}

async function fixture(t: TestContext) {
  const db = {
    users: [{id: 'alice', role: 'admin', enabled: true, preferredModelId: 'beta'}, {id: 'bob', enabled: true}],
    workspaces: ['wa', 'wb'].map(id => ({id, status: 'active'})),
    workspaceMembers: [{...scope}, {...otherWorkspace}, {...teammate}],
    models: ['alpha', 'beta'].map(id => ({id, isDefault: id === 'alpha', enabled: true, kind: 'chat', apiKey: 'private-api'})),
    conversationFolders: [
      {...otherWorkspace, id: 'foreign', name: 'private-wb'},
      {...teammate, id: 'team', name: 'private-bob'},
    ],
    conversations: [
      chat('legacy'), chat('foreign', {...otherWorkspace, title: 'private-wb'}),
      chat('team', {...teammate, title: 'private-bob'}),
    ],
    chatOperations: [], executionTasks: [], attachments: [], messages: [],
  } as unknown as Database;
  const store: Store = {read: async () => db, mutate: async fn => fn(db)};
  const app = express();
  app.use(express.json());
  installProjectRoutes(app, [(req, res, next) => {
    if (!req.headers['x-fixture-key']) return res.sendStatus(428);
    req.user = db.users[0];
    req.workspaceId = 'wa';
    next();
  }], store);
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(err instanceof FeatureConfigError || err instanceof ChatOperationError ? err.status : 500).json({error: err.message});
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + (server.address() as {port: number}).port + '/api/projects';
  const call = async (suffix = '', method = 'GET', body?: unknown, expectedStatus = 200) => {
    const response = await fetch(base + suffix, {method, headers: {'x-fixture-key': 'yes', 'content-type': 'application/json'}, body: JSON.stringify(body)});
    const data = await response.json();
    assert.equal(response.status, expectedStatus, JSON.stringify(data));
    assert.match(response.headers.get('cache-control')!, /no-store/);
    assert.doesNotMatch(JSON.stringify(data), /private-|workspaceId|userId|providerThreadId/);
    return data;
  };
  return {db, store, base, call};
}

test('project metadata and session history use exact owner and Key even for an admin', async t => {
  const {base, call, db} = await fixture(t);
  assert.equal((await fetch(base)).status, 428);
  db.conversations[0].messages.push({role: 'system', content: 'private-prompt', createdAt: '2026-01-03'});
  db.executionTasks.push({...teammate, conversationId: 'legacy', provider: 'codex', status:'completed'} as ExecutionTask);
  const metadata = await call('?workspaceId=wb&userId=bob');
  assert.deepEqual(metadata.projects, []);
  assert.equal(metadata.conversations.length, 1);
  assert.equal(metadata.conversations[0].codex, false);
  assert.equal(metadata.conversations[0].localMoveLocked, undefined);
  assert.equal(metadata.conversations[0].lastUserAt, '2026-01-01');
  assert.deepEqual(metadata.conversations[0].messages, []);
  const content = await call('?messages=1&workspaceId=wb');
  assert.equal(content.conversations[0].messages.length, 2);
  assert.equal(content.conversations[0].messages[1].content, '合同已保存');
  for (const id of ['team', 'foreign']) {
    await call('/' + id, 'PATCH', {pinned: true}, 404);
    await call('/chats', 'POST', {folderId: id}, 404);
    await call('/chats', 'POST', {legacyId: id}, 404);
    await call('/chats/' + id, 'PATCH', {folderId: null}, 404);
    await call('/chats/legacy', 'PATCH', {folderId: id}, 404);
  }
  assert.equal(db.conversations.length, 3);
  assert.equal(db.conversations[0].folderId, undefined);
  db.workspaceMembers[0].status = 'disabled';
  await call('?messages=1', 'GET', undefined, 403);
  await call('', 'POST', {name: '无效'}, 403);
  await call('/chats', 'POST', {}, 403);
  await call('/chats/legacy', 'PATCH', {folderId: null}, 403);
});

test('project create, rename, pin and add, move or detach chats without creating model work', async t => {
  const {db, call, store} = await fixture(t);
  await call('', 'POST', {name: ' '}, 400);
  const {project} = await call('', 'POST', {...teammate, name: '  网页项目 '});
  assert.equal(project.name, '网页项目');
  const path = '/' + project.id;
  await call(path, 'PATCH', {pinned: 'yes'}, 400);
  const renamed = await call(path, 'PATCH', {name: '网站', pinned: true});
  assert.equal(renamed.project.name, '网站');
  assert.equal(renamed.project.pinned, true);
  const {conversation} = await call('/chats', 'POST', {...otherWorkspace, folderId: project.id, modelId: 'invalid'});
  assert.equal(conversation.modelId, 'beta');
  assert.equal(conversation.projectChat, true);
  assert.equal(conversation.title, '新对话');
  assert.equal(conversation.folderId, project.id);
  const service = new CoordinatorService(store, {recallWithDiagnostics: async () => { throw Error('unexpected retrieval'); }});
  const task = await service.task(scope, conversation.id);
  assert.equal(task.conversation.id, conversation.id);
  assert.deepEqual(task.jobs, []);
  await assert.rejects(() => service.task(teammate, conversation.id));
  await assert.rejects(() => service.task(otherWorkspace, conversation.id));
  const detached = await call('/chats/' + conversation.id, 'PATCH', {folderId: null});
  assert.equal(detached.conversation.folderId, undefined);
  assert.equal(detached.conversation.projectChat, true);
  const existing = db.conversations[0];
  const before = structuredClone(existing.messages);
  await call('/chats/legacy', 'PATCH', {folderId: project.id});
  await call('/chats/legacy', 'PATCH', {}, 404);
  assert.equal(existing.folderId, project.id);
  assert.deepEqual(existing.messages, before);
  assert.equal(db.chatOperations?.length, 0);
  const outside = await call('/chats', 'POST', {});
  assert.equal(outside.conversation.folderId, undefined);
  assert.equal(outside.conversation.projectChat, true);
  db.conversations.at(-1)!.messages = before;
  assert.equal((await call()).conversations.find((c: Conversation) => c.id === outside.conversation.id).title, '要修改的合同');
});

test('historic project activation retains original chat, attachments and receipts and cannot duplicate it', async t => {
  const {db, call} = await fixture(t);
  const source = db.conversations[0];
  source.taskFollowUp = {receiptId: 'receipt', disposition: 'closed'};
  source.messages[0].attachments = [{id: 'file', originalName: '合同', mimeType: 'text/plain', kind: 'text', size: 8}];
  const original = structuredClone(source);
  await call('/chats', 'POST', {legacyId: source.id, title: ' '}, 400);
  assert.deepEqual(source, original);
  const result = await call('/chats', 'POST', {legacyId: source.id});
  assert.equal(result.conversation.folderId, result.project.id);
  assert.deepEqual(source, {...original, folderId: result.project.id, projectChat: true});
  await call('/chats', 'POST', {legacyId: source.id}, 409);
  assert.equal(db.conversations.filter(c => c.id === source.id).length, 1);
  assert.equal(db.conversations.length, 4);
  assert.equal(db.conversationFolders.length, 3);
});

test('active work and bound local history cannot be silently transferred to a different folder', async t => {
  const {db, call} = await fixture(t);
  const {project} = await call('', 'POST', {name: '归档'});
  const local = {...scope, provider: 'codex', status: 'running', conversationId: 'legacy', providerThreadId: 'private-id'} as ExecutionTask;
  db.executionTasks.push(local);
  assert.throws(() => checkLocalProjectChange(db, db.conversations[0], false));
  await call('/chats', 'POST', {legacyId: 'legacy'}, 409);
  await call('/chats/legacy', 'PATCH', {folderId: project.id}, 409);
  local.status = 'completed';
  await call('/chats/legacy', 'PATCH', {folderId: project.id}, 409);
  assert.equal((await call()).conversations[0].codex, true);
  assert.equal((await call()).conversations[0].localMoveLocked, true);
  local.status = 'failed';
  delete local.providerThreadId;
  local.executionSafetyHold = 'launcher_interrupted';
  assert.throws(() => checkLocalProjectChange(db, db.conversations[0], false), /还在核对/);
  await call('/chats/legacy', 'PATCH', {folderId: project.id}, 409);
  delete local.executionSafetyHold;
  local.targetName = '初始目录';
  await call('/chats/legacy', 'PATCH', {folderId: project.id}, 409);
  db.executionTasks = [];
  db.chatOperations = [{...scope, conversationId: 'legacy', status: 'pending'} as NonNullable<Database['chatOperations']>[number]];
  await call('/chats/legacy', 'PATCH', {folderId: project.id}, 409);
  assert.equal(db.conversations[0].folderId, undefined);
});

test('main topics are readable as separate session groups, never independently moved', async t => {
  const {db, call} = await fixture(t);
  const main = db.conversations[0];
  main.coordinatorMain = true;
  main.topicId = 'topic2';
  main.messages.push(
    {role: 'assistant', content: '换话题', kind: 'topic', topicId: 'topic2', createdAt: '2026-01-03'},
    {role: 'user', content: '翻译简历', topicId: 'topic2', createdAt: '2026-01-04'},
  );
  const metadata = await call();
  assert.equal(metadata.conversations.length, 1);
  assert.equal(metadata.conversations[0].title, '翻译简历');
  const {conversations} = await call('?messages=1');
  assert.equal(conversations.length, 2);
  assert.equal(conversations[0].id, main.id + ':initial');
  assert.equal(conversations[0].pastTopic, true);
  assert.equal(conversations[0].mainId, main.id);
  assert.equal(conversations[0].messages.length, 2);
  assert.equal(conversations[1].id, main.id);
  assert.equal(conversations[1].messages.length, 1);
  const {project} = await call('', 'POST', {name: '项目'});
  await call('/chats/' + main.id, 'PATCH', {folderId: project.id}, 409);
});

function expectedRow(row:Conversation) {
  return {title:row.title,updatedAt:row.updatedAt,folderId:row.folderId??null};
}

test('project chat actions check scope, the visible revision and exactly one change before modifying any data',async t=>{
  const {call,db}=await fixture(t);
  const source=db.conversations[0];
  const expected=expectedRow(source);
  for(const outside of ['team','foreign']){
    await call('/chats/'+outside,'PATCH',{title:'改名',expected},404);
    await call('/chats/'+outside,'PATCH',{archived:true,expected},404);
    await call('/chats/legacy','PATCH',{folderId:outside,expected},404);
  }
  for(const title of [' ',5,'长'.repeat(49),'多\n行','a\u202eb'])await call('/chats/legacy','PATCH',{title,expected},400);
  for(const body of [{title:'改名',archived:true},{title:'改名',folderId:null},{archived:false},{archived:true,userId:'bob'}])
    await call('/chats/legacy','PATCH',{...body,expected},400);
  await call('/chats/legacy','PATCH',{title:'改名'},409);
  await call('/chats/legacy','PATCH',{title:'另一个项目',expected:{...expected,folderId:'foreign'}},409);
  source.coordinatorMain=true;
  await call('/chats/legacy','PATCH',{archived:true,expected},409);
  source.coordinatorMain=false;
  assert.equal(source.title,'legacy');
  assert.equal(source.archived,false);
  assert.equal(source.folderId,undefined);
  db.workspaceMembers[0].status='disabled';
  await call('/chats/legacy','PATCH',{archived:true,expected},403);
});

test('rename, move and archive preserve all messages and block stale edits, active jobs and local uncertainty',async t=>{
  const {call,db}=await fixture(t);
  const path='/chats/legacy';
  const source=db.conversations[0];
  const {project}=await call('','POST',{name:'素材'});
  source.messages[0].attachments=[{id:'doc',originalName:'文件',mimeType:'text/plain',kind:'text',size:8}];
  const messages=structuredClone(source.messages);
  const expected=expectedRow(source);
  for(const body of [{title:'改名'},{archived:true},{folderId:project.id}]){
    db.chatOperations=[{...scope,conversationId:source.id,status:'pending'} as NonNullable<Database['chatOperations']>[number]];
    await call(path,'PATCH',{...body,expected},409);
    db.chatOperations=[];
    db.executionTasks=[{...scope,conversationId:source.id,provider:'codex',status:'failed',executionSafetyHold:'launcher_interrupted'} as ExecutionTask];
    await call(path,'PATCH',{...body,expected},409);
    db.executionTasks=[];
    assert.deepEqual(expectedRow(source),expected);
    assert.equal(source.archived,false);
  }
  const named=await call(path,'PATCH',{title:'  设计说明  ',expected});
  assert.equal(named.conversation.title,'设计说明');
  assert.deepEqual(named.conversation.messages,[]);
  await call(path,'PATCH',{archived:true,expected},409);
  const moved=await call(path,'PATCH',{folderId:project.id,expected:expectedRow(named.conversation)});
  assert.equal(moved.conversation.folderId,project.id);
  await call(path,'PATCH',{folderId:null,expected:expectedRow(named.conversation)},409);
  const archived=await call(path,'PATCH',{archived:true,expected:expectedRow(moved.conversation)});
  assert.equal(archived.conversation.archived,true);
  assert.equal(source.folderId,project.id);
  assert.deepEqual(source.messages,messages);
  await call(path,'PATCH',{title:'不应更改',expected:expectedRow(source)},409);
  assert.equal(source.title,'设计说明');
});

test('stable full-history cursor cannot skip conversations when background activity changes recency', async t => {
  const {db, call} = await fixture(t);
  db.conversations.push(...Array.from({length: 45}, (_, i) => chat('chat-' + i, {archived: i === 10})));
  const first = await call('?messages=1');
  assert.equal(first.conversations.length, 40);
  assert.ok(first.nextCursor);
  db.conversations[0].updatedAt = '2026-02-02';
  const second = await call('?messages=1&cursor=' + first.nextCursor);
  assert.equal(second.nextCursor, undefined);
  const all = [...first.conversations, ...second.conversations];
  assert.equal(new Set(all.map(c => c.id)).size, 46);
  assert.equal(all.filter(c => c.archived).length, 1);
  assert.equal((await call()).conversations.length, 46);
});

async function workerFixture(t: TestContext, contextMode: 'legacy' | 'adaptive' = 'legacy', failRound = 0, upstreamTimeout=false, artifactDirectory?:string) {
  const {db, call, store} = await fixture(t);
  Object.assign(db, {
    settings: {safetyRules: '合成测试', rechargeCnyPerPower: 7}, knowledgeConnections: [], auditLogs: [],
    contextTraces: [], modelUsageRecords: [], powerAccounts: [{...scope, id: scope.userId, balanceMicros: 100e6, reservedMicros: 0}],
    powerLedger: [], executionEvents: [], agents: [], userSavedMemories: [], retrievalLogs: [],
  });
  for (const model of db.models) Object.assign(model, {
    name: model.id, systemPrompt: '', inputPowerPerMillion: 1, outputPowerPerMillion: 1,
    costInputPowerPerMillion: 1, costOutputPowerPerMillion: 1,
  });
  for (const task of ['coordinator', 'task_worker'] as const) {
    updateTaskConfig(db.settings, db.models, task, {revision: 0, action: 'draft',
      values: {...defaultTaskValues(task), modelId: 'alpha', enabled: true}}, scope.userId, 'now');
    updateTaskConfig(db.settings, db.models, task, {revision: 1, action: 'publish'}, scope.userId, 'now');
  }
  const calls: {model: string; messages: string; options?: ToolModelOptions; tools:number}[] = [];
  const result = (content: string): ToolChatResult => ({
    content, finishReason: 'stop', toolCalls: [], usage: {inputTokens: 5, outputTokens: 5, totalTokens: 10, source: 'provider'},
  });
  const service = new CoordinatorService(store, {recallWithDiagnostics: async () => { throw Error('unexpected knowledge access'); }}, {
    contextMode,artifactDirectory,
    modelCall: async (model, messages, tools, _requestId, options) => {
      calls.push({model: model.id, messages: JSON.stringify(messages),options,tools:tools.length});
      if(upstreamTimeout&&calls.length>=failRound&&calls.length<=failRound+1)throw new ModelRequestError(408,'synthetic timeout');
      if(calls.length===failRound)throw new ModelDeadlineError(150000);
      return result(JSON.stringify({outcome: 'completed', content: '合成回复中的暗号为青鸟。', summary: '合成测试已完成。'}));
    },
    reportCall: async () => result('合成测试已完成。'),
  });
  const key = async () => {};
  const {project} = await call('', 'POST', {name: '合成项目'});
  const {conversation} = await call('/chats', 'POST', {folderId: project.id});
  const id = conversation.id as string;
  async function waitForRound(round: number, conversationId = id) {
    await service.resume(scope, key);
    for (let i = 0; i < 300; i++) {
      const task = await service.task(scope, conversationId);
      const job = task.jobs[round - 1];
      if (job?.state === 'completed') return task;
      assert.notEqual(job?.state, 'failed', job?.error);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('合成回复超时');
  }
  return {db, call, service, key, id, calls, waitForRound};
}

test('renaming a manually titled project never invalidates an accepted direct operation or overwrites its messages', async t=>{
  const {db,call,service,key,id,calls,waitForRound}=await workerFixture(t);
  const row=db.conversations.find(c=>c.id===id)!;
  row.title='品牌语言';
  const input={operationId:'qa_manual_title_first_send',text:'请为海报配一段文案'};
  await service.direct(scope,id,input,key);
  await waitForRound(1);
  const messages=structuredClone(row.messages);
  for(const title of ['首稿','新对话']){
    await call('/chats/'+id,'PATCH',{title,expected:expectedRow(row)});
    assert.equal((await service.direct(scope,id,input,key)).taskId,id);
    assert.equal(calls.length,1);
    assert.deepEqual(row.messages,messages);
    assert.equal((await call()).conversations.find((c:Conversation)=>c.id===id).title,title);
  }
});

test('new project conversation first send keeps selected model, current identity, title and round continuity', async t => {
  const {db, call, service, key, id, calls, waitForRound} = await workerFixture(t);
  const input = {operationId: 'qa_project_first_send_01', text: '请为海报配一段文案'};
  await assert.rejects(service.direct(teammate, id, input, key), {status: 404});
  await assert.rejects(service.direct(otherWorkspace, id, input, key), {status: 404});
  assert.equal(db.chatOperations?.length, 0);
  assert.equal((await service.direct(scope, id, input, key)).taskId, id);
  const first = await waitForRound(1);
  const title = async () => (await call()).conversations.find((c: Conversation) => c.id === id).title;
  assert.equal(await title(), input.text);
  assert.equal(first.conversation.title, input.text);
  assert.equal(first.conversation.messages[0].content, input.text);
  assert.equal(calls[0].model, 'beta');
  assert.equal((await service.direct(scope, id, input, key)).taskId, id);
  assert.equal(calls.length, 1);
  db.users[0].preferredModelId = 'alpha';
  assert.equal((await call('/chats', 'POST', {})).conversation.modelId, 'alpha');
  const next = {operationId: 'qa_project_next_send_02', text: '把文案改得轻快一些'};
  assert.equal((await service.direct(scope, id, next, key)).taskId, id);
  const second = await waitForRound(2);
  assert.equal(await title(), input.text);
  assert.equal(second.conversation.title, input.text);
  assert.equal(second.conversation.folderId, first.conversation.folderId);
  assert.equal(second.conversation.messages.filter(m => m.role === 'user').length, 2);
  assert.equal(second.jobs.length, 2);
  assert.equal(calls[1].model, 'beta');
  assert.match(calls[1].messages, /青鸟/);
  assert.doesNotMatch(calls[1].messages, /要修改的合同|private-bob|private-wb/);
});

test('project Skills require explicit scope and consent before accepting work', async t => {
  const {db, service, key, id, calls} = await workerFixture(t);
  db.settings.officialFeatures = ['allowed', 'for-teammate'].map(name => {
    const values = {name, author: 'ONE', description: '合成测试', instructions: '仅用于合成测试', limitations: '不访问外部系统',
      integration: 'question_answer' as const, modelId: 'alpha', usageMultiplier: 0.6};
    const version = {version: 1, values, evidence: 'synthetic', approvedBy: scope.userId, approvedAt: 'now'};
    return {id: name, revision: 1, draft: values, status: 'approved', current: version, history: [version],
      release: {id: 'rel-' + name, version: 1, userIds: [name === 'allowed' ? scope.userId : teammate.userId], publishedBy: scope.userId, publishedAt: 'now'}};
  });
  const input = {operationId: 'qa_project_skills_03', text: '检查这份文案', featureIds: ['allowed']};
  await assert.rejects(service.direct(scope, id, input, key), /请先确认/);
  const confirmed = {...input, confirmedExternal: true};
  await assert.rejects(service.direct(scope, id, {...confirmed, outputDestination: 'local'}, key), /单独使用/);
  await assert.rejects(service.direct(scope, id, {...confirmed, featureIds: ['for-teammate']}, key), {status: 403});
  await assert.rejects(service.direct(teammate, id, confirmed, key), {status: 404});
  assert.equal(db.chatOperations?.length, 0);
  assert.equal(calls.length, 0);
  assert.equal((await service.direct(scope, id, confirmed, key)).taskId, id);
  const run = db.chatOperations?.find(op => op.conversationId === id)?.workRun;
  assert.deepEqual(run?.skills.map(skill => skill.id), ['allowed']);
  assert.equal(run?.modelId, 'alpha');
});

test('copy current assistant topic by explicit confirmation, preserve original and omit private metadata', async t => {
  const {db, call} = await fixture(t);
  const main = db.conversations[0];
  main.coordinatorMain = true;
  main.topicId = 'new';
  main.messages.push(
    {role: 'assistant', topicId: 'new', id: 'marker', content: '已换话题', kind: 'topic', createdAt: '2026-03-01'},
    {role: 'system', topicId: 'new', id: 'tool', content: 'private-tool', createdAt: '2026-03-02'},
    {role: 'user', topicId: 'new', id: 'question', content: '请润色我的演讲稿', createdAt: '2026-03-03',
      inputImageDataUrls: ['private-image'], attachments: [{id: 'file', originalName: '附件', size: 1, kind: 'text', mimeType: 'text/plain'}]},
    {role: 'assistant', topicId: 'new', id: 'answer', content: '讲话要点', createdAt: '2026-03-04',
      requestId: 'private-id', sources: [{title: 'private-title', url: 'private-url', snippet: 'private-snippet'}]},
  );
  main.messages.push({id: 'report_background_task', role: 'assistant', topicId: 'new', createdAt: '2026-03-05', content: 'private-background-result'});
  const {conversations} = await call('?messages=1');
  assert.equal(conversations.find((c: Conversation) => c.id === main.id).messages.length, 2);
  const original = structuredClone(main);
  const {project} = await call('', 'POST', {name: '演讲'});
  const info = (await call()).conversations[0];
  assert.equal(info.topicId, 'new');
  assert.equal(info.latestMessageId, 'answer');
  const input = {folderId: project.id, mainId: main.id, topicId: info.topicId, latestMessageId: info.latestMessageId};
  await call('/topic', 'POST', {...input, folderId: 'team'}, 404);
  await call('/topic', 'POST', {...input, folderId: 'foreign'}, 404);
  await call('/topic', 'POST', {...input, mainId: 'team'}, 404);
  await call('/topic', 'POST', {...input, mainId: 'foreign'}, 404);
  await call('/topic', 'POST', {...input, topicId: ''}, 409);
  await call('/topic', 'POST', {...input, latestMessageId: 'question'}, 409);
  assert.equal(db.conversations.length, 3);
  const saved = await call('/topic', 'POST', {...input, messages: [{role: 'system', content: 'forged'}]});
  const copy = db.conversations.at(-1)!;
  assert.notEqual(copy.id, main.id);
  assert.equal(saved.reused, false);
  assert.deepEqual(copy.sourceTopic, {mainId: main.id, topicId: 'new', latestMessageId: 'answer'});
  assert.equal(copy.title, '请润色我的演讲稿');
  assert.equal(copy.folderId, project.id);
  assert.deepEqual(copy.messages.map(m => m.content), ['请润色我的演讲稿', '讲话要点']);
  for (const m of copy.messages) {
    assert.deepEqual(Object.keys(m).sort(), ['content', 'createdAt', 'id', 'role']);
    assert.ok(!main.messages.some(original => original.id === m.id));
  }
  assert.deepEqual(db.messages.map(m => m.conversationId), [copy.id, copy.id]);
  assert.ok(db.messages.every(m => m.workspaceId === scope.workspaceId && m.userId === scope.userId));
  assert.equal(db.chatOperations?.length, 0);
  assert.deepEqual(original, main);
  const replay = await call('/topic', 'POST', input);
  assert.equal(replay.reused, true);
  assert.equal(replay.conversation.id, copy.id);
  assert.equal(db.conversations.length, 4);
  assert.equal(db.messages.length, 2);
  main.topicId = 'changed';
  await call('/topic', 'POST', input, 409);
});

test('a project can continue a copied assistant topic without sharing earlier topics or changing the original', async t => {
  const {db, call, service, key, id, calls, waitForRound} = await workerFixture(t);
  const main = db.conversations[0];
  main.coordinatorMain = true;
  main.topicId = 'blue';
  main.messages.push(
    {id: 'topic-user', topicId: 'blue', role: 'user', content: '蓝鹊是我们的吉祥物', createdAt: '2026-02-01'},
    {id: 'topic-assistant', topicId: 'blue', role: 'assistant', content: '可以画一只冲浪的蓝鹊。', createdAt: '2026-02-02'},
  );
  const original = structuredClone(main.messages);
  const folderId = db.conversations.find(c => c.id === id)?.folderId;
  const saved = await call('/topic', 'POST', {folderId, mainId: main.id, topicId: 'blue', latestMessageId: 'topic-assistant'});
  assert.equal(calls.length, 0);
  const copyId = saved.conversation.id;
  const input = {operationId: 'qa_project_topic_follow_up_04', text: '给它加一个合适的帽子'};
  await service.direct(scope, copyId, input, key);
  await waitForRound(1, copyId);
  assert.match(calls[0].messages, /蓝鹊/);
  assert.doesNotMatch(calls[0].messages, /要修改的合同/);
  assert.deepEqual(main.messages.slice(0, original.length), original);
  assert.equal(main.messages.some(m => m.role === 'user' && m.content === input.text), false);
});

test('a first local execution names only its own project conversation and preserves the operation receipt', async t => {
  const {db, call} = await fixture(t);
  const {conversation} = await call('/chats', 'POST', {});
  const operation = 'qa_project_execution_01';
  const request = '请在电脑上\n整理十二月的报表';
  const local = (id: string, text: string) => saveExecutionInput(db, scope.workspaceId, scope.userId, conversation.id, id, text, '2026-02-01');
  assert.throws(() => saveExecutionInput(db, scope.workspaceId, teammate.userId, conversation.id, operation, request, '2026-02-01'));
  const firstId = local(operation, request);
  assert.equal(local(operation, request), firstId);
  local('qa_project_execution_02', '再生成一份摘要');
  const chat = db.conversations.find(c => c.id === conversation.id)!;
  assert.equal(chat.title, '请在电脑上 整理十二月的报表');
  assert.equal(chat.messages.length, 2);
  assert.equal(db.conversations[0].title, 'legacy');
});

for (const mode of ['legacy', 'adaptive'] as const) test(mode+': an explicit per-chat choice changes the next billed reply and keeps prior turns and defaults',async t=>{
  const {db,call,service,key,id,calls,waitForRound}=await workerFixture(t,mode);
  const source=db.conversations.find(c=>c.id===id)!;
  const choice={modelId:'alpha',expectedModelId:'beta',expectedProjectId:source.folderId};
  const endpoint='/chats/'+id+'/model';
  const first={operationId:'qa_project_switch_01',text:'请整理春季活动文案',expectedModelId:'beta'};
  await service.direct(scope,id,first,key);
  await call(endpoint,'PATCH',choice,409);
  await waitForRound(1);
  assert.equal(calls[0].model,'beta');
  const before=structuredClone(source.messages);
  const result=await call(endpoint,'PATCH',choice);
  assert.equal(result.conversation.modelId,'alpha');
  assert.deepEqual(source.messages,before);
  assert.equal(db.users[0].preferredModelId,'beta');
  assert.equal((await call('/chats','POST',{folderId:source.folderId})).conversation.modelId,'beta');
  assert.equal((await call()).conversations.find((c:Conversation)=>c.id===id).modelId,'alpha');
  assert.equal(db.modelUsageRecords.length,1);
  await call(endpoint,'PATCH',choice,409);
  // An already accepted request is recovered with its old identity, never bought twice.
  await service.direct(scope,id,first,key);
  assert.equal(calls.length,1);
  const next={operationId:'qa_project_switch_02',text:'把这段改成两句',expectedModelId:'beta'};
  await assert.rejects(service.direct(scope,id,next,key),/模型已变化/);
  assert.equal(calls.length,1);
  await service.direct(scope,id,{...next,expectedModelId:'alpha'},key);
  await waitForRound(2);
  assert.deepEqual(calls.map(c=>c.model),['beta','alpha']);
  assert.match(calls[1].messages,/青鸟/);
  assert.doesNotMatch(calls[1].messages,/要修改的合同|private-bob|private-wb/);
  assert.deepEqual(db.chatOperations?.filter(op=>op.conversationId===id&&op.workRun).map(op=>op.workRun!.modelId),['beta','alpha']);
  assert.deepEqual(db.modelUsageRecords.filter(r=>r.activity==='task_worker').map(r=>r.modelId),['beta','alpha']);
});

test('a project model choice cannot target another owner, a fixed route, hidden model, stale project, or active local work',async t=>{
  const {db,call,base}=await fixture(t);
  const choice={modelId:'beta',expectedModelId:'alpha',expectedProjectId:null};
  const path='/chats/legacy/model';
  assert.equal((await fetch(base+path,{method:'PATCH'})).status,428);
  for(const id of ['foreign','team'])await call('/chats/'+id+'/model','PATCH',choice,404);
  await call(path,'PATCH',choice,409);
  db.conversations[0].projectChat=true;
  for(const patch of [{coordinatorMain:true},{agentId:'a'},{archived:true},{executorProfileId:'special'}]){
    db.conversations[0]=chat('legacy',{...patch,projectChat:true});
    await call(path,'PATCH',choice,409);
    assert.equal((await call()).conversations[0].projectModelLock,'specialized');
  }
  db.conversations[0]=chat('legacy',{projectChat:true});
  db.models.push({...db.models[0],id:'image',kind:'image'},{...db.models[0],id:'off',enabled:false},{...db.models[0],id:'unconfigured',apiKey:' '});
  for(const modelId of ['image','off','unconfigured','missing',null,{}])await call(path,'PATCH',{...choice,modelId},409);
  await call(path,'PATCH',{...choice,expectedProjectId:'foreign'},409);
  db.executionTasks.push({...scope,conversationId:'legacy',provider:'codex',status:'running'} as ExecutionTask);
  await call(path,'PATCH',choice,409);
  assert.equal((await call()).conversations[0].projectModelLock,'busy');
  db.executionTasks=[];
  db.workspaceMembers[0].status='disabled';
  await call(path,'PATCH',choice,403);
  assert.ok(db.conversations.every(c=>!c.projectReplyModelId));
});

test('a selection changed after a direct send starts is rechecked before it can queue',async t=>{
  const {db,service,id,calls}=await workerFixture(t);
  const chat=db.conversations.find(c=>c.id===id)!;
  let checks=0;
  await assert.rejects(service.direct(scope,id,{operationId:'qa_project_switch_race',text:'为春季活动起两个标题',expectedModelId:'beta'},async()=>{
    if(++checks===2)chat.projectReplyModelId='alpha';
  }),/模型已变化/);
  assert.equal(calls.length,0);
  assert.equal(db.chatOperations?.length,0);
  assert.equal(chat.messages.length,0);
});

const feasibilityPrompt='如果要通过你完成AI短视频、短剧从策划到生成；以及从爆款采集到拆解，再到提炼出SKILL，并完成复刻；并在跑通后做成AI短剧、短视频工具实现自动化、AI化，这几个任务是否能够实现？';
test('a feasibility follow-up in an existing chat answers briefly without producing a deliverable or switching model',async t=>{
  const {service,key,id,db,calls,waitForRound}=await workerFixture(t,'adaptive');
  await service.direct(scope,id,{operationId:'project_warmup_question',text:'我应该如何使用你更好发挥你的作用？需要我提供你哪些信息？'},key);
  await waitForRound(1);
  const input={operationId:'project_feasibility_question',text:feasibilityPrompt};
  await service.direct(scope,id,input,key);
  const task=await waitForRound(2);
  assert.equal(calls.length,2);
  assert.equal(task.jobs[1].workflow?.steps[0].title,'回答可行性问题');
  const q=calls[1];
  assert.equal(q.model,'beta');assert.equal(q.tools,0);assert.equal(q.options?.textOnly,true);
  assert.equal(q.options?.maxOutputTokens,2400);assert.ok(!q.options?.longTextGeneration);
  assert.match(q.messages,/只回答可行性问题/);assert.match(q.messages,/青鸟/);assert.ok(q.messages.includes(feasibilityPrompt));
  assert.doesNotMatch(q.messages,/整理完整成果|形成可直接交付的完整正文|用户未限制篇幅时不擅自增加/);
  assert.equal(db.executionTasks?.length,0);
  await service.direct(scope,id,input,key);
  assert.equal(calls.length,2);
  await service.direct(scope,id,{operationId:'project_actual_delivery',text:'请直接写一份详细的制作方案。'},key);
  await waitForRound(3);
  assert.equal(calls[2].options?.longTextGeneration,true);assert.equal(calls[2].options?.maxOutputTokens,12000);
  assert.match(calls[2].messages,/形成可直接交付的完整正文/);
});
for(const legacy of [true,false])test('explicit reanswer after a confirmed '+(legacy?'old draft':'new question')+' deadline requires the exact failed receipt and zero charge',async t=>{
  const {service,key,id,db,calls,waitForRound}=await workerFixture(t,'adaptive',2,legacy);
  const failedCalls=legacy?2:1;
  await service.direct(scope,id,{operationId:'project_original_question',text:'请介绍有哪些创作方式'},key);
  await waitForRound(1);
  await service.direct(scope,id,{operationId:'project_timeout_question',text:feasibilityPrompt},key);
  const op=db.chatOperations!.filter(o=>o.conversationId===id&&o.workRun).at(-1)!;
  const job=op.workRun!;
  if(legacy){
    // Replay a pre-upgrade plan through the real worker and model checkpoints.
    const {createWorkflowRun}=await import('./taskWorkflow.js');
    job.feasibilityReply=undefined;
    job.workflow=createWorkflowRun({version:1,steps:[{id:'draft',kind:'model',title:'整理完整成果',required:true,historyCount:20,
      instruction:'依据完整任务目标、全部约束及前置真实资料，形成可直接交付的完整正文；不要把中间片段当成终稿。',inputs:[]}]},{...scope,operationId:op.id});
    job.workflowModels={draft:job.workflowModels!.answer};
  }
  await service.resume(scope,key);
  for(let n=0;n<800&&job.state!=='failed';n++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(job.state,'failed');assert.equal(calls.length,1+failedCalls);
  const detail=await service.task(scope,id);
  assert.equal(detail.recovery.kind,'retry',detail.recovery.message);
  assert.ok('question' in detail.recovery&&detail.recovery.question);assert.match(detail.recovery.message,/没有扣电力/);
  const bill=db.modelUsageRecords.find(r=>r.requestId===op.requestId)!;
  assert.equal(bill.status,'failed');assert.equal(bill.chargedMicros,0);
  await service.resume(scope,key);assert.equal(calls.length,1+failedCalls);
  for(const wrong of [teammate,otherWorkspace])await assert.rejects(service.retryLatest(wrong,id,op.id,[],key),{status:404});
  const blocked=async()=>{
    assert.notEqual((await service.task(scope,id)).recovery.kind,'retry');
    await assert.rejects(service.retryLatest(scope,id,op.id,[],key));
  };
  bill.status='needs_review';await blocked();bill.status='failed';
  const original=db.messages.find(m=>m.id===job.inputMessageId)!;
  original.content+='变更';await blocked();original.content=feasibilityPrompt;
  const cp=job.steps![0];cp.operation!.execution='unknown';await blocked();cp.operation!.execution='failed';
  assert.equal(calls.length,1+failedCalls);
  const before=structuredClone(job);
  await service.retryLatest(scope,id,op.id,[],key);
  await service.retryLatest(scope,id,op.id,[],key);
  const ready=await waitForRound(3);
  assert.equal(ready.jobs[2].workflow?.steps[0].title,'回答可行性问题');
  assert.equal(calls.length,2+failedCalls);assert.equal(calls[1+failedCalls].model,'beta');assert.equal(calls[1+failedCalls].tools,0);
  assert.equal(calls[1+failedCalls].options?.maxOutputTokens,2400);assert.ok(calls[1+failedCalls].messages.includes(feasibilityPrompt));
  assert.doesNotMatch(calls[1+failedCalls].messages,/等待模型回复超时|模型这次想得有点久/);
  assert.deepEqual(job,before);
  assert.equal(db.modelUsageRecords.filter(r=>r.requestId===op.requestId).length,failedCalls);
});
test('a newly asked feasibility question after a paused timeout cannot reactivate the previous goal',async t=>{
  const {service,key,id,db,calls,waitForRound}=await workerFixture(t,'adaptive',1);
  await service.direct(scope,id,{operationId:'project_timeout_original',text:'先写一本长篇小说'},key);
  const job=db.chatOperations!.at(-1)!.workRun!;
  await service.resume(scope,key);
  for(let n=0;n<300&&job.state!=='failed';n++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(job.state,'failed');
  await service.direct(scope,id,{operationId:'project_followup_second',text:feasibilityPrompt},key);
  const task=await waitForRound(2);
  assert.equal(task.jobs[1].workflow?.steps[0].title,'回答可行性问题');
  assert.equal(calls.length,2);assert.equal(calls[1].tools,0);
  assert.doesNotMatch(calls[1].messages,/先写一本长篇小说|只继续未完成部分/);
  assert.equal(job.state,'failed');
});

const wordPrompt='帮我整理成WORD 我需要给采购';
test('Word follow-ups must only ask for formatting, never drafting, writing or sending',()=>{
  for(const text of [wordPrompt,'请帮我把上面的清单转成 Word 文档','上一条回复导出为 DOCX','帮我整理成一份可编辑的ＷＯＲＤ，方便我发给同事。'])
    assert.equal(wordReplyRequested(text),true,text);
  for(const text of ['教我如何导出Word','不用Word','转成Word吗？','帮我写一份WORD','帮我整理成WORD 发给采购','整理成 Word 并给采购发邮件','整理成Word保存在D盘','导出word和excel','帮我整理成Word，补充采购价格','“导出Word”','原文：整理成Word'])
    assert.equal(wordReplyRequested(text),false,text);
});
async function wordFixture(t:TestContext,timeout=false){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'one-word-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const f=await workerFixture(t,'adaptive',timeout?2:0,false,dir);
  const {service,key,id,waitForRound,db}=f;
  await service.direct(scope,id,{operationId:'project_purchase_a01',text:'帮我整理采购清单和淘宝搜索链接'},key);
  await waitForRound(1);
  const chat=db.conversations.find(c=>c.id===id)!;
  const answer=chat.messages.at(-1)!;
  const record=db.messages.find(m=>m.id===answer.id)!;
  answer.content=record.content='# 采购清单\n\n|商品|型号|单价|链接|\n|---|---|---|---|\n|青鸟|A-12||[搜索](https://s.taobao.com/search?q=A12&size=20)|\n\n请向卖家确认准确型号。';
  const input={operationId:'project_word_followup',text:wordPrompt};
  return {...f,dir,input,chat,answer,record};
}
test('project follow-up exports the complete prior answer as a downloadable Word file without a new model charge',async t=>{
  const {service,key,id,db,calls,waitForRound,chat,answer,record,input,dir}=await wordFixture(t);
  for(const wrong of [otherWorkspace,teammate]){
    assert.equal(readWordReply(db,wrong,chat,answer.id),undefined);
    await assert.rejects(service.direct(wrong,id,input,key),{status:404});
  }
  const before=db.powerLedger.length;
  await service.direct(scope,id,input,key);
  await waitForRound(2);
  const op=db.chatOperations!.find(o=>o.operationId===input.operationId)!;
  assert.equal(op.workRun?.contract?.execution,'direct');
  assert.equal(op.workRun?.workflow,undefined);
  const reply=chat.messages.at(-1)!;
  assert.equal(reply.attachments?.length,1);assert.match(reply.content,/不消耗电力/);
  const saved=db.attachments.find(a=>a.id===reply.attachments![0].id)!;
  assert.equal(saved.workspaceId,scope.workspaceId);assert.equal(saved.userId,scope.userId);
  assert.equal(saved.messageId,reply.id);assert.equal(saved.conversationId,id);
  assert.equal(saved.status,'ready');assert.match(saved.originalName,/\.docx$/);
  const zip=await JSZip.loadAsync(await fs.readFile(saved.storagePath));
  const body=await zip.file('word/document.xml')!.async('string');
  assert.match(body,/<w:tbl>.*青鸟.*A-12.*搜索.*请向卖家确认准确型号。/s);
  assert.match(await zip.file('word/_rels/document.xml.rels')!.async('string'),/s.taobao.com.*A12&amp;size=20/);
  await service.direct(scope,id,input,key);
  assert.equal((await fs.readdir(dir)).length,1);assert.equal(answer.content,record.content);
  assert.equal(calls.length,1);assert.equal(db.modelUsageRecords.length,1);assert.equal(db.powerLedger.length,before);
});
test('Word conversion fails closed on changed, missing, partial or foreign originals before enqueue and save',async t=>{
  const {service,key,id,db,calls,record,answer,input,dir}=await wordFixture(t);
  for(const change of [{userId:teammate.userId},{workspaceId:otherWorkspace.workspaceId},{finishReason:'length' as const},{content:'错误内容'}]){
    const prior={...record};
    Object.assign(record,change);
    await assert.rejects(service.direct(scope,id,input,key),/没有找到可直接导出/);
    Object.assign(record,prior);
  }
  await service.direct(scope,id,input,key);
  record.content=answer.content='changed';
  await service.resume(scope,key);
  const op=db.chatOperations!.find(o=>o.operationId===input.operationId)!;
  for(let n=0;n<300&&op.workRun?.state!=='failed';n++)await new Promise(r=>setTimeout(r,10));
  assert.equal(op.workRun?.state,'failed');assert.equal((await fs.readdir(dir)).length,0);assert.equal(calls.length,1);
  assert.equal((await service.task(scope,id)).recovery.kind,'support');
  await assert.rejects(service.retryLatest(scope,id,op.id,[],key));
});
test('a legacy timed-out Word draft can export the previous answer once only on explicit request',async t=>{
  const {service,key,id,db,calls,chat,input,dir,waitForRound}=await wordFixture(t,true);
  // Exercise the old single-draft workflow through its actual failed checkpoint.
  await service.direct(scope,id,{...input,text:'整理成 Word，扩写两段'},key);
  const op=db.chatOperations!.find(o=>o.operationId===input.operationId)!,job=op.workRun!;
  const msg=chat.messages.at(-1)!;
  msg.content=db.messages.find(m=>m.id===msg.id)!.content=job.instruction=wordPrompt;
  job.inputSource!.contentDigest=taskInputContentDigest(wordPrompt);
  await service.resume(scope,key);
  for(let n=0;n<400&&job.state!=='failed';n++)await new Promise(r=>setTimeout(r,10));
  assert.equal(job.state,'failed');assert.equal(calls.length,2);
  const detail=await service.task(scope,id);
  assert.ok('word' in detail.recovery&&detail.recovery.word,detail.recovery.message);
  const before=structuredClone(job);
  for(const wrong of [otherWorkspace,teammate])await assert.rejects(service.retryLatest(wrong,id,op.id,[],key),{status:404});
  const bill=db.modelUsageRecords.find(r=>r.requestId===op.requestId)!;
  bill.reservedMicros=100;
  await assert.rejects(service.retryLatest(scope,id,op.id,[],key));
  bill.reservedMicros=0;
  await service.resume(scope,key);assert.equal((await fs.readdir(dir)).length,0);
  await service.retryLatest(scope,id,op.id,[],key);
  await service.retryLatest(scope,id,op.id,[],key);
  await waitForRound(3);
  assert.equal(chat.messages.at(-1)?.attachments?.length,1);
  assert.equal((await fs.readdir(dir)).length,1);
  assert.deepEqual(job,before);assert.equal(calls.length,2);assert.equal(db.modelUsageRecords.length,2);
});
test('a specific historic reply can still be downloaded after subsequent turns, with no new task and a fresh proof',async t=>{
  const {service,key,id,db,calls,answer,record,waitForRound}=await wordFixture(t);
  await service.direct(scope,id,{operationId:'project_another_round',text:'介绍这个品牌'},key);
  const detail=await waitForRound(2);
  assert.equal(detail.jobs[0].canExportWord,true);
  const count=db.chatOperations!.length;
  for(const wrong of [otherWorkspace,teammate])await assert.rejects(service.downloadWord(wrong,id,answer.id!,key),{status:404});
  await assert.rejects(service.downloadWord(scope,id,'other-message',key),{status:404});
  await assert.rejects(service.downloadWord(scope,id,detail.jobs[0].inputMessageId,key),{status:404});
  await assert.rejects(service.downloadWord(scope,id,answer.id!,async()=>{throw Error('Key disconnected');}),/Key disconnected/);
  const file=await service.downloadWord(scope,id,answer.id!,key);
  const content=await (await JSZip.loadAsync(file.bytes)).file('word/document.xml')!.async('string');
  assert.match(content,/采购清单/);assert.doesNotMatch(content,/合成回复中的暗号/);
  await assert.rejects(service.downloadWord(scope,id,answer.id!,async()=>{answer.content=record.content='变更';}),{status:409});
  assert.equal(calls.length,2);assert.equal(db.chatOperations!.length,count);assert.equal(db.attachments.length,0);
});

test('Word download endpoint is Key protected, never trusts query account fields and serves only private DOCX bytes',async t=>{
  const {id,db,answer,key}=await wordFixture(t);
  const app=express();
  const auth:express.RequestHandler=(req,res,next)=>{
    if(!req.headers['x-fixture-key']){res.sendStatus(428);return;}
    req.user=db.users[Number(req.headers['x-fixture-bob']??0)];
    req.workspaceId=String(req.headers['x-fixture-space']??scope.workspaceId);
    next();
  };
  installCoordinatorRoutes(app,[auth],[auth],{read:async()=>db,mutate:async fn=>fn(db)},key,
    {recallWithDiagnostics:async()=>{throw new Error('no knowledge retrieval');}});
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const url='http://127.0.0.1:'+(server.address() as {port:number}).port+'/api/coordinator/tasks/'+id+'/messages/'+answer.id+'/word?userId=alice&workspaceId=wa';
  const headers={'x-fixture-key':'1'};
  assert.equal((await fetch(url)).status,428);
  const foreignHeaders:Record<string,string>[]=[{'x-fixture-bob':'1'},{'x-fixture-space':'wb'}];
  for(const denied of foreignHeaders){
    const res=await fetch(url,{headers:{...headers,...denied}});
    assert.equal(res.status,404);
    assert.doesNotMatch(await res.text(),/青鸟|采购清单/);
  }
  const res=await fetch(url,{headers});assert.equal(res.status,200);
  assert.equal(res.headers.get('cache-control'),'no-store');
  assert.match(res.headers.get('content-disposition')!,/^attachment;.*\.docx$/);
  assert.equal(res.headers.get('content-type'),'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  const zip=await JSZip.loadAsync(await res.arrayBuffer());assert.match(await zip.file('word/document.xml')!.async('string'),/青鸟/);
});

test('only a fully mapped assistant branch folds, and no foreign origin can hide an ordinary project chat',async t=>{
  const {db,call}=await fixture(t);
  const branch=db.conversations[0];
  branch.projectChat=true;
  branch.delegatedFrom={conversationId:'main',messageId:'request',topicId:''};
  const main=chat('main',{coordinatorMain:true,messages:[{role:'user',content:'做合同',createdAt:'2026-01-01',id:'request'}]});
  db.conversations.push(main);
  const workRun={state:'completed',inputMessageId:'u',originMessageId:'request',originConversationId:'main'};
  db.chatOperations!.push({...scope,id:'op',operationId:'dispatch',conversationId:'legacy',workRun} as NonNullable<Database['chatOperations']>[number]);
  const folded=async (query='')=>(await call(query)).conversations.find((c:Conversation)=>c.id==='legacy').inAssistant;
  assert.equal(await folded(),true);
  assert.equal(await folded('?messages=1'),true);
  main.workspaceId='wb';
  assert.equal(await folded(),undefined);
  main.workspaceId='wa';
  db.chatOperations![0].userId='bob';
  assert.equal(await folded(),undefined);
  db.chatOperations![0].userId='alice';
  branch.topicId='other';
  assert.equal(await folded(),undefined);
  branch.topicId=undefined;
  branch.folderId='moved';
  assert.equal(await folded(),undefined);
  branch.folderId=undefined;
  branch.messages.push({id:'independent',role:'user',content:'另一个问题',createdAt:'2026-01-02'});
  assert.equal(await folded('?messages=1'),undefined);
});

async function timedOutAttachments(t:TestContext) {
  const f=await workerFixture(t,'adaptive',1);
  const {db,id,key,service}=f;
  const attachmentIds=['file_input_one','file_input_two','file_input_three'];
  db.attachments.push(...attachmentIds.map((file,i)=>({...scope,id:file,status:'ready' as const,createdAt:'2026-12-31',
    originalName:file+'.txt',kind:'text' as const,mimeType:'text/plain',storagePath:'unused',size:20,extractedText:'ORIGINAL_FILE_'+i})));
  await service.direct(scope,id,{operationId:'attachment_timeout_first_submission',text:'请对比三份材料，给出文字结论。',attachmentIds},key);
  const op=db.chatOperations!.find(row=>row.conversationId===id&&row.workRun)!;
  await service.resume(scope,key);
  for(let i=0;i<300&&op.workRun!.state!=='failed';i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(op.workRun!.state,'failed');
  assert.equal(op.failure?.code,'model_timeout');
  assert.equal(f.calls.length,1);
  return {...f,op,files:db.attachments,task:db.conversations.find(c=>c.id===id)!,attachmentIds};
}

test('a verified three-file timeout permits one explicit new text generation, without re-upload, rerouting or replay',async t=>{
  const {service,id,db,key,op,task,attachmentIds,calls,waitForRound}=await timedOutAttachments(t);
  const detail=await service.task(scope,id);
  assert.equal(detail.recovery.kind,'retry',detail.recovery.message);
  assert.ok('attachment' in detail.recovery&&detail.recovery.attachment&&detail.recovery.modelTimeout);
  assert.equal(detail.recovery.requestId,op.requestId);
  assert.match(detail.recovery.message,/未扣电力/);
  assert.equal(db.modelUsageRecords[0].chargedMicros,0);
  await service.resume(scope,key);
  assert.equal(calls.length,1);
  for(const other of [teammate,otherWorkspace])await assert.rejects(service.retryLatest(other,id,op.id,[],key),{status:404});
  await assert.rejects(service.retryLatest(scope,id,op.id,[],async()=>{throw Error('offline');}),/offline/);
  const first=structuredClone(op.workRun),oldMessages=structuredClone(task.messages);
  await service.retryLatest(scope,id,op.id,[],key);
  await service.retryLatest(scope,id,op.id,[],key);
  await waitForRound(2);
  assert.deepEqual(op.workRun,first);
  assert.deepEqual(task.messages.slice(0,2),oldMessages);
  assert.equal(calls.length,2);
  assert.equal(calls[1].model,calls[0].model);assert.equal(calls[1].tools,0);
  assert.equal(calls[1].options?.longTextGeneration,true);
  for(let i=0;i<3;i++)assert.equal(calls[1].messages.split('ORIGINAL_FILE_'+i).length,2);
  assert.doesNotMatch(calls[1].messages,/生成回复时超时|内部问题/);
  assert.equal(db.attachments.length,3);assert.deepEqual(task.messages.at(-2)?.attachments?.map(a=>a.id),attachmentIds);
  assert.equal(db.modelUsageRecords.length,2);assert.equal(db.modelUsageRecords[1].status,'success');
  assert.notEqual(db.modelUsageRecords[1].requestId,op.requestId);
});

test('both the recovery card and the retry endpoint reject stale, unverified or charged attachment attempts',async t=>{
  const {service,id,db,key,op,files,task,calls}=await timedOutAttachments(t);
  const job=op.workRun!,bill=db.modelUsageRecords[0];
  const blocked=async()=>{
    const view=await service.task(scope,id);
    assert.ok(!('attachment' in view.recovery&&view.recovery.attachment));
    await assert.rejects(service.retryLatest(scope,id,op.id,[],key));
    assert.equal(calls.length,1);
  };
  bill.status='needs_review';await blocked();bill.status='failed';
  bill.chargedMicros=300;await blocked();bill.chargedMicros=0;
  bill.reservedMicros=1;await blocked();bill.reservedMicros=0;
  files[0].workspaceId='wb';await blocked();files[0].workspaceId=scope.workspaceId;
  files[1].userId='bob';await blocked();files[1].userId=scope.userId;
  files[1].conversationId='another';await blocked();files[1].conversationId=id;
  files[2].status='failed';await blocked();files[2].status='ready';
  const row=db.messages.find(m=>m.id===job.inputMessageId)!;
  row.content+='changed';await blocked();row.content=job.instruction;
  const saved=task.projectReplyModelId; task.projectReplyModelId='alpha';await blocked();task.projectReplyModelId=saved;
  job.steps![0].operation!.execution='unknown';await blocked();job.steps![0].operation!.execution='failed';
  task.workPauseReason='user_stopped';await blocked();task.workPauseReason='failed';
  task.messages.push({role:'assistant',content:'late result',createdAt:'now'});await blocked();task.messages.pop();
  assert.equal(db.chatOperations!.filter(o=>o.workRun).length,1);
  assert.equal((await service.task(scope,id)).recovery.kind,'retry');
});
