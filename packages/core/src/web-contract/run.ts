/**
 * The data shapes of a run as the local web view and the terminal dashboard read it. Declarations only: no value,
 * no import, so the page (which may import no `node:` module) and the server share one source. The functions that
 * build them from the trace files stay in `@indaba/engine`.
 */

export type RunStatus = 'running' | 'completed' | 'failed' | 'escalated' | 'cancelled' | 'unknown';

/**
 * What the agent runs of a run cost, where known. `usd` adds up only the calls that had a price; `unknown` counts the
 * calls that had none, so a view says `unknown` or `at least` instead of a number the data does not support.
 */
export interface RunCost {
  readonly usd: number;
  /** Finished model calls with no price. */
  readonly unknown: number;
  /** Finished model calls; shell commands are not counted. */
  readonly calls: number;
}

export interface RunSummary {
  readonly runId: string;
  readonly startedAt: string | undefined;
  readonly status: RunStatus;
  /** The workflow's name, as the run recorded it; undefined when the run does not say. */
  readonly workflow: string | undefined;
  /** The same cost the run's own view adds up, so the list and the run cannot disagree. */
  readonly cost: RunCost;
  /** The end time of a finished run; absent for a running run and for a trace with no end (specs/runs-screen-redesign). */
  readonly endedAt?: string | undefined;
  /** The id of the step that was running, failed or escalated; absent when the trace does not say. */
  readonly stoppedAt?: string | undefined;
  /** At most 80 characters of the goal the run recorded; absent when it recorded none. */
  readonly goal?: string | undefined;
}

export interface RunnerView {
  readonly spanId: string;
  readonly name: string;
  /**
   * What the call was asked to do, as the span recorded it (`indaba.label`): for a shell command its command line, for an
   * agent call the runner's name. Redacted by the engine, cleaned and cut at 200 characters, and still untrusted, so a view
   * draws it as text only. Absent in a trace that did not record it.
   */
  readonly label?: string | undefined;
  /** `invoke_agent` for an agent, `execute_tool` for a shell command. */
  readonly operation: string;
  readonly status: 'running' | 'ok' | 'error';
  readonly startedAt: string;
  readonly endedAt: string | undefined;
  readonly exitCode: number | undefined;
  /** The model that ran, as far as known: the one the tool reported, or the one asked for when it reported none. */
  readonly model: string | undefined;
  /**
   * The model the call asked for, set only when the tool also reported the one it ran, so the two can be compared
   * (specs/model-mismatch-notice). Absent in a trace written before that feature.
   */
  readonly requestedModel?: string | undefined;
  /** What the runner or the pricing table gave. Undefined means unknown, never zero. */
  readonly costUsd: number | undefined;
  readonly inputTokens: number | undefined;
  readonly outputTokens: number | undefined;
  /** The part of `outputTokens` the provider said went on reasoning; already inside `outputTokens`. Undefined when unreported. */
  readonly reasoningTokens?: number | undefined;
  /** The debate round of this call, from `indaba.mesh.round`; absent outside a debate or in an older trace. */
  readonly round?: number | undefined;
  /** The debate participant (its role) of this call, from `indaba.mesh.participant`. */
  readonly participant?: string | undefined;
}

/** One runner call's output, in the order the calls started (specs/message-rendering, AC-01). */
export interface OutputBlockView {
  /** The call's span: the `spanId` of one of the step's `runners`. */
  readonly spanId: string;
  /** Complete lines, oldest first. */
  readonly lines: readonly string[];
  /** The line being written, with no newline yet; ended when the call ends. */
  readonly partialLine: string;
}

export interface SkippedRunnerView {
  readonly runner: string;
  readonly reason: string;
}

/** One go at a step: it begins when the step enters `RUNNING` and ends at `FAILED`, `ESCALATED` or `COMPLETED`. */
export interface AttemptView {
  /** 1 for the first time the step ran. */
  readonly attempt: number;
  readonly startedAt: string;
  /** Undefined while the attempt has not ended. */
  readonly endedAt: string | undefined;
  /** The latest state the step reached in this attempt, as the engine names it. */
  readonly outcome: string;
  /** Why it failed or escalated, when the engine said. */
  readonly reason: string | undefined;
  /** The model's reasoning during this attempt, redacted, when the runner streamed any. Bounded like the output. */
  readonly thought?: string | undefined;
}

