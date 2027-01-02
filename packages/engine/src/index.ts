/**
 * The logging contract of @indaba/core, and the one description of its settings, re-exported so a package that may
 * only import the engine (the terminal dashboard and its Settings screen) takes them from the same place as everyone
 * else.
 */
/**
 * The wire types of starting and stopping a run (specs/tui-run-control, epic rule R-02), re-exported so the terminal
 * application, which may only import the engine, takes them from the one place the web view's contract defines them.
 */
export type {
  AttentionItem,
  AttentionKind,
  AttentionState,
  FullAccessStep,
  InputProblemView,
  LogContext,
  LogFields,
  Logger,
  LoggingSettings,
  LogLevel,
  LogRecord,
  LogSink,
  MarkdownBlock,
  MarkdownDocument,
  MarkdownRun,
  ModelNotice,
  OutputBlockHeader,
  OwnershipRequestView,
  ReadinessItemView,
  ReadinessProbe,
  ReadinessReport,
  ReadinessRequest,
  ReadinessResponse,
  RegistryAddRootRequest,
  RegistryAddRootResponse,
  RegistryAnnotateRequest,
  RegistryCopyRequest,
  RegistryCopyResponse,
  RegistryEntryView,
  RegistryListResponse,
  RegistryResolveRootRequest,
  RegistryResolveRootResponse,
  RegistryRootView,
  RegistryScanReportView,
  RegistryScanResponse,
  Requirement,
  RunSummaryOfUse,
  SettingDescription,
  SinkSettings,
  SinkType,
  StartRunRequest,
  StartRunResponse,
  StartStatusResponse,
  StopRunResponse,
  WorkflowInputView,
  WorkflowListResponse,
  WorkflowSummary,
} from '@indaba/core';
export {
  analyzeReadiness,
  createLogger,
  defaultLoggingSettings,
  describeAttention,
  formatModelNotice,
  formatOutputBlockHeader,
  isLogLevel,
  LOG_LEVELS,
  LOGGING_DEFAULTS,
  LOGGING_SETTINGS,
  loggingSettingsToConfig,
  markdownRunsText,
  modelNotices,
  noopLogger,
  outputBlockBody,
  outputBlockHeaders,
  plainText,
  readMarkdown,
  resolveLoggingSettings,
  SINK_DEFAULTS,
  SINK_TYPES,
} from '@indaba/core';
export { DISCUSSION_DIRECTORY, DiscussionStore, discussionOf } from './arbiter/discussions.js';
export type { DecisionLedgerOptions, LedgerEntry, MemoKey } from './arbiter/ledger.js';
export { DecisionLedger, LEDGER_DIRECTORY } from './arbiter/ledger.js';
export type { Accepted, AcceptedChoice, AcceptRefused, EditImpact, Proposal } from './assistant/accept.js';
export { impactOf, selectAccepted } from './assistant/accept.js';
export type { AssistantCheck } from './assistant/apply.js';
export { applyAll, applyEdit } from './assistant/apply.js';
export type { ContextPack, PackSources } from './assistant/context-pack.js';
export { buildContextPack } from './assistant/context-pack.js';
export type { DetectedChoice, Detection, MachineFacts } from './assistant/detect.js';
export { ASSISTANT_PROGRAMS, detectModels, isModelName } from './assistant/detect.js';
export type { GuardExplanation } from './assistant/guard-text.js';
export { explainGuard, UNKNOWN_GUARD_TEXT } from './assistant/guard-text.js';
export type { AddedProfiles, AssistantProfile } from './assistant/profiles.js';
export { addProfiles, agentNotice, MAX_PROFILES, parseAssistantProfiles } from './assistant/profiles.js';
export type {
  AssistantDocument,
  AssistantRunners,
  AssistantSessionOptions,
  AssistantTurn,
} from './assistant/session.js';
export { AssistantSession, DATA_MARKER, DEFAULT_ASSISTANT_TIMEOUT_SECONDS } from './assistant/session.js';
export type { ProjectConfig, ResolvedOwnership, ResolvedParallel } from './config/project-config.js';
export {
  DEFAULT_CONTEST_TIMEOUT_SECONDS,
  DEFAULT_MAX_PARALLEL_STEPS,
  DEFAULT_MAX_WAITS,
  PROJECT_CONFIG_FILE,
  PROJECT_CONFIG_SECTIONS,
  parseProjectConfig,
  readProjectConfig,
  resolveOwnership,
  resolveParallel,
  writeLoggingConfig,
} from './config/project-config.js';
export type { ContextRead, ContextReadInput } from './context/reader.js';
export { ContextError, readContext } from './context/reader.js';
export type { Catalog, CatalogSources, DescribedEntry, Describes } from './editor/catalog.js';
export { catalogOf, MAX_DESCRIPTION } from './editor/catalog.js';
export {
  MAX_ALIASES,
  MAX_DOCUMENT_BYTES,
  WorkflowDocument,
  WorkflowDocumentError,
} from './editor/document.js';
export { readOrigins } from './editor/origins.js';
export { quickWorkflowText } from './editor/quick-text.js';
export { workflowJsonSchema } from './editor/schema.js';
export type { RunnerPlan } from './engine/chain.js';
export { effectiveGuards, planForRole, planForStep } from './engine/chain.js';
export type { RunnerLookup, Speaker } from './engine/mcp.js';
export { McpIssue, McpPlanner, McpResolution } from './engine/mcp.js';
export { StepOutcome, WorkflowResult, WorkflowStatus } from './engine/outcome.js';
export type {
  BoundedWorkflow,
  PermissionFinding,
  PermissionRunners,
  RunBound,
} from './engine/permissions.js';
export {
  applyRunBounds,
  checkPermissions,
  fullAccessSteps,
  isAgentStep,
  parseRunBound,
  uncheckedReadSteps,
} from './engine/permissions.js';
export type { PromptParts } from './engine/prompt-builder.js';
export { PromptBuilder } from './engine/prompt-builder.js';
export type { StallFinding, StallRunners } from './engine/stall.js';
export { checkStalls, describeStallFinding } from './engine/stall.js';
export type { ReplyUnderCheck, StepExecutorOptions, StepRunOptions } from './engine/step-executor.js';
export { StepExecutor } from './engine/step-executor.js';
export type { ParallelSource, RunOptions, WorkflowEngineOptions } from './engine/workflow-engine.js';
export { WorkflowEngine } from './engine/workflow-engine.js';
export { DiffWithinScopeGuard } from './guard/diff-within-scope-guard.js';
export { FrozenGuard } from './guard/frozen-guard.js';
export { GitDiffEmptyGuard } from './guard/git-diff-empty-guard.js';
export type { GuardCheckOptions } from './guard/registry.js';
export { GuardRegistry } from './guard/registry.js';
export { ReplyIsJsonGuard } from './guard/reply-is-json-guard.js';
export type {
  InputFileSystem,
  ResolveInputsOptions,
  ResolveInputsResult,
  SuppliedInputs,
} from './inputs/resolve.js';
export { nodeInputFileSystem, resolveInputs } from './inputs/resolve.js';
export { buildInputsSection, INPUTS_NOTICE } from './inputs/section.js';
export type { FileLogSinkOptions } from './observability/file-log-sink.js';
export { FileLogSink } from './observability/file-log-sink.js';
export type { GelfLogSinkOptions } from './observability/gelf-log-sink.js';
export { GelfLogSink, gelfDatagrams, toGelf } from './observability/gelf-log-sink.js';
export type { HttpJsonLogSinkOptions } from './observability/http-json-log-sink.js';
export { HttpJsonLogSink } from './observability/http-json-log-sink.js';
export { JsonlSpanExporter } from './observability/jsonl-span-exporter.js';
export type { EventSource } from './observability/log-events.js';
export { logEngineEvents } from './observability/log-events.js';
export type {
  RemoteDelivery as RemoteLogDelivery,
  RemoteLogSinkOptions,
  RemoteLogTrouble,
} from './observability/remote-log-sink.js';
export { DEFAULT_RETRY_DELAY_MS, RemoteLogSink } from './observability/remote-log-sink.js';
export type { CollectorAddress } from './observability/remote-transport.js';
export { authorizationOf, parseCollectorAddress } from './observability/remote-transport.js';
export { RandomIdGenerator, SystemClock, SystemTimer } from './observability/system.js';
export type { Path, Problem } from './parser/diagnose.js';
export { pathText } from './parser/diagnose.js';
export { ErrorBag } from './parser/error-bag.js';
export type { InputDeclarations } from './parser/inputs.js';
export { readInputDeclarations } from './parser/inputs.js';
export { Interpolator } from './parser/interpolator.js';
export type { ParseOptions } from './parser/parser.js';
export { parseWorkflow, WorkflowParser } from './parser/parser.js';
export { WorkflowValidator } from './parser/validator.js';
export type { ReadinessProbeOptions, RunnerPresence } from './readiness/index.js';
export { createReadinessProbe, readinessAttributes } from './readiness/index.js';
export type { FileWorkflowRegistryOptions } from './registry/file-registry.js';
export { FileWorkflowRegistry } from './registry/file-registry.js';
export type { WorkflowFile, WorkflowFileScan } from './registry/files.js';
export {
  DEFAULT_WORKFLOW,
  isWorkflowFileName,
  MAX_WORKFLOW_BYTES,
  readWorkflowFile,
  SCAN_MAX_DEPTH,
  SCAN_MAX_DIRECTORIES,
  SCAN_MAX_FILES,
  scanWorkflowFiles,
  tooLarge,
  UnreadableWorkflow,
} from './registry/files.js';
export { REGISTRY_INDEX } from './registry/index-file.js';
export {
  type AssessResumeInput,
  assessResume,
  decideResume,
  type RecordedBaseline,
  type ResumeDecision,
  type ResumeSource,
  type ResumeStart,
  readResumeSource,
} from './resume/assess.js';
export { isInsideProject } from './resume/confine.js';
export { canonicalJson, headerDigest, sha256, stepDigest } from './resume/digest.js';
export { type LandingIndex, LandingRecorder, parseLandingIndex, runFolder } from './resume/landings.js';
export { hmacSealer, type RunSealer, type SealedFacts, sealedText } from './resume/seal.js';
export { ResumeRefusedError } from './resume/start.js';
export * from './trace/index.js';
export type { CachedHistory } from './work-graph/cache.js';
export { cachedWorkHistory } from './work-graph/cache.js';
export type { ReadWorkOptions, WorkRepository } from './work-graph/history.js';
export {
  NotAWorkRepository,
  openWorkRepository,
  parseWorkLog,
  readWorkHistory,
  WORK_COMMIT_LIMIT,
  WORK_LOG_BYTE_LIMIT,
  workPath,
} from './work-graph/history.js';
export { readWorkSettings, writeWorkSettings } from './work-graph/settings.js';
export { diffPaths, splitDiffByPaths } from './workspace/diff-split.js';
export type { GitOptions, GitRunOptions } from './workspace/git.js';
export { Git } from './workspace/git.js';
export { GitWorktree } from './workspace/git-worktree.js';
export { GitWorktreeManager } from './workspace/git-worktree-manager.js';
export { PatchService } from './workspace/patch-service.js';
export { ReadBaseline } from './workspace/read-baseline.js';
export type {
  ConflictHunk,
  ForkableWorkspace,
  LandResult,
  RestorableWorkspace,
  Workspace,
  WorkspaceCheckpoint,
  WorkspaceManager,
} from './workspace/workspace.js';
export { isForkable, isRestorable } from './workspace/workspace.js';
