import type { OneKeyPresence } from "../oneKeyPresence.js";
import type { LocalAgentService } from "../localAgentService.js";
import type { ExecutionAdapter } from "./registry.js";
import { assertExecutionDispatchRound } from "../executionService.js";

export type ExecutionPresence = Pick<OneKeyPresence, "isConnected" | "supportsLocalAgent" | "startExecution" | "continueExecution" | "cancelExecution"> & { supportsCodex?: OneKeyPresence["supportsCodex"] };
export type LocalExecutor = Pick<LocalAgentService, "cancel"> & {
  start(...args: Parameters<LocalAgentService['start']>): void | Promise<void>;
};

export function executionConnectors(presence: ExecutionPresence, local: LocalExecutor, options: { preferCodex?: boolean } = {}): ExecutionAdapter[] {
  const providers = options.preferCodex ? ["codex", "local_agent"] as const : ["local_agent", "codex"] as const;
  return providers.map(provider => ({
    kind: "execution",
    provider,
    manifest: {
      id: provider, name: provider === "codex" ? "Codex" : "ONE Local Agent", version: "0.2.0", kind: "execution", capabilities: ["execution.start", "execution.continue", "execution.cancel"], auth: "local_runtime",
      security: { trust: "local_execution", transport: "local_transport", access: "user_confirmed_execution", allowedHosts: [] }
    },
    status(db, scope) {
      const device = db.oneKeyDevices.find(item => item.id === scope.deviceId && item.workspaceId === scope.workspaceId && item.userId === scope.userId && item.status === "active");
      if (!device || !presence.isConnected(device.id, scope.installationId)) return { state: "offline", code: "DEVICE_OFFLINE", message: "请将当前账号的 ONE Key 插入这台电脑", evidence: "transport" };
      const isLocal = presence.supportsLocalAgent(device.id, scope.installationId);
      if (provider === "local_agent" ? !isLocal : !(presence.supportsCodex?.(device.id, scope.installationId) ?? !isLocal)) return { state: "unavailable", code: "RUNTIME_NOT_SELECTED", message: "当前启动器没有此执行能力", evidence: "transport" };
      return { state: "transport_ready", code: "TRANSPORT_CONNECTED", message: "本机通道在线；运行环境、账号和目录权限仍需执行时确认", evidence: "transport" };
    },
    async dispatch(action, task, instruction, expectedRound, handoff) {
      if (action === "cancel") {
        if (provider === "local_agent") await local.cancel(task.id, expectedRound);
        else await presence.cancelExecution(task.deviceId, task.id, task.installationId, expectedRound);
        return;
      }
      const round = expectedRound ?? task.reportRound ?? 0;
      assertExecutionDispatchRound(task, round);
      if (provider === "local_agent") await local.start(task.id, action === "continue" ? instruction : undefined, round);
      else if (action === "start") await presence.startExecution(task.deviceId, task.id, task.instruction, task.installationId, round, handoff);
      else await presence.continueExecution(task.deviceId, task.id, instruction!, task.installationId, round, handoff);
    }
  }));
}
