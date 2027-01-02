import express, { type Express, type RequestHandler } from 'express';
import type { Store } from './db.js';
import type { OneKeyPresence } from './oneKeyPresence.js';
import { folderProjectName } from './projectFolder.js';
import type { Conversation, ConversationFolder, Database, Message } from './types.js';
import { asyncRoute } from './middleware.js';
import { featureMember, type FeatureScope } from './featureRuns.js';
import { FeatureConfigError } from './officialFeatures.js';
import { availableChatModel, projectReplyModel, selectedChatModel } from './chatModelPreference.js';
import { uid } from './security.js';
import { projectTeaser as teaser } from './projectChatTitle.js';
import { executionDeliveryPending } from './executionService.js';
import { conversationRunRoots } from './conversationTurns.js';
import { assertConversationIdle, setConversationArchive } from './taskActivity.js';

function owns(scope: FeatureScope, item: FeatureScope) {
  return scope.workspaceId === item.workspaceId && scope.userId === item.userId;
}

function nameOf(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || Array.from(value.trim()).length > 48)
    throw new FeatureConfigError('请输入 1 到 48 个字的名称。');
  return value.trim();
}

function projectOf(db: Database, scope: FeatureScope, id: unknown) {
  const folder = db.conversationFolders.find(f => owns(scope, f) && f.id === id);
  if (!folder) throw new FeatureConfigError('找不到这个项目，请刷新后再试。', 404);
  return folder;
}

function conversationOf(db: Database, scope: FeatureScope, id: unknown) {
  const conversation = db.conversations.find(c => owns(scope, c) && c.id === id);
  if (!conversation) throw new FeatureConfigError('找不到这段对话，请刷新后再试。', 404);
  return conversation;
}

function publicProject(folder: ConversationFolder) {
  return {id: folder.id, name: folder.name, createdAt: folder.createdAt, pinned: !!folder.pinned};
}

function createProject(db: Database, scope: FeatureScope, name: string) {
  const project = { id: uid('fld'), ...scope, name, createdAt: new Date().toISOString() };
  db.conversationFolders.push(project);
  return project;
}

function visible(message: Message) {
  return message.kind !== 'topic' && (message.role === 'user' || message.role === 'assistant' && !message.id?.startsWith('report_'));
}

function topicText(message: Message) {
  return visible(message) && !message.rejectedSubmission && !!message.content.trim();
}

// Deliberately omit routing, tool payloads, attachments, paths and model details.
// Re-opening a conversation uses its existing independently authorized endpoint.
function metadata(chat: Conversation, messages = chat.messages) {
  const first = messages.find(m => visible(m) && m.role === 'user');
  let last: Message | undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user' && visible(messages[i])) { last = messages[i]; break; }
  }
  const deriveTitle = chat.coordinatorMain || chat.projectChat && chat.projectSubmissionTitle === undefined && chat.title === '新对话';
  const title = deriveTitle && first?.content ? teaser(first.content) || chat.title : chat.title;
  return {
    id: chat.id, title, modelId: projectReplyModel(chat), createdAt: chat.createdAt, updatedAt: chat.updatedAt,
    archived: !!chat.archived, folderId: chat.folderId, projectChat: chat.projectChat,
    ...(chat.agentId||chat.executorProfileId&&chat.executorProfileId!=='general'?{dedicatedChat:true}:{}),
    coordinatorMain: chat.coordinatorMain, lastUserAt: last?.createdAt, sourceTopic: chat.sourceTopic,
    ...(chat.coordinatorMain ? {topicId: chat.topicId ?? '', latestMessageId: messages.filter(topicText).at(-1)?.id} : {}),
    messages: [] as Pick<Message, 'id' | 'role' | 'content' | 'createdAt'>[],
  };
}

function sessionRows(chat: Conversation, includeMessages: boolean) {
  if (!includeMessages) {
    const current = chat.coordinatorMain ? chat.messages.filter(m => (m.topicId ?? '') === (chat.topicId ?? '')) : chat.messages;
    return [metadata(chat, current)];
  }
  const groups = new Map<string, Message[]>();
  for (const message of chat.messages) {
    if (!visible(message)) continue;
    const key = chat.coordinatorMain ? message.topicId ?? '' : '';
    const list = groups.get(key) ?? [];
    list.push(message);
    groups.set(key, list);
  }
  const current = chat.coordinatorMain ? chat.topicId ?? '' : '';
  if (!groups.has(current)) groups.set(current, []);
  return [...groups].map(([topic, messages]) => {
    const info = metadata(chat, messages);
    return {
      ...info,
      ...(topic !== current ? {
        id: chat.id + ':' + (topic || 'initial'), mainId: chat.id, pastTopic: true, topicId: topic,
        updatedAt: messages.at(-1)!.createdAt, createdAt: messages[0].createdAt,
      } : {}),
      messages: messages.map(({id, role, content, createdAt}) => ({id, role, content, createdAt})),
    };
  });
}

