/** The request and response shapes of the local web API (`specs/web-app/api-surface.md`), delivery step 1. */
import type { ResumePlan, ResumeRefusal, RunSnapshot, RunSummary } from './run.js';

/** The version of the contract between the page and the server. */
export interface ContractResponse {
  readonly contractVersion: string;
}

export interface ApiError {
  readonly code: string;
  /** Plain words a person can act on; never a secret, a path or a URL. */
  readonly message: string;
  readonly nextAction?: string;
  /** For settings that were refused: one plain sentence per problem, each naming its key. */
  readonly problems?: readonly string[];
}

export interface RunListResponse {
  readonly runs: readonly RunSummary[];
}

/** One message of a debate, as the engine kept it: redacted, with control sequences dropped. */
export interface DiscussionMessage {
  readonly round: number;
  readonly sender: string;
  /** PROPOSAL, CRITIQUE, AGREEMENT or any other type the debate used. */
  readonly type: string;
  readonly content: string;
}

/** The ruling that settled a debate which did not reach quorum. */
export interface DiscussionRuling {
  readonly verdict: string;
  readonly decidedBy: string;
  readonly note: string;
}

/** The whole discussion of one debate step of one run. */
export interface DiscussionView {
  readonly stepId: string;
  readonly outcome: string;
  readonly rounds: number;
  readonly messages: readonly DiscussionMessage[];
  readonly ruling?: DiscussionRuling;
}

export interface DiscussionResponse {
  readonly discussion: DiscussionView;
}

export interface RunResponse {
  readonly run: RunSnapshot;
  /** True only while a run this server started is alive, so the page offers Stop (contract 1.1). */
  readonly canStop: boolean;
  /** Absent from a server that does not offer resume; the page then shows no button (contract 1.14). */
  readonly resume?: ResumeOffer;
}

/** What the page needs to show or hide the button (contract 1.14, specs/resume-run). */
export interface ResumeOffer {
  readonly available: boolean;
  /** Present when `available`. */
  readonly plan?: ResumePlan;
  /** Present when not `available`. */
  readonly refusal?: ResumeRefusal;
}

/** The body of `POST /runs/{id}/resume` (contract 1.14). The answer is a {@link StartRunResponse}. */
export interface ResumeRunRequest {
  /** The step the person read; it must be the stopping step. */
  readonly step: string;
  /** The `contentHash` of a `confirmation_required` answer, as for a start. */
  readonly confirmedHash?: string;
  /** The hash of the file whose `full` steps the person saw listed, as for a start. */
  readonly fullAccessConfirmedHash?: string;
  /** Readiness items confirmed for this run, as for a start. */
  readonly confirmed?: readonly string[];
  /** True when the person acknowledged that a stopping shell step runs again. Never defaulted by the page. */
  readonly rerunAcknowledged?: boolean;
}

/** `409`: the run cannot be resumed (contract 1.14). */
export interface NotResumable extends ApiError {
  readonly code: 'not_resumable';
  readonly refusal: ResumeRefusal;
}

/** `409`: the request names another step than the one the run stopped at (contract 1.14). */
export interface StepMismatch extends ApiError {
  readonly code: 'step_mismatch';
  readonly stoppingStep: string;
}

/** `409`: the workflow changed in a part a resume would reuse (contract 1.14). */
export interface WorkflowChangedForResume extends ApiError {
  readonly code: 'workflow_changed';
  /** One plain sentence per change. */
  readonly changes: readonly string[];
}

/** `409`: the stopping step is a shell step and its re-run was not acknowledged (contract 1.14). */
export interface RerunAcknowledgementRequired extends ApiError {
  readonly code: 'rerun_acknowledgement_required';
  readonly stepId: string;
  /** The step's commands and `touches`, each cut to a bounded length. */
  readonly commands: readonly string[];
}

