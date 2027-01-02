import { aiTaskCatalog, findAiTaskDefinition, type AiTaskKind } from "./aiTaskCatalog.js";
import type { ModelConfig, SystemSettings } from "./types.js";
import { taskPrompts, taskToolDescriptions, taskToolNames } from "./aiTaskPresets.js";
import { validateImageTaskFields, type ImageTaskFields } from "./imageTaskConfiguration.js";

export const localTaskTools = ["list_files", "read_file", "search_text", "write_file", "replace_in_file", "run_command"] as const;
export type AiTaskValues = ImageTaskFields & { modelId: string; prompt: string; tools: string[]; maxSteps: number; promptMode?: "replace"; toolDescriptions?: Record<string, string>; enabled?: boolean; capabilityDiscoveryVersion?:1 };
export type AiTaskVersion = AiTaskValues & { version: number; publishedAt: string; publishedBy: string };
export type AiTaskRecord = { revision: number; draft: AiTaskValues; published?: AiTaskVersion; history: AiTaskVersion[] };
export type AiTaskConfigs = Partial<Record<AiTaskKind, AiTaskRecord>>;

export function defaultTaskValues(id: string): AiTaskValues {
  const tools = taskToolNames(id);
  return { modelId: "", prompt: taskPrompts[id] ?? "", promptMode: "replace", toolDescriptions: Object.fromEntries(tools.map(name => [name, taskToolDescriptions[name]])), tools, maxSteps: id === "local_agent" ? 24 : ["orchestrator", "task_worker", "coordinator"].includes(id) ? 4 : 1, ...(["orchestrator", "coordinator"].includes(id) ? { enabled: false } : {}),...(id==='coordinator'?{capabilityDiscoveryVersion:1 as const}:{}) };
}

/** Old published dispatchers gain metadata discovery without rewriting their snapshots.
 * Once edited, an explicit tool switch is authoritative, including disable. */
export function capabilityDiscoveryEnabled(values:Pick<AiTaskValues,'tools'|'capabilityDiscoveryVersion'>){
  return values.tools.includes('discover_capabilities')||values.capabilityDiscoveryVersion!==1&&values.tools.some(name=>['delegate_task','delegate_tasks'].includes(name));
}

/** Show legacy additive configurations faithfully; conversion is explicit on save. */
export function editableTaskValues(id: string, values?: AiTaskValues): AiTaskValues {
  const defaults = defaultTaskValues(id);
  if (!values) return defaults;
  return { ...defaults, ...values, ...(id==='coordinator'&&values.capabilityDiscoveryVersion!==1&&capabilityDiscoveryEnabled(values)?{tools:[...new Set([...values.tools,'discover_capabilities'])]}:{}), promptMode: "replace", prompt: values.promptMode === "replace" ? values.prompt : [defaults.prompt, values.prompt].filter(Boolean).join("\n\n"), toolDescriptions: { ...defaults.toolDescriptions, ...values.toolDescriptions } };
}

export function validateTaskValues(id: string, value: unknown, models: ModelConfig[]): AiTaskValues {
  const definition = findAiTaskDefinition(id);
  if (!definition || definition.implementation !== "existing") throw new Error("该任务尚未开放配置");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("任务配置无效");
  const input = value as Record<string, unknown>;
  if (typeof input.modelId !== "string" || typeof input.prompt !== "string" || input.prompt.length > 12000) throw new Error("模型或提示词无效，提示词最多 12000 字符");
  const imageFields = id === "image_generation" ? validateImageTaskFields(input) : {};
  if (id !== "image_generation" && ["imageRoute", "imageServiceModel", "imagePowerPerCall", "costImagePowerPerCall"].some((field) => input[field] !== undefined)) throw new Error("图片接口与按张额度只能在图片生成能力中配置");
  if (input.modelId && !models.some(model => model.id === input.modelId && model.enabled && (id === "image_generation" ? model.protocol === "openai" && (imageFields.imageRoute === "responses" ? model.kind === "chat" : ["chat", "image"].includes(model.kind)) : model.kind === definition.modelKind))) throw new Error("请选择已启用且类型匹配的模型");
  const allowed = taskToolNames(id);
  if (!Array.isArray(input.tools) || input.tools.some(tool => typeof tool !== "string" || !allowed.includes(tool))) throw new Error("存在不允许的工具");
  if (!Number.isInteger(input.maxSteps) || Number(input.maxSteps) < 1 || Number(input.maxSteps) > (id === "local_agent" ? 24 : ["orchestrator", "task_worker", "coordinator"].includes(id) ? 4 : 1)) throw new Error("执行步数无效");
  const descriptions: Record<string, string> = {};
  if (input.toolDescriptions !== undefined) {
    if (!input.toolDescriptions || typeof input.toolDescriptions !== "object" || Array.isArray(input.toolDescriptions)) throw new Error("工具说明无效");
    for (const [name, description] of Object.entries(input.toolDescriptions)) {
      if (!allowed.includes(name) || typeof description !== "string" || !description.trim() || description.length > 2000) throw new Error("工具说明须为 1—2000 字符，且只能编辑已接入工具");
      descriptions[name] = description.trim();
    }
  }
  if (input.promptMode !== undefined && input.promptMode !== "replace") throw new Error("提示词模式无效");
  if (input.enabled !== undefined && typeof input.enabled !== "boolean") throw new Error("启用状态无效");
  return { ...imageFields, ...(id==='coordinator'?{capabilityDiscoveryVersion:1 as const}:{}), modelId: input.modelId, prompt: input.prompt.trim(), tools: [...new Set(input.tools as string[])], maxSteps: Number(input.maxSteps), ...(["orchestrator", "coordinator"].includes(id) ? { enabled: input.enabled === true } : {}), ...(input.promptMode === "replace" ? { promptMode: "replace" as const } : {}), ...(input.toolDescriptions ? { toolDescriptions: descriptions } : {}) };
}

