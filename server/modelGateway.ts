import { Message, ModelConfig, CacheUsage } from "./types.js";

type ChatResult = {
  finishReason?: ModelFinishReason;
  content: string;
  imageUrl?: string;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    cacheUsage?: CacheUsage;
    source: "provider";
  };
  raw?: unknown;
};

export type ModelToolDefinition = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type ModelToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ModelToolMessage = {
  /** Trusted server annotation, never parsed from model/tool arguments. */
  cacheScope?: 'stable';
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_call_id?: string;
  tool_calls?: ModelToolCall[];
  inputImageDataUrls?: string[];
};

export type ToolChatResult = {
  finishReason?: ModelFinishReason;
  content: string;
  toolCalls: ModelToolCall[];
  usage?: ChatResult["usage"];
};

/** Server-owned call controls, never accepted from a tool's JSON arguments. */
export type ToolModelOptions = {
  requiredTool?: string;
  timeoutMs?: number;
  /** A pure generation stage forbids tools explicitly on the provider wire. */
  textOnly?: boolean;
  /** Opt in only for a long, tool-free generation. This never overrides an operator's deadline. */
  longTextGeneration?: boolean;
  /** Retain native tool history definitions while forbidding new calls. */
  finalSummaryTools?: ModelToolDefinition[];
  maxOutputTokens?: number;
};

export function outputTokenLimit(value?: number) {
  if (value === undefined) return MODEL_MAX_OUTPUT_TOKENS;
  if (!Number.isSafeInteger(value) || value < 1 || value > 12000) throw new Error('模型输出上限配置无效');
  return value;
}

// Older installations copied 150000 into their persistent environment.
// Give that template value the same split defaults as a fresh installation.
// An explicit long-text value can still pin both deadlines to 150 seconds.
const standardDefaultMs = 150_000;
const configuredStandardMs = numberEnv("MODEL_REQUEST_TIMEOUT_MS", 0);
const configuredLongTextMs = numberEnv("MODEL_LONG_TEXT_REQUEST_TIMEOUT_MS", 0);
const requestTimeoutMs = configuredStandardMs || standardDefaultMs;
const longTextRequestTimeoutMs = configuredLongTextMs ||
  (requestTimeoutMs === standardDefaultMs ? 300_000 : requestTimeoutMs);

export function modelDeadlineSettings() {
  return {
    standardMs: requestTimeoutMs,
    longTextMs: longTextRequestTimeoutMs,
    legacyDefault: configuredStandardMs === standardDefaultMs && !configuredLongTextMs,
  };
}

function toolModelTimeoutMs(options: ToolModelOptions) {
  // callModelWithTools rejects all tool definitions and forced tools in text-only mode.
  const longText = options.textOnly === true && options.longTextGeneration === true;
  const limit = longText ? longTextRequestTimeoutMs : requestTimeoutMs;
  if (!options.timeoutMs) return limit;
  return Math.min(limit, Math.max(longText ? 1 : 1000, options.timeoutMs));
}

export class ModelRequestError extends Error {
  constructor(readonly status:number, readonly reason:string, readonly transportAborted = false) {
    super(`模型服务请求未成功（${status}）：${reason}`);
  }
}
function timeoutReason(timeoutMs: number) {
  return `模型响应超时，已等待 ${Math.max(1, Math.round(timeoutMs / 1000))} 秒；没有收到完整结果`;
}
/** The local request deadline expired. A provider's HTTP 408/504 stays a ModelRequestError. */
export class ModelDeadlineError extends ModelRequestError {
  constructor(readonly timeoutMs: number) {
    super(408, timeoutReason(timeoutMs));
  }
}

/** Sanitized protocol failure: no provider body, prompt, or credential enters
 * diagnostics. Only a pure model stage may opt into a bounded retry. */
