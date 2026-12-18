import type { AuditLog } from './types.js';
import { compareRuntimeVersions, validRuntimeVersion, type RuntimeIdentity } from './runtimeUpdate.js';
import type { RuntimeUpdateProgress } from './oneKeyPresence.js';

export type UpdateOwner = { deviceId: string; installationId?: string; userId: string; workspaceId: string };
export function disconnectedRuntimeUpdate(logs: AuditLog[], owner: UpdateOwner, now = Date.now()) {
  const rows = logs.filter(row => row.action === 'one_runtime.update.checkpoint'
    && row.workspaceId === owner.workspaceId && row.actorUserId === owner.userId
    && row.targetId === owner.deviceId && row.details?.installationId === owner.installationId
    && validRuntimeVersion(row.details?.fromVersion)
    && ['macos', 'windows'].includes(String(row.details?.platform))
    && ['arm64', 'x86_64', 'amd64'].includes(String(row.details?.architecture))
    && now - Date.parse(row.createdAt) >= 0 && now - Date.parse(row.createdAt) < 30 * 60_000);
  rows.sort((a, b) => Number(b.details!.startedAt) - Number(a.details!.startedAt) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const row = rows[0];
  if (!row) return undefined;
  if (!validRuntimeVersion(row.details!.version)) return undefined;
  // A recovery ACK may come from the new resident. Older servers recorded its
  // running version as fromVersion, so find the original of this attempt only.
  const target = row.details!.version;
  const origin = compareRuntimeVersions(String(row.details!.fromVersion), target) < 0 ? row : logs.find(item =>
    item.action === 'one_runtime.update.checkpoint' && item.workspaceId === owner.workspaceId
    && item.actorUserId === owner.userId && item.targetId === owner.deviceId
    && item.details?.installationId === owner.installationId && item.details?.platform === row.details!.platform
    && item.requestId === row.requestId && item.details?.version === target
    && item.details.startedAt === row.details!.startedAt && validRuntimeVersion(item.details.fromVersion)
    && compareRuntimeVersions(item.details.fromVersion, target) < 0);
  if (!origin) return undefined;
  const runtime = { platform: row.details!.platform, architecture: row.details!.architecture, version: origin.details!.fromVersion, updateProtocol: 1 } as RuntimeIdentity;
  const update = recoverRuntimeUpdate(logs, owner, runtime);
  if (!update || update.requestId !== row.requestId || update.version !== target) return undefined;
  return { runtime, update };
}
const phases = ['requested', 'downloading', 'verifying', 'installing', 'failed', 'completed'];

export function advancesRuntimeUpdate(current: RuntimeUpdateProgress['status'], next: unknown): next is RuntimeUpdateProgress['status'] {
  return current !== 'failed' && current !== 'completed' && typeof next === 'string' && phases.indexOf(next) > phases.indexOf(current);
}

/** Keep the actual installation phase. A completed write is not proof of a connected replacement. */
export function runtimeProgressForDisplay(runtime?: RuntimeIdentity, progress?: RuntimeUpdateProgress) {
  if (runtime?.platform !== 'macos' || !progress || progress.status === 'failed'
      || compareRuntimeVersions(runtime.version, progress.version) >= 0) return progress;
  if (progress.status === 'completed') return { ...progress,
    message: '更新文件已安装，正在等新版连接。若没有自动打开，请重新双击同一枚 U 盘中的 ONE，无需重复安装。' };
  if (progress.recoveryRequired) return { ...progress,
    message: '更新结果待确认。安装时请保持 ONE Key 插入，安装结束后请重新双击同一枚 U 盘中的 ONE。' };
  return progress;
}

export function runtimeRecoveryReceipt(logs: AuditLog[], owner: UpdateOwner, runtime: RuntimeIdentity, requestId: string, version: unknown, status: unknown) {
  if (!validRuntimeVersion(version) || !['failed','completed'].includes(String(status))) return undefined;
  const rows = logs.filter(row => row.action === 'one_runtime.update.checkpoint'
    && row.workspaceId === owner.workspaceId && row.actorUserId === owner.userId && row.targetId === owner.deviceId
    && row.details?.installationId === owner.installationId && row.details?.platform === runtime.platform
    && validRuntimeVersion(row.details?.version) && phases.includes(String(row.details?.status))
    && Number.isFinite(Number(row.details?.startedAt)));
  rows.sort((a,b)=>Number(b.details!.startedAt)-Number(a.details!.startedAt)||Date.parse(b.createdAt)-Date.parse(a.createdAt));
  const row=rows[0];
  if (!row || row.requestId!==requestId || row.details!.version!==version) return undefined;
  // A rollback report cannot undo a currently authenticated newer runtime.
  if (status==='failed' && compareRuntimeVersions(runtime.version,String(version))>=0) return undefined;
  const fromVersion = validRuntimeVersion(row.details!.fromVersion) && compareRuntimeVersions(row.details!.fromVersion, version) < 0
    ? row.details!.fromVersion : undefined;
  return {startedAt:Number(row.details!.startedAt),version:String(version),status:status as 'failed'|'completed',fromVersion};
}

export function confirmedRuntimeUpdate(logs: AuditLog[], owner: UpdateOwner, runtime: RuntimeIdentity, now = Date.now()) {
  const rows = logs.filter(row => row.action === 'one_runtime.update.checkpoint'
    && row.workspaceId === owner.workspaceId && row.actorUserId === owner.userId
    && row.targetId === owner.deviceId && row.details?.installationId === owner.installationId
    && row.details?.platform === runtime.platform && typeof row.requestId === 'string'
    && validRuntimeVersion(row.details?.version) && phases.includes(String(row.details?.status))
    && Number.isFinite(Number(row.details?.startedAt))
    && now - Date.parse(row.createdAt) >= 0 && now - Date.parse(row.createdAt) < 24 * 60 * 60_000);
  rows.sort((a, b) => Number(b.details!.startedAt) - Number(a.details!.startedAt)
    || Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const row = rows[0];
  // An install-completed event alone is never enough: this function is only
  // used with the authenticated, currently connected runtime identity.
  if (!row || row.details!.status === 'failed' || compareRuntimeVersions(runtime.version, String(row.details!.version)) !== 0) return undefined;
  return { requestId: row.requestId!, version: runtime.version };
}

// Only this journal includes all four ownership dimensions and the platform.
// Older audit rows cannot safely be attributed to this computer.
export function recoverRuntimeUpdate(logs: AuditLog[], owner: UpdateOwner, runtime: RuntimeIdentity): RuntimeUpdateProgress | undefined {
  const rows = logs.filter(row => row.action === 'one_runtime.update.checkpoint'
    && row.workspaceId === owner.workspaceId && row.actorUserId === owner.userId
    && row.targetId === owner.deviceId && row.details?.installationId === owner.installationId
    && row.details?.platform === runtime.platform && typeof row.requestId === 'string'
    && validRuntimeVersion(row.details?.version) && phases.includes(String(row.details?.status))
    && Number.isFinite(Number(row.details?.startedAt)) && Number.isFinite(Date.parse(row.createdAt)));
  rows.sort((a, b) => Number(b.details!.startedAt) - Number(a.details!.startedAt)
    || Date.parse(b.createdAt) - Date.parse(a.createdAt)
    || phases.indexOf(String(b.details!.status)) - phases.indexOf(String(a.details!.status)));
  const row = rows[0];
  if (!row || compareRuntimeVersions(runtime.version, String(row.details!.version)) >= 0) return undefined;
  const status = row.details!.status as RuntimeUpdateProgress['status'];
  return { requestId: row.requestId!, status, version: String(row.details!.version), updatedAt: row.createdAt,
    recoveryRequired: status !== 'failed',
    message: status === 'failed' ? '上次更新未完成，请重试' : undefined };
}
