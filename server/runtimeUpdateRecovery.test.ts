import assert from 'node:assert/strict';
import test from 'node:test';
import { recoverRuntimeUpdate, disconnectedRuntimeUpdate, confirmedRuntimeUpdate, runtimeRecoveryReceipt } from './runtimeUpdateRecovery.js';
import type { AuditLog } from './types.js';

const owner = { deviceId: 'key-a', installationId: 'computer-a', userId: 'user-a', workspaceId: 'workspace-a' };
const runtime = { platform: 'macos', architecture: 'arm64', version: '0.3.8', updateProtocol: 1 } as const;

test('interrupted installation receipts are bound to the latest exact owner, request, platform and version',()=>{
  assert.equal(runtimeRecoveryReceipt([row],owner,runtime,row.requestId!,'0.3.9','failed')?.status,'failed');
  for(const field of ['workspaceId','userId','deviceId','installationId'] as const)assert.equal(runtimeRecoveryReceipt([row],{...owner,[field]:'foreign'},runtime,row.requestId!,'0.3.9','failed'),undefined);
  assert.equal(runtimeRecoveryReceipt([row],owner,{...runtime,platform:'windows'},row.requestId!,'0.3.9','failed'),undefined);
  assert.equal(runtimeRecoveryReceipt([row],owner,runtime,'wrong','0.3.9','failed'),undefined);
  assert.equal(runtimeRecoveryReceipt([row],owner,runtime,row.requestId!,'0.3.10','failed'),undefined);
  assert.equal(runtimeRecoveryReceipt([row],owner,runtime,row.requestId!,'0.3.9','installing'),undefined);
  assert.equal(runtimeRecoveryReceipt([row],owner,{...runtime,version:'0.3.9'},row.requestId!,'0.3.9','failed'),undefined);
  const newer={...row,requestId:'other',details:{...row.details,startedAt:200}};
  assert.equal(runtimeRecoveryReceipt([row,newer],owner,runtime,row.requestId!,'0.3.9','failed'),undefined);
});
const row: AuditLog = { id: 'a', action: 'one_runtime.update.checkpoint', targetType: 'one_key_device',
  targetId: owner.deviceId, workspaceId: owner.workspaceId, actorUserId: owner.userId, requestId: 'update-a',
    createdAt: '2026-09-23T01:00:00Z', details: { installationId: owner.installationId, platform: 'macos',
    status: 'installing', version: '0.3.9', startedAt: 100 } };

test('confirmed update receipts require a new runtime and exact owner binding', () => {
  const now = Date.parse(row.createdAt) + 1000;
  const next = { ...runtime, version: '0.3.9' };
  assert.deepEqual(confirmedRuntimeUpdate([row], owner, next, now), { requestId: row.requestId, version: '0.3.9' });
  assert.equal(confirmedRuntimeUpdate([{ ...row, details: { ...row.details, status: 'completed' } }], owner, runtime, now), undefined);
  for (const field of ['workspaceId', 'userId', 'deviceId', 'installationId'] as const) {
    assert.equal(confirmedRuntimeUpdate([row], { ...owner, [field]: 'foreign' }, next, now), undefined);
  }
  assert.equal(confirmedRuntimeUpdate([row], owner, { ...next, platform: 'windows' }, now), undefined);
  assert.equal(confirmedRuntimeUpdate([row], owner, next, now + 24 * 60 * 60_000), undefined);
  const later = { ...row, requestId: 'next-update', details: { ...row.details, version: '0.3.10', startedAt: 200 } };
  assert.equal(confirmedRuntimeUpdate([later, row], owner, next, now), undefined);
});

test('update checkpoints survive restart without claiming a running upgrade or retrying an uncertain write', () => {
  const result = recoverRuntimeUpdate(JSON.parse(JSON.stringify([row])), owner, runtime);
  assert.equal(result?.recoveryRequired, true);
  assert.equal(result?.status, 'installing');
  assert.equal(recoverRuntimeUpdate([row], owner, { ...runtime, version: '0.3.9' }), undefined);
  assert.equal(recoverRuntimeUpdate([row], owner, { ...runtime, version: '0.3.10' }), undefined);
});