export class ModelResponseError extends Error {
  constructor(){super('Local Agent 模型响应格式不正确');}
}
// Never persist raw provider bodies, which may echo prompts or credentials.
export function safeProviderReason(payload:unknown,status:number):string {
  const p=payload as {error?:{message?:unknown}};
  const message=typeof p?.error?.message==='string'?p.error.message:'';
  if(status===400){
    if(/prefill|conversation.*end.*user|last.*assistant/i.test(message))return '模型要求对话以用户消息结束，请检查续接格式';
    if(/tool_use|tool_result|tool_call_id|tool_calls.*(match|preced|response)|tools.*(history|previous)/i.test(message))return '工具结果与对话记录格式不兼容，请检查功能接口';
    if(/tool.?choice|tools.*(empty|required)|without.*tools/i.test(message))return '工具调用参数不兼容，请检查功能接口';
    if(/temperature/i.test(message))return '模型不支持当前温度参数，请检查接口配置';
    if(/max.?tokens|context.*(length|limit)|too.*(long|tokens)/i.test(message))return '输入或输出长度超过模型限制，请调整任务范围';
    if(/model.*(not found|invalid|unsupported)/i.test(message))return '配置的模型标识不可用，请检查后台模型';
  }
  return safeGatewayHint(status);
}
export type ModelFinishReason = "stop" | "length" | "filtered" | "tool_calls" | "unknown";
export function modelFinishReason(value: unknown): ModelFinishReason {
  if (value === "length" || value === "max_tokens") return "length";
  if (value === "content_filter" || value === "refusal") return "filtered";
  if (value === "tool_calls" || value === "tool_use") return "tool_calls";
  if (value === "stop" || value === "end_turn" || value === "stop_sequence") return "stop";
  return "unknown";
}
const imageRequestTimeoutMs = numberEnv("IMAGE_REQUEST_TIMEOUT_MS", 180000);
export const MODEL_MAX_OUTPUT_TOKENS = numberEnv("MODEL_MAX_OUTPUT_TOKENS", 3000);

function numberEnv(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function parseProviderUsage(value: unknown): ChatResult["usage"] {
  if (!value || typeof value !== "object") return undefined;
  const usage = value as Record<string, unknown>;
  const reportedInput = usage.prompt_tokens ?? usage.input_tokens;
  const outputTokens = usage.completion_tokens ?? usage.output_tokens;
  const valid = (token: unknown): token is number => typeof token === "number" && Number.isSafeInteger(token) && token >= 0;
  if (!valid(reportedInput) || !valid(outputTokens)) return undefined;
  const object = (value: unknown): Record<string, unknown> | undefined => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  for (const field of ["prompt_tokens_details", "input_tokens_details", "cache_creation"]) {
    if (usage[field] !== undefined && !object(usage[field])) return undefined;
  }
  const promptDetails = object(usage.prompt_tokens_details), inputDetails = object(usage.input_tokens_details), creation = object(usage.cache_creation);
  if ([usage.cache_creation_input_tokens, creation?.ephemeral_5m_input_tokens, creation?.ephemeral_1h_input_tokens].some(v => v !== undefined && !valid(v))) return undefined;
  const reads = [promptDetails?.cached_tokens, inputDetails?.cached_tokens, usage.cache_read_input_tokens].filter(v => v !== undefined);
  if (reads.some(v => !valid(v)) || reads.some(v => v !== reads[0])) return undefined;
  const read = (reads[0] ?? 0) as number;
  const write5m = creation?.ephemeral_5m_input_tokens ?? 0, write1h = creation?.ephemeral_1h_input_tokens ?? 0;
  if (!valid(write5m) || !valid(write1h) || !Number.isSafeInteger(write5m + write1h)) return undefined;
  const write = usage.cache_creation_input_tokens ?? write5m + write1h;
  if (!valid(write) || write < write5m + write1h) return undefined;
  // OpenAI prompt/input totals include cached reads. Anthropic input_tokens excludes both cache buckets.
  // An OpenAI-shaped response with writes is ambiguous: retain it as unbillable, never guess.
  const includesCache = usage.prompt_tokens !== undefined || promptDetails?.cached_tokens !== undefined || inputDetails?.cached_tokens !== undefined;
  if (includesCache && (read > reportedInput || write > 0)) return undefined;
  const inputTokens = includesCache ? reportedInput - read : reportedInput;
  const computedTotal = inputTokens + read + write + outputTokens;
  const totalTokens = usage.total_tokens === undefined ? computedTotal : usage.total_tokens;
  if (!Number.isSafeInteger(computedTotal) || !valid(totalTokens) || totalTokens < computedTotal) return undefined;
  const hasCache = reads.length > 0 || usage.cache_creation_input_tokens !== undefined || creation !== undefined;
  return { inputTokens, outputTokens, totalTokens, ...(hasCache ? { cacheUsage: { read, write, write5m, write1h } } : {}), source: "provider" };
}

export async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number) {
  const controller = new AbortController();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let expired: ModelDeadlineError | undefined;
  const timeout = setTimeout(() => {
    expired = new ModelDeadlineError(timeoutMs);
    controller.abort();
    // After headers arrive, aborting fetch alone may leave a pending body read.
    void reader?.cancel().catch(() => {});
  }, timeoutMs);
  try {
    const response = await fetch(url, { ...init, redirect: "error", signal: controller.signal });
    if (expired) throw expired;
    // These gateway paths are non-streaming. Keep the deadline active until the
    // body finishes too; otherwise a stalled body can hold a user's funds forever.
    const maxBytes = 64 * 1024 * 1024;
    if (Number(response.headers.get("content-length")) > maxBytes) { controller.abort(); throw new Error("模型响应过大"); }
    reader = response.body?.getReader();
    const chunks: Uint8Array[] = []; let length = 0;
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > maxBytes) { controller.abort(); throw new Error("模型响应过大"); }
        chunks.push(value);
      }
    }
    // cancel() may resolve read() as done. Never parse a truncated body as a reply.
    if (expired) throw expired;
    const bytes = Buffer.concat(chunks);
    return new Response(bytes, { status: response.status, statusText: response.statusText, headers: response.headers });
  } catch (error) {
    if (expired) throw expired;
    if (error instanceof Error && error.name === "AbortError") {
      throw new ModelRequestError(408, timeoutReason(timeoutMs), true);
    }
    throw new ModelRequestError(503,"无法连接模型服务，请稍后重试");
  } finally {
    clearTimeout(timeout);
  }
}

