import { modelDisplayName } from './modelDisplay.js';
import { AdminModel, AuditLog, ModelConfig, ModelUsageRecord, PublicModel, PublicUser, User } from "./types.js";
import { effectiveModel } from "./modelPricing.js";
import { normalizedDisplayName, publicAccountProfile } from "./betaProfile.js";
import { isOneNumber } from "./oneNumbers.js";

// Shared allowlist for account and platform-admin identity fields.
function accountIdentity(user: User) {
  const { id, username, role, defaultWorkspaceId, enabled, createdAt, oneNumber } = user;
  return {
    id, username, role, defaultWorkspaceId, enabled, createdAt,
    ...(isOneNumber(oneNumber) ? { oneNumber } : {}),
    ...(user.registrationOrigin !== undefined ? { registrationOrigin: user.registrationOrigin } : {}),
    ...(user.analyticsExcluded !== undefined ? { analyticsExcluded: user.analyticsExcluded } : {})
  };
}

export function publicUser(user: User): PublicUser {
  const profile = user.profile;
  return {
    ...accountIdentity(user),
    ...(profile && profile.workspaceId === user.defaultWorkspaceId ? { profile: publicAccountProfile(profile) } : {}),
    ...(user.preferredModelId !== undefined ? { preferredModelId: user.preferredModelId } : {})
  };
}

/** User management and Key support only need a scoped nickname. Never
 * serialize onboarding, personal preferences or a previous workspace's name. */
export function adminAccount(user: User) {
  const displayName = user.profile?.workspaceId === user.defaultWorkspaceId
    ? normalizedDisplayName(user.profile?.displayName) : undefined;
  return { ...accountIdentity(user), ...(displayName ? { profile: { displayName } } : {}) };
}

export function publicModel(model: ModelConfig): PublicModel {
  const { id, kind, isDefault } = model;
  return { id, name: modelDisplayName(model), kind, isDefault };
}

export function canUseChannel(model: ModelConfig) {
  return model.kind === 'chat' && !!model.apiKey?.trim() && /^https:\/\/app\.yylx\.io\/v1\/?$/.test(model.baseUrl)
    && (model.protocol === 'anthropic' || model.protocol === 'openai');
}

export function adminModel(model: ModelConfig): AdminModel {
  const { apiKey, encryptedApiKey, ...safe } = effectiveModel(model);
  return { ...safe, ...(canUseChannel(model) ? {canUseChannel:true} : {}), hasApiKey: Boolean(apiKey || encryptedApiKey) };
}

/** User billing exposes their charged amount, never our supplier procurement rates. */
export function publicUsageRecord(record: ModelUsageRecord) {
  const { id, workspaceId, userId, conversationId, modelId, inputTokens, outputTokens, totalTokens,
    source, inputPowerPerMillionSnapshot, outputPowerPerMillionSnapshot, requestId, status, createdAt,
    activity, durationMs, completedAt, billingCapped, imagePowerPerCallSnapshot, pricingSnapshot, modelNameSnapshot, cacheUsage, cachePricesSnapshot } = record;
  const c=record.commercial,samePayer=c?.snapshot.payerUserId===userId&&c?.snapshot.payerWorkspaceId===workspaceId;
  const chargedMicros=c?(c.publisherChargedMicros??0)+(samePayer?(c.payerChargedMicros??0):0):record.chargedMicros;
  const reservedMicros=c?c.publisherReservedMicros+(samePayer?c.payerReservedMicros:0):record.reservedMicros;
  return { id, workspaceId, userId, conversationId, modelId, inputTokens, outputTokens, totalTokens,
    source, chargedMicros, inputPowerPerMillionSnapshot, outputPowerPerMillionSnapshot, requestId, status, createdAt,
    reservedMicros, activity, durationMs, completedAt, billingCapped, imagePowerPerCallSnapshot, pricingSnapshot, modelNameSnapshot, cacheUsage, cachePricesSnapshot, featurePriceSnapshot:record.featurePriceSnapshot, contextPriceTier: record.contextPriceTier, promptTokens: record.promptTokens };
}

/** Operational telemetry is deliberately content-free, including third-party error details. */
export function safeAdminAuditLog(log: AuditLog) {
  const { id, workspaceId, actorUserId, action, targetType, targetId, requestId, createdAt } = log;
  const reason = action === 'one_key.connection.disconnected' && targetType === 'one_key_device' ? log.details?.reason : undefined;
  // Never expose the installation ID, raw close details or arbitrary diagnostic text.
  const disconnectReason = reason === 'socket_close' && log.details?.closeCode === 1006 ? 'abnormal_close'
    : reason === 'socket_close' || reason === 'socket_error' || reason === 'proof_timeout' ||
      reason === 'heartbeat_timeout' || reason === 'connection_replaced' ? reason : undefined;
  return { id, workspaceId, actorUserId, action, targetType, targetId, requestId, createdAt,
    ...(disconnectReason && {disconnectReason}) };
}
