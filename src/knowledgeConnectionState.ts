import type {api as Api} from './oneApi';

export type KnowledgeConnection = {
  provider: 'getnote'|'notion'|'yinxiang'|'flowus'|'flomo'|'ima';
  status: 'disconnected'|'pending'|'connected'|'error'|'revoked'|'checking'|'unknown';
  providerSpaceName?: string;
  credentialExpiresAt?: string;
  authorizationExpiresAt?: string;
  authorizationExpired?: boolean;
  disconnectState?: 'confirmed' | 'uncertain';
  lastCheckedAt?: string;
  lastError?: string;
};
export type ManagedSource = Exclude<KnowledgeConnection['provider'],'ima'>;
export type RemoteSource = Exclude<ManagedSource,'getnote'>;
export type SourceObservation = { connection: KnowledgeConnection; configured?: boolean; testConnectAvailable?: boolean };

export function connectionStatusLabel(connection: KnowledgeConnection, compact = false) {
  if (connection.status === 'checking') return '正在核对';
  if (connection.status === 'unknown') return connection.disconnectState === 'confirmed' ? '待核对' : '状态未确认';
  if (connection.status === 'connected') return '已连接';
  if (connection.status === 'pending') return '授权中';
  if (connection.authorizationExpired) return '授权已过期';
  if (connection.status === 'error') return '需重连';
  return compact ? '连接' : '未连接';
}

/** Writes and reads from individual sources can complete in any order. Only
 * the latest observation of that one source may change its displayed status. */
export function connectionReader(api: typeof Api, publish: (provider: ManagedSource, value: SourceObservation) => void) {
  const pending = new Map<ManagedSource, symbol>();
  function set(provider: ManagedSource, value: SourceObservation) {
    pending.delete(provider);
    publish(provider, value);
  }
  async function read(provider: ManagedSource, disconnectState?: KnowledgeConnection['disconnectState']) {
    const request = Symbol();
    pending.set(provider, request);
    publish(provider, { connection: {provider, status:'checking'} });
    let value: SourceObservation;
    try {
      value = await api<SourceObservation>('/api/knowledge/connections/' + provider, {signal:AbortSignal.timeout(12000)});
      if (value?.connection?.provider !== provider || typeof value.configured !== 'boolean' ||
          !['disconnected','pending','connected','error','revoked'].includes(value.connection.status)) {
        throw new Error('未能核对连接状态');
      }
      if (provider === 'getnote' && value.connection.status === 'pending' && value.connection.authorizationExpiresAt &&
          !(Date.parse(value.connection.authorizationExpiresAt) > Date.now())) value = {...value, connection:expiredGetNoteConnection()};
    } catch {
      value = { connection: {provider, status:'unknown', disconnectState} };
    }
    if (pending.get(provider) !== request) return;
    set(provider, value);
    return value.connection;
  }
  async function disconnect(provider: ManagedSource) {
    const request = Symbol();
    pending.set(provider, request);
    const result = await api<{ok:boolean}>('/api/knowledge/connections/' + provider,
      {method:'DELETE',signal:AbortSignal.timeout(30000)}).catch(() => null);
    if (pending.get(provider) !== request) return;
    if (result?.ok !== true) {
      set(provider, {connection:{provider, status:'unknown', disconnectState:'uncertain'}});
      return;
    }
    set(provider, {connection:{provider, status:'disconnected'}});
    return read(provider, 'confirmed');
  }
  return { read, set, disconnect, clear: () => pending.clear() };
}

export function unconfirmedConnectionHint(connection: KnowledgeConnection) {
  if (connection.disconnectState === 'confirmed') return '已收到断开确认，暂时没能重新读取连接状态。';
  if (connection.disconnectState === 'uncertain') return '还不能确认是否已断开。请先检查最新状态，不用重复断开。';
  return '暂时没能读取连接状态。请确认网络正常后再试。';
}

export function expiredGetNoteConnection(): KnowledgeConnection {
  return {provider:'getnote', status:'error', authorizationExpired:true, lastError:'得到大脑授权已过期，请重新授权。'};
}

// A redirect may reload the application. Keep only a short-lived navigational
// hint in this tab. Opening the actual task still requires a fresh scoped GET.
type ReturnScope = {userId:string;workspaceId:string};
const returnKey = (scope:ReturnScope) => 'one:knowledge-return:' + JSON.stringify([scope.userId,scope.workspaceId]);
export function rememberKnowledgeTask(storage: Storage, scope: ReturnScope, provider: RemoteSource, taskId: string, now = Date.now()) {
  try { storage.setItem(returnKey(scope), JSON.stringify({provider,taskId,expiresAt:now+15*60_000})); } catch {}
}
export function takeKnowledgeTask(storage: Storage, scope: ReturnScope, provider: string | null, now = Date.now()) {
  try {
    const key = returnKey(scope), raw = storage.getItem(key);
    storage.removeItem(key);
    const value = raw ? JSON.parse(raw) : undefined;
    if (provider && value?.provider === provider && Number.isFinite(value.expiresAt) && value.expiresAt > now &&
        typeof value.taskId === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value.taskId)) return value.taskId as string;
  } catch {}
  return '';
}

export type ReviewedSource = {taskId:string; sourceJobId:string; provider:KnowledgeConnection['provider']};
export function reviewedTaskSource(review:ReviewedSource|null, taskId:string, sourceJobId:string|undefined, connections:KnowledgeConnection[]) {
  if (!sourceJobId || review?.taskId !== taskId || review.sourceJobId !== sourceJobId) return '';
  if (!connections.some(row => row.provider === review.provider && row.status === 'connected')) return '';
  return {getnote:'得到大脑',notion:'Notion',yinxiang:'印象笔记',flowus:'息流 FlowUs',flomo:'flomo',ima:'腾讯 ima'}[review.provider];
}