function safeGatewayHint(status: number) {
  if (status === 401 || status === 403) return "模型授权配置异常，请联系管理员";
  if (status === 429) return "模型服务繁忙或额度不足，请稍后重试或联系管理员";
  if (status >= 500) return "模型服务暂时不可用，请稍后重试";
  return "模型服务拒绝了请求，请联系管理员核对接口配置";
}

export type ImageCallOptions = { imageSize?: 'auto' };
export async function callModel(
  model: ModelConfig,
  messages: Message[],
  safetyRules = "",
  requestId = "unknown",
  options: ImageCallOptions = {},
): Promise<ChatResult> {
  if (!model.enabled) throw new Error("模型未启用");
  if (!model.apiKey) throw new Error("模型缺少 API Key");
  if (model.kind === "image") return callImageModel(model, messages, safetyRules, requestId, options);
  if (model.protocol === "anthropic") return callAnthropicModel(model, messages, safetyRules, requestId);

  const systemMessages: Message[] = [safetyRules, model.systemPrompt]
    .map((content) => content.trim())
    .filter(Boolean)
    .map((content) => ({
      role: "system",
      content,
      createdAt: new Date().toISOString(),
      modelId: model.id
    }));

  const endpoint = `${model.baseUrl.replace(/\/$/, "")}/chat/completions`;
  const startedAt = Date.now();
  console.log(JSON.stringify({
    event: "model_request_started",
    requestId,
    modelId: model.id,
    model: model.model,
    inputMessages: messages.length,
    inputChars: messages.reduce((total, message) => total + message.content.length, 0),
    maxOutputTokens: MODEL_MAX_OUTPUT_TOKENS
  }));
  try {
    const response = await fetchWithTimeout(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${model.apiKey}`
      },
      body: JSON.stringify({
        model: model.model,
        messages: [...systemMessages, ...messages].map((message) => ({
          role: message.role,
          content: message.inputImageDataUrls?.length
            ? [
                { type: "text", text: message.content },
                ...message.inputImageDataUrls.map((url) => ({ type: "image_url", image_url: { url } }))
              ]
            : message.content
        })),
        temperature: 0.7,
        max_tokens: MODEL_MAX_OUTPUT_TOKENS
      })
    }, requestTimeoutMs);

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = safeGatewayHint(response.status);
      console.error(JSON.stringify({
        event: "model_upstream_error",
        requestId,
        modelId: model.id,
        model: model.model,
        status: response.status,
        detail
      }));
      const hint = detail;
      throw new Error(`模型调用失败（上游 ${response.status}）：${hint}`);
    }

    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== "string") throw new Error("模型响应格式不正确");
    console.log(JSON.stringify({
      event: "model_request_completed",
      requestId,
      modelId: model.id,
      durationMs: Date.now() - startedAt,
      outputChars: content.length
    }));
    return {
      content,
      usage: parseProviderUsage(payload?.usage),
      finishReason: modelFinishReason(payload?.choices?.[0]?.finish_reason),
      raw: payload
    };
  } catch (error) {
    console.error(JSON.stringify({
      event: "model_request_failed",
      requestId,
      modelId: model.id,
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : "未知错误"
    }));
    throw error;
  }
}

export async function callModelWithTools(
  model: ModelConfig,
  messages: ModelToolMessage[],
  tools: ModelToolDefinition[],
  requestId = "unknown",
  options: ToolModelOptions = {}
): Promise<ToolChatResult> {
  if (!model.enabled) throw new Error("模型未启用");
  if (!model.apiKey) throw new Error("模型缺少 API Key");
  if (model.kind !== "chat") throw new Error("ONE Local Agent 需要支持 function calling 的对话模型");
  outputTokenLimit(options.maxOutputTokens);
  if (options.textOnly && (tools.length || options.requiredTool || options.finalSummaryTools?.length)) throw new Error('纯文本生成不能同时配置工具');
  if (options.finalSummaryTools && (tools.length || options.requiredTool)) throw new Error('结果汇总不能同时要求执行工具');
  if (options.requiredTool && !tools.some(t => t.function.name === options.requiredTool)) throw new Error("指定工具未授权");
  if (model.protocol === "anthropic") return callAnthropicModelWithTools(model, messages, tools, requestId, options);

  const definitions = options.finalSummaryTools ?? tools;

  const endpoint = `${model.baseUrl.replace(/\/$/, "")}/chat/completions`;
  const startedAt = Date.now();
  console.log(JSON.stringify({
    event: "local_agent_model_request_started",
    requestId,
    modelId: model.id,
    model: model.model,
    inputMessages: messages.length,
    tools: tools.length
  }));
  try {
    const response = await fetchWithTimeout(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${model.apiKey}`
      },
      body: JSON.stringify({
        model: model.model,
        messages: messages.map(({inputImageDataUrls,cacheScope,...message})=>({...message,content:inputImageDataUrls?.length?[{type:'text',text:message.content||''},...inputImageDataUrls.map(url=>({type:'image_url',image_url:{url}}))]:message.content})),
        ...(definitions.length ? {tools: definitions, tool_choice: options.finalSummaryTools ? 'none' : options.requiredTool ? { type: "function", function: { name: options.requiredTool } } : "auto"} : options.textOnly ? {tool_choice:'none'} : {}),
        temperature: 0.2,
        max_tokens: outputTokenLimit(options.maxOutputTokens)
      })
    }, toolModelTimeoutMs(options));
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new ModelRequestError(response.status, safeProviderReason(payload,response.status));
    }
    const message = payload?.choices?.[0]?.message;
    if (!message || (message.content != null && typeof message.content !== "string")) throw new ModelResponseError();
    const toolCalls: ModelToolCall[] = Array.isArray(message.tool_calls)
      ? message.tool_calls.filter((item: unknown): item is ModelToolCall => {
          if (!item || typeof item !== "object") return false;
          const candidate = item as Partial<ModelToolCall>;
          return typeof candidate.id === "string" && candidate.type === "function" &&
            typeof candidate.function?.name === "string" && typeof candidate.function.arguments === "string";
        })
      : [];
    const finishReason=modelFinishReason(payload?.choices?.[0]?.finish_reason);
    const content=typeof message.content==='string'?message.content:'';
    // A provider's explicit cutoff/refusal is a real, billable result even
    // without readable text. Never turn it into an automatic protocol retry.
    if (!content.trim()&&!toolCalls.length&&!['length','filtered'].includes(finishReason)) throw new ModelResponseError();
    console.log(JSON.stringify({
      event: "local_agent_model_request_completed",
      requestId,
      modelId: model.id,
      durationMs: Date.now() - startedAt,
      toolCalls: toolCalls.length,
      finishReason,
      contentChars: content.length
    }));
    return {
      content,
      toolCalls,
      finishReason,
      usage: parseProviderUsage(payload?.usage)
    };
  } catch (error) {
    console.error(JSON.stringify({
      event: "local_agent_model_request_failed",
      requestId,
      modelId: model.id,
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : "未知错误"
    }));
    throw error;
  }
}

