import { createHash } from "node:crypto";
import type { Express, Request, RequestHandler } from "express";
import type { Database } from "./types.js";
import type { Store } from "./db.js";
import { asyncRoute } from "./middleware.js";
import { activeSessionKey, changeKeyAdminAccess, isListedKey, keyAdminAccess, keyAdminChange, keySessionRole } from "./oneKeyAccess.js";
import { revokeDevice } from "./oneKeyService.js";
import { uid } from "./security.js";

// The alias is an administrative lookup key only. It never replaces the serial
// on the USB, in an activation grant, in a challenge or in the membership book.
function legacyNumber(id: string) {
  const suffix = createHash("sha256").update("ONE legacy device v1\0" + id).digest("hex").slice(0, 16);
  return "ONE-USB-L" + suffix.toUpperCase();
}

export function keyDirectory(db: Database, current: string) {
  const accounts = new Map(db.users.map(u => [u.id, u]));
  const issuer = db.oneKeyDevices.find(d => d.id === current);
  const factory = new Set(db.factoryBook?.entries.map(e => e.serial));
  return db.oneKeyDevices.filter(isListedKey).sort((a,b) => b.createdAt.localeCompare(a.createdAt)).map(d => {
    const source = factory.has(d.serialNumber) ? "factory" : d.accessScope === "personal" ? "scan" : "legacy";
    return {
      id: d.id, serialNumber: d.serialNumber, source, isCurrent: d.id === current,
      managementNumber: source === "legacy" ? legacyNumber(d.id) : d.serialNumber,
      workspaceId: d.workspaceId, userId: d.userId, username: accounts.get(d.userId)?.username || "未知用户",
      adminAccess: keyAdminAccess(db, accounts.get(d.userId), d), adminChange: keyAdminChange(db, issuer, d),
      status: d.status, createdAt: d.createdAt, lastUsedAt: d.lastUsedAt, revokedAt: d.revokedAt
    };
  });
}

// Recheck authority on the snapshot used for each directory operation.
function allowed(db: Database, req: Request) {
  const user = db.users.find(u => u.id === req.user!.id && u.enabled && u.defaultWorkspaceId === req.workspaceId);
  const device = user && activeSessionKey(db, user.id, req.workspaceId!, req.oneKeyDeviceId!);
  return user && keySessionRole(db, user, device) === "admin"
    && (device?.accessScope === undefined || device.adminRevision === req.oneKeyAdminRevision)
    && db.workspaces.some(w => w.id === req.workspaceId && w.status === "active" && w.kind !== "company")
    && db.workspaceMembers.some(m => m.workspaceId === req.workspaceId && m.userId === user.id && m.status !== "disabled" && m.role === "owner");
}

export function installKeyManagement(app: Express, admin: readonly RequestHandler[], store: Store) {
  app.get("/api/admin/one-keys", ...admin, asyncRoute(async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const db = await store.read();
    if (!allowed(db, req)) return res.status(403).json({error:"请用管理员 ONE Key 登录。"});
    res.json({devices:keyDirectory(db, req.oneKeyDeviceId!)});
  }));
  // Old tabs must not silently create accounts without a usable login credential.
  app.post(["/api/admin/one-keys", "/api/admin/users"], ...admin, (_req, res) => {
    res.status(410).json({code:"SCAN_ACTIVATION_REQUIRED",error:"手动开户和发盘已下线。请用制作器制盘，用户首次打开后扫码激活。"});
  });
  app.post("/api/admin/one-keys/:id/admin-access", ...admin, asyncRoute(async (req, res) => {
    const { issuerId, serialNumber, revision, enable } = req.body ?? {};
    if (!req.is("application/json") || typeof issuerId !== "string" || typeof serialNumber !== "string" ||
        !Number.isSafeInteger(revision) || revision < 0 || typeof enable !== "boolean")
      return res.status(400).json({ error: "请刷新设备列表后重新确认。" });
    const result = await store.mutate(db => {
      if (!allowed(db, req) || issuerId !== req.oneKeyDeviceId) return;
      return changeKeyAdminAccess(db, { issuer: { kind: "primary", id: issuerId }, targetId: String(req.params.id),
        serialNumber, revision, enable, requestId: res.locals.requestId });
    });
    if (!result) return res.status(403).json({error:"请用原超管 Key 重新登录。"});
    if (result.status !== 200) return res.status(result.status).json({error:result.error});
    res.json({device:result.device});
  }));
  app.post("/api/admin/one-keys/:id/revoke", ...admin, asyncRoute(async (req, res) => {
    const id = String(req.params.id);
    const result = await store.mutate(db => {
      if (!allowed(db, req)) return;
      if (id === req.oneKeyDeviceId) return {status:409,error:"当前正在使用这把 Key。请换另一把管理员 Key 再挂失。"} as const;
      const key = db.oneKeyDevices.find(d => d.id === id);
      if (!key) return {status:404,error:"找不到这把 ONE Key，请刷新设备列表。"} as const;
      const issuer = db.oneKeyDevices.find(d => d.id === req.oneKeyDeviceId);
      if (issuer?.accessScope !== undefined && (key.adminGrant || keyAdminAccess(db, db.users.find(u => u.id === key.userId), key)))
        return {status:403,error:"只有原超管 Key 可以挂失超管设备。"} as const;
      if (key.status === "revoked") return {status:200,device:{id,status:key.status,revokedAt:key.revokedAt}} as const;
      const device = revokeDevice(db, id);
      db.auditLogs.push({id:uid("aud"), actorUserId:req.user!.id, workspaceId:key.workspaceId,
        action:"admin.one_key.revoked", targetType:"one_key_device", targetId:id,
        requestId:res.locals.requestId, createdAt:device.revokedAt});
      return {status:200,device} as const;
    });
    if (!result) return res.status(403).json({error:"请用管理员 ONE Key 登录。"});
    if (result.status !== 200) return res.status(result.status).json({error:result.error});
    res.json({device:result.device});
  }));
}