/** One declared input of a workflow as a form draws it (contract 1.13); `InputDescription` of the domain fits it. */
export interface WorkflowInputView {
  readonly name: string;
  readonly type: 'text' | 'path' | 'choice' | 'number' | 'boolean';
  readonly description: string;
  readonly list: boolean;
  readonly choices?: readonly string[];
  readonly limits: Readonly<Record<string, number | boolean | string>>;
  readonly default?: string | number | boolean | readonly string[];
  readonly hasDefault: boolean;
}

/** One workflow file found in a served root. */
export interface WorkflowSummary {
  /** Opaque: the registry's id. The page sends it back; it is looked up, never opened as a path. */
  readonly id: string;
  readonly name: string;
  /** Relative to its root, forward slashes. */
  readonly path: string;
  /** The root's folder name, to tell two projects apart. */
  readonly project: string;
  readonly valid: boolean;
  /** One plain sentence per problem, as `indaba validate` words them; empty when valid. */
  readonly problems: readonly string[];
  /** The person's tags, from the workflow registry (contract 1.4). */
  readonly tags?: readonly string[];
  /** Hidden in the registry: the page shows it only when asked (contract 1.4). */
  readonly hidden?: boolean;
  /** The newest run of this workflow, when the registry can tell (contract 1.4). */
  readonly lastRun?: RunSummary;
  /** What a start asks for, when the file declares inputs (contract 1.13, specs/tui-run-inputs). */
  readonly inputs?: readonly WorkflowInputView[];
}

export interface WorkflowListResponse {
  readonly workflows: readonly WorkflowSummary[];
  /** True when the scan stopped at its limits, so the list may be incomplete. */
  readonly truncated: boolean;
}

/** What a first run will use, as the workflow file declares it. Text only; each item cut to a bounded length. */
export interface RunSummaryOfUse {
  /** The runner of every step, by name. */
  readonly runners: readonly string[];
  /** `shell` command lines, every `agent.command`, every local MCP server command. */
  readonly commands: readonly string[];
  /** One line per step; a step that declares none reads "runner default (unrestricted)". */
  readonly permissions: readonly string[];
  /** Steps that need a person (`arbiter: human`); they end escalated, because the run has no terminal. */
  readonly needsPerson: readonly string[];
  /** The steps whose agent has `full` access, with the runners of their chain (specs/agent-permissions, AC-05). */
  readonly fullAccessSteps: readonly FullAccessStep[];
}

/** One step at the level `full`: the page lists these in its confirmation every time it starts a run. */
export interface FullAccessStep {
  readonly stepId: string;
  readonly runners: readonly string[];
}

export interface StartRunRequest {
  readonly workflowId: string;
  /** The `contentHash` of a `confirmation_required` answer, to confirm that content. */
  readonly confirmedHash?: string;
  /**
   * The `contentHash` of the file whose `full` steps the person saw listed (specs/agent-permissions, AC-05). A file with
   * a `full` step and no matching value is refused with `full_access_required`.
   */
  readonly fullAccessConfirmedHash?: string;
  /**
   * Ids of readiness items the person confirmed for this run (specs/run-readiness, AC-12). They belong to the run: they
   * are passed to it and recorded with it, never written to the workflow file or remembered for the next start.
   */
  readonly confirmed?: readonly string[];
  /**
   * One list of lines for each input, as `--input` would carry them (contract 1.13). An input left out keeps its default.
   * The values are untrusted and checked by the command line before anything is written.
   */
  readonly inputs?: Readonly<Record<string, readonly string[]>>;
}

/** Why one input was refused, in one sentence (contract 1.13). */
export interface InputProblemView {
  readonly input: string;
  readonly message: string;
  /** The workflow declares no input of this name, so the form that sent it is out of date. */
  readonly unknown?: boolean;
}

/** `422`: a value breaks its declaration, or a needed one is missing (contract 1.13). */
export interface InputsInvalid extends ApiError {
  readonly code: 'inputs_invalid';
  readonly inputProblems: readonly InputProblemView[];
}