// Compute once per directory page. A finished local task does not pin later
// ordinary replies, and this picker can never alter the local task itself.
function modelLocks(db:Database,scope:FeatureScope) {
  const busy=new Set<string>(),specialized=new Set<string>();
  const images=new Set(db.models.filter(m=>m.kind==='image').map(m=>m.id));
  for(const run of db.executionTasks){
    if(owns(scope,run)&&(['running','selecting_target','queued'].includes(run.status)||executionDeliveryPending(run)))
      busy.add(run.conversationId);
  }
  for(const op of db.chatOperations??[]){
    if(!op.conversationId||!owns(scope,op))continue;
    const job=op.workRun;
    if(op.status==='pending'||job&&['queued','running','prepared'].includes(job.state))busy.add(op.conversationId);
    if(!job)continue;
    if(job.kind==='image'||job.skills?.length||job.notionTarget||job.onboardingPractice||job.directVisual)
      specialized.add(op.conversationId);
    else specialized.delete(op.conversationId);
  }
  return (chat:Conversation)=>{
    if(!chat.projectChat||chat.coordinatorMain||chat.archived||chat.agentId||chat.notionDocument||
      chat.executorProfileId&&chat.executorProfileId!=='general'||images.has(chat.modelId)||specialized.has(chat.id))return 'specialized';
    if(busy.has(chat.id))return 'busy';
  };
}

function boundToLocalWork(task:Database['executionTasks'][number]){
  return !!(task.providerThreadId || task.projectId || task.targetName || task.status === 'completed');
}

// Fold only new, wholly delegated branches. A missing source, a separate
// user message, moving to a folder or archiving keeps the conversation visible.
function foldedBranches(db:Database,scope:FeatureScope,page:Conversation[]){
  const candidates=new Map(page.filter(c=>c.delegatedFrom&&!c.folderId&&!c.archived&&!c.coordinatorMain&&!c.sourceTopic).map(c=>[c.id,c]));
  const folded=new Set<string>();
  if(!candidates.size)return folded;
  const origins=new Map<string,Map<string|undefined,string>>();
  for(const c of db.conversations)if(owns(scope,c)&&c.coordinatorMain&&!c.archived){
    origins.set(c.id,new Map(c.messages.filter(m=>m.role==='user'&&!m.kind&&m.id).map(m=>[m.id,m.topicId??''])));
  }
  const roots=conversationRunRoots(db,scope,new Set(candidates.keys()));
  const mapped=new Map<string,Set<string>>();
  for(const op of db.chatOperations??[]){
    const chat=op.conversationId?candidates.get(op.conversationId):undefined;
    const run=op.workRun,source=chat?.delegatedFrom,origin=roots.get(op.id)?.workRun;
    if(!chat||!source||!run||!owns(scope,op)||!run.inputMessageId||!origin?.originMessageId||
      origin.originConversationId!==source.conversationId||source.topicId!==(chat.topicId??'')||
      origins.get(source.conversationId)?.get(origin.originMessageId)!==source.topicId)continue;
    const ids=mapped.get(chat.id)??new Set<string>();
    ids.add(run.inputMessageId);
    mapped.set(chat.id,ids);
    if(origin.originMessageId===source.messageId)folded.add(chat.id);
  }
  for(const id of folded){
    const inputs=candidates.get(id)!.messages.filter(m=>m.role==='user');
    if(!inputs.length||inputs.some(m=>!m.id||!mapped.get(id)?.has(m.id)))folded.delete(id);
  }
  return folded;
}

