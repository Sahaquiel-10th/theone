import { modelCallFailures, type Database, type ModelUsageRecord } from "./types.js";
import { modelDeadlineSettings } from "./modelGateway.js";
import { parseCoordinatorFailure } from "../src/coordinatorRecovery.js";
import { adminWallet } from "./adminPowerControls.js";
import { publicUsageRecord, safeAdminAuditLog } from "./serializers.js";
import {billingDiagnostics} from './billingDiagnostics.js';

const dayMs = 24 * 60 * 60 * 1000;
const reportingOffsetMs = 8 * 60 * 60 * 1000;

function timestamp(value?: string) { return value ? Date.parse(value) || 0 : 0; }

function totals(records: ModelUsageRecord[]) {
  return records.reduce((sum, item) => ({
    calls: sum.calls + 1,
    inputTokens: sum.inputTokens + item.inputTokens,
    outputTokens: sum.outputTokens + item.outputTokens,
    chargedMicros: sum.chargedMicros + (item.chargedMicros ?? 0),
    costMicros: sum.costMicros + (item.costMicros ?? 0),
    unknownCostCalls: sum.unknownCostCalls + (item.costMicros === undefined ? 1 : 0),
    reviewCalls: sum.reviewCalls + (item.status === "needs_review" ? 1 : 0),
    failedCalls: sum.failedCalls + (item.status === "failed" ? 1 : 0)
  }), { calls: 0, inputTokens: 0, outputTokens: 0, chargedMicros: 0, costMicros: 0, unknownCostCalls: 0, reviewCalls: 0, failedCalls: 0 });
}

export function adminUsageSummaries(db: Database, currentTime = Date.now()) {
  // Match the pilot's Asia/Shanghai calendar even when the server runs in UTC.
  const todayStart = Math.floor((currentTime + reportingOffsetMs) / dayMs) * dayMs - reportingOffsetMs;
  const sevenDaysAgo = todayStart - 6 * dayMs;
  return db.users.map((user) => {
    const workspaceId = user.defaultWorkspaceId;
    const wallet=adminWallet(db,user,currentTime);
    const records = db.modelUsageRecords.filter((item) => item.workspaceId === workspaceId && item.userId === user.id);
    const conversations = db.conversations.filter((item) => item.workspaceId === workspaceId && item.userId === user.id);
    const devices = db.oneKeyDevices.filter((item) => item.workspaceId === workspaceId && item.userId === user.id);
    const retrievals = db.retrievalLogs.filter((item) => item.workspaceId === workspaceId && item.userId === user.id);
    const executions = db.executionTasks.filter((item) => item.workspaceId === workspaceId && item.userId === user.id);
    const auditActivity = db.auditLogs.filter((item) => item.workspaceId === workspaceId && item.actorUserId === user.id);
    const activityTimes = [
      ...records.map((item) => item.createdAt),
      ...auditActivity.map((item) => item.createdAt),
      ...devices.flatMap((item) => item.lastUsedAt ? [item.lastUsedAt] : [])
    ].filter((value) => timestamp(value) <= currentTime).sort((a, b) => timestamp(b) - timestamp(a));
    return {
      userId: user.id,
      workspaceId,
      username: user.username,
      role: user.role,
      enabled: user.enabled,
      wallet,
      balanceMicros: wallet.kind==='personal'?wallet.balanceMicros:0,
      reservedMicros: wallet.kind==='personal'?wallet.heldMicros:0,
      today: totals(records.filter((item) => timestamp(item.createdAt) >= todayStart && timestamp(item.createdAt) <= currentTime)),
      sevenDays: totals(records.filter((item) => timestamp(item.createdAt) >= sevenDaysAgo && timestamp(item.createdAt) <= currentTime)),
      total: totals(records),
      conversationCount: conversations.length,
      knowledgeRecallCount: retrievals.length,
      executionCount: executions.length,
      activeKeyCount: devices.filter((item) => item.status === "active").length,
      activeDays7d: new Set(activityTimes.filter((value) => timestamp(value) >= sevenDaysAgo).map((value) => Math.floor((timestamp(value) + reportingOffsetMs) / dayMs))).size,
      lastUsedAt: activityTimes[0]
    };
  }).sort((a, b) => timestamp(b.lastUsedAt) - timestamp(a.lastUsedAt));
}