/** What the readiness of a workflow is asked with: the same ids a start would carry in `confirmed`. */
export interface ReadinessRequest {
  readonly workflowId: string;
  readonly confirmed?: readonly string[];
}

/** One line of the readiness report as the wire carries it: names and states, never a value (specs/run-readiness, AC-16). */
export interface ReadinessItemView {
  /** `<kind>:<stepId or ->:<name>`: what a confirmation names. */
  readonly id: string;
  readonly kind: string;
  readonly state: 'ready' | 'missing' | 'needs-confirmation' | 'confirmed' | 'unknown';
  /** The run would probably fail without it. It orders and marks the item; it never blocks a start. */
  readonly critical: boolean;
  readonly stepId?: string;
  readonly message: string;
  readonly how?: string;
}

/** The readiness report of a workflow on this machine; it informs and never blocks a start (specs/run-readiness, C-04). */
export interface ReadinessResponse {
  readonly items: readonly ReadinessItemView[];
  readonly criticalMissing: number;
  readonly needsConfirmation: number;
}

export interface StartRunResponse {
  /** The task id, generated by the server. Poll `GET /starts/{startId}` for the run. */
  readonly startId: string;
}

export interface ConfirmationRequired extends ApiError {
  readonly code: 'confirmation_required';
  readonly contentHash: string;
  readonly use: RunSummaryOfUse;
}

/** `409`: the file has a step at the level `full` and the person has not seen it listed (AC-05). */
export interface FullAccessRequired extends ApiError {
  readonly code: 'full_access_required';
  readonly contentHash: string;
  readonly steps: readonly FullAccessStep[];
}

export interface StartStatusResponse {
  readonly state: 'starting' | 'running' | 'failed';
  /** The trace id, once the engine has opened the trace; what `GET /runs/{id}` takes. */
  readonly runId?: string;
  /** For `failed`: the child's error stream, redacted, sanitised and cut to 2000 characters; may hold several lines. */
  readonly failure?: string;
}

export interface StopRunResponse {
  readonly state: 'stopping' | 'ended';
}

/**
 * One event of a run's stream. The server builds the snapshot with the same reducer the terminal dashboard uses
 * and sends the whole snapshot, so a repeated or a missed event cannot corrupt the page: `id` only rises.
 */
export interface RunStreamEvent {
  readonly id: number;
  readonly run: RunSnapshot;
}

/** A run that appeared or ended, on the server-wide stream. */
export interface ServerStreamEvent {
  readonly id: number;
  readonly kind: 'run_started' | 'run_ended';
  readonly run: RunSummary;
}

/** One problem of a workflow text, as `indaba validate` words it (contract 1.2). */
export interface WorkflowProblem {
  readonly message: string;
  /** 1-based, where the problem is placed in the text; absent when not even its root could be placed. */
  readonly line?: number;
  readonly column?: number;
  /** The place the sentence is about, as the parser writes it (`$.steps[0].role`); added in contract 1.3. */
  readonly path?: string;
}

export interface WorkflowSourceResponse {
  readonly workflow: WorkflowSummary;
  readonly text: string;
  /** SHA-256 of the file's bytes, lowercase hex: the `baseHash` of a later save. */
  readonly contentHash: string;
  readonly problems: readonly WorkflowProblem[];
}

export interface SaveWorkflowSourceRequest {
  readonly text: string;
  readonly baseHash: string;
}

export interface SaveWorkflowSourceResponse {
  readonly contentHash: string;
  readonly problems: readonly WorkflowProblem[];
}

export interface WorkflowChangedOnDisk extends ApiError {
  readonly code: 'changed_on_disk';
  readonly current: { readonly text: string; readonly contentHash: string };
}

export interface CheckWorkflowRequest {
  readonly text: string;
}

