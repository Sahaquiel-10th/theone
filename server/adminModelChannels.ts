import type { Database, ModelConfig } from './types.js';
import type { Store } from './db.js';
import { activeMember } from './enterprisePolicy.js';
import { encryptCredential } from './knowledge/credentialCipher.js';
import { uid } from './security.js';
import { callModelWithTools, ModelRequestError } from './modelGateway.js';
import { adminModel, canUseChannel } from './serializers.js';

type AdminScope = { userId: string; workspaceId: string; deviceId: string; requestId: string };

function requireAdmin(db: Database, scope: AdminScope) {
  if (!db.users.some(u => u.id === scope.userId && u.enabled && u.role === 'admin')
    || !activeMember(db, scope)
    || !db.workspaces.some(w => w.id === scope.workspaceId && w.status === 'active')
    || !db.oneKeyDevices.some(d => d.id === scope.deviceId && d.userId === scope.userId
      && d.workspaceId === scope.workspaceId && d.status === 'active'))
    throw new Error('请使用有效的管理员 ONE Key 重新登录');
}

function channel(db: Database, id: string) {
  const m = db.models.find(row => row.id === id);
  if (!m || !canUseChannel(m)) throw new Error('该通道不可用，请核对已保存的聊天模型和密钥');
  return m;
}

function audit(db: Database, scope: AdminScope, id: string, action: string, details: Record<string, unknown>) {
  db.auditLogs.push({ id: uid('aud'), workspaceId: scope.workspaceId, actorUserId: scope.userId, requestId: scope.requestId,
    action, targetType: 'model', targetId: id, details, createdAt: new Date().toISOString() });
}

// Only the server chooses the endpoint, protocol and credential. No inherited pricing, prompts or bindings.
export function addChatModel(db: Database, scope: AdminScope, id: string, body: Record<string, unknown>) {
  requireAdmin(db, scope);
  const source = channel(db, id);
  if (!source.enabled || source.model !== body.sourceModel || source.protocol !== body.sourceProtocol)
    throw new Error('原模型配置已变化，请刷新后重新选择');
  if (Object.keys(body).some(k => !['name', 'model', 'sourceModel', 'sourceProtocol'].includes(k)))
    throw new Error('复用通道时只需填写名称和模型 ID');
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const model = typeof body.model === 'string' ? body.model.trim() : '';
  if (!name || name.length > 80 || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(model))
    throw new Error('请填写展示名称和正确的模型 ID');
  if (db.models.some(m => m.name === name || (m.model === model && m.protocol === source.protocol
    && m.baseUrl.replace(/\/$/, '') === source.baseUrl.replace(/\/$/, ''))))
    throw new Error('名称或模型已存在，请在右侧搜索后查看');
  const next: ModelConfig = {
    id: uid('mdl'), name, model, kind: 'chat', provider: source.provider, protocol: source.protocol,
    baseUrl: source.baseUrl, apiKey: source.apiKey, encryptedApiKey: encryptCredential(source.apiKey),
    systemPrompt: '', enabled: false, isDefault: false, nativeSearchMode: 'explicit',
    inputPowerPerMillion: 0, outputPowerPerMillion: 0, costInputPowerPerMillion: 0, costOutputPowerPerMillion: 0,
    createdAt: new Date().toISOString()
  };
  db.models.push(next);
  audit(db, scope, next.id, 'admin.model.created', {name, model, sourceModelId: source.id});
  return adminModel(next);
}

export function requireReplacementKey(model: ModelConfig, body: Record<string, unknown>) {
  if (typeof body.apiKey === 'string' && body.apiKey.trim()) return;
  if (model.apiKey && ((typeof body.baseUrl === 'string' && body.baseUrl.trim() !== model.baseUrl)
    || (body.protocol && body.protocol !== model.protocol))) throw new Error('变更接口地址或协议需要重新填写 API Key');
}

// A single explicit, rate-limited administrative check. Never accepts text, tools, routes or a token budget from the browser.
export async function checkChatModel(store: Store, scope: AdminScope, id: string, expected: unknown,
  invoke = callModelWithTools) {
  const model = await store.mutate(db => {
    requireAdmin(db, scope);
    const target = channel(db, id);
    if (target.enabled || target.model !== expected) throw new Error('只能测试当前已保存、尚未启用的聊天模型，请刷新后重试');
    if (db.auditLogs.some(a => a.action === 'admin.model.check.started' && a.targetId === id
      && Date.parse(a.createdAt) > Date.now() - 60_000)) throw new Error('刚刚已发起测试，请稍后再试');
    audit(db, scope, id, 'admin.model.check.started', {model: target.model});
    return {...target, enabled: true, systemPrompt: ''};
  });
  let result: {ok: boolean; message: string; tokens?: number};
  try {
    const response = await invoke(model, [{role:'user', content:'请只回复 OK'}], [], scope.requestId,
      {maxOutputTokens: 256, timeoutMs: 45_000});
    if (response.content.trim() !== 'OK' || response.toolCalls.length || response.finishReason !== 'stop')
      result = {ok:false, message:'已连接，但回答与预期不符，请核对模型配置。'};
    else if (!response.usage || !response.usage.totalTokens)
      result = {ok:false, message:'收到了 OK，但缺少可结算的用量，请检查通道。'};
    else result = {ok:true, message:'已收到 OK 和用量', tokens:response.usage.totalTokens};
  } catch (error) {
    result = {ok:false, message:error instanceof ModelRequestError
      ? '通道未接受请求（' + error.status + '），请核对密钥分组、余额和模型 ID。'
      : '没有收到有效回复，请检查连接。此次测试不会自动重试。'};
  }
  return store.mutate(db => {
    requireAdmin(db, scope);
    const current = channel(db, id);
    if (current.model !== model.model || current.apiKey !== model.apiKey || current.protocol !== model.protocol
      || current.baseUrl !== model.baseUrl) result = {ok:false, message:'配置已变化，本次结果已失效。'};
    audit(db, scope, id, 'admin.model.check.finished', {ok:result.ok, tokens:result.tokens});
    return result;
  });
}
