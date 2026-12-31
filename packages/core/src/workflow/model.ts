import { IndabaError } from '../errors/index.js';
import type { BoardKind } from '../mesh/board.js';
import type { InputDefinition } from './inputs.js';

export const DecisionType = {
  /** Every participant must agree. */
  Consensus: 'consensus',
  /** More than half of the participants must agree. */
  Majority: 'majority',
} as const;
export type DecisionType = (typeof DecisionType)[keyof typeof DecisionType];

export const FailureAction = {
  RetryStep: 'retry_step',
  Escalate: 'escalate',
  Fail: 'fail',
} as const;
export type FailureAction = (typeof FailureAction)[keyof typeof FailureAction];

/** Guard types Indaba ships. A guard type is an open string: a plugin registers its own without touching core. */
export const GuardType = {
  ReplyIsJson: 'reply_is_json',
  GitDiffEmpty: 'git_diff_empty',
  /** The worktree diff may only touch the allowed globs (`paths`). */
  DiffWithinScope: 'diff_within_scope',
  /** Pre-existing matched files may not be modified, deleted or replaced; new files are allowed. */
  Frozen: 'frozen',
} as const;
export type GuardType = string;

export const PermissionMode = {
  Allow: 'allow',
  Deny: 'deny',
} as const;
export type PermissionMode = (typeof PermissionMode)[keyof typeof PermissionMode];

/**
 * How much a step's agent may do (specs/agent-permissions, AC-02). `ask` is reserved and is not a member: the parser
 * rejects it with a message that says so.
 */
export const PermissionLevel = {
  Read: 'read',
  Edit: 'edit',
  Full: 'full',
} as const;
export type PermissionLevel = (typeof PermissionLevel)[keyof typeof PermissionLevel];

/**
 * What a step's agent may touch. Absent on a step means the runner's own defaults. `level` is written by the author;
 * a block with no `level` behaves as it always did (AC-13).
 */
export interface StepPermissions {
  readonly level?: PermissionLevel;
  readonly fsRead: readonly string[];
  readonly fsWrite: readonly string[];
  readonly terminal: PermissionMode;
}

/** `write_file`: the step asks a model without tools for one file, as a task packet says (specs/single-file-write). */
export interface WriteFileSpec {
  /** The task packet, relative to the step's directory. */
  readonly packet: string;
}

/** An agent for a protocol runner: a named preset, or a literal command and arguments. */
export interface AgentSpec {
  readonly preset?: string;
  readonly command?: readonly string[];
  /** The agent's own id for how to log in (from its `authMethods`), e.g. `oauth-personal`. */
  readonly auth?: string;
}

export const Isolation = {
  None: 'none',
  GitWorktree: 'git_worktree',
} as const;
export type Isolation = (typeof Isolation)[keyof typeof Isolation];

export const McpPolicy = {
  /** A step that needs a server its runner cannot provide is refused before the run starts. */
  Required: 'required',
  /** The step runs without a server its runner cannot provide. */
  Optional: 'optional',
} as const;
export type McpPolicy = (typeof McpPolicy)[keyof typeof McpPolicy];

/**
 * A Model Context Protocol server a step may use: either a local process (`command`) or a
 * remote endpoint (`url`). The values are operator-authored and may carry secrets, so nothing
 * here is ever logged or put into a span; only `name` is.
 */
export interface McpServerDefinition {
  readonly name: string;
  readonly command?: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly url?: string;
}

export interface GuardDefinition {
  readonly type: GuardType;
  readonly paths: readonly string[];
  /** Optional workflow input name supplying `<relative-path>: <reason>` waivers (specs/frozen-guard, AC-10). */
  readonly waiveFromInput?: string;
  /** For a guard that reads the reply: the top-level keys it must have (specs/reply-check). */
  readonly keys?: readonly string[];
}

export interface OnFailure {
  readonly action: FailureAction;
  readonly target?: string;
  readonly maxRetries: number;
}

