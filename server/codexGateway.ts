import crypto from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { Express } from "express";
import type { Store } from "./db.js";
import type { Database, ExecutionTask, ModelConfig } from "./types.js";
import { appendExecutionEvent, executionTerminal } from "./executionService.js";
import { resolveAiTask } from "./aiTaskConfig.js";
import { savedWorkModel, workModelIdentity } from './workModelPreference.js';
import { effectiveModel } from './modelPricing.js';
import { BillingReviewRequiredError, ModelBillingError, runBilledModel, modelReservationMicros } from "./modelBilling.js";
import { MODEL_MAX_OUTPUT_TOKENS, parseProviderUsage } from "./modelGateway.js";
import { fetchWithSafeRetries } from './providerRetry.js';
import { localDocumentPolicy } from './localDocumentPolicy.js';
import { friendlyConversationGuidance } from './conversationTone.js';
import { codexGatewayFailureMessage } from './codexGatewayFailure.js';
import { PowerAvailabilityError } from './powerBilling.js';
import { ExecutionBatchBudgetError } from './executionBatchBudget.js';

export type CodexGatewayConfiguration = { baseUrl: string; token: string; model: "one-executor" };
type Grant = Pick<ExecutionTask, "id" | "workspaceId" | "userId" | "deviceId" | "installationId" | "conversationId" | "batchBudget"> & {
  round: number; expiresAt: number; model: ModelConfig; attemptId?: string;
};
type Proof = (scope: { workspaceId: string; userId: string; deviceId: string; installationId?: string; method: string; path: string }) => Promise<void>;
const digest = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
const unavailable = () => new Error("ONE_CODEX_GATEWAY_UNAVAILABLE");
/** Only fixed, server-owned diagnostics cross the gateway boundary. Never use
 * a supplier error body, request, URL or credentials as an execution event. */
class CodexUpstreamError extends Error {
  constructor(readonly code: string) {
    super(codexGatewayFailureMessage(code));
  }
  get status() { return /POWER_|BUDGET_/.test(this.code) ? 402 : /BILLING_/.test(this.code) ? 409 : 502; }
}
function localToolDefinition(value: unknown, nested = false): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const tool = value as Record<string, unknown>;
  if (tool.type === "function" || tool.type === "custom") return typeof tool.name === "string" && tool.name.length <= 200;
  return !nested && tool.type === "namespace" && typeof tool.name === "string" && tool.name.length <= 200
    && Array.isArray(tool.tools) && tool.tools.length <= 100 && tool.tools.every(item => localToolDefinition(item, true));
}

