import {validExecutionFolder,validExecutionThread} from './executionContinuation.js';
import { acceptsMedia } from "./oneKeyMedia.js";
import {executionProjectKey,originalProjectTask,projectFolderKey,projectStorageKey,projectFolderCapability,ProjectFolderError,selectedFolderName} from './projectFolder.js';
import {assertLocalDeviceReadinessScope} from './localDeviceReadiness.js';
import crypto from "node:crypto";
import {proposalMatches,proposalTask,currentCheck,type ProposalOwner} from './localProposal.js';
import { activeMember, companyWorkspace } from "./enterprisePolicy.js";
import type { Server } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import type { Store } from "./db.js";
import { uid } from "./security.js";
import type { CodexGatewayConfiguration } from "./codexGateway.js";
import type { Database, ExecutionTask } from "./types.js";
import type { LocalProposalDispatch } from "./localProposalHandoff.js";
import { appendExecutionEvent, assertExecutionDispatchRound, executionDeliveryPending, executionTerminal, requestExecutionCancellation, saveExecutionReceipt } from "./executionService.js";
import { validInstallationId } from "./oneKeyInstallation.js";
import { compareRuntimeVersions, validRuntimeVersion, type RuntimeArchitecture, type RuntimeIdentity, type RuntimePlatform, type SignedRuntimeUpdate } from "./runtimeUpdate.js";
import { advancesRuntimeUpdate, recoverRuntimeUpdate, disconnectedRuntimeUpdate, confirmedRuntimeUpdate, runtimeProgressForDisplay, runtimeRecoveryReceipt, type UpdateOwner } from './runtimeUpdateRecovery.js';
import { acceptTerminalReceipt, maxTerminalReceiptBytes, parseTerminalReceipt, recordExecutionAttempt, terminalReceiptCapability } from './executionTerminalReceipt.js';

// Signing can include removable-disk I/O and a WAN round trip. A two-second
// deadline disconnected healthy Keys under ordinary device/network contention.
// Each challenge still needs its exact single-use signature; timeout never
// grants access or replays the protected operation.
const proofTimeoutMs = 8000;
// Both launchers wait at most 8 s for the entire handshake. Probing a half-open
// predecessor for another full 8 s makes the first reconnect impossible.
const reconnectProbeMs = 4000;
const authTimeoutMs = 5000;
const updateHeartbeatGraceMs = 30 * 60 * 1000;

type PendingProof = {
  deviceId: string;
  socket: WebSocket;
  nonce: string;
  resolve: () => void;
  reject: (error: Error) => void;
  timeout: NodeJS.Timeout;
};

type PendingLocalRequest = {
  deviceId: string;
  socket: WebSocket;
  taskId: string;
  configuration?: boolean;
  executorProbe?: boolean;
  folder?: boolean;
  change?: boolean;
  preparationPhase?: string;
  previewAction?: 'start' | 'stop' | 'status';
  workspaceId?: string;
  userId?: string;
  resolve: (value: { targetName?: string; output?: string }) => void;
  reject: (error: Error) => void;
  timeout: NodeJS.Timeout;
};

export type RuntimeUpdateProgress = {
  requestId: string;
  status: "requested" | "downloading" | "verifying" | "installing" | "completed" | "failed";
  version: string;
  message?: string;
  updatedAt: string;
  recoveryRequired?: boolean;
};

export type LocalToolName = "list_files" | "read_file" | "search_text" | "write_file" | "replace_in_file" | "run_command";
export type ExecutionTaskBinding={workspaceId:string;userId:string;deviceId:string;installationId:string;taskId:string;targetName:string;providerThreadId?:string;projectKey?:string};
export function executionTaskBinding(task:ExecutionTask,requireThread=false):ExecutionTaskBinding{
  if(!validInstallationId(task.installationId)||!validExecutionFolder(task.targetName)
    ||(requireThread||task.providerThreadId!==undefined)&&!validExecutionThread(task.providerThreadId))throw new OneKeyPresenceError('原任务的目录或会话绑定尚未确认，不会改用当前目录或新会话重跑。请核对原任务后明确重新开始。','LOCAL_TASK_BINDING_REQUIRED');
  return{workspaceId:task.workspaceId,userId:task.userId,deviceId:task.deviceId,installationId:task.installationId,taskId:task.id,targetName:task.targetName,...(task.projectId?{projectKey:projectStorageKey(task)}:{}),...(task.providerThreadId?{providerThreadId:task.providerThreadId}:{})};
}

function checkContinuationBinding(task:ExecutionTask,binding?:ExecutionTaskBinding){
  if(!binding||binding.taskId!==task.id||binding.userId!==task.userId||binding.workspaceId!==task.workspaceId
    ||binding.deviceId!==task.deviceId||binding.installationId!==task.installationId||binding.targetName!==task.targetName
    ||!validExecutionThread(binding.providerThreadId)||binding.providerThreadId!==task.providerThreadId)
    throw new OneKeyPresenceError('原会话或文件夹已变化，请刷新并核对已有结果。本次没有下发到电脑。','LOCAL_TASK_BINDING_REQUIRED');
}

type SocketState = {
  deviceId: string;
  installationId: string;
  authenticated: boolean;
  authChallengeId: string;
  authNonce: string;
  authTimeout: NodeJS.Timeout;
  alive: boolean;
  capabilities: Set<string>;
  runtime?: RuntimeIdentity;
  runtimeOwner?: Pick<UpdateOwner, "userId" | "workspaceId">;
  authenticatedVolume?: string;
  authenticatedPublicKey?: string;
  update?: RuntimeUpdateProgress;
  updateStartedAt?: number;
  updateLoaded?: boolean;
  executorPreparationError?: string;
  removed?: boolean;
  disconnectListeners?: Set<() => void>;
};

type DisconnectReason = 'proof_timeout' | 'heartbeat_timeout' | 'socket_close' | 'socket_error' | 'connection_replaced';

function verifySignature(publicKey: string, nonce: string, signature: string) {
  try {
    return crypto.verify(null, Buffer.from(nonce, "base64url"), publicKey, Buffer.from(signature, "base64url"));
  } catch {
    return false;
  }
}

export class OneKeyPresenceError extends Error {
  constructor(message: string, readonly code = "ONE_KEY_REQUIRED") { super(message); }
}

type LocalReadOnlyProbeOptions={signal?:AbortSignal;timeoutMs?:number};

export class OneKeyPresence {
  private sockets = new Map<string, WebSocket>();
  private states = new WeakMap<WebSocket, SocketState>();
  private pending = new Map<string, PendingProof>();
  private pendingLocal = new Map<string, PendingLocalRequest>();
  private wss?: WebSocketServer;
  private pingTimer?: NodeJS.Timeout;

  constructor(private store: Store) {}

  private codexGateway?: (task: ExecutionTask) => Promise<CodexGatewayConfiguration>;
  configureCodexGateway(prepare: (task: ExecutionTask) => Promise<CodexGatewayConfiguration>) { this.codexGateway = prepare; }

  private async gatewayConfiguration(taskId: string, deviceId: string, installationId: string | undefined, round: number, binding?:ExecutionTaskBinding) {
    if (!this.codexGateway) return undefined;
    const socket = await this.executionSocket(deviceId, taskId, installationId);
    if (!this.states.get(socket)?.capabilities.has("codex_gateway_v1")) throw new Error("请升级 ONE 启动器后使用统一执行接口；不会切换到个人 Codex 账号");
    const task = (await this.store.read()).executionTasks.find(t => t.id === taskId && t.deviceId === deviceId && t.installationId === installationId);
    if (!task) throw new Error("执行任务不存在");
    assertExecutionDispatchRound(task, round);
    if (executionTerminal(task.status)) throw new OneKeyPresenceError('执行已停止或结束，不再启动本机操作');
    if(binding)checkContinuationBinding(task,binding);
    return this.codexGateway(task);
  }

  private updateInProgress(state?: SocketState) {
    return Boolean(state?.update && !state.update.recoveryRequired && !["completed", "failed"].includes(state.update.status)
      && Date.now() - (state.updateStartedAt ?? 0) < updateHeartbeatGraceMs);
  }

  private preserveUpdateTransport(state?: SocketState) {
    // A recovery ACK can also arrive on the *new* resident. Its installation
    // has already been confirmed, so only an old socket needs hand-off grace.
    return this.updateInProgress(state) || Boolean(state?.update?.status === 'completed' && state.runtime
      && compareRuntimeVersions(state.runtime.version, state.update.version) < 0 && !state.update.recoveryRequired && Date.now() - Date.parse(state.update.updatedAt) < 30_000);
  }

  attach(server: Server) {
    this.wss = new WebSocketServer({ server, path: "/api/one-key/launcher" });
    this.wss.on("connection", (socket, request) => void this.accept(socket, request.url || ""));
    this.pingTimer = setInterval(() => {
      for (const socket of this.wss?.clients ?? []) {
        const state = this.states.get(socket);
        if (!state) continue;
        const updateInProgress = this.preserveUpdateTransport(state);
        // Some launchers install synchronously and cannot consume WebSocket pong frames
        // while replacing themselves. Keep only an explicitly requested update alive for
        // a bounded window; ordinary unplug detection still uses the normal heartbeat.
        if (!state.alive && !updateInProgress) { this.remove(socket, 'heartbeat_timeout'); socket.terminate(); continue; }
        state.alive = false;
        socket.ping();
      }
    }, 45_000);
    this.pingTimer.unref();
  }