export interface RoleDefinition {
  readonly name: string;
  readonly runner: string;
  /** Tried in order when the primary runner could not run at all. */
  readonly fallbackRunners?: readonly string[];
  readonly agent?: AgentSpec;
  readonly model?: string;
  /** Names of MCP servers every step of this role may use. */
  readonly mcp: readonly string[];
  /** The block of this role, used by an agent step that has none of its own (AC-01). */
  readonly permissions?: StepPermissions;
  /** The files this role's steps get inlined into their prompt, key by key unless a step overrides one (specs/context-selection, AC-02). */
  readonly context?: ContextSpec;
}

/** The least, the most and the usual bytes a step's selected context may total (specs/context-selection, AC-01). */
export const MIN_CONTEXT_MAX_BYTES = 256;
export const MAX_CONTEXT_MAX_BYTES = 1_048_576;
export const DEFAULT_CONTEXT_MAX_BYTES = 32_768;

/**
 * What `context:` on a role or a step says, as written: every key is optional, and a key that is absent is inherited
 * (specs/context-selection, AC-01, AC-02). A path may end in `#<heading-slug>`.
 */
export interface ContextSpec {
  readonly files?: readonly string[];
  readonly inlineArtifacts?: boolean;
  readonly maxBytes?: number;
}

export const SHELL_RUNNER = 'shell';

/** `StepDefinition.board`: the parsed form of the workflow field. */
export interface StepBoard {
  /** Absent: the step reads nothing. */
  readonly read?: { readonly steps?: readonly string[]; readonly kinds?: readonly BoardKind[] };
  /** `[]` when the field has no `post`: the reply is not scanned. */
  readonly post: readonly BoardKind[];
  /** 4000 when the field has no `digest_chars`. */
  readonly digestChars: number;
}

export interface StepDefinition {
  readonly id: string;
  /** The text and path inputs the goal refers to, in order of first reference; the prompt lists exactly these (AC-10). Absent when none. */
  readonly goalInputs?: readonly string[];
  readonly role?: string;
  readonly runner?: string;
  readonly fallbackRunners?: readonly string[];
  readonly agent?: AgentSpec;
  readonly permissions?: StepPermissions;
  readonly goal: string;
  readonly dependsOn: readonly string[];
  readonly inputArtifacts: readonly string[];
  readonly outputs: readonly string[];
  readonly commands: readonly string[];
  readonly guards: readonly GuardDefinition[];
  readonly isolation: Isolation;
  readonly onFailure?: OnFailure;
  readonly consensusWith: readonly string[];
  readonly decisionType?: DecisionType;
  /** Who settles a debate that fails: the name of a registered adjudicator, such as "human". */
  readonly arbiter?: string;
  /** Names of MCP servers this step may use, besides its role's. */
  readonly mcp: readonly string[];
  /** Absent means the workflow default. */
  readonly mcpPolicy?: McpPolicy;
  /** Absent: nothing is read from the board and no reply is scanned. */
  readonly board?: StepBoard;
  /**
   * The step's own limit, in seconds, for each call of a runner and each command of a shell step. Absent means the run's
   * `--timeout`, then 900 (specs/step-stalls, AC-01).
   */
  readonly timeoutSeconds?: number;
  /**
   * Stop an attempt that shows no activity for `afterSeconds`, and run it again up to `retries` times (specs/step-stalls,
   * AC-04 to AC-09). Absent means no silence limit, as before.
   */
  readonly stall?: StallPolicy;
  /**
   * The paths or globs a shell step touches, in place of the intent an agent step declares (specs/parallel-steps, AC-10).
   * Only a shell step may set it.
   */
  readonly touches?: readonly string[];
  /**
   * The key of an artifact holding a list the plan produced: the step is a template and the run adds one instance per
   * item (specs/step-fanout, AC-01). Absent on an ordinary step and on every instance.
   */
  readonly forEach?: string;
  readonly writeFile?: WriteFileSpec;
  /** The files and artifacts inlined into this step's prompt (specs/context-selection, AC-01); absent: the role's, if any. */
  readonly context?: ContextSpec;
}