/** Ephemeral per-round grants; never export upstream credentials to a device. */
export class CodexGateway {
  private grants = new Map<string, Grant>();
  constructor(private store: Store, private proof: Proof, private options: {
    baseUrl: string; modelId: string; approvedModelIds?: readonly string[]; enabled: boolean; fetch?: typeof fetch; now?: () => number;
    waitForKey?: (signal: AbortSignal) => Promise<void>;
  }) {}
  enabled() { return this.options.enabled; }
  private now() { return this.options.now?.() ?? Date.now(); }
  private owned(db: Awaited<ReturnType<Store["read"]>>, grant: Grant) {
    const task = db.executionTasks.find(item => item.id === grant.id && item.workspaceId === grant.workspaceId
      && item.userId === grant.userId && item.deviceId === grant.deviceId && item.installationId === grant.installationId);
    if (!task || task.provider !== "codex" || grant.expiresAt <= this.now() || (task.reportRound ?? 0) !== grant.round
      || task.executionSafetyHold || task.terminalReceipt?.round === grant.round
      || task.deliveryAttempt && task.deliveryAttempt.round !== grant.round
      || grant.attemptId && task.deliveryAttempt?.id !== grant.attemptId
      || !db.users.some(item => item.id === grant.userId && item.enabled)
      || !db.workspaceMembers.some(item => item.status !== "disabled" && item.userId === grant.userId && item.workspaceId === grant.workspaceId)
      || !db.workspaces.some(item => item.id === grant.workspaceId && item.status === "active")
      || !db.oneKeyDevices.some(item => item.id === grant.deviceId && item.userId === grant.userId && item.workspaceId === grant.workspaceId && item.status === "active")) throw unavailable();
    return task;
  }
  private recoverable(task: ExecutionTask, grant: Grant) {
    if (!grant.attemptId || !task.deliveryAttempt || !task.transportInterruption) return false;
    return task.status === "failed"
      && task.deliveryAttempt.id === grant.attemptId && task.deliveryAttempt.round === grant.round
      && task.transportInterruption.attemptId === grant.attemptId && task.transportInterruption.round === grant.round
      && ["proof_timeout", "heartbeat_timeout", "socket_close", "socket_error"].includes(task.transportInterruption.reason);
  }
  private authorizable(db: Awaited<ReturnType<Store["read"]>>, grant: Grant) {
    const task = this.owned(db, grant);
    if (executionTerminal(task.status) && !this.recoverable(task, grant)) throw unavailable();
    return task;
  }
  private active(db: Awaited<ReturnType<Store["read"]>>, grant: Grant) {
    const task = this.owned(db, grant);
    if (executionTerminal(task.status)) throw unavailable();
    return task;
  }
  private async proveRound(token: string, grant: Grant, signal: AbortSignal,
    checkpoint: ExecutionTask["transportInterruption"]) {
    const deadline = this.now() + 45_000;
    for (let waits = 0; ; waits++) {
      if (signal.aborted || !this.enabled() || this.grants.get(digest(token)) !== grant) throw unavailable();
      const task = this.authorizable(await this.store.read(), grant);
      if (checkpoint && (task.transportInterruption?.at !== checkpoint.at
        || task.transportInterruption.reason !== checkpoint.reason
        || task.transportInterruption.closeCode !== checkpoint.closeCode)) throw unavailable();
      try {
        await this.proof({ ...grant, method: "POST", path: "/api/executor-gateway/v1/responses" });
        return;
      } catch (error) {
        // Only wait before a NEW upstream request, on an already frozen,
        // transport-interrupted attempt. Never replay a supplier request, a
        // local command or an unknown write, and never waive fresh Key proof.
        if (!checkpoint || !grant.attemptId || (error as { code?: string })?.code !== "ONE_KEY_REQUIRED"
          || waits >= 45 || this.now() >= deadline) throw error;
        const latest = this.authorizable(await this.store.read(), grant);
        if (!this.recoverable(latest, grant) || latest.transportInterruption?.at !== checkpoint.at
          || latest.transportInterruption.reason !== checkpoint.reason
          || latest.transportInterruption.closeCode !== checkpoint.closeCode) throw unavailable();
        if (this.options.waitForKey) await this.options.waitForKey(signal);
        else await delay(1000, undefined, { signal });
      }
    }
  }
  private routes(db:Database) {
    if (!this.enabled()) throw unavailable();
    const url = new URL(this.options.baseUrl);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash
      || !url.pathname.endsWith("/api/executor-gateway/v1")) throw unavailable();
    const fallback = db.models.find(item => item.id === this.options.modelId && item.enabled && item.kind === "chat");
    if (!fallback) throw unavailable();
    const primary = resolveAiTask(db.settings,db.models,'codex_execution',fallback).model;
    // Only explicit, tested Responses routes. "openai" alone may only
    // support Chat Completions, so never expand to the whole chat catalogue.
    const ids = new Set([primary.id,...(this.options.approvedModelIds??[])]);
    const routes = new Map<string,ModelConfig>();
    for (const id of ids) {
      const source = db.models.find(m=>m.id===id);
      if (!source?.enabled || source.kind!=='chat' || source.protocol!=='openai'
        || !source.apiKey?.trim() || !source.model?.trim()) continue;
      try {
        const upstream = new URL(source.baseUrl);
        if (upstream.protocol!=='https:' || upstream.username || upstream.password || upstream.search || upstream.hash)continue;
        const model=id===primary.id?primary:resolveAiTask(db.settings,db.models,'codex_execution',source,'selected-work').model;
        modelReservationMicros(effectiveModel(model),{});
        routes.set(id,model);
      } catch { /* Invalid routes and missing pricing cannot be selected. */ }
    }
    if(!routes.has(primary.id))throw unavailable();
    return {url,primary,routes};
  }
  workModels(db:Database) {
    try { return [...this.routes(db).routes.values()].map(workModelIdentity); } catch { return []; }
  }
  private route(db:Database,scope?:Pick<ExecutionTask,'userId'|'workspaceId'>) {
    const {url,primary,routes}=this.routes(db);
    const saved=scope&&savedWorkModel(db,scope);
    const model=saved?routes.get(saved.modelId):primary;
    if(!model || saved&&workModelIdentity(model).binding!==saved.binding)throw unavailable();
    return {url,model};
  }
  private checkGrantRoute(db:Database,grant:Grant){
    // A preference edit changes the next grant only. Revocation of a route
    // or a changed upstream binding must still block further paid calls.
    const model=this.routes(db).routes.get(grant.model.id);
    if(!model||model.apiKey!==grant.model.apiKey||workModelIdentity(model).binding!==workModelIdentity(grant.model).binding)throw unavailable();
    return model;
  }
  /** Same routing checks as the actual grant, without minting a token. */
  configured(db:Database,scope?:Pick<ExecutionTask,'userId'|'workspaceId'>) {
    try { this.route(db,scope); return true; } catch { return false; }
  }
  async prepare(task: ExecutionTask): Promise<CodexGatewayConfiguration> {
    const db = await this.store.read();
    const round=task.reportRound??0;
    const earlier=[...this.grants.values()].find(g=>g.id===task.id&&g.workspaceId===task.workspaceId
      &&g.userId===task.userId&&g.deviceId===task.deviceId&&g.installationId===task.installationId&&g.round===round);
    // Replacing a token in the same round must not change its working
    // model. A later user choice takes effect on the next round.
    const {url,model}=earlier?{url:new URL(this.options.baseUrl),model:earlier.model}:this.route(db,task);
    if(earlier)this.checkGrantRoute(db,earlier);
    if(db.modelUsageRecords?.some(row=>row.activity==='codex_execution'&&row.userId===task.userId
      &&row.workspaceId===task.workspaceId&&row.conversationId===task.conversationId&&row.localExecution?.taskId===task.id
      &&row.localExecution.round===round&&row.modelId!==model.id))throw unavailable();
    const grant: Grant = { id: task.id, workspaceId: task.workspaceId, userId: task.userId, conversationId: task.conversationId,
      deviceId: task.deviceId, installationId: task.installationId, batchBudget: structuredClone(task.batchBudget), round: task.reportRound ?? 0, expiresAt: this.now() + 60 * 60_000, model: structuredClone(model) };
    if (!grant.installationId) throw unavailable();
    this.active(db, grant);
    for (const [key, saved] of this.grants) if (saved.expiresAt <= this.now() || (saved.id === grant.id && saved.workspaceId === grant.workspaceId && saved.userId === grant.userId)) this.grants.delete(key);
    if (this.grants.size >= 1000) throw unavailable();
    const token = crypto.randomBytes(32).toString("base64url");
    this.grants.set(digest(token), grant);
    return { baseUrl: url.toString(), token, model: "one-executor" };
  }
  async responses(token: string, raw: unknown, signal: AbortSignal, emit: (event: Record<string, unknown>) => void) {
    const grant = this.grants.get(digest(token));
    if (!this.enabled() || !grant || grant.expiresAt <= this.now()) throw unavailable();
    const current = await this.store.read();
    const candidate = this.authorizable(current, grant);
    const recoveryCheckpoint = this.recoverable(candidate, grant) ? { ...candidate.transportInterruption! } : undefined;
    const priced=this.checkGrantRoute(current,grant);
    // Routing/prompt stay bound to the grant, but each new billable request
    // freezes the pricing version effective when that request starts.
    const billingModel: ModelConfig = { ...grant.model, pricing: priced.pricing, pricingHistory: priced.pricingHistory,
      inputPowerPerMillion: priced.inputPowerPerMillion, outputPowerPerMillion: priced.outputPowerPerMillion,
      cachePrices: priced.cachePrices, cacheCostPrices: priced.cacheCostPrices, longContextCostPrices: priced.longContextCostPrices,
      costInputPowerPerMillion: priced.costInputPowerPerMillion, costOutputPowerPerMillion: priced.costOutputPowerPerMillion };
    await this.proveRound(token, grant, signal, recoveryCheckpoint);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw unavailable();
    const input = raw as Record<string, unknown>;
    const allowed = new Set(["model", "input", "instructions", "tools", "tool_choice", "parallel_tool_calls", "reasoning", "text", "stream", "store", "include", "max_output_tokens", "prompt_cache_key", "client_metadata"]);
    if (Object.keys(input).some(key => !allowed.has(key)) || input.model !== "one-executor" || input.stream !== true
      || input.store === true || (!Array.isArray(input.input) && typeof input.input !== "string")
      || (input.instructions !== undefined && typeof input.instructions !== "string")
      || (input.tools !== undefined && (!Array.isArray(input.tools) || input.tools.length > 100 || input.tools.some(tool => !localToolDefinition(tool))))) throw unavailable();
    const forwarded = { ...input };
    // Client metadata is diagnostic only, never identity, billing or upstream routing.
    delete forwarded.client_metadata;
    delete forwarded.prompt_cache_key;
    const prefix = `codex_${digest(`${grant.workspaceId}:${grant.userId}:${grant.id}:${grant.round}`).slice(0, 24)}_`;
    const body = { ...forwarded, model: grant.model.model, store: false, max_output_tokens: MODEL_MAX_OUTPUT_TOKENS,
      prompt_cache_key: prefix, instructions: [grant.model.systemPrompt, friendlyConversationGuidance, localDocumentPolicy, input.instructions].filter(Boolean).join("\n\n") };
    const requestId = prefix + digest(canonical(body)).slice(0, 32);
    const attemptId = await this.store.mutate(db => {
      if (signal.aborted || !this.enabled() || this.grants.get(digest(token)) !== grant) throw unavailable();
      const task = this.authorizable(db, grant);
      const calls = db.modelUsageRecords.filter(row => row.workspaceId === grant.workspaceId && row.userId === grant.userId && row.requestId?.startsWith(prefix));
      if (calls.some(row => row.requestId === requestId || row.status === "pending") || calls.length >= 64) throw unavailable();
      if (this.recoverable(task, grant)) {
        if (!recoveryCheckpoint || task.transportInterruption?.at !== recoveryCheckpoint.at
          || task.transportInterruption.reason !== recoveryCheckpoint.reason
          || task.transportInterruption.closeCode !== recoveryCheckpoint.closeCode) throw unavailable();
        const timestamp = new Date(this.now()).toISOString();
        task.status = "running"; task.updatedAt = timestamp;
        task.completedAt = undefined; task.lastError = undefined;
        appendExecutionEvent(db, { id: `exe_${crypto.randomBytes(12).toString("hex")}`, workspaceId: grant.workspaceId,
          userId: grant.userId, taskId: grant.id, round: grant.round, kind: "status",
          text: "本机连接已恢复，继续处理本轮；没有重新执行任务。", createdAt: timestamp });
      }
      task.executorFailure = undefined;
      return task.deliveryAttempt?.id;
    });
    // The attempt is issued after prepare(). Bind only after a normal request's
    // fresh Key proof and durable revalidation; reconnects cannot replace it.
    if (!grant.attemptId && attemptId) grant.attemptId = attemptId;
    let completed: Record<string, unknown> | undefined;
    let usage: ReturnType<typeof parseProviderUsage>;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    const timeout = setTimeout(abort, 150_000);
    const check = setInterval(() => void this.store.read().then(db => { try { this.active(db, grant); } catch { abort(); } }).catch(abort), 1000);
    try {
      await runBilledModel(this.store, { workspaceId: grant.workspaceId, userId: grant.userId, conversationId: grant.conversationId,
        model: billingModel, batchBudget: grant.batchBudget, input: { taskId: grant.id, round: grant.round, request: body }, activity: "codex_execution", requestId,
        localExecution: {taskId:grant.id,round:grant.round},
        beforeReserve: db => {
          this.active(db, grant);
          this.checkGrantRoute(db,grant);
          const calls = db.modelUsageRecords.filter(row => row.workspaceId === grant.workspaceId && row.userId === grant.userId && row.requestId?.startsWith(prefix));
          if (signal.aborted || calls.some(row => row.requestId === requestId || row.status === "pending") || calls.length >= 64) throw unavailable();
        }
      }, async model => {
        let response: Response;
        let retryBlocked = false;
        const guardedRetry = async (work: () => Promise<void>) => {
          try { await work(); } catch { retryBlocked = true; throw unavailable(); }
        };
        try { response = await fetchWithSafeRetries(`${model.baseUrl.replace(/\/$/, "")}/responses`, {
          method: "POST", redirect: "error", headers: { "Content-Type": "application/json", Authorization: `Bearer ${model.apiKey}` },
          body: JSON.stringify(body), signal: controller.signal
        }, { fetch: this.options.fetch, beforeRetry: () => guardedRetry(async () => { const retryDb=await this.store.read(); this.active(retryDb, grant); this.checkGrantRoute(retryDb,grant); await this.proof({ ...grant, method: 'POST', path: '/api/executor-gateway/v1/responses' }); }),
          onRetry: notice => guardedRetry(async () => { await this.store.mutate(db => { this.active(db, grant); appendExecutionEvent(db, {id:`exe_${crypto.randomBytes(12).toString('hex')}`,workspaceId:grant.workspaceId,userId:grant.userId,taskId:grant.id,round:grant.round,kind:'status',text:`模型服务有点忙，${Math.ceil(notice.delayMs/1000)} 秒后再试（${notice.attempt}/${notice.maxRetries}）。不用重新发送，随时可以停止。`,createdAt:new Date(this.now()).toISOString()}); }); }) }); }
        catch (error) {
          if (retryBlocked || signal.aborted || controller.signal.aborted) throw error;
          this.active(await this.store.read(), grant);
          throw new CodexUpstreamError("ONE_CODEX_UPSTREAM_CONNECTION_FAILED");
        }
        if (!response.ok) {
          await response.body?.cancel().catch(() => undefined);
          throw new CodexUpstreamError(response.status >= 400 && response.status <= 599
            ? `ONE_CODEX_UPSTREAM_HTTP_${response.status}` : "ONE_CODEX_UPSTREAM_PROTOCOL");
        }
        if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
          await response.body?.cancel().catch(() => undefined);
          throw new CodexUpstreamError("ONE_CODEX_UPSTREAM_PROTOCOL");
        }
        const reader = response.body.getReader(), decoder = new TextDecoder();
        let pending = "", total = 0;
        try {
          while (true) {
            let part: ReadableStreamReadResult<Uint8Array>;
            try { part = await reader.read(); }
            catch (error) { if (controller.signal.aborted) throw error; throw new CodexUpstreamError("ONE_CODEX_UPSTREAM_INCOMPLETE"); }
            const { done, value } = part;
            if (done) break;
            total += value.length;
            if (total > 32 * 1024 * 1024) throw new CodexUpstreamError("ONE_CODEX_UPSTREAM_PROTOCOL");
            pending = (pending + decoder.decode(value, { stream: true })).replace(/\r\n/g, "\n");
            let boundary: number;
            while ((boundary = pending.indexOf("\n\n")) >= 0) {
              const frame = pending.slice(0, boundary); pending = pending.slice(boundary + 2);
              const data = frame.split("\n").filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
              if (!data || data === "[DONE]") continue;
              let event: Record<string, unknown>;
              try { event = JSON.parse(data) as Record<string, unknown>; }
              catch { throw new CodexUpstreamError("ONE_CODEX_UPSTREAM_PROTOCOL"); }
              if (!event || typeof event !== "object" || Array.isArray(event)) throw new CodexUpstreamError("ONE_CODEX_UPSTREAM_PROTOCOL");
              if (typeof event.type !== "string" || !event.type.startsWith("response.") || completed) throw new CodexUpstreamError("ONE_CODEX_UPSTREAM_PROTOCOL");
              if (event.type === "response.failed" || event.type === "response.incomplete" || event.type === "response.error") throw new CodexUpstreamError("ONE_CODEX_UPSTREAM_RESPONSE_FAILED");
              const result = event.response as Record<string, unknown> | undefined;
              if (result !== undefined && (!result || typeof result !== "object" || Array.isArray(result))) throw new CodexUpstreamError("ONE_CODEX_UPSTREAM_PROTOCOL");
              // Public alias only; errors and upstream headers are never relayed.
              if (result) result.model = "one-executor";
              if (event.type === "response.completed") {
                if (result?.status !== "completed") throw new CodexUpstreamError("ONE_CODEX_UPSTREAM_RESPONSE_FAILED");
                completed = event; usage = parseProviderUsage(result.usage);
              } else emit(event);
            }
          }
          if (controller.signal.aborted) throw unavailable();
          if (!completed || pending.trim()) throw new CodexUpstreamError("ONE_CODEX_UPSTREAM_INCOMPLETE");
          return { usage };
        } finally { await reader.cancel().catch(() => undefined); }
      });
      // Do not signal successful completion before ONE has durably settled usage.
      this.active(await this.store.read(), grant);
      if (signal.aborted || controller.signal.aborted) throw unavailable();
      emit(completed!);
    } catch (error) {
      const failure = error instanceof CodexUpstreamError ? error
        : error instanceof PowerAvailabilityError ? new CodexUpstreamError(`ONE_CODEX_${error.code}`)
        : error instanceof ExecutionBatchBudgetError ? new CodexUpstreamError('ONE_CODEX_BUDGET_UNAVAILABLE')
        : error instanceof BillingReviewRequiredError ? new CodexUpstreamError('ONE_CODEX_BILLING_REVIEW')
        : error instanceof ModelBillingError ? new CodexUpstreamError('ONE_CODEX_BILLING_SETTLEMENT') : undefined;
      if (failure) {
        if (signal.aborted || controller.signal.aborted) throw unavailable();
        this.active(await this.store.read(), grant);
        await this.store.mutate(db => {
        // A late failure must not add a misleading event to a stopped,
        // revoked, superseded or differently owned task/round.
        const task = this.active(db, grant);
        if (attemptId && task.deliveryAttempt?.id !== attemptId) throw unavailable();
        if (attemptId) task.executorFailure = { attemptId, round: grant.round, code: failure.code };
        appendExecutionEvent(db, { id: `exe_${digest(`${requestId}:${failure.code}`).slice(0, 24)}`,
          workspaceId: grant.workspaceId, userId: grant.userId, taskId: grant.id, round: grant.round,
          kind: "status", text: `${failure.message}（${failure.code}）`, createdAt: new Date(this.now()).toISOString() });
        }).catch(() => undefined);
        this.active(await this.store.read(), grant);
      }
      throw failure ?? error;
    } finally { clearTimeout(timeout); clearInterval(check); signal.removeEventListener("abort", abort); }
  }
}