function listProjects(db: Database, scope: FeatureScope, includeMessages: boolean, cursor: unknown) {
  featureMember(db, scope);
  const projects = db.conversationFolders.filter(f => owns(scope, f)).map(publicProject);
  const folderIds = new Set(projects.map(p => p.id));
  const codexIds = new Set<string>(), boundIds = new Set<string>();
  for(const task of db.executionTasks){
    if(!owns(scope,task))continue;
    if(task.provider==='codex')codexIds.add(task.conversationId);
    if(boundToLocalWork(task))boundIds.add(task.conversationId);
  }
  // Page by immutable conversation ID. A background completion changing updatedAt
  // must not make the same chat appear on two pages or disappear between them.
  if (cursor !== undefined && (!includeMessages || typeof cursor !== 'string' || !cursor || cursor.length > 256))
    throw new FeatureConfigError('会话列表已更新，请重新打开。');
  const owned = db.conversations.filter(c => owns(scope, c) && (cursor === undefined || c.id > cursor));
  if (includeMessages) owned.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  else owned.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const page = includeMessages ? owned.slice(0, 40) : owned;
  const modelLock=modelLocks(db,scope);
  const folded=foldedBranches(db,scope,page);
  const conversations = page.flatMap(chat => sessionRows(chat, includeMessages).map(row => ({
    ...row,
    ...(folded.has(chat.id)?{inAssistant:true}:{}),
    ...(chat.projectChat?{projectModelLock:modelLock(chat)}:{}),
    folderId: row.folderId && folderIds.has(row.folderId) ? row.folderId : undefined,
    codex: codexIds.has(chat.id),
    ...(boundIds.has(chat.id)?{localMoveLocked:true}:{}),
  })));
  return {projects, conversations, nextCursor: owned.length > page.length ? page.at(-1)?.id : undefined};
}

export function checkLocalProjectChange(db: Database, chat: Conversation, moving: boolean) {
  const runs = db.executionTasks.filter(t => owns(chat, t) && t.conversationId === chat.id);
  if (runs.some(t => ['running', 'selecting_target', 'queued'].includes(t.status)))
    throw new FeatureConfigError('这段对话还有本机任务在运行。请先停止或等它完成。', 409);
  if (runs.some(executionDeliveryPending))
    throw new FeatureConfigError('这段对话的本机结果还在核对。请等原任务的执行记录确认后再操作。', 409);
  if (!moving) return;
  if (chat.coordinatorMain)
    throw new FeatureConfigError('请在会话管理器里选取助理对话中的内容，在项目中接着聊。', 409);
  if (runs.some(boundToLocalWork))
    throw new FeatureConfigError('这段对话已绑定本机工作目录。请在会话管理器选取内容，另开对话以保留原有的续接权限。', 409);
  if (db.chatOperations?.some(o => owns(chat, o) && o.conversationId === chat.id
    && (o.status === 'pending' || o.workRun && ['queued', 'running', 'prepared'].includes(o.workRun.state))))
    throw new FeatureConfigError('这段对话还有工作在进行中，请完成后再移动。', 409);
}

// Also shared by the legacy conversation PATCH route. Validate before writing:
// a stale or foreign folder must never degrade to an unscoped local directory.
export function moveProjectChat(db: Database, scope: FeatureScope, chat: Conversation, folderId: unknown) {
  featureMember(db, scope);
  if (!owns(scope, chat)) throw new FeatureConfigError('找不到这段对话。', 404);
  const id = folderId === null ? undefined : projectOf(db, scope, folderId).id;
  if (chat.folderId !== id) {
    checkLocalProjectChange(db, chat, true);
    chat.folderId = id;
    chat.projectChat = true;
  }
}

