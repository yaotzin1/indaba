import type { SpanAttributes, TokenUsage } from '../observability/index.js';
import type { AgentSpec, McpServerDefinition, PermissionLevel, StepPermissions } from '../workflow/model.js';

export interface RunRequest {
  readonly prompt: string;
  readonly workdir: string;
  readonly model?: string;
  /** Defaults to 900 when absent; runners apply it. */
  readonly timeoutSeconds?: number;
  /**
   * Stop the attempt after this many seconds without activity and return a result with `stalled: true`. Only a runner that
   * implements `StallCapable` honours it; the engine sets it only for a step with a `stall` block, so an absent value means
   * no silence limit (specs/step-stalls, AC-05).
   */
  readonly stallSeconds?: number;
  readonly env?: Readonly<Record<string, string>>;
  /** Receives output as it streams. */
  readonly onOutput?: (chunk: string) => void;
  /**
   * Receives the model's reasoning as it streams, when the transport carries it separately. Never part of
   * `RunResult.output` and never read by the engine's parsers: it is for people watching a run.
   */
  readonly onThought?: (chunk: string) => void;
  /** Servers the runner is asked to make available; only honoured by runners whose capability is Injected. */
  readonly mcpServers?: readonly McpServerDefinition[];
  /** What the step may touch. Runners that cannot enforce it ignore it; the scope guard still applies. */
  readonly permissions?: StepPermissions;
  /**
   * The level the step wrote, or the one a run bound gave it (specs/agent-permissions, AC-07). Absent for a step with no
   * level, which keeps its runner's behaviour. Runners that do not implement `PermissionCapable` ignore it.
   */
  readonly permissionLevel?: PermissionLevel;
  /**
   * Ask for a call in which the model uses no tool and reads no file (specs/workflow-assistant, AC-10). Only a runner
   * that declares `ToolFreeCapable` honours it; a caller checks with `canRunWithoutTools` before it relies on it.
   */
  readonly withoutTools?: boolean;
  /** Which agent an agent-protocol runner should start; other runners ignore it. */
  readonly agent?: AgentSpec;
  /**
   * Things worth recording about this run (a tool call, a permission decision), added to the run's
   * span by the engine. Names and counts only: never prompts, paths, file content or secrets.
   */
  readonly onEvent?: (name: string, attributes?: SpanAttributes) => void;
}

export const DEFAULT_TIMEOUT_SECONDS = 900;

export type ToolCallKind = 'read' | 'search' | 'shell';
export type ToolCallOutcome = 'ok' | 'error' | 'refused' | 'unknown';

/** 1-based line numbers, as the tool gave them. */
export interface LineRange {
  readonly start: number;
  readonly end?: number;
}

/**
 * One file read, search or shell call an agent's tool reported (specs/agent-call-records). Every string is untrusted
 * output of a model: it is data, and no path in it is ever opened. No tool output and no file content is held.
 */
export interface ToolCallRecord {
  /** The tool's own name; for ACP, which names none, the protocol's kind. */
  readonly tool: string;
  readonly kind: ToolCallKind;
  readonly paths?: readonly string[];
  readonly pattern?: string;
  readonly command?: string;
  readonly requestedRange?: LineRange;
  readonly returnedRange?: LineRange;
  readonly outcome: ToolCallOutcome;
}

export interface ToolCallReport {
  /** False when the stream ended early, held a skipped line or held a call with no result. */
  readonly complete: boolean;
  readonly calls: readonly ToolCallRecord[];
  /** Calls seen beyond `MAX_TOOL_CALLS` and not held. */
  readonly omitted?: number;
}

/** The most tool calls one result holds. */
export const MAX_TOOL_CALLS = 1000;

export interface RunResultInit {
  readonly exitCode: number;
  readonly output: string;
  readonly errorOutput?: string;
  readonly usage?: TokenUsage;
  readonly durationMs?: number;
  readonly model?: string;
  /** USD cost the provider or agent itself reported. Never computed from anything else. */
  readonly reportedCostUsd?: number;
  /** True when the runner stopped the attempt for silence (specs/step-stalls, AC-05). */
  readonly stalled?: true;
  /** True when the provider cut the reply off at its length limit (specs/single-file-write, AC-06). */
  readonly truncated?: true;
  /** The tool calls the runner's tool reported. Absent means the runner does not say, which differs from none. */
  readonly toolCalls?: ToolCallReport;
  /** True when the tool's stream did not finish, so the output may not be the whole answer. */
  readonly partial?: true;
  /** True when the output is raw stream lines, which can hold tool data; the engine records no reply file for it. */
  readonly outputUnreadable?: true;
}

export class RunResult {
  readonly exitCode: number;
  readonly output: string;
  readonly errorOutput: string;
  readonly usage?: TokenUsage;
  readonly durationMs: number;
  readonly model?: string;
  readonly reportedCostUsd?: number;
  /** Present, and true, only when the attempt was stopped for silence. It is also a failed result (a non-zero exit code). */
  readonly stalled?: true;
  readonly truncated?: true;
  readonly toolCalls?: ToolCallReport;
  readonly partial?: true;
  readonly outputUnreadable?: true;

  constructor(init: RunResultInit) {
    this.exitCode = init.exitCode;
    this.output = init.output;
    this.errorOutput = init.errorOutput ?? '';
    this.durationMs = init.durationMs ?? 0;
    if (init.usage !== undefined) {
      this.usage = init.usage;
    }
    if (init.model !== undefined) {
      this.model = init.model;
    }
    if (init.reportedCostUsd !== undefined) {
      this.reportedCostUsd = init.reportedCostUsd;
    }
    if (init.stalled === true) {
      this.stalled = true;
    }
    if (init.truncated === true) {
      this.truncated = true;
    }
    if (init.toolCalls !== undefined) {
      this.toolCalls = init.toolCalls;
    }
    if (init.partial === true) {
      this.partial = true;
    }
    if (init.outputUnreadable === true) {
      this.outputUnreadable = true;
    }
  }

  succeeded(): boolean {
    return this.exitCode === 0;
  }

  /** Stderr when present, otherwise stdout: the part worth showing after a failure. */
  failureText(): string {
    return (this.errorOutput.trim() !== '' ? this.errorOutput : this.output).trim();
  }
}

export interface Runner {
  /** The name workflows use to select this runner, e.g. "claude-code". */
  readonly name: string;
  /** One line a wizard shows next to the name (specs/workflow-editor, AC-11). Optional; a plugin may give one. */
  readonly description?: string;
  run(request: RunRequest, signal?: AbortSignal): Promise<RunResult>;
}

export interface SkippedRunner {
  readonly runner: string;
  readonly reason: string;
}

export interface RunnerChainOwner {
  readonly runner: string;
  readonly fallbackRunners?: readonly string[];
}

/** The runners to try, in order: the primary, then each fallback. A runner is listed once. */
export function runnerChain(owner: RunnerChainOwner): readonly string[] {
  return [...new Set([owner.runner, ...(owner.fallbackRunners ?? [])])];
}
