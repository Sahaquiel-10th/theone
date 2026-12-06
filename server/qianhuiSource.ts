import { createHash } from 'node:crypto';
import type { Store } from './db.js';
import type { Database, KnowledgeConnection, User } from './types.js';
import { publicSharingAllowed } from './enterprisePolicy.js';
import { resolveWorkspaceAccess } from './workspaceAccess.js';
import { imaLibraryBinding, ImaError, type ImaLibraryScope, type ImaFileScope, type ImaService } from './knowledge/imaService.js';
import { teachingSearchQueries } from './teachingSearchQueries.js';
import { canUseQianhui } from '../src/qianhuiAccess.js';
import { uid } from './security.js';

type Actor = { id: string; workspaceId: string };
type Library = { id: string; name: string };
type Bound = { scope: ImaFileScope; name: string };
const materialTitle = '千汇朋友圈人设素材库';
const materialLibrary = '嘿哈主教的知识库';
const validFile = (title: string) => title.normalize('NFKC').trim() === materialTitle + '.pdf';
const fileBinding = (scope: ImaFileScope) => createHash('sha256')
  .update(JSON.stringify([scope.binding, scope.mediaId, scope.fileName])).digest('hex');

export class QianhuiSourceError extends Error {
  constructor(readonly code: string, message: string, readonly status: number) { super(message); }
}

export function assertQianhuiAccess(db: Database, actor: Actor): User {
  const user = db.users.find(item => item.id === actor.id && item.enabled);
  if (!user || !canUseQianhui(user) || !resolveWorkspaceAccess(db, user, actor.workspaceId)) {
    throw new QianhuiSourceError('QIANHUI_ACCESS_DENIED', '此账号没有千汇工作台使用权限。', 403);
  }
  return user;
}

function ownedConnection(db: Database, actor: Actor): KnowledgeConnection | undefined {
  const user = db.users.find(item => item.id === actor.id && item.enabled && item.role === 'admin');
  if (!user || resolveWorkspaceAccess(db, user, actor.workspaceId)?.membership.role !== 'owner'
    || !publicSharingAllowed(db, actor.workspaceId)) return undefined;
  const connections = db.knowledgeConnections.filter(item => item.workspaceId === actor.workspaceId && item.provider === 'ima');
  const [connection] = connections;
  if (connections.length !== 1 || !connection || connection.credentialOwnerUserId !== user.id
    || !['connected', 'error'].includes(connection.status) || !connection.encryptedApiKey || !connection.encryptedClientId) return undefined;
  return connection;
}

function selectedLibraries(connection?: KnowledgeConnection): Library[] {
  const scope = connection?.retrievalScope;
  return scope?.knowledgeBases.filter(item => item.name === materialLibrary && scope.selectedIds.includes(item.id)) ?? [];
}

function libraryScope(connection: KnowledgeConnection, libraryId: string): ImaLibraryScope {
  return {workspaceId: connection.workspaceId, connectionId: connection.id, ownerId: connection.credentialOwnerUserId!,
    libraryId, binding: imaLibraryBinding(connection, libraryId)};
}

function validateFile(db: Database, scope: ImaFileScope): Bound | undefined {
  const connection = ownedConnection(db, { id: scope.ownerId, workspaceId: scope.workspaceId });
  const library = selectedLibraries(connection).find(item => item.id === scope.libraryId);
  if (!connection || !library || connection.id !== scope.connectionId || !scope.mediaId || !validFile(scope.fileName)
    || imaLibraryBinding(connection, library.id) !== scope.binding) return undefined;
  return { name: library.name, scope };
}

const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
const fillerWords = new Set('关于 分享 一下 一篇 帮我 这个 需要 主题 案例 如何 怎么 为什么 什么 写作 内容 朋友圈 口播 公众号 生成 改写 润色'.split(' '));

function relatedPassage(content: string, localQuery: string): boolean {
  const passage = content.normalize('NFKC').toLowerCase();
  const query = localQuery.normalize('NFKC').toLowerCase().trim();
  const terms = [...new Set([...segmenter.segment(query)].filter(token =>
    token.isWordLike && token.segment.length >= 2 && !fillerWords.has(token.segment)).map(token => token.segment))];
  if (!terms.length) return false;
  if (query.length >= 2 && passage.includes(query)) return true;
  const matches = terms.filter(term => passage.includes(term));
  return terms.length === 1 ? matches.length === 1 : matches.length >= 2;
}

