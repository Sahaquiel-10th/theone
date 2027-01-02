export type Role = "admin" | "user";

export type User = {
  workModelPreferences?: {workspaceId:string;userId:string;modelId:string;binding:string}[];
  productActivity?: import("./productActivity.js").ProductActivity;
  wechatBinding?: { workspaceId: string; subjectHash: string; linkedAt: string };
  methodLibrary?:import('./personalMethods.js').StoredMethodLibrary; qualityPreferences?:import('./modelQuality.js').QualityPreference[]; industry?:import('./industryState.js').IndustryState; teaching?:import('./teachingTypes.js').TeachingState; contextPreferences?:import('./runtimeContext.js').ContextPreferences[]; attentionStates?:import('./attention.js').AttentionState[]; featureBudgetPolicies?: import('./featurePricing.js').FeatureBudgetPolicy[]; id: string; oneNumber?: string; username: string; passwordHash: string; role: Role; defaultWorkspaceId: string; profile?: import("./betaProfile.js").AccountProfile; preferredModelId?: string; enabled: boolean; createdAt: string; featureCredentials?: import("./featureCredentials.js").FeatureCredential[]; registrationOrigin?:'visitor'|'wechat'; visitorAuthVersion?:number;analyticsExcluded?:boolean };
export type Workspace = { id: string; name: string; slug: string; kind?: "personal" | "company"; revision?: number; status: "active" | "suspended"; company?: { agreementRef: string; billing: "bank_transfer"; allowPublicSharing: boolean }; createdAt: string; updatedAt: string };
export type WorkspaceMember = { id: string; workspaceId: string; userId: string; role: "owner" | "member"; status?: "active" | "disabled"; permissions?: { knowledgeConnectionIds: string[]; featureIds: string[]; powerLimitMicros?: number }; createdAt: string };
export type ConversationFolder = { pinned?: boolean; id: string; workspaceId: string; userId: string; name: string; createdAt: string };

export type ModelConfig = {
  nativeSearchMode?: 'explicit';
  cachePrices?: CachePrices;
  cacheCostPrices?: CachePrices;
  longContextCostPrices?: { input: number; output: number; cache?: CachePrices };
  pricing?: ModelPricing;
  pricingHistory?: { pricing: ModelPricing; costInput: number; costOutput: number; cacheCostPrices?: CachePrices; longContextCostPrices?: ModelConfig["longContextCostPrices"]; cancelledAt?: string }[];
  id: string; name: string; provider: string; kind: "chat" | "image"; protocol: "openai" | "anthropic";
  baseUrl: string; apiKey: string; encryptedApiKey?: string; model: string; systemPrompt: string; enabled: boolean; isDefault: boolean;
  inputPowerPerMillion: number; outputPowerPerMillion: number; costInputPowerPerMillion: number; costOutputPowerPerMillion: number;
  imagePowerPerCall?: number; costImagePowerPerCall?: number;
  createdAt: string;
};

export type Message = {
  /** Owned project links actually consulted by the assistant. Re-authorize on open. */
  projectSources?: {conversationId:string; projectId:string}[];
  /** A topic marker is display history only. Untagged messages predate the first switch. */
  topicId?: string; kind?: 'topic';
  /** A durable failed submission, not a task-acceptance receipt or model answer. */
  rejectedSubmission?: {operationId:string;failure:import('../src/coordinatorRecovery.js').CoordinatorFailure;requestId?:string};
  finishReason?: import("./modelGateway.js").ModelFinishReason;
  id?: string; role: "user" | "assistant" | "system"; content: string; imageUrl?: string;
  attachments?: AttachmentSummary[]; sources?: SearchSource[]; inputImageDataUrls?: string[]; createdAt: string; modelId?: string;
  requestId?: string; knowledgeDiagnostics?: Omit<import("./knowledge/knowledgeService.js").KnowledgeRecallResult, "chunks">; attachmentWarning?: string;
};

export type MessageRecord = Required<Pick<Message, "id" | "role" | "content" | "createdAt">> & {
  /** Server-only offsets into this exact immutable receipt. Never copy
   * tool diagnostics or the next round's mutable answer into a past turn. */
  localDelivery?: { executionId:string; round:number; inputMessageId:string;
    state:'completed'|'failed'|'cancelled'; answerStart:number; answerLength:number };
  topicId?: string; kind?: Message['kind'];
  projectSources?: Message['projectSources'];
  rejectedSubmission?: Message['rejectedSubmission'];
  finishReason?: Message["finishReason"];
  workspaceId: string; userId: string; conversationId: string; modelId?: string; imageUrl?: string;
  attachmentIds?: string[]; sources?: SearchSource[]; tokenCount?: number;
  requestId?: string; knowledgeDiagnostics?: Message["knowledgeDiagnostics"]; attachmentWarning?: string;
};