function editChat(db: Database, scope: FeatureScope, chat: Conversation, input: Record<string, unknown>) {
  if (chat.coordinatorMain || chat.archived)
    throw new FeatureConfigError('这段对话不能在这里修改，请在会话管理器中查看。', 409);
  const {title, archived, folderId, expected} = input;
  // Legacy clients submit only folderId. The new actions must be bound to
  // the exact row the user saw when opening its action sheet.
  if (title !== undefined || archived !== undefined || expected !== undefined) {
    if (Object.keys(input).some(key => !['title','archived','folderId','expected'].includes(key)) ||
        [title, archived, folderId].filter(v => v !== undefined).length !== 1)
      throw new FeatureConfigError('请每次只修改一项。');
    const prior = expected as Record<string, unknown> | undefined;
    if (!prior || prior.title !== metadata(chat).title || prior.updatedAt !== chat.updatedAt ||
        prior.folderId !== (chat.folderId ?? null))
      throw new FeatureConfigError('对话已更新，请关闭窗口后重新选择。', 409);
  }
  if (title !== undefined) {
    const name = nameOf(title);
    if (/[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(name))
      throw new FeatureConfigError('请输入单行对话名称。');
    assertConversationIdle(db, chat, '重命名');
    chat.projectSubmissionTitle ??= chat.projectAutoTitle ? '新对话' : chat.title;
    chat.title = name;
  } else if (archived !== undefined) {
    if (archived !== true) throw new FeatureConfigError('请从「已归档」中恢复对话。');
    setConversationArchive(db, chat, true);
  } else {
    if (expected !== undefined) assertConversationIdle(db, chat, '移动');
    moveProjectChat(db, scope, chat, folderId);
  }
  chat.updatedAt = new Date().toISOString();
  return {conversation: metadata(chat)};
}

function projectModel(db: Database, scope: FeatureScope) {
  const chatModels = db.models.filter(m => m.kind === 'chat' && m.enabled && m.apiKey?.trim());
  const model = selectedChatModel(db, scope.userId) ?? chatModels.find(m => m.isDefault) ?? chatModels[0];
  if (!model) throw new FeatureConfigError('暂时没有可用的对话模型，请联系管理员。', 409);
  return model;
}

function createChat(db: Database, scope: FeatureScope, input: Record<string, unknown>) {
  featureMember(db, scope);
  if (input.legacyId !== undefined && input.folderId !== undefined)
    throw new FeatureConfigError('请选择一个项目。');
  const title = input.title === undefined ? '新对话' : nameOf(input.title);
  const model = projectModel(db, scope);
  let project: ConversationFolder | undefined;
  if (input.legacyId !== undefined) {
    const previous = conversationOf(db, scope, input.legacyId);
    if (previous.projectChat || previous.coordinatorMain || previous.folderId || previous.archived)
      throw new FeatureConfigError('历史项目已改变，请刷新后选择。', 409);
    checkLocalProjectChange(db, previous, true);
    project = createProject(db, scope, teaser(previous.title, 48) || '历史项目');
    previous.folderId = project.id;
    previous.projectChat = true;
  } else if (input.folderId !== undefined) {
    project = projectOf(db, scope, input.folderId);
  }
  const timestamp = new Date().toISOString();
  const chat: Conversation = {
    id: uid('cnv'), ...scope, modelId: model.id, folderId: project?.id, projectChat: true,
    archived: false, title, messages: [], createdAt: timestamp, updatedAt: timestamp,
  };
  db.conversations.push(chat);
  return {conversation: metadata(chat), project: project && publicProject(project)};
}

// The source remains the assistant's canonical conversation. Copy only text
// from the exact visible topic selected by its owner, never client-supplied
// messages, model context, tool receipts, credits, or attachment grants.
function copyCurrentTopic(db: Database, scope: FeatureScope, input: Record<string, unknown>) {
  featureMember(db, scope);
  const project = projectOf(db, scope, input.folderId);
  const main = conversationOf(db, scope, input.mainId);
  if (!main.coordinatorMain || main.archived) throw new FeatureConfigError('找不到当前助理对话。', 404);
  const topicId = main.topicId ?? '';
  const messages = main.messages.filter(m => (m.topicId ?? '') === topicId && topicText(m));
  const latestMessageId = messages.at(-1)?.id;
  if (!latestMessageId || topicId !== input.topicId || latestMessageId !== input.latestMessageId)
    throw new FeatureConfigError('助理对话已变化。请刷新后再确认要加入的内容。', 409);
  const existing = db.conversations.find(c => owns(scope, c) && c.folderId === project.id
    && c.sourceTopic?.mainId === main.id && c.sourceTopic.topicId === topicId && c.sourceTopic.latestMessageId === latestMessageId);
  if (existing) {
    if (existing.archived) throw new FeatureConfigError('这段对话已归档，请先从会话管理器恢复。', 409);
    return {conversation: metadata(existing), project: publicProject(project), reused: true};
  }
  const timestamp = new Date().toISOString();
  const copy: Conversation = {
    ...scope, id: uid('cnv'), modelId: projectModel(db, scope).id, folderId: project.id,
    projectChat: true, archived: false, createdAt: timestamp, updatedAt: timestamp,
    title: teaser(messages.find(m => m.role === 'user')?.content ?? '') || '助理对话',
    sourceTopic: {mainId: main.id, topicId, latestMessageId},
    messages: messages.map(({role, content, createdAt}) => ({id: uid('msg'), role, content, createdAt})),
  };
  db.conversations.push(copy);
  for (const m of copy.messages)
    db.messages.push({...scope, ...m, id: m.id!, conversationId: copy.id});
  return {conversation: metadata(copy), project: publicProject(project), reused: false};
}

export function installProjectRoutes(app: Express, keyAuth: readonly RequestHandler[], store: Store,
  presence?: Pick<OneKeyPresence, 'createProjectFromFolder'>) {
  const router = express.Router();
  const scope = (req: express.Request) => ({workspaceId: req.workspaceId!, userId: req.user!.id});
  router.use(...keyAuth);
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });

  router.get('/', asyncRoute(async (req, res) =>
    res.json(listProjects(await store.read(), scope(req), req.query.messages === '1', req.query.cursor))));
  router.post('/from-folder', asyncRoute(async (req, res) => {
    if (!presence || !req.oneKeyDeviceId || !req.oneKeyInstallationId)
      throw new FeatureConfigError('请从原来的 ONE Key 打开 ONE，再选择文件夹。', 428);
    if (Object.keys(req.query).length) throw new FeatureConfigError('请在电脑上选择文件夹。');
    const name = folderProjectName(req.body);
    if (res.destroyed) return;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    res.once('close', cancel);
    try {
      const project = await presence.createProjectFromFolder({
        ...scope(req), deviceId:req.oneKeyDeviceId, installationId:req.oneKeyInstallationId
      }, name, controller.signal);
      res.json({project: publicProject(project)});
    } finally {
      res.off('close', cancel);
    }
  }));
  router.post('/', asyncRoute(async (req, res) =>
    res.json(await store.mutate(db => {
      const owner = scope(req);
      featureMember(db, owner);
      return {project: publicProject(createProject(db, owner, nameOf(req.body?.name)))};
    }))));
  router.patch('/:id', asyncRoute(async (req, res) =>
    res.json(await store.mutate(db => {
      const owner = scope(req);
      featureMember(db, owner);
      const project = projectOf(db, owner, req.params.id);
      const {name, pinned} = req.body ?? {};
      if (name === undefined && pinned === undefined || pinned !== undefined && typeof pinned !== 'boolean')
        throw new FeatureConfigError('请选择要修改的项目名称或置顶状态。');
      if (name !== undefined) project.name = nameOf(name);
      if (pinned !== undefined) project.pinned = pinned;
      return {project: publicProject(project)};
    }))));
  router.post('/topic', asyncRoute(async (req, res) =>
    res.json(await store.mutate(db => copyCurrentTopic(db, scope(req), req.body ?? {})))));
  router.post('/chats', asyncRoute(async (req, res) =>
    res.json(await store.mutate(db => createChat(db, scope(req), req.body ?? {})))));
  router.patch('/chats/:id/model',asyncRoute(async(req,res)=>
    res.json(await store.mutate(db=>{
      const owner=scope(req);
      featureMember(db,owner);
      const chat=conversationOf(db,owner,req.params.id);
      const {modelId,expectedModelId,expectedProjectId}=req.body??{};
      if((chat.folderId??null)!==expectedProjectId||projectReplyModel(chat)!==expectedModelId)
        throw new FeatureConfigError('对话的项目或模型已变化，请核对后再选择。',409);
      if(chat.folderId)projectOf(db,owner,chat.folderId);
      const lock=modelLocks(db,owner)(chat);
      if(lock==='busy')throw new FeatureConfigError('这段对话还有操作在处理，请等结果确认后再切换。',409);
      if(lock)throw new FeatureConfigError('这段对话有专用设置。可新建普通对话选择模型。',409);
      if(typeof modelId!=='string'||!availableChatModel(db,modelId))
        throw new FeatureConfigError('所选模型暂不可用，请重新选择。',409);
      chat.projectReplyModelId=modelId;
      return {conversation:metadata(chat)};
    }))));
  router.patch('/chats/:id', asyncRoute(async (req, res) =>
    res.json(await store.mutate(db => {
      const owner = scope(req);
      featureMember(db, owner);
      const chat = conversationOf(db, owner, req.params.id);
      return editChat(db, owner, chat, req.body ?? {});
    }))));
  app.use('/api/projects', router);
}