export function installCodexGatewayRoutes(app: Express, gateway: CodexGateway) {
  app.post("/api/executor-gateway/v1/responses", async (req, res) => {
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization || "")?.[1];
    if (!token) { res.status(401).json({ error: { code: "ONE_EXECUTOR_AUTH_REQUIRED", message: "执行授权不可用" } }); return; }
    const controller = new AbortController();
    res.on("close", () => { if (!res.writableEnded) controller.abort(); });
    try {
      await gateway.responses(token, req.body, controller.signal, event => {
        if (res.destroyed || res.writableLength > 2 * 1024 * 1024) { controller.abort(); throw unavailable(); }
        if (!res.headersSent) { res.status(200).set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" }); res.flushHeaders(); }
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      });
      res.end();
    } catch (error) {
      const safe = error instanceof CodexUpstreamError
        ? { code: error.code, message: error.message }
        : { code: "ONE_EXECUTOR_REQUEST_FAILED", message: "执行请求未完成，请检查 ONE 连接和模型配置；不会自动重跑" };
      if (!res.headersSent) res.status(error instanceof CodexUpstreamError ? error.status : 409).json({ error: safe });
      else res.end(`event: error\ndata: ${JSON.stringify({ type: "error", ...safe })}\n\n`);
    }
  });
}