export type Conversation = {
  /** A newly delegated execution is presented beneath its originating turn. */
  delegatedFrom?: { conversationId: string; messageId: string; topicId: string };
  /** Explicitly created under the project-aware UI, even outside a project. */
  projectChat?: boolean;
  /** Explicit choice for ordinary replies only. The original model still
   * anchors dedicated workflows, their retry logic and local preparation. */
  projectReplyModelId?: string;
  projectAutoTitle?: boolean;
  /** Original direct-request title. Renaming must not break a replay of an accepted operation. */
  projectSubmissionTitle?: string;
  /** Reference to an explicitly copied text-only snapshot of an assistant topic. */
  sourceTopic?: { mainId: string; topicId: string; latestMessageId: string };
  /** Active topic on ONE's main conversation, original topic on a delegated task. */
  topicId?: string;
  notionDocument?: { connectionId: string; grantId: string; parentId: string; pageId?: string; url?: string };
  coordinatorMain?: boolean; executorProfileId?: string; workPaused?: boolean;
  /** A user stop is not the same as waiting for missing material. */
  workPauseReason?: 'needs_input'|'partial'|'failed'|'user_stopped';
  /** One-time automatic result-delivery origin; never advances with new chat messages. */
  taskResultReportSince?: string;
  /** A presentation choice for one exact outcome, never a job or delivery acknowledgement. */
  taskFollowUp?: { receiptId:string; disposition:'shelved'|'closed' };
  id: string; workspaceId: string; userId: string; modelId: string; agentId?: string; folderId?: string;
  archived: boolean; title: string; messages: Message[]; createdAt: string; updatedAt: string;
};

export type Agent = {
  id: string; workspaceId: string; ownerId: string; name: string; description: string; prompt: string; modelId: string;
  group: string; avatar: string; color: string; favoriteUserIds: string[]; useCount: number; allowFileUpload: boolean;
  allowImageInput: boolean; allowWebSearch: boolean; published: boolean; publicSlug: string; createdAt: string; updatedAt: string;
};

export type AttachmentKind = "image" | "document" | "spreadsheet" | "presentation" | "text";
export type Attachment = {
  officeArtifact?:'slides'|'file';
  reportEdition?:'reader';
  visualDocument?:import('./visualInput.js').VisualArtifactDocument;
  /** Owned welcome image associated server-side, never accepted from tool input. */
  welcomeImageId?:string;
  /** Server-generated personal explanation; never accepted from uploads. */
  welcomeGuide?:import('./welcomeGuide.js').WelcomeGuideFacts;
  welcomeShare?:{hash:string;expiresAt:string};
  sharedConversationIds?:string[];
  id: string; workspaceId: string; userId: string; originalName: string; mimeType: string; kind: AttachmentKind;
  size: number; storagePath: string; extractedText: string; conversationId?: string; messageId?: string; createdAt: string;
  status?: "uploading" | "queued" | "parsing" | "ready" | "failed";
  uploadedBytes?: number; parseError?: string; textChars?: number; segmentCount?: number;
};
export type AttachmentSummary = Pick<Attachment, "id" | "originalName" | "mimeType" | "kind" | "size" | "status" | "uploadedBytes" | "parseError" | "textChars" | "segmentCount" | "officeArtifact"> & {welcomeGuide?:boolean;visualDocument?:boolean};
export type SearchSource = { title: string; url: string; snippet: string };
export type SystemSettings = { qianhuiSource?: import("./knowledge/imaService.js").ImaFileScope; membershipOnlyRollout?: { id: string; activatedAt: string; giftedUsers: number }; membershipTrialRollout?: string; membershipBilling?: import("./memberships.js").MembershipCatalog; executorProfiles?: import('./executorProfiles.js').ExecutorProfile[]; safetyRules: string; rechargeCnyPerPower: number; aiTasks?: import("./aiTaskConfig.js").AiTaskConfigs; officialFeatures?: import("./officialFeatures.js").OfficialFeatureRecord[];publicCommercePolicy?:import('./publicSharingTypes.js').PublicCommercePolicy };