function sourceNotReady(): never {
  throw new QianhuiSourceError('QIANHUI_SOURCE_REQUIRED', '请管理员在素材库设置中选择已授权的千汇知识库。', 409);
}

export class QianhuiSourceService {
  constructor(
    private store: Store,
    private ima: Pick<ImaService, 'searchLibrary' | 'findLibraryFiles'>,
    private enabled = () => !(process.env.ONE_DISABLED_CONNECTORS ?? '').split(',').some(value => value.trim() === 'ima')
  ) {}

  private async matches(connection: KnowledgeConnection, ids: string[]): Promise<ImaFileScope[]> {
    const found: ImaFileScope[] = [];
    for (const id of ids) {
      const scope = libraryScope(connection, id);
      const files = await this.ima.findLibraryFiles(scope, materialTitle);
      for (const file of files.filter(item => validFile(item.fileName))) found.push({ ...scope, ...file });
    }
    return found;
  }

  private availableConnection(db: Database, actor: Actor) {
    const user = assertQianhuiAccess(db, actor);
    if (user.role === 'admin') return ownedConnection(db, actor);
    // The pilot has one administrator source. If more than one qualifies, the owner must bind it.
    const eligible = db.knowledgeConnections.filter(c => c.provider === 'ima' && c.credentialOwnerUserId
      && ownedConnection(db, { id: c.credentialOwnerUserId, workspaceId: c.workspaceId })?.id === c.id && selectedLibraries(c).length);
    return eligible.length === 1 ? eligible[0] : undefined;
  }

  private async resolve(actor: Actor): Promise<Bound | undefined> {
    const db = await this.store.read();
    assertQianhuiAccess(db, actor);
    this.requireEnabled();
    if (db.settings.qianhuiSource) return validateFile(db, db.settings.qianhuiSource);
    const connection = this.availableConnection(db, actor);
    if (!connection) return undefined;
    const libraries = selectedLibraries(connection);
    if (libraries.length !== 1) return undefined;
    const matches = await this.matches(connection, [libraries[0].id]);
    if (matches.length !== 1) return undefined;
    return this.store.mutate(fresh => {
      assertQianhuiAccess(fresh, actor);
      this.requireEnabled();
      if (fresh.settings.qianhuiSource) return validateFile(fresh, fresh.settings.qianhuiSource);
      const latest = this.availableConnection(fresh, actor);
      if (latest?.id !== connection.id || !latest
        || JSON.stringify(latest.retrievalScope?.selectedIds) !== JSON.stringify(connection.retrievalScope?.selectedIds)) return undefined;
      const bound = validateFile(fresh, matches[0]);
      if (!bound) return undefined;
      this.persist(fresh, actor, bound.scope, 'qianhui.source.discovered');
      return bound;
    });
  }

  private persist(db: Database, actor: Actor, scope: ImaFileScope, action: string) {
    db.settings.qianhuiSource = scope;
    db.auditLogs.push({ id: uid('aud'), workspaceId: actor.workspaceId, actorUserId: actor.id,
      action, targetType: 'knowledge_connection', targetId: scope.connectionId, createdAt: new Date().toISOString() });
  }

  async status(actor: Actor) {
    let detail = '';
    let bound: Bound | undefined;
    if (this.enabled()) {
      try { bound = await this.resolve(actor); }
      catch (error) {
        if (!(error instanceof ImaError)) throw error;
        detail = error.message;
      }
    }
    const db = await this.store.read();
    const user = assertQianhuiAccess(db, actor);
    const connection = user.role === 'admin' ? ownedConnection(db, actor) : undefined;
    const libraries = selectedLibraries(connection);
    if (bound) this.verifySnapshot(db, actor, fileBinding(bound.scope));
    return {
      ready: Boolean(bound), libraryName: bound?.name ?? null, canConfigure: user.role === 'admin', libraries,
      ...(bound ? {fileName:bound.scope.fileName} : {}),
      ...(bound && bound.scope.connectionId === connection?.id ? { libraryId: bound.scope.libraryId } : {}),
      message: !this.enabled() ? 'ima 连接器已停用。' : detail || (bound ? '已关联千汇素材文件。'
        : user.role !== 'admin' ? '请管理员在工作台关联千汇素材文件。'
        : !connection ? '请在管理员自己的空间连接 ima。'
        : !libraries.length ? '请在知识连接中刷新并勾选「嘿哈主教的知识库」。'
        : '请在「嘿哈主教的知识库」中确认已添加《千汇朋友圈人设素材库》。')
    };
  }