async function callAnthropicModelWithTools(
  model: ModelConfig,
  messages: ModelToolMessage[],
  tools: ModelToolDefinition[],
  requestId: string,
  options: ToolModelOptions = {}
): Promise<ToolChatResult> {
  const definitions = options.finalSummaryTools ?? tools;
  // Keep ONE's audited client-side search distinct from provider-native
  // web_search implementations. Only the wire name changes: tool history,
  // required choice and replies all round-trip to the original handler name.
  const wireName=(name:string)=>name==='web_search'?'one_public_lookup':name;
  if(definitions.some(t=>t.function.name==='one_public_lookup'))throw new Error('工具名称与网关内部别名冲突');
  const systemMessages = messages
    .filter((message) => message.role === "system" && typeof message.content === "string")
    .filter(message=>message.content?.trim());
  // Only a leading code-owned prefix is reusable. Dynamic dates, grants,
  // task state and personal material must follow the breakpoint. Never pad
  // short prompts just to reach a provider's caching minimum.
  const prefixEnd=systemMessages.findIndex(message=>message.cacheScope!=='stable');
  const stableCount=prefixEnd<0?systemMessages.length:prefixEnd;
  const stableText=systemMessages.slice(0,stableCount).map(m=>m.content!.trim()).join('\n\n');
  const dynamicText=systemMessages.slice(stableCount).map(m=>m.content!.trim()).join('\n\n');
  const system=stableText?[{type:'text',text:stableText,cache_control:{type:'ephemeral',ttl:'5m'}},...(dynamicText?[{type:'text',text:dynamicText}]:[])]:dynamicText;
  const anthropicMessages: Array<{ role: "user" | "assistant"; content: Array<Record<string, unknown>> }> = [];
  const append = (role: "user" | "assistant", blocks: Array<Record<string, unknown>>) => {
    const previous = anthropicMessages.at(-1);
    if (previous?.role === role) previous.content.push(...blocks);
    else anthropicMessages.push({ role, content: blocks });
  };

  for (const message of messages) {
    if (message.role === "system") continue;
    if (message.role === "tool") {
      append("user", [{
        type: "tool_result",
        tool_use_id: message.tool_call_id || "unknown",
        content: message.content || ""
      }]);
      continue;
    }
    const blocks: Array<Record<string, unknown>> = [];
    if (message.content) blocks.push({ type: "text", text: message.content });
    for(const url of message.inputImageDataUrls??[]){const match=url.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);if(!match)throw new Error('图片格式无效');blocks.push({type:'image',source:{type:'base64',media_type:match[1],data:match[2]}});}
    if (message.role === "assistant") {
      for (const call of message.tool_calls ?? []) {
        let input: unknown = {};
        try { input = JSON.parse(call.function.arguments || "{}"); } catch { input = {}; }
        blocks.push({ type: "tool_use", id: call.id, name: wireName(call.function.name), input });
      }
    }
    if (blocks.length) append(message.role, blocks);
  }

  // Runtime correction messages remain in the trusted top-level system text.
  // Without a continuation turn, moving them there leaves the wire history
  // ending in assistant prose, interpreted as unsupported prefill by newer
  // native models. This is server feedback, never a fabricated human request.
  const tail=anthropicMessages.at(-1);
  if(messages.at(-1)?.role==='system'&&tail?.role==='assistant'&&!tail.content.some(block=>block.type==='tool_use')){
    append('user',[{type:'text',text:'ONE 服务端续接：请依据当前用户原始要求和本轮校验意见继续。上一条助手回复不是新的用户要求，不新增权限，不重做已有成果。'}]);
  }

  const endpoint = `${model.baseUrl.replace(/\/$/, "")}/messages`;
  const startedAt = Date.now();
  console.log(JSON.stringify({
    event: "local_agent_model_request_started",
    requestId,
    modelId: model.id,
    model: model.model,
    protocol: "anthropic",
    inputMessages: anthropicMessages.length,
    tools: tools.length
  }));
  try {
    const response = await fetchWithTimeout(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": model.apiKey,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: model.model,
        system: system || undefined,
        messages: anthropicMessages,
        tools: definitions.length ? definitions.map((tool) => ({
          name: wireName(tool.function.name),
          description: tool.function.description,
          input_schema: tool.function.parameters
        })) : undefined,
        tool_choice: options.textOnly ? {type:'none'} : definitions.length ? (options.finalSummaryTools ? {type:'none'} : options.requiredTool ? { type: "tool", name: wireName(options.requiredTool), disable_parallel_tool_use: true } : { type: "auto" }) : undefined,
        max_tokens: outputTokenLimit(options.maxOutputTokens)
      })
    }, toolModelTimeoutMs(options));
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new ModelRequestError(response.status, safeProviderReason(payload,response.status));
    }
    const blocks = Array.isArray(payload?.content) ? payload.content : [];
    const content = blocks
      .filter((item: { type?: string; text?: unknown }) => item?.type === "text" && typeof item.text === "string")
      .map((item: { text: string }) => item.text)
      .join("\n");
    const toolCalls: ModelToolCall[] = blocks
      .filter((item: { type?: string; id?: unknown; name?: unknown }) => item?.type === "tool_use" && typeof item.id === "string" && typeof item.name === "string")
      .map((item: { id: string; name: string; input?: unknown }) => ({
        id: item.id,
        type: "function" as const,
        function: { name: item.name==='one_public_lookup'?'web_search':item.name, arguments: JSON.stringify(item.input ?? {}) }
      }));
    const finishReason=modelFinishReason(payload?.stop_reason);
    if (!content.trim() && !toolCalls.length&&!['length','filtered'].includes(finishReason)) throw new ModelResponseError();
    console.log(JSON.stringify({
      event: "local_agent_model_request_completed",
      requestId,
      modelId: model.id,
      protocol: "anthropic",
      durationMs: Date.now() - startedAt,
      toolCalls: toolCalls.length,
      finishReason,
      contentChars: content.length
    }));
    return {
      content,
      toolCalls,
      finishReason,
      usage: parseProviderUsage(payload?.usage),
    };
  } catch (error) {
    console.error(JSON.stringify({
      event: "local_agent_model_request_failed",
      requestId,
      modelId: model.id,
      protocol: "anthropic",
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : "未知错误"
    }));
    throw error;
  }
}