export type UserSavedMemory = {
  id: string; workspaceId: string; userId: string; conversationId?: string; sourceMessageId?: string;
  content: string; status: "active" | "deleted"; createdAt: string; updatedAt: string;
};

export type KnowledgeProviderId = "getnote" | "notion" | "yinxiang" | "flowus" | "feishu" | "flomo" | "ima";
export type RetrievalLog = {
  id: string; workspaceId: string; userId: string; conversationId: string; query: string; provider: KnowledgeProviderId | "multiple";
  matchedItemsJson: unknown; injectedContext: string; createdAt: string;
};

export type ContextTraceSection = {
  key: "safety" | "model_prompt" | "knowledge" | "attachments" | "web_search" | "history" | "current_input";
  title: string;
  content: string;
};

export type ContextTrace = {
  id: string; workspaceId: string; userId: string; conversationId: string; assistantMessageId: string;
  modelId: string; requestId?: string; query: string; responsePreview: string;
  sections: ContextTraceSection[]; executionSteps?: ExecutionTraceStep[]; createdAt: string;
};

export type ExecutionTraceStep = {
  requestedTool?: string;
  failureCode?: 'TOOL_NOT_OFFERED'|'TOOL_INPUT_REPAIR';
  step: number; tool: string; status: "returned" | "reused" | "rejected" | "failed"; query?: string;
  resultPreview: string; durationMs: number;
};

/** Reviewed, content-free call outcomes. Independent of how the whole turn ended. */
export const modelCallFailures = [
  'local_deadline', 'response_aborted', 'upstream_408', 'upstream_504', 'rate_limited',
  'unavailable', 'request_rejected', 'invalid_response',
] as const;
export type ModelUsageRecord = {
  modelFailure?: typeof modelCallFailures[number];
  /** Server-created local execution identity. Not a price or an authorization. */
  localExecution?: {taskId:string;round:number};
  inputProfile?: import('./oneContext.js').InputProfile;
  sponsorship?: { kind:'welcome_gift'; operationId:string;stage?:'manual'|'image' };
  batchBudget?: import('./executionBatchBudget.js').ExecutionBatchBudget;
  featurePriceSnapshot?: import('./featurePricing.js').FeaturePrice;
  /** Company payer snapshot; userId remains the employee who performed the work. */
  payerUserId?: string;
  commercial?:import('./publicSharingTypes.js').CommercialUsage;
  finishReason?: import("./modelGateway.js").ModelFinishReason;
  aiTaskVersion?: number;
  cacheUsage?: CacheUsage;
  cachePricesSnapshot?: CachePrices;
  cacheCostPricesSnapshot?: CachePrices;
  pricingSnapshot?: ModelPricing;
  longContextCostPricesSnapshot?: ModelConfig["longContextCostPrices"];
  contextPriceTier?: "standard" | "long";
  promptTokens?: number;
  modelNameSnapshot?: string;
  id: string; workspaceId: string; userId: string; conversationId: string; modelId: string; inputTokens: number;
  outputTokens: number; totalTokens: number; source: "provider" | "estimated" | "fixed" | "unknown"; chargedMicros?: number; costMicros?: number;
  inputPowerPerMillionSnapshot?: number; outputPowerPerMillionSnapshot?: number;
  costInputPowerPerMillionSnapshot?: number; costOutputPowerPerMillionSnapshot?: number;
  imagePowerPerCallSnapshot?: number; costImagePowerPerCallSnapshot?: number;
  reservedMicros?: number; calculatedChargeMicros?: number; billingCapped?: boolean;
  activity?: string; durationMs?: number; completedAt?: string; reviewReason?: string;
  requestId?: string; status?: "pending" | "success" | "failed" | "needs_review" | "waived"; createdAt: string;
};

