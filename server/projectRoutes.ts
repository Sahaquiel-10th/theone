import express, { type Express, type RequestHandler } from 'express';
import type { Store } from './db.js';
import type { OneKeyPresence } from './oneKeyPresence.js';
import { folderProjectName } from './projectFolder.js';
import type { Conversation, ConversationFolder, Database, Message } from './types.js';
import { asyncRoute } from './middleware.js';
import { featureMember, type FeatureScope } from './featureRuns.js';
import { FeatureConfigError } from './officialFeatures.js';
import { selectedChatModel } from './chatModelPreference.js';
import { uid } from './security.js';
import { projectTeaser as teaser } from './projectChatTitle.js';
import { executionDeliveryPending } from './executionService.js';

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
  const deriveTitle = chat.coordinatorMain || chat.projectChat && chat.title === '新对话';
  const title = deriveTitle && first?.content ? teaser(first.content) || chat.title : chat.title;
  return {
    id: chat.id, title, modelId: chat.modelId, createdAt: chat.createdAt, updatedAt: chat.updatedAt,
    archived: !!chat.archived, folderId: chat.folderId, projectChat: chat.projectChat,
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

function listProjects(db: Database, scope: FeatureScope, includeMessages: boolean, cursor: unknown) {
  featureMember(db, scope);
  const projects = db.conversationFolders.filter(f => owns(scope, f)).map(publicProject);
  const folderIds = new Set(projects.map(p => p.id));
  const codexIds = new Set(db.executionTasks.filter(t => owns(scope, t) && t.provider === 'codex').map(t => t.conversationId));
  // Page by immutable conversation ID. A background completion changing updatedAt
  // must not make the same chat appear on two pages or disappear between them.
  if (cursor !== undefined && (!includeMessages || typeof cursor !== 'string' || !cursor || cursor.length > 256))
    throw new FeatureConfigError('会话列表已更新，请重新打开。');
  const owned = db.conversations.filter(c => owns(scope, c) && (cursor === undefined || c.id > cursor));
  if (includeMessages) owned.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  else owned.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const page = includeMessages ? owned.slice(0, 40) : owned;
  const conversations = page.flatMap(chat => sessionRows(chat, includeMessages).map(row => ({
    ...row,
    folderId: row.folderId && folderIds.has(row.folderId) ? row.folderId : undefined,
    codex: codexIds.has(chat.id),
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
  if (runs.some(t => t.providerThreadId || t.projectId || t.targetName || t.status === 'completed'))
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
  router.patch('/chats/:id', asyncRoute(async (req, res) =>
    res.json(await store.mutate(db => {
      const owner = scope(req);
      featureMember(db, owner);
      const chat = conversationOf(db, owner, req.params.id);
      moveProjectChat(db, owner, chat, req.body?.folderId);
      return {conversation: metadata(chat)};
    }))));
  app.use('/api/projects', router);
}
