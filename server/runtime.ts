import { store } from "./db.js";
import { OneKeyPresence } from "./oneKeyPresence.js";
import { LocalAgentService } from "./localAgentService.js";
import { ConnectorRegistry } from "./connectors/registry.js";
import { getnoteConnector } from "./connectors/getnote.js";
import { executionConnectors } from "./connectors/execution.js";
import { ConnectorService } from "./connectorService.js";
import { NotionMcpService } from "./knowledge/notionMcpService.js";
import { notionConnector } from "./connectors/notion.js";
import { RuntimeUpdateCatalog } from "./runtimeUpdate.js";
import { CodexGateway } from "./codexGateway.js";
import { ManagedExecutorDistribution } from "./managedExecutorDistribution.js";
import { RemoteMcpKnowledgeService } from "./knowledge/remoteMcpKnowledgeService.js";
import { FlomoMcpService } from "./knowledge/flomoMcpService.js";
import { flowusConfig, flomoConfig } from "./knowledge/remoteMcpProviders.js";
import { remoteMcpConnector } from "./connectors/remoteMcp.js";
import { YinxiangService } from "./knowledge/yinxiangService.js";
import { yinxiangConnector } from "./connectors/yinxiang.js";
import { FeishuService } from "./knowledge/feishuService.js";
import { feishuConnector } from "./connectors/feishu.js";
import { ImaService } from "./knowledge/imaService.js";
import { imaConnector } from "./connectors/ima.js";

export const oneKeyPresence = new OneKeyPresence(store);
export const codexGateway = new CodexGateway(store, scope => oneKeyPresence.requireProof(scope), {
  enabled: process.env.ONE_CODEX_GATEWAY_ENABLED === "true",
  baseUrl: process.env.ONE_CODEX_GATEWAY_URL?.trim() || "",
  modelId: process.env.ONE_CODEX_GATEWAY_MODEL_ID?.trim() || "",
  approvedModelIds: process.env.ONE_CODEX_GATEWAY_APPROVED_MODEL_IDS?.split(",").map(id=>id.trim()).filter(Boolean)
});
if (codexGateway.enabled()) oneKeyPresence.configureCodexGateway(task => codexGateway.prepare(task));
export const runtimeUpdateCatalog = new RuntimeUpdateCatalog();
export const managedExecutorDistribution = new ManagedExecutorDistribution();
export const localAgentService = new LocalAgentService(store, oneKeyPresence);
export const notionMcpService = new NotionMcpService(store);
export const flomoMcpService = new FlomoMcpService(store);
export const flowusMcpService = new RemoteMcpKnowledgeService(store, flowusConfig);
export const yinxiangService = new YinxiangService(store);
export const feishuService = new FeishuService(store);
export const imaService = new ImaService(store);
export const connectorRegistry = new ConnectorRegistry(
  [getnoteConnector, notionConnector(notionMcpService), yinxiangConnector(yinxiangService), remoteMcpConnector(flowusMcpService, flowusConfig), remoteMcpConnector(flomoMcpService, flomoConfig), feishuConnector(feishuService), imaConnector(imaService), ...executionConnectors(oneKeyPresence, localAgentService, { preferCodex: codexGateway.enabled() })],
  (process.env.ONE_DISABLED_CONNECTORS || "").split(",").map(value => value.trim()).filter(Boolean)
);
export const connectorService = new ConnectorService(store, connectorRegistry);