export interface StepView {
  readonly id: string;
  /** The state the step last moved to, as the engine names it (`PENDING`, `RUNNING`, ...). */
  readonly status: string;
  /** How many times it entered `RUNNING`. */
  readonly attempts: number;
  /** The attempts, oldest first, the current one last: a bounded number, the newest kept. */
  readonly history: readonly AttemptView[];
  /** Why it last moved, when the engine said (a failure, an escalation). Cleared when it runs again. */
  readonly reason: string | undefined;
  readonly startedAt: string | undefined;
  readonly endedAt: string | undefined;
  readonly runners: readonly RunnerView[];
  readonly skipped: readonly SkippedRunnerView[];
  /** Finished tool calls of an ACP agent, by kind. */
  readonly toolCalls: Readonly<Record<string, number>>;
  readonly permissions: { readonly allowed: number; readonly rejected: number };
  readonly consensus: { readonly outcome: string; readonly rounds: number } | undefined;
  /** Complete lines, oldest first, a bounded number. */
  readonly output: readonly string[];
  /** The line being written, with no newline yet. */
  readonly partialLine: string;
  /** The output again, one block per call; absent in a view built before message-rendering. Bounded with `output`. */
  readonly blocks?: readonly OutputBlockView[];
  /** Blocks dropped from the front to keep the bound; absent or 0 when none were. */
  readonly blocksDropped?: number;
  /** Output stopped being stored for the run (the allowance ran out). */
  readonly outputTruncated: boolean;
  /** The model's reasoning, redacted: complete lines, oldest first, a bounded number. Apart from `output`. */
  readonly thoughts: readonly string[];
  /** The reasoning line being written, with no newline yet. */
  readonly partialThought: string;
  /**
   * The step this one was put back to wait for, while it waits (specs/parallel-steps, AC-13 and AC-30). Set when the wait begins
   * and cleared when the step is admitted, reset or the run ends. Absent or undefined: not waiting. If the step is put back again
   * for another blocker, the first one stays until the wait ends.
   */
  readonly waitingFor?: string | undefined;
}

/** Where a step's failure leads, as the workflow declared it (`on_failure`). */
export interface StepFailureRoute {
  /** `retry_step`, `escalate` or `fail`. */
  readonly action: string;
  /** The step that runs again, for `retry_step`. */
  readonly target: string | undefined;
  readonly maxRetries: number;
}

/**
 * One step of the workflow as the run recorded it when it started: what it waits for and where a failure leads. Known
 * for every step, including those that have not run, so a view can draw the whole graph from the first moment.
 */
export interface StepStructure {
  readonly id: string;
  /** The steps it waits for (`depends_on`), in the order the workflow lists them. */
  readonly dependsOn: readonly string[];
  /** Undefined when the step sets no `on_failure` (a failure then ends the run as failed). */
  readonly onFailure: StepFailureRoute | undefined;
  /** The id of the step that was expanded into this one (specs/step-fanout, AC-07); absent for a step of the workflow file. */
  readonly expandedFrom?: string;
}

/** One change request to a path owner as shown in run views (specs/path-ownership, AC-16). */
export interface OwnershipRequestView {
  readonly id: string;
  readonly stepId: string;
  readonly owner: string;
  readonly status: 'open' | 'accepted' | 'rejected' | 'failed' | 'withdrawn';
  readonly startedAt: string;
  readonly endedAt?: string | undefined;
}

/** What a span id belongs to; internal to the reducer that builds {@link RunState}. */
export interface SpanOwner {
  readonly kind: 'root' | 'step' | 'runner' | 'wait' | 'ownership' | 'other';
  readonly stepId: string | undefined;
}

export interface RunState {
  readonly traceId: string | undefined;
  readonly taskId: string | undefined;
  readonly workflow: string | undefined;
  readonly status: RunStatus;
  readonly startedAt: string | undefined;
  readonly endedAt: string | undefined;
  /** The time of the latest record, for the elapsed time of a run that has not ended. */
  readonly lastAt: string | undefined;
  readonly steps: readonly StepView[];
  /**
   * The workflow's steps in the order the engine runs them, with their edges, as recorded when the run started.
   * Undefined for a run recorded before Indaba wrote it, or when the record could not be read: a view then shows the
   * steps in `steps` in order and says the structure is unknown.
   */
  readonly structure: readonly StepStructure[] | undefined;
  /** What the agent runs cost, where known. */
  readonly cost: RunCost;
  /** Reasoning tokens summed over the spans that reported them; null, never 0, when none did. */
  readonly reasoningTokens: number | null;
  /** Lines the view could not make sense of, newest last. */
  readonly notes: readonly string[];
  /** Open and settled ownership requests of the run (specs/path-ownership, AC-16); absent when none occurred. */
  readonly ownershipRequests?: readonly OwnershipRequestView[];
  /** span id to what it belongs to; internal to the reducer. */
  readonly owners: Readonly<Record<string, SpanOwner>>;
}

/** What the web view receives of a run: {@link RunState} without the reducer's internal bookkeeping. */
export type RunSnapshot = Omit<RunState, 'owners'>;