async function callAnthropicModel(
  model: ModelConfig,
  messages: Message[],
  safetyRules = "",
  requestId = "unknown"
): Promise<ChatResult> {
  const system = [
    safetyRules,
    model.systemPrompt,
    ...messages.filter((message) => message.role === "system").map((message) => message.content)
  ].map((content) => content.trim()).filter(Boolean).join("\n\n");
  const endpoint = `${model.baseUrl.replace(/\/$/, "")}/messages`;
  const startedAt = Date.now();
  console.log(JSON.stringify({
    event: "model_request_started",
    requestId,
    modelId: model.id,
    model: model.model,
    protocol: "anthropic",
    inputMessages: messages.length,
    inputChars: messages.reduce((total, message) => total + message.content.length, 0),
    maxOutputTokens: MODEL_MAX_OUTPUT_TOKENS
  }));
  try {
    const response = await fetchWithTimeout(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": model.apiKey,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: model.model,
        system: system || undefined,
        messages: messages
          .filter((message) => message.role === "user" || message.role === "assistant")
          .map((message) => ({ role: message.role, content: message.content })),
        max_tokens: MODEL_MAX_OUTPUT_TOKENS
      })
    }, requestTimeoutMs);
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = safeGatewayHint(response.status);
      console.error(JSON.stringify({
        event: "model_upstream_error",
        requestId,
        modelId: model.id,
        model: model.model,
        protocol: "anthropic",
        status: response.status,
        detail
      }));
      const hint = detail;
      throw new Error(`模型调用失败（上游 ${response.status}）：${hint}`);
    }
    const content = Array.isArray(payload?.content)
      ? payload.content.filter((item: { type?: string; text?: unknown }) => item?.type === "text" && typeof item.text === "string").map((item: { text: string }) => item.text).join("\n")
      : "";
    if (!content) throw new Error("模型响应格式不正确");
    console.log(JSON.stringify({
      event: "model_request_completed",
      requestId,
      modelId: model.id,
      protocol: "anthropic",
      durationMs: Date.now() - startedAt,
      outputChars: content.length
    }));
    return {
      content,
      usage: parseProviderUsage(payload?.usage),
      finishReason: modelFinishReason(payload?.stop_reason),
      raw: payload
    };
  } catch (error) {
    console.error(JSON.stringify({
      event: "model_request_failed",
      requestId,
      modelId: model.id,
      protocol: "anthropic",
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : "未知错误"
    }));
    throw error;
  }
}