export type AdminUsageDetailOptions = { period?: "all" | "7d" | "30d"; offset?: number; limit?: number };

export function adminUsageRecord(item: ModelUsageRecord) {
  const modelFailure = (item.status === "failed" || item.status === "needs_review") &&
    item.modelFailure && modelCallFailures.includes(item.modelFailure) ? item.modelFailure : undefined;
  return { ...publicUsageRecord(item), modelFailure, costMicros: item.costMicros,
    costInputPowerPerMillionSnapshot: item.costInputPowerPerMillionSnapshot,
    costOutputPowerPerMillionSnapshot: item.costOutputPowerPerMillionSnapshot,
    costImagePowerPerCallSnapshot: item.costImagePowerPerCallSnapshot, reviewReason: item.reviewReason };
}

// A single turn may have several separately settled calls. Associate its
// failure with the exact request only, never by time, model or nearby messages.
function pageFailures(db: Database, workspaceId: string, userId: string, page: ModelUsageRecord[]) {
  type Diagnostic = { turnFailure?: ReturnType<typeof parseCoordinatorFailure>; turnTimeout?: 408 | 504 };
  const keyOf = (row: {conversationId?: string; requestId?: string}) =>
    row.conversationId && row.requestId ? JSON.stringify([row.conversationId, row.requestId]) : '';
  const keys = new Set(page.map(keyOf).filter(Boolean));
  const matches = new Map<string, Diagnostic | undefined>();
  for (const op of db.chatOperations ?? []) {
    if (op.workspaceId !== workspaceId || op.userId !== userId) continue;
    const key = keyOf(op);
    if (!keys.has(key)) continue;
    // Duplicate or incomplete history does not identify an unambiguous turn.
    if (matches.has(key)) { matches.set(key, undefined); continue; }
    const code = op.workRun?.failureCode;
    matches.set(key, {
      turnFailure: parseCoordinatorFailure(op.failure),
      turnTimeout: code === 'model_http_408' ? 408 : code === 'model_http_504' ? 504 : undefined,
    });
  }
  return (row: ModelUsageRecord) => matches.get(keyOf(row));
}

export function adminUserUsageDetail(db: Database, userId: string, options: AdminUsageDetailOptions = {}, currentTime = Date.now()) {
  const user = db.users.find((item) => item.id === userId);
  if (!user) return null;
  const workspaceId = user.defaultWorkspaceId;
  const period = options.period === "7d" || options.period === "30d" ? options.period : "all";
  const todayStart = Math.floor((currentTime + reportingOffsetMs) / dayMs) * dayMs - reportingOffsetMs;
  const since = period === "all" ? 0 : todayStart - (period === "7d" ? 6 : 29) * dayMs;
  const offset = Number.isFinite(options.offset) ? Math.max(0, Math.floor(options.offset!)) : 0;
  const limit = Number.isFinite(options.limit) ? Math.max(1, Math.min(100, Math.floor(options.limit!))) : 20;
  const withinPeriod = (createdAt: string) => timestamp(createdAt) >= since && timestamp(createdAt) <= currentTime;
  const matchingUsage = db.modelUsageRecords
    .filter((item) => item.workspaceId === workspaceId && item.userId === user.id && withinPeriod(item.createdAt))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  const page = matchingUsage.slice(offset, offset + limit);
  const failureFor = pageFailures(db, workspaceId, user.id, page);
  const usage = page.map((item) => ({
      ...adminUsageRecord(item),
      ...failureFor(item),
      username: user.username,
      modelName: db.models.find((model) => model.id === item.modelId)?.name || "已删除模型"
    }));
  const matchingActivity = db.auditLogs
    .filter((item) => item.workspaceId === workspaceId && item.actorUserId === user.id && withinPeriod(item.createdAt))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  const activity = matchingActivity.slice(0, 100).map(safeAdminAuditLog);
  return { user: { id: user.id, username: user.username, enabled: user.enabled, workspaceId }, usage, activity,
    modelDeadlines: modelDeadlineSettings(),
    diagnostics:billingDiagnostics(db,{workspaceId,userId:user.id},matchingUsage),
    period, pagination: { offset, limit, total: matchingUsage.length, hasMore: offset + usage.length < matchingUsage.length }, activityTotal: matchingActivity.length };
}