/** Global administrator-owned configuration, never a store for user context. */
export function updateTaskConfig(settings: SystemSettings, models: ModelConfig[], id: string, input: {
  revision: number; action: string; values?: unknown; version?: number;
}, actorId: string, timestamp: string) {
  const definition = findAiTaskDefinition(id);
  if (!definition || definition.implementation !== "existing") throw new Error("该任务尚未开放配置");
  const key = definition.id;
  const current = settings.aiTasks?.[key] ?? { revision: 0, draft: defaultTaskValues(key), history: [] };
  if (input.revision !== current.revision) throw new Error("配置已被修改，请重新打开后再保存");
  const next = structuredClone(current);
  if (input.action === "draft") next.draft = validateTaskValues(key, input.values, models);
  else if (input.action === "publish" || input.action === "rollback") {
    const source = input.action === "rollback" ? current.history.find(item => item.version === input.version) : current.draft;
    if (!source) throw new Error("历史版本不存在");
    const values = validateTaskValues(key, source, models);
    next.published = { ...values, version: (current.published?.version ?? 0) + 1, publishedBy: actorId, publishedAt: timestamp };
    next.draft = structuredClone(values);
    next.history.push(structuredClone(next.published));
  } else throw new Error("不支持的配置操作");
  next.revision++;
  settings.aiTasks ??= {};
  settings.aiTasks[key] = next;
  return next;
}

export function resolveAiTask(settings: SystemSettings, models: ModelConfig[], id: AiTaskKind, fallback: ModelConfig, choice?: "selected-chat" | "selected-work") {
  const definition = findAiTaskDefinition(id)!;
  if (definition.implementation !== "existing") throw new Error("任务执行器尚未启用");
  const config = settings.aiTasks?.[id]?.published;
  // A personal selection only changes the model for ordinary conversation
  // and general work. The published prompt, tools and limits stay in force.
  const useSelection = choice === "selected-chat" && ["coordinator", "task_worker", "chat", "orchestrator"].includes(id)
    || choice === "selected-work" && id === "codex_execution";
  const selected = !useSelection && config?.modelId ? models.find(model => model.id === config.modelId) : fallback;
  if (!selected?.enabled || selected.kind !== definition.modelKind) throw new Error(`${definition.name}配置的模型不可用，请联系管理员`);
  const model = structuredClone(selected);
  const values = structuredClone(config ?? defaultTaskValues(id));
  if (useSelection) values.modelId = model.id;
  // The template displayed as the default in administration must be the one
  // actually used. Published overrides (including an intentionally empty
  // prompt) are never silently replaced with a new preset.
  if (values.prompt) model.systemPrompt = [model.systemPrompt, values.prompt].filter(Boolean).join("\n\n");
  return { model, version: config?.version ?? 0, values, replacesPrompt: !config || config.promptMode === "replace" };
}

export function taskSummaries(settings: SystemSettings) {
  return aiTaskCatalog.map(definition => ({ ...definition, version: settings.aiTasks?.[definition.id]?.published?.version ?? 0 }));
}