async function callImageModel(
  model: ModelConfig,
  messages: Message[],
  safetyRules = "",
  requestId = "unknown",
  options: ImageCallOptions = {},
): Promise<ChatResult> {
  const userPrompt = [...messages].reverse().find((message) => message.role === "user")?.content;
  const prompt = [safetyRules, model.systemPrompt, userPrompt].map((item) => item?.trim()).filter(Boolean).join("\n\n");
  if (!prompt) throw new Error("图片提示词不能为空");

  const inputImages = [...messages].reverse().find((message) => message.role === "user")?.inputImageDataUrls ?? [];
  if (options.imageSize !== undefined && options.imageSize !== 'auto') throw new Error('图片尺寸设置无效');
  const size = options.imageSize ?? '1024x1024';
  const endpoint = `${model.baseUrl.replace(/\/$/, "")}/images/${inputImages.length ? "edits" : "generations"}`;
  const startedAt = Date.now();
  const request = inputImages.length
    ? imageEditRequest(model, prompt, inputImages, size)
    : {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${model.apiKey}`
        },
        body: JSON.stringify({
          model: model.model,
          prompt,
          n: 1,
          size
        })
      };
  const response = await fetchWithTimeout(endpoint, {
    ...request
  }, imageRequestTimeoutMs);

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = safeGatewayHint(response.status);
    throw new Error(`图片模型调用失败（上游 ${response.status}）：${detail}`);
  }

  const first = payload?.data?.[0];
  const imageUrl =
    typeof first?.b64_json === "string"
      ? `data:image/png;base64,${first.b64_json}`
      : typeof first?.url === "string"
        ? first.url
        : typeof payload?.output?.[0]?.url === "string"
          ? payload.output[0].url
          : typeof payload?.output?.[0]?.b64_json === "string"
            ? `data:image/png;base64,${payload.output[0].b64_json}`
            : "";
  if (!imageUrl) throw new Error("图片模型响应格式不正确");
  console.log(JSON.stringify({
    event: "image_request_completed",
    requestId,
    modelId: model.id,
    durationMs: Date.now() - startedAt
  }));
  return {
    content: "图片已生成",
    imageUrl,
    usage: parseProviderUsage(payload?.usage),
    raw: payload
  };
}

function imageEditRequest(model: ModelConfig, prompt: string, inputImages: string[], size: 'auto'|'1024x1024'): RequestInit {
  const form = new FormData();
  form.append("model", model.model);
  form.append("prompt", prompt);
  form.append("n", "1");
  form.append("size", size);
  inputImages.forEach((dataUrl, index) => {
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([\s\S]+)$/i.exec(dataUrl);
    if (!match) throw new Error("图生图输入图片格式不受支持");
    const mimeType = match[1].toLowerCase();
    const extension = mimeType === "image/jpeg" ? "jpg" : mimeType.slice("image/".length);
    const bytes = Uint8Array.from(Buffer.from(match[2], "base64"));
    form.append("image[]", new Blob([bytes], { type: mimeType }), `input-${index + 1}.${extension}`);
  });
  return {
    method: "POST",
    headers: { Authorization: `Bearer ${model.apiKey}` },
    body: form
  };
}
