import type {
  CreateWorkflowRequest,
  CreateWorkflowResponse,
  EditorResponse,
  EditWorkflowRequest,
  Logger,
  LoggingSettings,
  LoggingSettingsResponse,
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
  RegistryScanResponse,
  ResumeOffer,
  ResumeRunRequest,
  SaveWorkflowSourceRequest,
  SaveWorkflowSourceResponse,
  SinkSettings,
  SinkTestResponse,
  StartRunRequest,
  StartRunResponse,
  StartStatusResponse,
  StopRunResponse,
  WorkflowCheckResponse,
  WorkflowEditResponse,
  WorkflowListResponse,
  WorkflowSourceResponse,
  WorkGraphSummary,
  WorkSettings,
} from '@indaba/core';
import type { CliAssistantControl } from './run-control/assistant.js';

/** The shape of `WorkSettingsBackend` of `@indaba/server`: the saved grouping of the work graph. */
export interface UiWorkSettingsBackend {
  read(
    root: string,
  ): Promise<{ readonly settings: WorkSettings; readonly state: 'none' | 'saved' | 'unreadable' }>;
  write(root: string, settings: WorkSettings): Promise<'saved' | 'unsaved' | 'not_git_repository'>;
}

/** What the command line needs of `@indaba/server`. The package is optional, so its types are not imported. */
export interface UiServerOptions {
  readonly graph?: (
    root: string,
    settings: WorkSettings,
    period?: { readonly since?: number; readonly until?: number },
  ) => Promise<{ readonly state: 'ok' | 'not_git_repository'; readonly graph?: WorkGraphSummary }>;
  readonly graphSettings?: UiWorkSettingsBackend;
  readonly roots: readonly string[];
  readonly staticDir: string;
  readonly discussionDirectories?: readonly string[];
  readonly port?: number;
  /** The command's logger (specs/logging, AC-09); the contract is core's, which the command line already has. */
  readonly logger?: Logger;
  /** The logging settings of the project, for the page's Settings screen (specs/logging, AC-20). */
  readonly loggingSettings?: UiSettingsBackend;
  /** Starting and stopping runs from the page (specs/web-app-actions); the server's `RunControl`. */
  readonly runs?: UiRunControl;
  /** Reading, checking and saving a workflow's text from the page (specs/web-app-editing-core). */
  readonly workflowStore?: UiWorkflowStore;
  /** Editing a draft as a form, and what the form is built from (specs/web-app-editing-forms). */
  readonly workflowEditor?: UiWorkflowEditor;
  /** The assistant of the edit view (specs/workflow-assistant); the shape of `AssistantControl` of `@indaba/server`. */
  readonly assistant?: UiAssistantControl;
  /** Listing, annotating, copying and removing registry entries, and adding a folder (specs/web-app-registry). */
  readonly registry?: UiRegistryControl;
}

/**
 * The shape of `RegistryControl` of `@indaba/server`, declared here because the package is optional. A refusal is an
 * `Error` named `RegistryControlError` with a `code`.
 */
export interface UiRegistryControl {
  list(): Promise<RegistryListResponse>;
  scan(): Promise<RegistryScanResponse>;
  annotate(id: string, request: RegistryAnnotateRequest): Promise<RegistryEntryView>;
  copy(id: string, request: RegistryCopyRequest): Promise<RegistryCopyResponse>;
  remove(id: string): Promise<void>;
  resolveRoot(request: RegistryResolveRootRequest): Promise<RegistryResolveRootResponse>;
  addRoot(request: RegistryAddRootRequest): Promise<RegistryAddRootResponse>;
}

/** The shape of `WorkflowEditor` of `@indaba/server`. A refusal is an `Error` named `WorkflowEditorError` with a `code`. */
export interface UiWorkflowEditor {
  info(): EditorResponse;
  edit(request: EditWorkflowRequest): WorkflowEditResponse;
}

/** The shape of `AssistantControl` of `@indaba/server`. A refusal is an `Error` named `AssistantControlError` with a `code`. */
export type UiAssistantControl = CliAssistantControl;

/** The shape of `WorkflowStore` of `@indaba/server`. A refusal is an `Error` named `WorkflowStoreError` with a `code`. */
export interface UiWorkflowStore {
  read(id: string): Promise<WorkflowSourceResponse>;
  save(id: string, request: SaveWorkflowSourceRequest): Promise<SaveWorkflowSourceResponse>;
  create?(request: CreateWorkflowRequest): Promise<CreateWorkflowResponse>;
  check(text: string): WorkflowCheckResponse;
}

/**
 * What the command line gives the server to start and stop runs: the shape of `RunControl` of `@indaba/server`,
 * declared here because the package is optional. A refusal is an `Error` named `RunControlError` with a `code`.
 */
export interface UiRunControl {
  list(): Promise<WorkflowListResponse>;
  start(request: StartRunRequest): Promise<StartRunResponse>;
  /** What a start of this workflow would find missing on this machine (specs/run-readiness); informs, never blocks. */
  readiness?(request: ReadinessRequest): Promise<ReadinessResponse>;
  /** Whether a run can be resumed, and what a resume would do (specs/resume-run, AC-30). Changes nothing. */
  resumeOffer?(runId: string): Promise<ResumeOffer>;
  /** Resumes a run from the step that stopped it, as a start of its own (specs/resume-run, AC-31). */
  resume?(runId: string, request: ResumeRunRequest): Promise<StartRunResponse>;
  startStatus(startId: string): StartStatusResponse | undefined;
  stop(runId: string): StopRunResponse | undefined;
  isAlive(runId: string): boolean;
  stopAll(): Promise<void>;
  /** Lets every live run carry on without this command and stops none (specs/tui-run-control); `indaba ui` does not use it. */
  detach?(): void;
}

/** What the command line knows of a project's settings; the server adds their description. */
export type UiSettingsState = Omit<LoggingSettingsResponse, 'descriptions' | 'sinkDefaults'>;

export interface UiSettingsBackend {
  read(): Promise<UiSettingsState>;
  save(settings: LoggingSettings): Promise<UiSettingsState>;
  test(sink: SinkSettings): Promise<SinkTestResponse>;
}

export interface UiServerHandle {
  readonly url: string;
  readonly port: number;
  close(): Promise<void>;
}

export interface ServerModule {
  startServer(options: UiServerOptions): Promise<UiServerHandle>;
  /** The folder of the built page, or undefined when it has not been built. */
  defaultPageDirectory(): string | undefined;
}

export type ServerLoad = { readonly server: ServerModule } | { readonly missing: string };

const SERVER_PACKAGE = '@indaba/server';

/**
 * Loads the local server if it is installed. A package that is absent, or one that fails to load, is not a crash of the
 * command: `indaba ui` says why and ends.
 */
export async function loadServer(
  importer: (name: string) => Promise<unknown> = (name) => import(name),
): Promise<ServerLoad> {
  let loaded: unknown;
  try {
    loaded = await importer(SERVER_PACKAGE);
  } catch (error) {
    return { missing: error instanceof Error ? error.message : String(error) };
  }
  const candidate = loaded as { startServer?: unknown; defaultPageDirectory?: unknown };
  if (typeof candidate.startServer !== 'function' || typeof candidate.defaultPageDirectory !== 'function') {
    return { missing: `${SERVER_PACKAGE} does not export startServer and defaultPageDirectory` };
  }
  return { server: candidate as ServerModule };
}
