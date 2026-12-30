import type { ExecutorValues } from "./executorProfiles.js";
import type { OfficialFeatureValues } from "./officialFeatures.js";
import type { CredentialBinding } from "./featureCredentials.js";
export type WorkRun = {
  guideModelPaused?:true;
  guideModelChoice?:import('./modelQuality.js').GuideModelChoice;
  /** Exact original input is bound by the server, never copied by the router. */
  inputSource?:import('./taskInputSource.js').TaskInputSourceReference;
  materialScope?:'current'|'conversation';
  /** Only a server-routed task supplement shares its original cap with routing. */
  budgetIncludesRouting?:true;
  /** The selected material revision survives short later instructions. */
  materialSource?:import('./taskInputSource.js').TaskInputSourceReference;
  /** Exact selected originals, independent of optional conversational history.
   * Private server references, reauthorized before every use/paid call. */
  materialSources?:import('./taskInputSource.js').TaskInputSourceReference[];
  /** A multi-goal batch keeps its scoped brief; its full raw message is
   * provenance, not fresh instructions for every child. */
  inputContentMode?:'material'|'brief';
  /** Private model-only retry claims and conservative uncertain-cost bounds. */
  textModelAttempts?:Record<string,import('./modelStepRecovery.js').TextModelAttempt>;
  /** Server-owned execution identity, never a browser/model parameter. State
   * alone cannot identify local work after a failed admission. */
  executionMode?:'local';
  /** Exact human request for a never-started proposal, on this same task. */
  proposalBase?:import('./taskInputSource.js').TaskInputSourceReference;
  localExecution?:{deviceId:string;installationId?:string;targetName?:string;admissionRevision?:number};
  /** Server-created practice contract. No source body or browser authority. */
  onboardingPractice?:{id:string;stage:'first'|'web';material?:import('./onboardingPractice.js').PracticeMaterial};
  workflow?:import('./taskWorkflow.js').WorkflowRun;
  /** Exact same-task completed knowledge references, resolved and authorized
   * afresh for each model call. Retrieved bodies stay in their original proof. */
  knowledgeContext?:import('./workflowKnowledgeInputs.js').WorkflowKnowledgeReference[];
  /** Server-resolved published execution choices, never function arguments. */
  workflowModels?:Record<string,{modelId:string;systemPrompt:string;executorId:string;executorVersion:number}>;
  runtimeContext?:import('./runtimeContext.js').RuntimeContext;
  /** Prior connection failures stay auditable when the same durable run is
   * explicitly resumed. Refer to retained messages, not duplicate their body. */
  connectionRecoveries?:{operationId:string;sourceUpdatedAt:string;failureCode:string;failure?:import('../src/coordinatorRecovery.js').CoordinatorFailure;resultMessageId?:string;resultOutcome?:'completed'|'failed'|'partial'|'needs_input'|'returned';at:string}[];
  fixedWorkflow?:import('./fixedWorkflows.js').FixedWorkflowInvocation;
  steps?:import('./taskSteps.js').TaskStep[];
  contract?:{version:1;requiredFeatureIds:string[];requiredTools:string[];knowledgeSourceIds?:string[];execution:'model'|'direct'};
  /** Set only by the server for a single text-only question. */
  feasibilityReply?:true;
  directWord?:import('./wordReply.js').WordReplySource;
  directSpreadsheet?:import('./spreadsheetProcessing.js').SheetPlan;
  directVisual?:{tool:'oneHtml'|'oneFlowchart';document:import('./visualInput.js').VisualArtifactDocument};
  userReport?:string;
  /** Reviewed code-owned classification, never raw parameters/provider text. */
  toolRecovery?:import('./toolRecovery.js').ToolRecoveryDiagnostic;
  retryOfOperationId?:string;
  dependencyBlocked?:boolean;
  /** Reporting to ONE and the user's review are independent durable acknowledgements. */
  reportedToCoordinatorAt?: string;
  reportMessageId?: string;
  /** Explicit server-confirmed material update; legacy receipts keep revision zero. */
  reportRevision?: number;
  reportRevisionAt?: string;
  reviewedAt?: string;
  resultOutcome?: 'completed' | 'failed' | 'partial' | 'needs_input' | 'returned';
  notionTarget?: NonNullable<import('./types.js').Conversation['notionDocument']> & { referenceIds: string[] };
  /** Server-selected exact existing result, never a model-provided body or ID.
   * Digests bind both the original message and the body without ONE's known
   * appended delivery status. An old partial result remains partial. */
  notionArticleSource?: {conversationId:string;operationId:string;messageId:string;messageDigest:string;digest:string};
  /** Explicit manual read-only authorization to finish only this exact saved
   * attempt after delayed proof; never an authorization to replay its work. */
  notionVerificationSelection?:{operationId:string;expectedDigest:string;pageId?:string;asyncTaskId?:string;checkpointKey?:string;version:number;connectionId:string;grantId:string;parentId:string;requestedAt:string};
  notionReceipt?: { state: 'pending' | 'delivered' | 'verified' | 'uncertain'; pageId?: string; url?: string; asyncTaskId?: string; expectedDigest?: string; digest?: string;
    /** Quality checks run after delivery and never revoke its write receipt. */
    integrity?:{state:'pending'|'covered'|'missing'|'inconclusive';checkedAt?:string;sourceBlockCount?:number;matchedBlockCount?:number;missingBlockCount?:number;missingBlockIndexes?:number[];sourceChars?:number;remoteChars?:number;title?:'matched'|'different'|'unavailable';reason?:import('./notionContentIntegrity.js').NotionContentIntegrityReason|'source_unavailable'|'read_failed'|'title_difference'};
    /** A recognized response for this exact write. Body verification remains
     * separate, and legacy receipts never infer this fact from page existence. */
    /** Private de-duplication of terminal quality notices for this write. */
    integrityNoticeKey?:string;
    writeAcknowledgement?:{version:1;operationId:string;checkpointKey:string;pageId:string;expectedDigest:string;expectedRawDigest:string;acknowledgedAt:string;asyncTaskId?:string};
    /** The user selected an existing page and it was strictly read back. This
     * proves delivery content, never an acknowledgement of the original write. */
    linkRecovery?:{version:1;source:'user_supplied_page';selectionId:string;pageId:string;parentId:string;connectionId:string;grantId:string;checkpointKey:string;expectedRawDigest:string;expectedDigest:string;expectedCanonicalDigest:string;expectedLength:number;selectedAt:string;verifiedAt:string};
    /** Private create title captured before dispatch; never inferred from a
     * later conversation title when recovering an unknown create result. */
    expectedPageTitle?:string;
    /** Versioned, server-owned evidence of the exact write being checked. */
    checkpointKey?:string; canonicalVersion?:import('./notionCanonical.js').NotionCanonicalVersion; expectedCanonicalDigest?:string; expectedRawDigest?:string;expectedLength?:number;
    /** Comparison metadata only. Neither the authored text nor fetched title/body
     * belongs in diagnostics; old source/version digests remain immutable. */
    comparison?:{version:1;kind:'matched'|'title_missing'|'title_changed'|'body_mismatch'|'incomplete'|'read_failed';checkedAt:string;comparatorVersion:1|import('./notionCanonical.js').NotionCanonicalVersion;actualBodyDigest?:string;actualBodyLength?:number;actualSourceDigest?:string;actualSourceLength?:number;actualCanonicalDigest?:string;expectedCanonicalDigest?:string;expectedTitleDigest?:string;actualTitleDigest?:string};
    /** Explicit authored-H1/page-title boundary; source digests stay unchanged. */
    titleProjection?:import('./notionTitleProjection.js').NotionTitleProjection;
    /** Final intent is retained while readback is pending; it is not proof by itself. */
    final?:boolean;
    /** Durable read-only follow-up, never a queued model/write retry. Old receipts are not implicitly enrolled. */
    verification?:{state:'scheduled'|'checking'|'exhausted';version:number;attempt:number;nextCheckAt:string;deadlineAt:string;leaseId?:string;leaseUntil?:string;resumeCheckUsed?:boolean;lastReason?:'read_failed'|'mismatch'|'incomplete'|'authorization'|'stale'|'no_page'};
    error?: string; delivery?: 'not_sent' | 'rejected' | 'unknown'; diagnostic?: {phase: string; reason: string; upstreamCode?: string}; failureCode?: 'preflight_failed' | 'write_unconfirmed' | 'response_unrecognized' | 'async_unconfirmed' | 'readback_failed' | 'readback_mismatch' };
  featurePricingVersion?: 1;
  featureApprovals?: import('./featurePricing.js').FeatureApproval[];
  kind?: "image";
  /** Server-created welcome handoff. Retained on explicit retries; never client input. */
  welcomeOperationId?: string;
  welcomeSponsored?: boolean;
  welcomeGuide?:import('./welcomeGuide.js').WelcomeGuideFacts;
  welcomeManual?:import('./welcomeManual.js').WelcomeManualSnapshot;
  welcomeImageAttachmentId?:string;
  welcomeArtifacts?:{flowId?:string;pageId?:string};
  imagePrice?: number;
  imageCost?: number;
  state:
    "queued" | "running" | "completed" | "failed" | "interrupted" | "cancelled" | "prepared";
  executorId: string;
  executorVersion: number;
  values: ExecutorValues;
  modelId: string;
  modelPrompt: string;
  instruction: string;
  inputMessageId: string;
  originConversationId?: string;
  originMessageId?: string;
  parentOperationId?: string;
  expectedOutput?:'text'|'image'|'local_file';
  dependsOnOperationIds?: string[];
  budget: number;
  webSearch: boolean;
  sources: { id: string; binding: string }[];
  /** Explicit selection for measurement only. Older receipts have no source. */
  explicitSkillIds?: string[];
  skills: {
    id: string;
    releaseId: string;
    version: number;
    values: OfficialFeatureValues;
  }[];
  credentials: CredentialBinding[];
  unread?: boolean;
  error?: string;
  retryProgress?: { attempt: number; maxRetries: number; nextRetryAt: string };
  failureCode?: string;
  resultMessageId?: string;
};