/** The largest `timeout_seconds` a step may set: one day (specs/step-stalls, AC-01). */
export const MAX_TIMEOUT_SECONDS = 86400;

/** What a step's `stall` block means (specs/step-stalls, AC-04). `retries` is 0 when the file does not say. */
export interface StallPolicy {
  readonly afterSeconds: number;
  readonly retries: number;
}

/**
 * The shortest silence a step may ask for. A healthy 75 second tool call of the `claude-code` stream was measured sending
 * events 30 seconds apart, so a lower limit would stop working calls (specs/step-stalls, C-05, research.md).
 */
export const MIN_STALL_SECONDS = 60;
export const MAX_STALL_SECONDS = 3600;
export const MAX_STALL_RETRIES = 3;

export interface WorkflowDefinition {
  readonly version: string;
  readonly name: string;
  readonly artifacts: Readonly<Record<string, string>>;
  readonly roles: Readonly<Record<string, RoleDefinition>>;
  readonly steps: readonly StepDefinition[];
  readonly mcpServers: Readonly<Record<string, McpServerDefinition>>;
  readonly defaultMcpPolicy: McpPolicy;
  /** `defaults.permissions`: used by an agent step whose step and role have no block (AC-01). */
  readonly defaultPermissions?: StepPermissions;
  /**
   * `max_parallel`: the most steps this workflow lets run at once. It can lower the run's limit, never raise it
   * (specs/parallel-steps, AC-03).
   */
  readonly maxParallel?: number;
  /** `max_waits`: how often a step may be put back before it is admitted alone; lowers the configured value (AC-03). */
  readonly maxWaits?: number;
  /** `requires`: what a run needs that Indaba cannot infer (specs/run-readiness, AC-07). */
  readonly requires?: readonly Requirement[];
  /** `inputs`: what the workflow asks of the person who runs it (specs/workflow-inputs, AC-01); absent when the file has none. */
  readonly inputs?: Readonly<Record<string, InputDefinition>>;
  /** The declared inputs no step refers to, in declaration order (AC-08): `validate` and `plan` warn about them. */
  readonly unusedInputs?: readonly string[];
  /** `owners`: role name to project-relative paths or globs that only that role may change (specs/path-ownership, AC-01). */
  readonly owners?: Readonly<Record<string, readonly string[]>>;
}

/** One declared need of a workflow. Shown to the person before the run; it never stops a start. */
export interface Requirement {
  readonly kind: 'env' | 'file' | 'tool' | 'account' | 'decision' | 'asset';
  readonly name: string;
  readonly description: string;
  readonly how?: string;
  readonly critical?: boolean;
}

export const MAX_REQUIREMENT_DESCRIPTION = 300;
export const MAX_REQUIREMENT_HOW = 500;

/** Fills every collection and scalar default so callers only state what differs. */
export function defineStep(init: Partial<StepDefinition> & { readonly id: string }): StepDefinition {
  return {
    goal: '',
    dependsOn: [],
    inputArtifacts: [],
    outputs: [],
    commands: [],
    guards: [],
    isolation: Isolation.None,
    consensusWith: [],
    mcp: [],
    ...init,
  };
}

export function isShellStep(step: StepDefinition): boolean {
  return step.runner === SHELL_RUNNER;
}

export function isConsensusStep(step: StepDefinition): boolean {
  return step.decisionType !== undefined || step.consensusWith.length > 0;
}

export function stepOf(workflow: WorkflowDefinition, id: string): StepDefinition {
  const step = workflow.steps.find((s) => s.id === id);
  if (step === undefined) {
    throw new IndabaError(`Unknown step "${id}".`);
  }
  return step;
}

export function roleOf(workflow: WorkflowDefinition, name: string): RoleDefinition {
  const role = Object.hasOwn(workflow.roles, name) ? workflow.roles[name] : undefined;
  if (role === undefined) {
    throw new IndabaError(`Unknown role "${name}".`);
  }
  return role;
}