test('update recovery is exact scoped to workspace, account, Key, computer and OS', () => {
  for (const field of ['workspaceId', 'userId', 'deviceId', 'installationId'] as const) {
    assert.equal(recoverRuntimeUpdate([row], { ...owner, [field]: 'foreign' }, runtime), undefined);
  }
  assert.equal(recoverRuntimeUpdate([row], owner, { ...runtime, platform: 'windows' }), undefined);
  assert.equal(recoverRuntimeUpdate([{ ...row, details: { version: '0.3.9', status: 'completed' } }], owner, runtime), undefined);
});

test('latest attempt wins independent of SQL row order; completed beats delayed earlier phases', () => {
  const completed = { ...row, details: { ...row.details, status: 'completed' } };
  assert.equal(recoverRuntimeUpdate([completed, row], owner, runtime)?.status, 'completed');
  const failed = { ...row, requestId: 'update-b', details: { ...row.details, status: 'failed', startedAt: 200 } };
  assert.equal(recoverRuntimeUpdate([failed, completed], owner, runtime)?.status, 'failed');
  assert.equal(recoverRuntimeUpdate([failed, completed], owner, runtime)?.recoveryRequired, false);
});

test('disconnected update metadata expires and never crosses an owner boundary', () => {
  const checkpoint = { ...row, details: { ...row.details, fromVersion: '0.3.8', architecture: 'arm64' } };
  const now = Date.parse(row.createdAt) + 1000;
  assert.equal(disconnectedRuntimeUpdate([checkpoint], owner, now)?.runtime.version, '0.3.8');
  assert.equal(disconnectedRuntimeUpdate([checkpoint], owner, now)?.update.recoveryRequired, true);
  for (const field of ['workspaceId', 'userId', 'deviceId', 'installationId'] as const) {
    assert.equal(disconnectedRuntimeUpdate([checkpoint], { ...owner, [field]: 'foreign' }, now), undefined);
  }
  assert.equal(disconnectedRuntimeUpdate([checkpoint], owner, now + 30 * 60_000), undefined);
  assert.equal(disconnectedRuntimeUpdate([row], owner, now), undefined);
});

test('legacy recovery checkpoints from an upgraded resident preserve the originating attempt while disconnected', () => {
  const started = { ...row, details: { ...row.details, architecture: 'arm64', fromVersion: runtime.version, status: 'requested' } };
  const now = Date.parse(started.createdAt) + 500;
  const completed = { ...row, createdAt: new Date(now).toISOString(),
    details: { ...row.details, architecture: 'arm64', fromVersion: '0.3.9', status: 'completed' } };
  const handoff = disconnectedRuntimeUpdate([completed, started], owner, now);
  assert.equal(handoff?.runtime.version, runtime.version);
  assert.equal(handoff?.update.status, 'completed');
  assert.equal(handoff?.update.recoveryRequired, true);
  for (const other of [
    { ...started, requestId: 'foreign' },
    { ...started, workspaceId: 'foreign' },
    { ...started, targetId: 'foreign' },
    { ...started, actorUserId: 'foreign' },
    { ...started, details: { ...started.details, platform: 'windows' } },
    { ...started, details: { ...started.details, installationId: 'other' } },
    { ...started, details: { ...started.details, startedAt: 10 } }
  ]) assert.equal(disconnectedRuntimeUpdate([completed, other], owner, now), undefined);
});

test('a failed update or an unrelated newer version never confirms this installation', () => {
  const now = Date.parse(row.createdAt) + 1000;
  const failed = { ...row, details: { ...row.details, status: 'failed' } };
  assert.equal(confirmedRuntimeUpdate([failed], owner, { ...runtime, version: '0.3.9' }, now), undefined);
  assert.equal(confirmedRuntimeUpdate([row], owner, { ...runtime, version: '0.4.0' }, now), undefined);
});
