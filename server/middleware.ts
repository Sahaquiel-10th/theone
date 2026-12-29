import { NextFunction, Request, Response } from "express";
import { verifyToken } from "./security.js";
import { Role, User } from "./types.js";
import { resolveWorkspaceAccess } from "./workspaceAccess.js";
import type { Store } from "./db.js";
import type { OneKeyPresence } from "./oneKeyPresence.js";
import { validInstallationId } from './oneKeyInstallation.js';
import { activeSessionKey, keySessionRole } from "./oneKeyAccess.js";

declare global {
  namespace Express {
    interface Request {
      user?: User;
      workspaceId?: string;
      oneKeyDeviceId?: string;
      oneKeyInstallationId?: string;
      oneKeyAdminRevision?: number;
      oneRuntimeStatus?: Awaited<ReturnType<OneKeyPresence["runtimeStatus"]>>;
    }
  }
}

type AuthDependencies = { store: Pick<Store, "read">; oneKeyPresence: Pick<OneKeyPresence, "requireProof" | "runtimeStatus"> };

export function auth(secret: string, injected?: AuthDependencies, options?: { runtimeStatusOnly: true } | { executionStopOnly: true }) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    const cookieToken = req.headers.cookie
      ?.split(";")
      .map((item) => item.trim())
      .find((item) => item.startsWith("one_session="))
      ?.slice("one_session=".length);
    let payload: ReturnType<typeof verifyToken> = null;
    try {
      const token = header?.startsWith("Bearer ") ? header.slice(7) : decodeURIComponent(cookieToken || "");
      payload = token ? verifyToken(token, secret) : null;
    } catch {
      // Invalid signatures and malformed cookie encodings are failed authentication.
    }
    if (!payload || payload.scope === 'visitor') return res.status(401).json({ error: "未登录或登录已过期" });

    const dependencies = injected ?? { store: (await import("./db.js")).store, oneKeyPresence: (await import("./runtime.js")).oneKeyPresence };
    const db = await dependencies.store.read();
    const user = db.users.find((item) => item.id === payload.sub && item.enabled);
    if (!user) return res.status(401).json({ error: "账号不可用" });
    // A login in another tab changes the cookie. Never silently execute an old
    // tab's request under the newly logged-in person's account.
    const expectedUser = req.headers["x-one-user"];
    if (expectedUser && expectedUser !== user.id) return res.status(409).json({ error: "登录账号已切换，请重新确认当前页面", code: "SESSION_CHANGED" });

    const requestedWorkspace = payload.workspaceId || req.headers["x-workspace-id"]?.toString();
    const access = resolveWorkspaceAccess(db, user, requestedWorkspace);
    if (!access) return res.status(403).json({ error: "Workspace 不存在或无权访问" });
    const expectedWorkspace = req.headers["x-one-workspace"];
    if (expectedWorkspace && expectedWorkspace !== access.workspaceId) return res.status(409).json({ error: "所在空间已切换，请重新确认当前页面", code: "SESSION_CHANGED" });

    req.user = user;
    req.workspaceId = access.workspaceId;
    req.oneKeyDeviceId = payload.deviceId;
    req.oneKeyInstallationId = payload.installationId;
    req.oneKeyAdminRevision = payload.adminRevision;
    if (payload.deviceId) {
      try {
        const roleBeforeProof = user.role;
        const binding = { deviceId: payload.deviceId, installationId: payload.installationId, userId: user.id, workspaceId: access.workspaceId };
        // Old launchers cannot answer challenges while installing. This one
        // metadata-only route still checks the exact owner, Key and computer.
        // During hand-off it may return a bounded, explicitly disconnected
        // journal entry. That entry is never accepted as business-request proof.
        const stop = options && 'executionStopOnly' in options && options.executionStopOnly && req.method === 'POST'
          && /^\/api\/executions\/[A-Za-z0-9_-]+\/cancel$/.test(req.path);
        if (stop) {
          const device = db.oneKeyDevices.find(d => d.id === payload!.deviceId && d.status === 'active'
            && d.workspaceId === access.workspaceId && d.userId === user.id);
          const taskId = req.path.split('/')[3];
          const task = db.executionTasks.find(t => t.id === taskId && t.workspaceId === access.workspaceId && t.userId === user.id
            && t.deviceId === payload!.deviceId && t.installationId === payload!.installationId);
          // Only reduce an existing, exactly bound task. No private read,
          // new execution or arbitrary endpoint gains a proof exemption.
          if (!device || !validInstallationId(payload.installationId) || !task)
            return res.status(403).json({ error: '无法停止：任务不属于当前账号或这台电脑', code: 'EXECUTION_STOP_FORBIDDEN' });
        } else if (options && 'runtimeStatusOnly' in options && options.runtimeStatusOnly && req.method === "GET" && req.path === "/api/runtime/update") {
          req.oneRuntimeStatus = await dependencies.oneKeyPresence.runtimeStatus(binding);
        } else {
          await dependencies.oneKeyPresence.requireProof({ ...binding, method: req.method, path: req.originalUrl });
        }
        // The browser token and account role alone cannot authorize an admin
        // operation. Cap each session using the Key that just proved presence.
        if (roleBeforeProof === "admin") {
          // A grant can change while waiting for a live signature. Old sessions
          // must never inherit a newly granted (or subsequently reissued) right.
          const current = await dependencies.store.read();
          const device = activeSessionKey(current, user.id, access.workspaceId, payload.deviceId);
          if (!device) return res.status(428).json({ error: "当前 ONE Key 已失效", code: "ONE_KEY_REQUIRED" });
          const actual = current.users.find(u => u.id === user.id && u.enabled);
          if (!actual) return res.status(401).json({ error: "账号不可用", code: "ACCOUNT_UNAVAILABLE" });
          if (actual.role !== roleBeforeProof)
            return res.status(409).json({ error: "账号权限已变化，请重新登录。", code: "SESSION_CHANGED" });
          if (keySessionRole(current, actual, device) !== "admin") req.user = { ...actual, role: "user" };
          else if (device.accessScope === "personal" && (payload.role !== "admin" || payload.adminRevision !== device.adminRevision))
            return res.status(401).json({ error: "设备权限已更新，请从 ONE Key 重新打开。", code: "SESSION_CHANGED" });
        }
      } catch (error) {
        return res.status(428).json({ error: error instanceof Error ? error.message : "请插入 ONE Key", code: error && typeof error === "object" && "code" in error ? error.code : "ONE_KEY_REQUIRED", requestId: res.locals.requestId });
      }
    }
    next();
  };
}

export function requireRole(role: Role) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.user?.role !== role) return res.status(403).json({ error: "权限不足" });
    next();
  };
}

export function requireOneKeySession(req: Request, res: Response, next: NextFunction) {
  if (!req.oneKeyDeviceId) {
    return res.status(428).json({
      error: "请插入 ONE Key，并双击 ONE 图标重新打开",
      code: "ONE_KEY_LOGIN_REQUIRED",
      requestId: res.locals.requestId
    });
  }
  next();
}

export function asyncRoute(fn: (req: Request, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}