export type PowerAccount = {
  membershipWelcomeGift?: { campaignId: string; months: number; startsAt: string };
  membershipPeriods?: import("./memberships.js").MembershipPeriod[];
  powerHolds?: import("./memberships.js").PowerHold[];
  paidBalanceMicros?: number;
  /** Settled, withdrawal-eligible power; subset of permanent balance, never inferred from topups/gifts. */
  withdrawableBalanceMicros?: number;
  id: string; workspaceId: string; userId: string; balanceMicros: number;
  /** Funds held by pending calls and calls awaiting explicit billing review. */
  reservedMicros?: number;
  createdAt: string; updatedAt: string;
};
export type PowerLedgerEntry = {
  membershipDebits?: {periodId:string;amountMicros:number}[];
  membershipAdjustment?: {periodId:string;beforeMicros:number;afterMicros:number};
  membershipMicros?: number;
  actorUserId?: string;
  paidPrincipalMicros?:number;bonusMicros?:number;
  id: string; workspaceId: string; userId: string; type: "gift" | "recharge" | "usage" | "adjustment" | "refund";
  amountMicros: number; balanceBeforeMicros: number; balanceAfterMicros: number; title: string; batchId?: string;
  modelId?: string; usageRecordId?: string; createdByUserId?: string; createdAt: string;
};
export type RechargeOrder = {
  product?: import("./memberships.js").MembershipProduct;
  fulfilledDeviceId?: string;
  externalPaymentReference?: string;
  membershipActivatedAt?: string;
  corporatePayment?: { agreementRef: string; bankReference: string; recordedBy: string };
  id: string; workspaceId: string; userId: string; requestedMicros: number; amountCny: number; cnyPerPowerSnapshot: number;
  status: "pending" | "paid" | "cancelled"; createdAt: string; paidAt?: string;
  payment?: { channel: "wechat"; resumeDigests?: string[]; amountMode?: "cny" | "power" | "permanent"; appId: string; mchId: string; amountFen: number; expiresAt: string; codeUrl?: string; transactionId?: string; state: "creating" | "pending" | "uncertain" | "paid" };
};
export type CachePrices = { read: number; write: number; write1h: number };
/** inputTokens excludes these buckets. write is aggregate writes; write1h is a subset. */
export type CacheUsage = { read: number; write: number; write5m: number; write1h: number };
export type ModelPricing = { version: number; label: string; multiplier: number; referenceInput: number; referenceOutput: number; referenceCache?: CachePrices; longContext?: { thresholdInputTokens: number; referenceInput: number; referenceOutput: number; referenceCache?: CachePrices }; publishedAt: string; effectiveAt?: string; explanation?: string };
export type AuditLog = {
  id: string; workspaceId?: string; actorUserId?: string; action: string; targetType: string; targetId?: string;
  details?: Record<string, unknown>; requestId?: string; createdAt: string;
};

export type KnowledgeConnection = {
  encryptedClientId?: string;
  credentialOwnerUserId?: string;
  credentialUpdateId?: string;
  retrievalScope?: { knowledgeBases: { id: string; name: string }[]; selectedIds: string[]; truncated: boolean };
  notionWriting?: { grantId: string; userId: string; authorizedAt: string; parentId?: string; referenceIds?: string[] };
  id: string; workspaceId: string; provider: KnowledgeProviderId; status: "pending" | "connected" | "error" | "revoked";
  clientId: string; encryptedApiKey?: string; encryptedAccessToken?: string; encryptedRefreshToken?: string; encryptedClientSecret?: string;
  oauthTokenAuthMethod?: "none" | "client_secret_post";
  documentWrites?: { id: string; userId: string; sourceMessageId: string; title: string; status: "pending" | "completed" | "uncertain"; documentId?: string; url?: string; createdAt: string }[];
  authorizationSession?: ConnectorAuthorizationSession;
  providerSpaceId?: string; providerSpaceName?: string; providerUserId?: string;
  credentialExpiresAt?: string; lastCheckedAt?: string; lastError?: string; createdAt: string; updatedAt: string;
};

export type ConnectorAuthorizationSession = {
  id: string; workspaceId: string; userId: string; connectorId: KnowledgeProviderId;
  protocol: "device_authorization" | "oauth_pkce" | "oauth1";
  status: "pending" | "exchanging" | "verifying" | "failed";
  stateHash?: string; encryptedPayload: string; expiresAt: string; nextAttemptAt?: string;
  createdAt: string; updatedAt: string;
};

