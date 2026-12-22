import { modelDisplayName } from './modelDisplay.js';
import { AdminModel, AuditLog, ModelConfig, ModelUsageRecord, PublicModel, PublicUser, User } from "./types.js";
import { effectiveModel } from "./modelPricing.js";
import {publicAccountProfile} from './betaProfile.js';
import { isOneNumber } from "./oneNumbers.js";

export function publicUser(user: User): PublicUser {
  // Authenticated account and platform-admin projections only. New identity
  // fields must not automatically become visible to the browser.
  const { id, username, role, defaultWorkspaceId, enabled, createdAt, oneNumber, profile } = user;
  return {
    id, username, role, defaultWorkspaceId, enabled, createdAt,
    ...(isOneNumber(oneNumber) ? { oneNumber } : {}),
    ...(profile ? { profile: publicAccountProfile(profile) } : {}),
    ...(user.preferredModelId !== undefined ? { preferredModelId: user.preferredModelId } : {}),
    ...(user.registrationOrigin !== undefined ? { registrationOrigin: user.registrationOrigin } : {}),
    ...(user.analyticsExcluded !== undefined ? { analyticsExcluded: user.analyticsExcluded } : {})
  };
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
  return { id, workspaceId, actorUserId, action, targetType, targetId, requestId, createdAt };
}
