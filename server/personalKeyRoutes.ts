import type { Express, RequestHandler } from "express";
import type { Store } from "./db.js";
import { asyncRoute } from "./middleware.js";
import { isListedKey, keyAdminAccess } from "./oneKeyAccess.js";
import { resolveWorkspaceAccess } from "./workspaceAccess.js";

// This view only describes the Keys in the authenticated personal space.
// Management and revocation stay behind the existing admin endpoints.
export function installPersonalKeyRoutes(app: Express, keyAuth: readonly RequestHandler[], store: Pick<Store, "read">) {
  app.get("/api/me/one-keys", ...keyAuth, asyncRoute(async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const db = await store.read();
    const owner = db.users.find(u => u.id === req.user!.id && u.enabled);
    const access = owner && resolveWorkspaceAccess(db, owner, req.workspaceId);
    if (!owner || !access || access.workspace.kind === "company" || access.membership.role !== "owner") {
      return res.status(403).json({ error: "仅个人空间所有者可查看自己的设备" });
    }

    // Recheck the current Key on this snapshot after the live presence check.
    const keys = db.oneKeyDevices.filter(d => d.userId === owner.id && d.workspaceId === access.workspaceId);
    const current = keys.find(d => d.id === req.oneKeyDeviceId && d.status === "active");
    if (!current) {
      return res.status(428).json({ code: "ONE_KEY_REQUIRED", error: "当前设备已失效，请重新登录" });
    }
    const showAdmin = req.user!.role === "admin" && keyAdminAccess(db, owner, current);
    const devices = keys.filter(isListedKey).map(d => ({
      id: d.id, serialNumber: d.serialNumber, status: d.status, current: d.id === req.oneKeyDeviceId,
      accessScope: d.accessScope,
      adminAccess: showAdmin ? keyAdminAccess(db, owner, d) : undefined,
      createdAt: d.createdAt, lastUsedAt: d.lastUsedAt, revokedAt: d.revokedAt
    })).sort((a, b) => Number(b.current) - Number(a.current)
      || Number(a.status === "revoked") - Number(b.status === "revoked")
      || b.createdAt.localeCompare(a.createdAt));
    res.json({ devices });
  }));
}
