import type { Database, OneKeyDevice, Role, User } from "./types.js";
import { factorySerial } from "./oneKeyMedia.js";
import { uid } from "./security.js";

// Only hide an old binding after factory verification has returned its
// physical Key to stock. Ordinary lost Keys stay visible for support.
export function isListedKey(d: OneKeyDevice): boolean {
  return !(d.status === "revoked" && d.accessScope === "personal" && d.returnedToStockAt);
}

export function activeSessionKey(db: Database, userId: string, workspaceId: string, deviceId: string) {
  return db.oneKeyDevices.find(d => d.id === deviceId && d.userId === userId &&
    d.workspaceId === workspaceId && d.status === "active");
}

// Old, explicitly provisioned keys have no scope field. An unknown scope must
// never be treated as a full-access key. Never mutate the stored account role.
function eligible(db: Database, u: User, d: OneKeyDevice) {
  return u.enabled && u.role === "admin" && u.id === d.userId && u.defaultWorkspaceId === d.workspaceId &&
    u.wechatBinding?.workspaceId === d.workspaceId &&
    d.status === "active" && d.accessScope === "personal" && factorySerial.test(d.serialNumber) &&
    !!d.volumeUUID && !!d.trustedInstallations?.length && !d.returnedToStockAt &&
    db.workspaces.some(w => w.id === d.workspaceId && w.status === "active" && w.kind !== "company") &&
    db.workspaceMembers.some(m => m.workspaceId === d.workspaceId && m.userId === u.id && m.role === "owner" && m.status !== "disabled");
}

export function keyAdminAccess(db: Database, u: User | undefined, d: OneKeyDevice | undefined) {
  if (!u?.enabled || u.role !== "admin" || !d || d.status !== "active" || u.id !== d.userId) return;
  if (d.accessScope === undefined) return "primary" as const;
  const g = d.adminGrant;
  if (g && g.deviceId === d.id && g.userId === u.id && g.workspaceId === d.workspaceId &&
      Number.isSafeInteger(g.revision) && g.revision > 0 && g.revision === d.adminRevision &&
      (g.issuer?.kind === "operator" || (g.issuer?.kind === "primary" && g.issuer.id && g.issuer.id !== d.id)) &&
      eligible(db, u, d)) return "granted" as const;
}

export function keySessionRole(db: Database, user: User, device: OneKeyDevice | undefined): Role {
  return keyAdminAccess(db, user, device) ? "admin" : "user";
}

export function keyAdminChange(db: Database, issuer: OneKeyDevice | undefined, target: OneKeyDevice) {
  if (!issuer || issuer.id === target.id || issuer.userId !== target.userId ||
      issuer.workspaceId !== target.workspaceId || issuer.accessScope !== undefined) return;
  const user = db.users.find(u => u.id === issuer.userId);
  if (!user || keyAdminAccess(db, user, issuer) !== "primary" || !eligible(db, user, target)) return;
  return { issuerId: issuer.id, revision: target.adminRevision ?? 0 };
}

type Change = {
  issuer: NonNullable<OneKeyDevice["adminGrant"]>["issuer"]; targetId: string; serialNumber: string;
  revision: number; enable: boolean; requestId: string;
};

// HTTP callers can only supply the proven primary Key. The offline operator
// path independently verifies the public key fingerprint under a database lock.
export function changeKeyAdminAccess(db: Database, input: Change) {
  const { issuer, targetId, serialNumber, revision, enable, requestId } = input;
  const target = db.oneKeyDevices.find(d => d.id === targetId);
  const original = db.oneKeyDevices.find(d => d.status === "active" && d.accessScope === undefined &&
    d.userId === target?.userId && d.workspaceId === target?.workspaceId &&
    (issuer.kind === "operator" || d.id === issuer.id));
  const change = target && keyAdminChange(db, original, target);
  if (!target || !change) return { status: 403, error: "仅限原超管 Key 管理本人账号下已验证的设备。" } as const;
  if (serialNumber !== target.serialNumber || revision !== change.revision || !Number.isSafeInteger(revision) ||
      revision < 0 || !Number.isSafeInteger(revision + 1) || typeof enable !== "boolean" || !!target.adminGrant === enable)
    return { status: 409, error: "设备或权限已变化，请刷新后重新核对。" } as const;

  const at = new Date().toISOString();
  const { id, workspaceId, userId } = target;
  target.adminRevision = revision + 1;
  if (enable) target.adminGrant = { deviceId: id, userId, workspaceId, issuer, revision: revision + 1, grantedAt: at };
  else delete target.adminGrant;
  for (const c of db.deviceChallenges) if (c.deviceId === id && !c.usedAt) c.usedAt = at;
  for (const c of db.oneTimeLoginCodes) if (c.deviceId === id && !c.usedAt) c.usedAt = at;
  db.auditLogs.push({
    id: uid("aud"), workspaceId, actorUserId: issuer.kind === "primary" ? userId : undefined,
    action: enable ? "admin.one_key.admin_granted" : "admin.one_key.admin_removed",
    targetType: "one_key_device", targetId: id, details: { issuer, revision: revision + 1 }, requestId, createdAt: at
  });
  return { status: 200, device: { id, adminAccess: enable ? "granted" : null, revision: revision + 1 } } as const;
}
