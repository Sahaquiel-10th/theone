import type { Database, OneKeyDevice, Role, User } from "./types.js";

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
export function keySessionRole(user: User, device: OneKeyDevice | undefined): Role {
  return user.role === "admin" && device && device.status === "active" &&
    device.userId === user.id && device.accessScope === undefined ? "admin" : "user";
}