  async requireProof(params: { deviceId: string; installationId?: string; userId: string; workspaceId: string; method: string; path: string }, options?:LocalReadOnlyProbeOptions & { predecessor?: WebSocket }) {
    options?.signal?.throwIfAborted();
    if (!validInstallationId(params.installationId)) throw new OneKeyPresenceError("请更新 ONE Key 启动器，再从 U 盘双击 ONE 图标登录", "ONE_KEY_UPGRADE_REQUIRED");
    const db = await this.store.read();
    const company = companyWorkspace(db, params.workspaceId);
    if (company && (company.status !== "active" || !activeMember(db, params) || !db.users.some(u=>u.id===params.userId&&u.enabled))) throw new OneKeyPresenceError("公司或成员授权已停止");
    const device = db.oneKeyDevices.find((item) => item.id === params.deviceId && item.status === "active");
    if (!device || device.userId !== params.userId || device.workspaceId !== params.workspaceId) {
      throw new OneKeyPresenceError("ONE Key 已挂失或不属于当前账号");
    }
    const socket = this.sockets.get(device.id);
    if (!socket || socket.readyState !== WebSocket.OPEN) throw new OneKeyPresenceError("请插入 ONE Key");
    if (options?.predecessor && socket !== options.predecessor) throw new OneKeyPresenceError("ONE Key 连接已变更");
    if (this.states.get(socket)?.installationId !== params.installationId) throw new OneKeyPresenceError("请将 ONE Key 插入当前这台电脑");

    const challengeId = uid("prf");
    const nonce = crypto.randomBytes(32).toString("base64url");
    options?.signal?.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const cleanup=()=>{clearTimeout(timeout);this.pending.delete(challengeId);options?.signal?.removeEventListener('abort',abort);};
      const fail=(error:Error)=>{cleanup();reject(error);};
      const abort=()=>fail(new OneKeyPresenceError('本机只读检查已结束','LOCAL_READINESS_ABORTED'));
      const timeout = setTimeout(() => {
        this.pending.delete(challengeId);
        // A half-open socket after sleep must not block its replacement until
        // the next 45-second heartbeat. Never accept the request without proof.
        // Still reject the protected request. Do not destroy an install just
        // because an older synchronous launcher cannot sign during replacement.
        // A replacement probe alone cannot evict the current connection.
        // The candidate must still be live and authorized after the probe.
        if (!options?.predecessor && !this.preserveUpdateTransport(this.states.get(socket))) {
          this.remove(socket, 'proof_timeout');
          socket.terminate();
        }
        fail(new OneKeyPresenceError("ONE Key 未响应，请确认 U 盘仍然插着", options?.predecessor ? "RECONNECT_PROBE_TIMEOUT" : "ONE_KEY_REQUIRED"));
      }, options?.predecessor ? reconnectProbeMs : proofTimeoutMs);
      this.pending.set(challengeId, { deviceId: device.id, socket, nonce, resolve:()=>{cleanup();resolve();}, reject:fail, timeout });
      options?.signal?.addEventListener('abort',abort,{once:true});
      if(options?.signal?.aborted){abort();return;}
      socket.send(JSON.stringify({ type: "request_challenge", challengeId, nonce, method: params.method, path: params.path }), (error) => {
        if (!error) return;
        clearTimeout(timeout);
        this.pending.delete(challengeId);
        this.remove(socket, 'socket_error');
        fail(new OneKeyPresenceError("ONE Key 连接已断开"));
      });
    });
  }

  isConnected(deviceId: string, installationId?: string) {
    const socket = this.sockets.get(deviceId);
    const state = socket ? this.states.get(socket) : undefined;
    return Boolean(validInstallationId(installationId) && socket && socket.readyState === WebSocket.OPEN && state?.authenticated && state.installationId === installationId);
  }

  // Long-poll the exact authenticated socket. A removed or superseded socket
  // wakes every open tab, even when there has not been a business request.
  waitForDisconnect(owner: UpdateOwner, signal: AbortSignal): Promise<"disconnected" | "renew"> {
    const socket = this.sockets.get(owner.deviceId);
    const state = socket && this.states.get(socket);
    if (signal.aborted || !state || !this.isConnected(owner.deviceId, owner.installationId) ||
        state.runtimeOwner?.userId !== owner.userId || state.runtimeOwner.workspaceId !== owner.workspaceId) {
      return Promise.resolve("disconnected");
    }
    const listeners = state.disconnectListeners ??= new Set();
    return new Promise(resolve => {
      const finish = (result: "disconnected" | "renew") => {
        clearTimeout(timer);
        signal.removeEventListener("abort", close);
        listeners.delete(close);
        resolve(result);
      };
      const close = () => finish("disconnected");
      const timer = setTimeout(() => finish("renew"), 20_000);
      signal.addEventListener("abort", close, { once: true });
      listeners.add(close);
    });
  }

  /** Process-local identity for invalidating readiness metadata after socket replacement. */
  readinessConnectionToken(deviceId:string,installationId?:string):object|undefined {
    return this.isConnected(deviceId,installationId)?this.sockets.get(deviceId):undefined;
  }
  readinessBusy(deviceId:string,installationId?:string):boolean {
    const socket=this.readinessConnectionToken(deviceId,installationId) as WebSocket|undefined;
    return !!socket&&(this.preserveUpdateTransport(this.states.get(socket))||[...this.pendingLocal.values()].some(p=>p.socket===socket&&p.configuration&&p.change));
  }
  readinessMetadata(deviceId:string,installationId?:string){
    const socket=this.readinessConnectionToken(deviceId,installationId) as WebSocket|undefined,state=socket?this.states.get(socket):undefined;
    return{platform:state?.runtime?.platform??'unknown' as const,capabilities:{staticPreview:!!state?.capabilities.has('static_preview_v1'),taskDirectoryBinding:!!state?.capabilities.has('task_directory_binding_v1')}};
  }

  supportsLocalAgent(deviceId: string, installationId?: string) {
    const socket = this.sockets.get(deviceId);
    const state = socket ? this.states.get(socket) : undefined;
    return Boolean(this.isConnected(deviceId, installationId) && state?.capabilities.has("local_tools_v1"));
  }

  supportsCodex(deviceId: string, installationId?: string) {
    const socket = this.sockets.get(deviceId), state = socket ? this.states.get(socket) : undefined;
    return Boolean(this.isConnected(deviceId, installationId) && state && (state.capabilities.has("codex_exec_v1") || !state.capabilities.has("local_tools_v1")));
  }

  /** A project never uses an ambient account or an unbound local directory. */
  supportsProjectCodex(deviceId: string, installationId?: string) {
    const socket = this.sockets.get(deviceId);
    const state = socket ? this.states.get(socket) : undefined;
    return Boolean(this.codexGateway && state && this.isConnected(deviceId,installationId) &&
      ['codex_exec_v1','codex_gateway_v1','project_folder_v1','task_directory_binding_v1',terminalReceiptCapability]
        .every(cap => state.capabilities.has(cap)));
  }

  private runtimeConnection(db: Database, owner: UpdateOwner) {
    if (!validInstallationId(owner.installationId)) throw new OneKeyPresenceError('请更新 ONE Key 启动器', 'ONE_KEY_UPGRADE_REQUIRED');
    const device = db.oneKeyDevices.find(item => item.id === owner.deviceId && item.status === 'active'
      && item.userId === owner.userId && item.workspaceId === owner.workspaceId);
    if (!device) throw new OneKeyPresenceError('ONE Key 已挂失或不属于当前账号');
    const socket = this.sockets.get(owner.deviceId);
    if (!socket || !this.isConnected(owner.deviceId, owner.installationId)) return;
    const state = this.states.get(socket)!;
    if (state.runtimeOwner?.userId !== owner.userId || state.runtimeOwner.workspaceId !== owner.workspaceId)
      throw new OneKeyPresenceError('ONE Key 账号已变化，请重新打开 ONE');
    if (!state.updateLoaded && !state.update && state.runtime) {
      state.update = recoverRuntimeUpdate(db.auditLogs ?? [], owner, state.runtime);
      state.updateLoaded = true;
    }
    return { socket, state };
  }

  async runtimeStatus(params: UpdateOwner): Promise<{ runtime?: RuntimeIdentity; update?: RuntimeUpdateProgress; confirmation?: { requestId: string; version: string }; connectionState: 'connected' | 'reconnecting' }> {
    // Use one snapshot for the exact owner, connection, journal and confirmation.
    // A resident may exit or be replaced while an asynchronous DB read is pending.
    const db = await this.store.read();
    const connected = this.runtimeConnection(db, params);
    if (!connected) {
      const saved = disconnectedRuntimeUpdate(db.auditLogs ?? [], params);
      if (saved) return { runtime: saved.runtime, update: runtimeProgressForDisplay(saved.runtime, saved.update),
        confirmation: undefined, connectionState: 'reconnecting' as const };
      throw new OneKeyPresenceError('请将 ONE Key 插入当前这台电脑');
    }
    const { state } = connected;
    if (state.update && !['failed', 'completed'].includes(state.update.status) && !this.updateInProgress(state)) {
      state.update = { ...state.update, recoveryRequired: true };
    }
    return { runtime: state.runtime, update: runtimeProgressForDisplay(state.runtime, state.update),
      confirmation: state.runtime ? confirmedRuntimeUpdate(db.auditLogs ?? [], params, state.runtime) : undefined, connectionState: 'connected' as const };
  }

  private assertRuntimeIdle(db: Database, state: SocketState) {
    const socket = this.sockets.get(state.deviceId);
    if (!socket || !state.authenticated || this.states.get(socket) !== state) throw new OneKeyPresenceError('ONE 更新连接已变更，请检查状态');
    if ([...this.pendingLocal.values()].some(p => p.socket === socket && p.configuration && p.change))
      throw new OneKeyPresenceError('正在更换目录或准备工具，请完成后再更新 ONE', 'ONE_RUNTIME_EXECUTION_BUSY');
    if (db.executionTasks?.some(task => task.deviceId === state.deviceId && task.installationId === state.installationId
      && task.workspaceId === state.runtimeOwner?.workspaceId && task.userId === state.runtimeOwner.userId && !executionTerminal(task.status))) {
      throw new OneKeyPresenceError('这台电脑还有任务在执行。请等任务结束或确认已停止，再回来更新 ONE。', 'ONE_RUNTIME_EXECUTION_BUSY');
    }
  }

  async requestRuntimeUpdate(params: UpdateOwner & { version: string; envelope: SignedRuntimeUpdate; expectedRuntime?: RuntimeIdentity }) {
    const db = await this.store.read();
    const connected = this.runtimeConnection(db, params);
    if (!connected) throw new OneKeyPresenceError('请将 ONE Key 插入当前这台电脑');
    const { socket, state } = connected;
    if (!state.runtime || state.runtime.updateProtocol !== 1 || !state.capabilities.has('runtime_update_v1')) throw new OneKeyPresenceError('当前 ONE 启动器不支持在线更新', 'ONE_RUNTIME_UPDATE_UNSUPPORTED');
    // The POST's status snapshot identifies the socket for which the server
    // selected the artifact. A hand-off must never dispatch into its replacement.
    if (compareRuntimeVersions(state.runtime.version, params.version) >= 0)
      throw new OneKeyPresenceError('当前启动器已达到目标版本，请重新检测连接。', 'ONE_RUNTIME_ALREADY_CURRENT');
    if (params.expectedRuntime && params.expectedRuntime !== state.runtime)
      throw new OneKeyPresenceError('启动器连接已变化，请重新检测连接后再更新。', 'ONE_RUNTIME_UPDATE_CHANGED');
    if (state.update && state.update.status !== 'failed'
      && !(state.update.status === 'completed' && compareRuntimeVersions(params.version, state.update.version) > 0)) return state.update;
    this.assertRuntimeIdle(db, state);
    const requestId = uid('upd');
    const previous = state.update, previousStartedAt = state.updateStartedAt;
    state.updateStartedAt = Date.now();
    state.update = { requestId, status: 'requested', version: params.version, updatedAt: new Date().toISOString() };
    try {
      // Record the exact intent before dispatch, rechecking ownership and live work
      // in the transaction. A rejected preflight has sent nothing and must not stick.
      await this.checkpointUpdate(state);
    } catch (error) {
      if (state.update?.requestId === requestId) {
        state.update = previous;
        state.updateStartedAt = previousStartedAt;
      }
      throw error;
    }
    try {
      if (this.sockets.get(params.deviceId) !== socket || !state.authenticated) throw new OneKeyPresenceError('ONE 更新连接已变更');
      await new Promise<void>((resolve, reject) => socket.send(JSON.stringify({ type: 'update_install', requestId, envelope: params.envelope }), error => error ? reject(new OneKeyPresenceError('ONE 更新连接已断开')) : resolve()));
    } catch (error) {
      state.update = { ...state.update, recoveryRequired: true, message: '更新指令状态未确认，请检查连接' };
      throw error;
    }
    return state.update;
  }

  private async checkpointUpdate(state: SocketState, fromVersion?: string) {
    const { update: progress, runtime, updateStartedAt, runtimeOwner } = state;
    if (!progress || !runtime || !runtimeOwner) throw new OneKeyPresenceError('启动器更新信息不完整');
    await this.store.mutate(db => {
      const device = db.oneKeyDevices.find(item => item.id === state.deviceId && item.status === 'active'
        && item.workspaceId === runtimeOwner.workspaceId && item.userId === runtimeOwner.userId);
      if (!device) throw new OneKeyPresenceError('ONE Key 已挂失或不属于当前账号');
      if (progress.status === 'requested') this.assertRuntimeIdle(db, state);
      db.auditLogs.push({ id: uid('aud'), workspaceId: device.workspaceId, actorUserId: device.userId,
        action: 'one_runtime.update.checkpoint', targetType: 'one_key_device', targetId: device.id,
        requestId: progress.requestId, createdAt: progress.updatedAt,
        details: { installationId: state.installationId, platform: runtime.platform, architecture: runtime.architecture, fromVersion: fromVersion ?? runtime.version, version: progress.version,
          status: progress.status, startedAt: updateStartedAt } });
    });
  }

  async prepareLocalExecution(deviceId: string, taskId: string, installationId?: string) {
    const requestId = uid("loc");
    return this.localRequest(deviceId, taskId, requestId, { type: "local_prepare", taskId, requestId }, 120_000, installationId);
  }

  private requireProjectSupport(socket:WebSocket,projectKey?:string) {
    if(projectKey&&!this.states.get(socket)?.capabilities.has(projectFolderCapability))
      throw new OneKeyPresenceError('请先更新 ONE 启动器，再选择本项目的工作文件夹。','ONE_KEY_UPGRADE_REQUIRED');
  }

  async localConfiguration(scope: { deviceId: string; installationId?: string; workspaceId: string; userId: string; projectId?: string }, change: boolean, options?:LocalReadOnlyProbeOptions) {
    if(change&&options)throw new Error('只读探测不能更换工作文件夹');
    await this.requireProof({ ...scope, method: change ? "POST" : "GET", path: "/api/me/local-device" },options);
    const socket = await this.ownedSocket(scope);
    const db = await this.store.read();
    const projectKey=projectFolderKey(db,scope);
    const result = await this.requestFolder(db, scope, socket, projectKey, change, options);
    if(projectKey){
      projectFolderKey(await this.store.read(),scope);
      if(await this.ownedSocket(scope)!==socket)throw new OneKeyPresenceError('本机连接已变更，请重新检查');
    }
    return result;
  }

  private checkFolderRequest(db: Database, scope: UpdateOwner, socket: WebSocket, projectKey: string | undefined, change: boolean) {
    const state = this.states.get(socket);
    const device = db.oneKeyDevices.find(item => item.id === scope.deviceId && item.status === 'active');
    if (!device || device.userId !== scope.userId || device.workspaceId !== scope.workspaceId ||
        this.readinessConnectionToken(scope.deviceId,scope.installationId) !== socket || !state?.authenticated)
      throw new OneKeyPresenceError('本机连接已变更，请重新检查');
    if (!state.capabilities.has('local_configuration_v1')) throw new OneKeyPresenceError('此启动器尚不支持目录设置，请先升级 ONE','ONE_KEY_UPGRADE_REQUIRED');
    this.requireProjectSupport(socket,projectKey);
    if (change && this.preserveUpdateTransport(state)) throw new ProjectFolderError('正在更新 ONE，请连接新版后再选择工作目录。','PROJECT_FOLDER_BUSY');
    if (change && db.executionTasks.some(t => t.deviceId === scope.deviceId && t.installationId === scope.installationId && !executionTerminal(t.status))) throw new ProjectFolderError('本机还有任务在执行，请停止或等结束后选择目录。','PROJECT_FOLDER_BUSY');
    if (change && [...this.pendingLocal.values()].some(p => p.socket === socket && p.configuration && p.change)) throw new ProjectFolderError('本机正在设置或准备工具，请完成后再选择目录。','PROJECT_FOLDER_BUSY');
    return {state, device};
  }

  private requestFolder(db: Database, scope: UpdateOwner, socket: WebSocket, projectKey: string | undefined, change: boolean, options?: LocalReadOnlyProbeOptions) {
    this.checkFolderRequest(db, scope, socket, projectKey, change);
    const requestId = uid("cfg");
    options?.signal?.throwIfAborted();
    return this.configurationResult(requestId,{deviceId:scope.deviceId,socket,taskId:'device_settings',configuration:true,folder:true,change,workspaceId:scope.workspaceId,userId:scope.userId},
      {type:'local_configuration',taskId:'device_settings',requestId,change,projectKey},options?.timeoutMs??120_000,'本机目录设置未返回，请检查电脑上的选择窗口',options?.signal);
  }

  /** Only this operation can address a not-yet-persisted grant. The fresh ID
   * stays private until commit. A cancelled or failed attempt cannot turn the
   * launcher's local preference into a usable project or a default grant. */
  async createProjectFromFolder(owner: UpdateOwner, name?: string, signal?: AbortSignal) {
    const {workspaceId, userId, deviceId, installationId} = owner;
    const scope = {workspaceId, userId, deviceId, installationId};
    const socket = await this.ownedSocket(scope);
    const id = uid('fld');
    const key = projectStorageKey({...scope, projectId: id});
    if (!key) throw new ProjectFolderError('未能确认新项目，请重新打开 ONE。');
    const proof = () => this.requireProof({...scope, method:'POST', path:'/api/projects/from-folder'}, {signal});
    const verify = (db: Database) => {
      signal?.throwIfAborted();
      const {state, device} = this.checkFolderRequest(db, scope, socket, key, true);
      if (state.runtimeOwner?.workspaceId !== workspaceId || state.runtimeOwner.userId !== userId ||
          state.deviceId !== deviceId || state.authenticatedPublicKey !== device.publicKey ||
          state.authenticatedVolume !== device.volumeUUID ||
          !acceptsMedia(device, state.installationId, state.authenticatedVolume))
        throw new OneKeyPresenceError('请重新插入原来的 ONE Key，确认这台电脑后再创建项目。');
      if (!state.runtime) throw new OneKeyPresenceError('请先更新 ONE 启动器。', 'ONE_KEY_UPGRADE_REQUIRED');
      if (assertLocalDeviceReadinessScope(db, scope).busy)
        throw new ProjectFolderError('请先核对本机任务的执行状态，结束后再选择文件夹。');
      if (db.conversationFolders.some(f => f.id === id) || db.conversations.some(c => c.folderId === id) ||
          db.executionTasks.some(t => t.projectId === id))
        throw new ProjectFolderError('项目编号已存在，未创建新项目。');
      return state.runtime.platform;
    };
    await proof();
    const before = await this.store.read();
    const platform = verify(before);
    let chosen: string | undefined;
    try {
      chosen = (await this.requestFolder(before, scope, socket, key, true, {signal})).targetName;
    } catch (error) {
      if (error instanceof ProjectFolderError || error instanceof OneKeyPresenceError) throw error;
      if (error instanceof Error && /已取消选择|没有选择本地文件夹/.test(error.message))
        throw new ProjectFolderError('已取消选择，未创建项目。', 'PROJECT_FOLDER_CANCELLED');
      if (error instanceof Error && /选择窗口|正在选择|还有一个文件夹/.test(error.message))
        throw new ProjectFolderError('请先完成或取消电脑上已打开的文件夹选择窗口。','PROJECT_FOLDER_BUSY');
      throw new ProjectFolderError('未创建项目。请改选一个允许 ONE 读写的具体文件夹。');
    }
    const folderName = selectedFolderName(chosen, platform);
    // A native picker may have been open for two minutes. Check presence
    // again and independently read back the exact newly saved preference.
    await proof();
    const after = await this.store.read();
    verify(after);
    let confirmed: string | undefined;
    try {
      confirmed = (await this.requestFolder(after, scope, socket, key, false, {signal, timeoutMs: 8_000})).targetName;
    } catch {
      throw new ProjectFolderError('未能核对文件夹，未创建项目。请检查原盘和电脑连接。');
    }
    if (chosen !== confirmed) throw new ProjectFolderError('文件夹已变化，未创建项目。请重新选择。');
    return this.store.mutate(db => {
      verify(db);
      const project = {id, workspaceId, userId, name: name || folderName, createdAt: new Date().toISOString()};
      db.conversationFolders.push(project);
      return project;
    });
  }

  private configurationResult(requestId:string,pending:Omit<PendingLocalRequest,'resolve'|'reject'|'timeout'>,message:Record<string,unknown>,timeoutMs:number,timeoutMessage:string,signal?:AbortSignal){
    signal?.throwIfAborted();
    return new Promise<{targetName?:string;output?:string}>((resolve,reject)=>{
      const cleanup=()=>{clearTimeout(timeout);this.pendingLocal.delete(requestId);signal?.removeEventListener('abort',abort);};
      const fail=(error:Error)=>{cleanup();reject(error);};
      const abort=()=>fail(new OneKeyPresenceError('本机只读检查已结束','LOCAL_READINESS_ABORTED'));
      const timeout=setTimeout(()=>fail(pending.folder && pending.change
        ? new ProjectFolderError('选择超时。请先关闭电脑上的选择窗口，重新检查后再选择。','PROJECT_FOLDER_TIMEOUT')
        : new OneKeyPresenceError(timeoutMessage)),timeoutMs);
      this.pendingLocal.set(requestId,{...pending,resolve:value=>{cleanup();resolve(value);},reject:fail,timeout});
      signal?.addEventListener('abort',abort,{once:true});
      if(signal?.aborted){abort();return;}
      pending.socket.send(JSON.stringify(message),error=>{if(error)fail(new OneKeyPresenceError('本机连接已断开'));});
    });
  }

  /** The caller never specifies a file or a URL. Read the one deliverable
   * named in this task round, in the original installation and working root. */
  async inspectProposal(scope:ProposalOwner,task:ExecutionTask,open:boolean) {
    await this.requireProof({...scope,method:'POST',path:`/api/executions/${task.id}/proposal`});
    const socket=await this.ownedSocket(scope), state=this.states.get(socket)!;
    const database=await this.store.read();
    const latest=proposalTask(database,scope,task.id,task.reportRound??0);
    if(!latest?.proposal||!proposalMatches(task,latest))throw new Error('proposal_changed');
    const bound=originalProjectTask(database,latest);
    this.requireProjectSupport(socket,projectStorageKey(bound));
    if(!state.capabilities.has('proposal_review_v1')||!state.capabilities.has('task_directory_binding_v1'))
      throw new Error('proposal_upgrade');
    if([...this.pendingLocal.values()].some(p=>p.socket===socket&&(p.change||p.previewAction&&p.previewAction!=='status')))throw new Error('proposal_busy');
    const check=currentCheck(latest);
    if(open&&!check)throw new Error('proposal_changed');
    const requestId=uid('prv');
    const response=await this.configurationResult(requestId,{deviceId:scope.deviceId,socket,taskId:task.id,configuration:true,
      previewAction:open?'start':'status',userId:scope.userId,workspaceId:scope.workspaceId},
      {type:open?'proposal_open':'proposal_review',taskId:task.id,requestId,taskBinding:executionTaskBinding(bound),
        previewPath:latest.proposal.path,proposalDigest:open?check!.digest:undefined},
      35_000,'proposal_timeout');
    if(await this.ownedSocket(scope)!==socket)throw new Error('proposal_changed');
    return response.output??'';
  }


  async staticPreview(scope: { deviceId: string; installationId?: string; workspaceId: string; userId: string }, taskId: string, action: 'start' | 'stop' | 'status', path?: string) {
    await this.requireProof({ ...scope, method: 'POST', path: `/api/executions/${taskId}/preview` });
    if (!['start', 'stop', 'status'].includes(action)) throw new OneKeyPresenceError('无效预览操作');
    const socket = await this.ownedSocket(scope), state = this.states.get(socket)!;
    const database=await this.store.read();
    const task = database.executionTasks.find(t => t.id === taskId && t.workspaceId === scope.workspaceId && t.userId === scope.userId && t.deviceId === scope.deviceId && t.installationId === scope.installationId);
    if (!task) throw new OneKeyPresenceError('执行任务不存在或不属于当前电脑');
    if (!executionTerminal(task.status)) throw new OneKeyPresenceError('请等本机任务结束后再打开预览');
    if (!state.capabilities.has('static_preview_v1')) throw new OneKeyPresenceError('请升级 ONE 启动器后使用静态网页预览');
    if(action==='start'&&!state.capabilities.has('task_directory_binding_v1'))throw new OneKeyPresenceError('请升级 ONE 启动器后预览原任务文件；不会改用当前工作文件夹。','ONE_KEY_UPGRADE_REQUIRED');
    if (action === 'status' && !state.capabilities.has('static_preview_status_v1')) return {status: 'unknown' as const};
    if (action === 'start' && (typeof path !== 'string' || path.length > 500 || path.startsWith('/') || path.includes('\\') || path.includes('\0') || path.split('/').some(p => !p || p.startsWith('.')) || !/\.html?$/i.test(path))) throw new OneKeyPresenceError('请输入授权目录内的 HTML 相对路径');
    if ([...this.pendingLocal.values()].some(p => p.socket === socket && p.configuration && p.change)) throw new OneKeyPresenceError('本机正在更换目录或准备工具');
    if ([...this.pendingLocal.values()].some(p => p.socket === socket && p.previewAction && p.previewAction !== 'status')) throw new OneKeyPresenceError('正在确认预览操作，请稍后再试');
    const taskBinding=action==='start'?executionTaskBinding(originalProjectTask(database,task)):undefined;
    this.requireProjectSupport(socket,taskBinding?.projectKey);
    const requestId = uid('preview');
    const result = await new Promise<{targetName?: string; output?: string}>((resolve, reject) => {
      const timeout = setTimeout(() => { this.pendingLocal.delete(requestId); reject(new OneKeyPresenceError('预览请求未确认，请重试停止或重新连接')); }, 15_000);
      this.pendingLocal.set(requestId, {deviceId: scope.deviceId, socket, taskId, configuration: true, previewAction: action, workspaceId: scope.workspaceId, userId: scope.userId, resolve, reject, timeout});
      socket.send(JSON.stringify({type: `preview_${action}`, taskId, requestId, previewPath: path,taskBinding}), error => {
        if (error) { clearTimeout(timeout); this.pendingLocal.delete(requestId); reject(new OneKeyPresenceError('本机连接已断开')); }
      });
    });
    if (await this.ownedSocket(scope) !== socket || !(await this.store.read()).executionTasks.some(t => t.id === taskId && t.workspaceId === scope.workspaceId && t.userId === scope.userId && t.deviceId === scope.deviceId && t.installationId === scope.installationId)) throw new OneKeyPresenceError('预览确认期间本机连接或任务归属已变化');
    if (action === 'stop') return {status: 'stopped' as const};
    const url = result.output || '';
    if (action === 'status' && !url) return {status: 'stopped' as const};
    const address = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/[a-f0-9]{32}\/[A-Za-z0-9._~%\-]+$/.exec(url);
    if (!address || Number(address[1]) > 65535) throw new OneKeyPresenceError('本机未返回有效预览地址');
    return {status: 'ready' as const, url};
  }

  async managedExecutor(scope: { deviceId: string; installationId?: string; workspaceId: string; userId: string },
    catalog: (runtime: RuntimeIdentity) => { envelope: SignedRuntimeUpdate; version: string; size: number } | undefined, install = false, managedEnabled = true, options?:LocalReadOnlyProbeOptions) {
    if(install&&options)throw new Error('只读探测不能准备执行工具');
    await this.requireProof({ ...scope, method: install ? 'POST' : 'GET', path: '/api/me/executor' },options);
    const socket = await this.ownedSocket(scope), state = this.states.get(socket)!;
    // Windows file tools are built into the authenticated launcher, not a Mac
    // Codex installation. Checking them must not require/download that catalog.
    if (state.runtime?.platform === 'windows' && state.capabilities.has('local_tools_v1')) {
      return { available: true, preparing: false, installedSource: 'builtin' as const,
        installedVersion: state.runtime.version, version: state.runtime.version,
        message: '内置文件工具随 ONE 启动器提供，可在已授权的工作文件夹内读写文件。' };
    }
    if (!managedEnabled) {
      if (install) throw new OneKeyPresenceError('统一工程执行尚未开放，现有文件工具仍可用');
      return { available: false, message: '统一工程执行正在准备，现有文件工具仍可用' };
    }
    if (!state.runtime || state.runtime.platform !== 'macos' || !state.capabilities.has('managed_codex_v1')) {
      if (install) throw new OneKeyPresenceError('请先升级 ONE 启动器，当前版本不支持一键准备执行工具');
      return { available: false, message: '当前启动器尚不支持一键准备；现有文件工具仍可用' };
    }
    const release = catalog(state.runtime);
    if (!release) {
      if (install) throw new Error('执行工具尚未发布，请稍后再试');
      return { available: false, message: '执行工具正在准备发布；现有文件工具仍可用' };
    }
    const pending = [...this.pendingLocal.values()].find(p => p.socket === socket && p.configuration && p.change);
    if (pending) {
      if (install) throw new OneKeyPresenceError('正在准备工具或更换工作目录，请完成后再试');
      return { available: true, preparing: true, phase: pending.preparationPhase, version: release.version, size: release.size };
    }
    // Re-probe on a user-initiated POST too. An old browser tab must not
    // replace a user-owned installation or dispatch a same/older release.
    // The launcher independently rechecks these constraints before download.
    const probeId = uid('probe');
    const result = await this.configurationResult(probeId, {deviceId:scope.deviceId,socket,taskId:'device_settings',
      configuration:true,executorProbe:true,change:false,workspaceId:scope.workspaceId,userId:scope.userId},
      {type:'executor_status',requestId:probeId},options?.timeoutMs??(install?12_000:60_000),
      '未能核对本机工具版本，请重新检查。',options?.signal);
    if ((result.output && !validRuntimeVersion(result.output)) || (!result.output && result.targetName))
      throw new OneKeyPresenceError('没有收到有效的本机工具版本，请重新检查。');
    const installedVersion = result.output || undefined;
    // Only an explicit managed source is eligible for updates. Older probes
    // without a source may still run, but are never a target for replacement.
    const installedSource = installedVersion
      ? result.targetName === 'managed' ? 'managed' as const : 'existing' as const
      : undefined;
    const updateAvailable = installedSource==='managed' && !!installedVersion && compareRuntimeVersions(installedVersion, release.version)<0;
    if (!install || (installedVersion && !updateAvailable)) {
      return { available:true, preparing:false, version:release.version, size:release.size,
        installedVersion, installedSource, updateAvailable,
        error: installedVersion ? undefined : state.executorPreparationError,
        preparationWarning:updateAvailable&&state.executorPreparationError?'上次执行工具更新未完成，原版本仍可使用。':undefined };
    }
    const db = await this.store.read();
    if (this.preserveUpdateTransport(state) || db.executionTasks.some(t => t.deviceId === scope.deviceId && t.installationId === scope.installationId && !executionTerminal(t.status)))
      throw new OneKeyPresenceError('本机正在执行任务或更新 ONE，请完成后再准备工具');
    if ([...this.pendingLocal.values()].some(p => p.socket === socket && p.configuration && p.change))
      throw new OneKeyPresenceError('正在准备工具或更换工作目录，请完成后再试');
    if (this.sockets.get(scope.deviceId) !== socket || !state.authenticated) throw new OneKeyPresenceError('本机连接已变更，请重新检查');
    const requestId = uid('prep');
    state.executorPreparationError = undefined;
    const response=this.configurationResult(requestId,{deviceId:scope.deviceId,socket,taskId:'device_settings',configuration:true,change:true,preparationPhase:'checking',workspaceId:scope.workspaceId,userId:scope.userId},
      {type:'executor_prepare',requestId,envelope:release.envelope},540_000,'工具准备尚未返回；请重新检查状态，不会自动执行任务');
    // Downloads may outlive an HTTP proxy timeout. Acknowledge dispatch now;
    // status polling checks the actual installed tool, never repeats install.
    void response.catch(error => { state.executorPreparationError = error instanceof Error ? error.message.slice(0, 1000) : '准备未完成，请重新检查'; });
    return { available: true, preparing: true, phase: 'checking', version: release.version, size: release.size };
  }

  async executeLocalTool(deviceId: string, taskId: string, tool: LocalToolName, args: Record<string, unknown>, installationId?: string) {
    const requestId = uid("tol");
    return this.localRequest(deviceId, taskId, requestId, { type: "tool_request", taskId, requestId, tool, arguments: args }, 190_000, installationId);
  }

  async startExecution(deviceId: string, taskId: string, instruction: string, installationId?: string, expectedRound?: number, handoff?: LocalProposalDispatch) {
    const db = await this.store.read();
    const task=db.executionTasks.find(t=>t.id===taskId&&t.deviceId===deviceId&&t.installationId===installationId);
    const round = expectedRound ?? task?.reportRound ?? 0;
    if (task) assertExecutionDispatchRound(task, round);
    const taskBinding=task?.targetName?executionTaskBinding(task):undefined;
    if(taskBinding){const socket=await this.executionSocket(deviceId,taskId,installationId);if(!this.states.get(socket)?.capabilities.has('task_directory_binding_v1'))throw new OneKeyPresenceError('请升级 ONE 启动器后沿用原任务目录。','ONE_KEY_UPGRADE_REQUIRED');}
    const gateway = await this.gatewayConfiguration(taskId, deviceId, installationId, round);
    await this.sendToDevice(deviceId, taskId, installationId, { type: "execution_start", taskId, instruction, round, gateway,taskBinding },handoff);
  }

  async continueExecution(deviceId: string, taskId: string, instruction: string, installationId?: string, expectedRound?: number, handoff?: LocalProposalDispatch) {
    const db = await this.store.read();
    const task=db.executionTasks.find(t=>t.id===taskId&&t.deviceId===deviceId&&t.installationId===installationId);
    const socket=await this.executionSocket(deviceId,taskId,installationId);
    if(!this.states.get(socket)?.capabilities.has('task_directory_binding_v1'))throw new OneKeyPresenceError('请升级 ONE 启动器后继续原任务；不会改用当前目录或新会话。','ONE_KEY_UPGRADE_REQUIRED');
    if(!task)throw new OneKeyPresenceError('执行任务不存在');
    const round = expectedRound ?? task.reportRound ?? 0;
    assertExecutionDispatchRound(task, round);
    const taskBinding=executionTaskBinding(task,true);
    const gateway = await this.gatewayConfiguration(taskId, deviceId, installationId, round, taskBinding);
    await this.sendToDevice(deviceId, taskId, installationId, { type: "execution_continue", taskId, instruction, round, gateway,taskBinding },handoff);
  }

  async cancelExecution(deviceId: string, taskId: string, installationId?: string, expectedRound?: number) {
    if (!validInstallationId(installationId)) throw new OneKeyPresenceError('请更新 ONE Key 启动器');
    // A durable commit may await I/O while other requests are registered.
    // Stop only the execution requests that belonged to this call's original
    // snapshot, never a newer round or an independent preview/configuration.
    const socketAtStop = this.sockets.get(deviceId);
    const pendingAtStop = [...this.pendingLocal.entries()].filter(([, pending]) => socketAtStop
      && pending.socket === socketAtStop && pending.deviceId === deviceId && pending.taskId === taskId
      && !pending.configuration && !pending.previewAction);
    let cancellation: { attemptId?: string; round: number } | undefined;
    await this.store.mutate(db => {
      const task = db.executionTasks.find(t => t.id === taskId && t.deviceId === deviceId && t.installationId === installationId);
      const device = db.oneKeyDevices.find(d => d.id === deviceId && d.status === 'active');
      if (!device || !task || task.workspaceId !== device.workspaceId || task.userId !== device.userId) throw new OneKeyPresenceError('执行任务不属于当前 ONE Key 或这台电脑');
      cancellation = requestExecutionCancellation(db, task, new Date().toISOString(), expectedRound);
    });
    if (!cancellation) return;
    const socket = this.sockets.get(deviceId);
    if (socket && this.isConnected(deviceId, installationId)) socket.send(JSON.stringify({ type: "execution_cancel", taskId, ...cancellation }));
    for (const [id, pending] of pendingAtStop) if (this.pendingLocal.get(id) === pending) {
      clearTimeout(pending.timeout); this.pendingLocal.delete(id); pending.reject(new Error("执行已停止"));
    }
  }

  async close() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    for (const proof of this.pending.values()) { clearTimeout(proof.timeout); proof.reject(new Error("服务已关闭")); }
    this.pending.clear();
    for (const pending of this.pendingLocal.values()) { clearTimeout(pending.timeout); pending.reject(new Error("服务已关闭")); }
    this.pendingLocal.clear();
    await new Promise<void>((resolve) => this.wss ? this.wss.close(() => resolve()) : resolve());
  }

  private async accept(socket: WebSocket, rawUrl: string) {
    const query = new URL(rawUrl, "http://localhost").searchParams;
    const deviceId = query.get("deviceId")?.trim() || "";
    const installationId = query.get("installationId");
    if (!validInstallationId(installationId)) { socket.close(4006, "ONE launcher update required"); return; }
    const db = await this.store.read();
    const device = db.oneKeyDevices.find((item) => item.id === deviceId && item.status === "active");
    if (!device) { socket.close(4003, "ONE Key unavailable"); return; }

    const authChallengeId = uid("wsa");
    const authNonce = crypto.randomBytes(32).toString("base64url");
    const state: SocketState = {
      deviceId,
      installationId,
      authenticated: false,
      authChallengeId,
      authNonce,
      alive: true,
      authTimeout: setTimeout(() => socket.close(4008, "Authentication timeout"), authTimeoutMs),
      capabilities: new Set()
    };
    this.states.set(socket, state);
    socket.on("pong", () => { state.alive = true; });
    socket.on("message", (data) => void this.message(socket, data.toString()));
    socket.on("close", code => this.remove(socket, 'socket_close', code));
    socket.on("error", () => this.remove(socket, 'socket_error'));
    socket.send(JSON.stringify({ type: "auth_challenge", challengeId: authChallengeId, nonce: authNonce }));
  }

  private async message(socket: WebSocket, raw: string) {
    const state = this.states.get(socket);
    if (!state) return;
    let message: {
      type?: string; volumeUUID?: unknown; challengeId?: string; signature?: string; taskId?: string;
      kind?: string; text?: string; providerThreadId?: string; targetName?: string; status?: string; round?: number;
      requestId?: string; ok?: boolean; output?: string; error?: string; capabilities?: unknown;
      platform?: unknown; architecture?: unknown; launcherVersion?: unknown; updateProtocol?: unknown; version?: unknown; attemptId?: string; state?: string;
    };
    try { message = JSON.parse(raw); } catch { socket.close(4000, "Invalid message"); return; }
    if (message.type === "auth_response" && !state.authenticated && state.authChallengeId && message.challengeId === state.authChallengeId && message.signature) {
      // Consume before the first await so concurrent frames cannot race to install the same socket.
      state.authChallengeId = "";
      const db = await this.store.read();
      if (state.removed || socket.readyState !== WebSocket.OPEN) return;
      const device = db.oneKeyDevices.find((item) => item.id === state.deviceId && item.status === "active");
      if (!device || !acceptsMedia(device, state.installationId, message.volumeUUID) || !verifySignature(device.publicKey, state.authNonce, message.signature)) { socket.close(4003, "Invalid signature"); return; }
      clearTimeout(state.authTimeout);
      state.runtimeOwner = {userId: device.userId, workspaceId: device.workspaceId};
      state.authenticatedVolume = device.volumeUUID;
      state.authenticatedPublicKey = device.publicKey;
      state.capabilities = new Set(Array.isArray(message.capabilities) ? message.capabilities.filter((item): item is string => typeof item === "string").slice(0, 20) : []);
      if ((message.platform === "macos" || message.platform === "windows")
        && (["arm64", "x86_64", "amd64"] as unknown[]).includes(message.architecture)
        && validRuntimeVersion(message.launcherVersion)
        && message.updateProtocol === 1) {
        state.runtime = { platform: message.platform as RuntimePlatform, architecture: message.architecture as RuntimeArchitecture, version: message.launcherVersion, updateProtocol: 1 };
      }
      const previous = this.sockets.get(state.deviceId);
      if (previous && previous !== socket) {
        const previousState = this.states.get(previous);
        const sameComputer = previousState?.installationId === state.installationId;
        let stale = false;
        const keepPrevious = Boolean(sameComputer && previousState?.authenticated && (
          previousState.runtime && state.runtime
            ? compareRuntimeVersions(previousState.runtime.version, state.runtime.version) >= 0
            : Boolean(previousState.runtime) || !state.runtime
        ));
        if (keepPrevious) {
          if (this.preserveUpdateTransport(previousState)) {
            socket.close(4009, "ONE update is in progress on this computer");
            return;
          }
          try {
            await this.requireProof({ deviceId: device.id, installationId: state.installationId, userId: device.userId, workspaceId: device.workspaceId, method: "GET", path: "/presence/reconnect" }, { predecessor: previous });
            socket.close(4009, "ONE is already connected on this computer");
            return;
          } catch (error) {
            stale = error instanceof OneKeyPresenceError && error.code === "RECONNECT_PROBE_TIMEOUT";
            const current = (await this.store.read()).oneKeyDevices.find(item => item.id === state.deviceId && item.status === 'active');
            if (!current || current.userId !== state.runtimeOwner.userId || current.workspaceId !== state.runtimeOwner.workspaceId ||
                current.publicKey !== state.authenticatedPublicKey || !acceptsMedia(current, state.installationId, message.volumeUUID)) {
              socket.close(4003, "ONE Key unavailable");
              return;
            }
            // Only replace the stale socket observed above; a concurrent
            // authenticated replacement must not be overwritten by this one.
            if (this.preserveUpdateTransport(previousState) || (this.sockets.get(state.deviceId) && this.sockets.get(state.deviceId) !== previous)) {
              socket.close(4010, "Retry connection");
              return;
            }
          }
        }
        if (state.removed || socket.readyState !== WebSocket.OPEN) return;
        if (stale) {
          // An unresponsive predecessor is not a launcher upgrade. Keep the
          // existing interruption classification for receipt reconciliation.
          this.remove(previous, 'proof_timeout');
          previous.terminate();
        } else {
          this.remove(previous, 'connection_replaced');
          // A different computer must remain able to resume after reinsertion.
          previous.close(previousState?.installationId === state.installationId ? 4009 : 4001, "Another launcher connected");
        }
        // No await between removing the predecessor and publishing the new
        // socket. A queued audit write must not leave a gap or resurrect a
        // dropped socket over a newer authenticated connection.
        void this.store.mutate((mutable) => mutable.auditLogs.push({
          id: uid("aud"), workspaceId: device.workspaceId, actorUserId: device.userId,
          action: "one_key.concurrent_connection", targetType: "one_key_device", targetId: device.id,
          details: { serialNumber: device.serialNumber }, createdAt: new Date().toISOString()
        })).catch(() => { /* Same best-effort audit as a socket close. */ });
      }
      state.authenticated = true;
      this.sockets.set(state.deviceId, socket);
      socket.send(JSON.stringify({ type: "ready", deviceId: state.deviceId, owner: { workspaceId: device.workspaceId, userId: device.userId } }));
      // Replay only a scoped cancellation tombstone, never an execution start.
      if (state.capabilities.has(terminalReceiptCapability)) {
        const saved = await this.store.read();
        if (state.authenticated && this.sockets.get(state.deviceId) === socket) {
          for (const task of saved.executionTasks ?? []) if (task.status === 'cancelled' && task.deliveryAttempt
            && task.deviceId === device.id && task.installationId === state.installationId
            && task.workspaceId === device.workspaceId && task.userId === device.userId) {
            socket.send(JSON.stringify({ type: 'execution_cancel', taskId: task.id, attemptId: task.deliveryAttempt.id, round: task.deliveryAttempt.round }));
          }
        }
      }
      return;
    }
    if (message.type === 'execution_recovery_status') {
      if (!state.authenticated || !state.capabilities.has(terminalReceiptCapability)
        || this.sockets.get(state.deviceId) !== socket || !['not_found', 'active', 'checking', 'receipt_replayed', 'receipt_acknowledged'].includes(message.state ?? '')) return;
      const value = message as unknown as Record<string, unknown>;
      try { await this.store.mutate(database => {
        if (!state.authenticated || this.sockets.get(state.deviceId) !== socket) return;
        const device = database.oneKeyDevices.find(d => d.id === state.deviceId && d.status === 'active');
        if (!device || value.workspaceId !== device.workspaceId || value.userId !== device.userId
          || value.deviceId !== device.id || value.installationId !== state.installationId) return;
        if (!database.users.some(user => user.id === device.userId && user.enabled)
          || !database.workspaces.some(workspace => workspace.id === device.workspaceId && workspace.status === 'active')
          || !database.workspaceMembers.some(member => member.workspaceId === device.workspaceId && member.userId === device.userId && member.status !== 'disabled')) return;
        const task = database.executionTasks.find(t => t.id === message.taskId && t.deviceId === state.deviceId
          && t.installationId === state.installationId && t.workspaceId === device?.workspaceId && t.userId === device?.userId);
        if (!task || !executionDeliveryPending(task) || !task.deliveryAttempt
          || task.deliveryAttempt.id !== message.attemptId || task.deliveryAttempt.round !== message.round
          || (task.reportRound ?? 0) !== message.round) return;
        // Diagnostics are never completion evidence. In particular, absence
        // from a freshly started resident is not proof an old child exited.
        const text = message.state === 'not_found'
          ? '当前本机连接找不到这轮原操作的结束记录，尚不能确认它已退出。请先核对原操作和文件；新要求仍保留，不会自动重跑。'
          : message.state === 'active' ? '正在停止这轮原操作，仍需等本机确认结束；已产生的修改不会自动撤销。'
            : message.state === 'checking' ? '正在检查这轮原操作的收尾情况，不会重新开始任务。'
              : message.state === 'receipt_acknowledged' ? '本机记录显示这轮结果已交回，正在核对已有结果；不会重新执行原操作。'
                : '本机已找到这轮结束记录，正在补回结果；不会重新执行原操作。';
        if (task.lastError === text) return;
        task.lastError = text; task.updatedAt = new Date().toISOString();
        appendExecutionEvent(database, { id: `exe_recovery_${task.id}_${message.round}_${message.state}`,
          taskId: task.id, workspaceId: task.workspaceId, userId: task.userId, round: message.round,
          kind: 'status', text, createdAt: task.updatedAt });
      }); } catch { /* A diagnostic must not acknowledge or settle a failed durable mutation. */ }
      return;
    }
    if (message.type === 'execution_terminal_receipt') {
      if (!state.authenticated || !state.capabilities.has(terminalReceiptCapability)
        || this.sockets.get(state.deviceId) !== socket || Buffer.byteLength(raw, 'utf8') > maxTerminalReceiptBytes) return;
      const receipt = parseTerminalReceipt(message);
      if (!receipt) return;
      // Acknowledgements mean durable acceptance, not merely receiving bytes.
      // Mutation or commit failure must leave the launcher's outbox intact.
      let ack;
      try {
        ack = await this.store.mutate(database => {
          if (!state.authenticated || this.sockets.get(state.deviceId) !== socket) return;
          const device = database.oneKeyDevices.find(d => d.id === state.deviceId && d.status === 'active');
          if (!device) return;
          const company = companyWorkspace(database, device.workspaceId);
          if (company && (company.status !== 'active' || !activeMember(database, { userId: device.userId, workspaceId: device.workspaceId }))) return;
          return acceptTerminalReceipt(database, { deviceId: device.id, installationId: state.installationId,
            workspaceId: device.workspaceId, userId: device.userId }, receipt);
        });
      } catch { return; }
      if (ack && state.authenticated && this.sockets.get(state.deviceId) === socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(ack), () => { /* A lost ACK is repaired by idempotent receipt replay. */ });
      }
      return;
    }
    if (message.type === 'execution_delivery_error') {
      if (!state.authenticated || !state.capabilities.has(terminalReceiptCapability)
        || this.sockets.get(state.deviceId) !== socket) return;
      const value = message as unknown as Record<string, unknown>;
      if (value.code !== 'outbox_unavailable' || !['not_started', 'result_not_persisted'].includes(String(value.phase))) return;
      try {
        await this.store.mutate(database => {
          if (!state.authenticated || this.sockets.get(state.deviceId) !== socket) return;
          const device = database.oneKeyDevices.find(d => d.id === state.deviceId && d.status === 'active');
          if (!device || value.deviceId !== device.id || value.installationId !== state.installationId
            || value.workspaceId !== device.workspaceId || value.userId !== device.userId) return;
          const task = database.executionTasks.find(t => t.id === value.taskId && t.deviceId === device.id
            && t.installationId === state.installationId && t.workspaceId === device.workspaceId && t.userId === device.userId);
          if (!task || !task.deliveryAttempt || task.deliveryAttempt.id !== value.attemptId
            || task.deliveryAttempt.round !== value.round || (task.reportRound ?? 0) !== value.round
            || executionTerminal(task.status) && !(task.status === 'failed'
              && task.transportInterruption?.attemptId === value.attemptId)) return;
          if (!database.users.some(u => u.id === device.userId && u.enabled)
            || !database.workspaces.some(w => w.id === device.workspaceId && w.status === 'active')
            || !activeMember(database, device)) return;
          const timestamp = new Date().toISOString();
          task.status = 'failed'; task.updatedAt = task.completedAt = timestamp;
          task.lastError = value.phase === 'not_started'
            ? '本机结果存储暂时不可用，这次尚未开始操作。请检查本机存储后再试，不会自动重跑。'
            : '本机操作可能已结束，但结果尚未安全保存。请先检查文件或停止这轮，不会自动重跑。';
          if (value.phase === 'result_not_persisted') task.transportInterruption = {
            attemptId: task.deliveryAttempt.id, round: task.deliveryAttempt.round, reason: 'local_storage', at: timestamp
          };
          appendExecutionEvent(database, { id: `exe_storage_${task.deliveryAttempt.id}_${value.phase}`,
            taskId: task.id, workspaceId: task.workspaceId, userId: task.userId, round: task.deliveryAttempt.round,
            kind: 'error', text: task.lastError, createdAt: timestamp });
          saveExecutionReceipt(database, task);
        });
      } catch { /* A storage error report does not authorize replay or result ACK. */ }
      return;
    }
    if (message.type === 'runtime_recovery_event' && state.authenticated && state.runtime && message.requestId
      && this.sockets.get(state.deviceId) === socket) {
      const db=await this.store.read();
      const device=db.oneKeyDevices.find(item=>item.id===state.deviceId&&item.status==='active');
      if(!device || !state.authenticated || this.sockets.get(state.deviceId)!==socket
        || state.runtimeOwner?.userId!==device.userId || state.runtimeOwner.workspaceId!==device.workspaceId) return;
      const receipt=runtimeRecoveryReceipt(db.auditLogs??[],{deviceId:device.id,installationId:state.installationId,userId:device.userId,workspaceId:device.workspaceId},state.runtime,message.requestId,message.version,message.status);
      if(!receipt || (state.update && state.update.requestId!==message.requestId)) return;
      state.update={requestId:message.requestId,version:receipt.version,status:receipt.status,updatedAt:new Date().toISOString(),message:receipt.status==='failed'?'更新中断，旧版已安全恢复，可以重试':undefined};
      state.updateStartedAt=receipt.startedAt;
      try { await this.checkpointUpdate(state,receipt.fromVersion); }
      catch { return; } // Leave the launcher journal intact for the next connection.
      if(state.authenticated&&this.sockets.get(state.deviceId)===socket) socket.send(JSON.stringify({type:'runtime_recovery_ack',requestId:message.requestId}));
      return;
    }
    if (message.type === "update_event" && state.authenticated && message.requestId && state.update?.requestId === message.requestId) {
      if (this.sockets.get(state.deviceId) !== socket || !advancesRuntimeUpdate(state.update.status, message.status)) return;
      const event = state.update = {
        ...state.update,
        status: message.status,
        message: typeof message.error === "string" ? message.error.slice(0, 500) : undefined,
        updatedAt: new Date().toISOString()
      };
      try { await this.checkpointUpdate(state); } catch {
        // Never turn missing durable confirmation into permission to reinstall.
        if (state.update === event) state.update.recoveryRequired = true;
      }
      if (event.status === "completed" || event.status === "failed") {
        const terminal = event;
        await this.store.mutate(database => {
          if (!state.authenticated || this.sockets.get(state.deviceId) !== socket) return;
          const device = database.oneKeyDevices.find(item => item.id === state.deviceId && item.status === "active");
          if (!device || device.userId !== state.runtimeOwner?.userId || device.workspaceId !== state.runtimeOwner.workspaceId) return;
          database.auditLogs.push({
            id: uid("aud"), workspaceId: device.workspaceId, actorUserId: device.userId,
            action: terminal.status === "completed" ? "one_runtime.update.completed" : "one_runtime.update.failed",
            targetType: "one_key_device", targetId: device.id,
            details: { version: terminal.version }, createdAt: terminal.updatedAt
          });
        });
      }
      return;
    }
    if (message.type === 'executor_progress' && state.authenticated && message.requestId) {
      const pending = this.pendingLocal.get(message.requestId);
      if (pending?.configuration && pending.change && pending.deviceId === state.deviceId && pending.socket === socket && this.sockets.get(state.deviceId) === socket
        && ['confirming','downloading','verifying','checking'].includes(message.output || '')) pending.preparationPhase = message.output;
      return;
    }
    if ((message.type === "local_ready" || message.type === "local_error" || message.type === "tool_result") && state.authenticated && message.requestId) {
      const pending = this.pendingLocal.get(message.requestId);
      if (!pending || pending.deviceId !== state.deviceId || pending.taskId !== message.taskId || pending.socket !== socket || this.sockets.get(state.deviceId) !== socket) return;
      const db = await this.store.read();
      if (this.pendingLocal.get(message.requestId) !== pending || !state.authenticated || this.sockets.get(state.deviceId) !== socket) return;
      const device = db.oneKeyDevices.find(item => item.id === state.deviceId && item.status === "active");
      const task = db.executionTasks.find(item => item.id === pending.taskId && item.deviceId === state.deviceId && item.installationId === state.installationId);
      this.pendingLocal.delete(message.requestId);
      clearTimeout(pending.timeout);
      if (!device || (pending.configuration ? device.workspaceId !== pending.workspaceId || device.userId !== pending.userId : !task || task.workspaceId !== device.workspaceId || task.userId !== device.userId)) pending.reject(new OneKeyPresenceError("ONE Key 或执行任务已失效"));
      else if (pending.folder && message.type === 'tool_result') pending.reject(new Error('未收到本机的文件夹选择结果'));
      else if (message.type === "local_error" || message.ok === false) pending.reject(new Error(message.error?.slice(0, 2000) || "本机工具执行失败"));
      else if (pending.executorProbe && (message.type !== 'local_ready' || typeof message.output !== 'string'))
        pending.reject(new OneKeyPresenceError('未收到本机的工具检查结果，请重新检查。'));
      else if(message.targetName!==undefined&&(typeof message.targetName!=='string'||message.targetName.length>4096||/[\x00-\x1f\x7f]/.test(message.targetName)))pending.reject(new OneKeyPresenceError('本机未返回有效的完整目录绑定'));
      else pending.resolve({ targetName: message.targetName, output: message.output?.slice(0, 120_000) ?? "" });
      return;
    }
    if (message.type === "proof_response" && state.authenticated && message.challengeId && message.signature) {
      const proof = this.pending.get(message.challengeId);
      if (!proof || proof.deviceId !== state.deviceId || proof.socket !== socket || this.sockets.get(state.deviceId) !== socket) return;
      this.pending.delete(message.challengeId);
      clearTimeout(proof.timeout);
      const db = await this.store.read();
      const device = db.oneKeyDevices.find((item) => item.id === state.deviceId && item.status === "active");
      if (!device || this.sockets.get(state.deviceId) !== socket || !verifySignature(device.publicKey, proof.nonce, message.signature)) proof.reject(new OneKeyPresenceError("ONE Key 请求签名无效"));
      else proof.resolve();
      return;
    }
    if (message.type === "execution_event" && state.authenticated && message.taskId && message.kind) {
      await this.executionEvent(socket, state, { taskId: message.taskId, kind: message.kind, text: message.text, providerThreadId: message.providerThreadId, targetName: message.targetName, status: message.status, round: message.round, attemptId: message.attemptId });
    }
  }

  private async executionSocket(deviceId: string, taskId: string, installationId?: string) {
    if (!validInstallationId(installationId)) throw new OneKeyPresenceError("旧执行任务没有电脑绑定，请更新 ONE Key 后创建新任务", "ONE_KEY_UPGRADE_REQUIRED");
    const db = await this.store.read();
    const device = db.oneKeyDevices.find(item => item.id === deviceId && item.status === "active");
    const task = db.executionTasks.find(item => item.id === taskId && item.deviceId === deviceId && item.installationId === installationId);
    if (!device || !task || task.workspaceId !== device.workspaceId || task.userId !== device.userId) throw new OneKeyPresenceError("执行任务不属于当前 ONE Key 或这台电脑");
    const socket = this.sockets.get(deviceId);
    if (!socket || !this.isConnected(deviceId, installationId)) throw new OneKeyPresenceError("请将 ONE Key 插入任务原来的电脑");
    this.requireProjectSupport(socket,executionProjectKey(db,task));
    if (this.preserveUpdateTransport(this.states.get(socket))) throw new OneKeyPresenceError('正在更新 ONE，请连接新版后再执行');
    if ([...this.pendingLocal.values()].some(p => p.socket === socket && p.configuration && p.change)) throw new OneKeyPresenceError("正在更换本机工作目录或准备执行工具，请完成后再执行");
    return socket;
  }

  private async ownedSocket(params: { deviceId: string; installationId?: string; userId: string; workspaceId: string }) {
    if (!validInstallationId(params.installationId)) throw new OneKeyPresenceError("请更新 ONE Key 启动器", "ONE_KEY_UPGRADE_REQUIRED");
    const database = await this.store.read();
    const device = database.oneKeyDevices.find(item => item.id === params.deviceId && item.status === "active");
    if (!device || device.userId !== params.userId || device.workspaceId !== params.workspaceId) throw new OneKeyPresenceError("ONE Key 已挂失或不属于当前账号");
    const socket = this.sockets.get(params.deviceId);
    if (!socket || !this.isConnected(params.deviceId, params.installationId)) throw new OneKeyPresenceError("请将 ONE Key 插入当前这台电脑");
    return socket;
  }

  private async sendToDevice(deviceId: string, taskId: string, installationId: string | undefined, payload: Record<string, unknown>, handoff?: LocalProposalDispatch) {
    const socket = await this.executionSocket(deviceId, taskId, installationId);
    if(payload.type==='execution_start'||payload.type==='execution_continue'){
      const db=await this.store.read();const task=db.executionTasks.find(t=>t.id===taskId&&t.deviceId===deviceId&&t.installationId===installationId);
      if(!task||executionTerminal(task.status))throw new OneKeyPresenceError('执行已停止或结束，不再启动本机操作');
      const projectKey=executionProjectKey(db,task);
      this.requireProjectSupport(socket,projectKey);
      const binding=payload.taskBinding as ExecutionTaskBinding|undefined;
      if(payload.type==='execution_continue'){
        if(!this.states.get(socket)?.capabilities.has('task_directory_binding_v1'))throw new OneKeyPresenceError('请升级 ONE 启动器后再继续。','ONE_KEY_UPGRADE_REQUIRED');
        checkContinuationBinding(task,binding);
      }
      if(binding&&(binding.projectKey!==projectKey||binding.targetName!==task.targetName))throw new OneKeyPresenceError('项目的工作文件夹已变化，请回到原对话核对。');
      if(projectKey){
        if(!binding&&task.targetName)throw new OneKeyPresenceError('项目的工作文件夹尚未确认。');
        payload.projectKey=projectKey;
      }
      // Legacy launchers do not enter the durable receipt transaction below.
      // They need the same final round check after asynchronous gateway setup.
      assertExecutionDispatchRound(task, payload.round);
      if(handoff?.projectChat&&(!projectKey||!binding||!this.supportsProjectCodex(deviceId,installationId)))
        throw new OneKeyPresenceError('项目的 Codex 连接已变化，请更新启动器并核对文件夹。');
      if(Boolean(handoff)!==Boolean(task.proposal||handoff?.projectChat)||handoff&&(!payload.gateway||!this.states.get(socket)?.capabilities.has(terminalReceiptCapability)))
        throw new OneKeyPresenceError('这台电脑还无法通过 ONE 核对提案。请更新启动器后再继续，未改用个人账号。');
      if (this.states.get(socket)?.capabilities.has(terminalReceiptCapability)) {
        await this.store.mutate(database => {
          if (this.sockets.get(deviceId) !== socket || !this.states.get(socket)?.authenticated) throw new OneKeyPresenceError('本机执行连接已变更');
          const active = database.executionTasks.find(t => t.id === taskId && t.deviceId === deviceId && t.installationId === installationId);
          const device = database.oneKeyDevices.find(d => d.id === deviceId && d.status === 'active');
          if (!active || !device || active.workspaceId !== device.workspaceId || active.userId !== device.userId
            || executionTerminal(active.status) || (active.reportRound ?? 0) !== payload.round) throw new OneKeyPresenceError('执行已停止或轮次已变更');
          if(payload.type==='execution_continue')checkContinuationBinding(active,binding);
          if(executionProjectKey(database,active)!==projectKey||active.targetName!==task.targetName)
            throw new OneKeyPresenceError('项目的工作文件夹已变化，请回到原对话核对。');
          // Only the wire payload receives this turn's limited source excerpts.
          // Revalidate ownership, round, permissions and material immediately
          // before recording the attempt; a denial leaves no in-flight receipt.
          if(handoff){
            try{payload.instruction=handoff.attach(database,active);}
            catch{throw new OneKeyPresenceError(handoff.projectChat?'项目资料、目录或授权已经变化。未下发到电脑，请核对项目。':'提案资料、权限或原任务已经变化。请回到原任务核对，未下发到电脑。');}
          }
          const attempt = active.deliveryAttempt?.round === (active.reportRound ?? 0) ? active.deliveryAttempt.id : uid('attempt');
          recordExecutionAttempt(database, active, attempt, new Date().toISOString());
          payload.attemptId = attempt;
          payload.owner = { workspaceId: active.workspaceId, userId: active.userId };
        });
      }
    }
    if (this.sockets.get(deviceId) !== socket || !this.isConnected(deviceId, installationId)) throw new OneKeyPresenceError("本机执行连接已变更，请重试");
    await new Promise<void>((resolve, reject) => socket.send(JSON.stringify(payload), (error) => {
      if (!error) { resolve(); return; }
      // Queue the interruption checkpoint before the route's failure handler.
      this.remove(socket, 'socket_error'); reject(new OneKeyPresenceError("本机执行连接已断开"));
    }));
    return socket;
  }

  private async localRequest(deviceId: string, taskId: string, requestId: string, payload: Record<string, unknown>, timeoutMs: number, installationId?: string) {
    const socket = await this.executionSocket(deviceId, taskId, installationId);
    if (this.sockets.get(deviceId) !== socket || !this.isConnected(deviceId, installationId)) throw new OneKeyPresenceError("本机执行连接已变更，请重试");
    const db=await this.store.read();
    const task=db.executionTasks.find(t=>t.id===taskId&&t.deviceId===deviceId&&t.installationId===installationId);
    if(!task||executionTerminal(task.status))throw new OneKeyPresenceError('本机任务已停止或结束');
    const projectKey=executionProjectKey(db,task);
    this.requireProjectSupport(socket,projectKey);
    if(projectKey){
      payload.projectKey=projectKey;
      payload.expectedRoot=task.targetName;
    }
    if(this.sockets.get(deviceId)!==socket||!this.isConnected(deviceId,installationId))throw new OneKeyPresenceError('本机连接已变更');
    if (!this.states.get(socket)?.capabilities.has("local_tools_v1")) throw new OneKeyPresenceError("当前 ONE Key 启动器不支持 Local Agent，请更新 U 盘程序");
    return new Promise<{ targetName?: string; output?: string }>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingLocal.delete(requestId);
        reject(new OneKeyPresenceError("ONE Local Agent 响应超时"));
      }, timeoutMs);
      this.pendingLocal.set(requestId, { deviceId, socket, taskId, resolve, reject, timeout });
      socket.send(JSON.stringify(payload), (error) => {
        if (!error) return;
        clearTimeout(timeout); this.pendingLocal.delete(requestId); reject(new OneKeyPresenceError("ONE Local Agent 连接已断开"));
      });
    });
  }

  private async executionEvent(socket: WebSocket, state: SocketState, message: {
    taskId: string; kind: string; text?: string; providerThreadId?: string; targetName?: string; status?: string; round?: number; attemptId?: string;
  }) {
    const allowedKinds = new Set(["status", "message", "command", "file_change", "error"]);
    const kind = allowedKinds.has(message.kind) ? message.kind as "status" | "message" | "command" | "file_change" | "error" : "status";
    const text = typeof message.text === "string" ? message.text.trim().slice(0, 20_000) : "";
    await this.store.mutate((database) => {
      if (!state.authenticated || this.sockets.get(state.deviceId) !== socket) return;
      const device = database.oneKeyDevices.find((item) => item.id === state.deviceId && item.status === "active");
      const task = database.executionTasks.find((item) => item.id === message.taskId && item.deviceId === state.deviceId && item.installationId === state.installationId);
      if (!device || !task || task.workspaceId !== device.workspaceId || task.userId !== device.userId) return;
      if (state.capabilities.has("execution_round_v1") && message.round !== (task.reportRound ?? 0)) return;
      if (state.capabilities.has(terminalReceiptCapability)) {
        if (!task.deliveryAttempt || message.attemptId !== task.deliveryAttempt.id || message.round !== task.deliveryAttempt.round) return;
        // Complete answers go through the durable receipt/ACK protocol. A late
        // legacy status frame must not win the race against that full answer.
        if (message.status && executionTerminal(message.status)) return;
      }
      // A terminal is immutable until an explicit continuation starts a new round.
      if (executionTerminal(task.status)) return;
      const timestamp = new Date().toISOString();
      // Continuation metadata is an exact identifier, never a display excerpt.
      // Progress frames can establish a missing binding, never silently
      // retarget a subsequent turn, even on the same computer and round.
      if (!task.providerThreadId&&validExecutionThread(message.providerThreadId)) task.providerThreadId = message.providerThreadId;
      if (!task.targetName&&validExecutionFolder(message.targetName)) task.targetName = message.targetName;
      if (message.status === "selecting_target") task.status = "selecting_target";
      if (message.status === "running") { task.status = "running"; task.startedAt ??= timestamp; task.lastError = undefined; }
      if (kind === "message" && text) task.finalResponse = text;
      if (message.status === "completed") {
        const response = task.finalResponse || text;
        const generic = /^Codex 本轮已结束/.test(response);
        task.status = response && !generic ? "completed" : "failed";
        task.completedAt = timestamp;
        if (task.status === "completed") task.finalResponse = response;
        else task.lastError = "执行器已退出，但没有返回可确认的结果。请检查文件，不会自动重跑。";
      }
      if (message.status === "failed") { task.status = "failed"; task.completedAt = timestamp; task.lastError = text || "Codex 执行失败"; }
      if (message.status === "cancelled") { task.status = "cancelled"; task.completedAt = timestamp; }
      task.updatedAt = timestamp;
      if (text) appendExecutionEvent(database, { id: uid("exe"), workspaceId: task.workspaceId, userId: task.userId, taskId: task.id, kind, text, createdAt: timestamp });
      saveExecutionReceipt(database, task);
    });
  }

  private remove(socket: WebSocket, reason: DisconnectReason = 'socket_close', closeCode?: number) {
    const state = this.states.get(socket);
    if (!state || state.removed) return;
    state.removed = true;
    state.authenticated = false;
    clearTimeout(state.authTimeout);
    const current = this.sockets.get(state.deviceId) === socket;
    if (current) this.sockets.delete(state.deviceId);
    for (const notify of state.disconnectListeners ?? []) notify();
    for (const [id, proof] of this.pending) if (proof.socket === socket) {
      clearTimeout(proof.timeout); this.pending.delete(id); proof.reject(new OneKeyPresenceError("ONE Key 连接已断开"));
    }
    for (const [id, pending] of this.pendingLocal) if (pending.socket === socket) {
      clearTimeout(pending.timeout); this.pendingLocal.delete(id); pending.reject(new OneKeyPresenceError("ONE Local Agent 连接已断开"));
    }
    if (current && typeof this.store.mutate === "function") void this.store.mutate(db => {
      // A reconnect is not permission to replay a task. A replaced socket must
      // not fail work on the newly authenticated connection.
      const device = db.oneKeyDevices.find(d => d.id === state.deviceId && d.status === "active");
      if (!device) return;
      db.auditLogs ??= [];
      db.auditLogs.push({ id: uid('aud'), workspaceId: device.workspaceId, actorUserId: device.userId,
        action: 'one_key.connection.disconnected', targetType: 'one_key_device', targetId: device.id,
        details: { installationId: state.installationId, reason, closeCode }, createdAt: new Date().toISOString() });
      if (this.sockets.has(state.deviceId)) return;
      for (const task of db.executionTasks ?? []) {
        if (task.deviceId !== state.deviceId || task.installationId !== state.installationId || task.workspaceId !== device.workspaceId || task.userId !== device.userId || executionTerminal(task.status)) continue;
        task.status = "failed"; task.updatedAt = task.completedAt = new Date().toISOString();
        task.lastError = "本机连接中断，执行结果尚未确认。可能已产生部分修改，请检查文件；不会自动重跑。";
        if (state.capabilities.has(terminalReceiptCapability) && task.deliveryAttempt?.round === (task.reportRound ?? 0)) {
          task.transportInterruption = { attemptId: task.deliveryAttempt.id, round: task.reportRound ?? 0,
            reason, closeCode, at: task.completedAt };
        }
        saveExecutionReceipt(db, task);
      }
    }).catch(() => { /* Store failure is handled by the next explicit status request. */ });
  }
}
