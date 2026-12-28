import {featureMember, type FeatureScope} from './featureRuns.js';
import {FeatureConfigError} from './officialFeatures.js';
import {publicModel} from './serializers.js';
import type {Conversation, Database, ModelConfig} from './types.js';

function available(model: ModelConfig) {
  return model.enabled && Boolean(model.apiKey?.trim());
}

export function projectReplyModel(chat: Conversation) {
  return chat.projectChat ? chat.projectReplyModelId ?? chat.modelId : chat.modelId;
}

export function availableChatModel(db:Database,id:unknown){
  return typeof id==='string' && !!id && db.models.some(model=>model.id===id&&model.kind==='chat'&&available(model));
}

/** Use only the authenticated account's saved choice. A per-turn ID alone
 * cannot override a published route, and an unavailable choice cannot be used. */
export function selectedChatModel(db: Database, userId: string, requested?: string) {
  const saved = db.users.find(user => user.id === userId && user.enabled)?.preferredModelId;
  if (!saved || requested && requested !== saved) return;
  return db.models.find(model => model.id === saved && model.kind === 'chat' && available(model));
}

export function chatModelCatalogue(db: Database, scope: FeatureScope) {
  featureMember(db, scope);
  const saved = db.users.find(user => user.id === scope.userId)!.preferredModelId;
  const chosen = selectedChatModel(db, scope.userId);
  const models = db.models.filter(available);
  const chat = models.filter(model => model.kind === 'chat');
  const ordinary = chat.find(model => model.isDefault) ?? chat[0];
  const tasks = db.settings.aiTasks;
  const coordinator = tasks?.coordinator?.published?.enabled;
  const defaults = (id?: string) => (id ? chat.find(model => model.id === id) : ordinary)?.id ?? '';
  const oneChatModelId = defaults(coordinator ? tasks?.coordinator?.published?.modelId
    : tasks?.orchestrator?.published?.enabled ? tasks.orchestrator.published.modelId
    : tasks?.chat?.published?.modelId);
  const oneTaskModelId = defaults(tasks?.task_worker?.published?.modelId);
  const defaultModelId = chosen?.id ?? ordinary?.id ?? '';
  return {
    models: models.sort((a,b) => Number(b.id === defaultModelId) - Number(a.id === defaultModelId)).map(publicModel),
    defaultModelId, oneChatModelId, oneTaskModelId,
    selection: chosen ? 'chosen' as const : saved ? 'unavailable' as const : 'one' as const,
  };
}

export function saveChatModel(db: Database, scope: FeatureScope, modelId: unknown) {
  featureMember(db, scope);
  const user = db.users.find(item => item.id === scope.userId)!;
  if (modelId === null) delete user.preferredModelId;
  else {
    if (typeof modelId !== 'string' || !availableChatModel(db,modelId))
      throw new FeatureConfigError('所选模型暂不可用，请重新选择。', 409);
    user.preferredModelId = modelId;
  }
  return chatModelCatalogue(db, scope);
}