/** `POST /workflows/new` (contract 1.11, specs/assistant-goal-first): a workflow that is not a file yet. */
export interface CreateWorkflowRequest {
  readonly name: string;
  readonly text: string;
}

export interface CreateWorkflowResponse {
  readonly workflow: WorkflowSummary;
  readonly contentHash: string;
  readonly problems: readonly WorkflowProblem[];
}

export interface WorkflowCheckResponse {
  readonly problems: readonly WorkflowProblem[];
}

/** A value as JSON carries it (contract 1.3, specs/web-app-editing-forms). */
export type JsonValue = null | boolean | number | string | readonly JsonValue[] | JsonObject;
export interface JsonObject {
  readonly [key: string]: JsonValue;
}

/** Keys and indexes from the root of a workflow file: `['steps', 0, 'role']`. */
export type WorkflowPath = readonly (string | number)[];

/** One change of a workflow text, as `WorkflowDocument` of `@indaba/engine` makes it. */
export type WorkflowEdit =
  | { readonly op: 'set'; readonly path: WorkflowPath; readonly value: JsonValue }
  | { readonly op: 'remove'; readonly path: WorkflowPath }
  | { readonly op: 'addStep'; readonly step: JsonObject; readonly after?: string }
  | { readonly op: 'removeStep'; readonly id: string }
  | { readonly op: 'moveStep'; readonly id: string; readonly after?: string };

export interface EditWorkflowRequest {
  readonly text: string;
  /** Applied in order; empty reads the text without changing it. */
  readonly edits: readonly WorkflowEdit[];
}

export interface WorkflowEditResponse {
  /** The text after the edits. */
  readonly text: string;
  /** The document as plain JSON: what the form shows. */
  readonly value: JsonObject;
  /** The problems of `text`, as the check gives them, each with its `path`. */
  readonly problems: readonly WorkflowProblem[];
}

/** `422`: the text cannot be read as a workflow document. */
export interface WorkflowNotEditable extends ApiError {
  readonly code: 'not_editable';
}

/** `422`: one edit was refused; nothing was changed. */
export interface WorkflowEditRefused extends ApiError {
  readonly code: 'edit_refused';
  /** The index in `edits` of the edit refused. */
  readonly index: number;
  /** The path the refusal is about, when it is about one. */
  readonly path?: string;
}

/** What one permission level means for one runner: enforcement words and a note id, never English (AC-16). */
export interface CatalogPermissionView {
  readonly mode: 'native' | 'acp' | 'after' | 'none' | 'unsupported';
  readonly scope: 'acp' | 'guard' | 'none';
  readonly note: string;
}

/** `CatalogPermissions` of the extension contracts, as the page receives it. */
export type CatalogPermissionsView = Readonly<Record<'read' | 'edit' | 'full', CatalogPermissionView>>;

/** A name and one line, as the catalog lists a runner, a guard type or an arbiter. */
export interface CatalogEntry {
  readonly name: string;
  readonly description: string;
  /** Runners only: what each level means for this runner, as ids a front end puts in words (AC-16). */
  readonly permissions?: CatalogPermissionsView;
}

/** What this installation offers a workflow: `Catalog` of `@indaba/engine`, version 1, as the page receives it. */
export interface EditorCatalog {
  readonly catalog: 1;
  readonly runners: readonly CatalogEntry[];
  readonly guards: readonly CatalogEntry[];
  readonly arbiters: readonly CatalogEntry[];
  readonly voters: readonly CatalogEntry[];
  readonly prompts: readonly CatalogEntry[];
  readonly values: {
    readonly decisionTypes: readonly string[];
    readonly isolation: readonly string[];
    readonly failureActions: readonly string[];
    readonly mcpPolicies: readonly string[];
    readonly promptAdditions: readonly string[];
  };
}

export interface EditorResponse {
  /** `workflowJsonSchema()`: JSON Schema draft 2020-12 of the workflow file. */
  readonly schema: JsonObject;
  readonly catalog: EditorCatalog;
}