export type ExecutionTaskStatus = "queued" | "selecting_target" | "running" | "completed" | "failed" | "cancelled";
export type ExecutionTask = {
  /** Server-side folder binding as of the original local execution. */
  projectId?: string;
  proposal?: import('./localProposal.js').LocalProposal;
  batchBudget?: import('./executionBatchBudget.js').ExecutionBatchBudget;
  id: string; workspaceId: string; userId: string; conversationId: string; sourceMessageId: string;
  provider: "codex" | "local_agent"; status: ExecutionTaskStatus; instruction: string; deviceId: string;
  installationId?: string; targetName?: string; providerThreadId?: string; finalResponse?: string; lastError?: string;
  dispatchOperationId?: string;
  preparationOperationId?: string;
  reportedToCoordinatorAt?: string;
  reportMessageId?: string;
  reportedRound?: number;
  noticeReadRound?: number;
  reportRound?: number;
  /** Private delivery binding, issued by the server before sending a local round. */
  deliveryAttempt?: { id: string; round: number; issuedAt: string };
  /** Private, server-created diagnosis; never accepted from a launcher. */
  executorFailure?: { attemptId: string; round: number; code: string };
  transportInterruption?: { attemptId: string; round: number;
    reason: 'proof_timeout' | 'heartbeat_timeout' | 'socket_close' | 'socket_error' | 'connection_replaced' | 'local_storage' | 'cancellation_pending';
    at: string; closeCode?: number };
  terminalReceipt?: { id: string; hash: string; attemptId: string; round: number; receivedAt: string;
    outcome: 'completed' | 'failed' | 'cancelled'; disposition: 'accepted' | 'supplemental'; receiptMessageId?: string };
  executionSafetyHold?: 'launcher_interrupted' | 'command_unconfirmed';
  createdAt: string; updatedAt: string; startedAt?: string; completedAt?: string;
};
export type ExecutionEvent = {
  id: string; workspaceId: string; userId: string; taskId: string;
  kind: "status" | "user_message" | "message" | "command" | "file_change" | "error";
  text: string; createdAt: string; round?: number;
};

export type OneKeyDevice = {
  id: string; serialNumber: string; workspaceId: string; userId: string; status: "active" | "revoked";
  /** WeChat-issued Keys never inherit platform privileges, even if the owner is later promoted. */
  accessScope?: "personal";
  /** Independently revocable elevation of a single verified personal Key. */
  adminRevision?: number;
  adminGrant?: {
    deviceId: string; userId: string; workspaceId: string; revision: number;
    issuer: { kind: "primary"; id: string } | { kind: "operator" }; grantedAt: string;
  };
  volumeUUID?: string; trustedInstallations?: string[];
  /** Revoked test credential, permanently retired when its replacement passes inspection. */
  returnedToStockAt?: string;
  publicKey: string; createdAt: string; lastUsedAt?: string; revokedAt?: string;
};

export type DeviceChallenge = {
  id: string; deviceId: string; installationId?: string; nonce: string; expiresAt: string; attempts: number; createdAt: string; usedAt?: string;
};

export type OneTimeLoginCode = {
  id: string; tokenHash: string; deviceId: string; installationId?: string; workspaceId: string; userId: string;
  expiresAt: string; createdAt: string; usedAt?: string;
};

export type Database = {
  factoryBook?: import("./oneFactory.js").FactoryBook;
  referralBook?: import("./referrals.js").ReferralBook;
  publications?: import("./publicSharingTypes.js").Publication[];
  publicSessions?: import("./publicSharingTypes.js").PublicSession[];
  publicRuns?: import("./publicSharingTypes.js").PublicRun[];
  chatOperations?: import("./chatOperations.js").ChatOperation[];
  users: User[]; workspaces: Workspace[]; workspaceMembers: WorkspaceMember[]; conversationFolders: ConversationFolder[];
  models: ModelConfig[]; conversations: Conversation[]; messages: MessageRecord[]; userSavedMemories: UserSavedMemory[];
  retrievalLogs: RetrievalLog[]; contextTraces: ContextTrace[]; modelUsageRecords: ModelUsageRecord[]; knowledgeConnections: KnowledgeConnection[];
  oneKeyDevices: OneKeyDevice[]; deviceChallenges: DeviceChallenge[]; oneTimeLoginCodes: OneTimeLoginCode[];
  powerAccounts: PowerAccount[]; powerLedger: PowerLedgerEntry[]; rechargeOrders: RechargeOrder[]; auditLogs: AuditLog[];
  agents: Agent[]; attachments: Attachment[]; executionTasks: ExecutionTask[]; executionEvents: ExecutionEvent[]; settings: SystemSettings;
};

export type PublicUser = Pick<User,
  "id" | "oneNumber" | "username" | "role" | "defaultWorkspaceId" | "enabled" | "createdAt" |
  "profile" | "preferredModelId" | "registrationOrigin" | "analyticsExcluded">;
export type PublicModel = Pick<ModelConfig, "id" | "name" | "kind" | "isDefault">;
export type AdminModel = Omit<ModelConfig, "apiKey" | "encryptedApiKey"> & { hasApiKey: boolean; canUseChannel?: boolean };