  private requireEnabled() {
    if (!this.enabled()) throw new QianhuiSourceError('QIANHUI_CONNECTOR_DISABLED', 'ima 连接器已停用。', 503);
  }

  async bind(actor: Actor, libraryId: string) {
    this.requireEnabled();
    const snapshot = await this.store.read();
    const user = assertQianhuiAccess(snapshot, actor);
    const connection = ownedConnection(snapshot, actor);
    if (user.role !== 'admin' || !connection) {
      throw new QianhuiSourceError('QIANHUI_BIND_DENIED', '请在拥有这项 ima 连接的管理员空间绑定素材。', 403);
    }
    if (selectedLibraries(connection).filter(lib => lib.id === libraryId).length !== 1) {
      throw new QianhuiSourceError('QIANHUI_LIBRARY_INVALID', '请从当前已授权的知识库中选择。', 400);
    }
    const matches = await this.matches(connection, [libraryId]);
    if (matches.length !== 1) throw new QianhuiSourceError('QIANHUI_FILE_NOT_UNIQUE',
      matches.length ? '此库中找到多个同名素材文件，请保留要使用的版本后重试。'
        : '此库中没有找到《千汇朋友圈人设素材库.pdf》。', 409);
    await this.store.mutate(db => {
      this.requireEnabled();
      const freshUser = assertQianhuiAccess(db, actor);
      const found = validateFile(db, matches[0]);
      if (freshUser.role !== 'admin' || !found) sourceNotReady();
      this.persist(db, actor, found.scope, 'qianhui.source.bound');
    });
    return this.status(actor);
  }

  verifySnapshot(db: Database, actor: Actor, binding: string) {
    assertQianhuiAccess(db, actor);
    this.requireEnabled();
    const bound = db.settings.qianhuiSource && validateFile(db, db.settings.qianhuiSource);
    if (!bound || fileBinding(bound.scope) !== binding) {
      throw new QianhuiSourceError('QIANHUI_SOURCE_CHANGED', '千汇素材库授权已变化，请重新选择素材后再试。', 409);
    }
  }

  async verify(actor: Actor, binding: string) {
    this.verifySnapshot(await this.store.read(), actor, binding);
  }

  async search(actor: Actor, query: string, localFileQuery?: string) {
    const db = await this.store.read();
    assertQianhuiAccess(db, actor);
    this.requireEnabled();
    const bound = await this.resolve(actor);
    if (!bound) sourceNotReady();
    const topic = typeof query === 'string' ? query.trim().slice(0, 200) : '';
    if (!topic) throw new QianhuiSourceError('QIANHUI_QUERY_REQUIRED', '请输入检索主题。', 400);
    const { scope } = bound;
    const binding = fileBinding(scope);
    // An automatically derived private writing topic may only reach the local PDF reader.
    // An explicit diagnostic search is entered by the user for the shared search service.
    const requests = (localFileQuery === undefined ? teachingSearchQueries(topic) : [topic])
      .map(term => ({ term, byFileName: false }));
    requests.push({ term: localFileQuery?.trim().slice(0, 400) || topic, byFileName: true });
    let unreadable = false;
    for (const { term, byFileName } of requests) {
      await this.verify(actor, binding);
      let chunks;
      try {
        chunks = await this.ima.searchLibrary(scope, term, 4, byFileName);
      } catch (error) {
        if (error instanceof ImaError && error.code === 'IMA_CONTENT_UNAVAILABLE') {
          unreadable = true;
          continue;
        }
        if (error instanceof ImaError) throw new QianhuiSourceError(error.code, error.message, error.status);
        throw error;
      }
      await this.verify(actor, binding);
      const items = chunks.filter(chunk => chunk.content.trim() && chunk.content.trim() !== chunk.title.trim())
        .map(chunk => ({ title: chunk.title, content: chunk.content }));
      const relevant = byFileName || localFileQuery === undefined
        ? items : items.filter(item => relatedPassage(item.content, localFileQuery));
      if (relevant.length) return { items: relevant, binding };
      if (chunks.length && !items.length) unreadable = true;
    }
    await this.verify(actor, binding);
    if (unreadable) throw new QianhuiSourceError('IMA_CONTENT_UNAVAILABLE', 'ima 命中了文件，但尚未读到可用的素材正文。', 422);
    return { items: [], binding };
  }
}
