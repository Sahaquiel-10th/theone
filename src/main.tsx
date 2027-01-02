import {recordProductActivity,useWorkspaceVisit} from './productActivity';
import {executionWatch,watchMessage,validExecution,type ExecutionReadIssue} from './executionWatch';
import {ExecutionUsage,codexProgress,codexRunning,type ExecutionUsageSummary} from './ExecutionUsage';
import {LocalPreparation} from './LocalPreparation';
import './execution-watch.css';
import {DraftFiles, DraftFilesButton} from './DraftFiles';
import {useAttachmentDrop} from './attachmentDrop';
import './attachment-drop.css';
import {confirmAction} from './ConfirmAction';
import {coordinatorInputFeedback,coordinatorInputHint} from './coordinatorInput';
import {OneEye,type OneEyeMood} from './OneEye';
import {ProjectRail,ProjectHome,ProjectPages,ProjectControls,useProjectWorkspace} from './ProjectWorkspace';
import {projectLocalApi} from './ProjectFolder';
import {notionWriteRequested} from '../server/executionIntent';
import {projectGate,projectRoute,prepareReplyWork,undoReplyWork,type ReplyWork,type ProjectMode} from './projectExecution';
import {ProjectConversationMode,ProjectExecutionHint} from './ProjectConversationMode';
import {submitProjectTurn} from './projectCodexSubmission';
import {OneFluidSurface,getFluidLayout,type FluidFrame as FluidProgress} from "./fluid/OneFluidSurface";
import {useFluidActivityHeight} from './fluid/useFluidActivityHeight';
import {useFluidContentFlow} from './fluid/contentFlow';
import {useFluidPanels} from "./fluid/useFluidPanels";
import {WorkActivity} from './WorkActivity';
import {LocalProgressDetail} from './LocalProgressDetail';
import {freshReceipts,runningEntry,workActivity,updateActivityRun,type ActivityRow} from './fluid/workActivity';
import {localWorkOwner,localWorkView} from "./fluid/localWork";
import {fluidWorkbenchInsets} from './fluid/workbenchLayout';
import { CompanyPanel } from "./CompanyPanel";
import {AdminPowerControls, powerAmount} from './AdminPowerControls';
import {AdminAccount, type AccountOpen, type AccountSummary} from './AdminAccount';
import {StaticPreviewPanel} from './StaticPreviewPanel';
import type { identityAccess } from "../server/enterprisePolicy";
import React, { FormEvent, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback, useSyncExternalStore } from "react";
import {createModelPreference, draftModel} from './modelPreference';
import {DefaultModelPreference} from './DefaultModelPreference';
import {ProjectModelPicker} from './ProjectModelPicker';
import {QuickModelPicker} from './QuickModelPicker';
import { UnifiedCapabilityPanel } from "./UnifiedCapabilityPanel";
import { OfficialFeaturePanel } from "./OfficialFeaturePanel";
import { FeatureBudgetSettings, approveFeaturePrices } from './FeatureBudgetSettings';
import {ContextSettings,AttentionSettings,AttentionInbox} from './AttentionPanel';
import { FeatureMarketplace } from "./FeatureMarketplace";
import {SalesDesk} from './SalesDesk';
import {ProductMetricsPanel} from './ProductMetricsPanel';
import {useOneGreeting} from './OnePersonality';
import {ResponseProgress} from './ResponseProgress';
import {LocalTaskEmptyState} from './LocalTaskEmptyState';
import {KeyScreen} from './KeyScreen';
import {WorkspaceStartup} from './WorkspaceStartup';
import {WakeEntry,prepareWake} from './WakeEntry';
import {interruptWake,launcherEntry} from './wakeEntryState';
import './wake-entry.css';
import {useWorkspaceMotion} from './workspaceMotion';
import './workspace-motion.css';
import {workspaceStartupMode,workspaceDestinationPending} from './workspaceStartupState';
import {PersonalMethods,type MethodCommands} from './PersonalMethods';
import {IndustryExamples} from './IndustryExamples';
import {useLocalProposals,type ProposalView} from './LocalProposalDelivery';
import './industry-examples.css';
import './cover-lift.css';
import {IndustryWorkspaces} from './IndustryWorkspaces';
import {primaryWorkspaceNavigation} from './industryWorkspaceState';
import {defaultWorkspaceSurface,closeWorkspacePanel,openWorkspacePanel,exitIndustryPageNavigation,industryWorkspaceFromHref,observeWorkspaceViewport,openIndustryPageNavigation,readIndustryPageNavigation,syncIndustryPageNavigation,type IndustryPageLocation,type OnePageSurface} from './industryPageNavigation';
import type {IndustryWorkspaceId} from './industryWorkspaceState';
import {CommerceIndustryTool} from './CommerceIndustryTool';
import {ThingsPanel} from './ThingsPanel';
import {TaskReadAllButton} from './TaskReadAllButton';
import {StoryOnboarding} from './StoryOnboarding';
import {CuriousOnboarding} from './CuriousOnboarding';
import {OnboardingEntry} from './OnboardingEntry';
import {OneMessageAvatar} from './OneMessageAvatar';
import type {ConversationInlineEntry} from './conversationTimeline';
import {curiousLaunchInput,type CuriousLaunchMode} from './curiousLaunch';
import {clearCuriousReturn,readCuriousReturn,saveCuriousReturn} from './curiousReturn';
import type {CuriousOnboardingInput,CuriousOnboardingView} from '../server/curiousOnboarding';
import {CompanionSettings} from './CompanionSettings';
import {PracticeResume} from './PracticeResume';
import {onboardingEffectPreview} from './onboardingPreviewBoundary';
import {canReceiveGuideDraft,guideDraftText} from './guideDraft';
import './practice-onboarding.css';
import {WelcomeGuideCard,visualCardKind} from './WelcomeGuideCard';
import {AttachmentActions} from './AttachmentActions';
import {SavedWelcomeGuides} from './SavedWelcomeGuides';
import {AccountPreferencesLayout} from './AccountPreferencesLayout';
import {AppearanceSettings} from './AppearanceSettings';
import {resolvedAppearanceScene} from './appearancePreferences';
import {FluidWorkLayer} from './FluidWorkLayer';
import {MessageSources} from './MessageSources';
import {FeatureRunMonitor,FeatureRunHistory,type FeatureRunSummary} from './FeatureCatalog';
import './welcome-guide.css';
import type {JourneyInput,WelcomeContext} from '../server/onboardingJourney';
import {ActionMenu} from './ActionMenu';
import {remainingResultAttachments} from './taskMessagePresentation';
import {sendThingMessage} from './sendThingMessage';
import {CoordinatorConversation} from './preview/CoordinatorConversation';
import {useFollowLatest} from './useFollowLatest';
import {runtimeNoticeSeen, rememberRuntimeNotice} from './runtimeNoticeMemory';
import {executionNeedsReview} from './executionReview';
import {executionCanContinue,executionContinuationRequest,executionCancellationRequest,executionForHandoff,executionRecovery,executionResumeInstruction} from './executionRecovery';
import {ExecutionReconcileStop} from './ExecutionReconcileStop';
import {withTaskFollowUps,reminderTargets} from './taskFollowUp';
import {RailReminder,ReminderResult,ShelveAllReminders} from './TaskReminderControls';
import {FollowUpList,TopicControl} from './TaskRecordControls';
import './task-record-controls.css';
import {assistantWork} from './assistantWork';
import './assistant-work.css';
import {TaskTransferRail, dismissibleReceiptIds, visibleTransfers, transferSettled, type Transfer} from './TaskTransferRail';
import {taskCategory,taskUiOutcome,taskEntrySelection} from './taskAttention';
import {taskRetryScope} from './taskRetryScope';
import {notionReceiptForReview,notionWorkflowNeedsReview,unstartedLocalInput} from './taskRecovery';
import {taskConversationView} from './taskConversationView';
import {friendlyExecutionProgress,readCapturedNotices} from './friendlyTaskStatus';
import {internalTaskId} from './taskLink';
import {claimInitialTaskLink,settleInitialTaskLink,coordinatorTaskConversation,mergeHistoryPage,readTaskLink,rememberHistoryRecord,saveArchiveState,type TaskLinkReview} from './coordinatorTaskView';
import { ConversationHistoryRow, TaskLinkDialog } from './ConversationHistoryRow';
import {TaskWorkflowProgress} from './TaskWorkflowProgress';
import {TaskAvailableResults} from './TaskAvailableResults';
import {CheckTimeoutResult,TaskRecoveryGuidance} from './TaskRecoveryGuidance';
import {recoveryGuidance,retryAttachmentLabel,timeoutGuidance} from './recoveryGuidance';
import {timeoutReceipt} from './taskMessagePresentation';
import {FeatureShelf,type FeatureChoice} from './preview/FeatureShelf';
import {KnowledgeConnections} from './KnowledgeConnections';
import {rememberKnowledgeTask,takeKnowledgeTask,reviewedTaskSource,type ReviewedSource,type KnowledgeConnection} from './knowledgeConnectionState';
import {captureFeatureHandoff,FeatureHandoff,FeatureArmedRim,pulseFeatureComposer,type FeatureHandoffTransfer} from './FeatureHandoff';
import {featureSelectionTransition} from './featureHandoffMotion';
import {ResultSignal} from './preview/ResultSignal';
import {useWorkspacePreview} from './preview/useWorkspacePreview';
import {useCoordinator,type CoordinatorSubmission} from './useCoordinator';
import {coordinatorRestoredLocalIntent} from './coordinatorRestoredLocalIntent';
import {executionHandoffOutcome} from './executionHandoff';
import {useExecutionAppearance} from './useExecutionAppearance';
import { useComposerFeatures } from "./ComposerFeatures";
import { ComposerFeatureSuggestions } from './ComposerFeatureSuggestions';
import { LocalDeviceSettings } from './LocalDeviceSettings';
import {useLocalDeviceReadiness} from './useLocalDeviceReadiness';
import {localReadinessStatus,type LocalDeviceReadiness} from './localDeviceReadiness';
import { DocumentDestinationPicker, NotionWritingSettings, NotionReceiptNotice, type DocumentDestination } from './DocumentDestination';
import './preview/workspace-preview.css';
import './task-transfer.css';
import {waitingForCurrentReply} from './oneFocusState';
import {eyeRoute,isConversationShelfMove,type EyeRoute} from './oneEdgeMotion';
import {createEyeMotion} from './interruptibleEye';
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { MessageMarkdown, ImagePreview, hasInlineImage } from "./MessageMarkdown";
import { PublicSharingPage, SharingPanel } from "./PublicSharing";
import { TeachingPublicPage } from './TeachingPublicPage';
import "katex/dist/katex.min.css";
import {
  Archive,
  Check,
  Sparkles,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Copy,
  Database,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  FileSpreadsheet,
  Folder,
  LayoutGrid,
  FolderInput,
  Globe2,
  Image,
  KeyRound,
  Lightbulb,
  LockKeyhole,
  Lock,
  Menu,
  Maximize2,
  Minimize2,
  MessageSquare,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  Save,
  Send,
  Settings,
  ShieldCheck,
  Star,
  Trash2,
  Square,
  UserRound,
  Users,
  X,
  Zap
} from "lucide-react";
import "./styles.css";
import "./one-refinements.css";
import "./one-studio.css";
import "./one-surfaces.css";
import "./one-login.css";
import "./one-attention.css";
import "./one-beta.css";
import "./one-onboarding.css";
import './curious-onboarding.css';
import './companion-settings.css';
import './one-message-avatar.css';
import "./one-settings.css";
import './one-product.css';
import './account-preferences.css';
import './one-playful.css';
import './task-message-ux.css';
import "./fluid-workspace.css";
import './fluid-scenes.css';
import './fluid-conversation.css';
import './appearance-settings.css';
import './fluid-work-layers.css';
import './fluid-flow-integration.css';
import './fluid-workflow-system.css';
import './fluid-control-rhythm.css';
import './fluid/rail-clearance.css';
import './fluid/fluid-work-layer-arrival.css';
import './conversation-clarity.css';
import './ux-clarity.css';
import './response-progress.css';
import './task-rail-clarity.css';
import './workspace-status-clarity.css';
import './workspace-startup.css';
import './IndustryWorkspaces.css';
import './account-keys.css';
import './salesDesk.css';
import './admin-console.css';
import './admin-account.css';
import './conversation-turn.css';
import {ComposerAdd} from './ComposerMenu';
import './one-dialogue.css';
import {executionRoundAnchor,executionContinuationHint} from './executionRecovery';
import type {ConversationTurn} from './ConversationTurn';
import type {ConversationRunTurn} from '../server/conversationTurns';
import {ConversationReply} from './ConversationReply';
import {visibleRunState} from './conversationRuns';
import { adminRead } from './adminRead';
import { AdminDirectory, AdminShortcuts, type AdminRoute } from './AdminDirectory';
import { AccountKeys } from "./AccountKeys";
import { OneKeysTab } from "./AdminKeys";
import { accountScope, formatOneNumber, keyInventory, keyNumber, type AdminKey } from "./oneNumber";
import { Pagination, SearchPicker, SettingsDialog } from "./SettingsControls";
import { BetaUserInsights } from "./BetaUserInsights";
import { mergeTaskSnapshots, recoverTaskDraft } from "./oneStudioState";
import { buildTaskActivityRows, getSettledTaskTransitions, selectConversationExecution, shouldAutoReadTaskNotice, type TaskActivityRow } from "./oneTaskAttention";
import { OneCompanionEye as OneHeroEye } from "./OneCompanionEye";
import { api, apiForUser, ApiError, expectUser, announceSessionChange, SESSION_EVENT, SESSION_STORAGE_KEY } from "./oneApi";
import {KeyLogin,LogoutAction} from './KeyLogin';
import {confirmLogout,keyLoginFailure,retryKeyLogin,sameWorkspaceSession,startKeyLogin,type KeyLoginState} from './keySession';
import { chatSubmission, forgetChatSubmission, pendingChatSubmissions } from "./chatSubmission";
import {coordinatorDrafts} from './coordinatorDrafts';
import { ProfileNameEditor, BetaFeedbackControls, type AccountProfile, type ProfilePatch } from "./Onboarding";
import type { OnboardingHandbookOffer,WelcomeDelivery as Delivery } from '../server/onboardingHandbook';
import {WelcomeDelivery,followWelcomeDelivery} from './WelcomeDelivery';
import { PaymentPanel } from "./PaymentPanel";
import { CacheUsageDetails } from "./CacheUsageDetails";
import { PricingCatalog } from "./PricingPanel";
import { MembershipAdminPanel } from "./MembershipPanel";
import { GiftBatchHistory } from "./GiftBatchHistory";
import { reconcileRuntime, runtimeHeadline, runtimeUnconfirmed, runtimeRecoveryMessage, type RuntimeWait, type RuntimeUpdateStatus } from "./runtimeUpdateState";

type Role = "admin" | "user";
const PrivateApiContext = createContext<typeof api>(api);

type User = {
  access?: ReturnType<typeof identityAccess>;
  oneNumber?: string;
  id: string;
  defaultWorkspaceId: string;
  username: string;
  role: Role;
  enabled: boolean;
  createdAt: string;
  preferredModelId?: string;
  balanceMicros?: number;
  totalChargedMicros?: number;
  profile?: AccountProfile;
};

type Model = {
  pricing?: { referenceInput: number; referenceOutput: number; referenceCache?: { read: number; write: number; write1h: number }; longContext?: { thresholdInputTokens: number; referenceInput: number; referenceOutput: number; referenceCache?: { read: number; write: number; write1h: number } }; multiplier: number; version: number; label: string; effectiveAt?: string; publishedAt?: string; explanation?: string };
  cacheCostPrices?: { read: number; write: number; write1h: number };
  pricingHistory?: { pricing: NonNullable<Model["pricing"]>; cancelledAt?: string }[];
  id: string;
  name: string;
  provider: string;
  kind: "chat" | "image";
  protocol: "openai" | "anthropic";
  baseUrl: string;
  apiKey?: string;
  model: string;
  systemPrompt: string;
  enabled: boolean;
  isDefault: boolean;
  inputPowerPerMillion: number;
  outputPowerPerMillion: number;
  costInputPowerPerMillion: number;
  costOutputPowerPerMillion: number;
  imagePowerPerCall?: number;
  costImagePowerPerCall?: number;
  hasApiKey: boolean;
  canUseChannel?: boolean;
  createdAt: string;
};

type Message = {
  finishReason?: "stop" | "length" | "filtered" | "tool_calls" | "unknown";
  id?: string;
  role: "user" | "assistant" | "system";
  content: string;
  imageUrl?: string;
  attachments?: AttachmentSummary[];
  sources?: SearchSource[];
  createdAt: string;
  modelId?: string;
  requestId?: string;
  knowledgeDiagnostics?: { status: "used" | "no_match" | "not_connected" | "partial" | "failed"; failures: { message: string }[] };
  attachmentWarning?: string;
};

type AttachmentSummary = {
  officeArtifact?:'slides'|'file';
  welcomeGuide?:boolean;visualDocument?:boolean;
  id: string;
  originalName: string;
  mimeType: string;
  kind: "image" | "document" | "spreadsheet" | "presentation" | "text";
  size: number;
  status?: "uploading" | "queued" | "parsing" | "ready" | "failed";
  uploadedBytes?: number;
  parseError?: string;
};

type SearchSource = {
  title: string;
  url: string;
  snippet: string;
};

type AppCapabilities = {
  attachments: { enabled: boolean; maxFiles: number; maxBytes: number; imageMaxBytes?: number; extensions: string[] };
  webSearch: { enabled: boolean };
  knowledge?: { providers: KnowledgeConnection["provider"][] };
};

type ExecutionTask = {
  continuationIssue?: import('./executionRecovery').ExecutionContinuationIssue | null;
  roundInputMessageId?:string;
  roundReceiptMessageId?:string;
  startedAt?:string;
  proposal?:ProposalView;
  executionUsage?:ExecutionUsageSummary;
  activity?:ExecutionEvent[];
  id: string;
  dispatchOperationId?: string;
  preparationOperationId?: string;
  workspaceId: string;
  userId: string;
  conversationId: string;
  sourceMessageId: string;
  provider: "codex" | "local_agent";
  status: "queued" | "selecting_target" | "running" | "completed" | "failed" | "cancelled";
  targetName?: string;
  providerThreadId?: string;
  finalResponse?: string;
  lastError?: string;
  resultDeliveryPending?: boolean;
  blocksCurrentDevice?: boolean;
  requiresExecutionCheck?: boolean;
  reportRound?: number;
  createdAt: string;
  updatedAt: string;
};

type ExecutionEvent = {
  round?:number;
  id: string;
  taskId: string;
  kind: "status" | "user_message" | "message" | "command" | "file_change" | "error";
  text: string;
  createdAt: string;
};

type Conversation = {
  id: string;
  userId: string;
  modelId: string;
  agentId?: string;
  folderId?: string;
  archived: boolean;
  title: string;
  messages: Message[];
  messageCount?: number;
  messagesLoaded?: boolean;
  coordinatorMain?:boolean;
  executorProfileId?:string;
  workPaused?:boolean;
  createdAt: string;
  updatedAt: string;
};

type ConversationFolder = {
  id: string;
  userId: string;
  name: string;
  createdAt: string;
};

type Agent = {
  id: string;
  name: string;
  description: string;
  prompt: string;
  modelId: string;
  group: string;
  avatar: string;
  color: string;
  favoriteCount: number;
  favorited: boolean;
  useCount: number;
  allowFileUpload: boolean;
  allowImageInput: boolean;
  allowWebSearch: boolean;
  published: boolean;
  publicSlug: string;
  authorName: string;
  authorRole: Role;
  createdAt: string;
  updatedAt: string;
};

type PowerLedgerEntry = { id: string; type: "gift" | "recharge" | "usage" | "adjustment" | "refund"; amountMicros: number; balanceAfterMicros: number; title: string; createdAt: string; username?: string };
type RechargeOrder = { id: string; userId: string; requestedMicros: number; amountCny: number; status: "pending" | "paid" | "cancelled"; createdAt: string; username?: string; payment?: { channel: string; expiresAt?: string } };
type UsageRecord = { cacheUsage?: { read: number; write: number; write5m: number; write1h: number }; cachePricesSnapshot?: { read: number; write: number; write1h: number }; id: string; userId: string; modelId: string; inputTokens: number; outputTokens: number; totalTokens: number; chargedMicros?: number; costMicros?: number; requestId?: string; createdAt: string; username?: string; modelName?: string; source?: "provider" | "estimated" | "unknown" | "fixed"; status?: "pending" | "success" | "failed" | "needs_review" | "waived"; activity?: string; durationMs?: number;
  modelFailure?: import('../server/types').ModelUsageRecord['modelFailure'];
  turnFailure?: import('./coordinatorRecovery').CoordinatorFailure;
  turnTimeout?: 408 | 504;
};
type UsageTotals = { calls: number; inputTokens: number; outputTokens: number; chargedMicros: number; costMicros: number; unknownCostCalls?: number; reviewCalls?: number; failedCalls?: number };
type UserUsageSummary = {
  userId: string; workspaceId: string; username: string; role?: Role; enabled: boolean; balanceMicros: number; reservedMicros?: number;
  today: UsageTotals; sevenDays: UsageTotals; total: UsageTotals; conversationCount: number;
  knowledgeRecallCount: number; executionCount: number; activeKeyCount: number; activeDays7d?: number; lastUsedAt?: string;
};
type UsageActivity = { id: string; action: string; targetType: string; requestId?: string; createdAt: string; disconnectReason?: string };
type UserUsageDetail = { modelDeadlines?: ReturnType<typeof import('../server/modelGateway').modelDeadlineSettings>; diagnostics?:ReturnType<typeof import('../server/billingDiagnostics').billingDiagnostics>; user: { id: string; username: string; enabled: boolean }; usage: UsageRecord[]; activity: UsageActivity[]; pagination: { offset: number; limit: number; total: number; hasMore: boolean }; activityTotal: number; period: string };
type AuditItem = UsageActivity & { actorName?: string };
type ContextTraceSummary = { id: string; workspaceId: string; userId: string; username: string; conversationId: string; conversationTitle: string; modelName: string; requestId?: string; query: string; responsePreview: string; executionStepCount?: number; createdAt: string };
type ContextTraceDetail = ContextTraceSummary & { assistantMessageId: string; modelId: string; sections: { key: string; title: string; content: string }[]; executionSteps?: { step: number; tool: string; status: string; query?: string; resultPreview: string; durationMs: number }[] };

function dateTime(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function power(value = 0, digits = 4) { return (value / 1_000_000).toFixed(digits).replace(/\.?0+$/, ""); }

function localId(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function executionStepLabel(task:ExecutionTask|null,event?:ExecutionEvent) {
  if(task?.status==='selecting_target')return '请在这台电脑上选择项目文件夹';
  const codex=codexProgress(task);
  if(codex&&(!event||event.kind==='status'&&/^(?:Codex (?:已开始执行|会话已建立)|正在连接本机|开始执行|继续执行)/.test(event.text)))return codex;
  return friendlyExecutionProgress(event);
}

function executionStatusLabel(task: ExecutionTask | null, preparing = false) {
  if (preparing) return "我在准备这件事";
  if (!task) return "准备开始";
  if (task.requiresExecutionCheck) return '本机工具还没确认结束，请核对操作记录';
  if (task.resultDeliveryPending) return task.status === 'cancelled' ? '已请求停止，等待本机确认' : '本机结果还没确认，正在等反馈';
  if (task.status === "queued" || task.status === "selecting_target") return "正在连接本机";
  if (task.status === "running") return "正在替你工作";
  if(task.status==="completed"&&task.proposal)return task.proposal.checkedAt?"方案已核对":"网页待核对";
  if (task.status === "completed") return "本轮已有结果";
  if (task.status === "cancelled") return "任务已停止";
  return "这一步还没做成";
}

function isExecutionRunning(task?: ExecutionTask | null) {
  return Boolean(task && ["queued", "selecting_target", "running"].includes(task.status));
}

function titleFrom(content: string) {
  return content.replace(/\s+/g, " ").slice(0, 32) || "新对话";
}

function publicAgentUrl(slug: string) {
  return `${window.location.origin}/agents/${slug}`;
}

function readableFileSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}


function OnePupilMark({ className = "" }: { className?: string }) {
  return (
    <svg className={`one-pupil-mark ${className}`.trim()} viewBox="0 0 12 28" aria-hidden="true">
      <path d="M8.1 2.4C5.7 10.8 4.9 18.7 5.5 25.5" />
    </svg>
  );
}

function OneWorkingPresence({ message, expanded = false }: { message: string; expanded?: boolean }) {
  return (
    <div className={`one-working-presence ${expanded ? "expanded" : "compact"}`}>
      <div className="one-working-eye">
        {expanded ? <OneHeroEye mood="thinking" /> : <OneEye size="sm" mood="thinking" decorative />}
      </div>
      <div className="one-working-copy">
        <small>ONE · THINKING</small>
        <strong role="status">正在想…</strong>
        <span className="one-wait-line" key={message} aria-live="off">{message}</span>
      </div>
    </div>
  );
}

function OneWordmark({ inverse = false }: { inverse?: boolean }) {
  return (
    <span className={`one-wordmark ${inverse ? "inverse" : ""}`} aria-label="ONE">
      <OneEye size="sm" decorative />
      <span className="one-wordmark-letters">ne</span>
    </span>
  );
}

function AttachmentIcon({ kind, size = 15 }: { kind: AttachmentSummary["kind"]; size?: number }) {
  if (kind === "image") return <Image size={size} />;
  if (kind === "spreadsheet") return <FileSpreadsheet size={size} />;
  return <FileText size={size} />;
}

function AttachmentList({ attachments, removable, onRemove, onRetry }: {
  attachments: AttachmentSummary[];
  removable?: boolean;
  onRemove?: (attachment: AttachmentSummary) => void;
  onRetry?: (attachment: AttachmentSummary) => void;
}) {
  if (!attachments.length) return null;
  return (
    <div className={`attachment-list ${removable ? "pending" : ""}`}>
      {attachments.map((attachment) => (
        (!attachment.status||attachment.status==='ready')&&(attachment.welcomeGuide||attachment.visualDocument)?<WelcomeGuideCard key={attachment.id} id={attachment.id} title={attachment.originalName} kind={visualCardKind(attachment)}/>:
        <div className="attachment-chip" key={attachment.id}>
          {attachment.kind === "image" && (!attachment.status || attachment.status === "ready") ? (
            <img src={`/api/attachments/${encodeURIComponent(attachment.id)}/content`} alt="" />
          ) : <span className="attachment-file-icon"><AttachmentIcon kind={attachment.kind} /></span>}
          <span className="attachment-meta">
            <strong title={attachment.originalName}>{attachment.originalName}</strong>
            <small title={attachment.parseError}>{attachment.status === "uploading" ? `上传 ${Math.floor((attachment.uploadedBytes || 0) / attachment.size * 100)}%` : attachment.status === "queued" ? "等待解析" : attachment.status === "parsing" ? "正在解析" : attachment.status === "failed" ? "解析失败" : readableFileSize(attachment.size)}</small>
            {!removable?<AttachmentActions file={attachment}/>:null}
          </span>
          {removable && attachment.status === "failed" && onRetry ? <button className="attachment-retry" type="button" title="重试解析" onClick={() => onRetry(attachment)}>重试</button> : null}
          {removable && attachment.status !== "uploading" ? (
            <button type="button" title="移出草稿，保留文件" aria-label={`移出草稿 ${attachment.originalName}`} onClick={() => onRemove?.(attachment)}><X size={13} /></button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function Login({ onDone, onBack }: { onDone: (user: User) => void; onBack:()=>void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const [pending,setPending]=useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if(pending)return;
    setPending(true);
    setError("");
    try {
      const result = await api<{ user: User }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }), signal: AbortSignal.timeout(15_000)
      });
      onDone(result.user);
    } catch (err) {
      setPending(false);
      if(err instanceof ApiError&&err.status===401)setError('账号或密码不正确，请核对后再试。');
      else if(err instanceof ApiError&&err.code==='LOGIN_RATE_LIMITED')setError('登录尝试次数过多，请 15 分钟后再试。');
      else if(err instanceof ApiError&&err.code==='ONE_KEY_LOGIN_REQUIRED')setError('此账号请从绑定的 ONE Key 登录。');
      else setError('暂时无法确认登录，请检查网络后再试。');
    }
  }

  return (
    <main className="login-shell">
      <form className="login-panel" onSubmit={submit}>
        <div className="login-brand">
          <OneWordmark />
          <div className="login-divider" />
          <div>
            <h1>超级管理员登录</h1>
            <p>密码用于验证管理员身份。打开工作台仍需绑定的 ONE Key。</p>
          </div>
        </div>
        <label>
          账号
          <input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            name="workspace-account"
            spellCheck={false}
          />
        </label>
        <label>
          密码
          <input
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            type="password"
            autoComplete="current-password"
            name="workspace-passcode"
          />
        </label>
        {error ? <div className="error" role="alert">{error}</div> : null}
        <button className="primary" type="submit" disabled={pending||!username.trim()||!password}>
          <KeyRound size={18} />
          {pending?'正在验证…':'超级管理员登录'}
        </button>
        <button className="key-admin-entry" type="button" disabled={pending} onClick={onBack}>返回 ONE Key 登录</button>
      </form>
    </main>
  );
}

function ExecutionReadNotice({issue,check}:{issue:ExecutionReadIssue;check:()=>void}){
  return <div className="execution-read-notice" role="status">
    <span>{watchMessage(issue)}</span>
    <button type="button" disabled={issue.checking} onClick={check}>{issue.checking?'正在核对…':'核对进度'}</button>
  </div>;
}

function ExecutionDisclosure({ compact=false, hasReply=false, task, events, readNotice, stale, preparing, expanded, onToggle, onStop, onContinue, onCheck, onReconciled, actorRole = 'user', continuationDisabled = false, recoveryDisabled = false, localReadiness, awaitingInput = false, onEndWait, idPrefix = "one" }: {
  compact?:boolean;hasReply?:boolean;
  idPrefix?: string;readNotice?:React.ReactNode;stale?:boolean;
  task: ExecutionTask | null; events: ExecutionEvent[]; preparing: boolean; expanded: boolean;
  onToggle: () => void; onStop: (source: HTMLElement) => void;
  onContinue?: (source: HTMLElement) => void; onCheck?: () => void;
  continuationDisabled?: boolean;
  awaitingInput?:boolean; onEndWait?:()=>void;
  recoveryDisabled?: boolean; localReadiness?:LocalDeviceReadiness;
  actorRole?: Role; onReconciled?: (task: ExecutionTask, events: ExecutionEvent[]) => void;
}) {
  const [trace, setTrace] = useState("");
  const steps = events.filter(event => event.kind !== "user_message");
  // The task rail already announces startup alongside the takeover panel.
  const latestStep = idPrefix==='fluid-local'
    ? friendlyExecutionProgress(steps.at(-1))||'正在连接工作文件夹'
    : executionStepLabel(task,steps.at(-1));
  const api = useContext(PrivateApiContext);
  const status = preparing ? "preparing" : awaitingInput ? "needs_input" : executionNeedsReview(task) ? "needs_input" : task?.status || "preparing";
  const busy = preparing || isExecutionRunning(task);
  const recovery = executionRecovery(task);
  const uncertain=stale&&busy&&!preparing;
  const unverified=!!task?.proposal&&!task.proposal.checkedAt&&task.status==='completed';
  const simple=compact&&!uncertain&&!unverified&&!recovery&&!awaitingInput&&!executionNeedsReview(task)&&
    (busy||status==='completed'&&hasReply);
  return <section data-compact={simple||undefined} id={`${idPrefix}-current-execution`} className={`execution-disclosure ${status} ${expanded ? "is-expanded" : ""}`} aria-label="工作进展">
    <div className="execution-disclosure-header">
      <button className="execution-disclosure-toggle" type="button" aria-expanded={expanded} aria-controls={`${idPrefix}-execution-content`} onClick={onToggle}>
        <span className={`task-indicator ${uncertain||unverified ? "needs_input" : busy ? "running" : status}`} aria-hidden="true">{status === "completed"&&!unverified ? <Check size={12} /> : null}</span>
        {simple?<span className="work-progress" role="status">
          {busy?friendlyExecutionProgress(steps.at(-1))||'正在处理':'已完成'}{task?.provider==='codex'&&<small> · Codex</small>}
        </span>:<span><strong>{uncertain?'最新进度待核对':awaitingInput ? '等你确认后继续' : executionNeedsReview(task) ? '这轮有个问题，结果需要核对' : executionStatusLabel(task, preparing)}</strong><small>{uncertain?`上次确认 · ${executionStatusLabel(task)}`:preparing ? "正在连接这台电脑…" : awaitingInput ? "本机已暂停，要求和已有文件保留" : recovery?.title || (task?.status === "completed" ? "看看做了什么" : latestStep || "看看正在做什么")}</small></span>}
        <span className="execution-expand-label">{expanded ? "收起" : "展开"}</span><ChevronDown size={15} />
      </button>
      {busy || task?.resultDeliveryPending || task?.requiresExecutionCheck ? <button className="execution-stop" type="button" disabled={recoveryDisabled} onClick={event => onStop(event.currentTarget)}><Square size={10} />{busy?'停止工作':'再次请求停止原操作'}</button> : awaitingInput&&onEndWait ? <button className="execution-stop" type="button" onClick={onEndWait} title="本轮已暂停；结束等待显示，原任务和已有文件保留。"><Square size={10}/>结束等待</button> : null}
    </div>
    {readNotice}
    <div className="execution-disclosure-grid" data-open={expanded}>
      <div className="execution-disclosure-clip" inert={!expanded} aria-hidden={!expanded}>
        <div id={`${idPrefix}-execution-content`} className="execution-disclosure-body">
          {!busy&&!recovery&&executionContinuationHint(task)?<p role="status">{executionContinuationHint(task)}</p>:null}
          {!preparing&&task?.targetName ? <p className="execution-current-step">工作文件夹：{task.targetName}</p> : null}
          {task && !busy && task.targetName ? <StaticPreviewPanel key={task.id} taskId={task.id} entry={task.proposal?.path} readiness={localReadiness} request={(action, path) => api(`/api/executions/${encodeURIComponent(task.id)}/preview`, {method: 'POST', body: JSON.stringify({action, path})})}/> : null}
          {!busy && recovery ? <div className="execution-problem" role="status"><p>{recovery.message}</p>{recovery.canContinue && onContinue ? <button type="button" disabled={continuationDisabled} onClick={event=>onContinue(event.currentTarget)}>核对后继续这件事</button> : onCheck ? <button type="button" onClick={onCheck}>检查本机状态</button> : null}{task?<ExecutionReconcileStop actorRole={actorRole} task={task} disabled={recoveryDisabled} onReconcile={async request=>{const result=await api<{task:ExecutionTask;events:ExecutionEvent[]}>(request.path,{method:'POST',body:JSON.stringify(request.body)});onReconciled?.(result.task,result.events);}}/>:null}{task?.finalResponse?<MessageMarkdown>{task.finalResponse}</MessageMarkdown>:null}</div> : !hasReply && !busy && task?.status === "completed" && task.finalResponse ? <div className="markdown-body"><MessageMarkdown>{task.finalResponse}</MessageMarkdown></div> : null}
          {task&&!preparing?<ExecutionUsage task={task}/>:null}
          {steps.length > 0 ? <details className="execution-step-history"><summary>过程记录 · {steps.length} 条</summary><ol>{steps.slice(-30).map(event => <li key={event.id} className={event.kind}>{event.text}</li>)}</ol>{steps.length > 30 ? <small>最近 30 条</small> : null}</details> : null}
          {task ? <details className="execution-step-history" onToggle={async event => {
            if (!event.currentTarget.open || trace) return;
            setTrace("正在读取…");
            try {
              const result = await api<{ instruction: string }>(`/api/executions/${encodeURIComponent(task.id)}/trace`);
              setTrace(result.instruction);
            } catch (error) { setTrace(error instanceof Error ? error.message : "暂时无法读取"); }
          }}><summary>交给本机的完整安排</summary><pre>{trace}</pre></details> : null}
        </div>
      </div>
    </div>
  </section>;
}

type TaskNotice = { id: string; conversationId: string; title: string; outcome: "reply" | "completed" | "failed" | "cancelled"; taskId?: string; read?: boolean };

type RuntimeHandoff={pending?:RuntimeWait;recent?:RuntimeWait & {until:number}};
function ChatApp({ user, onLogout, handoff, waking, finishWake }: { waking:boolean; finishWake:()=>void; user: User; handoff: RuntimeHandoff; onLogout: () => Promise<void> }) {
  const guideEffectPreview=onboardingEffectPreview(window.location,document.documentElement.dataset.onePreviewMode);
  const [storyLaunchError,setStoryLaunchError]=useState(''),[storyLaunching,setStoryLaunching]=useState(false);
  const storyLaunchPending=useRef(false);
  const storyRequested=useRef(false),storyStarter=useRef<()=>Promise<void>>(async()=>{});
  const demo = useWorkspacePreview();
  const api = useContext(PrivateApiContext);
  useWorkspaceVisit(api,!demo.enabled&&user.role!=='admin'&&(!user.access?.workspaceId||user.access.workspaceId===user.defaultWorkspaceId));
  const coordinator = useCoordinator(api,user.id,!demo.enabled,user.access?.workspaceId??user.defaultWorkspaceId);
  const assistantSources=useMemo(()=>new Map(coordinator.snapshot?.conversation?.messages
    .filter(m=>m.projectSources?.length).map(m=>[m.id,m.projectSources] as const)),[coordinator.snapshot?.conversation?.messages]);
  const localDevice=useLocalDeviceReadiness(api);
  const localDeviceDescription=localReadinessStatus(localDevice.value,localDevice.status==='idle'||localDevice.status==='checking',localDevice.error).description;
  const preview = coordinator.enabled ? coordinator : demo;
  const [profile, setProfile] = useState<AccountProfile>(user.profile || { workspaceId: user.defaultWorkspaceId, displayName: "", onboarding: { knowledgeChoice: "pending" }, updatedAt: user.createdAt });
  const accountName = accountDisplayName(user, profile);
  function openProfile() { setAccountSection("profile"); openSurface("account"); }
  function applyProfile(next: AccountProfile) {
    // A slow initial profile read must not put the old name back after a save.
    setProfile(current => current.workspaceId === next.workspaceId && current.updatedAt > next.updatedAt ? current : next);
  }
  const [curiousEntered,setCuriousEntered]=useState(false),[curiousActive,setCuriousActive]=useState(false);
  const [curiousChecked,setCuriousChecked]=useState(false);
  const [curiousSeed,setCuriousSeed]=useState<{key:number;view:CuriousOnboardingView}>();
  const curiousLaunchRetry=useRef<{mode:CuriousLaunchMode;input:CuriousOnboardingInput}|undefined>(undefined);
  const curiousReturnChecked=useRef(false),curiousLaunchEpoch=useRef(0);
  const [handbookOffer,setHandbookOffer]=useState<OnboardingHandbookOffer>(),[handbookNotice,setHandbookNotice]=useState('');
  const [welcomeContext,setWelcomeContext]=useState<WelcomeContext>(),[profileLoaded,setProfileLoaded]=useState(false),[storyOpen,setStoryOpen]=useState(false),[storyHidden,setStoryHidden]=useState(false),[storyTaskId,setStoryTaskId]=useState('');
  const [delivery,setDelivery]=useState<Delivery>(),[deliveryBusy,setDeliveryBusy]=useState(false),[deliveryError,setDeliveryError]=useState(''),[dismissedDelivery,setDismissedDelivery]=useState('');
  const deliverySeenKey=`one-welcome-seen:${user.id}:${profile.workspaceId}`;
  useEffect(()=>{try{setDismissedDelivery(localStorage.getItem(deliverySeenKey)||'');}catch{setDismissedDelivery('');}},[deliverySeenKey]);
  function dismissWelcome(){if(!delivery)return;setDismissedDelivery(delivery.operationId);try{localStorage.setItem(deliverySeenKey,delivery.operationId);}catch{/* Optional local reminder preference only. */}}
  type WelcomeResponse={profile:AccountProfile;handbookOffer?:OnboardingHandbookOffer;welcomeContext?:WelcomeContext;welcomeDelivery?:Delivery;handbookNotice?:string};
  function acceptWelcome(result:WelcomeResponse){applyProfile(result.profile);setHandbookOffer(result.handbookOffer);setWelcomeContext(result.welcomeContext);setDelivery(result.welcomeDelivery);}
  async function checkWelcome(){setDeliveryBusy(true);setDeliveryError('');try{acceptWelcome(await api<WelcomeResponse>('/api/me/profile'));}catch{setDeliveryError('状态还没连上，设置和已有任务都保留着。');}finally{setDeliveryBusy(false);}}
  async function retryWelcome(){if(!delivery?.canRetry||deliveryBusy)return;setDeliveryBusy(true);setDeliveryError('');try{acceptWelcome(await api<WelcomeResponse>('/api/me/profile/onboarding',{method:'POST',body:JSON.stringify({action:'retry_delivery',operationId:delivery.operationId})}));void coordinator.refresh();}catch(e){setDeliveryError(e instanceof Error?e.message:'这次没安排好，先检查状态。');}finally{setDeliveryBusy(false);}}
  useEffect(()=>{
    if(demo.enabled)return;
    let live=true;
    void api<WelcomeResponse>('/api/me/profile').then(result=>{if(live)acceptWelcome(result);}).catch(()=>{}).finally(()=>{if(live)setProfileLoaded(true);});
    return()=>{live=false;};
  },[user.id,profile.workspaceId]);
  const welcomeTaskStatus=coordinator.state.tasks.find(task=>task.id===delivery?.taskId)?.status;
  useEffect(()=>{
    if(demo.enabled||!delivery||!followWelcomeDelivery(delivery,welcomeTaskStatus))return;
    let live=true,busy=false;
    const refresh=()=>{if(busy)return;busy=true;void api<WelcomeResponse>('/api/me/profile').then(result=>{if(live){setDelivery(old=>old?.operationId===result.welcomeDelivery?.operationId?result.welcomeDelivery:old);setDeliveryError('');}}).catch(()=>{if(live)setDeliveryError('状态暂时没连上，任务不会重复安排。');}).finally(()=>{busy=false;});};
    refresh();const timer=setInterval(refresh,5000);
    return()=>{live=false;clearInterval(timer);};
  },[user.id,profile.workspaceId,delivery?.operationId,delivery?.state,welcomeTaskStatus]);
  const [pendingRequests, setPendingRequests] = useState(() => pendingChatSubmissions(user.id));
  const [hasSubmittedChat, setHasSubmittedChat] = useState(false);
  const failedSubmissions = useRef(new Map<string, { content: string; attachmentIds: string[]; draftKey: string; featureIds?:string[]; selectionVersion?:number }>());
  const legacyFeaturePreparing=useRef(false);
  async function saveProfile(patch: ProfilePatch) {
    const result = await api<{ profile: AccountProfile; handbookOffer?:OnboardingHandbookOffer; handbookNotice?:string }>("/api/me/profile", { method: "PATCH", body: JSON.stringify(patch) });
    if (typeof patch.displayName === "string" && result.profile?.displayName !== patch.displayName.normalize("NFC").trim()) {
      throw new Error("还没确认新昵称，请重新保存。");
    }
    applyProfile(result.profile);setHandbookOffer(result.handbookOffer);setHandbookNotice(result.handbookNotice||'');
    if(patch.onboardingAction==='complete'&&result.profile.onboarding.handbook?.taskId)void coordinator.refresh();
    return result.profile;
  }
  async function saveStory(input:JourneyInput) {
    const result=await api<WelcomeResponse>('/api/me/profile/onboarding',{method:'POST',body:JSON.stringify(input)});
    acceptWelcome(result);
    if(result.profile.onboarding.journey?.stage==='complete'&&(input.action==='finish'||input.step==='features')) {
      const returnToChat=storyRequested.current;storyRequested.current=false;
      setStoryOpen(false);setStoryHidden(true);if(returnToChat){if(result.profile.onboarding.journey?.experience!==5)setComposeNew(true);openSurface('chat');}
      const guide=result.profile.onboarding.handbook;
      setHandbookNotice(result.welcomeDelivery?'':result.handbookNotice||'');setDismissedDelivery('');
      setStoryTaskId(guide?.status==='queued'?guide.taskId||'':'');
      void coordinator.refresh().catch(()=>{if(guide?.status==='queued')setHandbookNotice('使用说明已经安排好了，进度暂时没刷新出来。可以先聊，或刷新对话查看进度。');});
    }
    return result.profile;
  }
  function returnToMainChat(text?:string){
    switchDraft('new');
    openSurface('chat');
    setComposeNew(true);setPreviewHome(false);setActiveId('');setFocusedTask(false);
    if(preview.enabled){preview.dispatch({type:'select',taskId:null});preview.dispatch({type:'bind',taskId:null});}
    if(fluidPanels.activityOpen)fluidPanels.toggle('activity');
    focusFluid('main');
    if(text)setContent(previous=>previous.trim()&&previous!==text?previous+'\n\n'+text:text);
    requestAnimationFrame(()=>document.getElementById('one-studio-input')?.focus());
  }
  async function startStory(mode:CuriousLaunchMode='continue') {
    if(storyLaunchPending.current)return;
    if(guideEffectPreview){storyRequested.current=true;setStoryOpen(true);setStoryHidden(false);setWorkLayer('guide');setView('chat');return;}
    ++curiousLaunchEpoch.current;storyLaunchPending.current=true;setStoryLaunching(true);setStoryLaunchError('');
    try{
      let next:CuriousOnboardingView;
      // A lost response retries the original durable request, never a second restart.
      let pending=curiousLaunchRetry.current;
      if(!pending||pending.mode!==mode){
        next=await api<CuriousOnboardingView>('/api/me/profile/curious-onboarding');
        const input=curiousLaunchInput(next,mode,`curious_${crypto.randomUUID()}`);
        pending=input?{mode,input}:undefined;curiousLaunchRetry.current=pending;
      }
      if(pending)next=await api<CuriousOnboardingView>('/api/me/profile/curious-onboarding',{method:'POST',body:JSON.stringify(pending.input)});
      curiousLaunchRetry.current=undefined;
      clearCuriousReturn(sessionStorage,user.id,user.access?.workspaceId??user.defaultWorkspaceId);
      setProfile(next!.profile);setCuriousSeed(previous=>({key:(previous?.key??0)+1,view:next!}));
      storyRequested.current=true;setStoryOpen(true);setStoryHidden(false);setCuriousEntered(true);setCuriousActive(next!.session?.status==='active');
      returnToMainChat();
    }catch(e){
      if(e instanceof ApiError&&e.status===409)curiousLaunchRetry.current=undefined;
      throw e;
    }finally{storyLaunchPending.current=false;setStoryLaunching(false);}
  }
  storyStarter.current=startStory;
  async function startLegacyStory(){
    if(industryPageRef.current.open)leaveIndustryPage('chat');
    storyRequested.current=true;setStoryOpen(true);setStoryHidden(false);setCuriousEntered(false);setCuriousActive(false);
    if(preview.enabled){setWorkLayer('guide');setView('chat');}else openSurface('chat');
  }
  useEffect(()=>{
    if(!profileLoaded||curiousReturnChecked.current)return;
    curiousReturnChecked.current=true;
    const workspaceId=user.access?.workspaceId??user.defaultWorkspaceId;
    const mark=readCuriousReturn(sessionStorage,user.id,workspaceId),epoch=curiousLaunchEpoch.current;
    let live=true;
    void api<CuriousOnboardingView>('/api/me/profile/curious-onboarding').then(next=>{
      if(!live||epoch!==curiousLaunchEpoch.current)return;
      if(mark&&next.session?.id!==mark.sessionId)clearCuriousReturn(sessionStorage,user.id,workspaceId);
      if(!next.session)return;
      setProfile(next.profile);setCuriousSeed(previous=>({key:(previous?.key??0)+1,view:next}));setCuriousEntered(true);setCuriousActive(next.session.status==='active');
    }).catch(()=>{}).finally(()=>{if(live)setCuriousChecked(true);});
    return()=>{live=false;};
  },[profileLoaded,api,user.id,user.access?.workspaceId,user.defaultWorkspaceId]);
  function dismissStory(){storyRequested.current=false;setStoryHidden(true);setStoryOpen(false);closeWorkLayer();}
  useEffect(()=>{
    if(!guideEffectPreview)return;
    const open=()=>{void storyStarter.current();};window.addEventListener('one-onboarding-preview',open);
    return()=>window.removeEventListener('one-onboarding-preview',open);
  },[guideEffectPreview]);
  async function recoverAnswer(operationId: string) {
    try {
      const result = await api<{ conversation: Conversation }>(`/api/chat/operations/${encodeURIComponent(operationId)}`);
      const latest = await api<{ conversation: Conversation }>(`/api/conversations/${encodeURIComponent(result.conversation.id)}`).catch(() => result);
      result.conversation = latest.conversation;
      const failedDraft = failedSubmissions.current.get(operationId);
      if (failedDraft && resolvedDraftKey(composeKeyRef.current) === resolvedDraftKey(failedDraft.draftKey)
        && currentDraftRef.current.content === failedDraft.content
        && JSON.stringify(currentDraftRef.current.attachments.map(item => item.id)) === JSON.stringify(failedDraft.attachmentIds)) {
        setContent(""); setPendingAttachments([]); delete draftsRef.current[resolvedDraftKey(failedDraft.draftKey)];
      }
      if(failedDraft?.featureIds?.length&&failedDraft.selectionVersion===featureSelectionVersion.current)setFeatureForNext(current=>current.filter(feature=>!failedDraft.featureIds!.includes(feature.id)));
      failedSubmissions.current.delete(operationId);
      setConversations(items => [{ ...result.conversation, messagesLoaded: true }, ...items.filter(item => item.id !== result.conversation.id)]);
      setActiveId(result.conversation.id); setComposeNew(false); setView("chat"); setError(""); setFailedMessage("");
      forgetChatSubmission(user.id, operationId); setPendingRequests(pendingChatSubmissions(user.id));
    } catch (error) {
      // A 404 can race an earlier request still entering the server. Keep its ID
      // so a user retry remains idempotent; only an explicit safe failure resets it.
      if (error instanceof ApiError && error.retryable === true) { forgetChatSubmission(user.id, operationId); setPendingRequests(pendingChatSubmissions(user.id)); }
      setError(error instanceof Error ? error.message : "暂时无法确认，请稍后查看");
    }
  }
  const conversationPageSize = 30;
  const modelPreference=useMemo(()=>createModelPreference<Model>(api),[api]);
  const modelState=useSyncExternalStore(modelPreference.subscribe,modelPreference.getSnapshot);
  const {models}=modelState;
  const [storedConversations, setConversations] = useState<Conversation[]>([]);
  const listedConversations: Conversation[] = demo.enabled ? demo.state.tasks.map(task => ({id: task.id, title: task.title, userId: user.id, modelId: 'preview-model', archived: false, messagesLoaded: true, createdAt: user.createdAt, updatedAt: user.createdAt, messages: task.messages.map(message => ({id:message.id,role:message.role,content:message.text,createdAt:user.createdAt}))})) : coordinator.enabled ? [...coordinator.state.tasks.map(task=>{const old=storedConversations.find(c=>c.id===task.id),meta=coordinator.snapshot?.tasks.find(c=>c.id===task.id);return old||{id:task.id,title:task.title,userId:user.id,modelId:models.find(m=>m.isDefault)?.id||models[0]?.id||'',archived:false,messagesLoaded:false,messages:[],createdAt:user.createdAt,updatedAt:meta?.updatedAt||user.createdAt};}),...storedConversations.filter(c=>!coordinator.state.tasks.some(t=>t.id===c.id)&&!(c as Conversation&{coordinatorMain?:boolean}).coordinatorMain)] : storedConversations;
  const conversations=coordinator.enabled?listedConversations.map(item=>coordinatorTaskConversation(item,coordinator.details)):listedConversations;
  const [conversationPage, setConversationPage] = useState(1);
  const [hasMoreConversations, setHasMoreConversations] = useState(false);
  const [loadingMoreConversations, setLoadingMoreConversations] = useState(false);
  const [folders, setFolders] = useState<ConversationFolder[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [thingId,setThingId] = useState('');
  const [taskScope,setTaskScope] = useState<'tasks'|'features'>('tasks');
  const [thingDrafts,setThingDrafts] = useState<Record<string,string>>({});
  const [thingDestinations,setThingDestinations] = useState<Record<string,DocumentDestination>>({});
  const [resultLampOpen,setResultLampOpen] = useState(false);
  const [dismissedResults,setDismissedResults] = useState<string[]>([]);
  const [previewHome,setPreviewHome] = useState(true);
  const [featureForNext,setFeatureForNext]=useState<FeatureChoice[]>([]);
  const selectedFeaturesRef=useRef(featureForNext);selectedFeaturesRef.current=featureForNext;
  const featureSelectionVersion=useRef(0);
  const [featureTransfer,setFeatureTransfer]=useState<FeatureHandoffTransfer|null>(null);
  const [featureSelectionNotice,setFeatureSelectionNotice]=useState('');
  useEffect(()=>{setFeatureTransfer(current=>current&&!featureForNext.some(feature=>feature.id===current.featureId)?null:current);},[featureForNext]);
  const [draftModelOverride, setDraftModelId] = useState("");
  const draftModelId=draftModel(modelState,draftModelOverride);
  const [draftAgentId, setDraftAgentId] = useState("");
  const [draftWorkspaceId, setDraftWorkspaceId] = useState("");
  const methodCommands=useRef<MethodCommands>(null);
  const [content, setContent] = useState("");
  const [composerFocused,setComposerFocused]=useState(false);
  const [composerCursor,setComposerCursor]=useState(0);
  const [composerSuggestionDismiss,setComposerSuggestionDismiss]=useState(0);
  const featurePicker = useComposerFeatures({api,maxSelected:coordinator.enabled?8:1,text:content,setText:setContent,selected:featureForNext.map(f=>f.id),onChoose:chooseFeature});
  const [loadingByConversation, setLoadingByConversation] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const industryScopeKey=`${user.id}:${user.access?.workspaceId??user.defaultWorkspaceId}`;
  const defaultOneSurface=defaultWorkspaceSurface(user.access?.role);
  const [industryPage,setIndustryPage]=useState(()=>readIndustryPageNavigation(window,industryScopeKey,defaultOneSurface).page);
  const industryPageRef=useRef(industryPage);industryPageRef.current=industryPage;
  const [industryVisited,setIndustryVisited]=useState(industryPage.open);
  const industryPageShellRef=useRef<HTMLElement>(null);
  const applyIndustryLocationRef=useRef<(page:IndustryPageLocation)=>void>(()=>{});
  const [view, setView] = useState<OnePageSurface>(industryPage.surface);
  type WorkLayer = 'features'|'avatars'|'account'|'things'|'history'|'admin'|'company'|'guide';
  const [workLayer,setWorkLayer] = useState<WorkLayer|null>(null);
  const [visitedLayers,setVisitedLayers] = useState<WorkLayer[]>([]);
  const [featureOperationId,setFeatureOperationId] = useState('');
  const [featureOpenRequest,setFeatureOpenRequest] = useState(0);
  const [viewedFeatureOperation,setViewedFeatureOperation] = useState<string|undefined>();
  const [featureRuns,setFeatureRuns] = useState<FeatureRunSummary[]>([]);
  const [featureRunIssue,setFeatureRunIssue] = useState('');
  const [attentionCount,setAttentionCount] = useState(0);
  useEffect(()=>{if(workLayer)setVisitedLayers(old=>old.includes(workLayer)?old:[...old,workLayer]);},[workLayer]);
  const knowledgeReturnRef=useRef({notion:new URLSearchParams(window.location.search).get('notion'),provider:new URLSearchParams(window.location.search).get('knowledge'),status:new URLSearchParams(window.location.search).get('status')});
  // A connector callback may arrive before the coordinator finishes loading.
  // Adopt its settings destination without moving or remounting the main chat.
  useEffect(()=>{if(preview.enabled&&['account','things','features','avatars','admin','company'].includes(view)){if(!industryPage.open)setWorkLayer(view as WorkLayer);setView('chat');}},[preview.enabled,view,industryPage.open]);
  useEffect(()=>{
    const sync=()=>applyIndustryLocationRef.current(syncIndustryPageNavigation(window,industryScopeKey,defaultOneSurface));
    sync();window.addEventListener('popstate',sync);
    return()=>window.removeEventListener('popstate',sync);
  },[industryScopeKey]);
  const [accountSection, setAccountSection] = useState(() => { const params = new URLSearchParams(window.location.search); return params.has("notion") || params.has("knowledge") ? "knowledge" : "profile"; });
  const eyeMotion = useRef<ReturnType<typeof createEyeMotion> | null>(null);
  if (!eyeMotion.current) eyeMotion.current = createEyeMotion();
  useEffect(()=>()=>eyeMotion.current?.clear(),[]);
  const [editingAgentId, setEditingAgentId] = useState<string | "new">("new");
  const [showArchived, setShowArchived] = useState(false);
  const [isComposing, setIsComposing] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(()=>window.innerWidth>=1100&&window.innerHeight>=584);
  const [failedMessage, setFailedMessage] = useState("");
  const [workspaceSectionOpen, setWorkspaceSectionOpen] = useState(true);
  const [conversationSectionOpen, setConversationSectionOpen] = useState(true);
  const [collapsedWorkspaceIds, setCollapsedWorkspaceIds] = useState<Set<string>>(() => new Set());
  const [capabilities, setCapabilities] = useState<AppCapabilities>({
    attachments: { enabled: true, maxFiles: 4, maxBytes: 10 * 1024 * 1024, extensions: [] },
    webSearch: { enabled: false }
  });
  const [pendingAttachments, setPendingAttachments] = useState<AttachmentSummary[]>([]);
  const [draftFilesOpen,setDraftFilesOpen]=useState(false);
  const [blockedUpload,setBlockedUpload]=useState<{files:File[];available?:number}>();
  const [removedFromDraft,setRemovedFromDraft]=useState(false);
  const [uploadingAttachments, setUploadingAttachments] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [archiveFeedback, setArchiveFeedback] = useState<Pick<Conversation, 'title' | 'archived'> | null>(null);
  useEffect(() => {
    if (!archiveFeedback) return;
    const timer = window.setTimeout(() => setArchiveFeedback(null), 8000);
    return () => window.clearTimeout(timer);
  }, [archiveFeedback]);
  const [taskReview, setTaskReview] = useState<TaskLinkReview<Conversation> | null>(null);
  const taskLinkRequest = useRef<{ id: string } | null>(null);
  const historyPageRequest = useRef(0);
  const historySelection = useRef({ activeId, thingId });
  historySelection.current = { activeId, thingId };
  const historyOwner = { userId: user.id, workspaceId: user.access?.workspaceId ?? user.defaultWorkspaceId };
  const [historyQuery, setHistoryQuery] = useState("");
  const [knowledgeConnection, setKnowledgeConnection] = useState<KnowledgeConnection>({
    provider: "getnote",
    status: "disconnected"
  });
  const [notionConnection, setNotionConnection] = useState<KnowledgeConnection>({ provider: "notion", status: "disconnected" });
  const [yinxiangConnection, setYinxiangConnection] = useState<KnowledgeConnection>({ provider: "yinxiang", status: "disconnected" });
  const [imaConnection, setImaConnection] = useState<KnowledgeConnection>({ provider: "ima", status: "disconnected" });
  const [flomoConnection, setFlomoConnection] = useState<KnowledgeConnection>({ provider: "flomo", status: "disconnected" });
  const [flowusConnection, setFlowusConnection] = useState<KnowledgeConnection>({ provider: "flowus", status: "disconnected" });
  const knowledgeReads = useRef(new Map<KnowledgeConnection['provider'],symbol>());
  function updateKnowledgeConnection(next: KnowledgeConnection) {
    knowledgeReads.current.delete(next.provider);
    const apply = {getnote:setKnowledgeConnection, notion:setNotionConnection, yinxiang:setYinxiangConnection,
      flowus:setFlowusConnection, flomo:setFlomoConnection, ima:setImaConnection};
    apply[next.provider](next);
  }
  const [knowledgeTaskId,setKnowledgeTaskId] = useState('');
  const [reviewedSource,setReviewedSource] = useState<ReviewedSource|null>(null);
  useEffect(() => {
    const outcome = knowledgeReturnRef.current;
    const target = takeKnowledgeTask(sessionStorage, historyOwner, outcome.notion ? 'notion' : outcome.provider);
    if (target) setKnowledgeTaskId(target);
  }, []);
  useEffect(() => {
    if (accountSection !== 'knowledge' || (workLayer !== 'account' && view !== 'account')) setKnowledgeTaskId('');
  }, [workLayer,view,accountSection]);
  function openTaskConnections(id:string) {
    openSurface('knowledge');
    setKnowledgeTaskId(id);
  }
  function returnToKnowledgeTask(provider?:KnowledgeConnection['provider']) {
    const taskId=knowledgeTaskId;
    const sourceJobId=coordinator.details[taskId]?.recovery?.sourceJobId ?? followUps.find(item=>item.taskId===taskId)?.id;
    setReviewedSource(provider && sourceJobId ? {taskId,sourceJobId,provider} : null);
    if(!projectVisible&&coordinator.snapshot?.turns?.some(t=>t.taskId===taskId&&t.recovery?.kind==='connection')){
      closeWorkLayer();setView('chat');setPreviewHome(false);setActiveId('');
      requestAnimationFrame(()=>document.getElementById('recovery-'+taskId)?.scrollIntoView({block:'center'}));return;
    }
    void openLinkedTask(taskId);
  }
  function checkedSource(id:string,sourceJobId?:string) {
    return reviewedTaskSource(reviewedSource,id,sourceJobId,
      [knowledgeConnection,notionConnection,yinxiangConnection,flowusConnection,flomoConnection,imaConnection]);
  }
  function connectionNextStep(label:string) {
    return <p role="status">{label} 已连接。原任务仍暂停，点“继续这件事”后，ONE 会先核对这一步所需的权限。</p>;
  }
  const [runtimeUpdate, setRuntimeUpdate] = useState<RuntimeUpdateStatus | null>(null);
  const [runtimeUpdateIssue, setRuntimeUpdateIssue] = useState("");
  const [runtimeChecking, setRuntimeChecking] = useState(false);
  const [runtimeCheckFeedback, setRuntimeCheckFeedback] = useState("");
  const [runtimeSuccess,setRuntimeSuccess]=useState('');
  const [runtimeReadLost,setRuntimeReadLost]=useState(false);
  const [runtimeInstallError,setRuntimeInstallError]=useState('');
  const runtimeCheck=useRef({pending:false,dispatching:false,generation:0,manual:false,lastReceipt:'',mounted:true});
  const runtimeOwner=JSON.stringify([user.id,user.access?.workspaceId??user.defaultWorkspaceId]);
  useEffect(()=>{
    const controller=runtimeCheck.current;
    controller.mounted=true;
    return ()=>{controller.mounted=false;controller.generation++;handoff.pending=undefined;handoff.recent=undefined;};
  },[handoff]);
  const [runtimeUpdating, setRuntimeUpdating] = useState(false);
  const [executionTasks, setExecutionTasks] = useState<ExecutionTask[]>([]);
  const [actionReply,setActionReply]=useState<{id:string;round:number;status:string;pending:boolean;text:string}|null>(null);
  const replyingTo=useRef(0);
  function replyAt(task:ExecutionTask,text:string){
    setActionReply({id:task.id,round:task.reportRound??0,status:task.status,pending:!!(task.resultDeliveryPending||task.requiresExecutionCheck),text});
  }
  useEffect(()=>{
    if(!actionReply)return;
    const timer=window.setTimeout(()=>setActionReply(null),16000);
    return ()=>window.clearTimeout(timer);
  },[actionReply]);
  const [executionIssue,setExecutionIssue]=useState<ExecutionReadIssue|null>(null);
  const taskStatusUnavailable=!!executionIssue;
  const executionWorkspace=user.access?.workspaceId??user.defaultWorkspaceId;
  const watch=useMemo(()=>executionWatch<ExecutionTask>({
    api,userId:user.id,workspaceId:executionWorkspace,visible:()=>document.visibilityState==='visible',
    issue:setExecutionIssue,receive:tasks=>setExecutionTasks(items=>mergeTaskSnapshots(items,tasks)),
  }),[api,user.id,executionWorkspace]);
  const renderProposal=useLocalProposals(executionTasks,api,()=>{
    void watch.check();
    if(coordinator.enabled){
      void coordinator.refresh();
      if(thingId)void coordinator.load(thingId,true).catch(()=>undefined);
    }
  });
  const [outputDestination, setOutputDestination] = useState<DocumentDestination>('chat');
  const [selectedExecutionId, setSelectedExecutionId] = useState("");
  const [executionMode, setExecutionMode] = useState(false);
  const [connectionResuming,setConnectionResuming]=useState<string[]>([]);
  const [awaitingExecutionOperationId, setAwaitingExecutionOperationId] = useState('');
  const [preparingExecution, setPreparingExecution] = useState(false);
  const [showPreparation,setShowPreparation]=useState(false);
  const executionPreparationRef = useRef<{cancelled:boolean;operationId?:string;coordinator?:boolean}|null>(null);
  const stoppedPreparationIdsRef = useRef(new Set<string>());
  const stoppedExecutionIdsRef = useRef(new Set<string>());
  const [preparingConversationId, setPreparingConversationId] = useState("");
  const [executionSourceMessageId, setExecutionSourceMessageId] = useState("");
  const [takeoverTaskId, setTakeoverTaskId] = useState("");
  const [composeNew, setComposeNew] = useState(false);
  const [composeMode, setComposeMode] = useState<"chat" | "execution">("chat");
  const [failedTaskIds, setFailedTaskIds] = useState<Set<string>>(() => new Set());
  const [activityExpanded, setActivityExpanded] = useState(false);
  const [expandedExecutionId, setExpandedExecutionId] = useState("");
  const [focusedTask, setFocusedTask] = useState(false);
  const [revealExecutionId, setRevealExecutionId] = useState("");
  const [taskNotices, setTaskNotices] = useState<TaskNotice[]>([]);
  const [visibleReceiptId, setVisibleReceiptId] = useState("");
  const observedTasksRef = useRef<ExecutionTask[]>([]);
  const motionTasksRef = useRef<Set<string> | null>(null);
  const initialTaskLinkRef = useRef({opening:false,opened:false});
  const draftsRef = useRef<Record<string, { content: string; attachments: AttachmentSummary[] }>>({});
  const draftAliasesRef = useRef<Record<string, string>>({});
  const composeKeyRef = useRef("new");
  composeKeyRef.current = preview.enabled || composeNew || !activeId ? "new" : activeId;
  const currentDraftRef = useRef({ content, attachments: pendingAttachments });
  const restoreSequence=useRef(0);
  const restoreContext={topicId:coordinator.snapshot?.topicId??'',userId:user.id,workspaceId:user.access?.workspaceId??user.defaultWorkspaceId,
    uploadingAttachments,composeMode,outputDestination,draftModelId,boundTask:coordinator.state.boundTask,pending:Boolean(coordinator.state.pending)};
  const restoreContextRef=useRef(restoreContext);
  restoreContextRef.current=restoreContext;
  const restoredCoordinatorSubmission=useRef<CoordinatorSubmission|null>(null);
  const lastTopic=useRef<string|undefined>(undefined);
  const acceptedTopic=useRef<string|undefined>(undefined);
  const reviewTopicDraft=useRef(false);
  useEffect(()=>{
    const topic=coordinator.enabled?restoreContext.topicId:undefined;
    if(lastTopic.current!==undefined&&topic!==undefined&&lastTopic.current!==topic){
      restoredCoordinatorSubmission.current=null;
      reviewTopicDraft.current=acceptedTopic.current!==topic&&!!(currentDraftRef.current.content.trim()||currentDraftRef.current.attachments.length||selectedFeaturesRef.current.length);
    }
    lastTopic.current=topic;
  },[coordinator.enabled,restoreContext.topicId]);
  currentDraftRef.current = { content, attachments: pendingAttachments };
  useEffect(()=>{
    const receive=(event:Event)=>{
      const draft=event as CustomEvent<unknown>,text=guideDraftText(draft.detail);
      if(!text){event.preventDefault();return;}
      const target=(draft.detail as {taskId?:string}).taskId;
      if(target){
        if(thingDrafts[target]?.trim()){event.preventDefault();return;}
        setThingDrafts(old=>({...old,[target]:text}));openSurface('things',target);
        requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('.things-thread textarea')?.focus());return;
      }
      if(!canReceiveGuideDraft({text:currentDraftRef.current.content,attachments:currentDraftRef.current.attachments.length,features:selectedFeaturesRef.current.length,mode:composeMode})||(!preview.enabled&&!canReceiveGuideDraft({text:draftsRef.current.new?.content??'',attachments:draftsRef.current.new?.attachments.length??0,features:0,mode:'chat'}))){
        event.preventDefault();return;
      }
      // A guide only prepares a new chat draft. Sending remains an explicit action.
      beginNewTask();setContent(text);setOutputDestination('chat');setComposeMode('chat');openSurface('chat');
      requestAnimationFrame(()=>document.getElementById('one-studio-input')?.focus());
    };
    window.addEventListener('one-welcome-guide-draft',receive);
    return()=>window.removeEventListener('one-welcome-guide-draft',receive);
  });
  const viewedConversationRef = useRef("");


  // Ref-based layout effects must become enabled in the same commit that
  // mounts their DOM, including initial destination adoption and read retries.
  const startup=workspaceStartupMode({demoEnabled:demo.enabled,coordinatorReady:coordinator.ready,coordinatorEnabled:coordinator.enabled,hasSnapshot:Boolean(coordinator.snapshot),snapshotFailure:coordinator.snapshotFailure,destinationPending:workspaceDestinationPending(preview.enabled,view)});
  const workspaceContentMounted=startup==='workspace'||startup==='legacy';
  useEffect(()=>{
    if(!industryPage.open||!workspaceContentMounted)return;
    const frame=requestAnimationFrame(()=>{
      const shell=industryPageShellRef.current;
      const heading=Array.from(shell?.querySelectorAll<HTMLHeadingElement>('h1')??[]).find(element=>!element.closest('[hidden]'));
      (heading??shell)?.focus({preventScroll:true});
    });
    return()=>cancelAnimationFrame(frame);
  },[industryPage.open,industryPage.workspace,workspaceContentMounted]);
  const active = useMemo(() => conversations.find((item) => item.id === activeId), [activeId, conversations]);
  const targetConversation = preview.enabled || composeNew ? undefined : active;
  const activeModelId = targetConversation?.modelId || draftModelId;
  const activeLoadingKey = active?.id || "draft";
  const activeLoading = Boolean(loadingByConversation[activeLoadingKey]) || (preview.enabled && preview.state.tasks.some(task => task.id === activeId && task.status === 'running'));
  const executionTask = selectConversationExecution(executionTasks, activeId, selectedExecutionId);
  const thingExecutionTask = selectConversationExecution(executionTasks, thingId, selectedExecutionId);
  const executionEvents = executionTask?.activity??[];
  const readNotice=executionIssue?<ExecutionReadNotice issue={executionIssue} check={()=>void watch.check()}/>:null;
  function currentActionReply(task?:ExecutionTask|null){
    if(!task||!actionReply||actionReply.id!==task.id||actionReply.round!==(task.reportRound??0)||actionReply.status!==task.status
       ||actionReply.pending!==!!(task.resultDeliveryPending||task.requiresExecutionCheck))return;
    return actionReply.text;
  }
  function localFeedback(task?:ExecutionTask|null){
    const text=currentActionReply(task);
    return text?<><div className="execution-read-notice execution-action-reply" role="status">{text}</div>{readNotice}</>:readNotice;
  }
  const runningExecutions = executionTasks.filter(isExecutionRunning);
  const currentRunningExecution = runningExecutions.find(task => task.conversationId === activeId);
  const executionShortcut = currentRunningExecution || executionTask;
  const executionBusy = runningExecutions.length > 0;
  // Material follows the accepted local lifecycle, independently of the
  // execution lock. Confirmation and result reconciliation must not flash white.
  const executionAppearance = useExecutionAppearance({userId:user.id,workspaceId:user.access?.workspaceId??user.defaultWorkspaceId},executionTasks);
  const activeExecutionMode = executionAppearance.active;
  const targetLoading = preview.enabled ? Boolean(preview.state.pending) || coordinator.changingTopic || Boolean(loadingByConversation[activeLoadingKey]) : !composeNew && activeLoading;
  const studioIdle = view === "chat" && !activeId && (!preview.enabled || previewHome);
  const taskScroll = useFollowLatest<HTMLElement>(activeId, workspaceContentMounted && view === 'chat' && Boolean(active));
  const activePreparing = preparingExecution && preparingConversationId === activeId;
  const liveTaskIds = runningExecutions.map(task => task.id).sort().join("|");
  const currentModel = models.find((model) => model.id === activeModelId);
  const runtimeUpdateFailed = runtimeUpdate?.progress?.status === "failed";
  const activeAgentId = targetConversation?.agentId || draftAgentId;
  const activeAgent = agents.find((agent) => agent.id === activeAgentId);
  const canAttach = Boolean(currentModel) && (!activeAgent || activeAgent.allowFileUpload);
  const attachmentAccept = currentModel?.kind === "image"
    ? ".png,.jpg,.jpeg,.webp"
    : capabilities.attachments.extensions.map((extension) => `.${extension}`).join(",");
  const canSearch = currentModel?.kind === "chat" && capabilities.webSearch.enabled && (!activeAgent || activeAgent.allowWebSearch);
  const visibleConversations = conversations.filter((conversation) => conversation.archived === showArchived && conversation.title.toLocaleLowerCase().includes(historyQuery.trim().toLocaleLowerCase())).sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt));
  const ungroupedConversations = visibleConversations.filter((conversation) => !conversation.folderId);
  const isWaiting = (preview.enabled && (Boolean(preview.state.pending) || preview.state.tasks.some(task=>task.status==='running'))) || Object.values(loadingByConversation).some(Boolean) || executionBusy || preparingExecution;
  const greeting=useOneGreeting(`${view}:${activeId}`);
  const lampTasks = preview.enabled ? preview.state.tasks.filter(task=>task.unread && !dismissedResults.includes(`${task.id}:${task.messages.filter(message=>message.role==='assistant').at(-1)?.id}`)) : [];
  const lampKey=lampTasks.map(task=>`${task.id}:${task.messages.filter(message=>message.role==='assistant').at(-1)?.id}`).join('|');
  const coordinatorMetas = coordinator.snapshot?.transfers || coordinator.snapshot?.tasks || [];
  const baseTransfers: Transfer[] = [...coordinatorMetas.filter(t => t.running || t.queued || t.reconciling || t.state==='reconciling' || t.localPrepared || t.state==='prepared_local').map(t => ({id:`work:${t.id}`,taskId:t.id,title:t.title,phase:t.phase,state:t.state||(t.running?'running':t.reconciling?'reconciling':t.paused?'paused':t.localPrepared?'prepared_local':'queued'),reportable:false})),
    ...(coordinator.snapshot?.notices ?? []).map(n => ({id:n.id,taskId:n.taskId,title:n.title||conversations.find(c=>c.id===n.taskId)?.title||'这件事',state:n.state,reported:n.reported,read:n.read,outcome:n.outcome,reportable:true})),
    ...executionTasks.filter(t=>isExecutionRunning(t)).map(t=>({id:t.id,taskId:t.conversationId,
      phase:executionIssue?(executionIssue.checking?'正在核对本机进度':'最新进度待核对'):t.status==='selecting_target'?'请在电脑上选择文件夹':t.status==='queued'?'等待电脑接手':codexProgress(t)||'正在这台电脑上处理', title:conversations.find(c=>c.id===t.conversationId)?.title||'本机任务',state:t.status,local:true,reportable:false}))];
  const archivedTaskIds=new Set(conversations.filter(c=>c.archived).map(c=>c.id));
  const followUps=(coordinator.snapshot?.followUps??[]).filter(item=>!archivedTaskIds.has(item.taskId));
  const transfers=withTaskFollowUps(baseTransfers,followUps);
  const unviewedResultCount=new Set((coordinator.snapshot?.notices||[]).filter(n=>!n.read).map(n=>n.taskId)).size;
  const uniqueTransfers = [...new Map(transfers.map(t=>[t.id,t])).values()].map(task=>({...task,recovery:task.recovery||coordinator.snapshot?.transfers?.find(t=>t.id===task.taskId)?.recovery||coordinator.snapshot?.tasks.find(t=>t.id===task.taskId)?.recovery,workflow:task.workflow||coordinatorMetas.find(t=>t.id===task.taskId)?.workflow,updatedAt:task.updatedAt||
    coordinator.snapshot?.notices.find(n=>n.id===task.id)?.updatedAt
    || executionTasks.find(t=>t.id===task.id)?.updatedAt
    || coordinatorMetas.find(t=>t.id===task.taskId)?.updatedAt}));
  // Material-only animation: the coordinator and composer remain mounted in place.
  const fluidEnabled = startup==='workspace' && view === 'chat' && preview.enabled;
  useWorkspaceMotion({enabled:fluidEnabled,scope:JSON.stringify([user.id,executionWorkspace]),coordinator,featureRuns});
  const interrupted=interruptWake({
    startup, issue:Boolean(error||coordinator.snapshotFailure||storyLaunchError),
    update:{busy:runtimeUpdating,issue:runtimeUpdateIssue,waiting:handoff.pending,installError:runtimeInstallError},
    otherDestination:view!=='chat'||industryPage.open||Boolean(workLayer)||demo.enabled
  });
  useLayoutEffect(()=>{if(waking&&interrupted)finishWake();},[waking,interrupted,finishWake]);
  const wake=waking&&!interrupted?<WakeEntry onDone={finishWake} checkingUpdate={!runtimeUpdate&&!runtimeReadLost}/>:null;
  const legacyGuidePending=!!profile.onboarding.journey&&profile.onboarding.journey.stage!=='complete';
  const firstCurious=curiousChecked&&!storyHidden&&!hasSubmittedChat&&!conversations.length&&!profile.onboarding.completedAt&&!preview.state.dialogue.length&&(demo.enabled||coordinator.ready);
  const curiousVisible=view==='chat'&&workLayer!=='guide'&&!guideEffectPreview&&(!legacyGuidePending||curiousEntered)&&profileLoaded&&(curiousEntered||storyOpen||user.access?.kind!=='company'&&firstCurious);
  const [panelDrafts,setPanelDrafts]=useState<Record<string,string>>({});
  const projects=useProjectWorkspace(api,coordinator.enabled,JSON.stringify([
    coordinator.snapshot?.conversation?.updatedAt,coordinator.snapshot?.tasks[0]?.updatedAt,coordinator.snapshot?.total,
    preview.state.dialogue.at(-1)?.id,executionTasks[0]?.updatedAt,
  ]),{
    enter:()=>{if(industryPageRef.current.open)leaveIndustryPage('chat');closeWorkLayer();setView('chat');setHistoryOpen(false);setActiveId('');setPreviewHome(false);featurePicker.close();preview.dispatch({type:'select',taskId:null});},
    assistant:()=>{if(industryPageRef.current.open)leaveIndustryPage('chat');closeWorkLayer();setView('chat');setPreviewHome(false);setActiveId('');setHistoryOpen(false);},
    draft:(id,text)=>setPanelDrafts(old=>({...old,[id]:text})),
    archived:chat=>{closeWorkLayer();void openLinkedTask(chat.id);},
    changed:chat=>{
      setConversations(items=>items.map(c=>c.id===chat.id?{...c,title:chat.title,archived:chat.archived,folderId:chat.folderId,updatedAt:chat.updatedAt}:c));
      if(chat.archived&&coordinator.state.boundTask===chat.id)coordinator.dispatch({type:'bind',taskId:null});
      void coordinator.refresh().catch(()=>{});
    },
    open:id=>{setSelectedExecutionId('');void checkProjectExecution(id);void coordinator.load(id,true).then(()=>coordinator.acknowledge(id)).catch(e=>setProjectProblem(id,e.message));},
  });
  const [projectModes,setProjectModes]=useState<Record<string,ProjectMode>>({});
  const [projectPowerHint,setProjectPowerHint]=useState('');
  const [projectReferences,setProjectReferences]=useState<Record<string,ReplyWork|undefined>>({});
  const [projectChecks,setProjectChecks]=useState<Record<string,'loading'|'failed'|'ready'>>({});
  const projectReads=useRef(new Map<string,symbol>());
  async function checkProjectExecution(id:string){
    const token=Symbol();
    projectReads.current.set(id,token);
    setProjectChecks(old=>({...old,[id]:'loading'}));
    const confirmed=await loadLatestExecution(id);
    if(projectReads.current.get(id)===token)setProjectChecks(old=>({...old,[id]:confirmed?'ready':'failed'}));
  }
  const projectChatId=projects.selected?.id||'';
  const latestProjectExecution=selectConversationExecution(executionTasks,projectChatId);
  const projectReceipt=latestProjectExecution&&!isExecutionRunning(latestProjectExecution)
    ?[latestProjectExecution.id,latestProjectExecution.reportRound,latestProjectExecution.status,latestProjectExecution.roundReceiptMessageId,latestProjectExecution.resultDeliveryPending].join(':'):'';
  useEffect(()=>{
    if(!projectChatId||!projectReceipt)return;
    void coordinator.load(projectChatId,true).catch(()=>setProjectProblem(projectChatId,'本机已结束，请重新读取这段对话。'));
  },[projectChatId,projectReceipt]);
  const [switchingModelIn,setSwitchingModelIn]=useState('');
  const projectModelBusy=!!projectChatId&&switchingModelIn===projectChatId;
  const onProjectModelBusy=useCallback((pending:boolean)=>{
    setSwitchingModelIn(current=>pending?projectChatId:current===projectChatId?'':current);
  },[projectChatId]);
  // The introduction (including its completed history) lives in the assistant.
  // Its async return must never take over an explicitly opened project page.
  const projectVisible=fluidEnabled&&projects.enabled&&projects.page.kind!=='assistant';
  const viewingProject=projectVisible&&!industryPage.open&&!workLayer&&view==='chat'&&projectChatId&&coordinator.details[projectChatId]?.conversation.id===projectChatId?projectChatId:'';
  viewedConversationRef.current=!industryPage.open&&view==='chat'&&!workLayer?(projectVisible?viewingProject:activeId):'';
  useEffect(()=>{
    if(!viewingProject)return;
    const read=()=>{if(document.visibilityState==='visible')acknowledgeConversation(viewingProject)};
    read();
    document.addEventListener('visibilitychange',read);
    return ()=>document.removeEventListener('visibilitychange',read);
  },[viewingProject]);
  const projectApi=projectLocalApi(api,projects.selected?.folderId);
  const projectDevice=useLocalDeviceReadiness(projectApi);
  const layerChat=projects.index.chats.get(thingId);
  const layerApi=projectLocalApi(api,layerChat?.folderId);
  const layerDevice=useLocalDeviceReadiness(layerApi);
  const [projectProblems,setProjectProblems]=useState<Record<string,string>>({});
  const [projectFiles,setProjectFiles]=useState<Record<string,AttachmentSummary[]>>({});
  const [projectSkills,setProjectSkills]=useState<Record<string,FeatureChoice[]>>({});
  const projectAttachments=projectFiles[projectChatId]||[];
  const projectChoices=projectSkills[projectChatId]||[];
  function setProjectProblem(id:string,text:string){setProjectProblems(old=>({...old,[id]:text}));}
  function toggleProjectSkill(feature:FeatureChoice){
    const selection=featureSelectionTransition(projectChoices,feature,8);
    if(selection.action==='limit'){setProjectProblem(projectChatId,'每条消息最多选择 8 项 Skills。');return;}
    setProjectSkills(old=>({...old,[projectChatId]:selection.features}));
  }
  const projectPicker=useComposerFeatures({api,text:panelDrafts[projectChatId]||'',setText:text=>setPanelDrafts(old=>({...old,[projectChatId]:text})),selected:projectChoices.map(f=>f.id),onChoose:toggleProjectSkill});
  useEffect(()=>{projectPicker.close();},[projectChatId]);
  const projectHome=coordinator.enabled&&!projectVisible&&previewHome&&!preview.state.dialogue.length&&!curiousVisible&&!storyOpen&&!preview.state.pending&&!coordinator.state.boundTask&&!activeId;
  function goHome(){
    if(industryPageRef.current.open)leaveIndustryPage('chat');
    projects.reset();closeWorkLayer();setView('chat');setPreviewHome(!preview.state.dialogue.length&&!content.trim()&&!pendingAttachments.length);
    setActiveId('');setHistoryOpen(false);preview.dispatch({type:'select',taskId:null});preview.dispatch({type:'bind',taskId:null});
  }
  const fluidHasDialogue = !projectHome&&(preview.state.dialogue.length > 0 || Boolean(preview.state.pending) || curiousVisible);
  const fluidCanvasRef = useRef<HTMLDivElement>(null);
  const fluidEyeOwnerRef = useRef<'main'|'activity'|'local'>('main');
  const [fluidSize,setFluidSize] = useState({width:0,height:0,viewportWidth:0,viewportHeight:0});
  useLayoutEffect(()=>observeWorkspaceViewport(window,size=>setFluidSize(old=>old.viewportWidth===size.width&&old.viewportHeight===size.height?old:{...old,viewportWidth:size.width,viewportHeight:size.height})),[]);
  const [fluidAttention,setFluidAttention] = useState<{target:'main'|'activity'|'local';version:number}>({target:'main',version:0});
  function focusFluid(owner:'main'|'activity'|'local'){
    setFluidAttention(old=>({target:owner,version:old.version+1}));
  }
  const fluidFeedback = visibleTransfers(uniqueTransfers);
  const background=assistantWork(fluidFeedback);
  const usingCodex=!taskStatusUnavailable&&runningExecutions.some(codexRunning);
  const pendingReminders=reminderTargets(fluidFeedback);
  const waitingCount=pendingReminders.length;
  const shelveAllReminders=()=>void coordinator.shelveReminders(pendingReminders);
  // Never seed the activity list with old results from the first snapshot.
  const receipts=coordinator.snapshot?.notices;
  const priorReceipts=useRef<typeof receipts>(undefined);
  const [recentReceipts,setRecentReceipts]=useState<ReadonlySet<string>>(()=>new Set());
  useEffect(()=>{
    if(!receipts)return;
    const before=priorReceipts.current;
    priorReceipts.current=receipts;
    const visible=document.visibilityState==='visible'?viewingProject:'';
    setRecentReceipts(old=>{
      const next=freshReceipts(before,receipts,old,visible);
      return old.size===next.size&&[...next].every(id=>old.has(id))?old:next;
    });
  },[receipts,viewingProject]);
  useEffect(()=>{
    if(viewedFeatureOperation)setFeatureRuns(old=>old.some(f=>f.operationId===viewedFeatureOperation&&f.status!=='pending')
      ?old.filter(f=>f.operationId!==viewedFeatureOperation):old);
  },[viewedFeatureOperation]);
  const activityRowsByChat=workActivity({
    scope:{workspaceId:executionWorkspace,userId:user.id},index:projects.index,
    tasks:projects.enabled?executionTasks:[],notices:taskNotices,unavailable:taskStatusUnavailable,
    visible:document.visibilityState==='visible'?viewingProject:'',waiting:executionAppearance.waiting,
    transfers:projects.enabled?coordinatorMetas:[],receipts:receipts?.filter(r=>recentReceipts.has(r.id)),
    features:featureRuns,openFeature:viewedFeatureOperation,
  });
  const activityLive=activityRowsByChat.some(row=>!row.settled);
  const actionCount=activityRowsByChat.filter(row=>row.group==='action').length;
  const workingCount=activityRowsByChat.filter(row=>row.group==='working').length;
  const resultCount=activityRowsByChat.filter(row=>row.group==='done').length;
  const fluidReminderCount=unviewedResultCount+attentionCount+featureRuns.filter(run=>run.status!=='pending').length;
  const fluidLocalTask=localWorkOwner(executionTasks,{workspaceId:executionWorkspace,userId:user.id},takeoverTaskId,executionAppearance.waiting);
  const localProgress=fluidLocalTask?localWorkView(fluidLocalTask,executionAppearance.waiting):undefined;
  const progressChat=fluidLocalTask&&projects.index.chats.get(fluidLocalTask.conversationId);
  const progressProject=projects.index.projectFor(progressChat)?.name;
  const progressTitle=progressChat?.title||(fluidLocalTask&&conversations.find(c=>c.id===fluidLocalTask.conversationId&&c.userId===user.id)?.title);
  const progressLabel=[progressProject,progressTitle!==progressProject&&progressTitle].filter(Boolean).join(' · ');
  const showProjectFolder=projectVisible&&projects.page.kind==='chat'&&projects.selected?.folderId&&projects.project&&!projects.project.legacyId&&
    (!fluidLocalTask||projects.selected.id===fluidLocalTask.conversationId);
  const fluidDesktop = fluidSize.viewportWidth>=1100 && fluidSize.viewportHeight>=584;
  const visiblePractice = !curiousVisible&&view==='chat'&&workLayer!=='guide'&&storyHidden&&profile.onboarding.journey?.experience===5&&profile.onboarding.journey.stage==='ready' ? profile.onboarding.journey : undefined;
  const visibleDelivery = !curiousVisible&&delivery&&delivery.operationId!==dismissedDelivery&&view==='chat'&&(storyHidden||profile.onboarding.journey?.stage==='complete') ? delivery : undefined;
  const visibleHandbookNotice = !curiousVisible&&!delivery&&handbookNotice&&view==='chat';
  const fluidActivitySignal=activityRowsByChat.map(r=>[r.source,r.id,r.group].join(':')).join('|');
  const runtimeNotice=!!runtimeUpdate&&Boolean(runtimeUpdate.available||runtimeSuccess||runtimeUpdating||runtimeUpdateIssue||runtimeInstallError);
  const preparingLocal=Boolean(preparingExecution||awaitingExecutionOperationId);
  const localHeading=runtimeNotice?'本机与更新':localProgress||preparingLocal||executionIssue?'工作进展':'本机与更新';
  const fluidLocalSignal=[executionIssue&&liveTaskIds?'lost:'+liveTaskIds:'',runtimeNotice?`runtime:${runtimeUpdate?.latestVersion||runtimeUpdate?.current?.version}:${runtimeSuccess||runtimeUpdateIssue||runtimeInstallError||runtimeUpdate?.progress?.status||'ready'}`:''].filter(Boolean).join('|');
  const otherActivity=!!(attentionCount||visibleDelivery||visiblePractice||visibleHandbookNotice||featureRunIssue);
  const hasActivity=otherActivity||!!activityRowsByChat.length;
  const localCheck=!!(fluidLocalTask&&executionNeedsReview(fluidLocalTask));
  const compactLocalNotice=!!(runtimeNotice||executionIssue||showPreparation||preparingLocal||localProgress?.active||localCheck);
  const compactActivityLabel=actionCount?'待确认 '+actionCount:workingCount?'进行中 '+workingCount:resultCount?'新结果 '+resultCount:'动态';
  const fluidPanels = useFluidPanels({enabled:fluidEnabled,activitySignal:fluidActivitySignal,localSignal:fluidLocalSignal,
    compact:!fluidDesktop,hasActivity,activityLive,
    // Active conversations stay one click away without moving the user's draft.
    quietActivity:projectVisible||composerFocused||!!content.trim()||!!workLayer||industryPage.open||!fluidDesktop||!!background.label,
    localWorkRound:localProgress?.key,
    localWorkReveal:!!(fluidSize.viewportWidth&&localProgress?.reveal&&!taskStatusUnavailable),
    localWorkFinished:!!localProgress&&!localProgress.active&&!localCheck&&!taskStatusUnavailable,
    quietLocal:!fluidDesktop&&!runtimeNotice,
    activityProtected:activityLive,
    localProtected:preparingLocal||!!localProgress?.active||localCheck||activeExecutionMode||runtimeUpdating||!!runtimeUpdateIssue,
    onAttention:kind=>setFluidAttention(old=>({target:kind,version:old.version+1})),
    onAutoCollapse:kind=>restoreFluidFocus(kind)
  });
  const runningLocal=!taskStatusUnavailable&&fluidLocalTask?.status==='running'&&localProgress?.reveal
    ?fluidLocalTask.conversationId:undefined;
  const runningEdge=fluidDesktop?runningEntry(activityRowsByChat,runningLocal,fluidPanels):undefined;
  useLayoutEffect(()=>{
    const canvas=fluidCanvasRef.current;if(!canvas||!fluidEnabled)return;
    const measure=()=>{const rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return;setFluidSize(old=>old.width===rect.width&&old.height===rect.height?old:{...old,width:rect.width,height:rect.height});};
    measure();const observer=new ResizeObserver(measure);observer.observe(canvas);return()=>observer.disconnect();
  },[fluidEnabled]);

  const [fluidAccent,setFluidAccent]=useState<'solar'|'iris'|'jade'>(()=>{const value=new URLSearchParams(window.location.search).get('accent');return value==='iris'||value==='jade'?value:'solar';});
  useEffect(()=>{const update=()=>{const value=new URLSearchParams(window.location.search).get('accent');setFluidAccent(value==='iris'||value==='jade'?value:'solar');};window.addEventListener('one-fluid-accent-preview',update);return()=>window.removeEventListener('one-fluid-accent-preview',update);},[]);
  const [scenePreview,setScenePreview]=useState<'silver'|'graphite'|null>(()=>{const value=import.meta.env.DEV?new URLSearchParams(window.location.search).get('scene'):null;return value==='silver'||value==='graphite'?value:null;});
  const fluidScene=scenePreview||resolvedAppearanceScene(profile);
  useEffect(()=>{if(!import.meta.env.DEV)return;const update=()=>{const value=new URLSearchParams(window.location.search).get('scene');setScenePreview(value==='silver'||value==='graphite'?value:null);};window.addEventListener('one-fluid-scene-preview',update);return()=>window.removeEventListener('one-fluid-scene-preview',update);},[]);
  const fluidMaterialQuery = new URLSearchParams(window.location.search).get('material');
  const fluidMaterial = fluidMaterialQuery==='titanium'||fluidMaterialQuery==='mist'||fluidMaterialQuery==='smoke'||fluidMaterialQuery==='glass'?fluidMaterialQuery:'optical';
  const activityContentHeight=useFluidActivityHeight(fluidCanvasRef,{enabled:fluidEnabled&&fluidDesktop,canvasHeight:Math.max(560,fluidSize.height)});
  useEffect(()=>{if(!fluidPanels.localOpen&&fluidEnabled||executionBusy||preparingExecution)setShowPreparation(false);},[fluidEnabled,fluidPanels.localOpen,executionBusy,preparingExecution]);
  const fluidSizing = {activityHeight:activityContentHeight,localHeight:executionIssue&&fluidLocalTask?368:runtimeNotice||showPreparation?320:fluidLocalTask?294:224,paired:fluidPanels.activityOpen&&fluidPanels.localOpen};
  const fluidLayout = getFluidLayout(Math.max(1000,fluidSize.width),Math.max(560,fluidSize.height),fluidSizing);
  const fluidRenderRef=useRef({layout:fluidLayout,desktop:fluidDesktop});fluidRenderRef.current={layout:fluidLayout,desktop:fluidDesktop};
  const flowFluidContent=useFluidContentFlow(fluidCanvasRef,fluidEnabled&&fluidDesktop,fluidLayout,industryPage.open);
  const fluidFrameRef=useRef<FluidProgress|null>(null);
  const workbenchInsets=fluidWorkbenchInsets(fluidLayout,fluidFrameRef.current??{activity:0,local:0,sidebar:0,activityRecoil:0,localRecoil:0,eyeOwner:'main',activityHeight:fluidLayout.activityBounds.height,localHeight:fluidLayout.localBounds.height,localTop:fluidLayout.localBounds.top});
  const fluidStyle = {'--fluid-child-left':`${fluidLayout.activityBounds.left}px`,'--fluid-child-width':`${fluidLayout.activityBounds.width}px`,'--fluid-up-top':`${fluidLayout.activityBounds.top}px`,'--fluid-up-height':`${fluidLayout.activityBounds.height}px`,'--fluid-low-top':`${fluidLayout.localBounds.top}px`,'--fluid-low-height':`${fluidLayout.localBounds.height}px`,'--fluid-safe-right':`${fluidLayout.safeRight}px`,'--fluid-reading-width':`${fluidLayout.mainContentBounds.width}px`,'--fluid-sidebar-travel':`${fluidLayout.sidebarTravel}px`,'--fluid-workbench-left':`${workbenchInsets.left}px`,'--fluid-workbench-right':`${workbenchInsets.right}px`} as React.CSSProperties;
  const paintFluidContent = useCallback((frame:FluidProgress)=>{
    const canvas=fluidCanvasRef.current;if(!canvas)return;
    fluidFrameRef.current=frame;
    const insets=fluidWorkbenchInsets(fluidRenderRef.current.layout,frame);
    canvas.style.setProperty('--fluid-workbench-left',`${insets.left}px`);
    canvas.style.setProperty('--fluid-workbench-right',`${insets.right}px`);
    fluidEyeOwnerRef.current=frame.eyeOwner;
    const shift=Number.parseFloat(canvas.style.getPropertyValue('--fluid-sidebar-travel'))||120;
    canvas.style.setProperty('--fluid-sidebar-shift',`${shift*frame.sidebar}px`);
    canvas.closest('main')?.style.setProperty('--fluid-rail-growth',`${shift*frame.sidebar}px`);
    canvas.style.setProperty('--fluid-up-height',`${frame.activityHeight}px`);
    canvas.style.setProperty('--fluid-low-height',`${frame.localHeight}px`);
    canvas.style.setProperty('--fluid-low-top',`${frame.localTop}px`);
    flowFluidContent(frame);
    if(!fluidRenderRef.current.desktop)return;
    for(const kind of ['activity','local'] as const){
      const progress=frame[kind],visible=progress>.94;
      canvas.style.setProperty(`--fluid-${kind}-reveal`,String(Math.max(0,Math.min(1,(progress-.94)/.057))));
      canvas.style.setProperty(`--fluid-${kind}-x`,`${frame[kind==='activity'?'activityRecoil':'localRecoil']}px`);
      const panel=canvas.querySelector<HTMLElement>(`.fluid-${kind}-panel`);
      if(panel){panel.inert=!visible;panel.setAttribute('aria-hidden',String(!visible));}
    }
  },[flowFluidContent]);
  useLayoutEffect(()=>{
    if(!fluidEnabled||fluidDesktop)return;
    for(const kind of ['activity','local'] as const){
      const panel=fluidCanvasRef.current?.querySelector<HTMLElement>(`.fluid-${kind}-panel`);
      const open=kind==='activity'?fluidPanels.activityOpen:fluidPanels.localOpen;
      if(panel){panel.inert=!open;panel.setAttribute('aria-hidden',String(!open));}
    }
  },[fluidEnabled,fluidDesktop,fluidPanels.activityOpen,fluidPanels.localOpen]);
  function restoreFluidFocus(kind:'activity'|'local'){
    const canvas=fluidCanvasRef.current,panel=canvas?.querySelector<HTMLElement>(`.fluid-${kind}-panel`);
    if(!panel?.contains(document.activeElement))return;
    const trigger=fluidDesktop?`[data-fluid-trigger="${kind}"]`:`.fluid-compact-toggle [data-fluid-trigger="${kind}"]`;
    (canvas?.querySelector<HTMLButtonElement>(trigger)??canvas?.closest('main')?.querySelector<HTMLElement>('.fluid-rail-bottom summary'))?.focus({preventScroll:true});
  }
  function toggleFluidPanel(kind:'activity'|'local'){
    if(kind==='activity'?fluidPanels.activityOpen:fluidPanels.localOpen)restoreFluidFocus(kind);
    fluidPanels.toggle(kind);
  }
  function touchFluidPanel(kind:'activity'|'local',deliberate=false){
    fluidPanels.interact(kind);
    if(deliberate||fluidEyeOwnerRef.current===kind)focusFluid(kind);
  }
  const fluidInteraction=(kind:'activity'|'local')=>({
    onPointerDownCapture:()=>touchFluidPanel(kind,true),onKeyDownCapture:(event:React.KeyboardEvent<HTMLElement>)=>{if(event.key!=='Tab')touchFluidPanel(kind,true);},onScrollCapture:()=>touchFluidPanel(kind),
    onFocusCapture:(event:React.FocusEvent<HTMLElement>)=>{touchFluidPanel(kind,true);if(event.target.matches('input,textarea,[contenteditable="true"]'))fluidPanels.protectEditing(kind,true);},
    onBlurCapture:(event:React.FocusEvent<HTMLElement>)=>{if(!(event.relatedTarget instanceof Element&&event.currentTarget.contains(event.relatedTarget)&&event.relatedTarget.matches('input,textarea,[contenteditable="true"]')))fluidPanels.protectEditing(kind,false);}
  });

  useLayoutEffect(()=>{
    if(industryPage.open)return;
    const input=document.getElementById('one-studio-input');
    if(input instanceof HTMLTextAreaElement){
      // Measure from the compact minimum, rather than the legacy 90px height.
      input.style.height=fluidEnabled?'0px':'auto';
      input.style.height=`${Math.max(fluidEnabled?36:0,Math.min(fluidEnabled?156:180,input.scrollHeight))}px`;
    }
  },[content,view,fluidEnabled,workspaceContentMounted,industryPage.open]);
  useEffect(() => {
    const previous = motionTasksRef.current; motionTasksRef.current = new Set(executionTasks.map(t=>t.id));
    const eligible=executionTasks.filter(t=>isExecutionRunning(t)&&!stoppedExecutionIdsRef.current.has(t.id)&&!stoppedPreparationIdsRef.current.has(t.dispatchOperationId||'')&&!stoppedPreparationIdsRef.current.has(t.preparationOperationId||''));
    const current=eligible.find(t=>t.id===takeoverTaskId);
    const fresh = current || eligible.find(t=>!previous?.has(t.id)) || eligible[0];
    if (fresh) {
      setTakeoverTaskId(fresh.id);
      if (!executionMode && !preparingExecution) setExecutionMode(true);
    }
  }, [executionTasks]);
  useEffect(()=>{
    const state=initialTaskLinkRef.current;
    if(!claimInitialTaskLink(state,{modelsLoaded:models.length>0,demo:demo.enabled,snapshotKnown:coordinator.ready}))return;
    const id=internalTaskId(window.location.href,window.location.href);
    if(!id){settleInitialTaskLink(state,true);return;}
    void openLinkedTask(id).then(opened=>settleInitialTaskLink(state,opened));
  },[models.length,demo.enabled,coordinator.enabled,coordinator.ready]);
  useEffect(()=>{
    if(!coordinator.enabled)return;
    const id=!industryPage.open&&view==='chat'?(workLayer==='things'?thingId:!workLayer?projectChatId||activeId:''):'';
    void coordinator.viewTask(id||null).catch(e=>setError(e instanceof Error?e.message:'暂时无法打开结果'));
  },[coordinator.enabled,coordinator.viewTask,view,workLayer,thingId,projectChatId,activeId,industryPage.open]);
  function closeResultLamp() { setResultLampOpen(false); if(coordinator.enabled)void coordinator.acknowledge().catch(e=>setError(e.message)); setDismissedResults(previous=>[...previous,...lampTasks.map(task=>`${task.id}:${task.messages.filter(message=>message.role==='assistant').at(-1)?.id}`)]); }
  async function selectThing(id:string,markRead=true) {
    setThingId(id);
    void loadLatestExecution(id);
    if(coordinator.enabled){try{const detail=await coordinator.viewTask(id);if(detail&&markRead)await coordinator.acknowledge(id);}catch(e){setError(e instanceof Error?e.message:'暂时无法打开结果');}return;}
    await loadThingMessages(id);
  }
  async function removeCoordinatorTask(id:string) {
    await coordinator.removeTask(id);
    setConversations(old=>old.map(c=>c.id===id?{...c,archived:true}:c));
    if(activeId===id)setActiveId('');
    if(thingId===id)setThingId('');
    await refresh();
  }
  function prepareTaskReview(id:string){
    const text='请先核对上一轮实际结果，只继续未完成的部分，不要重复已有修改。补充本轮要求：若本任务是新建文档，同名文件（即使为空）请保留，另存为原名-2、-3等编号版本；允许回读本轮目标文件验证，不读取无关文件。若原任务是修改已有文件，则先核对原目标，不擅自另存或扩大授权。';
    if(fluidEnabled&&projects.enabled&&projects.index.chats.has(id)){
      setPanelDrafts(old=>({...old,[id]:old[id]?.trim()?old[id]:text}));
      projects.open(id);
      return;
    }
    if(preview.enabled){
      setThingDrafts(old=>({...old,[id]:old[id]?.trim()?old[id]:text}));
      void selectThing(id);setTaskScope('tasks');setWorkLayer('things');
      requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('.things-thread textarea')?.focus());return;
    }
    if(currentDraftRef.current.content.trim()){setError('输入框里还有一段没发出的内容，先保留或发完它，再继续这件事。');return;}
    coordinator.dispatch({type:'bind',taskId:id});openSurface('chat');setContent(text);
  }
  function notionRecoveryProps(id:string){
    const job=notionReceiptForReview(coordinator.details[id]?.jobs||[]);
    return {receipt:job?.notionReceipt,sourceJobId:job?.id,expectedUpdatedAt:job?.updatedAt};
  }
  async function continueFromRecovery(id:string){
    if(connectionResuming.includes(id))return;
    setReviewedSource(value=>value?.taskId===id?null:value);
    setConnectionResuming(old=>[...old,id]);
    try{
      const inline=!projectVisible&&coordinator.snapshot?.turns?.find(t=>t.taskId===id&&t.recovery?.kind==='connection');
      if(inline){
        await coordinator.submit({operationId:crypto.randomUUID(),topicId:inline.topicId,text:'按原要求继续',boundTaskId:id,
          featureApprovals:await approveFeaturePrices(api,[],id),confirmedExternal:false});
      }else await coordinator.direct(id,'按原要求继续');
      await coordinator.refresh();
    }
    catch(error){setError(error instanceof Error?error.message:'这次未能恢复，请查看当前连接状态。原成果保留。');}
    finally{setConnectionResuming(old=>old.filter(item=>item!==id));}
  }
  function focusTaskSupplement(id:string){
    if(projectVisible&&projectChatId===id){
      document.querySelector<HTMLTextAreaElement>('.project-thread textarea, .things-thread textarea')?.focus();
      return;
    }
    if(coordinator.snapshot?.turns?.some(t=>t.taskId===id)&&!workLayer&&!projectVisible){
      if(coordinator.state.pending||uploadingAttachments||composeMode!=='chat'||outputDestination!=='chat'){
        setError('请先完成当前发送，回到普通对话再补充。');return;
      }
      if((currentDraftRef.current.content.trim()||currentDraftRef.current.attachments.length||selectedFeaturesRef.current.length)
          &&coordinator.state.boundTask!==id&&!confirm('将输入框里的内容和附件用于这次补充吗？'))return;
      coordinator.dispatch({type:'bind',taskId:id});
      requestAnimationFrame(()=>document.getElementById('one-studio-input')?.focus());
      return;
    }
    if(currentDraftRef.current.content.trim()||currentDraftRef.current.attachments.length||selectedFeaturesRef.current.length||uploadingAttachments||coordinator.state.pending||composeMode!=='chat'||outputDestination!=='chat'){
      void openLinkedTask(id).then(opened=>{
        if(opened)requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('.things-thread textarea')?.focus());
      });
      return;
    }
    featurePicker.close();closeWorkLayer();setView('chat');setPreviewHome(false);setActiveId('');setFocusedTask(false);
    preview.dispatch({type:'select',taskId:null});coordinator.dispatch({type:'bind',taskId:id});
    requestAnimationFrame(()=>document.getElementById('one-studio-input')?.focus());
  }
  function renderCoordinatorRecovery(id:string,messageId?:string){
    const follow=followUps.find(item=>item.taskId===id);
    // Never attach the newest round's actions to an earlier answer.
    if(follow&&(follow.disposition==='shelved'||follow.reportMessageId!==messageId))return;
    if(!follow&&coordinator.snapshot?.followUps&&!coordinatorMetas.some(t=>t.id===id&&(t.running||t.reconciling||t.localPrepared)))return;
    const meta=coordinator.snapshot?.transfers?.find(item=>item.id===id)||coordinator.snapshot?.tasks.find(item=>item.id===id);
    const detail=coordinator.details[id],recovery=follow?.recovery??meta?.recovery??detail?.recovery;
    if(!recovery||!['connection','input','support','reconciling','review_notion'].includes(recovery.kind))return;
    const workflow=meta?.workflow??detail?.jobs.at(-1)?.workflow,guide=recoveryGuidance({recovery,workflow});
    const checked=recovery.kind==='connection'&&checkedSource(id,recovery.sourceJobId??follow?.id);
    return {label:checked?'等待你确认继续':guide.statusLabel,content:<>{checked?connectionNextStep(checked):<TaskRecoveryGuidance recovery={recovery} workflow={workflow} compact/>}{recovery.kind==='connection'?<><button type="button" className="coordinator-task-link" onClick={()=>openTaskConnections(id)}>{checked?'查看其他连接':'检查资料连接'}</button><button type="button" className="coordinator-task-link" disabled={connectionResuming.includes(id)} onClick={()=>void continueFromRecovery(id)}>{connectionResuming.includes(id)?'正在检查连接…':'继续这件事'}</button></>:recovery.kind==='input'?<button type="button" className="coordinator-task-link one-action-primary" onClick={()=>focusTaskSupplement(id)}>补充所需资料</button>:null}</>};
  }
  function prepareOnThisComputer(){
    setShowPreparation(true);
    if(fluidEnabled&&!fluidPanels.localOpen)toggleFluidPanel('local');
  }
  function returnToDraft(){
    setShowPreparation(false);
    if(fluidEnabled&&fluidPanels.localOpen)toggleFluidPanel('local');
    requestAnimationFrame(()=>document.getElementById('one-studio-input')?.focus());
  }
  function renderDraftPreparation(){
    return <div className="execution-draft-preparation">
      <strong>准备处理文件</strong>
      <LocalPreparation api={api} disabled={preparingExecution||executionBusy} onSettings={openLocalSettings}
        readyLabel="回到原要求" onReady={returnToDraft}/>
      <button className="cancel-preparation" type="button" onClick={returnToDraft}>收起</button>
    </div>;
  }
  function openLocalSettings(){
    if(projectVisible&&projects.selected?.folderId&&projects.project){projects.setFolderOpen(true);return;}
    setAccountSection('device');openSurface('account');
  }
  function taskPauseNotice(id:string,inlineRecord?:ExecutionTask) {
    const localApi=projectLocalApi(api,projects.index.chats.get(id)?.folderId);
    const task=coordinator.snapshot?.tasks.find(t=>t.id===id);
    const conversation=coordinator.details[id]?.conversation||conversations.find(c=>c.id===id);
    const detail=coordinator.details[id];
    const lastJob=detail?.jobs.at(-1);
    const local=lastJob?executionForHandoff(executionTasks,id,lastJob.inputMessageId)
      :selectConversationExecution(executionTasks,id,selectedExecutionId);
    const localNeedsAction=local&&(local.requiresExecutionCheck||local.resultDeliveryPending||['failed','cancelled'].includes(local.status)||executionNeedsReview(local))&&!task?.running&&!task?.queued;
    if(!coordinator.enabled)return null;
    const localInput=unstartedLocalInput(id,detail?.jobs||[],conversation?.messages||[],executionTasks);
    const blockingLocal=localInput&&(executionTasks.find(item=>item.blocksCurrentDevice&&item.conversationId!==id)||executionTasks.find(item=>item.blocksCurrentDevice&&item.conversationId===id));
    const blockerTitle=blockingLocal&&(conversations.find(item=>item.id===blockingLocal.conversationId)?.title||'另一件本机任务');
    if(localInput){
      const blockerActive=isExecutionRunning(blockingLocal||null);
      const blockerReason=blockingLocal?(blockerActive
        ? `「${blockerTitle}」正在这台电脑上执行。`
        : blockingLocal.conversationId===id?'这件事上一轮本机操作的结束情况还没确认。'
          : `「${blockerTitle}」的结束情况还没确认，不表示它是这件事的前置步骤。`):'';
      return <section className="task-recovery" role="status">
        <strong>{blockingLocal?blockerActive?'这台电脑正在处理其他工作':'上次的工作还需要确认':'这次工作还没开始'}</strong>
        <p>{blockingLocal?`${blockerReason}为避免两轮同时改文件，ONE 暂未启动新操作。${executionRecovery(blockingLocal)?.message||'可以等这轮结束；如果不再需要，也可以明确停止原操作。'} 这件事的要求仍保留，其他云端任务不受影响。`:'原要求已保留。准备好后，从这里继续。'}</p>
        {blockingLocal?<>
          <button type="button" onClick={()=>void openLinkedTask(blockingLocal.conversationId)}>查看「{blockerTitle}」</button>
          <button type="button" onClick={()=>void loadLatestExecution(blockingLocal.conversationId,blockingLocal.id,true)}>检查本机状态</button>
          <button type="button" onClick={()=>void cancelExecution(blockingLocal)}>{blockerActive?'停止原操作':'再次请求停止原操作'}</button>
        </>:<LocalPreparation key={localInput.id} api={localApi} disabled={preparingExecution||executionBusy||loadingByConversation[id]||!!executionIssue}
          onReady={()=>void executeFromMessage(localInput,id)} readyLabel={preparingExecution&&preparingConversationId===id?'正在连接这台电脑…':'开始工作'} onSettings={openLocalSettings}/>}
        {blockingLocal?localFeedback(blockingLocal):readNotice}
      </section>;
    }
    const localRecovery=localNeedsAction?executionRecovery(local):undefined;
    // Only a settled failure with its own adjacent log shares the toggle.
    // Pending receipts and stop controls keep their independent disclosure.
    const linked=!!local&&local===inlineRecord&&local.status==='failed'&&!executionNeedsReview(local)&&
      !local.requiresExecutionCheck&&!local.resultDeliveryPending&&!!localRecovery?.canContinue;
    const showingLog=linked&&expandedExecutionId===local?.id;
    if(local&&localRecovery)return <section className="task-recovery" role="status" data-inline-log={linked||undefined}>
      <strong>{localRecovery.title}</strong>{!currentActionReply(local)&&<p>{localRecovery.message}</p>}
      <button type="button" aria-expanded={linked?showingLog:undefined} aria-controls={linked?'one-execution-content':undefined} onClick={()=>{
        if(showingLog){setExpandedExecutionId('');return;}
        setSelectedExecutionId(local.id);setExpandedExecutionId(local.id);setRevealExecutionId(local.id);void loadLatestExecution(id,local.id);
      }}>{showingLog?'收起本轮操作':'查看本轮操作'}</button>
      {localRecovery.canContinue?<LocalPreparation key={local.id} api={localApi} disabled={preparingExecution||executionBusy||!!executionIssue}
        existingTarget={local.targetName} onReady={()=>void sendExecutionMessage(executionResumeInstruction,local,true,local.conversationId===projectChatId)}
        readyLabel={linked?'核对后继续':'核对后继续这件事'} onSettings={openLocalSettings}
        readyNote={executionIssue?'请先核对工作进展。':executionBusy||preparingExecution?'等当前工作结束后再继续。':linked?'':undefined}/>:local.resultDeliveryPending||local.requiresExecutionCheck?<>
        <button type="button" onClick={()=>void loadLatestExecution(id,local.id,true)}>检查本机状态</button>
        <button type="button" onClick={()=>void cancelExecution(local)}>再次请求停止原操作</button>
      </>:null}
    </section>;
    const needsLocalSetup=lastJob?.failureCode==='task_local_not_started'&&detail?.recovery?.kind==='retry'&&!local;
    if(!(needsLocalSetup||task?.paused||conversation?.workPaused||detail?.recovery?.kind==='review_notion'||!task?.running&&(task?.reconciling||task?.state==='reconciling')||localNeedsAction||lastJob?.dependencyBlocked))return task?.running&&lastJob?.progress?.completed.length?<section className="task-recovery task-progress-notice" role="status"><strong>正在处理</strong><p>已完成 {lastJob.progress.completed.length} 项{lastJob.progress.pending.length?`，还有 ${lastJob.progress.pending.length} 项待处理`:'，正在整理结果'}。</p><details><summary>查看处理进度</summary><p>已完成：{lastJob.progress.completed.join('、')}</p>{lastJob.progress.pending.length?<p>待处理：{lastJob.progress.pending.join('、')}</p>:null}</details></section>:null;
    const error=lastJob?.error;
    const recovery=detail?.recovery;
    const checked=recovery?.kind==='connection'&&checkedSource(id,recovery.sourceJobId??lastJob?.id);
    if(recovery?.kind==='reconciling')return <section className="task-recovery" role="status"><strong>正在核对保存结果</strong><TaskRecoveryGuidance recovery={recovery} workflow={lastJob?.workflow}/></section>;
    const latest=taskRetryScope(detail?.jobs||[],conversation?.messages.filter(m=>m.role==='user').at(-1)?.content);
    const title=conversation?.title||task?.title||'当前任务';
    const retrying=coordinator.retryingTasks.includes(id);
    const timeout=recovery&&timeoutGuidance(recovery);
    const retryAttachment=timeout&&recovery.kind==='retry'&&recovery.attachment;
    const actionLabel=retryAttachment?retryAttachmentLabel:recovery?.word?'用上一条回复导出 Word':recovery?.question?'重新回答这个问题':recovery?.spreadsheet?'用原表重新处理':recovery?.welcomeStep?'继续制作使用说明':recovery?.kind==='review_image'?'重新生成图片':recovery?.kind==='resume'?'开始处理最新要求':lastJob?.progress?.completed.length?'继续未完成的部分':'重新处理最新要求';
    return <section className="task-recovery" role="status">
      <strong>{lastJob?.dependencyBlocked?'等待关联任务完成':timeout?'回复超时':recovery?.word?'Word 还没有生成':recovery?.question?'回答超时':checked?'等待你确认继续':recovery?.kind==='connection'?'连接恢复后可以继续':recovery?.kind==='input'?'需要你补充资料':recovery?.kind==='support'?'这一步遇到内部问题':'任务尚未完成'}</strong>
      {needsLocalSetup?<p>原要求和附件已保留，电脑还没开始操作。确认准备好后，再继续这件事。</p>:checked?connectionNextStep(checked):recovery?<TaskRecoveryGuidance recovery={recovery} workflow={lastJob?.workflow}/>:<p>{lastJob?.userReport||error||'正在检查任务状态…'}</p>}
      {recovery?.kind==='connection'?<><button type="button" onClick={()=>openTaskConnections(id)}>{checked?'查看其他连接':'检查资料连接'}</button><button type="button" disabled={connectionResuming.includes(id)} onClick={()=>void continueFromRecovery(id)}>{connectionResuming.includes(id)?'正在检查连接…':'继续这件事'}</button></>:recovery?.kind==='input'?<button type="button" onClick={()=>focusTaskSupplement(id)}>补充所需资料</button>:null}
      {recovery&&(lastJob?.userReport||error)?<details><summary>查看本次处理记录</summary>{lastJob?.userReport?<p>{lastJob.userReport}</p>:null}{error&&error!==lastJob?.userReport?<p>{error}</p>:null}</details>:null}
      {lastJob?.dependencyBlocked?lastJob.waitingFor?.map(parent=><button type="button" key={parent.taskId} onClick={()=>void selectThing(parent.taskId)}>看看「{parent.title}」</button>):null}
      {recovery&&['retry','resume'].includes(recovery.kind)?<details><summary>查看继续处理的要求</summary><p>{latest}</p></details>:null}
      {timeout?<CheckTimeoutResult key={lastJob?.id} onCheck={()=>coordinator.load(id,true)} disabled={retrying}/>:null}
      {needsLocalSetup?<LocalPreparation key={lastJob.id} api={localApi} disabled={retrying||preparingExecution||executionBusy||!!executionIssue}
        onReady={()=>void coordinator.retryTask(id,undefined,lastJob.id).then(()=>refresh()).catch(e=>setError(e.message))}
        onSettings={openLocalSettings} readyLabel={retrying?'正在恢复…':'继续这件事'}/>:recovery&&['retry','resume','review_image'].includes(recovery.kind)?<button type="button" disabled={retrying} onClick={()=>{
        const price=detail?.jobs.at(-1)?.retryPower;
        if(retryAttachment&&!confirm('使用原附件和原要求重新生成一次，可能按实际用量扣除电力。确认继续吗？'))return;
        if(recovery.kind==='review_image'&&!(typeof price==='number'&&(price>0||price===0&&recovery.welcomeStep==='page'))){setError('这次图片价格还没确认，请稍后刷新任务再试。');return;}
        void coordinator.retryTask(id,undefined,lastJob?.id).then(()=>refresh()).catch(e=>setError(e.message));
      }}>{retrying?'正在恢复…':actionLabel}</button>:null}
      {recovery?.kind==='review_notion'?<NotionReceiptNotice api={api} taskId={id} {...notionRecoveryProps(id)} reviewWorkflow={notionWorkflowNeedsReview(detail?.jobs||[])} onRefresh={()=>coordinator.load(id,true)} />:null}
{localNeedsAction?<><p>{local.status==='cancelled'?'这轮已经停下，不会自己再启动。':'这轮本机操作还没完成。'}先看看操作记录；想接着做，可以回到这件事补一句要求，ONE 会先核对已有结果。</p><button type="button" onClick={()=>{setSelectedExecutionId(local.id);setExpandedExecutionId(local.id);setRevealExecutionId(local.id);void loadLatestExecution(id,local.id);}}>查看本轮操作</button><button type="button" onClick={()=>prepareTaskReview(id)}>核对后继续这件事</button></>:null}
      {!detail?<button type="button" onClick={()=>void coordinator.load(id).catch(e=>setError(e.message))}>查看恢复方式</button>:null}
    </section>;
  }
  async function loadThingMessages(id:string, force=false) {
    const item=conversations.find(conversation=>conversation.id===id);
    if(coordinator.enabled){try{await coordinator.load(id);}catch(err){setError(err instanceof Error?err.message:'暂时无法打开');}return;}
    if (!item || (!force && item.messagesLoaded) || demo.enabled) return;
    try { const result=await api<{conversation:Conversation}>(`/api/conversations/${encodeURIComponent(id)}`); setConversations(previous=>previous.map(conversation=>conversation.id===id?{...result.conversation,messagesLoaded:true}:conversation)); } catch(err) {setError(err instanceof Error?err.message:'暂时无法打开');}
  }
  async function continueThing(id: string, text: string) {
    if (demo.enabled) { demo.dispatch({type:'task-send',taskId:id,text,id:crypto.randomUUID(),now:Date.now()}); return; }
    const task = conversations.find(conversation => conversation.id === id);
    if (!task) throw new Error('这件事已不可用，请重新打开');
    const destination=thingDestinations[id]||'chat';
    if (coordinator.enabled && models.find(model => model.id === task.modelId)?.kind !== 'image') {
      if(destination==='local'&&projects.enabled&&!projects.index.chats.has(id))
        throw new Error('还没确认这段对话的项目，请从会话管理器重新打开。');
      await coordinator.direct(id, text, [], destination, [], (projects.index.chats.get(id)||task).folderId??null);
      return;
    }
    if (destination === 'notion') throw new Error('Notion 写入需要启用 ONE 持续对话');
    const conversation = await sendThingMessage<Conversation>(api, user.id, {conversationId:id,modelId:task.modelId,agentId:task.agentId,content:text.trim()});
    setConversations(old => old.map(item => item.id === id ? {...conversation,messagesLoaded:true} : item));
    setPendingRequests(pendingChatSubmissions(user.id));
  }
  useEffect(() => { if (demo.enabled) demo.dispatch({type:'draft',text:content}); }, [demo.enabled, content]);
  const coordinatorErrorRef = useRef("");
  useEffect(()=>{
    if(coordinator.error) setError(coordinator.error);
    else if(coordinatorErrorRef.current) { const previous=coordinatorErrorRef.current; setError(old=>old===previous?"":old); }
    coordinatorErrorRef.current=coordinator.error;
  },[coordinator.error]);
  useEffect(() => { if (preview.enabled && preview.state.selected && !activeId) setActiveId(preview.state.selected); }, [preview.enabled, preview.state.selected, activeId]);

  function announceTask(item: TaskNotice) {
    const read = shouldAutoReadTaskNotice(resolvedDraftKey(viewedConversationRef.current), item.conversationId, document.visibilityState === "visible");
    setTaskNotices(items => [{ ...item, read }, ...items.filter(previous => previous.conversationId !== item.conversationId)].slice(0, 12));
    setVisibleReceiptId(item.id);
  }

  function acknowledgeConversation(conversationId: string) {
    setTaskNotices(items => items.filter(item => item.conversationId !== conversationId));
  }

  async function readAllTaskMessages() {
    const capturedNoticeIds=new Set(taskNotices.map(item=>item.id));
    if (coordinator.enabled) await coordinator.readAll();
    setTaskNotices(items => readCapturedNotices(items,capturedNoticeIds));
    if (demo.enabled) closeResultLamp();
  }

  useEffect(() => {
    const settled = getSettledTaskTransitions(observedTasksRef.current, executionTasks);
    observedTasksRef.current = executionTasks;
    if(settled.length&&coordinator.enabled)void coordinator.refresh();
    for (const task of settled) announceTask({
      id: `${task.id}:${task.updatedAt}`, conversationId: task.conversationId, taskId: task.id,
      title: conversations.find(item => item.id === task.conversationId)?.title || "本机任务",
      outcome: task.status as "completed" | "failed" | "cancelled"
    });
  }, [executionTasks]);

  useEffect(() => {
    if (!visibleReceiptId) return;
    const timer = window.setTimeout(() => setVisibleReceiptId(""), 8000);
    return () => window.clearTimeout(timer);
  }, [visibleReceiptId]);

  useEffect(() => {
    if (!workspaceContentMounted || !revealExecutionId || view !== "chat" || executionTask?.id !== revealExecutionId) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => {
      document.getElementById("one-current-execution")?.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "nearest" });
      setRevealExecutionId("");
    }, reduced ? 0 : 340);
    return () => window.clearTimeout(timer);
  }, [revealExecutionId, executionTask?.id, view, workspaceContentMounted]);

  async function refresh() {
    const pageRequest = ++historyPageRequest.current;
    const readKnowledge = async (provider: KnowledgeConnection['provider']) => {
      const request = Symbol();
      knowledgeReads.current.set(provider,request);
      const result = await api<{connection:KnowledgeConnection}>('/api/knowledge/connections/' + provider, {signal:AbortSignal.timeout(12000)}).catch(() => null);
      if (knowledgeReads.current.get(provider) === request) {
        updateKnowledgeConnection(result?.connection?.provider === provider ? result.connection : {provider,status:'unknown'});
      }
    };
    const keep = <T,>(fallback: T) => (error: Error) => { setError(error.message); return fallback; };
    const [, conversationResult, workspaceResult, agentResult, capabilityResult] = await Promise.all([
      modelPreference.refresh().catch(keep(undefined)),
      api<{ conversations: Conversation[]; pagination: { page: number; hasMore: boolean } }>(
        `/api/conversations?summary=1&page=1&pageSize=${conversationPageSize}&archived=${showArchived}`
      ).catch(keep(null)),
      api<{ folders: ConversationFolder[] }>("/api/folders").catch(keep({ folders })),
      api<{ agents: Agent[] }>("/api/agents").catch(keep({ agents })),
      api<AppCapabilities>("/api/capabilities").catch(keep(capabilities)),
      ...(['getnote','notion','yinxiang','flowus','flomo','ima'] as const).map(readKnowledge)
    ]);
    if (conversationResult && pageRequest === historyPageRequest.current) {
      const selected = historySelection.current;
      setConversations(current => mergeHistoryPage(current, conversationResult.conversations, showArchived,
        item => item.id === selected.thingId || item.id === selected.activeId || item.id.startsWith("tmp_") || Boolean(loadingByConversation[item.id])));
      setConversationPage(1);
      setHasMoreConversations(conversationResult.pagination.hasMore);
    }
    setFolders(workspaceResult.folders);
    setAgents(agentResult.agents);
    setCapabilities(capabilityResult);
  }

  async function refreshRuntimeUpdate(manual = false) {
    const check=runtimeCheck.current;
    if (!check.mounted||check.dispatching) return;
    if (manual) {
      check.manual=true;
      setRuntimeChecking(true);
      setRuntimeCheckFeedback("正在核对这台电脑的连接…");
    }
    if (check.pending) return;
    check.pending = true;
    const generation = check.generation;
    try {
      const result = await api<RuntimeUpdateStatus>("/api/runtime/update", {cache:"no-store",signal:AbortSignal.timeout(10_000)});
      if (!check.mounted||generation !== check.generation) return;
      if(!result||typeof result.available!=='boolean')throw new Error('missing update status');
      const waiting=handoff.pending;
      const view=reconcileRuntime(result,waiting);
      handoff.pending=view.waiting;
      setRuntimeReadLost(false);
      setRuntimeUpdate(result);
      setRuntimeUpdating(view.busy);
      setRuntimeUpdateIssue(view.issue);
      if(view.waiting||view.confirmed||result.progress?.status==='failed'||!result.available)setRuntimeInstallError('');
      if(view.confirmed){
        const {requestId,version}=result.confirmation!;
        if(check.lastReceipt!==requestId){
          check.lastReceipt=requestId;
          // The replacement launcher may announce its login *after* this tab saw the receipt.
          if(waiting)handoff.recent={requestId,version,until:Date.now()+120_000};
          let seen=false;
          try{seen=runtimeNoticeSeen(localStorage,runtimeOwner,requestId);}catch{/* Storage is optional. */}
          if(waiting||!seen)setRuntimeSuccess(requestId);
          // Refresh live dependencies in place. A reload would discard the current draft and uploads.
          if(waiting||!seen){
            void localDevice.refresh().catch(()=>undefined);
            void refreshExecutionTasks();
            if(coordinator.enabled)void coordinator.refresh().catch(()=>undefined);
          }
        }
      }else setRuntimeSuccess('');
      if(check.manual)setRuntimeCheckFeedback(`已检查 · ${new Date().toLocaleTimeString()} · ${view.waiting?'还在等新版连接':view.confirmed?'新版已连接':result.available?'仍有可用更新':'已获取当前状态'}`);
      else if(!view.issue)setRuntimeCheckFeedback('');
    } catch (checkError) {
      if (!check.mounted||generation!==check.generation) return;
      const unavailable=checkError instanceof ApiError&&[401,403,428].includes(checkError.status??0);
      setRuntimeReadLost(!unavailable||Boolean(handoff.pending));
      if(check.manual)setRuntimeCheckFeedback('暂时查不到状态，请检查网络和 ONE Key 连接。');
      if(handoff.pending){
        setRuntimeUpdating(false);
        setRuntimeUpdateIssue(old=>old||runtimeUnconfirmed);
      }
    } finally {
      check.pending=false;
      check.manual=false;
      if(check.mounted)setRuntimeChecking(false);
    }
  }

  async function installRuntimeUpdate() {
    const check=runtimeCheck.current;
    if (check.dispatching||handoff.pending||!runtimeUpdate?.available||!runtimeUpdate.latestVersion) return;
    const version=runtimeUpdate.latestVersion;
    const generation=++check.generation;
    check.dispatching=true;
    handoff.recent=undefined;
    handoff.pending={version,previousFailure:runtimeUpdateFailed?runtimeUpdate.progress?.requestId:undefined};
    setRuntimeUpdating(true);
    setRuntimeUpdate(current=>current?{...current,progress:undefined}:current);
    setRuntimeInstallError('');
    setRuntimeUpdateIssue('');
    setRuntimeCheckFeedback('');
    try {
      const {progress} = await api<{progress:NonNullable<RuntimeUpdateStatus['progress']>}>('/api/runtime/update',{method:'POST',signal:AbortSignal.timeout(10_000)});
      if (!check.mounted||generation!==check.generation) return;
      if(!progress?.requestId||progress.version!==version)throw new Error('unconfirmed request');
      handoff.pending={version,requestId:progress.requestId};
      setRuntimeUpdate(current=>current?{...current,progress}:current);
    } catch (updateError) {
      if(!check.mounted||generation!==check.generation)return;
      setRuntimeUpdating(false);
      const code=updateError instanceof ApiError?updateError.code:undefined;
      // Only a definite pre-dispatch rejection permits another installation.
      if(code&&['ONE_RUNTIME_EXECUTION_BUSY','ONE_RUNTIME_ALREADY_CURRENT','ONE_RUNTIME_UPDATE_CHANGED','ONE_RUNTIME_UPDATE_UNSUPPORTED'].includes(code)){
        handoff.pending=undefined;
        setRuntimeInstallError(code==='ONE_RUNTIME_EXECUTION_BUSY'?'请等这台电脑上的任务或工具准备结束后再更新。':'启动器状态已变化，正在重新核对。');
      }else setRuntimeUpdateIssue(runtimeUnconfirmed);
    } finally {
      check.dispatching=false;
      if(check.mounted&&generation===check.generation)void refreshRuntimeUpdate();
    }
  }

  useEffect(()=>{
    watch.start();
    const online=()=>void watch.check();
    window.addEventListener('online',online);
    document.addEventListener('visibilitychange',watch.visibility);
    return ()=>{
      window.removeEventListener('online',online);
      document.removeEventListener('visibilitychange',watch.visibility);
      watch.dispose();
    };
  },[watch]);
  const pollExecutions=coordinator.enabled||!!liveTaskIds||executionTasks.some(t=>t.resultDeliveryPending||t.requiresExecutionCheck);
  useEffect(()=>watch.poll(pollExecutions),[watch,pollExecutions]);
  const activeLocalIds=new Set(executionTasks.filter(t=>isExecutionRunning(t)||t.resultDeliveryPending||t.requiresExecutionCheck).map(t=>t.conversationId));
  const localReceipts=(coordinator.snapshot?.notices??[]).filter(n=>activeLocalIds.has(n.taskId))
    .map(n=>[n.id,n.updatedAt,n.state,n.resultMessageId].join(':')).sort().join('|');
  useEffect(()=>{if(localReceipts)watch.receipt();},[watch,localReceipts]);

  useEffect(() => {
    refresh().catch((err) => setError(err.message));
    void refreshExecutionTasks();
    void refreshRuntimeUpdate();
  }, [showArchived]);

  useEffect(() => {
    if (!runtimeUpdating && !runtimeUpdateIssue&&!runtimeReadLost) return;
    const timer = window.setInterval(() => {
      if(document.visibilityState==='visible')void refreshRuntimeUpdate();
    },runtimeUpdating?2500:runtimeUpdateIssue?4000:10_000);
    return () => window.clearInterval(timer);
  }, [runtimeUpdating, runtimeUpdateIssue,runtimeReadLost]);
  useEffect(()=>{
    const check=()=>{if(document.visibilityState==='visible')void refreshRuntimeUpdate();};
    window.addEventListener('online',check);
    window.addEventListener('focus',check);
    window.addEventListener('one-runtime-reconnected',check);
    return ()=>{
      window.removeEventListener('online',check);
      window.removeEventListener('focus',check);
      window.removeEventListener('one-runtime-reconnected',check);
    };
  },[api]);

  useEffect(() => {
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") {
        refresh().catch(() => undefined);
        void refreshRuntimeUpdate();
      }
    }
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => document.removeEventListener("visibilitychange", refreshWhenVisible);
  }, [showArchived, activeId]);

  function rememberExecution(task: ExecutionTask, events?: ExecutionEvent[]) {
    if(!validExecution(task,user.id,executionWorkspace))return;
    const activity=events?.filter(e=>e.taskId===task.id&&(e.round??0)===(task.reportRound??0));
    setExecutionTasks(items=>mergeTaskSnapshots(items,[activity?{...task,activity}:task]));
  }
  function rememberReconciledExecution(task: ExecutionTask, events: ExecutionEvent[]) {
    rememberExecution(task,events);
    void refreshExecutionTasks();
    if(coordinator.enabled)void coordinator.load(task.conversationId,true).catch(error=>setError(error instanceof Error?error.message:'操作记录已返回，任务页面暂未刷新；请检查最新状态，不要重复操作。'));
  }

  function refreshExecutionTasks(){return watch.check();}

  useEffect(() => {
    if (!liveTaskIds) return;
    let disposed=false;
    const streams = liveTaskIds.split("|").map(id => {
      const stream = new EventSource(`/api/executions/${encodeURIComponent(id)}/stream`);
      // A broken stream must not reconnect forever in parallel with polling.
      function fallback(){stream.close();if(!disposed)watch.streamLost();}
      stream.onmessage = event => {
        if(disposed)return;
        try {
          const result = JSON.parse(event.data) as { task: ExecutionTask; events: ExecutionEvent[] };
          if(!validExecution(result?.task,user.id,executionWorkspace)||result.task.id!==id||!Array.isArray(result.events))return fallback();
          rememberExecution(result.task, result.events);
          if (!isExecutionRunning(result.task)) stream.close();
        } catch { fallback(); }
      };
      stream.onerror = fallback;
      return stream;
    });
    return () => {disposed=true;streams.forEach(stream => stream.close());};
  }, [liveTaskIds,watch]);

  useEffect(() => {
    const task = executionTasks.find(item => item.id === takeoverTaskId);
    if (!executionMode || preparingExecution || !task || activeExecutionMode) return;
    const timer = window.setTimeout(() => {
      setExecutionMode(false);
      void loadThingMessages(task.conversationId, true);
    }, task.status === "completed" ? 1100 : 700);
    return () => window.clearTimeout(timer);
  }, [executionTasks, executionMode, takeoverTaskId, preparingExecution, activeExecutionMode]);

  useEffect(() => {
    const outcome = executionHandoffOutcome(awaitingExecutionOperationId, coordinator.settlement);
    if (outcome === 'pending') return;
    setAwaitingExecutionOperationId('');
    // A clarification or failed dispatch is not a running local execution.
    if (outcome === 'not_started') setExecutionMode(false);
  }, [coordinator.settlement, awaitingExecutionOperationId]);

  async function loadLatestExecution(conversationId: string, selectedTaskId = "", reportStatus = false) {
    if (conversationId.startsWith("tmp_")) return;
    const subject=executionTasks.find(t=>t.conversationId===conversationId&&t.id===selectedTaskId);
    const checkId=reportStatus?++replyingTo.current:0;
    if(checkId&&subject)replyAt(subject,'正在检查本轮操作，不会重新执行。');
    try {
      let detailId=selectedTaskId;
      if(!detailId){
        const result = await api<{ tasks: ExecutionTask[] }>(`/api/executions?conversationId=${encodeURIComponent(conversationId)}`,{signal:AbortSignal.timeout(12000)});
        if(!result.tasks.every(item=>validExecution(item,user.id,executionWorkspace)&&item.conversationId===conversationId))throw new Error('当前任务的本机进度还没核对好，请回到原任务查看。');
        const latest = selectConversationExecution(result.tasks, conversationId, selectedTaskId);
        result.tasks.forEach(task => rememberExecution(task));
        detailId=latest?.id??'';
        if (!detailId) return true;
      }
      const detail = await api<{ task: ExecutionTask; events: ExecutionEvent[] }>(`/api/executions/${encodeURIComponent(detailId)}`,{signal:AbortSignal.timeout(12000)});
      if(!validExecution(detail.task,user.id,executionWorkspace)||detail.task.id!==detailId||detail.task.conversationId!==conversationId)throw new Error('未能确认本轮状态，请回到原任务查看。');
      rememberExecution(detail.task, detail.events);
      if(checkId&&checkId===replyingTo.current){
        replyAt(detail.task,`刚刚核对过。${executionRecovery(detail.task)?.title||executionStatusLabel(detail.task)}。`);
        void watch.check();
        if(coordinator.enabled)void coordinator.refresh();
      }
      return true;
    } catch (error) {
      if(checkId&&checkId===replyingTo.current&&subject)
        replyAt(subject,error instanceof ApiError&&error.status&&error.status<500?error.message:'暂时查不到本机进度，保留上次状态。请检查连接后再核对，不用重复交办。');
    }
  }

  function transitionInterface(update: () => void, route: EyeRoute = 'direct', conversationShelfMove=false) {
    if(fluidEnabled){update();return Promise.resolve();}
    delete document.documentElement.dataset.oneTransition;
    delete document.documentElement.dataset.oneRoute;
    eyeMotion.current!.move(()=>flushSync(update), conversationShelfMove ? 'direct' : route, conversationShelfMove ? 700 : 1100);
    return Promise.resolve();
  }

  function switchDraft(key: string) {
    if (preview.enabled) return;
    const previousKey = composeNew || !activeId ? "new" : activeId;
    draftsRef.current[previousKey] = { content, attachments: pendingAttachments };
    const draft = draftsRef.current[key];
    setContent(draft?.content || "");
    setPendingAttachments(draft?.attachments || []);
    setComposeMode("chat");
    setFailedMessage("");
    setError("");
  }

  function resolvedDraftKey(key: string): string {
    return draftAliasesRef.current[key] ? resolvedDraftKey(draftAliasesRef.current[key]) : key;
  }

  function beginNewTask() {
    if (preview.enabled) preview.dispatch({type:'bind',taskId:null});
    switchDraft("new");
    setComposeNew(true);
    requestAnimationFrame(() => document.getElementById("one-studio-input")?.focus());
  }

  function closeWorkLayer(explicit=false){
    if(preview.enabled&&!industryPageRef.current.open){
      setIndustryLocation(closeWorkspacePanel(window,industryScopeKey,explicit));
    }
    setWorkLayer(null);
    knowledgeReturnRef.current={notion:null,provider:null,status:null};
    setKnowledgeTaskId('');
  }
  function dismissWorkLayer(){closeWorkLayer(true);}
  function currentOneSurface():OnePageSurface{
    return workLayer&&['features','avatars','account','things','admin','company'].includes(workLayer)?workLayer as OnePageSurface:view;
  }
  function setIndustryLocation(page:IndustryPageLocation){industryPageRef.current=page;setIndustryPage(page);if(page.open)setIndustryVisited(true);}
  function leaveIndustryPage(next:OnePageSurface){
    const leaving=industryPageRef.current.open;
    const navigate=preview.enabled&&next!=='chat'?openWorkspacePanel:exitIndustryPageNavigation;
    setIndustryLocation(navigate(window,industryScopeKey,next));
    return leaving;
  }
  function openIndustryPage(workspace:IndustryWorkspaceId|null){
    const page=openIndustryPageNavigation(window,industryScopeKey,workspace,currentOneSurface());
    setIndustryLocation(page);featurePicker.close();closeWorkLayer();setHistoryOpen(false);
  }
  // Restore visible destinations without submitting, selecting a new chat, or discarding its composer.
  applyIndustryLocationRef.current=page=>{
    setIndustryLocation(page);featurePicker.close();setWorkLayer(null);setHistoryOpen(false);
    if(page.open)return;
    const next=page.surface==='admin'&&user.role!=='admin'||page.surface==='company'&&user.access?.role!=='company_admin'?'chat':page.surface;
    if(preview.enabled&&['features','avatars','account','things','admin','company'].includes(next)){setView('chat');setWorkLayer(next as WorkLayer);}
    else setView(next);
  };
  function chooseFeature(feature:FeatureChoice,source?:HTMLElement){
    const maxSkills=!demo.enabled&&(!coordinator.enabled||currentModel?.kind==='image'||Boolean(composeNew&&draftAgentId))?1:8;
    const next=featureSelectionTransition(selectedFeaturesRef.current,feature,maxSkills);
    if(next.action==='limit'){setFeatureSelectionNotice(maxSkills===1?'当前聊天路径一次支持 1 项 Skill，请先取消已选 Skill，再选择另一项。':'每条消息最多使用 8 项 Skills。先取消一项，再加入新的。');return;}
    if(next.action==='added'&&!demo.enabled&&user.role!=='admin')recordProductActivity(api,'select',feature.id);
    const transfer=next.action==='added'&&preview.enabled?captureFeatureHandoff(feature,source):null;
    featureSelectionVersion.current++;selectedFeaturesRef.current=next.features;setFeatureForNext(next.features);setFeatureSelectionNotice('');
    if(next.action==='removed'){setFeatureTransfer(current=>current?.featureId===feature.id?null:current);return;}
    if(transfer)setFeatureTransfer(transfer);
    else if(preview.enabled){
      setFeatureTransfer(null);
      pulseFeatureComposer(document.querySelector<HTMLElement>('.studio-composer .composer-energy-shell'));
    }
  }
  async function dismissTaskReminder(task:Transfer){
    if(!task.followUp)return coordinator.acknowledge(task.taskId,dismissibleReceiptIds(uniqueTransfers,task.taskId));
    await coordinator.shelveReminders(reminderTargets([task]));
  }
  function findConversation(){
    if(projects.enabled)projects.go({kind:'sessions'});else openHistory();
  }
  function openHistory(){
    coordinator.setReminderReceipt(null);
    setShowArchived(projects.enabled);setHistoryQuery('');setArchiveFeedback(null);
    if(industryPageRef.current.open)leaveIndustryPage('chat');
    else if(preview.enabled&&workLayer)closeWorkLayer();
    if(preview.enabled){setWorkLayer('history');setView('chat');setHistoryOpen(false);}
    else setHistoryOpen(value=>!value);
  }
  function updateFeatureRun(run:FeatureRunSummary){
    setFeatureRuns(old=>updateActivityRun(old,run,viewedFeatureOperation));
    setFeatureRunIssue('');
  }
  function openWorkActivity(row:ActivityRow){
    if(row.source==='skill')openFeatureRun(row.id);
    else projects.open(row.id);
    if(fluidPanels.activityOpen)toggleFluidPanel('activity');
  }
  function dismissActivity(row:ActivityRow){
    if(!row.settled)return;
    const {receiptId}=row;
    if(row.source==='skill')setFeatureRuns(old=>old.filter(item=>item.operationId!==row.id));
    else if(receiptId)setRecentReceipts(old=>{const next=new Set(old);next.delete(receiptId);return next});
    else acknowledgeConversation(row.id);
  }
  function openFeatureRun(operationId:string){setFeatureOperationId(operationId);setFeatureOpenRequest(value=>value+1);openSurface('features');}
  function openSurface(next: "chat" | "things" | "admin" | "company" | "knowledge" | "account" | "features" | "workbenches" | "avatars",taskId?:string) {
    featurePicker.close();
    if(next==='things'&&projects.enabled){
      if(taskId)void openLinkedTask(taskId);else projects.go({kind:'sessions'});
      return;
    }
    if(next==='chat'&&!industryPageRef.current.open)projects.reset();
    if(next==='workbenches'){openIndustryPage(null);return;}
    if(next==='admin'&&user.role!=='admin'||next==='company'&&user.access?.role!=='company_admin')return;
    const leavingIndustry=leaveIndustryPage(next==='knowledge'?'account':next);
    if(leavingIndustry&&next==='chat'){closeWorkLayer();setView('chat');setHistoryOpen(false);return;}
    if(preview.enabled&&next!=='chat'){
      if(next==='admin'&&user.role!=='admin'||next==='company'&&user.access?.role!=='company_admin')return;
      if(next==='knowledge')setAccountSection('knowledge');
      if(next==='things'){
        setTaskScope('tasks');
        // Compact detail replaces the list. An explicit task link still opens its detail.
        const selected=taskId||fluidDesktop?taskEntrySelection(thingItems(),taskId||thingId):'';
        // Select before mounting the work layer so it has one split destination.
        // Merely opening the task overview never consumes unread receipts.
        if(selected)void selectThing(selected,Boolean(taskId&&selected===taskId));else setThingId('');
      }
      setWorkLayer(next==='knowledge'?'account':next);
      setHistoryOpen(false);
      if(view!=='chat')setView('chat');
      return;
    }
    closeWorkLayer();
    transitionInterface(() => {
      if(next==='chat'&&preview.enabled){setPreviewHome(false);setActiveId('');setFocusedTask(false);preview.dispatch({type:'select',taskId:null});preview.dispatch({type:'bind',taskId:null});}
      if (next === "knowledge") setAccountSection("knowledge");
      setView(next === "knowledge" ? "account" : next);
      setHistoryOpen(false);
      setSidebarOpen(false);
    }, eyeRoute(view,next==='knowledge'?'account':next,studioIdle),preview.enabled&&isConversationShelfMove(view,next,studioIdle));
  }

  async function loadMoreConversations() {
    const pageRequest = historyPageRequest.current;
    if(!showArchived && coordinator.enabled && (coordinator.snapshot?.total??0)>coordinator.state.tasks.length)await coordinator.loadMore();
    if (pageRequest !== historyPageRequest.current || loadingMoreConversations || !hasMoreConversations) return;
    const nextPage = conversationPage + 1;
    setLoadingMoreConversations(true);
    try {
      const result = await api<{ conversations: Conversation[]; pagination: { page: number; hasMore: boolean } }>(
        `/api/conversations?summary=1&page=${nextPage}&pageSize=${conversationPageSize}&archived=${showArchived}`
      );
      if (pageRequest !== historyPageRequest.current) return;
      setConversations(current => mergeHistoryPage(current, result.conversations, showArchived, () => false, true));
      setConversationPage(result.pagination.page);
      setHasMoreConversations(result.pagination.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载对话失败");
    } finally {
      setLoadingMoreConversations(false);
    }
  }

  async function openConversation(conversation: Conversation, selectedTaskId = "") {
    if (conversation.archived) {
      setTaskReview({ status: 'archived', id: conversation.id, conversation });
      return;
    }
    if(fluidEnabled&&projects.enabled&&projects.index.chats.has(conversation.id)){
      projects.open(conversation.id);
      setSelectedExecutionId(selectedTaskId);
      return;
    }
    if(preview.enabled||industryPageRef.current.open)leaveIndustryPage(preview.enabled?'things':'chat');
    if (preview.enabled) { setTaskScope('tasks');setSelectedExecutionId(selectedTaskId);void selectThing(conversation.id);setWorkLayer('things');setView('chat');setActivityExpanded(false);setHistoryOpen(false);return; }
    switchDraft(conversation.id);
    acknowledgeConversation(conversation.id);
    setActivityExpanded(false);
    transitionInterface(() => {
      setActiveId(conversation.id);
      setSelectedExecutionId(selectedTaskId);
      setComposeNew(false);
      setView("chat");
      setError("");
      setSidebarOpen(false);
      setHistoryOpen(false);
    });
    void loadLatestExecution(conversation.id, selectedTaskId);
    if (conversation.messagesLoaded) return;
    setLoadingByConversation((items) => ({ ...items, [conversation.id]: true }));
    try {
      const result = await api<{ conversation: Conversation }>(
        `/api/conversations/${encodeURIComponent(conversation.id)}`
      );
      setConversations((items) => items.map((item) => (
        item.id === conversation.id ? { ...result.conversation, messagesLoaded: true } : item
      )));
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载对话失败");
    } finally {
      setLoadingByConversation((items) => ({ ...items, [conversation.id]: false }));
    }
  }

  function closeTaskReview() {
    if (!workLayer && !industryPageRef.current.open && internalTaskId(window.location.href,window.location.href))
      setIndustryLocation(closeWorkspacePanel(window,industryScopeKey));
    taskLinkRequest.current = null;
    setTaskReview(null);
  }

  async function openLinkedTask(id: string, selectedTaskId = '') {
    taskLinkRequest.current = null;
    if (demo.enabled || id.startsWith('tmp_')) {
      const local = conversations.find(item => item.id === id);
      if (!local) { setTaskReview({ status: 'unavailable', id }); return false; }
      setTaskReview(null);
      await openConversation(local, selectedTaskId);
      return true;
    }
    const request = { id };
    taskLinkRequest.current = request;
    const loading = window.setTimeout(() => {
      if (request === taskLinkRequest.current) setTaskReview({ status: 'opening', id });
    }, 250);
    try {
      const result = await readTaskLink<Conversation>(api, id, historyOwner);
      if (request !== taskLinkRequest.current) return false;
      if (!result || result.status !== 'active' && result.status !== 'archived') {
        setTaskReview(result);
        return false;
      }
      setConversations(items => rememberHistoryRecord(items, result.conversation));
      if (result.status === 'archived') {
        setTaskReview(result);
        return true;
      }
      setTaskReview(null);
      await openConversation({ ...result.conversation, messagesLoaded: true }, selectedTaskId);
      return true;
    } finally {
      if (taskLinkRequest.current === request) taskLinkRequest.current = null;
      window.clearTimeout(loading);
    }
  }

  async function openExecution(task: ExecutionTask) {
    setExpandedExecutionId(task.id);
    setRevealExecutionId(task.id);
    await openLinkedTask(task.conversationId, task.id);
  }

  function startNewChat() {
    projects.reset();
    closeWorkLayer();
    if (preview.enabled) { preview.dispatch({type:'select',taskId:null}); preview.dispatch({type:'bind',taskId:null}); }
    switchDraft("new");
    transitionInterface(() => {
      if(preview.enabled)setPreviewHome(true);
      setActiveId("");
      setComposeNew(true);
      setDraftAgentId("");
      setDraftModelId("");
      setError("");
      setWebSearch(false);
      setView("chat");
      setSidebarOpen(false);
      setHistoryOpen(false);
    });
  }

  function startAgentChat(agent: Agent) {
    closeWorkLayer();
    switchDraft("new");
    transitionInterface(() => {
      setActiveId("");
      setComposeNew(true);
      setPreviewHome(false);
      setDraftAgentId(agent.id);
      setDraftModelId(agent.modelId);
      setContent("");
      setError("");
      setPendingAttachments([]);
      setWebSearch(false);
      setView("chat");
      setSidebarOpen(false);
    });
  }

  // Browser File handles stay in this composer only. A retry uses the unstarted
  // suffix of a rejected batch, never the files that were accepted earlier.
  const retryScope=[composeKeyRef.current,restoreContext.topicId,restoreContext.boundTask,activeAgent?.id,composeMode].join(':');
  const retryScopeRef=useRef(retryScope);
  retryScopeRef.current=retryScope;
  useEffect(()=>{setBlockedUpload(undefined);setRemovedFromDraft(false);setDraftFilesOpen(false);},[retryScope]);
  const canResumeUpload=blockedUpload?.available!==undefined&&blockedUpload.files.reduce((n,file)=>n+file.size,0)<=blockedUpload.available;
  const dropTarget = projectVisible ? projectChatId : '';
  const pictureChat = dropTarget && models.some(model => model.id === projects.selected?.modelId && model.kind === 'image');
  const dropDisabled = !capabilities.attachments.enabled || (!dropTarget && (!canAttach || composeMode !== 'chat')) ? '当前对话暂不支持附件。'
    : uploadingAttachments ? '文件正在上传，请稍后再拖入。'
    : dropTarget && (projectModelBusy || !coordinator.details[dropTarget]) ? '正在准备对话，请稍后再拖入。'
    : pictureChat ? '这个图片会话只能补充文字。请新建对话添加附件。'
    : !dropTarget && blockedUpload ? '请先继续或取消待上传文件。' : '';
  const drop = useAttachmentDrop(
    JSON.stringify([restoreContext.userId,restoreContext.workspaceId,dropTarget || null,dropTarget ? undefined : retryScope]),
    dropDisabled, capabilities.attachments.extensions, files => void uploadAttachments(files,dropTarget),
    message => dropTarget ? setProjectProblem(dropTarget,message) : setError(message)
  );
  const dropHint = drop.hint && <div className="attachment-drop-hint" role="status"><Paperclip size={18}/>{drop.hint}</div>;
  const chatVisible = view==='chat' && !workLayer && !industryPage.open;
  function resumeUpload(){
    if(!blockedUpload||!canResumeUpload||uploadingAttachments)return;
    setDraftFilesOpen(false);
    void uploadAttachments(blockedUpload.files);
  }

  async function uploadAttachments(files: FileList | File[] | null,projectId='') {
    if (!files?.length || uploadingAttachments) return;
    const showUploadError=(text:string)=>projectId?setProjectProblem(projectId,text):setError(text);
    const uploadDraftKey = composeKeyRef.current;
    setRemovedFromDraft(false);
    const remaining = capabilities.attachments.maxFiles - (projectId?projectFiles[projectId]?.length||0:pendingAttachments.length);
    if (remaining <= 0) {
      showUploadError(`每次最多上传 ${capabilities.attachments.maxFiles} 个附件`);
      return;
    }
    if (files.length > remaining) { showUploadError(`本条消息还可以添加 ${remaining} 个附件`); return; }
    const selected = Array.from(files);
    for (const file of selected) {
      const limit = file.type.startsWith("image/") ? capabilities.attachments.imageMaxBytes || 20 * 1024 * 1024 : capabilities.attachments.maxBytes;
      if (!file.size || file.size > limit) { showUploadError(`${file.name}：请选择不超过 ${Math.round(limit / 1024 / 1024)} MB 的文件`); return; }
    }
    if (!projectId && currentModel?.kind === "image" && selected.some((file) => !["image/png", "image/jpeg", "image/webp"].includes(file.type))) {
      showUploadError("图生图仅支持 PNG、JPG、JPEG 或 WebP 图片");
      return;
    }
    if (!projectId && activeAgent && !activeAgent.allowFileUpload) {
      showUploadError("这个智能体没有开启文件上传");
      return;
    }
    if (!projectId && activeAgent && !activeAgent.allowImageInput && selected.some((file) => file.type.startsWith("image/"))) {
      showUploadError("这个智能体没有开启图片理解");
      return;
    }
    const updateDraft = (attachment: AttachmentSummary, remove = false) => {
      if(projectId){
        setProjectFiles(old=>{
          const list=old[projectId]||[];
          return {...old,[projectId]:remove?list.filter(f=>f.id!==attachment.id):list.some(f=>f.id===attachment.id)?list.map(f=>f.id===attachment.id?attachment:f):[...list,attachment]};
        });
        return;
      }
      const key = resolvedDraftKey(uploadDraftKey);
      const isCurrent = resolvedDraftKey(composeKeyRef.current) === key;
      const draft = isCurrent ? currentDraftRef.current : draftsRef.current[key] || { content: "", attachments: [] };
      const attachments = remove ? draft.attachments.filter(a => a.id !== attachment.id) : draft.attachments.some(a => a.id === attachment.id) ? draft.attachments.map(a => a.id === attachment.id ? attachment : a) : [...draft.attachments, attachment];
      draftsRef.current[key] = { ...draft, attachments };
      if (isCurrent) { currentDraftRef.current = { ...draft, attachments }; setPendingAttachments(attachments); }
    };
    if(!projectId)setBlockedUpload(undefined);
    setUploadingAttachments(true);
    let completedFiles=0;
    showUploadError("");
    try {
      for (const file of selected) {
        const created = await api<{ attachment: AttachmentSummary; chunkBytes: number }>("/api/attachments/uploads", { method: "POST", body: JSON.stringify({ filename: file.name, size: file.size, mimeType: file.type }) });
        let item = created.attachment;
        updateDraft(item);
        try {
          let offset = item.uploadedBytes || 0;
          while (offset < file.size) {
            let completed = false;
            for (let attempt = 0; attempt < 3 && !completed; attempt++) {
              try {
                const result = await api<{ uploadedBytes: number }>(`/api/attachments/${item.id}/chunks?offset=${offset}`, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: file.slice(offset, offset + created.chunkBytes) });
                offset = result.uploadedBytes; completed = true;
              } catch (error) {
                if (attempt === 2 || error instanceof ApiError && [401, 403, 409, 428].includes(error.status || 0)) throw error;
                await new Promise(resolve => setTimeout(resolve, 700 * (attempt + 1)));
                const current = await api<{ attachment: AttachmentSummary }>(`/api/attachments/${item.id}`);
                offset = current.attachment.uploadedBytes || 0;
                if (offset >= file.size) completed = true;
              }
            }
            item = { ...item, uploadedBytes: offset }; updateDraft(item);
          }
          await api(`/api/attachments/${item.id}/complete`, { method: "POST" });
          updateDraft({ ...item, status: "queued" });
          completedFiles++;
        } catch (error) {
          updateDraft(item, true);
          await api(`/api/attachments/${item.id}?mode=incomplete`, { method: "DELETE" }).catch(() => undefined);
          throw error;
        }
      }
    } catch (err) {
      if(!projectId&&err instanceof ApiError && err.code==='ATTACHMENT_SPACE_FULL'&&retryScope===retryScopeRef.current){
        setBlockedUpload({files:selected.slice(completedFiles)});
      }else showUploadError(err instanceof Error ? err.message : "附件上传失败");
    } finally {
      setUploadingAttachments(false);
    }
  }

  function removePendingAttachment(attachment: AttachmentSummary) {
    setRemovedFromDraft(true);
    setPendingAttachments(items => items.filter(item => item.id !== attachment.id));
  }

  function draftContaining(id:string) {
    if(currentDraftRef.current.attachments.some(item=>item.id===id))return 'here' as const;
    const key=resolvedDraftKey(composeKeyRef.current);
    if(Object.entries(draftsRef.current).some(([other,value])=>resolvedDraftKey(other)!==key&&value.attachments.some(item=>item.id===id)))return 'other' as const;
  }

  function closeDraftFiles(){
    setDraftFilesOpen(false);
    requestAnimationFrame(()=>document.getElementById('one-studio-input')?.focus());
  }

  function addDraftFile(file: AttachmentSummary){
    if(!canAttach||composeMode!=='chat'||!capabilities.attachments.enabled)return '这个对话暂时不能添加文件。请回到主对话后再试。';
    if(uploadingAttachments||coordinator.state.pending)return '请等本次上传或发送完成，再放入草稿。';
    if(draftContaining(file.id))return '文件已在草稿中，请回到对应的输入框查看。';
    if(currentDraftRef.current.attachments.length>=capabilities.attachments.maxFiles)return '草稿已满，请先移出一个附件，再放入这份文件。';
    if(currentModel?.kind==='image'&&!['image/png','image/jpeg','image/webp'].includes(file.mimeType))return '当前只能添加 PNG、JPG 或 WebP 图片。请切回文字对话后再试。';
    if(activeAgent&&!activeAgent.allowImageInput&&file.kind==='image')return '这个分身无法读取图片，请回到主对话添加。';
    setRemovedFromDraft(false);
    setPendingAttachments(items=>[...items,file]);
    setError('');
    closeDraftFiles();
  }

  async function retryAttachment(attachment: AttachmentSummary) {
    try {
      setError("");
      await api(`/api/attachments/${attachment.id}/retry`, { method: "POST" });
      setPendingAttachments(items => items.map(a => a.id === attachment.id ? { ...a, status: "queued", parseError: undefined } : a));
    } catch (error) { setError(error instanceof Error ? error.message : "重试失败"); }
  }

  useEffect(() => {
    const ids = pendingAttachments.filter(a => a.status === "queued" || a.status === "parsing").map(a => a.id);
    if (!ids.length) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const results = await Promise.allSettled(ids.map(id => api<{ attachment: AttachmentSummary }>(`/api/attachments/${id}`)));
      if (cancelled) return;
      const updated = new Map(results.flatMap(r => r.status === "fulfilled" ? [[r.value.attachment.id, r.value.attachment] as const] : []));
      const failed = [...updated.values()].filter(a => a.status === "failed");
      if (failed.length) setError(failed.map(a => `${a.originalName}：${a.parseError || "解析失败，请重试"}`).join("；"));
      if (updated.size) setPendingAttachments(items => items.map(a => updated.get(a.id) || a));
      else timer = setTimeout(() => { void poll(); }, 3000);
    };
    timer = setTimeout(() => { void poll(); }, 2000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [pendingAttachments, api]);

  useEffect(()=>{
    const id=projectChatId;
    const waiting=projectFiles[id]?.filter(f=>f.status==='queued'||f.status==='parsing')??[];
    if(!waiting.length)return;
    let live=true;
    const timer=setTimeout(async()=>{
      const results=await Promise.allSettled(waiting.map(f=>api<{attachment:AttachmentSummary}>('/api/attachments/'+encodeURIComponent(f.id))));
      if(!live)return;
      const next=new Map(results.flatMap(r=>r.status==='fulfilled'?[[r.value.attachment.id,r.value.attachment] as const]:[]));
      if(!next.size)setProjectProblem(id,'暂时读不到附件状态，请检查网络，或移除后重新添加。');
      setProjectFiles(old=>({...old,[id]:old[id].map(f=>next.get(f.id)||f)}));
    },1800);
    return()=>{live=false;clearTimeout(timer);};
  },[projectFiles,projectChatId,api]);
  async function sendMessage(rawText: string, localExecution = false) {
    featurePicker.close();
    if (demo.enabled) { if (demo.state.pending || !rawText.trim()) return; setPreviewHome(false); demo.dispatch({type:'submit',text:rawText,features:featureForNext,id:crypto.randomUUID(),now:Date.now()});setFeatureForNext([]);setContent('');setHasSubmittedChat(true);return; }
    // Preserve specialized image and newly selected personal-assistant routes.
    // Neither is silently reinterpreted as a generic coordinator request.
    if(coordinator.enabled && currentModel?.kind !== 'image' && !(composeNew && draftAgentId)){
      const inputError=coordinatorInputFeedback(rawText);
      if(inputError){setError(inputError);return false;}
      if(!localExecution&&['saving','checking','unknown'].includes(modelPreference.getSnapshot().phase)){
        setError('模型切换结果还未确认。请在输入框下方核对模型后再发送，草稿已保留。');return false;
      }
      if(uploadingAttachments||pendingAttachments.some(a=>a.status&&a.status!=='ready')){setError('请等待附件解析完成');return;}
      if(coordinator.changingTopic||coordinator.state.pending||(!rawText.trim()&&!pendingAttachments.length))return;
      if(!localExecution&&methodCommands.current?.handle(rawText,coordinator.state.boundTask||undefined))return false;
      const text=rawText.trim()||(pendingAttachments.length?'请分析上传的附件。':''),files=[...pendingAttachments],features=[...featureForNext];
      try{
        if(reviewTopicDraft.current){
          if(!await confirmAction({title:'另一个页面换了话题',message:'草稿还在。之前选中的任务已解除关联，请核对文字、附件和所选功能。',cancelLabel:'先检查草稿',confirmLabel:'在当前话题发送'}))return false;
          reviewTopicDraft.current=false;
        }
        let confirmedExternal=false;
        if(features.length){const details=await Promise.all(features.map(f=>api<{name:string;usageMultiplier:number;destinations:string[]}>(`/api/features/${encodeURIComponent(f.id)}`)));confirmedExternal=confirm(`使用 ${details.map(f=>`${f.name}（${f.usageMultiplier??.6} 倍）`).join('、')}。\n${details.flatMap(f=>f.destinations).length?'任务所需内容将发送至：'+[...new Set(details.flatMap(f=>f.destinations))].join('、'):'按需使用你已连接的知识来源'}\n各功能按实际用量分别扣除 ONE 额度，再相加。是否继续？`);if(!confirmedExternal)return false;}
        const featureApprovals=features.length||coordinator.state.boundTask?await approveFeaturePrices(api,features.map(f=>f.id),coordinator.state.boundTask||undefined):[];
        if(localExecution&&executionPreparationRef.current?.cancelled)return false;
        if(restoreContextRef.current.draftModelId!==restoreContext.draftModelId){
          setError('模型偏好已变化，草稿已保留。请确认后再发送。');return false;
        }
        if(restoreContextRef.current.topicId!==restoreContext.topicId||restoreContextRef.current.boundTask!==restoreContext.boundTask){
          setError('话题或发送对象已变化，草稿已保留。请确认发送到哪里后再试。');return false;
        }
        const submissionId=crypto.randomUUID();
        if(localExecution&&executionPreparationRef.current){executionPreparationRef.current.operationId=submissionId;executionPreparationRef.current.coordinator=true;}
        // Uploaded material needs its reader. The standalone text answer only receives file names.
        const assistantOnly=!localExecution&&!files.length&&!features.length&&!coordinator.state.boundTask
          &&projects.enabled&&outputDestination==='chat'&&!notionWriteRequested(text);
        const operationId = await coordinator.submit({operationId:submissionId,text,...(assistantOnly?{assistantOnly:true}:{}),localExecution,outputDestination:localExecution?undefined:outputDestination,modelId:draftModelId,attachmentIds:files.map(f=>f.id),featureIds:features.map(f=>f.id),featureApprovals,confirmedExternal,webSearch:canSearch,boundTaskId:coordinator.state.boundTask||undefined},()=>{
          setError('');setPreviewHome(false);setHasSubmittedChat(true);
          // Clear only after the hook accepted and saved this exact draft.
          if(currentDraftRef.current.content===rawText)setContent('');
          setPendingAttachments(old=>old.filter(file=>!files.some(sent=>sent.id===file.id)));setFeatureForNext(old=>old.filter(feature=>!features.some(sent=>sent.id===feature.id)));
          restoredCoordinatorSubmission.current=null;
          if(coordinator.state.boundTask)coordinator.dispatch({type:'bind',taskId:null});
          setDraftModelId(""); // A restored submission only overrides this turn.
        });
        if (localExecution && !executionPreparationRef.current?.cancelled) setAwaitingExecutionOperationId(operationId);
        return true;
      }catch(err){setError(err instanceof Error?err.message:'暂时无法确认，请检查状态；不会重复执行');if(localExecution)throw err;}return false;
    }
    if (uploadingAttachments || pendingAttachments.some(a => a.status && a.status !== "ready")) { setError("请等待附件解析完成，或移除失败的附件"); return; }
    let operationId = "";
    const target = targetConversation;
    const modelId = target?.modelId || draftModelId;
    const text = rawText.trim();
    const attachments = [...pendingAttachments],features=[...featureForNext],selectionVersion=featureSelectionVersion.current;
    const useWebSearch = canSearch;
    if ((!text && !attachments.length) || !modelId) return;
    const isNewConversation = !target || target.id.startsWith("tmp_");
    const tempId = isNewConversation ? target?.id || localId("tmp") : "";
    const loadingKey = target?.id || tempId;
    if (loadingByConversation[loadingKey]||legacyFeaturePreparing.current) return;
    let featureApprovals:Awaited<ReturnType<typeof approveFeaturePrices>>=[],confirmedExternal=false;
    if(features.length){
      if(features.length>1){setError('当前聊天路径一次支持 1 项 Skill。请先取消其他 Skills，或回到主页的新任务流程组合使用。');return false;}
      if(currentModel?.kind==='image'){setError('请切换到聊天模型使用已选 Skills，或先取消这些 Skills 再生成图片。');return false;}
      legacyFeaturePreparing.current=true;
      try{
        const details=await Promise.all(features.map(feature=>api<{name:string;usageMultiplier:number;destinations:string[]}>(`/api/features/${encodeURIComponent(feature.id)}`)));
        confirmedExternal=confirm(`使用 ${details.map(feature=>`${feature.name}（${feature.usageMultiplier??.6} 倍）`).join('、')}。\n${details.flatMap(feature=>feature.destinations).length?'任务所需内容将发送至：'+[...new Set(details.flatMap(feature=>feature.destinations))].join('、'):'按需使用你已连接的知识来源'}\n各 Skills 按实际用量分别扣除 ONE 额度，再相加。是否继续？`);
        if(!confirmedExternal)return false;
        featureApprovals=await approveFeaturePrices(api,features.map(feature=>feature.id));
      }catch(error){setError(error instanceof Error?error.message:'暂时无法核对 Skills 的授权与费用。');return false;}
      finally{legacyFeaturePreparing.current=false;}
    }
    setHasSubmittedChat(true);
    setLoadingByConversation((items) => ({ ...items, [loadingKey]: true }));
    setError("");
    setFailedMessage("");
    setFailedTaskIds(ids => { const next = new Set(ids); next.delete(loadingKey); return next; });
    const userMessage: Message = {
      id: localId("msg"),
      role: "user",
      content: text || (currentModel?.kind === "image" ? "请基于上传的图片进行编辑。" : "请分析上传的附件。"),
      attachments,
      modelId,
      createdAt: new Date().toISOString()
    };
    setContent("");
    setPendingAttachments([]);
    delete draftsRef.current[target?.id || "new"];
    if (isNewConversation) {
      const optimistic: Conversation = {
        id: tempId,
        userId: user.id,
        modelId,
        folderId: draftWorkspaceId || undefined,
        agentId: draftAgentId || undefined,
        archived: false,
        title: activeAgent ? `${activeAgent.name} · ${titleFrom(text || attachments[0]?.originalName || "附件")}` : titleFrom(text || attachments[0]?.originalName || "附件"),
        messages: [userMessage],
        messagesLoaded: true,
        createdAt: userMessage.createdAt,
        updatedAt: userMessage.createdAt
      };
      await transitionInterface(() => {
        setConversations((items) => [optimistic, ...items.filter(item => item.id !== tempId)]);
        setActiveId(tempId);
        setComposeNew(false);
        setView("chat");
      });
    } else {
      setView("chat");
      setConversations((items) =>
        items.map((item) =>
          item.id === target.id
            ? { ...item, messages: [...item.messages, userMessage], updatedAt: userMessage.createdAt }
            : item
        )
      );
    }
    try {
      const payload = { content: text, modelId, conversationId: isNewConversation ? "" : target?.id,
        folderId: draftWorkspaceId, agentId: isNewConversation ? draftAgentId : target?.agentId,
        attachmentIds: attachments.map(attachment => attachment.id), webSearch: useWebSearch,
        ...(features.length?{featureIds:features.map(feature=>feature.id),featureApprovals,confirmedExternal}:{}) };
      operationId = await chatSubmission(user.id, payload);
      let result = await api<{ conversation: Conversation; knowledgeWarning?: string; pending?: boolean }>("/api/chat", {
        method: "POST",
        body: JSON.stringify({ ...payload, operationId })
      });
      while (result.pending) {
        await new Promise(resolve => setTimeout(resolve, 2500));
        try { result = await api<typeof result>(`/api/chat/operations/${encodeURIComponent(operationId)}`); }
        catch (error) { if (!(error instanceof ApiError) || error.code !== "CHAT_OPERATION_PENDING") throw error; }
      }
      forgetChatSubmission(user.id, operationId); setPendingRequests(pendingChatSubmissions(user.id));
      if(featureSelectionVersion.current===selectionVersion)setFeatureForNext(current=>current.filter(feature=>!features.some(sent=>sent.id===feature.id)));
      setConversations((items) => {
        const rest = items.filter((item) => item.id !== result.conversation.id && item.id !== tempId);
        return [{ ...result.conversation, messagesLoaded: true }, ...rest];
      });
      if (tempId) draftAliasesRef.current[tempId] = result.conversation.id;
      if (tempId && draftsRef.current[tempId]) {
        draftsRef.current[result.conversation.id] = draftsRef.current[tempId];
        delete draftsRef.current[tempId];
      }
      setActiveId((current) => (current === tempId || current === target?.id ? result.conversation.id : current));
      if(coordinator.enabled && models.find(m=>m.id===result.conversation.modelId)?.kind==='chat'){
        coordinator.dispatch({type:'bind',taskId:result.conversation.id});
        coordinator.dispatch({type:'select',taskId:result.conversation.id});
      }
      announceTask({ id: `reply:${result.conversation.id}:${result.conversation.updatedAt}`, conversationId: result.conversation.id, title: result.conversation.title, outcome: "reply" });
      setWebSearch(false);
    } catch (err) {
      if (operationId && err instanceof ApiError && (err.retryable === true||err.accepted===false)) forgetChatSubmission(user.id, operationId);
      if (operationId&&!(err instanceof ApiError&&err.accepted===false)) failedSubmissions.current.set(operationId, { content: text, attachmentIds: attachments.map(item => item.id), draftKey: loadingKey,featureIds:features.map(feature=>feature.id),selectionVersion });
      setPendingRequests(pendingChatSubmissions(user.id));
      const draftKey = resolvedDraftKey(loadingKey);
      const stillComposing = resolvedDraftKey(composeKeyRef.current) === draftKey;
      const existingDraft = stillComposing ? currentDraftRef.current : draftsRef.current[draftKey];
      // A failed request belongs to its own task, never to a newer draft.
      const recovered = recoverTaskDraft({ content: text, attachments }, existingDraft);
      draftsRef.current[draftKey] = recovered;
      setFailedTaskIds(ids => new Set(ids).add(draftKey));
      if (stillComposing) {
        setPendingAttachments(recovered.attachments);
        setContent(recovered.content);
        setFailedMessage(text || " ");
      }
      setConversations((items) =>
        tempId
          ? items.map(item => item.id === tempId ? { ...item, messages: [] } : item)
          : items.map((item) =>
              item.id === target?.id
                ? { ...item, messages: item.messages.filter((message) => message.id !== userMessage.id) }
                : item
            )
      );
      setError(stillComposing ? (err instanceof Error ? err.message : "发送失败") : `「${titleFrom(text)}」发送失败，草稿已保留。`);
    } finally {
      setLoadingByConversation((items) => ({ ...items, [loadingKey]: false }));
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if(blockedUpload){
      if(!await confirmAction({title:'还有文件没传上来',message:'本次不会发送尚未上传的 '+blockedUpload.files.length+' 份文件。也可以先回到草稿，腾出空间后继续上传。',confirmLabel:'不带这些文件发送',cancelLabel:'回到草稿'}))return;
      setBlockedUpload(undefined);
    }
    setRemovedFromDraft(false);
    // A destination is a preference for an eventual result, not permission to
    // execute every follow-up question. Only the explicit execute button sets
    // localExecution (or an exact user-restored retry); the coordinator
    // classifies ordinary messages server-side.
    if(restoredCoordinatorSubmission.current&&coordinatorRestoredLocalIntent(restoredCoordinatorSubmission.current,{topicId:restoreContext.topicId,text:content,outputDestination,modelId:draftModelId,boundTaskId:coordinator.state.boundTask||undefined,attachmentIds:pendingAttachments.map(file=>file.id),featureIds:featureForNext.map(feature=>feature.id),webSearch:canSearch})){
      if(!localDevice.canRequestExecution){prepareOnThisComputer();return;}
      await executeDraft(content,coordinator.enabled?undefined:targetConversation?.id);return;
    }
    if (outputDestination === 'notion' && !coordinator.enabled) { setError('Notion 写入需要启用 ONE 持续对话，请管理员检查配置'); return; }
    if (preview.enabled) { await sendMessage(content); return; }
    if (uploadingAttachments) return;
    const text = content;
    if (composeMode === "execution" && !composeNew) {
      if (!text.trim()) return;
      await sendExecutionMessage(text);
      return;
    }
    if ((!text.trim() && !pendingAttachments.length) || targetLoading) return;
    await sendMessage(text);
  }

  async function retryFailedMessage() {
    if ((!content && !pendingAttachments.length) || targetLoading) return;
    await sendMessage(content);
  }

  function handleComposerKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.defaultPrevented || featurePicker.keyDown(event)) return;
    if (event.key === 'Escape' && !isComposing && !event.nativeEvent.isComposing) setComposerSuggestionDismiss(value=>value+1);
    if (event.key === "Enter" && !event.shiftKey && !isComposing && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  function handleComposerPaste(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const clipboardFiles = Array.from(event.clipboardData.files);
    const pastedFiles = clipboardFiles.length
      ? clipboardFiles
      : Array.from(event.clipboardData.items)
          .filter((item) => item.kind === "file")
          .map((item) => item.getAsFile())
          .filter((file): file is File => Boolean(file));
    if (!pastedFiles.length) return;

    event.preventDefault();
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const normalizedFiles = pastedFiles.map((file, index) => {
      if (file.name && file.name !== "image.png") return file;
      const extension = file.type === "image/jpeg" ? "jpg" : file.type === "image/webp" ? "webp" : "png";
      return new File([file], `剪贴板图片-${timestamp}-${index + 1}.${extension}`, { type: file.type || `image/${extension}` });
    });
    void uploadAttachments(normalizedFiles);
  }

  async function archiveConversation(conversation: Conversation) {
    if (conversation.id.startsWith("tmp_")) return;
    const saved = await saveArchiveState(api, conversation, historyOwner);
    // A title click may still be reading the state from before this PATCH.
    if (taskLinkRequest.current?.id === saved.id) closeTaskReview();
    historyPageRequest.current++;
    setConversations(items => rememberHistoryRecord(items, saved));
    setArchiveFeedback({ title: saved.title, archived: saved.archived });
    projects.refresh();
    if (coordinator.enabled) {
      if (saved.archived && coordinator.state.boundTask === saved.id) coordinator.dispatch({ type: 'bind', taskId: null });
      void coordinator.refresh().catch(() => {});
    }
    if (saved.archived) {
      setThingId(id => id === saved.id ? '' : id);
      if (!preview.enabled && activeId === saved.id) { switchDraft("new"); setActiveId(""); setComposeNew(true); }
    }
  }

  async function deleteConversation(conversation: Conversation) {
    if (!confirm(`确认删除对话「${conversation.title}」？`)) return;
    await api(`/api/conversations/${conversation.id}`, { method: "DELETE" });
    executionAppearance.forgetConversation(conversation.id);
    const removedExecutionIds=new Set(executionTasks.filter(task=>task.conversationId===conversation.id).map(task=>task.id));
    setExecutionTasks(items=>items.filter(task=>task.conversationId!==conversation.id));
    setSelectedExecutionId(id=>removedExecutionIds.has(id)?'':id);
    setTakeoverTaskId(id=>removedExecutionIds.has(id)?'':id);
    setConversations((items) => items.filter((item) => item.id !== conversation.id));
    if (activeId === conversation.id) setActiveId("");
  }

  async function moveConversation(conversation: Conversation, folderId: string) {
    const result = await api<{ conversation: Conversation }>(`/api/conversations/${conversation.id}`, {
      method: "PATCH",
      body: JSON.stringify({ folderId })
    });
    setConversations((items) => items.map((item) => (item.id === conversation.id ? result.conversation : item)));
  }

  async function createWorkspace() {
    const name = prompt("对话文件夹名称");
    if (!name?.trim()) return;
    const result = await api<{ folder: ConversationFolder }>("/api/folders", {
      method: "POST",
      body: JSON.stringify({ name: name.trim() })
    });
    setFolders((items) => [...items, result.folder]);
    setDraftWorkspaceId(result.folder.id);
  }

  function toggleWorkspace(workspaceId: string) {
    setCollapsedWorkspaceIds((current) => {
      const next = new Set(current);
      if (next.has(workspaceId)) next.delete(workspaceId);
      else next.add(workspaceId);
      return next;
    });
  }

  async function copyMarkdown(content: string) {
    await navigator.clipboard.writeText(content);
  }

  async function executeFromMessage(message: Message, conversationId = active?.id) {
    if (!conversationId || conversationId.startsWith("tmp_") || !message.id || preparingExecution || executionBusy || loadingByConversation[conversationId] || !(conversationId===projectChatId?projectDevice:localDevice).canRequestExecution) return;
    const preparation={cancelled:false,operationId:undefined as string|undefined};executionPreparationRef.current=preparation;
    setPreparingExecution(true);
    setPreparingConversationId(conversationId);
    setTakeoverTaskId("");
    setExecutionSourceMessageId(message.id);
    setExpandedExecutionId("");
    setError("");
    setExecutionMode(true);
    try {
      preparation.operationId=await chatSubmission(`execution:${user.id}`, { conversationId, sourceMessageId: message.id });
      if(preparation.cancelled)return;
      const result = await api<{ task: ExecutionTask; events: ExecutionEvent[] }>("/api/executions/from-message", {
        method: "POST",
        body: JSON.stringify({ conversationId, sourceMessageId: message.id, operationId: preparation.operationId,expectedProjectId:projects.index.chats.has(conversationId)?projects.index.chats.get(conversationId)?.folderId??null:undefined })
      });
      if(preparation.cancelled){return;}
      stoppedExecutionIdsRef.current.delete(result.task.id);
      setTakeoverTaskId(result.task.id);
      setSelectedExecutionId(result.task.id);
      rememberExecution(result.task, result.events);
    } catch (err) {
      setExecutionMode(false);
      setError(err instanceof Error ? err.message : "无法交给本机执行");
    } finally {
      setPreparingExecution(false);
      setPreparingConversationId("");
    }
  }

  async function executeDraft(rawText: string, conversationId?: string, inputOwner:'main'|'task'='main',device=localDevice,clearTaskDraft?:typeof setThingDrafts,expectedProjectId?:string|null) {
    if (!rawText.trim() || preparingExecution || executionBusy || !device.canRequestExecution) return;
    // The task layer can sit over the main composer. It owns a separate,
    // text-only draft. A legacy main composer can also have a conversation ID.
    if(inputOwner==='task'&&!conversationId)throw new Error('请重新打开这件任务，原话已保留。');
    if(inputOwner==='main'&&(uploadingAttachments||pendingAttachments.some(file=>file.status!=='ready')||pendingAttachments.length>0&&(!coordinator.enabled||composeMode!=='chat'||Boolean(conversationId))))return;
    const preparation={cancelled:false,operationId:undefined as string|undefined,coordinator:false};executionPreparationRef.current=preparation;
    if (!conversationId && coordinator.enabled) {
      setTakeoverTaskId(''); setPreparingExecution(true);
      setExecutionMode(true);
      try {
        if (!await sendMessage(rawText, true)) setExecutionMode(false);
        else if(!preparation.cancelled)await refreshExecutionTasks();
      }
      catch { setExecutionMode(false); }
      finally { setPreparingExecution(false); }
      return;
    }
    if (!conversationId) { setError('请先打开一件事情，或启用持续对话调度后执行'); return; }
    setPreparingExecution(true); setPreparingConversationId(conversationId); if(inputOwner==='main')setError(''); setTakeoverTaskId('');
    setExecutionMode(true);
    try {
      const operationId = await chatSubmission(`execution-input:${user.id}`, { conversationId, content: rawText.trim() });
      preparation.operationId=operationId;if(preparation.cancelled)return;
      const result = await api<{task:ExecutionTask;events:ExecutionEvent[]}>('/api/executions/from-input', { method:'POST', body:JSON.stringify({conversationId,content:rawText.trim(),operationId,expectedProjectId}) });
      if(preparation.cancelled)return;
      stoppedExecutionIdsRef.current.delete(result.task.id);
      rememberExecution(result.task,result.events); setTakeoverTaskId(result.task.id); setSelectedExecutionId(result.task.id);
      if (inputOwner==='task') { (clearTaskDraft||setThingDrafts)(old => old[conversationId]===rawText ? {...old,[conversationId]:''} : old); }
      else if (currentDraftRef.current.content === rawText) setContent('');
      await loadThingMessages(conversationId, true);
    } catch (e) {
      setExecutionMode(false);
      if(inputOwner==='task')throw e; // ThingsPanel displays the error next to the originating task.
      setError(e instanceof Error ? e.message : '执行未确认，原话保留');
    }
    finally { setPreparingExecution(false); setPreparingConversationId(''); }
  }

  async function sendExecutionMessage(rawText: string, targetTask = executionTask, preserveDraft = false, fromThread = false) {
    const text = rawText.trim();
    if (!targetTask || !text || preparingExecution) return;
    if(!targetTask.targetName?.trim()&&!targetTask.requiresExecutionCheck&&!targetTask.resultDeliveryPending){
      setError('没找到原工作文件夹。请先查看本轮操作，核对已有文件后再选择文件夹交办。');return;
    }
    if(executionIssue||!executionCanContinue(targetTask)||executionBusy){
      setError(executionContinuationHint(targetTask)||'前一轮的进度还需要核对，未开始新的本机操作。');
      void refreshExecutionTasks();return;
    }
    if(!(fromThread?projectDevice:localDevice).canRequestExecution){if(fromThread)openLocalSettings();else prepareOnThisComputer();return;}
    const originalDraftKey = composeKeyRef.current;
    const preparation={cancelled:false,operationId:crypto.randomUUID()};executionPreparationRef.current=preparation;
    const request=executionContinuationRequest(targetTask,preparation.operationId,text);
    if(!request)return;
    if(!preserveDraft)setContent("");
    setError("");
    setPreparingExecution(true);
    setPreparingConversationId(targetTask.conversationId);
    setExecutionMode(true);
    try {
      const result = await api<{ task: ExecutionTask }>(request.path, {
        method: "POST",
        body: JSON.stringify(request.body)
      });
      if(preparation.cancelled)return;
      stoppedExecutionIdsRef.current.delete(result.task.id);
      setTakeoverTaskId(result.task.id);
      rememberExecution(result.task);
      if(fromThread){
        setPanelDrafts(old=>old[targetTask.conversationId]===rawText?{...old,[targetTask.conversationId]:''}:old);
        projects.refresh();
        void coordinator.load(targetTask.conversationId,true).catch(()=>{});
      }else setComposeMode("chat");
    } catch (err) {
      if(!preserveDraft){
        const key = resolvedDraftKey(originalDraftKey);
        const isCurrent = resolvedDraftKey(composeKeyRef.current) === key;
        const recovered = recoverTaskDraft({ content: text, attachments: [] as AttachmentSummary[] }, isCurrent ? currentDraftRef.current : draftsRef.current[key]);
        draftsRef.current[key] = recovered;
        if (isCurrent) { setContent(recovered.content); setPendingAttachments(recovered.attachments); }
      }
      setExecutionMode(false);
      const refused=err instanceof ApiError&&err.status&&err.status>=400&&err.status<500&&err.status!==408;
      const message=refused?err.message:'还没确认电脑是否收到这次要求。请先核对原任务，不用重新发送。';
      replyAt(targetTask,message);
      if(!fromThread&&!preserveDraft)setError(message);
      void refreshExecutionTasks();
      void loadLatestExecution(targetTask.conversationId,targetTask.id);
    } finally {
      setPreparingExecution(false);
      setPreparingConversationId("");
    }
  }

  async function cancelExecution(task:ExecutionTask|null = null) {
    const preparation=executionPreparationRef.current;
    if(!task&&(preparingExecution||awaitingExecutionOperationId)&&preparation){
      preparation.cancelled=true;if(preparation.operationId)stoppedPreparationIdsRef.current.add(preparation.coordinator?`local_${preparation.operationId}`:preparation.operationId);setAwaitingExecutionOperationId('');setExecutionMode(false);
      try{if(preparation.operationId){if(preparation.coordinator)await api(`/api/coordinator/messages/${encodeURIComponent(preparation.operationId)}/stop`,{method:'POST'});else await api(`/api/executions/preparation/${encodeURIComponent(preparation.operationId)}/cancel`,{method:'POST'});}setNotice('已请求停止，原始要求保留；已产生的修改不会自动撤销。');}
      catch(err){setError(err instanceof Error?err.message:'停止未确认，请检查任务状态');}
      return;
    }
    if (!task || !isExecutionRunning(task) && !task.resultDeliveryPending && !task.requiresExecutionCheck) return;
    const request=executionCancellationRequest(task);
    if(!request){setError('本机操作的轮次暂时无法确认，请先检查本机状态。');return;}
    const stopId=++replyingTo.current;
    replyAt(task,'正在发送停止请求…');
    stoppedExecutionIdsRef.current.add(task.id);
    const isCurrentTakeover=!takeoverTaskId||task.id===takeoverTaskId||!runningExecutions.some(t=>t.id!==task.id);
    if(isCurrentTakeover)setExecutionMode(false);
    try {
      await api(request.path, { method: "POST", body:JSON.stringify(request.body) });
      if(isCurrentTakeover)setExecutionMode(false);
      if(stopId===replyingTo.current)replyAt(task,'停止请求已发出，正在核对是否已停止。');
      void refreshExecutionTasks();
    } catch (err) {
      stoppedExecutionIdsRef.current.delete(task.id);
      const message=err instanceof ApiError&&err.status&&err.status<500?err.message:'还不能确认是否已停止。请保持电脑连接，先核对原任务。';
      if(stopId===replyingTo.current)replyAt(task,message);
      setError(message);void refreshExecutionTasks();
    }
  }

  const visibleReceipt = taskNotices.find(item => item.id === visibleReceiptId&&!(item.taskId&&projects.enabled&&projects.index.chats.get(item.conversationId)?.folderId));
  const heroMood: OneEyeMood = error
    ? "angry"
    : notice || visibleReceipt?.outcome === "completed" || visibleReceipt?.outcome === "reply"
      ? "pleased"
      : isWaiting
        ? "thinking"
        : content.trim()
          ? "curious"
          : "idle";

  const thinkingConversations = conversations.filter(item => preview.enabled ? preview.state.tasks.some(task=>task.id===item.id&&task.status==='running') : loadingByConversation[item.id]);
  const composerTarget = composeNew || !active ? "新事情" : active.title;
  const unreadNotices = taskNotices.filter(item => !item.read);
  const activityRows = buildTaskActivityRows(conversations, executionTasks, new Set(thinkingConversations.map(item => item.id)), failedTaskIds, new Set(unreadNotices.map(item => item.conversationId)));
  const otherRows = activityRows.filter(item => view !== "chat" || item.conversationId !== activeId || item.unread);
  const activeOthers = otherRows.filter(item => item.status === "running" || item.status === "thinking");
  const settledOthers = otherRows.filter(item => item.status !== "running" && item.status !== "thinking");
  const latestTurnStart = Math.max(0, (active?.messages || []).map(message => message.role).lastIndexOf("user"));
  const replyPending=waitingForCurrentReply(activeLoading,active?.messages??[]);
  const currentStatus = activePreparing ? "正在连接" : currentRunningExecution ? "正在处理文件" : activeLoading ? replyPending?'准备回复中':'正在回复' : failedTaskIds.has(activeId) ? "待重试" : executionNeedsReview(executionTask) ? "本轮未完成 · 查看下一步" : executionTask?.status === "completed" ? "本机已完成" : executionTask?.status === "cancelled" ? "本机已停止" : executionTask?.status === "failed" ? "本轮未完成 · 查看原因" : "当前任务";
  const currentBusy = activePreparing || Boolean(currentRunningExecution) || activeLoading;

  function activityLabel(row: TaskActivityRow) {
    if (row.status !== "running" && row.status !== "thinking" && !failedTaskIds.has(row.conversationId) && row.unread && taskNotices.some(item => item.conversationId === row.conversationId && item.outcome === "reply")) return "有新回复";
    return ({ running: "正在处理文件", thinking: "准备回复中", failed: "未完成", completed: "已完成", cancelled: "已停止", recent: row.unread ? "有新回复" : "继续聊" })[row.status];
  }

  async function openActivity(row: TaskActivityRow) {
    const task = row.taskId && executionTasks.find(item => item.id === row.taskId);
    const hasNewReply = taskNotices.some(item => item.conversationId === row.conversationId && item.outcome === "reply");
    if (task && row.status !== "thinking" && !failedTaskIds.has(row.conversationId) && (row.status === "running" || !hasNewReply)) await openExecution(task);
    else await openLinkedTask(row.conversationId);
  }

  async function openReceipt(receipt: TaskNotice) {
    const task = receipt.taskId && executionTasks.find(item => item.id === receipt.taskId);
    if (task) await openExecution(task);
    else await openLinkedTask(receipt.conversationId);
  }

  function renderActivityRow(row: TaskActivityRow) {
    return <div className="attention-task-row" key={row.conversationId}>
      <button type="button" onClick={() => openActivity(row)}>
        <span className={`task-indicator ${row.status}`} aria-hidden="true">{row.status === "completed" ? <Check size={10} /> : null}</span>
        <span><strong>{row.title}</strong><small>{activityLabel(row)}</small></span>
        {row.unread ? <span className="unread-point" aria-label="未读更新" /> : <ChevronRight size={12} />}
      </button>
    </div>;
  }

  function renderAttentionInbox(){return <>
        {!demo.enabled?<AttentionInbox key={user.id+user.defaultWorkspaceId} api={api} onCountChange={setAttentionCount} onDraft={text=>{if(currentDraftRef.current.content.trim())return false;setContent(text);if(fluidPanels.activityOpen)fluidPanels.toggle('activity');focusFluid('main');requestAnimationFrame(()=>document.getElementById('one-studio-input')?.focus());return true;}}/>:null}
    </>;}

  function renderGuideDelivery(){return <>
        {visiblePractice?<PracticeResume key={visiblePractice.id} request={api} refreshKey={coordinator.state.tasks.map(task=>`${task.id}:${task.status}`).join('|')} onResume={()=>void startLegacyStory()} onOpenTask={id=>void openLinkedTask(id)}/>:null}
        {visibleDelivery?<WelcomeDelivery delivery={visibleDelivery} busy={deliveryBusy} error={deliveryError} onOpen={id=>void api<{conversation:Conversation}>(`/api/conversations/${encodeURIComponent(id)}`).then(result=>openConversation(result.conversation)).catch(e=>setDeliveryError(e.message))} onCheck={()=>void checkWelcome()} onRetry={()=>void retryWelcome()} onDismiss={dismissWelcome}/>:null}
        {visibleHandbookNotice ? <p className="one-onboarding-handbook-notice" role="status">{handbookNotice}{storyTaskId?<button type="button" onClick={()=>void api<{conversation:Conversation}>(`/api/conversations/${encodeURIComponent(storyTaskId)}`).then(result=>openConversation(result.conversation)).catch(e=>setError(e.message))}>查看任务 ↗</button>:null}<button type="button" onClick={()=>setHandbookNotice('')} aria-label="收起说明">知道了</button></p> : null}
    </>;}

  function replyControls(message:{id:string;requestId?:string;text:string},extra?:React.ReactNode){
    const refs=projects.enabled?assistantSources.get(message.id):undefined;
    const sources=refs?.flatMap(({conversationId,projectId})=>{
      const chat=projects.index.chats.get(conversationId),p=projects.index.projects.get(projectId);
      return p&&chat&&!chat.archived&&chat.folderId===projectId?[{id:chat.id,label:p.name+' / '+chat.title}]:[];
    });
    return <>{sources?.length?<div className="one-context-links" aria-label="参考对话">{sources.map(item=>
      <button type="button" key={item.id} title={'打开 '+item.label} onClick={()=>projects.open(item.id)}><FolderInput size={14}/><span>{item.label}</span></button>
    )}</div>:null}<BetaFeedbackControls messageId={message.id} requestId={message.requestId} leading={<>{extra}<button type="button" title="复制回答" onClick={()=>void copyMarkdown(message.text)}><Copy size={14}/>复制</button></>} onSave={async input=>(await api<{feedback:import('./Onboarding').OwnBetaFeedback}>('/api/me/feedback',{method:'POST',body:JSON.stringify(input)})).feedback}/></>;
  }

  function runActions(run:ConversationRunTurn,hasResult:boolean,hasLocal:boolean){
    const {taskId:id,recovery,jobId}=run;
    const current=run.topicId===(coordinator.snapshot?.topicId??'');
    if(run.local&&hasResult&&!hasLocal&&!recovery)return <div className="one-turn-actions">
      <button type="button" onClick={()=>void openLinkedTask(id)}>查看原对话</button>
    </div>;
    const active=['queued','running'].includes(run.state);
    if(active||run.state==='cancelled')return null;
    const retrying=coordinator.retryingTasks.includes(id);
    const retry=recovery?.kind==='retry'||recovery?.kind==='resume';
    const missing=!hasResult&&!hasLocal&&(!recovery||recovery.kind==='none')&&!run.reportMessageId;
    const localSetup=run.local&&!hasLocal&&(run.state==='prepared'||retry);
    const supplement=current&&(recovery?.kind==='input'||run.resultOutcome==='needs_input');
    const canBind=current&&!!recovery;
    const showReview=recovery?.kind==='review_image'||recovery?.kind==='review_local'&&!hasLocal;
    if(!missing&&!supplement&&!localSetup&&!showReview&&(!recovery||recovery.kind==='none'))return null;
    return <div className="one-turn-actions" id={recovery?'recovery-'+id:undefined}>
      {recovery&&recovery.kind!=='none'&&!hasLocal?<TaskRecoveryGuidance recovery={recovery} workflow={run.workflow} compact/>:null}
      {missing?<p>{run.userReport||run.error||'还没收到完整结果。可以核对原记录，不会重新执行。'}</p>:null}
      {recovery?.kind==='connection'?<>
        <button type="button" onClick={()=>openTaskConnections(id)}>检查资料连接</button>
        <button type="button" disabled={connectionResuming.includes(id)} onClick={()=>void continueFromRecovery(id)}>核对后继续</button>
      </>:null}
      {recovery?.kind==='review_notion'?<NotionReceiptNotice api={api} taskId={id}
        {...(run.notionReceipt?{receipt:run.notionReceipt,sourceJobId:jobId,expectedUpdatedAt:run.updatedAt}:notionRecoveryProps(id))}
        reviewWorkflow={notionWorkflowNeedsReview([run])}
        onRefresh={async()=>{await coordinator.load(id,true);await coordinator.refresh();}}/>:null}
      {retry&&!localSetup&&!hasLocal?<button type="button" disabled={retrying} onClick={()=>{
        if(!confirm('继续处理会按实际用量扣除电力。已有结果会保留，确认继续吗？'))return;
        void coordinator.retryTask(id,undefined,jobId).catch(e=>setError(e.message));
      }}>{retrying?'正在恢复…':recovery.kind==='retry'&&recovery.attachment?retryAttachmentLabel:run.progress?.completed.length?'继续未完成的部分':'重新尝试'}</button>:null}
      {canBind&&supplement?<button type="button" disabled={!!coordinator.state.pending} onClick={()=>focusTaskSupplement(id)}>补充所需资料</button>:null}
      {missing||showReview||localSetup||!current&&recovery?.kind==='input'?<button type="button" onClick={()=>void openLinkedTask(id)}>{localSetup?'检查电脑设置':'查看原记录'}</button>:null}
    </div>;
  }

  function mainTurns():ConversationTurn[]{
    const rows=coordinator.snapshot?.turns??[];
    return rows.map(run=>{
      const {taskId,jobId,originMessageId,topicId,inputMessageId}=run;
      const hasResult=!!run.resultMessageId&&run.resultMessage?.id===run.resultMessageId&&run.resultMessage?.role==='assistant';
      const local=run.local?executionTasks.find(t=>t.conversationId===taskId&&(t.roundInputMessageId??executionRoundAnchor(t).inputMessageId)===inputMessageId):undefined;
      const meta=coordinatorMetas.find(t=>t.id===taskId);
      // Only the owner's latest round can target another message. An older
      // topic or earlier reply should never send into a newer branch.
      const continuing=!run.local&&run.recovery?.kind==='none'&&run.state==='completed'&&run.resultOutcome!=='needs_input'&&topicId===(coordinator.snapshot?.topicId??'')
        ?<button type="button" disabled={!!coordinator.state.pending} onClick={()=>focusTaskSupplement(taskId)}><MessageSquare size={14}/>接着聊</button>:null;
      const execution=local?<ExecutionDisclosure idPrefix={'assistant-'+local.id} key={local.id} task={local}
        events={local.activity??[]} preparing={false} stale={taskStatusUnavailable} readNotice={localFeedback(local)}
        expanded={expandedExecutionId===local.id} onToggle={()=>setExpandedExecutionId(expandedExecutionId===local.id?'':local.id)}
        onStop={()=>cancelExecution(local)} onCheck={()=>void loadLatestExecution(taskId,local.id,true)}
        onContinue={()=>void sendExecutionMessage(executionResumeInstruction,local,true)}
        continuationDisabled={preparingExecution||executionBusy||!localDevice.canRequestExecution||!!executionIssue}
        actorRole={user.role} onReconciled={rememberReconciledExecution}
        localReadiness={localDevice.status==='confirmed'?localDevice.value:undefined}/>:null;
      return {id:jobId,inputMessageId:originMessageId,taskId,title:run.title,
        state:local?.requiresExecutionCheck||local?.resultDeliveryPending?'reconciling':
          local&&!hasResult?local.status:visibleRunState(run),workflow:run.workflow,progress:run.progress,
        tools:[...(run.toolNames??[]),...(run.skillNames??[]),...(local?.provider==='codex'?['Codex']:[])],
        retryProgress:run.retryProgress,phase:run.state==='running'?meta?.phase:undefined,
        delivered:hasResult||!!local?.finalResponse,
        deliveredFileIds:run.resultMessage?.attachments?.map(file=>file.id),deliveredImageUrl:run.resultMessage?.imageUrl,
        reportMessageId:hasResult?run.reportMessageId:undefined,previousReportMessageIds:run.previousReportMessageIds,handoffMessageId:run.handoffMessageId,
        result:hasResult||run.availableResults?.length?<ConversationReply run={run} controls={message=>replyControls(message,continuing)}/>:null,
        execution,actions:runActions(run,hasResult,!!local),
        onStop:!local&&run.canStop?()=>coordinator.stopJob(taskId,jobId,inputMessageId,{originMessageId,topicId}):undefined};
    });
  }

  function renderMainConversation(inlineEntries:ConversationInlineEntry[]=[]){return <CoordinatorConversation topicId={coordinator.snapshot?.topicId} followUps={coordinator.snapshot?.followUps} renderTaskRecovery={renderCoordinatorRecovery} turns={mainTurns()} renderAssistantActions={replyControls}
        onContinue={coordinator.enabled?async message=>{
          if(coordinator.state.pending||coordinator.changingTopic||message.finishReason!=='length'||(message.topicId??'')!==(coordinator.snapshot?.topicId??''))return;
          if(!confirm('继续生成会使用新的额度。输入框里的草稿、附件和所选功能会保留。是否继续？'))return;
          setError('');
          try{
            // Continue the displayed reply independently of the next composer.
            // Never route through sendMessage, which consumes its live draft.
            const source=coordinator.snapshot?.conversation?.messages.find(item=>item.id===message.id);
            await coordinator.submit({
              operationId:crypto.randomUUID(),modelId:source?.modelId,
              text:'请接着上一条未完成的回答继续，从中断处接上，不要重复前文。',
              attachmentIds:[],featureIds:[],featureApprovals:[],confirmedExternal:false,
              webSearch:false,localExecution:false,outputDestination:'chat',
            });
          }catch(error){setError(error instanceof Error?error.message:'暂时无法确认续写状态，请先查看对话中的提交结果。');}
        }:undefined}
        hasEarlierHistory={coordinator.hasEarlierHistory} loadingHistory={coordinator.loadingHistory} onLoadHistory={coordinator.enabled?coordinator.loadHistory:undefined} inlineEntries={inlineEntries} visible={(view==='chat'||view==='features'||view==='account')} messages={preview.state.dialogue} tasks={preview.state.tasks} pending={Boolean(preview.state.pending)} completed={coordinator.settlement?.status==='completed'&&!coordinator.error} progress={coordinator.enabled?coordinator.progress:null} onStop={coordinator.enabled?coordinator.stop:undefined}
        renderPreparation={message=>message.proposalSetup?<div className="local-preparation">
          <p>{message.text}</p>
          {message.proposalSetup==='source'?<button type="button" className="coordinator-task-link" onClick={()=>openSurface('knowledge')}>查看知识库连接</button>
           :<button type="button" className="coordinator-task-link" onClick={openLocalSettings}>查看这台电脑的工具和目录</button>}
        </div>:<LocalPreparation key={message.id} api={api} disabled={preparingExecution||executionBusy} onSettings={openLocalSettings}/>}
        onRestore={async message=>{
          const sequence=++restoreSequence.current;
          const {userId,workspaceId}=restoreContext;
          const current=()=>sequence===restoreSequence.current&&restoreContextRef.current.userId===userId&&restoreContextRef.current.workspaceId===workspaceId;
          function composerAvailable(){
            const latest=restoreContextRef.current;
            if(!current())return false;
            if(latest.uploadingAttachments||currentDraftRef.current.content.trim()||currentDraftRef.current.attachments.length||selectedFeaturesRef.current.length){
              setError('已保留输入框里的草稿。发送或移走已有内容和所选功能后，可再点「放回输入框」。');
              return false;
            }
            if(latest.topicId!==restoreContext.topicId||latest.pending||latest.composeMode!=='chat'||latest.boundTask!==restoreContext.boundTask||latest.outputDestination!==restoreContext.outputDestination||latest.draftModelId!==restoreContext.draftModelId){
              setError('输入状态已变化。请回到主对话，等当前发送完成后再点「放回输入框」。');
              return false;
            }
            return true;
          }
          if(!composerAvailable())return;
          try{
            let draft=coordinatorDrafts(userId,workspaceId).find(item=>item.operationId===message.restoreOperationId);
            if(draft?.state==='review'||draft?.state==='pending')throw new Error('这件事已有提交记录，请打开原任务核对进展，避免从头重做。');
            if(draft&&draft.text!==message.text)throw new Error('原消息与本地草稿不一致，请复制原文并重新选择附件。');
            if(draft&&(draft.topicId??'')!==(restoreContext.topicId??'')){
              if(!confirm('这条草稿来自之前的话题。只把文字放回输入框，附件、功能、原任务和本机执行都需重新选择。继续吗？'))return;
              draft=undefined;
            }else if(!draft&&!confirm('这条消息的本地草稿已失效。只能把文字放回主对话，原附件、功能和任务需重新选择。继续吗？'))return;
            // Revalidate the exact references in this account. Apply only after
            // every read succeeds and the composer is still available.
            const [files,features]=await Promise.all([
              Promise.all((draft?.attachmentIds??[]).map(async id=>{const {attachment}=await api<{attachment:AttachmentSummary}>(`/api/attachments/${encodeURIComponent(id)}`);if(!attachment||attachment.id!==id||attachment.status&&attachment.status!=='ready')throw new Error('原附件暂时不能使用，请检查附件状态后再恢复。');return attachment;})),
              Promise.all((draft?.featureIds??[]).map(async id=>{const feature=await api<FeatureChoice>(`/api/features/${encodeURIComponent(id)}`);if(!feature||typeof feature.name!=='string'||feature.id&&feature.id!==id)throw new Error('原功能暂时不能使用，请检查所选功能后再恢复。');return{...feature,id};})),
            ]);
            if(!current())return;
            if(draft?.boundTaskId)await coordinator.load(draft.boundTaskId,true);
            if(!composerAvailable())return;
            setError('');
            setContent(message.text);setPendingAttachments(files);setFeatureForNext(features);
            restoredCoordinatorSubmission.current=draft?.localExecution?draft:null;
            if(draft?.modelId)setDraftModelId(draft.modelId);
            setWebSearch(Boolean(draft?.webSearch));setOutputDestination(draft?.localExecution?'local':draft?.outputDestination??'chat');
            coordinator.dispatch({type:'bind',taskId:draft?.boundTaskId??null});
            requestAnimationFrame(()=>document.getElementById('one-studio-input')?.focus());
          }catch(error){if(current())setError(error instanceof Error?error.message:'原话仍保留，请检查连接后再点「放回输入框」。');}
        }} onOpen={id=>void openLinkedTask(id)}/>;}

  function renderStory(){
    if(!guideEffectPreview&&(curiousEntered||!legacyGuidePending))return <CuriousOnboarding key={curiousSeed?.key??0} initialView={curiousSeed?.view} renderConversation={preview.enabled?renderMainConversation:undefined} request={api} refreshKey={workLayer??view} profile={profile} onProfile={next=>{setProfile(next);setCuriousEntered(true);}} onActiveChange={setCuriousActive} onContinueChat={text=>{setCuriousActive(false);setStoryHidden(true);setStoryOpen(false);returnToMainChat(text);}} onKnowledge={sessionId=>{storyRequested.current=true;if(sessionId)saveCuriousReturn(sessionStorage,user.id,user.access?.workspaceId??user.defaultWorkspaceId,sessionId);openSurface('knowledge');}} onComplete={()=>{clearCuriousReturn(sessionStorage,user.id,user.access?.workspaceId??user.defaultWorkspaceId);storyRequested.current=false;setStoryHidden(true);setStoryOpen(false);setCuriousActive(false);void checkWelcome();void coordinator.refresh().catch(()=>{});}} onOpenTask={id=>{setStoryHidden(true);setStoryOpen(false);void openLinkedTask(id);}}/>;
    if(storyLaunching)return <section className="story-launch-status" role="status"><h3>正在打开引导</h3><p>你的对话和草稿会留在这里。</p></section>;
    if(storyLaunchError)return <section className="story-launch-status" role="alert"><h3>引导暂时没打开</h3><p>{storyLaunchError}</p><button type="button" className="primary" onClick={()=>void startStory()}>重新打开引导</button></section>;
    return <StoryOnboarding effectPreview={guideEffectPreview} profile={profile} context={welcomeContext} offer={handbookOffer} request={api} onRefresh={()=>coordinator.refresh()} onOpenTask={id=>{storyRequested.current=false;setStoryHidden(true);setStoryOpen(false);openSurface('things',id);}} onContinueChat={()=>{dismissStory();openSurface('chat');requestAnimationFrame(()=>document.getElementById('one-studio-input')?.focus());}} onBegin={startLegacyStory} onAction={saveStory} onKnowledge={()=>{storyRequested.current=false;openSurface('knowledge');}} onDevice={()=>{storyRequested.current=false;setAccountSection('device');openSurface('account');}} onDismiss={dismissStory}/>;
  }

  function renderRuntimeNotices(){
    if(!runtimeNotice||!runtimeUpdate)return null;
    if(runtimeSuccess)return <section className="one-runtime-update completed" role="status">
      <span className="one-runtime-update-icon"><Check size={16}/></span>
      <span><strong>启动器已更新</strong><small>{runtimeUpdate.current?.version} · 已连接</small></span>
      <button type="button" onClick={()=>{
        try{rememberRuntimeNotice(localStorage,runtimeOwner,runtimeSuccess);}catch{/* Optional browser storage. */}
        setRuntimeSuccess('');
      }}>知道了</button>
    </section>;
    const pending=Boolean(runtimeUpdateIssue);
    const {progress,current,latestVersion}=runtimeUpdate;
    const step=progress?.status??'requested';
    const phase={
      requested:'正在等这台电脑接收更新…',downloading:'正在下载新版…',verifying:'正在核对更新文件…',
      installing:'正在安装，请保持 ONE Key 插入。',completed:'文件已安装，正在等新版连接。',failed:'请保持 ONE Key 插入，检查连接后重试。'
    }[step];
    const title=runtimeInstallError?'本次更新未开始':runtimeHeadline(runtimeUpdate,runtimeUpdating,runtimeUpdateIssue);
    const copy=runtimeUpdateIssue||runtimeInstallError||(runtimeUpdating?phase:runtimeUpdateFailed?progress?.message||phase:
      `${current?.version||'当前版本'} → ${latestVersion}${current?.platform==='macos'?'。装好后需双击 U 盘里的 ONE for Mac。':''}`);
    return <section className={`one-runtime-update ${pending?'waiting':step}`} aria-live="polite">
      <span className="one-runtime-update-icon"><Download size={16}/></span>
      <span><strong>{title}</strong><small>{copy}</small>
        {pending&&runtimeCheckFeedback?<small role="status">{runtimeCheckFeedback}</small>:null}
      </span>
      {pending?<button type="button" disabled={runtimeChecking} onClick={()=>void refreshRuntimeUpdate(true)}>{runtimeChecking?'查询中…':'重新检测连接'}</button>
        :<button type="button" disabled={runtimeUpdating||runtimeChecking} onClick={()=>void installRuntimeUpdate()}>{runtimeUpdating?'请稍候':runtimeUpdateFailed||runtimeInstallError?'重试':'更新'}</button>}
      {pending?<details className="one-runtime-update-detail"><summary>连接详情</summary>
        <div className="one-runtime-update-detail-body"><span>当前账号：<bdi>{accountName}</bdi>{user.oneNumber && <span> · {formatOneNumber(user.oneNumber)}</span>} · 最近连接 {current?.version||'未知'} · 目标 {progress?.version||latestVersion||'未知'}</span></div>
      </details>:null}
    </section>;
  }

  function returnToMain(){
    if(!coordinator.enabled){startNewChat();return;}
    closeWorkLayer();setView('chat');setHistoryOpen(false);setFocusedTask(false);
    setActiveId('');setPreviewHome(false);setShowArchived(false);setHistoryQuery('');
    coordinator.dispatch({type:'select',taskId:null});
    coordinator.dispatch({type:'bind',taskId:null});
    requestAnimationFrame(()=>document.getElementById('one-studio-input')?.focus());
  }
  function renderTopicControl(inMenu=false){
    if(!coordinator.enabled||!coordinator.snapshot?.conversation?.messages.length||
      coordinator.snapshot.conversation.messages.at(-1)?.kind==='topic')return null;
    return <TopicControl key={coordinator.snapshot?.topicId??''} topicId={coordinator.snapshot?.topicId??''} busy={coordinator.changingTopic}
                hasDraft={!!(content.trim()||pendingAttachments.length||featureForNext.length)}
                onChange={async(expected,operation)=>{
                  if(await coordinator.changeTopic(expected,operation,id=>{acceptedTopic.current=id;}).catch(error=>{
                    // The menu closes when its action is selected. Keep a failed
                    // change visible beside the composer as well as on retry.
                    if(inMenu)setError(error instanceof Error?error.message:'还没确认是否切换，请重新核对。');
                    throw error;
                  })){
                    restoredCoordinatorSubmission.current=null;
                    if(inMenu)setError('');
                    returnToMain();
                  }
                }}/>;
  }
  function renderHistory() {
    const records=visibleConversations.filter(c=>!c.coordinatorMain&&!projects.index.chats.get(c.id)?.inAssistant);
    return (
          <section className="one-history-popover fluid-history-content">
            <div className="one-popover-heading">
              {coordinator.enabled?<><div className="one-chat-location"><button className="one-back-to-main" type="button" onClick={returnToMain}>回到主对话 ↗</button><span>向上翻看之前的聊天</span></div>
              {renderTopicControl()}</>:<><div><h3>{showArchived ? "已归档对话" : "历史对话"}</h3></div>
              <button type="button" onClick={startNewChat}><Plus size={16} />新对话</button></>}
            </div>
            <input className="one-history-search" type="search" aria-label={coordinator.enabled?"搜索已加载的历史对话":"搜索已加载的历史对话"} placeholder={coordinator.enabled?"搜索历史对话":"搜索历史对话"} value={historyQuery} onChange={e=>setHistoryQuery(e.target.value)}/>
            {archiveFeedback && archiveFeedback.archived !== showArchived ? <p className="one-history-hint" role="status" style={{ overflowWrap: 'anywhere' }}>
              「{archiveFeedback.title}」{archiveFeedback.archived ? '已归档' : '已取消归档'}。{' '}
              <button type="button" style={{ border: 0, background: 'transparent', color: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}
                onClick={() => { setHistoryQuery(''); setShowArchived(archiveFeedback.archived); setArchiveFeedback(null); }}>
                {archiveFeedback.archived ? '查看归档' : '查看历史对话'}
              </button>
            </p> : null}
            <div className="one-popover-list">
              {records.length ? records.map((conversation) => (
                <ConversationHistoryRow key={conversation.id} title={conversation.title} date={dateTime(conversation.updatedAt)}
                  active={conversation.id === activeId} archived={conversation.archived}
                  loading={conversation.id.startsWith("tmp_") || Boolean(loadingByConversation[conversation.id])}
                  meta={coordinatorMetas.find(task => task.id === conversation.id)}
                  localRunning={runningExecutions.some(task => task.conversationId === conversation.id)}
                  onOpen={() => void openLinkedTask(conversation.id)} onArchive={() => archiveConversation(conversation)} />
              )) : <div className="one-popover-empty">{historyQuery?"已加载的对话中没有匹配结果，可继续加载更早记录。":showArchived?"还没有归档记录。":coordinator.enabled?"之前的对话会留在这里。":"还没有对话，从一句话开始吧。"}</div>}
            </div>
            {hasMoreConversations ? <button className="one-load-more" type="button" disabled={loadingMoreConversations} onClick={loadMoreConversations}>{loadingMoreConversations ? "加载中…" : "加载更多"}</button> : null}
            <footer className="one-popover-footer">
              <button type="button" onClick={() => { if(projects.enabled){projects.go({kind:'sessions'});return;}setHistoryQuery('');setArchiveFeedback(null);setShowArchived(!showArchived); }}>{projects.enabled?'会话管理器':showArchived?'返回历史对话':'查看归档'}</button>
            </footer>
          </section>
  ); }

  function thingItems() {
    return conversations.filter(c=>c.id!==coordinator.snapshot?.conversation?.id).map(c=>{
      const task=coordinatorMetas.find(t=>t.id===c.id)||coordinator.snapshot?.tasks.find(t=>t.id===c.id);
      const local=executionTasks.find(t=>t.conversationId===c.id);
      const notices=coordinator.snapshot?.notices.filter(n=>n.taskId===c.id)||[];
      const notice=notices.at(-1),followUp=followUps.find(item=>item.taskId===c.id);
      const reconciling=!task?.running&&Boolean(task?.reconciling||task?.state==='reconciling');
      const paused=!reconciling&&(task?.paused||c.workPaused);
      const unread=notices.some(n=>!n.read);
      const active=Boolean(reconciling||task?.running||task?.queued||local&&isExecutionRunning(local));
      const prepared=!active&&Boolean(task?.localPrepared||task?.state==='prepared_local');
      const outcome=taskUiOutcome({paused,localPrepared:prepared,localStatus:local?.status,
        localPending:!active&&!!(local?.resultDeliveryPending||local?.requiresExecutionCheck),
        receiptOutcome:followUp?.state??notice?.outcome,receiptState:notice?.state});
      return {...c,messages:taskConversationView(c.messages,coordinator.details[c.id]?.jobs),outcome,unread,
        taskState:taskCategory({paused,active,unread,outcome,isTask:Boolean(task||local||c.executorProfileId)})};
    });
  }

  function browseAvailableSkills(){
    setFeatureOperationId('');setFeatureOpenRequest(value=>value+1);openSurface('features');
  }
  const layerThingId=thingId;


  function renderThings(inline=false) {
    const thingId=inline?projectChatId:layerThingId;
    const thingExecutionTask=inline?latestProjectExecution:selectConversationExecution(executionTasks,thingId,selectedExecutionId);
    const device=inline?projectDevice:layerDevice;
    const originalDestination=thingDestinations[thingId]||'chat';
    const thingDestination=inline&&originalDestination==='local'?'chat':originalDestination;
    const workflow=coordinator.details[thingId]?.jobs.at(-1)?.workflow;
    const availableResults=coordinator.details[thingId]?.jobs.at(-1)?.availableResults;
    const canResume=inline&&thingExecutionTask?.provider==='codex'&&executionCanContinue(thingExecutionTask);
    const detail=coordinator.details[thingId];
    const project=projects.selected;
    const projectTask=coordinatorMetas.find(t=>t.id===thingId);
    const projectPending=!!(projectTask?.running||projectTask?.queued||detail?.jobs.at(-1)?.state==='running');
    const waitingCheck=projectChecks[thingId]!=='ready';
    const localBlocked=!!thingExecutionTask&&!executionCanContinue(thingExecutionTask);
    const projectItems=project?[{...project,messages:taskConversationView(detail?.conversation.messages||[],detail?.jobs),messagesLoaded:!!detail,taskState:projectPending?'active' as const:'history' as const}]:[];
    const inProject=!!(inline&&project?.projectChat&&project.folderId&&!project.dedicatedChat&&!pictureChat);
    const reference=projectReferences[thingId];
    const builtIn=device.refreshingMode==='builtin'||device.value?.platform==='windows'||device.value?.executor.installedSource==='builtin';
    const builtInOnly=inProject&&builtIn&&!reference&&!project?.codex&&thingExecutionTask?.provider!=='codex';
    const mode=builtInOnly?'chat':projectModes[thingId]??'codex';
    const routeFor=(text:string)=>projectRoute({project:inProject,mode,text,image:!!pictureChat,skills:!!projectChoices.length,notion:thingDestination==='notion'});
    const route=routeFor(panelDrafts[thingId]||'');
    const codex=route==='codex';
    const gate=codex?projectGate({
      device:device.status==='confirmed'?device.value:undefined,checking:device.status==='checking'||device.status==='idle',
      backgroundCheck:device.refreshingMode==='codex',
      verified:!waitingCheck,failed:projectChecks[thingId]==='failed'||!!executionIssue,
      running:isExecutionRunning(thingExecutionTask),busy:executionBusy||preparingExecution||projectPending,
      cannotResume:thingExecutionTask?.provider==='codex'&&!canResume?executionContinuationHint(thingExecutionTask):undefined,
      waitingReceipt:!!(thingExecutionTask?.requiresExecutionCheck||thingExecutionTask?.resultDeliveryPending),
    }):undefined;
    const clearReply=()=>{
      if(!reference)return;
      setProjectReferences(old=>({...old,[thingId]:undefined}));
      setPanelDrafts(old=>({...old,[thingId]:undoReplyWork(old[thingId]??'',reference)}));
    };
    const setMode=(value:ProjectMode)=>{
      setProjectModes(old=>({...old,[thingId]:value}));
      if(value==='chat')clearReply();
      setProjectProblem(thingId,'');
    };
    const useReply=(id:string,text:string)=>{
      if(!project?.folderId||projectModelBusy)return;
      const next=prepareReplyWork(id,text,project.folderId,panelDrafts[thingId]||'',mode,reference);
      setMode('codex');
      setProjectReferences(old=>({...old,[thingId]:next.selection}));
      setPanelDrafts(old=>({...old,[thingId]:next.draft}));
      const input=projectPicker.input.current;
      requestAnimationFrame(()=>{if(input?.isConnected&&input===projectPicker.input.current)input.focus()});
    };
    const replyIssue=reference&&(reference.folderId!==project?.folderId?'对话所在的项目变了，请取消后重新选择回复。':
      route!=='codex'?'请先说清楚要做成什么文件，或点「取消」继续聊。':'');
    const folderPath=device.status==='confirmed'&&device.value?.folder.state==='ready'?device.value.folder.targetName:undefined;
    const sendProject=async(id:string,text:string)=>{
      if(!project||project.id!==id)throw new Error('对话已切换，请重新打开原对话。');
      const route=routeFor(text);
      if(replyIssue||reference&&route!=='codex')throw new Error(replyIssue||'请确认要做什么，再点「开始工作」。');
      if(route==='codex'){
        if(!project.folderId||gate||waitingCheck)throw new Error(gate?.label||'请先核对项目文件夹。');
        const files=projectAttachments;
        setProjectProblem(id,'');
        let reply:{task:ExecutionTask;events:ExecutionEvent[]};
        try{
          reply=await submitProjectTurn<typeof reply>(api,user.id,executionWorkspace,{
            conversationId:id,expectedProjectId:project.folderId,content:text.trim(),
            expectedExecutionId:thingExecutionTask?.id??null,expectedRound:thingExecutionTask?.reportRound??0,
            attachmentIds:files.map(f=>f.id),referenceMessageId:reference?.id,
          },thingExecutionTask?.provider);
        }catch(error){
          if(error instanceof ApiError&&error.code==='SESSION_CHANGED')throw error;
          if(error instanceof ApiError&&error.code==='POWER_REQUIRED')setProjectPowerHint(id);
          void checkProjectExecution(id);void device.refresh();
          void coordinator.load(id,true).catch(()=>{});
          throw error;
        }
        setProjectPowerHint(current=>current===id?'':current);
        stoppedExecutionIdsRef.current.delete(reply.task.id);
        rememberExecution(reply.task,reply.events);
        setProjectReferences(old=>old[id]===reference?{...old,[id]:undefined}:old);
        setProjectFiles(old=>({...old,[id]:(old[id]||[]).filter(f=>!files.some(v=>v.id===f.id))}));
        void coordinator.load(id,true).catch(()=>setProjectProblem(id,'已经收到，请重新读取进度，不用再次发送。'));
        projects.refresh();void refreshExecutionTasks();return;
      }
      if(models.some(m=>m.id===project?.modelId&&m.kind==='image')){
        if(projectAttachments.length||projectChoices.length)throw new Error('这个图片会话请直接补充文字，或新建对话使用附件和 Skills。');
        if(!project)throw new Error('请重新打开图片会话。');
        await sendThingMessage<Conversation>(api,user.id,{conversationId:id,modelId:project.modelId,content:text.trim()});
        void coordinator.load(id,true).catch(e=>setProjectProblem(id,e.message));projects.refresh();return;
      }
      const files=projectAttachments,choices=route==='chat'?[]:projectChoices;
      const destination=route==='chat'?'chat':route==='notion'?'notion':thingDestination;
      if(choices.length){
        const details=await Promise.all(choices.map(f=>api<{name:string;usageMultiplier:number;destinations:string[]}>('/api/features/'+encodeURIComponent(f.id))));
        const targets=[...new Set(details.flatMap(d=>d.destinations||[]))];
        if(!confirm('使用 '+details.map(d=>d.name+'（'+(d.usageMultiplier??.6)+' 倍）').join('、')+'。按实际用量分别扣除 ONE 电力。'+(targets.length?'所需内容将发送至 '+targets.join('、')+'。':'')+'继续吗？'))throw new Error('未发送，草稿已保留。');
      }
      setProjectProblem(id,'');
      await coordinator.direct(id,text,files.map(f=>f.id),destination,choices.map(f=>f.id),project?.folderId??null,
        project?.projectChat?project.modelId:undefined,route==='chat').catch(error=>{projects.refresh();throw error;});
      setProjectFiles(old=>({...old,[id]:(old[id]||[]).filter(f=>!files.some(v=>v.id===f.id))}));
      setProjectSkills(old=>({...old,[id]:(old[id]||[]).filter(f=>!choices.some(v=>v.id===f.id))}));
      if(inProject&&destination==='notion')setThingDestinations(old=>old[id]==='notion'?{...old,[id]:'chat'}:old);
      projects.refresh();
    };
    const localContent=preparingExecution && preparingConversationId===thingId || thingExecutionTask ? <ExecutionDisclosure compact={inline}
          hasReply={inline&&!!thingExecutionTask?.finalResponse&&!!thingExecutionTask.roundReceiptMessageId&&!!projectItems[0]?.messages.some(m=>m.id===thingExecutionTask.roundReceiptMessageId&&m.role==='assistant'&&m.content.trim()===thingExecutionTask.finalResponse?.trim())}
          stale={taskStatusUnavailable} readNotice={localFeedback(thingExecutionTask)}
          key={thingExecutionTask?.id || "thing-preparing"} task={thingExecutionTask}
          events={thingExecutionTask?.activity??[]}
          preparing={preparingExecution && preparingConversationId===thingId}
          expanded={Boolean(thingExecutionTask && expandedExecutionId===thingExecutionTask.id)}
          onToggle={()=>setExpandedExecutionId(expandedExecutionId===thingExecutionTask?.id ? "" : thingExecutionTask?.id || "")}
          onStop={()=>cancelExecution(preparingExecution&&preparingConversationId===thingId?null:thingExecutionTask)}
          onContinue={()=>void sendExecutionMessage(executionResumeInstruction,thingExecutionTask,true,inline)}
          awaitingInput={Boolean(executionAppearance.waiting&&executionAppearance.waiting.id===thingExecutionTask?.id&&executionAppearance.waiting.round===(thingExecutionTask?.reportRound??0))} onEndWait={()=>{if(thingExecutionTask)executionAppearance.endWait(thingExecutionTask);}}
          actorRole={user.role} onReconciled={rememberReconciledExecution}
          continuationDisabled={preparingExecution||executionBusy||!device.canRequestExecution||!!executionIssue}
          localReadiness={device.status==='confirmed'?device.value:undefined}
          onCheck={()=>{if(thingExecutionTask)void loadLatestExecution(thingExecutionTask.conversationId,thingExecutionTask.id,true);}} /> : null;
    const inputs=new Set(detail?.conversation.messages.filter(m=>m.role==='user').map(m=>m.id));
    const last=detail?.jobs.at(-1);
    const anchored=!!last&&inputs.has(last.inputMessageId);
    const localInput=thingExecutionTask&&!preparingExecution?(thingExecutionTask.roundInputMessageId??executionRoundAnchor(thingExecutionTask).inputMessageId):undefined;
    const executionAttached=!!localInput&&inputs.has(localInput);
    const localNotice=executionAttached&&localInput!==last?.inputMessageId&&thingExecutionTask&&
      (thingExecutionTask.sourceMessageId===last?.inputMessageId||!last)&&!!executionRecovery(thingExecutionTask);
    const pauseNotice=taskPauseNotice(thingId,inline&&localNotice&&!last?thingExecutionTask??undefined:undefined);
    const turns:ConversationTurn[]=(detail?.jobs??[]).map(job=>{
      const attached=executionAttached&&job.inputMessageId===localInput&&job===detail?.jobs.filter(j=>j.inputMessageId===localInput).at(-1);
      return {id:job.id,inputMessageId:job.inputMessageId,state:attached&&thingExecutionTask?thingExecutionTask.status:visibleRunState(job),
        retryProgress:job.retryProgress,tools:[...(job.toolNames??[]),...(job.skillNames??[]),...(attached&&thingExecutionTask?.provider==='codex'?['Codex']:[])],
        phase:job.dependencyBlocked?'正在等前面的结果':undefined,workflow:job.workflow,progress:job.progress,
        delivered:!!(attached&&thingExecutionTask?.finalResponse)||!!job.resultMessageId&&detail?.conversation.messages.some(m=>m.id===job.resultMessageId&&m.role==='assistant'),
        actions:!localNotice&&job===last&&(!projectTask?.running||job.dependencyBlocked)?pauseNotice:null,
        timeoutReceipt:job===last&&!attached&&!job.dependencyBlocked?timeoutReceipt(job,detail?.recovery):undefined,
        execution:attached?localContent:null,
        result:job.availableResults?.length?<TaskAvailableResults results={job.availableResults}/>:null,
        onStop:!attached&&job.canStop?()=>coordinator.stopJob(thingId,job.id,job.inputMessageId):undefined};
    });
    if(executionAttached&&thingExecutionTask&&!turns.some(t=>t.execution)){
      turns.push({id:thingExecutionTask.id,inputMessageId:localInput,state:thingExecutionTask.status,
        delivered:!!thingExecutionTask.finalResponse,actions:localNotice?pauseNotice:null,execution:localContent,tools:thingExecutionTask.provider==='codex'?['Codex']:[]});
    }
    const panel=<ThingsPanel turns={turns}
        wordReplyIds={detail?.jobs.flatMap(job=>job.canExportWord&&job.resultMessageId?[job.resultMessageId]:[])}
        inline={inline?{inputRef:projectPicker.input,blocked:!!gate||!!replyIssue||projectModelBusy||uploadingAttachments||projectAttachments.some(a=>a.status!=='ready'),
          replyId:reference?.id,useReply:inProject&&!builtIn&&!projectChoices.length&&!projectModelBusy&&thingDestination==='chat'?useReply:undefined,
          prepareLocal:!waitingCheck&&!device.canRequestExecution?openLocalSettings:undefined,
          localLabel:waitingCheck?'检查工作进展':!device.canRequestExecution?'准备文件工具':builtInOnly?'处理文件':canResume?'继续工作':'处理文件',
          empty:<div className="project-start"><div className="one-awake-eye"><i/></div><h2>想从哪里开始？</h2></div>,
          extras:<>{dropTarget && dropHint}{projectPicker.panel}
          {reference&&<div className="reply-work" role="group" aria-label="确认工作要求">
            <div><strong>按这条回复做</strong><span>{reference.preview}</span>
              <button type="button" onClick={()=>{clearReply();setProjectModes(old=>({...old,[thingId]:reference.originalMode}));projectPicker.input.current?.focus()}}>取消</button>
            </div>
            <small role="status">{replyIssue||(!gate&&<>可修改下方要求。点「开始工作」或按回车，ONE 会在{folderPath?<b title={folderPath}>「{folderPath.split(/[\\/]/).filter(Boolean).at(-1)}」</b>:'项目文件夹'}里处理文件。</>)}</small>
          </div>}
          {gate&&<ProjectExecutionHint gate={gate} onAction={action=>{
            if(action==='folder')projects.setFolderOpen(true);
            else if(action==='settings')openLocalSettings();
            else if(action==='new')projects.createChat(projects.project);
            else if(action==='status'&&thingExecutionTask)void loadLatestExecution(thingId,thingExecutionTask.id,true);
            else{void checkProjectExecution(thingId);void device.refresh();void refreshExecutionTasks();}
          }}/>}
          {projectPowerHint===thingId&&<div className="project-execution-hint"><button type="button" onClick={()=>{setProjectPowerHint('');setAccountSection('power');openSurface('account');}}>查看会员与额度</button></div>}
          {builtInOnly&&route==='chat'&&<small>这里可以继续聊天。要在电脑上动手做，请点「处理文件」。</small>}
          {!reference&&route==='chat'&&(mode==='codex'||!!projectChoices.length||thingDestination==='notion')&&<small>这条只聊天，不改文件，也不保存到其他平台。</small>}
          {route==='notion'&&<small>这条由 ONE 通过已授权的 Notion 连接保存，不操作电脑。</small>}
          {codex&&projectAttachments.length>0&&<small>上传的文件只传提取的文字。需要处理原件时，请放到项目文件夹。</small>}
          {route==='skill'&&<small>这条使用所选 Skills，结果留在对话里。</small>}
          {!!projectAttachments.length&&<AttachmentList attachments={projectAttachments} removable onRemove={file=>setProjectFiles(old=>({...old,[thingId]:old[thingId].filter(f=>f.id!==file.id)}))}/>}
          {!!projectChoices.length&&<div className="project-skill-chips">{projectChoices.map(f=><button key={f.id} type="button" onClick={()=>toggleProjectSkill(f)}>{f.name} ×</button>)}</div>}
          {projectProblems[thingId]&&<p role="alert">{projectProblems[thingId]} <button type="button" onClick={()=>{setProjectProblem(thingId,'');void coordinator.load(thingId,true).catch(e=>setProjectProblem(thingId,e.message));}}>重新读取</button></p>}
          {!inProject&&detail?.jobs.at(-1)?.skillNames?.length?<small>本对话沿用的 Skills · {detail.jobs.at(-1)?.skillNames?.join('、')}</small>:null}
          {projectPending&&!anchored&&<p role="status">正在核对本轮进度，结果会留在这里。</p>}
          {!codex&&projectChecks[thingId]==='failed'&&<p role="status">未能核对之前的本机记录。<button type="button" onClick={()=>void checkProjectExecution(thingId)}>重新检查</button></p>}
          {!inProject&&localBlocked&&!executionBusy&&<p role="status">{executionContinuationHint(thingExecutionTask)}普通发送仍可继续聊天。</p>}
          {!inProject&&canResume&&device.canRequestExecution&&<small>点「发送」继续聊，点「继续执行」在原文件夹接着做。</small>}</>,
          tools:<><ComposerAdd key={thingId} onFiles={capabilities.attachments.enabled&&!pictureChat?files=>void uploadAttachments(files,thingId):undefined}
            uploading={uploadingAttachments} accept={attachmentAccept} onSkills={!pictureChat&&!reference?projectPicker.open:undefined}>
            {!demo.enabled&&!pictureChat&&!reference&&thingDestination==='chat'&&
              <DocumentDestinationPicker menuItem hideLocal api={projectApi} value={thingDestination} localDisabled
                onChange={destination=>setThingDestinations(old=>({...old,[thingId]:destination}))} onSettings={()=>openTaskConnections(thingId)}/>}
          </ComposerAdd>
          {inProject&&!builtInOnly&&!projectChoices.length&&thingDestination!=='notion'&&<ProjectConversationMode
            value={mode} onChange={setMode} disabled={projectModelBusy}/>}
          {project?.projectChat&&!codex&&!reference&&<ProjectModelPicker key={project.id} api={api} chat={project} models={models} refresh={projects.refresh}
            onConfirmed={projects.confirmChatModel} onBusyChange={onProjectModelBusy}
            busy={projectPending||isExecutionRunning(thingExecutionTask)||preparingConversationId===thingId&&preparingExecution||!!loadingByConversation[thingId]}
            specialized={!!projectChoices.length||thingDestination==='notion'}/>}
          </>
        }:undefined}
        renderLocalProposal={messageId=>{
          const task=executionTasks.find(t=>t.conversationId===thingId&&t.proposal?.messageId===messageId);
          return task?renderProposal(task):null;
        }}
        one={undefined}
        fluid={preview.enabled}
        onCloseDetail={()=>setThingId('')}
        workbenchLabel={workLayer==='things'?null:preview.enabled?'回到主对话':'在工作台继续 ↗'}
        items={inline?projectItems:thingItems()} selectedId={thingId} drafts={inline?panelDrafts:thingDrafts}
        onReadAll={readAllTaskMessages} unreadCount={unviewedResultCount || unreadNotices.length}
        onDraftChange={(id,text,expected)=>(inline?setPanelDrafts:setThingDrafts)(previous=>expected!==undefined&&previous[id]!==expected?previous:{...previous,[id]:text})}
        onExecuteDraft={thingDestination === 'notion'||inProject&&(!builtInOnly||route!=='chat'||projectChoices.length>0||projectAttachments.length>0) ? undefined : !inline ? async(id,text)=>{
          if(!projects.enabled)return executeDraft(text,id,'task');
          if(!layerChat||layerChat.id!==id)throw new Error('还没确认这段对话的项目，请从会话管理器重新打开。');
          await executeDraft(text,id,'task',device,setThingDrafts,layerChat.folderId??null);
        } : async(id,text)=>{
          if(inline){
            if(projectChoices.length||projectAttachments.length)throw new Error('请先发送带附件或 Skills 的消息，再单独处理文件。');
            if(!device.canRequestExecution){openLocalSettings();return;}
            if(canResume&&text.trim().length>12000)throw new Error('继续工作时一次最多输入 12,000 字符，请分段补充。');
            if(canResume){await sendExecutionMessage(text,thingExecutionTask,true,true);return;}
          }
          await executeDraft(text,id,'task',device,setPanelDrafts,project?.folderId??null);projects.refresh();void checkProjectExecution(id);
        }}
        sendLabel={reference?'开始工作':codex&&builtIn?'工作形态不可用':route==='notion'||route!=='chat'&&thingDestination==='notion'?'写到 Notion':thingDestination==='local'?'处理文件':'发送'}
        destinationPicker={!demo.enabled ? <>{coordinator.details[thingId]?.recovery?.kind!=='review_notion'?<NotionReceiptNotice key={thingId} api={api} taskId={thingId} {...notionRecoveryProps(thingId)} reviewWorkflow={notionWorkflowNeedsReview(coordinator.details[thingId]?.jobs||[])} onRefresh={()=>coordinator.load(thingId,true)} />:null}{(!inline||thingDestination!=='chat')&&<DocumentDestinationPicker hideLocal={inline} projectCodex={codex} api={inline?projectApi:layerApi} value={thingDestination} onChange={destination=>setThingDestinations(old=>({...old,[thingId]:destination}))} localDisabled={!device.canRequestExecution || executionBusy || preparingExecution} localDisabledHint={preparingExecution?'正在准备文件工具，请稍候':executionBusy?'本机任务结束后可保存':!device.canRequestExecution?localReadinessStatus(device.value,device.status==='idle'||device.status==='checking',device.error).description:undefined} onLocalSettings={openLocalSettings} onSettings={() => openTaskConnections(thingId)} />}</> : undefined}
        onSelect={id=>void selectThing(id)} onSend={inline?sendProject:continueThing}
        onWorkbench={id=>{if(preview.enabled)closeWorkLayer();else void openLinkedTask(id);setResultLampOpen(false);}}
        onRemove={coordinator.enabled?removeCoordinatorTask:undefined}
        taskNotice={anchored||localNotice?null:workflow?<><TaskWorkflowProgress key={thingId} workflow={workflow}/>{pauseNotice}</>:pauseNotice}
        availableContent={!anchored&&availableResults?.length?<TaskAvailableResults results={availableResults}/>:undefined}
        executionDisabled={(inline?projectModelBusy||waitingCheck||localBlocked||!!executionIssue||uploadingAttachments:!device.canRequestExecution) || preparingExecution || executionBusy || Boolean(loadingByConversation[thingId])}
        executionPreparing={preparingExecution && preparingConversationId===thingId}
        executionContent={executionAttached?null:localContent}
        hasMore={hasMoreConversations||(coordinator.enabled&&(coordinator.snapshot?.total??0)>coordinator.state.tasks.length)}
        onMore={()=>void loadMoreConversations()} loadingMore={loadingMoreConversations}/>;
    if(inline)return panel;
    if(projects.enabled)return <div className="fluid-things-shell">{panel}</div>;
    return preview.enabled?<div className="fluid-things-shell"><nav className="fluid-task-scope" aria-label="任务范围"><button type="button" aria-pressed={taskScope==='tasks'} onClick={()=>setTaskScope('tasks')}>任务与对话</button><button type="button" aria-pressed={taskScope==='features'} onClick={()=>setTaskScope('features')}>Skills 运行记录</button></nav>{taskScope==='features'?<div className="fluid-task-feature-history"><FeatureRunHistory api={api} onTasks={findConversation} onBrowse={browseAvailableSkills} active={workLayer==='things'} onOpen={run=>openFeatureRun(run.operationId)}/></div>:panel}</div>:panel;
  }

  function renderFeatures() {
    return (<section className="account-page features-page"><header className="admin-header"><div><h2>Skills</h2></div></header><div className="account-body settings-account-body">{featureSelectionNotice?<p className="feature-selection-notice" role="status">{featureSelectionNotice}</p>:null}{preview.enabled?<FeatureShelf api={api} onTasks={findConversation} models={models} maxSelected={!demo.enabled&&(!coordinator.enabled||currentModel?.kind==='image'||Boolean(composeNew&&draftAgentId))?1:8} active={workLayer==='features'} onDone={()=>{closeWorkLayer();if(projectVisible&&!projectChatId)goHome();requestAnimationFrame(()=>{if(projectVisible&&projectChatId)document.querySelector<HTMLTextAreaElement>('.project-dialogue textarea')?.focus();else featurePicker.input.current?.focus();});}} onOperationChange={setViewedFeatureOperation} initialOperationId={featureOperationId||undefined} initialOpenRequest={featureOpenRequest} onRunStarted={run=>{setFeatureOperationId(run.operationId);updateFeatureRun(run);closeWorkLayer();}} onRunStatus={updateFeatureRun} selected={(projectVisible&&projectChatId?projectChoices:featureForNext).map(item=>item.id)} onChoose={projectVisible&&projectChatId?toggleProjectSkill:chooseFeature}/>:<FeatureMarketplace api={api} onTasks={findConversation} models={models} selected={featureForNext.map(item=>item.id)} onChoose={chooseFeature} initialOperationId={featureOperationId||undefined} initialOpenRequest={featureOpenRequest} onAsk={()=>openSurface('chat')}/>}</div></section>);
  }
  function renderIndustryWorkspaces() {
    return <IndustryWorkspaces onAvatars={()=>openSurface('avatars')} api={api} user={user} scopeKey={industryScopeKey} currentWorkspace={industryPage.workspace}
      onResearch={demo.enabled?undefined:text=>{
        if(!coordinator.enabled||!canSearch)return '当前对话未开启联网。请切换到支持联网的聊天模型，或直接打开官网原页。';
        if(currentDraftRef.current.attachments.length||currentDraftRef.current.content||coordinator.state.boundTask||draftModelOverride||activeAgent)
          return '主对话有草稿、附件或其他任务。请先回到空白主对话，已有内容会保留。';
        return putDraft(text,'');
      }}
      onOpenWorkspace={openIndustryPage} onBackToDirectory={()=>openIndustryPage(null)} onExitToOne={()=>openSurface('chat')} renderCommerce={(kind,onBack)=><CommerceIndustryTool kind={kind} onBack={onBack}/>}/>;
  }
  function renderAccount() {
    return (<AccountPage user={user} onLogout={onLogout} profile={profile} onSaveProfile={async patch=>{const result=await saveProfile(patch);if(patch.appearance)setScenePreview(null);return result;}} onOpenGuide={startStory} introductionActive={curiousActive} modelPreference={<DefaultModelPreference api={view==='account'||workLayer==='account'?api:undefined} value={modelState} pinnedId={targetConversation?.modelId||draftModelOverride} onSelect={modelPreference.select} onCheck={modelPreference.check}/>} onOpenSidebar={findConversation} section={accountSection} setSection={setAccountSection} knowledge={<KnowledgeConnections api={api} inline={preview.enabled} returnOutcome={knowledgeReturnRef.current} onOpenSidebar={() => setHistoryOpen(true)} onConnectionChange={updateKnowledgeConnection}
      onReturnTask={knowledgeTaskId ? returnToKnowledgeTask : undefined}
      onAuthorizeRedirect={knowledgeTaskId ? provider => rememberKnowledgeTask(sessionStorage,historyOwner,provider,knowledgeTaskId) : undefined} />} />);
  }

  // Until the authenticated first snapshot arrives, a missing feature flag is
  // unknown. Keep the new shell instead of briefly mounting the legacy app.
  // Admin/company/connector destinations also wait for work-layer adoption.
  if(startup==='loading'||startup==='retry')return <>{wake}<WorkspaceStartup scene={fluidScene}
    waitingForSnapshot={!demo.enabled&&!coordinator.ready}
    failure={startup==='retry'?coordinator.snapshotFailure:undefined}
    onLogout={user.role==='admin'?onLogout:undefined}
    onRetry={async()=>{
      if(coordinator.snapshotFailure==='session'||coordinator.snapshotFailure==='key'&&user.role==='admin')window.dispatchEvent(new Event(SESSION_EVENT));
      else await coordinator.refresh();
    }}/></>;

  function putDraft(text:string,expected:string){
    if(currentDraftRef.current.content!==expected||uploadingAttachments||coordinator.changingTopic||coordinator.state.pending||
       composeMode!=='chat'||currentModel?.kind!=='chat'||!!(composeNew&&draftAgentId))
      return '请先回到主对话，核对当前草稿后再使用。';
    if(featureForNext.length)return '请先移除输入框中已选的 Skills，避免沿用其他任务的工具。';
    if(industryPage.open)openSurface('chat');
    closeTaskReview();returnToMain();setContent(text);setError('');setOutputDestination('chat');
    requestAnimationFrame(()=>{
      const field=document.getElementById('one-studio-input');
      if(field instanceof HTMLTextAreaElement&&field.value===text&&field.selectionStart===field.selectionEnd&&field.selectionEnd===text.length){
        field.setSelectionRange(0,0);
        field.scrollTop=0;
      }
    });
  }
  return (
    <>{wake}
    <PersonalMethods ref={methodCommands} api={api} enabled={!demo.enabled&&coordinator.enabled} key={JSON.stringify([user.id,executionWorkspace])}
      draft={content} topic={coordinator.snapshot?.topicId} tasks={coordinator.snapshot?.tasks??[]} onDraft={putDraft}>
    <IndustryExamples enabled={!demo.enabled&&coordinator.enabled} draft={content} topic={coordinator.snapshot?.topicId} onDraft={putDraft}>
    <main onClickCapture={event=>{if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;const anchor=event.target instanceof Element?event.target.closest('a[href]'):null;if(!anchor||anchor.hasAttribute('download')||anchor.getAttribute('target')==='_blank')return;const href=anchor.getAttribute('href')||'',workspace=industryWorkspaceFromHref(href,window.location.href);if(workspace!==undefined){event.preventDefault();openIndustryPage(workspace);return;}const id=internalTaskId(href,window.location.href);if(id){event.preventDefault();void openLinkedTask(id);}}} data-industry-navigation="true" data-industry-page={industryPage.open} data-fluid-desktop={fluidDesktop} data-fluid-material={fluidMaterial} data-fluid-accent={fluidAccent} data-fluid-scene={fluidScene} data-fluid-dialogue={fluidHasDialogue?'active':'empty'} data-sidebar-open={sidebarOpen} className={`app-shell one-shell one-studio attention-workspace ${industryPage.open?"is-industry-page":""} ${fluidEnabled?"one-fluid-workspace":""} ${preview.enabled&&(view==='chat'||view==='features'||view==='account')?`coordinator-preview ${view==='features'?'coordinator-tools-open':view==='account'?'coordinator-settings-open coordinator-task-open':active?'coordinator-task-open':''}`:''} ${view==='things'?'studio-things':''} ${view==='features'?'studio-discover':''} ${studioIdle ? "studio-idle" : "studio-open"} ${focusedTask && view === "chat" && !studioIdle ? "studio-focused" : ""}`}>
      <header className="one-chrome" hidden={fluidEnabled}>
        <button className="one-brand-button" type="button" onClick={()=>industryPage.open?openSurface('chat'):startNewChat()} title="回到 ONE">
          <OneWordmark inverse />
        </button>
        <nav className="studio-navigation" aria-label="工作区导航">
          {primaryWorkspaceNavigation.map(item=><button type="button" key={item.id} aria-current={(industryPage.open?item.id==='workbenches':view===item.id)?'page':undefined} onClick={()=>openSurface(item.id)}>{item.label}{item.id==='things'&&unviewedResultCount?<span className="task-review-dot" aria-label={`${unviewedResultCount} 个结果待确认`}/>:null}</button>)}
        </nav>
        <div className="one-chrome-actions">
          <ActionMenu label="设置与管理"><button type="button" onClick={()=>openSurface('account')}>设置</button>{user.role==='admin'?<button type="button" onClick={()=>openSurface('admin')}>管理</button>:null}{user.access?.role==='company_admin'?<button type="button" onClick={()=>openSurface('company')}>公司管理</button>:null}</ActionMenu>
          {preparingExecution||awaitingExecutionOperationId||executionBusy?<button type="button" className="one-chrome-button" onClick={()=>void cancelExecution(preparingExecution||awaitingExecutionOperationId?null:currentRunningExecution||runningExecutions[0]||executionTask)}><Square size={12}/>停止执行</button>:null}
          <button className="one-chrome-button knowledge" type="button" title="知识来源" onClick={() => openSurface("knowledge")}>
            <span className={`connection-dot ${[knowledgeConnection, notionConnection, yinxiangConnection, flowusConnection, flomoConnection, imaConnection].some(item => item.status === "connected") ? "connected" : "disconnected"}`} />
            <span>{[knowledgeConnection, notionConnection, yinxiangConnection, flowusConnection, flomoConnection, imaConnection].some(item => item.status === "connected") ? "知识已连接" : "连接知识"}</span>
          </button>
          <button className={`one-chrome-button icon-only ${historyOpen ? "active" : ""}`} type="button" title="历史对话" onClick={() => setHistoryOpen((open) => !open)}>
            <Archive size={16} />
          </button>
          <button className="one-user-button" type="button" title="个人账号" onClick={openProfile}>
            {Array.from(accountName)[0]?.toUpperCase()}
          </button>
        </div>
      </header>

      {!fluidEnabled&&!industryPage.open?renderRuntimeNotices():null}

      {taskReview && <TaskLinkDialog key={taskReview.id} review={taskReview} onClose={closeTaskReview}
        onRetry={() => void openLinkedTask(taskReview.id)}
        onHistory={() => { closeTaskReview(); setShowArchived(false); setHistoryQuery(''); findConversation(); }}
        onRestore={async () => { if (taskReview.status === 'archived') await archiveConversation(taskReview.conversation); }} />}
      {historyOpen && !fluidEnabled && !industryPage.open ? (
        <>
          <button className="one-popover-scrim" aria-label="关闭历史对话" onClick={() => setHistoryOpen(false)} />
          {renderHistory()}
        </>
      ) : null}


      {fluidEnabled?<aside data-projects={projects.enabled} className="fluid-rail" aria-label="工作区导航" onPointerDownCapture={()=>focusFluid('main')} onFocusCapture={()=>focusFluid('main')}>
        {projects.enabled?<ProjectRail space={projects} active={!industryPage.open&&!workLayer} home={goHome} tools={<>
          <button type="button" title="Skills" aria-label="Skills" aria-current={workLayer==='features'?'page':undefined} onClick={()=>openSurface('features')}><Sparkles/><span>Skills</span></button>
          <button type="button" title="行业工作台" aria-label="行业工作台" aria-current={industryPage.open?'page':undefined} onClick={()=>openSurface('workbenches')}><LayoutGrid/><span className="project-long">行业工作台</span><span className="project-short">行业</span></button>
        </>}/>:<>
        <div className="fluid-rail-top">
          {primaryWorkspaceNavigation.map(item=>{const Icon=({chat:MessageSquare,things:Folder,features:Sparkles,workbenches:LayoutGrid,avatars:Users})[item.id];return <button type="button" key={item.id} title={item.label} aria-label={item.label} aria-current={(industryPage.open?item.id==='workbenches':item.id==='chat'?!workLayer:workLayer===item.id)?'page':undefined} onClick={()=>openSurface(item.id)}><Icon size={19}/><span>{item.label}</span>{item.id==='things'&&fluidReminderCount?<i className="fluid-task-dot" aria-label={`${fluidReminderCount} 条待查看动态`}/>:null}</button>;})}
        </div>
        <div className="fluid-rail-tasks" aria-label="待处理任务">
          {waitingCount?<div className="fluid-rail-reminder-tools"><small>任务进展</small>
            <ShelveAllReminders count={waitingCount} busy={coordinator.shelving} onShelve={shelveAllReminders}/>
          </div>:<small className="fluid-rail-section-label">任务进展</small>}
          {fluidFeedback.slice(0,4).map(task=>task.followUp?
            <RailReminder key={task.id} task={task} busy={coordinator.shelving} onOpen={()=>void openLinkedTask(task.taskId)} onShelve={()=>void dismissTaskReminder(task)}/>:
            <button type="button" key={task.id} title={task.title} onClick={()=>void openLinkedTask(task.taskId)}><span aria-hidden="true">{transferSettled(task.state)?'•':'·'}</span><strong>{task.title}</strong><small>{transferSettled(task.state)?'待查看':'处理中'}</small></button>)}
          {featureRuns.slice(0,2).map(run=><button type="button" key={`feature:${run.operationId}`} title={run.name} onClick={()=>openFeatureRun(run.operationId)}><span aria-hidden="true">•</span><strong>{run.name}</strong><small>{run.status==='pending'?'处理中':'待查看'}</small></button>)}
        </div>
        </>}
        <div className="fluid-rail-bottom">{fluidDesktop?<>
          <button type="button" title="已归档" aria-label="已归档" onClick={openHistory}><Archive size={18}/><span>已归档</span></button>
          <button type="button" title="设置" aria-label="设置" onClick={()=>openSurface('account')}><Settings size={18}/><span>设置</span></button>
          {user.role==='admin'?<button type="button" title="管理" aria-label="管理" onClick={()=>openSurface('admin')}><ShieldCheck size={18}/><span>管理</span></button>:null}
          {user.access?.role==='company_admin'?<button type="button" title="公司管理" aria-label="公司管理" onClick={()=>openSurface('company')}><Users size={18}/><span>公司管理</span></button>:null}
          <button type="button" title="个人账号" aria-label="个人账号" onClick={openProfile}><UserRound size={18}/><span dir="auto">{accountName}</span></button>
</>:<ActionMenu label="更多导航" closeOnAction>
          <button type="button" title="已归档" aria-label="已归档" onClick={openHistory}><Archive size={18}/><span>已归档</span></button>
          {!compactLocalNotice&&<button type="button" aria-expanded={fluidPanels.localOpen} onClick={()=>toggleFluidPanel('local')}><Download size={18}/><span>{localHeading}</span></button>}
          <button type="button" title="设置" aria-label="设置" onClick={()=>openSurface('account')}><Settings size={18}/><span>设置</span></button>
          {user.role==='admin'?<button type="button" title="管理" aria-label="管理" onClick={()=>openSurface('admin')}><ShieldCheck size={18}/><span>管理</span></button>:null}
          {user.access?.role==='company_admin'?<button type="button" title="公司管理" aria-label="公司管理" onClick={()=>openSurface('company')}><Users size={18}/><span>公司管理</span></button>:null}
          <button type="button" title="个人账号" aria-label="个人账号" onClick={openProfile}><UserRound size={18}/><span dir="auto">{accountName}</span></button>
</ActionMenu>}</div>
      </aside>:null}
      <div className={`studio-layout one-background-workspace ${fluidEnabled?'fluid-canvas':''}`} ref={fluidCanvasRef} style={fluidEnabled?fluidStyle:undefined}>
      {fluidEnabled?<div className="fluid-skin"><OneFluidSurface runningEdge={runningEdge} unseenWork={resultCount} activeWork={workingCount} awaitingWork={actionCount} otherActivity={otherActivity} scene={fluidScene} accent={fluidAccent} width={fluidSize.width} height={fluidSize.height} sizing={fluidSizing} activityOpen={fluidPanels.activityOpen} localOpen={fluidPanels.localOpen} sidebarOpen={sidebarOpen} onActivityToggle={()=>toggleFluidPanel('activity')} onLocalToggle={()=>toggleFluidPanel('local')} onSidebarToggle={()=>{focusFluid('main');setSidebarOpen(value=>!value);}} attentionTarget={fluidAttention.target} attentionVersion={fluidAttention.version} onEyeReturn={()=>setFluidAttention(old=>({...old,target:'main'}))} onProgress={paintFluidContent}/></div>:null}
      {fluidEnabled&&!fluidDesktop&&(hasActivity||compactLocalNotice)?<div className="fluid-compact-toggle">
        {hasActivity?<button type="button" data-fluid-trigger="activity" aria-expanded={fluidPanels.activityOpen} onClick={()=>toggleFluidPanel('activity')} aria-label={compactActivityLabel==='动态'?'动态':'动态 · '+compactActivityLabel}>{compactActivityLabel}</button>:null}
        {compactLocalNotice&&<button type="button" data-fluid-trigger="local" aria-expanded={fluidPanels.localOpen} onClick={()=>toggleFluidPanel('local')}>{localHeading}</button>}
      </div>:null}

      <section className="studio-surface" data-background-page={industryPage.open} aria-hidden={industryPage.open||undefined} inert={industryPage.open} ref={taskScroll.scroll} onScroll={taskScroll.onScroll} data-fluid-task-detail={fluidEnabled} data-open={Boolean(active)} aria-label={view === "chat" ? "当前任务" : "工作区内容"} hidden={studioIdle||(preview.enabled&&view==='chat'&&!active)}>
      {fluidEnabled&&active?<div className="fluid-detail-toolbar"><span>对话详情</span><button type="button" aria-label="收起对话详情" onClick={()=>openSurface('chat')}><X size={16}/></button></div>:null}
      {view === "things" ? renderThings()
        : view === "company" && user.access?.role === "company_admin" ? (
        <CompanyPanel api={api}/>
      )
        : view === "admin" && user.role === "admin" ? (
        <AdminPanel actorId={user.id} refreshModels={refresh} onOpenSidebar={() => setHistoryOpen(true)} />
      ) : view === "features" ? (
        renderFeatures()
      ) : view === "avatars" ? (
        <SharingPanel api={api} models={models} draftScope={{userId:user.id,workspaceId:user.access?.workspaceId??user.defaultWorkspaceId}}/>
      ) : view === "account" ? (
        renderAccount()
      ) : (
      preview.enabled && !active ? <section className="workspace-task-overview"><h1>手头的事情</h1><div>{preview.state.tasks.filter(task=>task.messages.length).map(task=><button type="button" key={task.id} onClick={()=>void openLinkedTask(task.id)}><strong>{task.title}</strong><small>{task.status==='running'?'正在处理':task.status==='completed'?'结果好了':task.status==='failed'?'需要看一下':'接着聊'} ↗</small></button>)}</div></section> :
      <section className="studio-task" key={activeId}>
        <header className="studio-task-header">
          <div><div className={`task-current-state ${currentBusy ? "is-active" : ""}`}><span className={`task-indicator ${currentBusy ? "running" : executionTask?.status || "recent"}`} aria-hidden="true" />{currentStatus}</div><h1>{active?.title || "从一个念头开始"}</h1></div>
          <div className="studio-task-controls">
            {preview.enabled&&active?<button type="button" onClick={()=>openSurface('chat')}>回到 ONE <X size={14}/></button>:null}
            {preview.enabled && active ? <button type="button" className="studio-mode-switch task-continue-button" onClick={()=>openSurface('things',active.id)}>继续任务</button> : null}
            {coordinator.enabled&&active?<ActionMenu label="更多任务操作"><button type="button" onClick={()=>{if(confirm('删除此任务并停止尚未完成的云端处理？历史和用量会保留，可恢复；已发生的外部操作不会撤销。'))void removeCoordinatorTask(active.id).then(()=>openSurface('chat')).catch(e=>setError(e.message));}}>删除任务</button></ActionMenu>:null}
            {executionShortcut ? <button type="button" onClick={() => { setSelectedExecutionId(executionShortcut.id); setExpandedExecutionId(executionShortcut.id); setRevealExecutionId(executionShortcut.id); void loadLatestExecution(activeId, executionShortcut.id); }} aria-label="查看本机执行"><Zap size={14} /><span>{currentRunningExecution ? "查看执行进展" : "查看执行结果"}</span></button> : null}
            <button type="button" aria-label={focusedTask ? "还原布局" : "放大当前任务"} aria-pressed={focusedTask} onClick={() => transitionInterface(() => setFocusedTask(value => !value))}>{focusedTask ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
          </div>
        </header>
        <div className="messages">
          <TaskWorkflowProgress key={activeId} workflow={coordinator.details[activeId]?.jobs.at(-1)?.workflow}/>
          {taskPauseNotice(activeId)}
          <TaskAvailableResults results={coordinator.details[activeId]?.jobs.at(-1)?.availableResults}/>
          {(active?.messages ?? []).length ? (
            taskConversationView(active!.messages,coordinator.details[activeId]?.jobs).map((message, index) => (
              <React.Fragment key={`${message.createdAt}-${index}`}>
                <article hidden={replyPending&&message.role==='assistant'&&!message.content.trim()} className={`message ${message.role} ${message.id && message.id === (executionTask?.sourceMessageId || executionSourceMessageId) && activeExecutionMode ? "execution-source" : ""}`}>
                  {message.role==='assistant'?<span className="classic-one-avatar"><OneMessageAvatar/></span>:null}
                  <div className="bubble">
                    <div className="studio-message-author">{message.originalContent ? 'ONE 交给这个任务的要求' : message.role === "assistant" ? "ONE" : "你"}</div>
                    {remainingResultAttachments(message.attachments,message.role==='assistant'?message.imageUrl:undefined).length ? <AttachmentList attachments={remainingResultAttachments(message.attachments,message.role==='assistant'?message.imageUrl:undefined)} /> : null}
                    {message.role === "assistant" ? (
                      <>
                        <div className="markdown-body">
                          <MessageMarkdown receiptId={message.id}>{message.content}</MessageMarkdown>
                        </div>
                        {message.finishReason === "length" ? <div className="message-completion-notice" role="status"><span>本次回答达到长度上限，尚未写完。</span>{index === active!.messages.length - 1 && !composeNew ? <button type="button" disabled={activeLoading || executionBusy} onClick={() => { if (uploadingAttachments || currentDraftRef.current.attachments.length || currentDraftRef.current.content.trim() || selectedFeaturesRef.current.length) { setError('请先发送或移走输入框里的草稿、附件和所选功能，再继续生成。'); return; } if (confirm("继续生成会产生新的额度消耗，是否继续？")) void sendMessage("请接着上一条未完成的回答继续，从中断处接上，不要重复前文。"); }}>继续生成</button> : null}</div> : message.finishReason === "filtered" ? <p className="message-completion-notice" role="status">模型服务未完整返回这次回答，请调整问题后再试。</p> : null}
                        {message.imageUrl ? <div className="task-image-result">{!hasInlineImage(message.content,message.imageUrl) ? <ImagePreview src={message.imageUrl} alt="ONE 生成的图片"/> : null}<a className="one-task-result-link" href={message.imageUrl} download>保存图片 ↗</a></div> : null}
                        <MessageSources message={message} />
                        {!demo.enabled && message.id && active && !active.id.startsWith("tmp_") ? <BetaFeedbackControls key={message.id} messageId={message.id} requestId={message.requestId}
                          leading={<button type="button" title="复制回答" onClick={() => copyMarkdown(message.content)}><Copy size={14}/>复制</button>}
                          moreActions={!message.imageUrl&&!/!\[[^\]]*\]\(/.test(message.content) ? <button type="button" className="execution-trigger" title={!localDevice.canRequestExecution ? localDeviceDescription : executionBusy ? "本机正在工作，完成后可执行下一件" : "把这条回答交给本机执行"} disabled={!localDevice.canRequestExecution || preparingExecution || executionBusy || activeLoading} onClick={() => executeFromMessage(message)}><Zap size={14}/>交给本机执行</button> : undefined}
                          onSave={async input => (await api<{ feedback: import("./Onboarding").OwnBetaFeedback }>("/api/me/feedback", { method: "POST", body: JSON.stringify(input) })).feedback} /> : <div className="message-result-toolbar"><button type="button" onClick={() => copyMarkdown(message.content)}><Copy size={14}/>复制</button></div>}
                      </>
                    ) : (
                      <>
                        <pre>{message.content}</pre>
                        {message.originalContent ? <details className="task-original-message"><summary>查看你的原话</summary><p>{message.originalContent}</p></details> : null}
                        {preview.enabled && preview.state.tasks.find(task=>task.id===activeId)?.messages.find(item=>item.id===message.id)?.status==='queued' ? <small>{coordinator.snapshot?.tasks.find(t=>t.id===activeId)?.paused?'已保存 · 任务暂停，请确认继续处理':'已收到 · 等待处理'}</small> : null}
                      </>
                    )}
                    {message.role!=='assistant'&&message.imageUrl&&!hasInlineImage(message.content,message.imageUrl)?<ImagePreview src={message.imageUrl}/>:null}
                    <small className="message-time">{dateTime(message.createdAt)}</small>
                  </div>
                </article>
              </React.Fragment>
            ))
          ) : <div className="studio-empty">{activeLoading ? "正在打开…" : failedTaskIds.has(activeId) ? "发送失败，草稿已保留。" : "发一条消息。"}</div>}
          {replyPending?<ResponseProgress key={`waiting:${activeId}:${latestTurnStart}`}/>:null}
          {activePreparing || executionTask ? <ExecutionDisclosure key={executionTask?.id || "preparing"} task={executionTask} stale={taskStatusUnavailable} readNotice={localFeedback(executionTask)} events={executionEvents} preparing={activePreparing} expanded={Boolean(executionTask && expandedExecutionId === executionTask.id)} onToggle={() => setExpandedExecutionId(expandedExecutionId === executionTask?.id ? "" : executionTask?.id || "")} onStop={() => cancelExecution(activePreparing?null:executionTask)} onContinue={()=>void sendExecutionMessage(executionResumeInstruction,executionTask,true)} awaitingInput={Boolean(executionAppearance.waiting&&executionAppearance.waiting.id===executionTask?.id&&executionAppearance.waiting.round===(executionTask?.reportRound??0))} onEndWait={()=>{if(executionTask)executionAppearance.endWait(executionTask);}} actorRole={user.role} onReconciled={rememberReconciledExecution} localReadiness={localDevice.status==='confirmed'?localDevice.value:undefined} continuationDisabled={preparingExecution||executionBusy||!localDevice.canRequestExecution||!!executionIssue} onCheck={()=>{if(executionTask)void loadLatestExecution(executionTask.conversationId,executionTask.id,true);}} /> : null}
        </div>
      </section>
      )}
      </section>

      {fluidEnabled&&projects.enabled&&<section hidden={!projectVisible||industryPage.open} className="project-pages" {...(chatVisible && dropTarget ? drop.handlers : {})}>
        <ProjectPages space={projects} home={goHome} thread={projectVisible&&projects.selected?renderThings(true):null}/>
      </section>}
      {fluidEnabled&&projects.enabled&&<ProjectControls space={projects}/>}
      <aside {...(chatVisible && !projectVisible && !(curiousVisible && curiousActive) ? drop.handlers : {})} style={projectVisible?{display:'none'}:undefined} data-project-home={projectHome} className={`studio-assistant ${activityExpanded ? "activity-is-open" : ""}`} data-background-page={industryPage.open} aria-hidden={industryPage.open||projectVisible||undefined} inert={industryPage.open||projectVisible} aria-label="ONE 指挥台" onPointerDownCapture={()=>{if(fluidEnabled)focusFluid('main');}} onFocusCapture={()=>{if(fluidEnabled)focusFluid('main');}}>
        {!fluidEnabled?renderAttentionInbox():null}
        {curiousVisible||view==='chat'&&workLayer!=='guide'&&!guideEffectPreview&&(!fluidEnabled||!fluidHasDialogue)&&profileLoaded&&!storyHidden&&storyOpen?renderStory():null}
        {!fluidEnabled?renderGuideDelivery():null}
        {projectHome?<ProjectHome space={projects} name={profile.displayName}/>:!fluidEnabled||!fluidHasDialogue?<div className="studio-presence">
          {!fluidEnabled||!fluidDesktop?<OneHeroEye mood={heroMood} label={view==='features'?'收起功能，回到 ONE':'打开功能'} onActivate={()=>openSurface(view==='features'?'chat':'features')}/>:null}
          <div className="studio-presence-copy"><span className="studio-eyebrow">ONE IS WITH YOU</span>
          <h2>{activeAgent?.name || (studioIdle ? `${profile.displayName ? `${profile.displayName}，` : ""}${greeting}` : "我在。")}</h2></div>
          {demo.enabled?<ResultSignal tasks={lampTasks} busy={Boolean(content.trim()||preview.state.pending||view==='things')} ambient={view==='chat'&&!active} onOpen={id=>void openLinkedTask(id)} onDismiss={closeResultLamp}/>:null}
        </div>:null}

{!projectHome&&!curiousVisible&&preview.enabled&&preview.state.dialogue.length>0?renderMainConversation():null}
        {coordinator.removedTask?<p role="status">任务已删除，历史保留。<button type="button" onClick={()=>void coordinator.restoreTask().then(()=>refresh()).catch(e=>setError(e.message))}>恢复任务（不会自动重跑）</button></p>:null}
{!fluidEnabled ? coordinator.enabled && view==='chat' ? <TaskTransferRail tasks={uniqueTransfers} busy={Boolean(isComposing || coordinator.state.pending)} departureAnchor={()=>document.querySelector<HTMLElement>('[data-task-dispatch-anchor]') || document.querySelector<HTMLElement>('.studio-presence')} returnAnchor={()=>document.querySelector<HTMLElement>('[data-task-return-anchor]') || document.querySelector<HTMLElement>('.coordinator-message.assistant:last-of-type')} recentReportedReceiptIds={coordinator.snapshot?.recentReportedReceiptIds} onReadAll={readAllTaskMessages} onOpenAll={openHistory} onDismiss={dismissTaskReminder} onShelveAll={shelveAllReminders} shelving={coordinator.shelving} onOpen={id=>void openLinkedTask(id)} onStop={async task=>{const local=executionTasks.find(t=>t.id===task.id&&isExecutionRunning(t));if(local)await cancelExecution(local);else await coordinator.stopTask(task.taskId);}} onReport={ids=>coordinator.report(ids)} /> : null : null}

        {!preview.enabled && (otherRows.length > 0 || unreadNotices.length > 0 || taskStatusUnavailable) ? <section className="studio-activity attention-activity" aria-label="提醒">
          {otherRows.length > 0 || unreadNotices.length > 0 ? <button className="attention-activity-toggle" type="button" aria-expanded={activityExpanded} aria-controls="attention-task-list" onClick={() => setActivityExpanded(value => !value)}>
            <span>{activeOthers.length ? <><span className="task-indicator running" aria-hidden="true" />另外 {activeOthers.length} 件正在进行</> : unreadNotices.length ? "有新的结果" : "其他事情"}</span>
            <span>{unreadNotices.length > 0 ? <b className="attention-unread-count">{unreadNotices.length} 条更新</b> : <small>{otherRows.length}</small>}<ChevronDown size={14} /></span>
          </button> : null}
          <div id="attention-task-list" className="attention-task-list" hidden={!activityExpanded || otherRows.length === 0}>
            {unreadNotices.length ? <TaskReadAllButton count={unreadNotices.length} onReadAll={readAllTaskMessages}/> : null}
            {activeOthers.length > 0 ? <section><h3>进行中</h3>{activeOthers.map(renderActivityRow)}</section> : null}
            {settledOthers.length > 0 ? <section><h3>{settledOthers.some(row => row.unread) ? "结果与最近" : "最近"}</h3>{settledOthers.slice(0, 5).map(renderActivityRow)}</section> : null}
            {otherRows.length === 0 ? <p className="attention-empty">当前没有其他事情。</p> : null}
            <button className="attention-all-tasks" type="button" onClick={() => setHistoryOpen(true)}>查看全部记录 <ArrowUpRight size={12} /></button>
          </div>
          {readNotice}
        </section> : null}

        {coordinator.enabled&&coordinator.reminderReceipt?<div className="attention-receipt-slot one-reminder-slot">
          <ReminderResult receipt={coordinator.reminderReceipt} onHistory={openHistory} onClose={()=>coordinator.setReminderReceipt(null)}/>
        </div>:null}
        <div className="attention-receipt-slot" aria-live="polite" aria-atomic="true">
          {visibleReceipt ? <div className={`attention-receipt ${visibleReceipt.outcome}`} key={visibleReceipt.id}>
            {visibleReceipt.outcome === "failed" ? <span aria-hidden="true">!</span> : visibleReceipt.outcome === "cancelled" ? <Square size={10} aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}<button type="button" onClick={() => openReceipt(visibleReceipt)} title={visibleReceipt.title}><span>{visibleReceipt.outcome === "reply" ? "回复已返回" : visibleReceipt.outcome === "completed" ? "已完成 · 查看结果" : visibleReceipt.outcome === "failed" ? "未完成 · 查看原因" : "已停止"}</span><strong>{visibleReceipt.title}</strong></button>
            <button type="button" aria-label="收起这条提醒" onClick={() => acknowledgeConversation(visibleReceipt.conversationId)}><X size={12} /></button>
          </div> : null}
        </div>

        {draftFilesOpen && <DraftFiles key={user.id+':'+restoreContext.workspaceId} request={api}
          inDraft={draftContaining} onAdd={addDraftFile} onClose={closeDraftFiles}
          onSpace={available=>setBlockedUpload(old=>old&&({...old,available}))}
          retryUpload={canResumeUpload?resumeUpload:undefined}/>}
        <form className="composer studio-composer" hidden={curiousVisible&&curiousActive} data-feature-armed={preview.enabled&&featureForNext.length>0} onSubmit={send} onFocusCapture={()=>setComposerFocused(true)} onBlurCapture={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setComposerFocused(false);}} onKeyDown={event=>{if(event.key==='Escape'&&event.target!==featurePicker.input.current&&!featurePicker.isOpen&&!isComposing){setComposerSuggestionDismiss(value=>value+1);featurePicker.input.current?.focus({preventScroll:true});}}}>
          {!projectVisible && dropHint}
          {!models.length ? <div className="chat-error"><span>模型未就绪，请联系管理员。</span><button type="button" onClick={() => void refresh()}>重试</button></div> : null}
          {pendingRequests.length ? <details className="one-pending-answers"><summary>有 {pendingRequests.length} 条消息待确认 · 查看原结果，不重复扣费</summary>{pendingRequests.map(item => <button type="button" key={item.operationId} onClick={() => void recoverAnswer(item.operationId)}>查看 {dateTime(item.createdAt)} 的结果</button>)}</details> : null}
          {preview.enabled ? <div className={`studio-compose-context ${preview.state.boundTask?'is-bound':''}`}><span>{preview.state.boundTask ? `补充给 ${preview.state.tasks.find(task=>task.id===preview.state.boundTask)?.title || followUps.find(item=>item.taskId===preview.state.boundTask)?.title || '当前任务'}` : '与 ONE 对话'}</span>{preview.state.boundTask ? <button type="button" onClick={()=>preview.dispatch({type:'bind',taskId:null})}>取消关联 <X size={12}/></button> : null}</div> : !studioIdle ? <div className="studio-compose-context">
            <span title={composerTarget}>{composeMode === "execution" ? "继续执行" : composeNew || !active ? "新事情" : "继续聊"}{active && !composeNew ? ` · ${active.title}` : ""}</span>
            {active && composeNew ? <button type="button" onClick={() => { switchDraft(active.id); setComposeNew(false); }}>回到这件事</button> : active ? <button type="button" onClick={beginNewTask}><Plus size={12} />新事情</button> : null}
          </div> : null}
          {notice ? <div className="notice">{notice}</div> : null}
          {coordinator.connectionNotice ? <div className="notice" role="status">{coordinator.connectionNotice}</div> : null}
          {error ? (
            <div className="chat-error" role="status">
              <span>{error}</span>
              {failedMessage ? (
                <button type="button" onClick={retryFailedMessage} disabled={activeLoading}>
                  <RotateCcw size={14} />
                  重试
                </button>
              ) : null}
            </div>
          ) : null}
          {blockedUpload?<div className="draft-files-followup" role="status">
            <span>{canResumeUpload?'已有足够空间。':'附件空间不足。'}{blockedUpload.files.length===1?'「'+blockedUpload.files[0].name+'」':blockedUpload.files.length+' 份文件'}待上传</span>
            <button type="button" onClick={canResumeUpload?resumeUpload:()=>setDraftFilesOpen(true)}>{canResumeUpload?'继续上传':'查看未发送文件'}</button>
            <button type="button" aria-label="取消待上传文件" onClick={()=>setBlockedUpload(undefined)}><X size={14}/></button>
          </div>:removedFromDraft?<div className="draft-files-followup" role="status">
            <span>已移出草稿，文件仍保留。</span>
            <button type="button" onClick={()=>setDraftFilesOpen(true)}>查看未发送文件</button>
            <button type="button" aria-label="知道了" onClick={()=>setRemovedFromDraft(false)}><X size={14}/></button>
          </div>:null}
          {pendingAttachments.length ? (
            <div className="composer-attachments">
              <AttachmentList attachments={pendingAttachments} removable onRemove={removePendingAttachment} onRetry={retryAttachment} />
            </div>
          ) : null}
          {preview.enabled && composeMode==="chat" ? featurePicker.panel : null}
          <ComposerFeatureSuggestions api={api} scopeKey={`${user.id}:${user.access?.workspaceId??user.defaultWorkspaceId}`} text={content} cursor={composerCursor} enabled={preview.enabled&&composeMode==='chat'} focused={!industryPage.open&&composerFocused&&view==='chat'&&!workLayer} composing={isComposing} pickerOpen={featurePicker.isOpen} dismissVersion={composerSuggestionDismiss} selected={featureForNext.map(feature=>feature.id)} onChoose={(feature,source)=>{chooseFeature(feature,source);featurePicker.input.current?.focus({preventScroll:true});}} onDismiss={()=>featurePicker.input.current?.focus({preventScroll:true})}/>
          <div className="composer-energy-shell" data-armed={preview.enabled&&featureForNext.length>0}>
            {preview.enabled?<FeatureArmedRim armed={featureForNext.length>0}/>:null}
            {featureForNext.length>0?<div className="selected-feature-list" aria-label="下次回复将使用的 Skills"><small>下一条使用 Skills：</small>{featureForNext.map(feature=><button key={feature.id} type="button" className="selected-feature-chip" aria-label={`取消 Skill：${feature.name}`} onClick={()=>chooseFeature(feature)}><Sparkles size={13}/><span>{feature.name}</span><X size={12}/></button>)}</div>:null}
          {coordinator.enabled&&composeMode==='chat'&&currentModel?.kind!=='image'&&!(composeNew&&draftAgentId)&&coordinatorInputHint(content)?<small id="one-studio-input-length" className="hint" role={coordinatorInputFeedback(content)?'status':undefined}>{coordinatorInputHint(content)}</small>:null}
          <div className="composer-row">
            <textarea
              id="one-studio-input"
              ref={featurePicker.input}
              aria-controls={featurePicker.isOpen?featurePicker.listId:undefined}
              aria-expanded={featurePicker.isOpen}
              aria-activedescendant={featurePicker.activeOption}
              aria-label="给 ONE 发消息"
              aria-describedby={coordinator.enabled&&composeMode==='chat'&&currentModel?.kind!=='image'&&!(composeNew&&draftAgentId)&&coordinatorInputHint(content)?'one-studio-input-length':undefined}
              aria-invalid={coordinator.enabled&&composeMode==='chat'&&currentModel?.kind!=='image'&&!(composeNew&&draftAgentId)&&Boolean(coordinatorInputFeedback(content))||undefined}
              value={content}
              onChange={(event) => {setContent(event.target.value);setComposerCursor(event.target.selectionStart);if(preview.enabled&&composeMode==="chat")featurePicker.update(event.target.value,event.target.selectionStart);}}
              onSelect={event=>setComposerCursor(event.currentTarget.selectionStart)}
              onCompositionStart={() => setIsComposing(true)}
              onCompositionEnd={() => setIsComposing(false)}
              onKeyDown={handleComposerKeyDown}
              onPaste={handleComposerPaste}
              placeholder={composeMode === "execution" ? "补充要求" : currentModel?.kind === "image" ? "描述你想怎么改" : "告诉我，你想做什么"}
              rows={1}
            />
            <button id="one-studio-send" className="primary send" type="submit" aria-label={composeMode === "execution" ? "发送并继续执行" : "发送消息"} title={targetLoading ? (preview.enabled ? "ONE 正在回复，可以先编辑下一条" : "正在回复，可以另开一段对话") : "发送消息"} disabled={uploadingAttachments || pendingAttachments.some(a => a.status && a.status !== "ready") || (composeMode === "execution" ? !localDevice.canRequestExecution || preparingExecution || executionBusy || !content.trim() || pendingAttachments.length > 0 : !activeModelId || targetLoading || (!content.trim() && !pendingAttachments.length))}>
              {composeMode === "execution" ? <Zap size={18} /> : <ArrowUp size={19} />}
            </button>
            {!(projects.enabled&&coordinator.enabled&&!coordinator.state.boundTask&&composeMode==='chat'&&!demo.enabled&&currentModel?.kind==='chat'&&outputDestination==='chat'&&!(composeNew&&draftAgentId))&&(composeMode==='chat' && !demo.enabled && outputDestination !== 'notion' && currentModel?.kind==='chat' ? <button type="button" className="composer-execute" aria-label={localDevice.canRequestExecution?'发送并执行本机任务':'准备文件工具'} title={blockedUpload?'请先继续或取消待上传文件':!localDevice.canRequestExecution?'查看本机准备情况':'让 ONE 在这台电脑上处理'} disabled={(!content.trim()&&localDevice.canRequestExecution)||targetLoading||!!blockedUpload||uploadingAttachments||pendingAttachments.some(file=>file.status!=='ready')||pendingAttachments.length>0&&!coordinator.enabled||preparingExecution||executionBusy} onClick={()=>{if(!localDevice.canRequestExecution){prepareOnThisComputer();return;}setShowPreparation(false);void executeDraft(content,coordinator.enabled?undefined:targetConversation?.id);}}><Zap size={16}/><span>本机执行</span></button> : null)}
          </div>
          </div>
          {projects.enabled&&coordinator.enabled&&composeMode==='chat'&&!demo.enabled&&!coordinator.state.boundTask&&currentModel?.kind==='chat'&&!(composeNew&&draftAgentId)?
          <div className="studio-compose-tools one-home-tools">
            <ComposerAdd onFiles={canAttach&&capabilities.attachments.enabled?files=>void uploadAttachments(files):undefined}
              uploading={uploadingAttachments} accept={attachmentAccept} onSkills={preview.enabled?featurePicker.open:undefined}>
              <DraftFilesButton open={()=>setDraftFilesOpen(true)}/>
              {outputDestination==='chat'&&<DocumentDestinationPicker menuItem hideLocal api={api} value={outputDestination} onChange={setOutputDestination} localDisabled onSettings={()=>openSurface('knowledge')}/>}
              {!projectHome&&projects.index.main?.latestMessageId&&!preview.state.pending&&<button type="button" onClick={()=>projects.startMove(projects.index.main!.id)}><FolderInput size={16}/>把当前话题加入项目</button>}
              {!preview.state.pending&&renderTopicControl(true)}
            </ComposerAdd>
            {!draftModelOverride&&<QuickModelPicker value={modelState} onSelect={modelPreference.select} onCheck={modelPreference.check}/>}
            {outputDestination!=='chat'&&<DocumentDestinationPicker api={api} value={outputDestination} onChange={setOutputDestination}
              localDisabled={!localDevice.canRequestExecution||executionBusy||preparingExecution} onSettings={()=>openSurface('knowledge')} onLocalSettings={openLocalSettings}/>}
            {outputDestination==='chat'&&!featureForNext.length&&!pendingAttachments.length&&!blockedUpload&&
              <button type="button" className="home-project-start" aria-label="在项目中开始" title="带着输入框的文字开始项目对话" disabled={uploadingAttachments||projects.busy}
                onClick={()=>projects.edit({kind:'work',draft:content.trim()})}><FolderInput size={15}/>去项目</button>}
          </div>:
          <div className="studio-compose-tools">
            <div className="studio-compose-tools-left">{preview.enabled && composeMode==="chat"?<button type="button" className="composer-add-feature" aria-label="添加下一条使用的 Skills" aria-expanded={featurePicker.isOpen} onClick={featurePicker.open}><Plus size={16}/><span>Skills</span></button>:null}
            {canAttach && capabilities.attachments.enabled && composeMode === "chat" ? <label className="studio-attach" title="选择文件或图片，或拖入当前对话"><Paperclip size={15} /><span>{uploadingAttachments ? "上传中" : "附件"}</span><input aria-label="添加附件" type="file" multiple accept={attachmentAccept} disabled={uploadingAttachments} onChange={event => { void uploadAttachments(event.target.files); event.target.value = ""; }} /></label> : <span />}
            {!demo.enabled&&composeMode==='chat'&&<DraftFilesButton open={()=>setDraftFilesOpen(true)}/>}</div>
            {!demo.enabled&&composeMode==='chat'&&coordinator.enabled&&!draftModelOverride&&currentModel?.kind!=='image'&&!(composeNew&&draftAgentId)&&
              <QuickModelPicker value={modelState} onSelect={modelPreference.select} onCheck={modelPreference.check}/>}
            {!demo.enabled && composeMode === 'chat' && currentModel?.kind === 'chat' ? <DocumentDestinationPicker hideLocal={projects.enabled&&coordinator.enabled&&!coordinator.state.boundTask&&outputDestination!=='local'} api={api} value={outputDestination} onChange={setOutputDestination} localDisabled={!localDevice.canRequestExecution || executionBusy || preparingExecution} localDisabledHint={preparingExecution?'正在准备文件工具，请稍候':executionBusy?'本机任务结束后可保存':!localDevice.canRequestExecution?localDeviceDescription:undefined} onLocalSettings={()=>{setAccountSection('device');openSurface('account');}} onSettings={() => openSurface('knowledge')} /> : null}
            {projects.enabled&&!projectHome&&projects.index.main?.latestMessageId&&!preview.state.pending&&<button type="button" className="project-topic-join" onClick={()=>projects.startMove(projects.index.main!.id)}><FolderInput size={15}/>加入项目</button>}
            {composeMode==='chat'&&currentModel?.kind==='chat'&&!coordinator.state.boundTask&&!preview.state.pending?renderTopicControl():null}
            <span className="studio-keyboard-hint">Enter 发送 · ⇧ Enter 换行</span>
          </div>}
          {showPreparation&&!fluidEnabled?renderDraftPreparation():null}
          <div className="studio-composer-status">
            {!fluidEnabled && active && !composeNew && executionTask && !isExecutionRunning(executionTask) ? <button type="button" className="studio-mode-switch" onClick={() => setComposeMode(mode => mode === "chat" ? "execution" : "chat")}>{composeMode === "execution" ? "切回对话" : "切换到执行"}</button> : executionBusy && composeMode === "chat" ? <p className="studio-context-hint">本机任务仍在执行。</p> : null}
          </div>
        </form>
          {!projectHome&&studioIdle&&!curiousActive ? (
            <div className="studio-suggestions">
              <span>试试这些</span>
              <button type="button" onClick={() => setContent(demo.enabled ? "UI 保留独立输入框，其他事情先收起来" : "帮我回想最近反复提到的重要想法")}><span>{demo.enabled ? '接着上次的 UI 想一想' : '我最近在反复想什么？'}</span><i aria-hidden="true">↗</i></button>
              <button type="button" onClick={() => setContent(demo.enabled ? "明天去露营，先准备个安排" : "结合我的知识，把现在最重要的事情整理成一个行动方案")}><span>{demo.enabled ? '明天去露营，准备一下' : '把一个想法变成行动'}</span><i aria-hidden="true">↗</i></button>
              <button type="button" onClick={() => setContent(demo.enabled ? "UI 先记着这个想法，不要执行" : "从我的个人知识中，找出现在最值得重新关注的内容")}><span>{demo.enabled ? '有个想法，先帮我记着' : '找找被我忘掉的好东西'}</span><i aria-hidden="true">↗</i></button>
            </div>
          ) : null}
        <footer className="studio-assistant-footer"><span className={`connection-dot ${[knowledgeConnection, notionConnection, yinxiangConnection, flowusConnection, flomoConnection, imaConnection].some(item => item.status === "connected") ? "connected" : "disconnected"}`} /><button type="button" onClick={() => openSurface("knowledge")}>{[knowledgeConnection, notionConnection, yinxiangConnection, flowusConnection, flomoConnection, imaConnection].some(item => item.status === "connected") ? "知识已连接" : "连接知识"}</button></footer>
      </aside>

      {fluidEnabled?<>
        <section className="fluid-activity-panel" data-open={fluidPanels.activityOpen} aria-label="动态" aria-hidden={!fluidPanels.activityOpen} inert={!fluidPanels.activityOpen} {...fluidInteraction('activity')}>
          <header className="fluid-panel-heading"><h2>动态</h2><button type="button" aria-label="收起动态" onClick={()=>toggleFluidPanel('activity')}><X size={15}/></button></header>
          <div className="fluid-panel-content" data-fluid-panel-content="activity">
          <WorkActivity rows={activityRowsByChat} onOpen={openWorkActivity} onDismiss={dismissActivity}/>
          {renderAttentionInbox()}{renderGuideDelivery()}
          {featureRunIssue?<p className="fluid-queue-note" role="status">{featureRunIssue}</p>:null}
          {!hasActivity?<div className="fluid-panel-empty"><p>其他对话暂时没有新动态</p></div>:null}
                  </div>
        </section>
        <section className="fluid-local-panel" data-open={fluidPanels.localOpen} aria-label={localHeading} aria-hidden={!fluidPanels.localOpen} inert={!fluidPanels.localOpen} {...fluidInteraction('local')}>
          <header className="fluid-panel-heading"><h2>{localHeading}</h2><button type="button" aria-label={'收起'+localHeading} onClick={()=>toggleFluidPanel('local')}><X size={15}/></button></header>
          <div className="fluid-panel-content" data-fluid-panel-content="local">
          <div className="fluid-runtime-notices">{renderRuntimeNotices()}</div>
          {showPreparation&&!executionBusy&&!preparingExecution&&!awaitingExecutionOperationId?renderDraftPreparation():
            fluidLocalTask&&localProgress&&!preparingLocal&&!taskStatusUnavailable?
            <LocalProgressDetail key={localProgress.key} task={fluidLocalTask} progress={localProgress} label={progressLabel}
              stopping={stoppedExecutionIdsRef.current.has(fluidLocalTask.id)}
              onStop={()=>void cancelExecution(fluidLocalTask)}
              onFolder={showProjectFolder?()=>{if(!fluidDesktop)toggleFluidPanel('local');openLocalSettings()}:undefined}
              onOpen={!fluidDesktop||fluidLocalTask.conversationId!==viewingProject?()=>{
                if(projects.enabled&&progressChat?.folderId){projects.open(progressChat.id);setSelectedExecutionId(fluidLocalTask.id);}
                else void openLinkedTask(fluidLocalTask.conversationId,fluidLocalTask.id);
                if(!fluidDesktop)toggleFluidPanel('local');
              }:undefined}/>:
            <div className="fluid-panel-empty local-task-empty">
              {preparingLocal?<><p role="status">正在连接这台电脑…</p>
                <button type="button" onClick={()=>void cancelExecution(null)}>停止准备</button></>:
                taskStatusUnavailable?<><p role="status">暂时查不到进度。请先重新检查，别重复发送。</p><button type="button" onClick={()=>void refreshExecutionTasks()}>重新检查</button></>:
                <p role="status">ONE 开始处理电脑里的文件后，进展会显示在这里。</p>}
              <div className="local-task-empty-actions">
                {showProjectFolder||!projectVisible?<button type="button" className="local-task-settings" onClick={()=>{
                  if(!fluidDesktop)toggleFluidPanel('local');
                  openLocalSettings();
                }}>{showProjectFolder?'项目文件夹':'电脑设置'} <ArrowUpRight size={12}/></button>:null}
              </div>
            </div>}
                  </div>
        </section>
      </>:null}
      {demo.enabled ? <details className="workspace-preview-debug"><summary>本地调试</summary><p>规则分流 / 合成结果，不调用 AI。自动分流示例：UI、露营；其他内容可手动指定。</p><label>任务等待（秒）<input type="number" min="1" max="120" value={preview.state.workerMs/1000} onChange={event=>preview.dispatch({type:'settings',workerMs:Math.max(1,Math.min(120,Number(event.target.value)||1))*1000})}/></label><label><input type="checkbox" checked={preview.state.manual} onChange={event=>preview.dispatch({type:'settings',manual:event.target.checked})}/>手动结束任务</label>{preview.state.tasks.map(task=><div key={task.id}><button type="button" onClick={()=>void openLinkedTask(task.id)}>{task.title}</button><span>{task.status} · 排队 {task.queue.length}</span><button type="button" disabled={task.status!=='running'} onClick={()=>preview.dispatch({type:'finish',taskId:task.id,round:task.round,now:Date.now()})}>模拟完成</button></div>)}</details> : null}
      {industryVisited?<section className="industry-page-shell" aria-label="行业工作台页面" ref={industryPageShellRef} tabIndex={-1} hidden={!industryPage.open} inert={!industryPage.open} style={!industryPage.open?{display:'none'}:undefined}>{renderIndustryWorkspaces()}</section>:null}
      </div>
      {preview.enabled?<>
        {visitedLayers.includes('features')||workLayer==='features'?<FluidWorkLayer title="Skills" open={!industryPage.open&&workLayer==='features'} className="fluid-work-layer-features" onClose={dismissWorkLayer}>{renderFeatures()}</FluidWorkLayer>:null}
        {visitedLayers.includes('avatars')||workLayer==='avatars'?<FluidWorkLayer title="分身" open={!industryPage.open&&workLayer==='avatars'} className="fluid-work-layer-avatars" onClose={dismissWorkLayer}><SharingPanel api={api} models={models} draftScope={{userId:user.id,workspaceId:user.access?.workspaceId??user.defaultWorkspaceId}}/></FluidWorkLayer>:null}
        {visitedLayers.includes('account')||workLayer==='account'?<FluidWorkLayer title="设置" open={!industryPage.open&&workLayer==='account'} className="fluid-work-layer-account" onClose={dismissWorkLayer}>{renderAccount()}</FluidWorkLayer>:null}
        {workLayer==='things'?<FluidWorkLayer title="对话" open={!industryPage.open} className="fluid-work-layer-things" onClose={dismissWorkLayer}>{renderThings()}</FluidWorkLayer>:null}
        {workLayer==='history'?<FluidWorkLayer title={showArchived?'已归档记录':'历史对话'} open={!industryPage.open} className="fluid-work-layer-history" onClose={dismissWorkLayer}>{renderHistory()}</FluidWorkLayer>:null}
        {workLayer==='admin'&&user.role==='admin'?<FluidWorkLayer title="管理" open={!industryPage.open} initialMaximized onClose={dismissWorkLayer}><AdminPanel actorId={user.id} refreshModels={refresh} onOpenSidebar={findConversation}/></FluidWorkLayer>:null}
        {workLayer==='company'&&user.access?.role==='company_admin'?<FluidWorkLayer title="公司管理" open={!industryPage.open} initialMaximized onClose={dismissWorkLayer}><CompanyPanel api={api}/></FluidWorkLayer>:null}
        {workLayer==='guide'?<FluidWorkLayer title="重新认识 ONE" open={!industryPage.open} className="fluid-work-layer-guide" onClose={dismissStory}>{renderStory()}</FluidWorkLayer>:null}
        {featureRuns.filter(run=>run.status==='pending').map(run=><FeatureRunMonitor key={run.operationId} api={api} operationId={run.operationId} enabled={viewedFeatureOperation!==run.operationId} onStatus={updateFeatureRun} onUnavailable={setFeatureRunIssue}/>) }
      </>:null}
      {preview.enabled?<FeatureHandoff transfer={featureTransfer} target={()=>document.querySelector<HTMLElement>('.studio-composer .composer-energy-shell')}  onComplete={()=>setFeatureTransfer(current=>current?.id===featureTransfer?.id?null:current)}/>:null}
    </main>
    </IndustryExamples>
    </PersonalMethods></>
  );
}

function AgentCard({
  agent,
  official,
  canEdit,
  onStartChat,
  onCopyLink,
  onEdit,
  onDelete
  , onFavorite
}: {
  agent: Agent;
  official?: boolean;
  canEdit: boolean;
  onStartChat: (agent: Agent) => void;
  onCopyLink: (agent: Agent) => void;
  onEdit: (agent: Agent) => void;
  onDelete: (agent: Agent) => void;
  onFavorite: (agent: Agent) => void;
}) {
  return (
    <article className={`agent-card ${official ? "official" : ""}`}>
      <div className="agent-card-top">
        <span className="agent-mark" style={{ background: agent.color }}>{agent.avatar || "🤖"}</span>
        <div>
          <h3>{agent.name}</h3>
          <small>{official ? "官方发布" : agent.published ? "已发布链接" : "仅自己可见"} · {agent.authorName}</small>
        </div>
      </div>
      <p className="agent-description">{agent.description}</p>
      <div className="agent-capabilities">
        {agent.allowFileUpload ? <span><Paperclip size={12} />文件</span> : null}
        {agent.allowImageInput ? <span><Image size={12} />图片</span> : null}
        {agent.allowWebSearch ? <span><Globe2 size={12} />联网</span> : null}
      </div>
      <div className="agent-card-actions">
        <button className="agent-action primary-action" onClick={() => onStartChat(agent)}><Send size={14} />使用</button>
        {agent.published ? <button className="agent-action" onClick={() => onCopyLink(agent)}><Copy size={14} />复制链接</button> : null}
        {canEdit ? <button className="agent-icon-action" title="编辑" onClick={() => onEdit(agent)}><Edit3 size={14} /></button> : null}
        {canEdit ? <button className="agent-icon-action danger-icon-action" title="删除" onClick={() => onDelete(agent)}><Trash2 size={14} /></button> : null}
        <button className={`agent-icon-action favorite-action ${agent.favorited ? "active" : ""}`} title={agent.favorited ? "取消收藏" : "收藏"} onClick={() => onFavorite(agent)}><Star size={14} fill={agent.favorited ? "currentColor" : "none"} /></button>
      </div>
      <div className="agent-stats"><span><Star size={12} />{agent.favoriteCount}</span><span><MessageSquare size={12} />{agent.useCount} 次使用</span></div>
    </article>
  );
}

function AgentsPage({
  user,
  agents,
  reload,
  onStartChat,
  onEdit,
  onOpenSidebar
}: {
  user: User;
  agents: Agent[];
  reload: () => Promise<void>;
  onStartChat: (agent: Agent) => void;
  onEdit: (id: string | "new") => void;
  onOpenSidebar: () => void;
}) {
  const api = useContext(PrivateApiContext);
  const [query, setQuery] = useState("");
  const [activeGroup, setActiveGroup] = useState("全部");
  const [notice, setNotice] = useState("");
  const groups = ["全部", "收藏", ...Array.from(new Set(agents.map((agent) => agent.group || "未分组")))];
  const filteredAgents = agents.filter((agent) => {
    const matchesGroup = activeGroup === "全部" || (activeGroup === "收藏" ? agent.favorited : (agent.group || "未分组") === activeGroup);
    const needle = query.trim().toLowerCase();
    return matchesGroup && (!needle || `${agent.name} ${agent.description} ${agent.group}`.toLowerCase().includes(needle));
  });
  const officialAgents = filteredAgents.filter((agent) => agent.published && agent.authorRole === "admin");
  const myAgents = user.role === "admin"
    ? []
    : filteredAgents.filter((agent) => agent.authorName === user.username && agent.authorRole !== "admin");

  function startCreate() {
    onEdit("new");
  }

  function startEdit(agent: Agent) {
    onEdit(agent.id);
  }

  async function makePrivate(agent: Agent) {
    try {
      await api(`/api/agents/${agent.id}`, { method: "PATCH", body: JSON.stringify({ published: false }) });
      setNotice("已转为私有，旧分享链接已作废");
      await reload();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "操作失败");
    }
  }

  async function toggleFavorite(agent: Agent) {
    try { await api(`/api/agents/${agent.id}/favorite`, { method: "POST" }); await reload(); }
    catch (err) { setNotice(err instanceof Error ? err.message : "收藏失败"); }
  }

  async function deleteAgent(agent: Agent) {
    if (!confirm(`确认删除智能体「${agent.name}」？`)) return;
    try {
      await api(`/api/agents/${agent.id}`, { method: "DELETE" });
      await reload();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "删除失败");
    }
  }

  async function copyAgentLink(agent: Agent) {
    await navigator.clipboard.writeText(publicAgentUrl(agent.publicSlug));
    setNotice("公开链接已复制");
  }

  function canEdit(agent: Agent) {
    return agent.authorName === user.username || user.role === "admin";
  }

  return (
    <section className="agents-page">
      <header className="admin-header">
        <button className="mobile-menu" title="打开导航" onClick={onOpenSidebar}><Menu size={20} /></button>
        <div><h2>智能体</h2></div>
      </header>
      <div className="agent-toolbar">
        <label className="agent-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索智能体、描述或分组" /></label>
        <button className="primary" onClick={startCreate}><Plus size={16} />创建智能体</button>
      </div>
      <div className="agent-group-tabs">{groups.map((group) => <button key={group} className={activeGroup === group ? "active" : ""} onClick={() => setActiveGroup(group)}>{group}</button>)}</div>
      {notice ? <div className={notice.includes("失败") || notice.includes("不存在") ? "error agent-notice" : "notice agent-notice"}>{notice}</div> : null}
      <div className="agents-board">
        <section className="agent-section">
          <div className="agent-section-title"><h3>官方发布</h3><span>{officialAgents.length} 个</span></div>
          <div className="agent-grid">
            {officialAgents.length ? officialAgents.map((agent) => (
              <AgentCard
                key={agent.id}
                agent={agent}
                official
                canEdit={canEdit(agent)}
                onStartChat={onStartChat}
                onCopyLink={copyAgentLink}
                onEdit={startEdit}
                onDelete={deleteAgent}
                onFavorite={toggleFavorite}
              />
            )) : null}
            {user.role === "admin" ? (
              <button className="agent-card create-card" onClick={startCreate}>
                <Plus size={24} />
                <strong>创建官方智能体</strong>
                <span>所有用户可见 · 自动生成分享链接</span>
              </button>
            ) : null}
            {!officialAgents.length && user.role !== "admin" ? <div className="agent-empty">暂无官方智能体</div> : null}
          </div>
        </section>
        {user.role !== "admin" ? <section className="agent-section">
          <div className="agent-section-title"><h3>我的智能体</h3><span>{myAgents.length} 个</span></div>
          <div className="agent-grid">
            {myAgents.map((agent) => (
              <AgentCard
                key={agent.id}
                agent={agent}
                canEdit={canEdit(agent)}
                onStartChat={onStartChat}
                onCopyLink={copyAgentLink}
                onEdit={startEdit}
                onDelete={deleteAgent}
                onFavorite={toggleFavorite}
              />
            ))}
            <button className="agent-card create-card" onClick={startCreate}>
              <Plus size={24} />
              <strong>创建智能体</strong>
            </button>
          </div>
        </section> : null}
      </div>
    </section>
  );
}

function AgentEditorPage({ agent, agents, models, onCancel, onSaved }: {
  agent?: Agent;
  agents: Agent[];
  models: Model[];
  onCancel: () => void;
  onSaved: () => Promise<void>;
}) {
  const api = useContext(PrivateApiContext);
  const chatModels = models.filter((model) => model.kind === "chat");
  const [draft, setDraft] = useState({
    name: agent?.name || "",
    description: agent?.description || "",
    prompt: agent?.prompt || "",
    modelId: agent?.modelId || chatModels.find((model) => model.isDefault)?.id || chatModels[0]?.id || "",
    group: agent?.group || "未分组",
    avatar: agent?.avatar || "🤖",
    color: agent?.color || "#E8F1FB",
    allowFileUpload: agent?.allowFileUpload ?? true,
    allowImageInput: agent?.allowImageInput ?? true,
    allowWebSearch: agent?.allowWebSearch ?? false
  });
  const [debugInput, setDebugInput] = useState("");
  const [debugMessages, setDebugMessages] = useState<Message[]>([]);
  const [debugging, setDebugging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [groupOptionsOpen, setGroupOptionsOpen] = useState(false);
  const [groupQuery, setGroupQuery] = useState("");
  const emojis = ["🤖", "✍️", "📊", "🧠", "🔍", "🎨", "💼", "🚀"];
  const colors = ["#E8F1FB", "#F1EAFE", "#E5F5EC", "#FFF1D8", "#FDE9EC", "#E6F4F4"];
  const groupOptions = useMemo(() => Array.from(new Set(
    agents.map((item) => item.group.trim()).filter(Boolean)
  )).sort((a, b) => a.localeCompare(b, "zh-CN")), [agents]);
  const filteredGroupOptions = groupOptions.filter((group) => group.toLocaleLowerCase().includes(groupQuery.trim().toLocaleLowerCase()));
  const hasExactGroup = groupOptions.some((group) => group.toLocaleLowerCase() === draft.group.trim().toLocaleLowerCase());

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft.name.trim() || !draft.description.trim() || !draft.modelId) return;
    setSaving(true); setError("");
    try {
      await api(agent ? `/api/agents/${agent.id}` : "/api/agents", {
        method: agent ? "PATCH" : "POST",
        body: JSON.stringify({ ...draft, name: draft.name.trim(), description: draft.description.trim(), prompt: draft.prompt.trim(), published: true })
      });
      await onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : "保存失败"); }
    finally { setSaving(false); }
  }

  async function debug(event: FormEvent) {
    event.preventDefault();
    const content = debugInput.trim();
    if (!content || !draft.modelId || debugging) return;
    const userMessage: Message = { role: "user", content, modelId: draft.modelId, createdAt: new Date().toISOString() };
    setDebugMessages((items) => [...items, userMessage]); setDebugInput(""); setDebugging(true); setError("");
    try {
      const result = await api<{ message: Message }>("/api/agents/debug", { method: "POST", body: JSON.stringify({ content, prompt: draft.prompt, modelId: draft.modelId }) });
      setDebugMessages((items) => [...items, result.message]);
    } catch (err) { setError(err instanceof Error ? err.message : "调试失败"); }
    finally { setDebugging(false); }
  }

  return <section className="agent-workbench">
    <header className="agent-workbench-header">
      <button className="secondary" type="button" onClick={onCancel}><ChevronLeft size={16} />返回</button>
      <div><h2>{agent ? "编辑智能体" : "创建智能体"}</h2></div>
      <div className="workbench-actions"><button className="secondary" type="button" onClick={onCancel}>取消</button><button className="primary" type="submit" form="agent-config" disabled={saving || !draft.name.trim() || !draft.description.trim() || !draft.modelId}><Save size={16} />{saving ? "保存中" : "保存智能体"}</button></div>
    </header>
    <div className="agent-workbench-body">
      <form id="agent-config" className="agent-config" onSubmit={save}>
        <section><h3>基本信息</h3><div className="agent-identity-preview"><span style={{ background: draft.color }}>{draft.avatar}</span><div><strong>{draft.name || "未命名智能体"}</strong><small>{draft.group || "未分组"}</small></div></div>
          <label>名称<input maxLength={40} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="例如：详情页策划助手" /></label>
          <label>描述<textarea maxLength={220} rows={3} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="一句话说明用途" /></label>
          <div className="agent-group-field">
            <label htmlFor="agent-group">分组</label>
            <div className="agent-group-combobox" onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setGroupOptionsOpen(false);
            }}>
              <input
                id="agent-group"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={groupOptionsOpen}
                aria-controls="agent-group-options"
                autoComplete="off"
                maxLength={24}
                value={draft.group}
                onFocus={() => { setGroupQuery(""); setGroupOptionsOpen(true); }}
                onChange={(event) => { setDraft({ ...draft, group: event.target.value }); setGroupQuery(event.target.value); setGroupOptionsOpen(true); }}
                placeholder="搜索现有分组或输入新分组"
              />
              <button type="button" className="agent-group-toggle" aria-label="展开分组选项" onClick={() => { setGroupQuery(""); setGroupOptionsOpen((open) => !open); }}><ChevronDown size={16} /></button>
              {groupOptionsOpen ? (
                <div className="agent-group-options" id="agent-group-options" role="listbox">
                  {filteredGroupOptions.map((group) => (
                    <button type="button" role="option" aria-selected={draft.group === group} key={group} onClick={() => { setDraft({ ...draft, group }); setGroupOptionsOpen(false); }}>{group}</button>
                  ))}
                  {groupQuery.trim() && !hasExactGroup ? <button type="button" className="create-group-option" onClick={() => setGroupOptionsOpen(false)}><Plus size={14} />使用新分组“{draft.group.trim()}”</button> : null}
                  {!filteredGroupOptions.length && (!groupQuery.trim() || hasExactGroup) ? <span>暂无匹配的分组</span> : null}
                </div>
              ) : null}
            </div>
          </div>
          <label>固定模型<SearchPicker label="固定模型" value={draft.modelId} onChange={modelId => setDraft({ ...draft, modelId })} options={chatModels.map(model => ({ value: model.id, label: model.name }))} /><small>保存后，使用者无法更改此智能体的模型</small></label>
        </section>
        <section><h3>外观</h3><div className="appearance-options"><div>{emojis.map((emoji) => <button type="button" key={emoji} className={draft.avatar === emoji ? "active" : ""} onClick={() => setDraft({ ...draft, avatar: emoji })}>{emoji}</button>)}</div><div>{colors.map((color) => <button type="button" aria-label={color} key={color} className={draft.color === color ? "active" : ""} style={{ background: color }} onClick={() => setDraft({ ...draft, color })} />)}</div></div></section>
        <section><h3>指令</h3><label>系统提示词<textarea rows={10} maxLength={6000} value={draft.prompt} onChange={(e) => setDraft({ ...draft, prompt: e.target.value })} placeholder="角色、流程、边界、输出格式" /><small>{draft.prompt.length} / 6000</small></label></section>
        <fieldset className="agent-tool-settings"><legend>可用能力</legend><label><input type="checkbox" checked={draft.allowFileUpload} onChange={(e) => setDraft({ ...draft, allowFileUpload: e.target.checked, allowImageInput: e.target.checked ? draft.allowImageInput : false })} /><span><Paperclip size={16} />文件上传</span></label><label><input type="checkbox" checked={draft.allowImageInput} disabled={!draft.allowFileUpload} onChange={(e) => setDraft({ ...draft, allowImageInput: e.target.checked })} /><span><Image size={16} />图片理解</span></label><label><input type="checkbox" checked={draft.allowWebSearch} onChange={(e) => setDraft({ ...draft, allowWebSearch: e.target.checked })} /><span><Globe2 size={16} />联网搜索</span></label></fieldset>
        {error ? <div className="error">{error}</div> : null}
      </form>
      <section className="agent-debug"><header><div><strong>预览与调试</strong><small>{chatModels.find((model) => model.id === draft.modelId)?.name || "尚未选择模型"}</small></div><button className="secondary" onClick={() => setDebugMessages([])}>清空</button></header><div className="debug-messages">{debugMessages.length ? debugMessages.map((message, index) => <div key={index} className={`debug-message ${message.role}`}><MessageMarkdown receiptId={message.id}>{message.content}</MessageMarkdown></div>) : <div className="debug-empty"><span style={{ background: draft.color }}>{draft.avatar}</span><h3>{draft.name || "你的智能体"}</h3><p>{draft.description || "发一条消息测试"}</p></div>}{debugging ? <div className="typing">正在生成测试回答…</div> : null}</div><form className="debug-composer" onSubmit={debug}><textarea rows={2} value={debugInput} onChange={(e) => setDebugInput(e.target.value)} placeholder="输入一条测试消息" /><button className="primary send" disabled={!debugInput.trim() || !draft.modelId || debugging}><Send size={17} /></button></form></section>
    </div>
  </section>;
}

function accountDisplayName(user: User, profile: AccountProfile) {
  // Preserve a human-readable legacy login, but never present a generated ID as a nickname.
  return profile.displayName || (/^(?:one_[a-f0-9]{14}|[0-9]+)$/i.test(user.username) ? "个人账号" : user.username);
}

function AccountPage({ user, onLogout, profile, onSaveProfile, onOpenGuide, introductionActive, modelPreference, onOpenSidebar, section, setSection, knowledge }: { user: User; onLogout: () => Promise<void>; profile: AccountProfile; onSaveProfile: (patch: ProfilePatch) => Promise<unknown>; onOpenGuide:(mode?:CuriousLaunchMode)=>Promise<unknown>; introductionActive:boolean; modelPreference: React.ReactNode; onOpenSidebar: () => void; section: string; setSection: (section: string) => void; knowledge: React.ReactNode }) {
  const api = useContext(PrivateApiContext);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [notice, setNotice] = useState("");
  const [passwordOpen,setPasswordOpen]=useState(false);
  const [billing, setBilling] = useState<{ balanceMicros: number; reservedMicros?: number; availableMicros?: number; ledger: PowerLedgerEntry[]; orders: RechargeOrder[]; usage: UsageRecord[]; rechargeCnyPerPower: number } | null>(null);

  async function loadBilling() { setBilling(await api("/api/me/billing")); }
  useEffect(() => { loadBilling().catch((error) => setNotice(error.message)); }, []);

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    setNotice("");
    if (newPassword !== confirmPassword) {
      setNotice("两次输入的新密码不一致");
      return;
    }
    try {
      await api("/api/me/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword })
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice("密码已更新");
      setPasswordOpen(false);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "密码修改失败");
    }
  }

  return (
    <section className="account-page account-preferences">
      <header className="admin-header">
        <button className="mobile-menu" title="打开导航" onClick={onOpenSidebar}><Menu size={20} /></button>
        <div>
          <h2>设置</h2>
          <p><bdi>{accountDisplayName(user, profile)}</bdi> · {user.role === "admin" ? "管理员" : "ONE 用户"}</p>
        </div>
      </header>
      <AccountPreferencesLayout section={section} onChange={setSection}>
        {introductionActive&&section!=='profile'?<div className="curious-settings-return"><span>设置好资料后，可以回到刚才的聊天。</span><button type="button" onClick={()=>void onOpenGuide('continue').catch(e=>setNotice(e.message))}>返回这段聊天 <ArrowUpRight size={15}/></button></div>:null}
        {section === "device" ? <LocalDeviceSettings key={user.id} api={api}/> : section === "knowledge" ? <>{knowledge}<FeatureBudgetSettings key={user.id} api={api}/></> : section === "power" ? user.access?.kind === "company" ? <div className="settings-empty"><p>费用由公司按协议对公打款承担，无需个人充值。</p><p>公司可用电力：{((billing?.availableMicros??0)/1e6).toFixed(3)}；个人额度由公司管理员配置。</p></div> : billing ? <PaymentPanel userId={user.id} api={api} rate={billing.rechargeCnyPerPower} balance={billing.balanceMicros} reserved={billing.reservedMicros} onPaid={loadBilling} /> : <p className="settings-empty">正在加载会员与额度…</p> : <>
        <div className="account-profile-grid">
        <section className="account-panel account-span-full account-identity" aria-label="个人资料">
          <ProfileNameEditor key={accountScope(user, profile.workspaceId)} profile={profile} onSave={onSaveProfile} />
          <AccountKeys user={user} request={api} />
        </section>
        {modelPreference}
        <section className="account-panel account-span-full story-settings-entry"><OnboardingEntry profile={profile} request={api} onOpen={onOpenGuide}/></section>
        <AppearanceSettings profile={profile} onSave={onSaveProfile}/>
        <section className="account-panel account-span-full"><CompanionSettings profile={profile} onSave={onSaveProfile}/></section>
        <ContextSettings key={'context-'+user.id} api={api}/>
        <AttentionSettings key={'attention-'+user.id} api={api} onOpenKnowledge={()=>setSection('knowledge')}/>
        <SavedWelcomeGuides api={api}/>
        <section className="account-panel account-span-full settings-security-entry"><div><div className="account-panel-title"><LockKeyhole size={18} /><h3>账号</h3></div>{user.role==="admin" && <p className="settings-muted">登录名 · {user.username}</p>}</div><div className="settings-tabs">{user.role==='admin'?<button type="button" onClick={()=>{setNotice('');setPasswordOpen(true);}}>修改密码</button>:null}<LogoutAction onLogout={()=>{setNotice('');return onLogout();}}/></div></section>
        </div>
        {passwordOpen?<SettingsDialog title="修改密码" onClose={()=>{setPasswordOpen(false);setCurrentPassword('');setNewPassword('');setConfirmPassword('');}}><form className="settings-password-form" onSubmit={changePassword}>
          <label>当前密码<input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
          <label>新密码<input type="password" autoComplete="new-password" placeholder="至少 8 个字符" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
          <label>确认新密码<input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
          {notice?<p role="status">{notice}</p>:null}
          <button className="primary" type="submit" disabled={!currentPassword || newPassword.length < 8 || !confirmPassword}>更新密码</button>
        </form></SettingsDialog>:null}
        </>}
        {notice ? <div className="notice account-wide-notice">{notice}</div> : null}
      </AccountPreferencesLayout>
    </section>
  );
}

function AdminPanel({ actorId, refreshModels, onOpenSidebar }: { actorId: string; refreshModels: () => Promise<void>; onOpenSidebar: () => void }) {
  const api = useContext(PrivateApiContext);
  const [tab, setTab] = useState<AdminRoute>("overview");
  const [reviewOnly, setReviewOnly] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [devices, setDevices] = useState<AdminKey[]>([]);
  const [keyTarget, setKeyTarget] = useState<{ scope: string; deviceId?: string }>({ scope: "" });
  const inventory = useMemo(() => keyInventory(users, devices), [users, devices]);
  const [contextTraces, setContextTraces] = useState<ContextTraceSummary[]>([]);
  const [operations, setOperations] = useState<{ health?: OperationsHealth; pendingOrders: RechargeOrder[]; usage: UsageRecord[]; userUsage: (UserUsageSummary & AccountSummary)[]; ledger: PowerLedgerEntry[]; logs: AuditItem[]; settings: { rechargeCnyPerPower: number }; summary: { reviewCalls?: number; unknownCostCalls?: number; users: number; balanceMicros: number; chargedMicros: number; costMicros: number } } | null>(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState<string[]>([]);
  const revision = useRef(0);

  async function load() {
    const attempt = ++revision.current;
    setLoading(true);
    const results = await Promise.allSettled([
      adminRead(signal => api<{ users: User[] }>("/api/admin/users", { signal })),
      adminRead(signal => api<{ models: Model[] }>("/api/admin/models", { signal })),
      adminRead(signal => api<{ devices: AdminKey[] }>("/api/admin/one-keys", { signal })),
      adminRead(signal => api<NonNullable<typeof operations>>("/api/admin/operations", { signal })),
      adminRead(signal => api<{ traces: ContextTraceSummary[] }>("/api/admin/context-traces", { signal }))
    ]);
    if (attempt !== revision.current) return;
    const [accounts, catalog, keys, stats, contexts] = results;
    if (accounts.status === "fulfilled") setUsers(accounts.value.users);
    if (catalog.status === "fulfilled") setModels(catalog.value.models);
    if (keys.status === "fulfilled") setDevices(keys.value.devices);
    if (stats.status === "fulfilled") setOperations(stats.value);
    if (contexts.status === "fulfilled") setContextTraces(contexts.value.traces);
    const names = ["账号", "模型", "设备", "账务与用量", "上下文记录"];
    setMissing(results.flatMap((result, index) => result.status === "rejected" ? [names[index]] : []));
    setLoading(false);
  }

  useEffect(() => { void load(); }, []);

  function navigate(next: AdminRoute, fromShortcut = false, target: typeof keyTarget = { scope: "" }) {
    if (next === "keys") setKeyTarget(target);
    setReviewOnly(fromShortcut && next === "usage");
    setTab(next);
    const panel = body.current;
    panel?.closest(".settings-dialog-body, .studio-surface")?.scrollTo(0, 0);
    panel?.focus({ preventScroll: true });
  }

  // Never present an unavailable inventory as an empty list. Independent tools
  // remain usable even if an unrelated endpoint (e.g. context traces) is down.
  const unavailable = missing.some(source =>
    (source === "账号" && ["users", "keys", "accounts", "membership"].includes(tab)) ||
    (source === "设备" && ["users", "keys"].includes(tab)) ||
    (source === "模型" && ["models", "billing", "ai-tasks"].includes(tab)) ||
    (source === "账务与用量" && ["accounts", "usage", "logs"].includes(tab)) ||
    (source === "上下文记录" && tab === "contexts"));
  return (
      <section className="admin-page admin-console">
        <header className="admin-header">
          <button className="mobile-menu" title="打开导航" onClick={onOpenSidebar}><Menu size={20}/></button>
          <div><h2>ONE 管理</h2></div>
        </header>
        <div className="admin-layout">
          <AdminDirectory current={tab} onSelect={navigate}/>
          <div className="admin-body" ref={body} tabIndex={-1}>
            {missing.length > 0 && <div role="alert" className="admin-unavailable">
              <span>{missing.join("、")}读取失败。{unavailable ? "重试后可继续操作。" : "其他栏目仍可使用。"}</span>
              <button type="button" disabled={loading} onClick={() => void load()}>重新读取</button>
            </div>}
            {loading && <p role="status" className="admin-loading">正在更新管理数据…</p>}
            {!unavailable && (operations || missing.length > 0) && <>
            {tab === "overview" ? <>
              <AdminShortcuts onSelect={page => navigate(page, true)}
                pending={missing.includes("账务与用量") ? undefined : operations?.pendingOrders.length}
                reviews={missing.includes("账务与用量") ? undefined : operations?.summary.reviewCalls ?? 0}/>
              <ProductMetricsPanel api={api} accounts={users}/>
              {operations && !missing.includes("账务与用量") && <details className="quiet-details"><summary>系统与账务状态</summary><AdminOverview operations={operations}/></details>}
            </> : null}
            {tab === "sales" ? <SalesDesk api={api}/> : null}
            {tab === "companies" ? <CompanyPanel api={api} platform/> : null}
            {tab === "users" ? <UsersTab actorId={actorId} summaries={missing.includes("账务与用量")?[]:operations?.userUsage??[]} users={users} reload={load} inventory={inventory} onKeys={(scope, deviceId) => navigate("keys", false, { scope, deviceId })} /> : null}
            {tab === "keys" ? <OneKeysTab key={keyTarget.scope} initialScope={keyTarget.scope} initialDeviceId={keyTarget.deviceId} inventory={inventory} request={api} reload={load} /> : null}
            {tab === "models" ? <ModelsTab models={models} reload={async () => { await load(); await refreshModels(); }} /> : null}
            {tab === "ai-tasks" ? <UnifiedCapabilityPanel api={api} models={models} /> : null}
            {tab === "official-features" ? <OfficialFeaturePanel api={api} /> : null}
            {tab === "billing" ? <div className="admin-pricing-center"><PricingCatalog api={api} models={models} reload={load} /></div> : null}
            {tab === "membership" ? <MembershipAdminPanel api={api} users={users} /> : null}
            {tab === "accounts" ? <AdminBilling actorId={actorId} users={users} operations={operations} reload={load} onUsers={()=>navigate("users")} /> : null}
            {tab === "usage" ? <AdminUsage summaries={operations?.userUsage || []} reload={load} reviewOnly={reviewOnly}/> : null}
            {tab === "contexts" ? <AdminContexts traces={contextTraces} /> : null}
            {tab === "logs" ? <AdminLogs logs={operations?.logs || []} /> : null}
            </>}
          </div>
        </div>
      </section>
  );
}

type OperationsHealth = { database: string; diskFreePercent?: number; localBackup: { status: string; lastSuccessAt?: string }; offsiteBackup: { status: string; lastSuccessAt?: string }; checkedAt: string };
function AdminOverview({ operations }: { operations: { health?: OperationsHealth; summary: { users: number; balanceMicros: number; chargedMicros: number; costMicros: number; reviewCalls?: number; unknownCostCalls?: number }; pendingOrders: RechargeOrder[] } | null }) {
  const summary = operations?.summary;
  const health = operations?.health;
  const backupLabel = (backup: OperationsHealth["localBackup"]) => backup.status === "ok" ? `已验证 · ${dateTime(backup.lastSuccessAt!)}` : backup.status === "stale" ? "超过 36 小时未成功，请检查" : "尚无新版验证记录，请先运行一次备份";
  return <div className="ops-dashboard">
    <section className="ops-metric"><small>USERS</small><strong>{summary?.users ?? 0}</strong><span>独立账户</span></section>
    <section className="ops-metric"><small>POWER</small><strong>{power(summary?.balanceMicros)}</strong><span>永久电力合计</span></section>
    <section className="ops-metric"><small>USAGE</small><strong>{power(summary?.chargedMicros)}</strong><span>累计消耗电力</span></section>
    <section className="ops-metric"><small>COST</small><strong>{power(summary?.costMicros)}</strong><span>按配置进价计算的已知成本{summary?.unknownCostCalls ? `（另 ${summary.unknownCostCalls} 次未确认）` : ""}</span></section>
    <section className="ops-panel span-all"><h3>待处理</h3><p>{operations?.pendingOrders.length || 0} 笔充值待入账 · {summary?.reviewCalls || 0} 笔用量待核对</p></section>
    {health ? <section className="ops-panel span-all"><h3>运行检查</h3><div className="mini-ledger"><div><span>数据库连通</span><b>{health.database === "ok" ? "正常" : "异常，请检查服务"}</b></div><div><span>磁盘可用空间</span><b>{health.diskFreePercent === undefined ? "未能读取" : `${health.diskFreePercent}%${health.diskFreePercent < 20 ? " · 空间不足预警" : ""}`}</b></div><div><span>数据库本地备份</span><b>{backupLabel(health.localBackup)}</b></div><div><span>异地上传验证</span><b>{backupLabel(health.offsiteBackup)}</b></div></div><p className="hint">检查于 {dateTime(health.checkedAt)} · 无主动告警 · 尚未验证恢复</p></section> : null}
  </div>;
}

function AdminBilling({ actorId, users, operations, reload, onUsers }: { onUsers:()=>void; actorId: string; users: User[]; operations: { pendingOrders: RechargeOrder[]; ledger: PowerLedgerEntry[]; settings: { rechargeCnyPerPower: number } } | null; reload: () => Promise<void> }) {
  const api = useContext(PrivateApiContext);
  const batchPending = useRef<{ operationId: string; power: number; title: string } | null>(null);
  const batchBusy = useRef(false);
  const [batchGift, setBatchGift] = useState("10"); const [batchTitle, setBatchTitle] = useState("内测统一赠送"); const [rate, setRate] = useState(String(operations?.settings.rechargeCnyPerPower || 7)); const [notice, setNotice] = useState("");
  const [section, setSection] = useState("orders");
  const [orderQuery, setOrderQuery] = useState("");
  const orders = (operations?.pendingOrders || []).filter(o => `${o.username} ${o.id}`.toLowerCase().includes(orderQuery.trim().toLowerCase()));
  const [ordersOpen, setOrdersOpen] = useState(true); const [orderPage, setOrderPage] = useState(1); const orderPageSize = 10;
  async function giveBatch(event: FormEvent) {
    event.preventDefault(); if (batchBusy.current) return;
    const storageKey = `one-gift-pending:${actorId}`;
    try { batchPending.current ??= JSON.parse(localStorage.getItem(storageKey) || "null"); }
    catch { setNotice("无法读取原批次，请先核对批量赠送记录"); return; }
    if (!batchPending.current && (!Number.isFinite(Number(batchGift)) || Number(batchGift) <= 0 || Number(batchGift) > 1000000 || !Number.isSafeInteger(Number(batchGift) * 1e6))) {
      setNotice("请输入大于 0、不超过 1000000 的电力，最多 6 位小数"); return;
    }
    if (!batchPending.current && !confirm(`确认给全部启用成员（含管理员）各赠送 ${batchGift} 电力？`)) return;
    batchBusy.current = true;
    batchPending.current ??= { operationId: crypto.randomUUID(), power: Number(batchGift), title: batchTitle };
    try {
      localStorage.setItem(storageKey, JSON.stringify(batchPending.current));
      const result = await api<{ recipientCount: number; batchId: string }>("/api/admin/power/batch-gift", { method: "POST", body: JSON.stringify(batchPending.current) });
      localStorage.removeItem(storageKey);
      batchPending.current = null;
      setNotice(`已给 ${result.recipientCount} 位成员赠送电力 · ${result.batchId}`);
      await reload();
    } catch (error) { setNotice(`${error instanceof Error ? error.message : "赠送失败"}；再次点击将核对原批次，不会重复赠送`); }
    finally { batchBusy.current = false; }
  }
  async function saveRate(event: FormEvent) { event.preventDefault(); try { await api("/api/admin/settings/billing", { method: "PATCH", body: JSON.stringify({ rechargeCnyPerPower: Number(rate) }) }); setNotice("充值汇率已更新"); await reload(); } catch (error) { setNotice(error instanceof Error ? error.message : "保存失败"); } }
  const [approving, setApproving] = useState("");
  async function approve(order: RechargeOrder) {
    if (approving || (!order.payment && !confirm(`确认已收到 ${order.username} 的 ¥${order.amountCny.toFixed(2)}？`))) return;
    setApproving(order.id); setNotice("");
    try { const result = await api<{ message?: string }>(`/api/admin/recharge-orders/${order.id}/${order.payment ? "check" : "approve"}`, { method: "POST" }); setNotice(result.message || "充值已入账"); await reload(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "核对失败"); }
    finally { setApproving(""); }
  }
  return <div className="admin-billing-sections">
    <nav className="settings-tabs">{[["orders", "充值核对"], ["gift", "账户额度"], ["batch", "批量赠送"], ["history", "批量赠送记录"], ["rate", "充值汇率"]].map(([id, title]) => <button type="button" key={id} aria-pressed={section === id} onClick={() => { setSection(id); setNotice(""); }}>{title}</button>)}</nav>
    {notice ? <p className="notice" role="status">{notice}</p> : null}
    {section === "history" ? <><p className="hint">这里只显示批量赠送。单个账号的赠送请查个人电力流水。 <button className="secondary" type="button" onClick={onUsers}>查找账号</button></p><GiftBatchHistory api={api} revision={notice} /></> : null}
    <div className="admin-form-stack">
      <div hidden={section!=="gift"}><AdminPowerControls key={actorId} actorId={actorId} users={users} api={api} reload={reload}/></div>
      <form hidden={section !== "batch"} className="admin-form" onSubmit={giveBatch}><h3>批量赠送</h3><label>每位启用成员赠送<input type="number" min="0.000001" step="0.000001" value={batchGift} onChange={(event) => setBatchGift(event.target.value)} /></label><label>批次说明<input value={batchTitle} onChange={(event) => setBatchTitle(event.target.value)} maxLength={80} /></label><button className="secondary">给全部启用成员赠送</button><small className="hint">管理员也包含在启用成员内；每位成员都会留下独立电力账本记录。</small></form>
      <form hidden={section !== "rate"} className="admin-form" onSubmit={saveRate}><h3>人民币充值汇率</h3><p className="hint">1 电力对应 1 美元计价单位。这里仅决定人民币充值到账多少电力，不改变模型美元价格或已有余额。</p><label>1 电力 = 人民币<input type="number" min="0.01" step="0.01" value={rate} onChange={(event) => setRate(event.target.value)} /></label><button className="secondary">保存汇率</button></form>
    </div>
    <div className="table" hidden={section !== "orders"}><input type="search" aria-label="搜索充值订单" placeholder="搜索用户或订单号" value={orderQuery} onChange={e => { setOrderQuery(e.target.value); setOrderPage(1); }} /><button type="button" className="section-toggle" onClick={() => setOrdersOpen(open => !open)} aria-expanded={ordersOpen}><h3>待入账充值</h3><span>{orders.length || 0} 笔 · {ordersOpen ? "收起" : "展开"}</span></button>{ordersOpen ? orders.length ? <>{orders.slice((orderPage - 1) * orderPageSize, orderPage * orderPageSize).map((order) => <div className="table-row" key={order.id}><span>{order.username}<small>{dateTime(order.createdAt)}</small></span><span>{power(order.requestedMicros)} 电力 · ¥{order.amountCny.toFixed(2)}</span><button type="button" className="primary" disabled={!!approving} onClick={() => void approve(order)}>{approving === order.id ? "核对中…" : order.payment ? "核对微信支付" : "确认入账"}</button></div>)}<Pagination page={orderPage} total={orders.length} size={orderPageSize} onChange={setOrderPage} /></> : <div className="empty-state compact">暂无待处理充值</div> : null}</div>
  </div>;
}

function usageActionLabel({action,disconnectReason}: UsageActivity) {
  if(action==='one_key.connection.disconnected'){
    const causes=new Map([
      ['proof_timeout','签名响应超时'],['heartbeat_timeout','心跳超时'],['connection_replaced','被新连接替换'],
      ['abnormal_close','连接异常中断'],['socket_close','连接关闭'],['socket_error','通信错误']
    ]);
    return 'ONE Key 断线 · '+(causes.get(disconnectReason??'')??'原因未记录');
  }
  const labels: Record<string, string> = {
    "one_key.concurrent_connection": "ONE Key 连接交接",
    "auth.key.login": "通过 ONE Key 登录", "execution.completed": "完成本机执行", "execution.failed": "本机执行失败", "execution.cancelled": "停止本机执行", "auth.login.succeeded": "登录 ONE", "auth.one_key.login": "通过 ONE Key 登录", "one_key.login.succeeded": "通过 ONE Key 登录",
    "user.model.selected": "切换模型", "chat.completed": "完成问答", "chat.failed": "问答失败", "knowledge.recall.failed": "知识召回失败",
    "knowledge.recall.succeeded": "知识召回完成", "recharge.requested": "申请充值", "execution.codex.created": "创建本机执行任务",
    "execution.local_agent.created": "创建 Local Agent 任务", "attachment.uploaded": "上传附件",
    "one-key.factory.code.created": "生成制盘码", "one-key.factory.code.revoked": "停用制盘码",
    "one-key.factory.code.updated": "编辑制盘码", "one-key.factory.code.archived": "归档制盘码",
    "one-key.factory.code.restored": "恢复制盘码", "one-key.factory.code.deleted": "删除制盘码",
    "one-key.factory.reissue.created": "生成返工码", "one-key.factory.reissued": "返工复检通过",
    "admin.one_key.provisioned": "手动配发 ONE Key（历史）", "admin.one_key.revoked": "挂失 ONE Key", "admin.user.created": "开通账号",
    "admin.user.updated": "更新账号", "admin.power.gifted": "赠送电力", "admin.power.batch_gifted": "批量赠送电力", "admin.recharge.approved": "确认充值入账",
    "admin.billing.rate.updated": "更新充值汇率", "admin.model.created": "添加模型", "admin.model.updated": "更新模型配置"
  };
  return labels[action] || "其他活动";
}

function usageActivityLabel(activity?: UsageRecord["activity"]) {
  if (activity === "codex_execution") return "Codex 执行";
  if (activity === "coordinator") return "对话分派";
  if (activity === "task_worker") return "任务生成";
  if (activity === "task_feature") return "功能执行";
  if (activity === "task_report") return "任务进度汇报";
  return activity === "attachment_summary" ? "附件分段总结" : activity === "execution_compile" ? "整理执行指令" : activity === "local_agent" ? "本机执行" : "AI 问答";
}

function usageStatusLabel(usage: UsageRecord) {
  if (usage.status === "waived") return "已免扣";
  if (usage.status === "failed") return "调用失败 · 未扣费";
  if (usage.status === "pending") return "进行中";
  if (usage.status === "needs_review" || usage.source === "unknown") return "用量待核对";
  return usage.source === "estimated" ? "历史估算用量" : "已结算";
}

function UsageReconcileForm({ userId, usage, onResolved }: { userId: string; usage: UsageRecord; onResolved: () => void }) {
  const api = useContext(PrivateApiContext);
  const [inputTokens, setInputTokens] = useState("");
  const [outputTokens, setOutputTokens] = useState("");
  const [cacheUsage, setCacheUsage] = useState(usage.cacheUsage || { read: 0, write: 0, write5m: 0, write1h: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function resolve(action: "waive" | "provider_usage") {
    if (!confirm(action === "waive" ? "确认不向该用户扣费并释放这次预占电力？此操作会留下核对记录。" : "确认输入的是中转站实际返回的 Token 用量？将按本次调用的价格结算。")) return;
    setBusy(true); setError("");
    try {
      await api(`/api/admin/users/${encodeURIComponent(userId)}/usage/${encodeURIComponent(usage.id)}/resolve`, { method: "POST", body: JSON.stringify(action === "waive" ? { action } : { action, inputTokens: Number(inputTokens), outputTokens: Number(outputTokens), cacheUsage }) });
      onResolved();
    } catch (err) { setError(err instanceof Error ? err.message : "核对失败"); }
    finally { setBusy(false); }
  }
  return <details className="usage-reconcile"><summary>核对这次调用</summary><p className="hint">按请求编号核对中转站账单。无法确认可暂存；免扣不代表上游免费。</p><div className="ops-list-toolbar"><label>普通输入 Token（不含缓存）<input type="number" min="0" step="1" value={inputTokens} onChange={(event) => setInputTokens(event.target.value)} /></label><label>实际输出 Token<input type="number" min="0" step="1" value={outputTokens} onChange={(event) => setOutputTokens(event.target.value)} /></label><button className="primary" type="button" disabled={busy || inputTokens === "" || outputTokens === "" || !Number.isSafeInteger(Number(inputTokens)) || Number(inputTokens) < 0 || !Number.isSafeInteger(Number(outputTokens)) || Number(outputTokens) < 0} onClick={() => void resolve("provider_usage")}>按实际用量结算</button><button className="secondary" type="button" disabled={busy} onClick={() => void resolve("waive")}>免扣并释放预占</button></div><details><summary>缓存用量（Token）</summary><div className="pricing-field-grid">{(["read", "write", "write5m", "write1h"] as const).map(key => <label key={key}>{({read:"缓存读取",write:"写入总量",write5m:"其中 5 分钟写入",write1h:"其中 1 小时写入"})[key]}<input type="number" min="0" step="1" value={cacheUsage[key]} onChange={e => setCacheUsage({ ...cacheUsage, [key]: Number(e.target.value) })} /></label>)}</div></details>{usage.cacheUsage && !usage.cachePricesSnapshot ? <p className="hint">该次调用缺少缓存价格快照，请免扣释放预占；先配置缓存价再继续调用。</p> : null}{error ? <div className="error">{error}</div> : null}</details>;
}

const modelFailureLabels: Record<NonNullable<UsageRecord["modelFailure"]>, string> = {
  local_deadline: "达到 ONE 等待上限", response_aborted: "响应中断，来源未确认",
  upstream_408: "上游请求超时（408）", upstream_504: "上游网关超时（504）",
  rate_limited: "模型调用受限", unavailable: "模型服务暂不可用",
  request_rejected: "模型拒绝请求", invalid_response: "模型回复格式异常",
};

function UsageFailureDetails({usage}: {usage: UsageRecord}) {
  const {modelFailure, turnFailure, turnTimeout} = usage;
  const phase = turnFailure && {
    accepting: "接收要求", planning: "安排任务", model: "模型回复", tool: "调用功能",
    billing: "核对用量", saving: "保存结果", receipt: "核对处理结果",
  }[turnFailure.stage];
  const outcome = turnFailure && {
    not_started: "未完成，执行未开始", failed: "未完成", partial: "部分完成", unknown: "结果待确认",
  }[turnFailure.outcome];
  const timeout = turnTimeout === 408 ? "超时（408，来源未记录）" :
    turnTimeout === 504 ? "上游超时（504）" : turnFailure?.code === "model_timeout" ? "超时，来源未记录" : "";
  const subject = usage.activity === "coordinator" ? "该轮分派" : "该轮任务";
  return <>
    {modelFailure && <small>{modelFailureLabels[modelFailure]}</small>}
    {turnFailure || turnTimeout ? <small>{subject}{outcome ?? "未完成"} · {phase ?? "模型回复"}
      {!modelFailure && timeout ? ` · ${timeout}` : turnFailure?.code === "internal_error" ? " · 内部问题" : ""}
    </small> : null}
  </>;
}

function AdminUsage({ summaries, reload, reviewOnly }: { summaries: (UserUsageSummary & AccountSummary)[]; reload: () => Promise<void>; reviewOnly: boolean }) {
  const api = useContext(PrivateApiContext);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [detail, setDetail] = useState<UserUsageDetail | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(reviewOnly ? "review" : "active");
  const [period, setPeriod] = useState(reviewOnly ? "all" : "7d");
  const [offset, setOffset] = useState(0);
  const [activityLimit, setActivityLimit] = useState(20);
  const [retry, setRetry] = useState(0);
  const [userPage, setUserPage] = useState(1);
  useEffect(() => { setUserPage(1); setSelectedUserId(""); }, [search, status]);

  useEffect(() => {
    setDetail(null); setError(""); setActivityLimit(20);
    if (!selectedUserId) return;
    let active = true;
    const controller = new AbortController();
    const query = new URLSearchParams({ period, offset: String(offset), limit: "20" });
    api<UserUsageDetail>(`/api/admin/users/${encodeURIComponent(selectedUserId)}/usage?${query}`, { signal: controller.signal })
      .then((result) => { if (active && result.user.id === selectedUserId) setDetail(result); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : "读取用户用量失败"); });
    return () => { active = false; controller.abort(); };
  }, [selectedUserId, period, offset, retry]);

  function toggleDetail(userId: string) {
    setDetail(null); setError(""); setOffset(0);
    setSelectedUserId(selectedUserId === userId ? "" : userId);
  }

  const visible = summaries.filter((item) => item.username.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()) && (status === "all" || (status === "review" ? Boolean(item.total.reviewCalls) : item.enabled === (status === "active"))));
  if (!summaries.length) return <div className="empty-state compact">还没有用户用量记录</div>;
  return <div className="usage-user-list">
    <div className="ops-list-toolbar"><label>搜索用户<input type="search" placeholder="输入用户名" value={search} onChange={(event) => setSearch(event.target.value)} /></label><label>账号状态<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="active">正常账号</option><option value="archived">已停用 / 归档</option><option value="review">有待核对用量</option><option value="all">全部账号</option></select></label><span>{visible.length} 位用户 · 电力为计费单位</span></div>
    {!visible.length ? <div className="empty-state compact">没有符合条件的用户</div> : null}
    {visible.slice((userPage - 1) * 10, userPage * 10).map((item) => {
      const expanded = selectedUserId === item.userId;
      const currentDetail = detail?.user.id === item.userId ? detail : null;
      return <section className={`usage-user-card ${expanded ? "expanded" : ""}`} key={item.userId}>
        <button className="usage-user-summary" type="button" onClick={() => toggleDetail(item.userId)} aria-expanded={expanded} aria-controls={`usage-detail-${item.userId}`}>
          <span className="usage-user-name"><strong>{item.username}{item.role === "admin" ? " · 超管" : ""}</strong><small>{item.enabled ? `${item.activeKeyCount} 枚有效 Key` : "账号已停用"}{item.total.reviewCalls ? ` · ${item.total.reviewCalls} 笔待核对` : ""}</small></span>
          <span><small>今日消耗</small><strong>{power(item.today.chargedMicros, 4)}</strong><small>{item.today.calls} 次调用</small></span>
          <span><small>近 7 天消耗</small><strong>{power(item.sevenDays.chargedMicros, 4)}</strong><small>{item.sevenDays.calls} 次调用{item.activeDays7d !== undefined ? ` · 活跃 ${item.activeDays7d} 天` : ""}</small></span>
          <span><small>累计消耗 / 实际可用</small><strong>{power(item.total.chargedMicros, 4)} / {item.wallet?.kind==="personal"?powerAmount(item.wallet.availableMicros):item.wallet?.kind==="company"?"企业结算":"—"}</strong>{item.reservedMicros ? <small>已扣除预占 {powerAmount(item.reservedMicros)} 电力</small> : null}<small>{item.lastUsedAt ? `最近 ${dateTime(item.lastUsedAt)}` : "尚未使用"}</small></span>
          {expanded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
        </button>
        {expanded ? <div className="usage-user-detail" id={`usage-detail-${item.userId}`}>
          <BetaUserInsights key={item.userId} userId={item.userId} api={api} />
          <div className="usage-detail-metrics">
            <span><small>累计消耗电力</small><strong>{power(item.total.chargedMicros, 6)}</strong></span>
            <span><small>累计消耗 / 上游成本（电力）</small><strong>{power(item.total.chargedMicros, 4)} / {power(item.total.costMicros, 4)}</strong>{item.total.unknownCostCalls ? <small>{item.total.unknownCostCalls} 次成本未确认，合计仅含已知成本</small> : null}</span>
            <span><small>已知计费差额（非现金利润）</small><strong>{item.total.unknownCostCalls ? "成本未齐，暂不计算" : power(item.total.chargedMicros - item.total.costMicros, 4)}</strong></span>
            <span><small>对话 / 知识召回 / 本机执行</small><strong>{item.conversationCount} / {item.knowledgeRecallCount} / {item.executionCount}</strong></span>
          </div>
          <div className="ops-list-toolbar"><label>明细时间范围<select value={period} onChange={(event) => { setDetail(null); setPeriod(event.target.value); setOffset(0); }}><option value="7d">近 7 天</option><option value="30d">近 30 天</option><option value="all">全部时间</option></select></label><span>日志时间按本机时区显示</span></div>
          {error ? <div className="error">{error}<button type="button" className="secondary" onClick={() => setRetry((value) => value + 1)}>重试</button></div> : !currentDetail ? <div className="empty-state compact" role="status">正在读取 {item.username} 的用量…</div> : <>
            {currentDetail.diagnostics?<section className="usage-detail-section" aria-label="消耗重点"><h4>消耗重点 · 当前时间范围</h4><p>实际消耗 {power(currentDetail.diagnostics.chargedMicros,6)} 电力，其中缓存写入约 {power(currentDetail.diagnostics.cacheWriteMicros,6)}，缓存读取约 {power(currentDetail.diagnostics.cacheReadMicros,6)}。</p><p className="hint">缓存费用已包含在总消耗中，按售价快照归因，不是额外扣费或供应商账单。高消耗不等于全部浪费；未采集上下文大小的历史记录显示“—”。</p><div className="mini-ledger">{currentDetail.diagnostics.topRequests.slice(0,5).map(r=><div key={r.requestId}><span>{r.requestId}<small>{r.calls} 次调用 · {r.state==='failed'?'未完成':r.state==='completed'?'本轮已返回':r.state==='pending'?'进行中':'需结合任务核对'} · 输入合计 {r.profiledCalls?`${Math.round(r.inputBytes/1024)} KB（${r.profiledCalls}/${r.calls} 次有记录）`:'—'}</small></span><b>{power(r.chargedMicros,6)} 电力</b></div>)}</div></section>:null}
            <details className="usage-detail-section" open>
              <summary>逐次模型调用（共 {currentDetail.pagination.total} 次）</summary>
              {currentDetail.modelDeadlines && <p className="hint">
                当前模型等待上限 · 普通 {currentDetail.modelDeadlines.standardMs / 1000} 秒 · 长文本 {currentDetail.modelDeadlines.longTextMs / 1000} 秒
                {currentDetail.modelDeadlines.legacyDefault ? " · 已兼容旧版 150 秒配置" : ""}
              </p>}
              {currentDetail.usage.length ? <div className="ops-table"><div className="ops-table-head"><span>用途 / 模型 / 状态</span><span>消耗明细（电力）</span><span>消耗 / 上游成本（电力）</span><span>时间 / 耗时 / 请求</span></div>{currentDetail.usage.map((usage) => {
                const costUnknown = usage.costMicros === undefined;
                return <React.Fragment key={usage.id}><div className="ops-table-row"><span><strong>{usageActivityLabel(usage.activity)}</strong><small>{usage.modelName || "模型已移除"}</small><small className={costUnknown ? "usage-review-status" : ""}>{usageStatusLabel(usage)}</small>
                  <UsageFailureDetails usage={usage} />
                </span><span><CacheUsageDetails row={usage} /></span><span>{power(usage.chargedMicros, 6)} / {costUnknown ? "待核对" : power(usage.costMicros, 6)}</span><span>{dateTime(usage.createdAt)}{usage.durationMs !== undefined ? <small>耗时 {(usage.durationMs / 1000).toFixed(1)} 秒</small> : null}<small>{usage.requestId || "-"}</small></span></div>{usage.status === "needs_review" ? <UsageReconcileForm userId={item.userId} usage={usage} onResolved={() => { setRetry((value) => value + 1); void reload(); }} /> : null}</React.Fragment>;
              })}</div> : <div className="empty-state compact">该时间范围内没有模型调用</div>}
              {currentDetail.pagination.total > currentDetail.pagination.limit ? <div className="ops-pagination"><button className="secondary" type="button" disabled={offset === 0} onClick={() => { setDetail(null); setOffset(Math.max(0, offset - 20)); }}><ChevronLeft size={14} />上一页</button><span>第 {Math.floor(offset / 20) + 1} / {Math.ceil(currentDetail.pagination.total / 20)} 页</span><button className="secondary" type="button" disabled={!currentDetail.pagination.hasMore} onClick={() => { setDetail(null); setOffset(offset + 20); }}>下一页<ChevronRight size={14} /></button></div> : null}
            </details>
            <details className="usage-detail-section">
              <summary>使用活动日志（共 {currentDetail.activityTotal} 条{currentDetail.activityTotal > currentDetail.activity.length ? `，最近 ${currentDetail.activity.length} 条可见` : ""}）</summary>
              {currentDetail.activity.length ? <div className="mini-ledger">{currentDetail.activity.slice(activityLimit - 20, activityLimit).map((activity) => <div key={activity.id}><span><strong>{usageActionLabel(activity)}</strong><small>{activity.requestId || "无请求编号"}</small></span><b>{dateTime(activity.createdAt)}</b></div>)}</div> : <div className="empty-state compact">该时间范围内没有使用活动</div>}
              <Pagination page={activityLimit / 20} size={20} total={currentDetail.activity.length} onChange={page => setActivityLimit(page * 20)} />
            </details>
          </>}
        </div> : null}
      </section>;
    })}
    <Pagination page={userPage} total={visible.length} onChange={page => { setUserPage(page); setSelectedUserId(""); }} />
  </div>;
}
function AdminContexts({ traces }: { traces: ContextTraceSummary[] }) {
  const api = useContext(PrivateApiContext);
  const [selected, setSelected] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<ContextTraceDetail | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const results = traces.filter(trace => [trace.query, trace.modelName, trace.requestId]
    .some(field => field?.toLowerCase().includes(query.trim().toLowerCase())));
  const visible = results.slice((page - 1) * 10, page * 10);
  const selectedId = visible.find(trace => trace.id === selected)?.id || visible[0]?.id;

  useEffect(() => {
    setDetail(null);
    setError("");
    if (!selectedId) return;
    const controller = new AbortController();
    api<{ trace: ContextTraceDetail }>(`/api/admin/context-traces/${encodeURIComponent(selectedId)}`, { signal: controller.signal })
      .then(({ trace }) => { if (!controller.signal.aborted && trace.id === selectedId) setDetail(trace); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [selectedId, revision]);

  if (!traces.length) return <div className="empty-state compact"><Eye size={36} /><h2>还没有上下文记录</h2><p>完成一次问答后显示。</p></div>;
  return <div className="context-debugger">
    <aside className="context-trace-list">
      <div className="context-private-note"><LockKeyhole size={15} /><span>仅当前账号可见，其他用户和超管都不能读取。</span></div>
      <input type="search" placeholder="问题、模型或请求编号" aria-label="搜索上下文记录" value={query}
        onChange={e => { setQuery(e.target.value); setPage(1); setSelected(""); }}/>
      {visible.map((trace) => <button key={trace.id} className={selectedId === trace.id ? "active" : ""} aria-pressed={selectedId === trace.id} onClick={() => setSelected(trace.id)}>
        <strong>{trace.query}</strong>
        <span>{trace.username} · {trace.modelName}{trace.executionStepCount ? ` · ${trace.executionStepCount} 个工具步骤` : ""}</span>
        <small>{dateTime(trace.createdAt)}</small>
      </button>)}
      <Pagination page={page} total={results.length} onChange={setPage}/>
    </aside>
    <section className="context-detail">
      {!selectedId ? <p role="status">没有匹配的记录</p> :
        error ? <div role="alert" className="error">{error}<button type="button" onClick={() => setRevision(v => v + 1)}>重试</button></div> :
        detail?.id === selectedId ? <>
        <header><div><small>{detail.username} · {detail.modelName}</small><h3>{detail.query}</h3></div><span>{dateTime(detail.createdAt)}<small>{detail.requestId || "-"}</small></span></header>
        {detail.executionSteps?.length ? <article className="context-section"><h4>调度步骤（按需展开）</h4>{detail.executionSteps.map((step, index) => <details key={`${step.step}-${index}`}><summary>第 {step.step} 步 · {step.tool} · {step.status} · {step.durationMs} ms</summary><p>{step.query || "无查询参数"}</p><pre>{step.resultPreview}</pre></details>)}</article> : null}
        {detail.sections.map((section) => <article key={section.key} className="context-section"><h4>{section.title}</h4><pre>{section.content}</pre></article>)}
      </> : <div className="empty-state compact">正在读取…</div>}
    </section>
  </div>;
}
function AdminLogs({ logs }: { logs: AuditItem[] }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const rows = logs.filter(item => [item.actorName, item.action, item.targetType, usageActionLabel(item), item.requestId]
    .some(field => field?.toLowerCase().includes(search.trim().toLowerCase())));
  return <section className="admin-logs">
    <div className="ops-list-toolbar"><label>搜索操作日志
      <input type="search" placeholder="操作人、事件、对象或请求编号" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }}/>
    </label><span>最近 {logs.length} 条中匹配 {rows.length} 条</span></div>
    <div className="ops-table">
      <div className="ops-table-head"><span>操作人</span><span>事件</span><span>对象</span><span>时间 / 请求</span></div>
      {rows.slice((page - 1) * 10, page * 10).map(item => {
        const label = usageActionLabel(item);
        return <div className="ops-table-row" key={item.id}>
          <span>{item.actorName || "—"}</span>
          <span>{label === "其他活动" ? item.action : <>{label}<small>{item.action}</small></>}</span>
          <span>{item.targetType}</span><span>{dateTime(item.createdAt)}<small>{item.requestId || "—"}</small></span>
        </div>;
      })}
    </div>
    {!rows.length && <p role="status">{logs.length ? "没有匹配的记录" : "暂时没有操作记录"}</p>}
    <Pagination page={page} total={rows.length} onChange={setPage}/>
  </section>;
}

function UsersTab({ actorId, summaries, users, reload, inventory, onKeys }: { actorId:string; summaries:AccountSummary[]; users: User[]; reload: () => Promise<void>; inventory: ReturnType<typeof keyInventory>; onKeys: (scope: string, deviceId?: string) => void }) {
  const [open,setOpen]=useState<AccountOpen>();
  const byUser=useMemo(()=>new Map(summaries.map(s=>[s.userId,s])),[summaries]);
  const api = useContext(PrivateApiContext);
  const [editing, setEditing] = useState<Record<string, { username: string; enabled: boolean }>>({});
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const lookup = inventory.search(search);
  const [status, setStatus] = useState("all");
  const filteredUsers = users.filter(lookup.matchesUser).filter(user =>
    status === "all" || (status === "admin" ? user.role === "admin" : user.enabled === (status === "enabled")));
  const [saving, setSaving] = useState("");
  const [editNotice, setEditNotice] = useState<{ error?: boolean; text: string }>();

  async function toggle(user: User) {
    const action = user.enabled ? "停用" : "启用";
    if (saving || (user.enabled && !confirm(`确认停用账号 ${user.username}（${formatOneNumber(user.oneNumber) || "未分配 ONE 号"}）？`))) return;
    setSaving(user.id);
    setEditNotice(undefined);
    try {
      await api(`/api/admin/users/${user.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !user.enabled }) });
      setEditNotice({ text: `${user.username} 已${action}` });
      await reload();
    } catch(e) { setEditNotice({ error: true, text: e instanceof Error ? e.message : "更新失败" }); }
    finally { setSaving(""); }
  }

  async function saveUser(user: User) {
    const draft = editing[user.id];
    if (saving || !draft?.username.trim()) return;
    setSaving(user.id);
    setEditNotice(undefined);
    try {
      await api(`/api/admin/users/${user.id}`, {
        method: "PATCH",
        body: JSON.stringify({ username: draft.username.trim(), enabled: draft.enabled })
      });
      setEditing(({ [user.id]: _removed, ...rest }) => rest);
      setEditNotice({ text: `${formatOneNumber(user.oneNumber) || draft.username.trim()} 的账号设置已保存。` });
      await reload().catch(() => setEditNotice({ error: true, text: "已保存，列表刷新失败，请刷新页面。" }));
    } catch (err) {
      setEditNotice({ error: true, text: err instanceof Error ? err.message : "未能保存，请稍后重试。" });
    } finally { setSaving(""); }
  }

  return (
    <section className="admin-catalog">
      <div className="table one-user-admin">
        <div className="ops-list-toolbar"><label>搜索账号<input type="search" placeholder="昵称、登录名、ONE 号或设备编号" value={search} onChange={event => { setSearch(event.target.value); setPage(1); setOpen(undefined); setEditNotice(undefined); }} /></label>
          <label>账号状态<select value={status} onChange={event => { setStatus(event.target.value); setOpen(undefined); setPage(1); }}>
            <option value="all">全部账号</option><option value="enabled">已启用</option><option value="disabled">已停用</option><option value="admin">管理员</option>
          </select></label>
          <span>{filteredUsers.length} 个账号</span>
        </div>
        {editNotice && <div role={editNotice.error ? "alert" : "status"} className={editNotice.error ? "error" : "notice"}>{editNotice.text}</div>}
        {filteredUsers.slice((page - 1) * pageSize, page * pageSize).map((user) => (
          <AdminAccount key={accountScope(user)} api={api} user={user} actorId={actorId} summary={byUser.get(user.id)} reload={reload}
            open={open} onOpen={setOpen} activityLabel={usageActivityLabel}
            identityHint={lookup.exact&&<small>设备编号 {keyNumber(lookup.exact.device)}{keyNumber(lookup.exact.device) !== lookup.exact.device.serialNumber && ` · 原号 ${lookup.exact.device.serialNumber}`}</small>}>
            {editing[user.id] ? (
              <>
                <label className="field-label">登录名<input disabled={saving === user.id} value={editing[user.id].username} onChange={(event) => setEditing({ ...editing, [user.id]: { ...editing[user.id], username: event.target.value } })} /><small>{formatOneNumber(user.oneNumber)} · 修改登录名不影响昵称</small></label>
                <label className="inline-check"><input type="checkbox" disabled={saving === user.id} checked={editing[user.id].enabled} onChange={(event) => setEditing({ ...editing, [user.id]: { ...editing[user.id], enabled: event.target.checked } })} />启用</label>
                <button className="secondary" disabled={Boolean(saving) || !editing[user.id].username.trim()} onClick={() => saveUser(user)}><Save size={15} />{saving === user.id ? "保存中…" : "保存"}</button>
                <button className="secondary" disabled={saving === user.id} onClick={() => { setEditing(({ [user.id]: _removed, ...rest }) => rest); setEditNotice(undefined); }}>取消</button>
              </>
            ) : (
              <>
                <span>登录名 <bdi>{user.username}</bdi> · {user.enabled ? "已启用" : "已停用"}</span>
                <button className="secondary" onClick={() => onKeys(accountScope(user), lookup.exact?.device.id)}>{lookup.exact ? "查看这把 Key" : `ONE Key · ${inventory.counts.get(accountScope(user)) ?? 0}`}</button>
                <button className="secondary" onClick={() => setEditing({ ...editing, [user.id]: { username: user.username, enabled: user.enabled } })}><Edit3 size={15} />编辑</button>
                <button className="secondary" disabled={!!saving} onClick={() => toggle(user)}>{user.enabled ? "停用" : "启用"}</button>
              </>
            )}
          </AdminAccount>
        ))}
        {!filteredUsers.length ? <p className="empty-state compact">没有符合条件的账号</p> : null}
        <Pagination page={page} total={filteredUsers.length} size={pageSize} onChange={n=>{setOpen(undefined);setPage(n);}} />
      </div>
    </section>
  );
}


function ModelsTab({ models, reload }: { models: Model[]; reload: () => Promise<void> }) {
  const api = useContext(PrivateApiContext);
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState(""), [page, setPage] = useState(1);
  const [status, setStatus] = useState("all");
  const filtered = models.filter(m => `${m.name} ${m.model}`.toLowerCase().includes(query.trim().toLowerCase()) &&
    (status === "all" || (status === "enabled" ? m.enabled : !m.enabled)));
  const empty = {name: "", kind: "chat" as "chat" | "image", protocol: "openai" as "openai" | "anthropic",
    baseUrl: "", apiKey: "", model: "", systemPrompt: ""};
  const [form, setForm] = useState(empty);
  const [channelId, setChannelId] = useState("");
  const [busy, setBusy] = useState("");
  const [checks, setChecks] = useState<Record<string, string>>({});
  const channels = models.filter(m => m.enabled && m.canUseChannel);
  const source = channels.find(m => m.id === channelId);
  const [editing, setEditing] = useState<Record<string, { name: string; kind: "chat" | "image"; protocol: "openai" | "anthropic"; baseUrl: string; model: string; apiKey: string; systemPrompt: string; inputPowerPerMillion: number; outputPowerPerMillion: number; costInputPowerPerMillion: number; costOutputPowerPerMillion: number; imagePowerPerCall: number; costImagePowerPerCall: number; enabled: boolean; isDefault: boolean }>>({});

  async function createModel(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (channelId && !source) return setNotice("通道已变化，请重新选择");
    setBusy("create");
    setNotice("");
    try {
      if (source) {
        await api(`/api/admin/models/${source.id}/sibling`, {method:"POST", body:JSON.stringify({
          name:form.name, model:form.model, sourceModel:source.model, sourceProtocol:source.protocol
        })});
      } else {
        await api("/api/admin/models", {method:"POST", body:JSON.stringify({...form, enabled:false, isDefault:false})});
      }
      setNotice(`${form.name} 已保存，尚未启用。请先配置价格。`);
      setForm(empty);
      setChannelId("");
      setQuery("");
      setStatus("all");
      setPage(Math.floor(models.length / 8) + 1);
      await reload().catch(() => setNotice("模型已保存，请刷新列表查看。"));
    } catch (e) { setNotice(e instanceof Error ? e.message : "保存失败，请刷新列表核对后再试。"); }
    finally { setBusy(""); }
  }

  async function check(model: Model) {
    if (busy || !confirm(`测试 ${model.name}？只发送一次「请只回复 OK」，会使用少量通道额度，不扣用户电力。`)) return;
    setBusy(model.id);
    setChecks(prev => ({...prev, [model.id]:"正在等待回复…"}));
    try {
      const result = await api<{ok:boolean; message:string; tokens?:number}>(`/api/admin/models/${model.id}/check`,
        {method:"POST", body:JSON.stringify({model:model.model, confirm:true})});
      setChecks(prev => ({...prev, [model.id]:result.ok ? `测试通过 · ${result.message}（${result.tokens} Token）` : result.message}));
    } catch (e) {
      setChecks(prev => ({...prev, [model.id]:e instanceof Error ? e.message : "测试结果未确认，请查看操作日志。"}));
    } finally { setBusy(""); }
  }

  async function toggle(model: Model) {
    if (busy || (model.enabled && !confirm(`确认停用模型 ${model.name}？`))) return;
    setBusy("toggle");
    try { await api(`/api/admin/models/${model.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !model.enabled }) }); await reload(); setNotice(`${model.name} 已${model.enabled ? "停用" : "启用"}`); }
    catch(e) { setNotice(e instanceof Error ? e.message : "更新失败"); }
    finally { setBusy(""); }
  }

  async function saveModel(model: Model) {
    const draft = editing[model.id];
    if (busy || !draft) return;
    setBusy("save");
    const payload = { ...draft } as Record<string, unknown>;
    for (const field of ["inputPowerPerMillion", "outputPowerPerMillion", "costInputPowerPerMillion", "costOutputPowerPerMillion", "imagePowerPerCall", "costImagePowerPerCall"]) delete payload[field];
    try {
      await api(`/api/admin/models/${model.id}`, { method:"PATCH", body:JSON.stringify(payload) });
      setEditing(({ [model.id]: _removed, ...rest }) => rest);
      setChecks(({ [model.id]: _old, ...rest }) => rest);
      await reload();
      setNotice("已保存模型设置");
    } catch (e) { setNotice(e instanceof Error ? e.message : "保存失败，请检查配置。"); }
    finally { setBusy(""); }
  }

  async function deleteModel(model: Model) {
    if (!confirm(`确认删除模型 ${model.name}？`)) return;
    setBusy("delete");
    try {
      await api(`/api/admin/models/${model.id}`, { method: "DELETE" });
      setNotice(`${model.name} 已删除`);
      await reload();
    } catch (e) { setNotice(e instanceof Error ? e.message : "删除结果未确认，请刷新核对。"); }
    finally { setBusy(""); }
  }

  return (
    <div className="admin-catalog">
      <details className="admin-create">
        <summary><Plus size={16}/>接入模型</summary>
        <form className="admin-form" onSubmit={createModel}>
        {channels.length > 0 && <label>接入方式
          <select value={channelId} onChange={e => {
            setChannelId(e.target.value);
            setForm({...empty, name:form.name, model:form.model});
            setNotice("");
          }}>
            <option value="">填写新通道</option>
            {channels.map(m => <option key={m.id} value={m.id}>沿用 {m.name} 的通道 · {m.model}</option>)}
          </select>
        </label>}
        {source && <p className="hint">沿用已保存的接口、协议和密钥。新模型单独定价，不改变默认模型和联网搜索。密钥后续需要分别更新。</p>}
        <input required aria-label="新模型展示名称" placeholder="展示名称" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
        {!channelId && <>
        <select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value as "chat" | "image", protocol: event.target.value === "image" ? "openai" : form.protocol })}>
          <option value="chat">聊天模型</option>
          <option value="image">图片模型</option>
        </select>
        {form.kind === "chat" ? (
          <select value={form.protocol} onChange={(event) => setForm({ ...form, protocol: event.target.value as "openai" | "anthropic" })}>
            <option value="openai">OpenAI 兼容协议</option>
            <option value="anthropic">Claude / Anthropic 协议</option>
          </select>
        ) : null}
        <input required placeholder="接口地址（Base URL）" value={form.baseUrl} onChange={(event) => setForm({ ...form, baseUrl: event.target.value })} />
        <input required type="password" autoComplete="new-password" placeholder="API Key" value={form.apiKey} onChange={(event) => setForm({ ...form, apiKey: event.target.value })} />
        </>}
        <input required aria-label="新模型 ID" placeholder="模型 ID" value={form.model} onChange={(event) => setForm({ ...form, model: event.target.value })} />
        <p className="hint">保存后，在「电力与收费 → 模型与定价」配置价格，再启用。</p>
        {!channelId && <textarea placeholder="模型默认 System Prompt，可留空" value={form.systemPrompt} rows={4} onChange={(event) => setForm({ ...form, systemPrompt: event.target.value })} />}

        <button className="primary" disabled={!!busy}><Plus size={16} />{busy === "create" ? "保存中…" : "保存模型"}</button>
        </form>
      </details>
      {notice && <p role="status" className="notice">{notice}</p>}
      <div className="table one-model-admin">
        <div className="ops-list-toolbar">
          <label>搜索接入模型<input type="search" placeholder="展示名称或模型 ID" value={query} onChange={e => { setQuery(e.target.value); setPage(1); }}/></label>
          <label>模型状态<select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
            <option value="all">全部模型</option><option value="enabled">已启用</option><option value="disabled">未启用</option>
          </select></label>
          <span>{filtered.length} 个模型</span>
        </div>
        {!filtered.length && <p role="status">{models.length ? "没有匹配的模型" : "暂未接入模型"}</p>}
        {filtered.slice((page - 1) * 8, page * 8).map((model) => (
          <div className="table-row model-row editable-row" key={model.id}>
            {editing[model.id] ? (
              <>
                <label className="field-label">展示名称<input value={editing[model.id].name} onChange={(event) => setEditing({ ...editing, [model.id]: { ...editing[model.id], name: event.target.value } })} /></label>
                <label className="field-label">类型<select value={editing[model.id].kind} onChange={(event) => setEditing({ ...editing, [model.id]: { ...editing[model.id], kind: event.target.value as "chat" | "image" } })}>
                    <option value="chat">聊天模型</option>
                    <option value="image">图片模型</option>
                  </select></label>
                {editing[model.id].kind === "chat" ? (
                  <label className="field-label">接口协议<select value={editing[model.id].protocol} onChange={(event) => setEditing({ ...editing, [model.id]: { ...editing[model.id], protocol: event.target.value as "openai" | "anthropic" } })}>
                    <option value="openai">OpenAI 兼容协议</option>
                    <option value="anthropic">Claude / Anthropic 协议</option>
                  </select></label>
                ) : null}
                <label className="field-label">Base URL<input value={editing[model.id].baseUrl} onChange={(event) => setEditing({ ...editing, [model.id]: { ...editing[model.id], baseUrl: event.target.value } })} /></label>
                <label className="field-label">模型 ID<input value={editing[model.id].model} onChange={(event) => setEditing({ ...editing, [model.id]: { ...editing[model.id], model: event.target.value } })} /></label>
                <label className="field-label">替换 API Key<input type="password" autoComplete="new-password" placeholder="留空则保持原 Key" value={editing[model.id].apiKey} onChange={(event) => setEditing({ ...editing, [model.id]: { ...editing[model.id], apiKey: event.target.value } })} /></label>
                <p className="hint">价格在「电力与收费 → 模型与定价」配置。</p>
                <label className="field-label model-prompt-field">System Prompt<textarea rows={4} value={editing[model.id].systemPrompt} onChange={(event) => setEditing({ ...editing, [model.id]: { ...editing[model.id], systemPrompt: event.target.value } })} /></label>
                <label className="inline-check"><input type="checkbox" checked={editing[model.id].enabled} onChange={(event) => setEditing({ ...editing, [model.id]: { ...editing[model.id], enabled: event.target.checked } })} />启用</label>
                <label className="inline-check"><input type="radio" checked={editing[model.id].isDefault} disabled={editing[model.id].kind !== "chat" || !editing[model.id].enabled} onChange={() => setEditing({ ...editing, [model.id]: { ...editing[model.id], isDefault: true } })} />新聊天默认</label>
                <button className="secondary" disabled={!!busy} onClick={() => saveModel(model)}><Save size={15} />保存</button>
                <button className="secondary" disabled={!!busy} onClick={() => setEditing(({ [model.id]: _removed, ...rest }) => rest)}>取消</button>
              </>
            ) : (
              <>
                <div className="model-channel-summary">
                  <strong>{model.name}{model.isDefault ? " · 新聊天默认" : ""}</strong>
                  <small>{model.kind === "image" ? "图片" : model.protocol === "anthropic" ? "聊天 · Anthropic" : "聊天 · OpenAI"} · {model.model}</small>
                  <small>{model.hasApiKey ? "已配置 Key" : "缺少 Key"} · {model.enabled ? "已启用" : "未启用"} · {model.kind === "image"
                    ? `售价 ${model.imagePowerPerCall || "未配置"} 电力 / 次`
                    : !model.pricing && !model.inputPowerPerMillion && !model.outputPowerPerMillion ? "请前往「模型与定价」发布价格"
                    : `售价 ${model.inputPowerPerMillion} / ${model.outputPowerPerMillion} 电力 / 百万 Token`}</small>
                  {checks[model.id] && <small role="status">{checks[model.id]}</small>}
                </div>
                <div className="model-channel-actions">
                {model.canUseChannel && !model.enabled && <button type="button" className="secondary" disabled={!!busy}
                  onClick={() => void check(model)}>{busy === model.id ? "测试中…" : "测试连接"}</button>}
                <button disabled={!!busy} className="secondary" onClick={() => setEditing({ ...editing, [model.id]: { name: model.name, kind: model.kind, protocol: model.protocol, baseUrl: model.baseUrl, model: model.model, apiKey: "", systemPrompt: model.systemPrompt || "", inputPowerPerMillion: model.inputPowerPerMillion, outputPowerPerMillion: model.outputPowerPerMillion, costInputPowerPerMillion: model.costInputPowerPerMillion, costOutputPowerPerMillion: model.costOutputPowerPerMillion, imagePowerPerCall: model.imagePowerPerCall ?? 0, costImagePowerPerCall: model.costImagePowerPerCall ?? 0, enabled: model.enabled, isDefault: model.isDefault } })}><Edit3 size={15} />编辑</button>
                <button disabled={!!busy} className="secondary" onClick={() => toggle(model)}>{model.enabled ? "停用" : "启用"}</button>
                <button disabled={!!busy} className="danger" onClick={() => deleteModel(model)}><Trash2 size={15} />删除</button>
                </div>
              </>
            )}
          </div>
        ))}
        <Pagination page={page} total={filtered.length} size={8} onChange={setPage} />
      </div>
    </div>
  );
}

// Keep the old tree mounted, but conceal it and block input until the server
// confirms who reopened ONE in another tab.
function SessionCheck(){
  const dialog=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    return ()=>node.close();
  },[]);
  return <dialog className="one-session-check" aria-label="正在确认当前账号" ref={dialog} onCancel={e=>e.preventDefault()}>正在确认当前账号…</dialog>;
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const privateApi = useMemo(() => user ? apiForUser(user.id,user.access?.workspaceId??user.defaultWorkspaceId) : api, [user?.id,user?.access?.workspaceId]);
  const [booting, setBooting] = useState(true);
  const [keyLaunch,setKeyLaunch]=useState(false);
  const [checkingSession,setCheckingSession]=useState(false);
  const finishWake=useCallback(()=>setKeyLaunch(false),[]);
  const [bootMessage, setBootMessage] = useState("加载中…");
  const [loginState, setLoginState] = useState<KeyLoginState>('start');
  const [retriesExhausted,setRetriesExhausted]=useState(false);
  const [recoveryLogin, setRecoveryLogin] = useState(false);
  const [updateRecovery, setUpdateRecovery] = useState("");
  const handoff=useRef<RuntimeHandoff>({}).current;
  const recovering=useRef(false);
  recovering.current=Boolean(updateRecovery);
  const bootGeneration = useRef(0);
  type Identity = {user: User; access?:ReturnType<typeof identityAccess>};
  const exchanging = useRef<ReturnType<typeof startKeyLogin<Identity>>|null>(null);
  const checkLogin = ()=>api<Identity>('/api/me',{cache:'no-store',signal:AbortSignal.timeout(15_000)});
  const currentUser = useRef<User | null>(null);
  currentUser.current = user;
  const preserveEntry=useRef(false);
  preserveEntry.current=recoveryLogin||['expired','unavailable','unknown','signed-out'].includes(loginState);
  const quietCheck=useRef(false);
  async function boot(quiet = false, reconnect = false) {
    if(quiet&&quietCheck.current)return;
    if(exchanging.current){exchanging.current.verifyOnReturn();return;}
    const generation = ++bootGeneration.current;
    quietCheck.current=quiet;
    setCheckingSession(false);
    expectUser(""); if (!quiet) setBooting(true); setUser(null);
    const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const loginCode = reconnect ? null : fragment.get("one-key");
    setKeyLaunch(false);
    if (loginCode) window.history.replaceState({}, "", `${window.location.pathname}${window.location.search}`);
    const launch=launcherEntry(!!loginCode&&!quiet&&!recovering.current,window.location.pathname,
      (performance.getEntriesByType?.('navigation')?.[0] as PerformanceNavigationTiming|undefined)?.type);
    if(launch)prepareWake();
    try {
      setBootMessage(loginCode ? "正在验证 ONE Key…" : "正在连接…");
      if(loginCode)exchanging.current=startKeyLogin(async()=>{
        const identity=await api<Identity>('/api/auth/one-key/redeem',{
          method:'POST',body:JSON.stringify({loginCode}),signal:AbortSignal.timeout(25_000)
        });
        // The cookie is already shared even if a follow-up identity read fails.
        if(identity?.user?.id)announceSessionChange();
        return identity;
      },checkLogin);
      const result=await (exchanging.current?.result??checkLogin());
      if (generation !== bootGeneration.current) return;
      if(reconnect&&!result.access?.keySessionId){setLoginState('unknown');return;}
      setKeyLaunch(launch);
      expectUser(result.user.id,result.access?.workspaceId??result.user.defaultWorkspaceId); setUser({...result.user,access:result.access}); setRecoveryLogin(false); setUpdateRecovery("");setLoginState('start');
    } catch (error) {
      if (generation !== bootGeneration.current) return;
      const transient=!(error instanceof ApiError)||!error.status||error.status>=500||error.status===429;
      if(!loginCode&&(recovering.current||reconnect)&&transient)return;
      if(reconnect&&error instanceof ApiError&&error.status===428&&error.code==='ONE_KEY_REQUIRED')return;
      setLoginState(previous=>keyLoginFailure(error,Boolean(loginCode),previous));
      if(!(error instanceof ApiError&&error.status===428)){setUpdateRecovery('');return;}
      try {
        const runtime = await api<RuntimeUpdateStatus>("/api/runtime/update", { signal: AbortSignal.timeout(10_000) });
        if (generation === bootGeneration.current) setUpdateRecovery(runtimeRecoveryMessage(runtime));
      } catch (failure) {
        if(generation!==bootGeneration.current)return;
        if(failure instanceof ApiError&&[401,403,428].includes(failure.status??0))setUpdateRecovery("");
        // A transient failure is not evidence that an installation has ended.
      }
    } finally {
      if(generation===bootGeneration.current)quietCheck.current=false;
      if(loginCode)exchanging.current=null;
      if (generation === bootGeneration.current) setBooting(false);
    }
  }
  useEffect(() => {
    void boot();
    const changed = () => { void boot(); };
    // Reopening a Key creates a new tab. Preserve unsent work in this tab
    // only on a confirmed match. An update still checks its own receipt.
    const storage = async(event: StorageEvent) => {
      if(event.key!==SESSION_STORAGE_KEY)return;
      const before=currentUser.current;
      const recent=handoff.recent&&handoff.recent.until>Date.now()?handoff.recent:undefined;
      const wait=handoff.pending??recent;
      if(!before){changed();return;}
      setCheckingSession(!wait);
      setKeyLaunch(false);
      const generation=++bootGeneration.current;
      try{
        const next=await checkLogin();
        if(generation!==bootGeneration.current)return;
        if(sameWorkspaceSession(before,next.user,next.access)){
          setCheckingSession(false);
          if(wait)window.dispatchEvent(new Event('one-runtime-reconnected'));
          return;
        }
      }catch{/* On identity loss use the normal session boundary. */}
      if(generation===bootGeneration.current)changed();
    };
    const checkIdentity = () => {
      if (document.visibilityState !== "visible") return;
      if (!currentUser.current) {
        // A rejected link must not silently reopen an unrelated cookie on focus.
        // An explicit check or a fresh login announcement still takes priority.
        if(!preserveEntry.current||exchanging.current)void boot(true);
        return;
      }
      if (currentUser.current.access?.keySessionId) return; // KeyScreen handles resume under the shield
      const generation=bootGeneration.current;
      void checkLogin().then(result => {
        if (generation===bootGeneration.current&&!sameWorkspaceSession(currentUser.current,result.user,result.access)) void boot();
      }).catch(error => {
        if (generation===bootGeneration.current&&error instanceof ApiError && error.status === 401) void boot();
      });
    };
    window.addEventListener(SESSION_EVENT, changed);
    window.addEventListener("storage", storage);
    window.addEventListener("online", checkIdentity);
    document.addEventListener("visibilitychange", checkIdentity);
    return () => { bootGeneration.current++; window.removeEventListener(SESSION_EVENT, changed); window.removeEventListener("storage", storage); window.removeEventListener("online", checkIdentity); document.removeEventListener("visibilitychange", checkIdentity); };
  }, []);

  useEffect(() => {
    if (user || !updateRecovery || recoveryLogin) return;
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void boot(true); }, 4_000);
    return () => window.clearInterval(timer);
  }, [user, updateRecovery, recoveryLogin]);

  useEffect(()=>{
    if(booting||user||updateRecovery||recoveryLogin||loginState!=='disconnected')return;
    setRetriesExhausted(false);
    return retryKeyLogin(()=>boot(true,true),()=>document.visibilityState==='visible'&&navigator.onLine,()=>setRetriesExhausted(true));
  },[booting,user,updateRecovery,recoveryLogin,loginState]);

  if (booting) return <div className="boot">{bootMessage}</div>;
  if (!user) return recoveryLogin
    ? <Login onDone={next => { bootGeneration.current++;expectUser(next.id,next.defaultWorkspaceId);setUser(next);setRecoveryLogin(false);setUpdateRecovery('');setLoginState('start');announceSessionChange(); }} onBack={()=>setRecoveryLogin(false)}/>
    : <KeyLogin state={loginState} update={updateRecovery} retriesExhausted={retriesExhausted} onCheck={()=>void boot()}
        onAdmin={()=>{bootGeneration.current++;quietCheck.current=false;setRecoveryLogin(true);}}/>;
  return (
    <PrivateApiContext.Provider value={privateApi}>
    {user.access?.keySessionId && <KeyScreen key={user.access.keySessionId} owner={user} request={privateApi} handoff={handoff}/>}
    <ChatApp handoff={handoff} waking={keyLaunch} finishWake={finishWake}
      key={`${user.id}:${user.access?.workspaceId??user.defaultWorkspaceId}:${user.access?.role??user.role}`}
      user={user}
      onLogout={async() => {
        const generation=bootGeneration.current;
        await confirmLogout(privateApi);
        if(generation!==bootGeneration.current)return;
        bootGeneration.current++;
        expectUser(""); setCheckingSession(false); setKeyLaunch(false); setUser(null); setUpdateRecovery(''); setRecoveryLogin(false);setLoginState('signed-out');announceSessionChange();
      }}
    />{checkingSession?<SessionCheck/>:null}</PrivateApiContext.Provider>
  );
}

const StudentLearningSpace=React.lazy(()=>import('./StudentLearningSpace'));
const studentLearningRoot=/^\/learn\/?$/.test(window.location.pathname);
const sharedSlug = /^\/s\/([A-Za-z0-9_-]{24})\/?$/.exec(window.location.pathname)?.[1];
const teachingSlug = /^\/learn\/([A-Za-z0-9_-]{20,100})\/?$/.exec(window.location.pathname)?.[1];
const appRoot = import.meta.hot?.data.appRoot ?? createRoot(document.getElementById("root")!);
if(import.meta.hot)import.meta.hot.data.appRoot=appRoot;
const practicePreview=import.meta.env.DEV&&['localhost','127.0.0.1','[::1]'].includes(window.location.hostname)&&new URLSearchParams(window.location.search).get('onboardingPracticePreview')==='1';
const PracticePreview=import.meta.env.DEV?React.lazy(()=>import('./PracticeOnboardingPreview')):()=>null;
appRoot.render(practicePreview?<React.Suspense fallback={<div className="boot">正在打开本地体验…</div>}><PracticePreview/></React.Suspense>:studentLearningRoot?<React.Suspense fallback={<div className="boot">正在打开学习空间…</div>}><StudentLearningSpace/></React.Suspense>:teachingSlug ? <TeachingPublicPage slug={teachingSlug}/> : sharedSlug ? <PublicSharingPage slug={sharedSlug}/> : <App />);
