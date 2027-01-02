import { lstat, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import type {
  AdjudicatorRegistry,
  Clock,
  ConsensusResult,
  EventDispatcher,
  FrozenWaiver,
  GuardBaseline,
  Intent,
  ParticipantCall,
  PromptByteBreakdown,
  ResolvedInputs,
  RulingRequest,
  RunBoard,
  Runner,
  RunRequest,
  SkippedRunner,
  Span,
  SpanAttributes,
  StepDefinition,
  WorkflowDefinition,
} from '@indaba/core';
import {
  AgentMessage,
  BoardKind,
  buildDigest,
  ConsensusArbiter,
  ConsensusOutcome,
  canRunWithoutTools,
  checkJsonReply,
  createStreamRedactor,
  DagBuilder,
  DEFAULT_READ_KINDS,
  DEFAULT_TIMEOUT_SECONDS,
  DecisionType,
  EnforcementMode,
  EnforcementScope,
  failureTail,
  type GuardDefinition,
  GuardResult,
  GuardType,
  INTENT_INSTRUCTION,
  IndabaError,
  isConsensusStep,
  isPermissionCapable,
  isShellStep,
  McpUnavailableError,
  MessageType,
  ownershipIntentInstruction,
  PermissionLevel,
  parseBoardLines,
  parseFileReply,
  parseFrozenWaivers,
  parseIntent,
  permissionCapabilitiesOf,
  promptByteAttributes,
  REDACTED,
  REPLY_CLOSING,
  REPLY_OPENING,
  Ruling,
  RulingSource,
  RunnerChainExhaustedError,
  RunnerError,
  RunnerParticipant,
  RunnerUnavailableError,
  RunResult,
  resolveStepContext,
  SHELL_RUNNER,
  SpanStatus,
  StepOutput,
  StepThought,
  stepTimeoutSeconds,
  Tracer,
  utf8Bytes,
  WorkspaceError,
} from '@indaba/core';
import { type DiscussionStore, discussionOf, unfinishedDiscussionOf } from '../arbiter/discussions.js';
import type { DecisionLedger, MemoKey } from '../arbiter/ledger.js';
import {
  rulingMarkdown,
  transcriptMarkdown,
  type Unfinished,
  unfinishedTranscriptMarkdown,
  writeDebateArtifact,
} from '../arbiter/records.js';
import { type ContextRead, readContext } from '../context/reader.js';
import { frozenReportOf } from '../guard/frozen-guard.js';
import type { GuardRegistry } from '../guard/registry.js';
import { buildInputsSection } from '../inputs/section.js';
import { SystemClock } from '../observability/system.js';
import type { CallRecorder } from '../trace/call-records.js';
import { createSanitizer, sanitize } from '../trace/sanitize.js';
import { Git } from '../workspace/git.js';
import { inRepository, ReadBaseline } from '../workspace/read-baseline.js';
import type { RunnerPlan } from './chain.js';
import { effectiveGuards, planForRole, planForStep } from './chain.js';
import type { McpIssue, McpResolution, RunnerLookup } from './mcp.js';
import { McpPlanner } from './mcp.js';
import { StepOutcome } from './outcome.js';
import { checkPermissions, type PermissionFinding } from './permissions.js';
import { PromptBuilder } from './prompt-builder.js';
import { checkStalls, type StallFinding } from './stall.js';
import { checkTarget, loadPacket, type Refused, type WriteRefusal, writeTarget } from './write-file.js';

export interface StepExecutorOptions {
  /** When given, each chunk a runner streams is also dispatched as a `StepOutput` event. */
  readonly events?: EventDispatcher;
  readonly runners: RunnerLookup;
  readonly guards: GuardRegistry;
  readonly tracer: Tracer;
  readonly prompts?: PromptBuilder;
  readonly arbiter?: ConsensusArbiter;
  readonly timeoutSeconds?: number;
  /** Who can settle a debate that fails, by the name a step's `arbiter` uses. */
  readonly adjudicators?: AdjudicatorRegistry;
  /** Where rulings are kept and looked up. Without it nothing is remembered. */
  readonly ledger?: DecisionLedger;
  /** Times a ruling. */
  readonly clock?: Clock;
  /** Applied to a debate's text before it is written to a file. */
  readonly redact?: (text: string) => string;
  /** Keeps the messages of each debate under its run, for a viewer. Without one, only the transcript artifact is written. */
  readonly discussions?: DiscussionStore;
  /** The checked inputs of the run (specs/workflow-inputs): a step whose goal names a text or path input gets them as data in its prompt. */
  readonly inputs?: ResolvedInputs;
  /**
   * Keeps the whole reply and the reported tool calls of each agent call (specs/agent-call-records). Without one nothing
   * is written and the call's span says nothing about either.
   */
  readonly callRecords?: CallRecorder;
}

/**
 * What a debate produced, filled by the executor for a caller that needs more than the outcome (the negotiation of steps that
 * run side by side, specs/parallel-steps): the transcript, and the ruling when the arbiter settled it.
 */
export interface DebateObserver {
  result?: ConsensusResult;
  ruling?: Ruling;
}

export interface StepRunOptions {
  /** The run's board and this attempt's number (1 for the first). Absent: no digest, no scan, no entries. */
  readonly board?: RunBoard | undefined;
  readonly attempt?: number | undefined;
  readonly feedback?: string | undefined;
  readonly onOutput?: ((chunk: string) => void) | undefined;
  readonly signal?: AbortSignal | undefined;
  /** The contract the step's negotiation agreed, as the prompt section it carries (specs/parallel-steps, AC-15). */
  readonly contract?: string | undefined;
  /** Receives the transcript and ruling of a debate step. */
  readonly debate?: DebateObserver | undefined;
  /** The step's baseline, so that the engine's own writes during the step are not held against it. */
  readonly baseline?: ReadBaseline | undefined;
  /** Settled ownership outcomes and earlier own-path diff for an AC-07 continuation or intent repeat (specs/path-ownership). */
  readonly ownershipContext?: string | undefined;
}

const BOARD_KIND_OF: Record<MessageType, BoardKind> = {
  [MessageType.Proposal]: BoardKind.Proposal,
  [MessageType.Critique]: BoardKind.Critique,
  [MessageType.Agreement]: BoardKind.Agreement,
  [MessageType.Question]: BoardKind.Question,
  [MessageType.ToolIntent]: BoardKind.ToolIntent,
};

function rulingLine(ruling: Ruling): string {
  return ruling.note === '' ? ruling.verdict : `${ruling.verdict}: ${ruling.note}`;
}

function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** The number of keys written in a valid JSON text: the strings that a colon follows. */
function countWrittenKeys(json: string): number {
  let keys = 0;
  for (const match of json.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"(\s*:)?/g)) {
    if (match[1] !== undefined) {
      keys += 1;
    }
  }
  return keys;
}

/**
 * A JSON text with its secrets removed that is still JSON: the redaction is applied to each key and value, because over
 * the whole text its shapes can cut through quotes and braces. A text with nothing to remove is returned as it came,
 * unless it repeats a key: parsing keeps only the last value, so the earlier ones would be stored unread.
 * `undefined` when it cannot be rewritten (nested too deep).
 */
function redactedJson(json: string, redact: (text: string) => string): string | undefined {
  let parsedKeys = 0;
  const clean = (key: string, value: unknown): unknown => {
    if (typeof value === 'string') {
      // A header's value is a credential whatever it looks like, as it is in the redaction of a dump.
      return /^(proxy-)?authorization$/i.test(key) ? REDACTED : redact(value);
    }
    if (typeof value === 'number') {
      return redact(String(value)) === String(value) ? value : REDACTED;
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return value;
    }
    const entries = Object.entries(value);
    parsedKeys += entries.length;
    return Object.fromEntries(entries.map(([name, held]) => [redact(name), held]));
  };
  try {
    const parsed: unknown = JSON.parse(json);
    const out = JSON.stringify(parsed, clean);
    return out === JSON.stringify(parsed) && countWrittenKeys(json) === parsedKeys ? json : out;
  } catch {
    return undefined;
  }
}

/**
 * What `validate` is given about the step's reply: the reply and a place to keep it, or `'not_checked'` where the check
 * is of a change and not of the step's own answer (conflict resolution, an ownership owner call). Left out, a reply
 * guard gets no reply and fails, so that a new path cannot skip it by forgetting it.
 */
export type ReplyUnderCheck =
  | {
      readonly text: string | undefined;
      /** Writes the redacted reply; it does not throw. */
      readonly keep: (form: 'json' | 'txt', content: string) => Promise<void>;
    }
  | 'not_checked';

/**
 * Executes one step's work (run) and then checks its postconditions (validate).
 * Retry, ordering and state transitions belong to the engine.
 */
export class StepExecutor {
  private readonly runners: RunnerLookup;
  private readonly guards: GuardRegistry;
  private readonly tracer: Tracer;
  private readonly prompts: PromptBuilder;
  private readonly arbiter: ConsensusArbiter;
  private readonly timeoutSeconds: number;
  private readonly mcp: McpPlanner;
  private readonly events: EventDispatcher | undefined;
  private readonly adjudicators: AdjudicatorRegistry | undefined;
  private readonly ledger: DecisionLedger | undefined;
  private readonly discussions: DiscussionStore | undefined;
  private readonly inputs: ResolvedInputs | undefined;
  private readonly callRecords: CallRecorder | undefined;
  private readonly clock: Clock;
  private readonly redact: (text: string) => string;
  private readonly redactsStreams: boolean;
  private readonly dag = new DagBuilder();
  private readonly git = new Git();

  constructor(options: StepExecutorOptions) {
    this.runners = options.runners;
    this.guards = options.guards;
    this.tracer = options.tracer;
    this.prompts = options.prompts ?? new PromptBuilder();
    this.arbiter = options.arbiter ?? new ConsensusArbiter();
    this.adjudicators = options.adjudicators;
    this.ledger = options.ledger;
    this.discussions = options.discussions;
    this.callRecords = options.callRecords;
    this.inputs = options.inputs;
    this.clock = options.clock ?? new SystemClock();
    this.redact = options.redact ?? ((text) => text);
    this.redactsStreams = options.redact !== undefined;
    this.timeoutSeconds = options.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS;
    this.mcp = new McpPlanner(options.runners);
    this.events = options.events;
  }

  mcpIssues(workflow: WorkflowDefinition): McpIssue[] {
    return this.mcp.preflight(workflow);
  }

  /**
   * The working tree before a step at `read` runs; absent for any other step and outside a git repository. `earlier` is
   * the baseline of an attempt that failed the check: what changed then is still held against the step. Throws
   * `WorkspaceError` when there is a repository and it cannot be read.
   */
  async baseline(
    step: StepDefinition,
    workdir: string,
    earlier?: ReadBaseline,
  ): Promise<ReadBaseline | undefined> {
    if (step.permissions?.level !== PermissionLevel.Read || isShellStep(step)) {
      return undefined;
    }
    try {
      return await ReadBaseline.capture(this.git, workdir, earlier);
    } catch (error) {
      if (error instanceof WorkspaceError) {
        throw new WorkspaceError(this.redact(error.message));
      }
      throw error;
    }
  }

  /**
   * Validates any operator-supplied `waive_from_input` entries for `step` before running an agent,
   * and captures pre-Attempt-1 `GuardBaseline` snapshots for baseline-capable guards (specs/frozen-guard, AC-04, AC-11).
   */
  async prepareGuards(step: StepDefinition, workdir: string): Promise<ReadonlyMap<number, GuardBaseline>> {
    for (const guard of effectiveGuards(step)) {
      this.waiversFor(guard);
    }
    const map = new Map<number, GuardBaseline>();
    const guards = effectiveGuards(step);
    for (let i = 0; i < guards.length; i += 1) {
      const guard = guards[i];
      if (guard === undefined) {
        continue;
      }
      try {
        const prepared = await this.guards.prepare(guard, workdir);
        if (prepared !== undefined) {
          map.set(i, prepared);
        }
      } catch (error) {
        if (error instanceof WorkspaceError) {
          throw new WorkspaceError(this.redact(error.message));
        }
        throw error;
      }
    }
    return map;
  }

  /** Checks all `waive_from_input` entries on `step`; throws `WorkspaceError` on invalid entries. */
  validateStepWaivers(step: StepDefinition): void {
    for (const guard of effectiveGuards(step)) {
      this.waiversFor(guard);
    }
  }

  private waiversFor(guard: GuardDefinition): readonly FrozenWaiver[] | undefined {
    const inputName = guard.waiveFromInput;
    if (inputName === undefined || this.inputs === undefined) {
      return undefined;
    }
    const raw = Object.hasOwn(this.inputs.values, inputName) ? this.inputs.values[inputName] : undefined;
    if (raw === undefined) {
      return undefined;
    }
    const list =
      typeof raw === 'string'
        ? [raw]
        : Array.isArray(raw) && raw.every((item): item is string => typeof item === 'string')
          ? raw
          : [];
    const parsed = parseFrozenWaivers(list);
    if ('errors' in parsed) {
      throw new WorkspaceError(
        this.redact(`Invalid frozen waiver in input "${inputName}": ${parsed.errors.join('; ')}`),
      );
    }
    return parsed.waivers;
  }

  async run(
    step: StepDefinition,
    workflow: WorkflowDefinition,
    workdir: string,
    span: Span,
    options: StepRunOptions = {},
  ): Promise<StepOutcome> {
    const outcome = await this.perform(step, workflow, workdir, span, options);
    if (!outcome.ok) {
      // An attempt that ends here is not validated: note what it changed, so that a retry is still held to it. A
      // repository that can no longer be read is reported by the next baseline.
      await options.baseline?.changes().catch(() => undefined);
    }
    return outcome;
  }

  private async perform(
    step: StepDefinition,
    workflow: WorkflowDefinition,
    workdir: string,
    span: Span,
    options: StepRunOptions,
  ): Promise<StepOutcome> {
    try {
      const outcome = isShellStep(step)
        ? await this.runShell(step, workdir, span, options)
        : isConsensusStep(step)
          ? await this.runConsensus(step, workflow, workdir, span, options)
          : step.writeFile !== undefined
            ? await this.runWriteFile(step, step.writeFile.packet, workflow, workdir, span, options)
            : await this.runAgent(step, workflow, workdir, span, options);
      // The process runners report an abort as a failed result (exit 130), not as an exception.
      return !outcome.ok && options.signal?.aborted === true
        ? StepOutcome.cancelled()
        : this.redacted(outcome);
    } catch (error) {
      if (options.signal?.aborted === true) {
        return StepOutcome.cancelled();
      }
      if (error instanceof IndabaError) {
        return StepOutcome.failed(this.redact(error.message));
      }
      throw error;
    }
  }

  /**
   * What a step reports about its failure carries a command line, a runner's error text or a guard's message, and
   * any of them can hold a credential. It is redacted here, once, before the engine puts it in a state change, a
   * span or the stream.
   */
  private redacted(outcome: StepOutcome): StepOutcome {
    // A stalled attempt's reason is fixed text and a number, and the engine reads its flag: keep it as it is.
    if (outcome.ok || outcome.cancelled || outcome.feedback === '' || outcome.stalledSeconds !== undefined) {
      return outcome;
    }
    // The reason and the note of a refused reply are fixed sentences: nothing to redact.
    if (outcome.retryNote !== undefined) {
      return outcome;
    }
    const feedback = this.redact(outcome.feedback);
    return outcome.escalate ? StepOutcome.escalated(feedback) : StepOutcome.failed(feedback);
  }

  /**
   * With a baseline, the implied scope guard of a `read` step judges only what changed since. Without one it judges the
   * whole tree, and outside a git repository it is not run.
   */
  async validate(
    step: StepDefinition,
    workdir: string,
    baseline?: ReadBaseline,
    guardBaselines?: ReadonlyMap<number, GuardBaseline>,
    span?: Span,
    reply: ReplyUnderCheck = { text: undefined, keep: async () => undefined },
  ): Promise<StepOutcome> {
    // Judged and kept before anything can fail the step, so that a paid reply is never lost to another check.
    const replyVerdicts = await this.checkReply(step, workdir, reply);
    // Compared first, whatever fails below, so that a retry is held to what this attempt changed.
    let changed: readonly string[] | undefined;
    try {
      changed = await baseline?.changes();
    } catch (error) {
      if (error instanceof WorkspaceError) {
        return StepOutcome.failed(this.redact(`Cannot inspect git state: ${error.message}`));
      }
      throw error;
    }

    for (const output of step.outputs) {
      const path = await this.resolvePath(workdir, output);
      if (path === undefined || !(await isFile(path))) {
        return StepOutcome.failed(this.redact(`Expected output "${output}" was not produced.`));
      }
    }

    const guards = effectiveGuards(step);
    let frozenBaselineTotal = 0;
    let frozenViolationsTotal = 0;
    const frozenWaivedPaths: string[] = [];
    let sawFrozenReport = false;

    for (let i = 0; i < guards.length; i += 1) {
      const guard = guards[i];
      if (guard === undefined) {
        continue;
      }
      if (this.guards.readsReply(guard.type)) {
        const verdict = replyVerdicts.get(i);
        if (verdict !== undefined && !verdict.passed) {
          return StepOutcome.failed(this.redact(`Guard ${guard.type} failed: ${verdict.message ?? ''}`));
        }
        continue;
      }
      // The scope guard a `read` level implies. One the author declared is checked as written.
      const impliedByRead =
        step.permissions?.level === PermissionLevel.Read &&
        guard.type === GuardType.DiffWithinScope &&
        !step.guards.includes(guard);
      let waivers: readonly FrozenWaiver[] | undefined;
      try {
        waivers = this.waiversFor(guard);
      } catch (error) {
        if (error instanceof WorkspaceError) {
          return StepOutcome.failed(error.message);
        }
        throw error;
      }
      const guardBaseline = guardBaselines?.get(i);
      const checkOptions =
        guardBaseline !== undefined || waivers !== undefined
          ? {
              ...(guardBaseline !== undefined ? { baseline: guardBaseline } : {}),
              ...(waivers !== undefined ? { context: { waivers } } : {}),
            }
          : undefined;
      const result = impliedByRead
        ? await this.checkRead(guard, workdir, changed)
        : checkOptions === undefined
          ? await this.guards.check(guard, workdir)
          : await this.guards.check(guard, workdir, checkOptions);

      if (guardBaseline !== undefined) {
        const report = frozenReportOf(guardBaseline);
        if (report !== undefined) {
          sawFrozenReport = true;
          frozenBaselineTotal += report.baselineCount;
          frozenViolationsTotal += report.violations;
          for (const waivedPath of report.waived) {
            if (!frozenWaivedPaths.includes(waivedPath)) {
              frozenWaivedPaths.push(waivedPath);
            }
          }
        }
      }

      if (!result.passed) {
        if (sawFrozenReport && span !== undefined) {
          span.setAttribute('indaba.guard.frozen.baseline_count', frozenBaselineTotal);
          span.setAttribute('indaba.guard.frozen.violations', frozenViolationsTotal);
          if (frozenWaivedPaths.length > 0) {
            span.setAttribute(
              'indaba.guard.frozen.waived',
              JSON.stringify(frozenWaivedPaths.map((p) => this.redact(p))),
            );
          }
        }
        return StepOutcome.failed(this.redact(`Guard ${guard.type} failed: ${result.message ?? ''}`));
      }
    }

    if (sawFrozenReport && span !== undefined) {
      span.setAttribute('indaba.guard.frozen.baseline_count', frozenBaselineTotal);
      span.setAttribute('indaba.guard.frozen.violations', frozenViolationsTotal);
      if (frozenWaivedPaths.length > 0) {
        span.setAttribute(
          'indaba.guard.frozen.waived',
          JSON.stringify(frozenWaivedPaths.map((p) => this.redact(p))),
        );
      }
    }
    return StepOutcome.ok();
  }

  /** The verdict of each guard that reads the reply, by its place among the step's guards. Keeps the reply. */
  private async checkReply(
    step: StepDefinition,
    workdir: string,
    reply: ReplyUnderCheck,
  ): Promise<ReadonlyMap<number, GuardResult>> {
    const verdicts = new Map<number, GuardResult>();
    if (reply === 'not_checked') {
      return verdicts;
    }
    let completed = false;
    try {
      for (const [index, guard] of effectiveGuards(step).entries()) {
        if (this.guards.readsReply(guard.type)) {
          const context = reply.text === undefined ? {} : { reply: reply.text };
          verdicts.set(index, await this.guards.check(guard, workdir, { context }));
        }
      }
      completed = true;
    } finally {
      // Also when a guard threw: the call is paid for.
      if ((verdicts.size > 0 || !completed) && reply.text !== undefined) {
        const passed = completed && [...verdicts.values()].every((verdict) => verdict.passed);
        const object = passed ? checkJsonReply(reply.text, []) : undefined;
        const json = object?.ok === true ? redactedJson(object.json, this.redact) : undefined;
        await (json === undefined ? reply.keep('txt', this.redact(reply.text)) : reply.keep('json', json));
      }
    }
    return verdicts;
  }

  private async checkRead(
    guard: GuardDefinition,
    workdir: string,
    changed: readonly string[] | undefined,
  ): Promise<GuardResult> {
    if (changed !== undefined) {
      return changed.length === 0
        ? GuardResult.pass()
        : GuardResult.fail(
            `Changes during the step, which is at the level "read" and may change nothing:\n${changed.join('\n')}`,
          );
    }
    // With no repository there is nothing to compare: the runner's own read mode is what holds the step.
    return (await inRepository(workdir)) ? await this.guards.check(guard, workdir) : GuardResult.pass();
  }

  /**
   * Resolves a workflow-relative path, refusing anything that escapes the working directory, by
   * lexical form and by where the symlinks of its nearest existing part lead.
   */
  async resolvePath(workdir: string, relativePath: string): Promise<string | undefined> {
    if (relativePath.includes('\0')) {
      return undefined;
    }
    let base: string;
    try {
      base = await realpath(workdir);
    } catch {
      return undefined;
    }
    const candidate = resolve(base, relativePath.replaceAll('\\', '/').replace(/^\/+/, ''));
    if (!isInside(base, candidate)) {
      return undefined;
    }
    // A path that does not exist yet is judged by its nearest existing parent, which may be a link.
    let existing = candidate;
    while (existing !== base) {
      try {
        await lstat(existing);
        break;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'ENOENT' && code !== 'ENOTDIR') {
          return undefined;
        }
        existing = dirname(existing);
      }
    }
    try {
      return isInside(base, await realpath(existing)) ? candidate : undefined;
    } catch {
      return undefined;
    }
  }

  private async runShell(
    step: StepDefinition,
    workdir: string,
    span: Span,
    options: StepRunOptions,
  ): Promise<StepOutcome> {
    const shell = this.runners.get(SHELL_RUNNER);

    for (const command of step.commands) {
      const request: RunRequest = {
        prompt: command,
        workdir,
        timeoutSeconds: stepTimeoutSeconds(step, this.timeoutSeconds),
        ...(options.onOutput !== undefined ? { onOutput: options.onOutput } : {}),
      };
      const result = await this.invoke(shell, request, span, 'execute_tool', command, options.signal);
      if (!result.succeeded()) {
        return StepOutcome.failed(
          `Command \`${command}\` exited with code ${result.exitCode}.\n${this.prompts.tail(result.failureText())}`,
        );
      }
    }
    return StepOutcome.ok();
  }

  /**
   * The board's notes for this step (specs/run-blackboard, AC-13 to AC-18), built when its call starts. Only a step with
   * `board.read` has one; the span gets counts, never text.
   */
  private digestFor(
    step: StepDefinition,
    workflow: WorkflowDefinition,
    span: Span,
    options: StepRunOptions,
  ): string | undefined {
    const board = step.board;
    const read = board?.read;
    if (board === undefined || read === undefined || options.board === undefined) {
      return undefined;
    }
    const digest = buildDigest(options.board, {
      forStep: step.id,
      steps: read.steps ?? this.dag.ancestorsOf(workflow, step.id),
      kinds: read.kinds ?? DEFAULT_READ_KINDS,
      maxChars: board.digestChars,
    });
    span.setAttribute('indaba.board.digest.entries', digest.entries);
    span.setAttribute('indaba.board.digest.chars', digest.chars);
    span.setAttribute('indaba.board.digest.omitted', digest.omitted);
    return digest.text;
  }

  /**
   * What the step says it will change (specs/parallel-steps, AC-09, AC-10). An agent step is asked in one short call, to its
   * own runner chain with its own role, model and permissions: the goal, the board's notes and the fixed instruction, which
   * forbids doing the work. A shell step intends the paths its author declared; a debate step intends nothing. A call that
   * fails, or an answer with no usable line, is not an error of the workflow: the first fails the step like any call, the
   * second intends nothing.
   */
  async intent(
    step: StepDefinition,
    workflow: WorkflowDefinition,
    workdir: string,
    span: Span,
    options: StepRunOptions = {},
  ): Promise<
    | {
        readonly ok: true;
        readonly intent: Intent;
        readonly ignored: number;
        readonly ignoredRequests: number;
      }
    | { readonly ok: false; readonly outcome: StepOutcome }
  > {
    if (isShellStep(step)) {
      return {
        ok: true,
        ...parseIntent(step.id, (step.touches ?? []).map((path) => `INTENT ${path}`).join('\n')),
        ignoredRequests: 0,
      };
    }
    if (isConsensusStep(step)) {
      return { ok: true, ...parseIntent(step.id, ''), ignoredRequests: 0 };
    }
    // A write step's intent is the target its packet names: asking would be a second call with the goal (AC-15).
    if (step.writeFile !== undefined) {
      const loaded = await loadPacket(workdir, step.writeFile.packet, this.redact);
      const line = 'packet' in loaded ? `INTENT ${loaded.packet.target.path}` : '';
      return { ok: true, ...parseIntent(step.id, line), ignoredRequests: 0 };
    }
    try {
      const plan = planForStep(step, workflow);
      const chain = this.chainRunner(
        plan,
        workflow,
        step,
        step.role,
        span,
        plan.names[0] ?? '',
        options.signal,
      );
      const digest = this.digestFor(step, workflow, span, options);
      const inputsSection = this.inputsSection(step, workflow);
      const ownersSection =
        workflow.owners === undefined ? '' : ownershipIntentInstruction(workflow.owners, step.role);
      const prompt = [
        `# Role: ${step.role ?? 'agent'}`,
        `## Goal\n${step.goal}`,
        ...(inputsSection === undefined ? [] : [inputsSection]),
        ...(digest === undefined ? [] : [`## The board: notes from earlier steps\n${digest}`]),
        ...(options.ownershipContext === undefined
          ? []
          : [`## Ownership request outcomes\n${options.ownershipContext}`]),
        `## Before you start\n${INTENT_INSTRUCTION}${ownersSection === '' ? '' : `\n\n${ownersSection}`}`,
      ].join('\n\n');
      const request: RunRequest = {
        prompt,
        workdir,
        ...(plan.model !== undefined ? { model: plan.model } : {}),
        timeoutSeconds: stepTimeoutSeconds(step, this.timeoutSeconds),
        ...(step.permissions !== undefined && step.permissions.level !== PermissionLevel.Full
          ? { permissions: step.permissions }
          : {}),
        ...(step.permissions?.level !== undefined ? { permissionLevel: step.permissions.level } : {}),
        ...(plan.agent !== undefined ? { agent: plan.agent } : {}),
      };
      const result = await chain.run(request, options.signal);
      if (options.signal?.aborted === true) {
        return { ok: false, outcome: StepOutcome.cancelled() };
      }
      if (!result.succeeded()) {
        return {
          ok: false,
          outcome: this.redacted(
            StepOutcome.failed(`The intent call of runner ${chain.name} exited with code ${result.exitCode}.
${this.prompts.tail(result.failureText())}`),
          ),
        };
      }
      const ownerRoles = workflow.owners === undefined ? undefined : Object.keys(workflow.owners);
      const parsed = parseIntent(
        step.id,
        result.output,
        ownerRoles === undefined
          ? undefined
          : { owners: ownerRoles, ...(step.role === undefined ? {} : { stepRole: step.role }) },
      );
      return {
        ok: true,
        intent: parsed.intent,
        ignored: parsed.ignored,
        ignoredRequests: parsed.ignoredRequests ?? 0,
      };
    } catch (error) {
      if (options.signal?.aborted === true) {
        return { ok: false, outcome: StepOutcome.cancelled() };
      }
      if (error instanceof IndabaError) {
        return { ok: false, outcome: StepOutcome.failed(this.redact(error.message)) };
      }
      throw error;
    }
  }

  /**
   * Executes a single agent call for an engine-synthesised role step (such as a path-ownership owner call or contest
   * decision, specs/path-ownership AC-10..AC-14) and returns the raw output text on success.
   */
  async callRole(
    step: StepDefinition,
    workflow: WorkflowDefinition,
    workdir: string,
    span: Span,
    options: StepRunOptions = {},
  ): Promise<
    { readonly ok: true; readonly output: string } | { readonly ok: false; readonly outcome: StepOutcome }
  > {
    try {
      const plan = planForStep(step, workflow);
      const chain = this.chainRunner(
        plan,
        workflow,
        step,
        step.role,
        span,
        plan.names[0] ?? '',
        options.signal,
      );
      const request: RunRequest = {
        prompt: this.prompts.build(step, options.feedback),
        workdir,
        ...(plan.model !== undefined ? { model: plan.model } : {}),
        timeoutSeconds: stepTimeoutSeconds(step, this.timeoutSeconds),
        ...(step.permissions !== undefined && step.permissions.level !== PermissionLevel.Full
          ? { permissions: step.permissions }
          : {}),
        ...(step.permissions?.level !== undefined ? { permissionLevel: step.permissions.level } : {}),
        ...(plan.agent !== undefined ? { agent: plan.agent } : {}),
      };
      const result = await chain.run(request, options.signal);
      if (options.signal?.aborted === true) {
        return { ok: false, outcome: StepOutcome.cancelled() };
      }
      if (!result.succeeded()) {
        return {
          ok: false,
          outcome: this.redacted(
            StepOutcome.failed(`Runner ${chain.name} exited with code ${result.exitCode}.
${this.prompts.tail(result.failureText())}`),
          ),
        };
      }
      return { ok: true, output: result.output };
    } catch (error) {
      if (options.signal?.aborted === true) {
        return { ok: false, outcome: StepOutcome.cancelled() };
      }
      if (error instanceof IndabaError) {
        return { ok: false, outcome: StepOutcome.failed(this.redact(error.message)) };
      }
      throw error;
    }
  }

  private async runAgent(
    step: StepDefinition,
    workflow: WorkflowDefinition,
    workdir: string,
    span: Span,
    options: StepRunOptions,
  ): Promise<StepOutcome> {
    const plan = planForStep(step, workflow);
    let ran: Runner | undefined;
    // The selected context is read before any runner is called, so a file that cannot be used fails the step with nothing sent.
    const context = await this.contextFor(step, workflow, workdir);
    const built = this.prompts.buildWithBreakdown(step, {
      feedback: options.feedback,
      digest: this.digestFor(step, workflow, span, options),
      contract: options.contract,
      inputs: this.inputsSection(step, workflow),
      ownership: options.ownershipContext,
      contextSection: context?.section,
    });
    const chain = this.chainRunner(
      plan,
      workflow,
      step,
      step.role,
      span,
      plan.names[0] ?? '',
      options.signal,
      (runner) => {
        ran = runner;
      },
      undefined,
      built.bytes,
    );
    const request: RunRequest = {
      prompt: built.prompt,
      workdir,
      ...(plan.model !== undefined ? { model: plan.model } : {}),
      timeoutSeconds: stepTimeoutSeconds(step, this.timeoutSeconds),
      ...(step.stall !== undefined ? { stallSeconds: step.stall.afterSeconds } : {}),
      ...(options.onOutput !== undefined ? { onOutput: options.onOutput } : {}),
      // At `full` the runner is sent no fs or terminal limits (specs/agent-permissions, AC-04); a block with no level is sent as before.
      ...(step.permissions !== undefined && step.permissions.level !== PermissionLevel.Full
        ? { permissions: step.permissions }
        : {}),
      ...(step.permissions?.level !== undefined ? { permissionLevel: step.permissions.level } : {}),
      ...(plan.agent !== undefined ? { agent: plan.agent } : {}),
    };
    const result = await chain.run(request, options.signal);

    // A runner that stopped the attempt for silence (specs/step-stalls, AC-05, AC-06). A stall the step did not ask for is the
    // runner's fault, not the workflow's, and stays an ordinary failure with its exit code (section 5).
    if (result.stalled === true && step.stall !== undefined) {
      return StepOutcome.stalledFor(step.stall.afterSeconds);
    }

    if (
      result.succeeded() &&
      ran !== undefined &&
      (await this.refusedAndDidNothing(step, ran, result, workdir, options.baseline))
    ) {
      return StepOutcome.failed(
        `The agent was refused a permission it needed. It ran ${
          step.permissions?.level === undefined
            ? `under the built-in default of the ${ran.name} runner`
            : `at the level "${step.permissions.level}"`
        } and did nothing it was asked to. Change the step's permissions block (for example level: edit with fs.write).`,
      );
    }

    if (result.succeeded()) {
      this.postFromReply(step, result.output, span, options);
      return StepOutcome.replied(result.output);
    }
    return StepOutcome.failed(
      `Runner ${chain.name} exited with code ${result.exitCode}.
${this.prompts.tail(result.failureText())}`,
    );
  }

  /**
   * One call without tools whose reply is the new content of one file (specs/single-file-write). The prompt is the
   * packet's, plus a separate failure section on a retry: nothing else of the workflow is sent.
   */
  private async runWriteFile(
    step: StepDefinition,
    packetPath: string,
    workflow: WorkflowDefinition,
    workdir: string,
    span: Span,
    options: StepRunOptions,
  ): Promise<StepOutcome> {
    const settle = (name: WriteRefusal | 'format_error' | 'truncated' | 'too_large' | 'written'): void =>
      span.setAttribute('indaba.write.outcome', name);
    const denied = (refused: Refused): StepOutcome => {
      settle(refused.refused);
      return StepOutcome.failed(`${refused.refused}: ${refused.reason}`);
    };
    const rejected = (name: 'format_error' | 'truncated' | 'too_large', note: string): StepOutcome => {
      settle(name);
      return StepOutcome.rejectedReply(`${name}: ${note}`, note);
    };

    const loaded = await loadPacket(workdir, packetPath, this.redact);
    if ('refused' in loaded) {
      return denied(loaded);
    }
    const { packet } = loaded;
    span.setAttribute('indaba.write.path', packet.target.path);
    span.setAttribute('indaba.write.packet_sha256', packet.packetSha256);
    // Before the call as well: a reply that could never be written is not worth paying for.
    const before = await checkTarget(workdir, step, packet);
    if ('refused' in before) {
      return denied(before);
    }

    const plan = planForStep(step, workflow);
    const failure =
      options.feedback === undefined
        ? ''
        : `\n\n## The previous attempt failed\n\n\`\`\`\n${failureTail(options.feedback)}\n\`\`\``;
    const prompt = `${packet.prompt}${failure}`;
    const chain = this.chainRunner(
      plan,
      workflow,
      step,
      step.role,
      span,
      plan.names[0] ?? '',
      options.signal,
    );
    const result = await chain.run(
      {
        prompt,
        workdir,
        withoutTools: true,
        ...(plan.model !== undefined ? { model: plan.model } : {}),
        timeoutSeconds: stepTimeoutSeconds(step, this.timeoutSeconds),
        ...(step.stall !== undefined ? { stallSeconds: step.stall.afterSeconds } : {}),
        ...(options.onOutput !== undefined ? { onOutput: options.onOutput } : {}),
        ...(plan.agent !== undefined ? { agent: plan.agent } : {}),
      },
      options.signal,
    );

    if (result.stalled === true && step.stall !== undefined) {
      return StepOutcome.stalledFor(step.stall.afterSeconds);
    }
    if (!result.succeeded()) {
      return StepOutcome.failed(
        `Runner ${chain.name} exited with code ${result.exitCode}.\n${this.prompts.tail(result.failureText())}`,
      );
    }
    if (result.truncated === true) {
      return rejected('truncated', 'Your reply was cut off at the length limit. Reply with a shorter file.');
    }
    const reply = parseFileReply(result.output);
    if ('error' in reply) {
      return rejected(
        'format_error',
        `Your reply did not have the required form. It must start with the line ${REPLY_OPENING} and end with the line ${REPLY_CLOSING}, with nothing before or after.`,
      );
    }
    const bytes = utf8Bytes(reply.content);
    if (bytes > packet.maxOutputBytes) {
      return rejected('too_large', `Your file was over the limit of ${packet.maxOutputBytes} bytes.`);
    }
    if (options.signal?.aborted === true) {
      return StepOutcome.cancelled();
    }
    const target = await checkTarget(workdir, step, packet);
    if ('refused' in target) {
      return denied(target);
    }
    let refused: Refused | undefined;
    try {
      refused = await writeTarget(target, reply.content);
    } catch {
      refused = { refused: 'path_denied', reason: 'The target cannot be written.' };
    }
    if (refused !== undefined) {
      return denied(refused);
    }
    settle('written');
    span.setAttribute('indaba.write.bytes', bytes);
    return StepOutcome.ok();
  }

  /**
   * Takes the `BOARD` lines of a successful reply onto the run board (specs/run-blackboard, AC-04 to AC-08). Only a step
   * with `board.post` is scanned, and only the runner's own output; the entries stay pending until the step settles.
   * The span gets counts, never text.
   */
  /**
   * What the step's `context` selects, read and fenced, or `undefined` when it has none or selects nothing
   * (specs/context-selection, AC-02 to AC-06). A file that cannot be used throws a `ContextError`, which fails the step.
   */
  private async contextFor(
    step: StepDefinition,
    workflow: WorkflowDefinition,
    workdir: string,
  ): Promise<ContextRead | undefined> {
    const context = resolveStepContext(step, workflow);
    return context === undefined
      ? undefined
      : readContext({
          step,
          context,
          workdir,
          resolvePath: (base, path) => this.resolvePath(base, path),
          redact: this.redact,
        });
  }

  /** The Inputs section of a step's prompt, when its goal names a text or path input and the run has values. */
  private inputsSection(step: StepDefinition, workflow: WorkflowDefinition): string | undefined {
    if (this.inputs === undefined || step.goalInputs === undefined || workflow.inputs === undefined) {
      return undefined;
    }
    const section = buildInputsSection(workflow.inputs, this.inputs, step.goalInputs);
    return section === '' ? undefined : section;
  }

  private postFromReply(step: StepDefinition, output: string, span: Span, options: StepRunOptions): void {
    const post = step.board?.post;
    if (post === undefined || post.length === 0 || options.board === undefined) {
      return;
    }
    const parsed = parseBoardLines(output, post, options.board.limits);
    let posted = 0;
    for (const line of parsed.posts) {
      const entry = options.board.post({
        stepId: step.id,
        attempt: options.attempt ?? 1,
        source: 'agent',
        sender: step.role ?? step.id,
        kind: line.kind,
        ...(line.key !== undefined ? { key: line.key } : {}),
        text: line.text,
      });
      if (entry !== undefined) {
        posted += 1;
      }
    }
    span.setAttribute('indaba.board.posted', posted);
    span.setAttribute('indaba.board.ignored', parsed.ignored + (parsed.posts.length - posted));
  }

  /**
   * Tries each runner of the plan in order. Only a runner that could not run at all (it threw
   * RunnerUnavailableError, or is unknown, or cannot provide a required MCP server) is passed over;
   * a runner that ran, successfully or not, ends the walk, so a failed task is never replayed. Every
   * attempt gets the original request, never anything an earlier runner produced.
   */
  private chainRunner(
    plan: RunnerPlan,
    workflow: WorkflowDefinition,
    step: StepDefinition,
    roleName: string | undefined,
    span: Span,
    label: string,
    signal: AbortSignal | undefined,
    onRan?: (runner: Runner) => void,
    callOf?: () => ParticipantCall | undefined,
    bytes?: PromptByteBreakdown,
  ): Runner {
    // Every call with a prompt goes through here; a shell step's commands do not. The parser refuses such a workflow,
    // but a program can build one, so it is refused here too, before any runner of the chain is called.
    if (plan.names.includes(SHELL_RUNNER)) {
      throw new IndabaError(
        `Step "${step.id}": the shell runner runs the commands of a shell step and cannot take an agent's prompt. Nothing was sent.`,
      );
    }
    return {
      name: plan.names[0] ?? '',
      run: async (request) => {
        const skipped: SkippedRunner[] = [];
        const skip = (runner: string, reason: string): void => {
          const bounded = reason.length > 300 ? `${reason.slice(0, 300)}...` : reason;
          skipped.push({ runner, reason: bounded });
          span.addEvent('indaba.runner.skipped', {
            'indaba.runner': runner,
            'indaba.runner.skip_reason': bounded,
          });
        };

        for (const name of plan.names) {
          signal?.throwIfAborted();
          let runner: Runner;
          try {
            runner = this.runners.get(name);
          } catch (error) {
            if (error instanceof RunnerError) {
              skip(name, error.message);
              continue;
            }
            throw error;
          }
          const mcp = this.mcp.resolve(workflow, step, roleName, runner);
          if (mcp.missing.length > 0) {
            skip(name, `Required MCP server(s) unavailable: ${mcp.missing.join(', ')}`);
            continue;
          }
          // A plugin's runner may reach the chain without a preflight: it is never sent a write step's prompt (AC-03).
          if (step.writeFile !== undefined && !canRunWithoutTools(runner)) {
            skip(name, 'It cannot run without tools, which a write_file step needs.');
            continue;
          }
          this.recordMcp(span, mcp);
          this.recordPermissions(span, runner, step.permissions?.level);
          onRan?.(runner);
          const level = isConsensusStep(step) ? step.permissions?.level : undefined;
          try {
            const result = await this.invoke(
              runner,
              { ...request, mcpServers: mcp.injected },
              span,
              'invoke_agent',
              label,
              signal,
              level === undefined ? undefined : (call) => this.recordPermissions(call, runner, level),
              {
                ...meshAttributes(callOf?.()),
                // Every call records the bytes of its prompt; a call with no parts known records the total alone, never a guess.
                ...(callOf?.() === undefined
                  ? bytes !== undefined
                    ? promptByteAttributes(bytes)
                    : { 'indaba.prompt.total_bytes': utf8Bytes(request.prompt) }
                  : {}),
              },
            );
            return isConsensusStep(step) ? answerOfParticipant(step, runner, result) : result;
          } catch (error) {
            if (error instanceof RunnerUnavailableError) {
              skip(name, error.message);
              continue;
            }
            throw error;
          }
        }
        throw new RunnerChainExhaustedError(skipped);
      },
    };
  }

  /**
   * AC-11: a command-line agent refused a permission in headless mode can exit 0. Only when the runner recognises the
   * refusal (its text is never copied), and a declared output is missing or, with none declared, the working tree is
   * unchanged, is the step failed with a fixed reason. A reviewer that merely quotes the message, and did its work, passes.
   * The refusal counts in either stream: an agent can print it on its error output, and what the step did decides.
   */
  private async refusedAndDidNothing(
    step: StepDefinition,
    runner: Runner,
    result: RunResult,
    workdir: string,
    baseline: ReadBaseline | undefined,
  ): Promise<boolean> {
    if (step.permissions?.level === PermissionLevel.Full) {
      return false;
    }
    if (
      !isPermissionCapable(runner) ||
      !(runner.permissionDenied(result.output) || runner.permissionDenied(result.errorOutput))
    ) {
      return false;
    }
    if (step.outputs.length > 0) {
      for (const declared of step.outputs) {
        const path = await this.resolvePath(workdir, declared);
        if (path === undefined || !(await isFile(path))) {
          return true;
        }
      }
      return false;
    }
    if (baseline !== undefined) {
      return (await baseline.changes()).length === 0;
    }
    // Outside a repository nothing can show a change at `read`, where a step that did its work shows none in one either.
    if (step.permissions?.level === PermissionLevel.Read && !(await inRepository(workdir))) {
      return true;
    }
    const unchanged = await this.guards.check({ type: GuardType.GitDiffEmpty, paths: [] }, workdir);
    return unchanged.passed;
  }

  /**
   * What the permissions of this workflow mean for the runners registered here (specs/agent-permissions, AC-07): the
   * engine refuses to start on an error, whoever calls it.
   */
  permissionFindings(workflow: WorkflowDefinition): PermissionFinding[] {
    return checkPermissions(workflow, {
      has: (name) => {
        try {
          this.runners.get(name);
          return true;
        } catch {
          return false;
        }
      },
      get: (name) => this.runners.get(name),
    });
  }

  /** AC-12: the runners of a stall step that cannot report activity. The engine refuses to start on any. */
  stallFindings(workflow: WorkflowDefinition): StallFinding[] {
    return checkStalls(workflow, {
      has: (name) => {
        try {
          this.runners.get(name);
          return true;
        } catch {
          return false;
        }
      },
      get: (name) => this.runners.get(name),
    });
  }

  /** Each runner a `write_file` step could reach that cannot be asked for a call without tools (AC-03). */
  writeFileFindings(workflow: WorkflowDefinition): string[] {
    return workflow.steps
      .filter((step) => step.writeFile !== undefined)
      .flatMap((step) =>
        planForStep(step, workflow).names.flatMap((name) => {
          try {
            return canRunWithoutTools(this.runners.get(name)) ? [] : [`step "${step.id}" on ${name}`];
          } catch (error) {
            // A runner that is not registered is skipped by the chain, as for any step.
            if (error instanceof RunnerError) {
              return [];
            }
            throw error;
          }
        }),
      );
  }

  /** AC-15: the level, mode and scope that applied to this step on this runner. Words only: no path, command or message. */
  private recordPermissions(span: Span, runner: Runner, level: PermissionLevel | undefined): void {
    if (level === undefined) {
      span.setAttribute('indaba.permissions.level', 'default');
      return;
    }
    const capability = permissionCapabilitiesOf(runner).find((c) => c.level === level);
    span.setAttribute('indaba.permissions.level', level);
    span.setAttribute('indaba.permissions.mode', capability?.mode ?? EnforcementMode.Unsupported);
    span.setAttribute('indaba.permissions.scope', capability?.scope ?? EnforcementScope.None);
  }

  /**
   * A debate's messages, outcome and ruling go to the run board as they happen (specs/run-blackboard, AC-19), and are
   * `accepted` when it ends whatever the outcome: the transcript is a record, not a claim. A cancelled debate settles nothing.
   */
  private async runConsensus(
    step: StepDefinition,
    workflow: WorkflowDefinition,
    workdir: string,
    span: Span,
    options: StepRunOptions,
  ): Promise<StepOutcome> {
    const outcome = await this.deliberateStep(step, workflow, workdir, span, options);
    // The process runners report an abort as a failed result, so `run` has not yet turned this into `cancelled`.
    if (!outcome.cancelled && options.signal?.aborted !== true && options.board !== undefined) {
      options.board.settle({ stepId: step.id, attempt: options.attempt ?? 1, outcome: 'accepted' });
    }
    return outcome;
  }

  /**
   * Writes the transcript and the discussion of a debate an error or a cancel stopped. Writing them must not hide the
   * error that stopped the debate: that error is what the step reports, so a failure to write is dropped here.
   */
  private async keepUnfinished(
    stepId: string,
    workdir: string,
    span: Span,
    ending: Unfinished,
    error: unknown,
    heard: readonly AgentMessage[],
  ): Promise<void> {
    const reason = error instanceof Error ? error.message : String(error);
    try {
      await writeDebateArtifact(
        workdir,
        stepId,
        'transcript',
        unfinishedTranscriptMarkdown(stepId, ending, reason, heard, this.redact),
      );
    } catch {
      // The step's own error is reported; see above.
    }
    try {
      await this.discussions?.save(span.traceId, unfinishedDiscussionOf(stepId, ending, heard, this.redact));
    } catch {
      // As above.
    }
  }

  private engineNote(
    step: StepDefinition,
    options: StepRunOptions,
    kind: BoardKind,
    sender: string,
    text: string,
    round?: number,
  ): void {
    options.board?.post({
      stepId: step.id,
      attempt: options.attempt ?? 1,
      source: 'engine',
      sender,
      kind,
      ...(round !== undefined ? { round } : {}),
      text,
    });
  }

  private async deliberateStep(
    step: StepDefinition,
    workflow: WorkflowDefinition,
    workdir: string,
    span: Span,
    options: StepRunOptions,
  ): Promise<StepOutcome> {
    const roles = [...new Set([...(step.role === undefined ? [] : [step.role]), ...step.consensusWith])];

    // The topic is built first: the selected context is read before any participant is asked, and the parts of the topic
    // are known to every call's byte counts (specs/context-selection, AC-07, AC-10).
    const context = await this.contextFor(step, workflow, workdir);
    let topic =
      step.goal !== ''
        ? step.goal
        : 'Review the work produced so far and decide whether it should be accepted.';
    if (step.inputArtifacts.length > 0) {
      topic += `\n\nRelevant artifacts:\n- ${step.inputArtifacts.join('\n- ')}`;
    }
    const goalBytes = utf8Bytes(topic);
    const debateInputs = this.inputsSection(step, workflow);
    if (debateInputs !== undefined) {
      topic += `\n\n${debateInputs}`;
    }
    if (context !== undefined) {
      topic += `\n\n${context.section}`;
    }
    const topicBytes = {
      goalBytes,
      inputsBytes: utf8Bytes(debateInputs),
      contextBytes: context?.sectionBytes ?? 0,
    };

    const participants = roles.map((roleName) => {
      const plan = planForRole(workflow, roleName);
      if (plan.names.length === 1) {
        // One runner and no way round it: refuse before the debate starts, as always.
        const only = this.runners.get(plan.names[0] ?? '');
        const mcp = this.mcp.resolve(workflow, step, roleName, only);
        if (mcp.missing.length > 0) {
          throw new McpUnavailableError([`step "${step.id}", role "${roleName}": ${mcp.missing.join(', ')}`]);
        }
      }
      // A participant's calls are sequential (the arbiter awaits each reply), so the call the hook last saw is the one running.
      let current: ParticipantCall | undefined;
      return new RunnerParticipant({
        role: roleName,
        runner: this.chainRunner(
          plan,
          workflow,
          step,
          roleName,
          span,
          roleName,
          options.signal,
          undefined,
          () => current,
        ),
        workdir,
        topicBytes,
        ...(plan.model !== undefined ? { model: plan.model } : {}),
        ...(plan.agent !== undefined ? { agent: plan.agent } : {}),
        // Only the step's own limit: a debate has never been bound by `--timeout` (specs/step-stalls, section 11).
        ...(step.timeoutSeconds !== undefined ? { timeoutSeconds: step.timeoutSeconds } : {}),
        ...(options.signal !== undefined ? { signal: options.signal } : {}),
        invoke: async (chain, request, call) => {
          current = call;
          const result = await chain.run({ ...request, ...levelOf(step) }, options.signal);
          return result.succeeded() ? result : this.cleanedFailure(result);
        },
      });
    });

    const arbiterName = step.arbiter;
    let memo: MemoKey | undefined;
    if (arbiterName !== undefined && this.ledger !== undefined) {
      memo = await this.ledger.memoKey(workflow.name, step.id, topic);
      if ('skipped' in memo) {
        span.setAttribute('indaba.arbiter.memo', 'skipped');
      } else {
        const earlier = await this.ledger.lookup(workflow.name, memo.key);
        if (earlier !== undefined) {
          // The ledger is a committed file anyone can edit: what it says is cleaned like any other untrusted text.
          const kind = this.redact(sanitize(earlier.kind));
          const when = this.redact(sanitize(earlier.decidedAt));
          span.setAttribute('indaba.arbiter.kind', kind);
          span.setAttribute('indaba.arbiter.source', RulingSource.Memo);
          span.setAttribute('indaba.arbiter.verdict', earlier.verdict);
          const remembered = new Ruling(
            earlier.verdict,
            this.redact(sanitize(earlier.note)),
            RulingSource.Memo,
          );
          this.engineNote(step, options, BoardKind.Decision, step.id, rulingLine(remembered));
          return this.afterRuling(
            remembered,
            kind,
            `Ruled earlier (${when}); the same question on the same files, so no new debate.`,
          );
        }
      }
    }

    // The notes go to the participants only: the memo key and a ruling are about the question, not about the board.
    const digest = this.digestFor(step, workflow, span, options);
    // What was said is kept even when the debate does not finish: those calls were made and paid for.
    const heard: AgentMessage[] = [];
    let result: ConsensusResult;
    try {
      result = await this.arbiter.deliberate(
        digest === undefined
          ? topic
          : `${topic}

${digest}`,
        participants,
        step.decisionType ?? DecisionType.Consensus,
        (message) => {
          heard.push(message);
          this.engineNote(
            step,
            options,
            BOARD_KIND_OF[message.type],
            message.sender,
            message.content,
            message.round,
          );
        },
      );
    } catch (error) {
      await this.keepUnfinished(
        step.id,
        workdir,
        span,
        options.signal?.aborted === true ? 'cancelled' : 'failed',
        error,
        heard,
      );
      throw error;
    }
    this.engineNote(
      step,
      options,
      BoardKind.Result,
      step.id,
      `${result.outcome} after ${result.rounds} round(s)${result.reached() ? '' : `. Open objections: ${result.openObjections()}`}`,
    );
    if (options.debate !== undefined) {
      options.debate.result = result;
    }
    span.setAttribute('indaba.consensus.outcome', result.outcome);
    span.setAttribute('indaba.consensus.rounds', result.rounds);
    await writeDebateArtifact(
      workdir,
      step.id,
      'transcript',
      transcriptMarkdown(step.id, result, this.redact),
    );
    await this.discussions?.save(span.traceId, discussionOf(step.id, result, this.redact));

    if (result.reached()) {
      return StepOutcome.ok();
    }

    // There is nothing to judge when a participant could not run, so no arbiter is asked.
    if (result.outcome === ConsensusOutcome.ParticipantFailed) {
      return StepOutcome.escalated(
        `A participant could not run, so the debate stopped (${result.outcome} after ${result.rounds} round(s)):\n${failedParticipants(result)}`,
      );
    }

    // No quorum is a judgement call for a person, not something a retry can fix.
    const unresolved = `No consensus (${result.outcome} after ${result.rounds} round(s)). Open objections:\n${result.openObjections()}`;
    if (arbiterName === undefined) {
      return StepOutcome.escalated(unresolved);
    }

    span.setAttribute('indaba.arbiter.kind', arbiterName);
    const adjudicator = this.adjudicators?.get(arbiterName);
    if (adjudicator === undefined) {
      span.setAttribute('indaba.arbiter.verdict', 'unavailable');
      return StepOutcome.escalated(
        `The arbiter "${arbiterName}" is not available: nothing is registered under that name.\n${unresolved}`,
      );
    }

    const request: RulingRequest = {
      stepId: step.id,
      topic,
      outcome: result.outcome,
      rounds: result.rounds,
      transcript: result.transcript,
    };
    let ruling: Ruling | null;
    try {
      ruling = await adjudicator.rule(request, options.signal);
    } catch (error) {
      if (options.signal?.aborted === true) {
        return StepOutcome.cancelled();
      }
      // A defect in an arbiter is a failure to report, not a judgement on the work.
      const reason = error instanceof Error ? error.message : String(error);
      return StepOutcome.failed(`The arbiter "${arbiterName}" failed: ${this.redact(sanitize(reason))}`);
    }
    if (options.signal?.aborted === true) {
      return StepOutcome.cancelled();
    }
    if (ruling === null) {
      span.setAttribute('indaba.arbiter.verdict', 'unavailable');
      return StepOutcome.escalated(
        `The arbiter "${arbiterName}" could not answer (for example, there is no terminal to ask on).\n${unresolved}`,
      );
    }

    const note = this.redact(sanitize(ruling.note));
    const ruled = new Ruling(ruling.verdict, note, RulingSource.Asked);
    if (options.debate !== undefined) {
      options.debate.ruling = ruled;
    }
    this.engineNote(step, options, BoardKind.Decision, step.id, rulingLine(ruled));
    span.setAttribute('indaba.arbiter.source', RulingSource.Asked);
    span.setAttribute('indaba.arbiter.verdict', ruled.verdict);
    await this.discussions?.save(
      span.traceId,
      discussionOf(step.id, result, this.redact, {
        verdict: ruled.verdict,
        decidedBy: arbiterName,
        note: ruled.note,
      }),
    );
    await writeDebateArtifact(
      workdir,
      step.id,
      'ruling',
      rulingMarkdown(request, arbiterName, ruled, this.redact),
    );
    if (this.ledger !== undefined) {
      const ledger = this.ledger;
      const append = (): Promise<void> =>
        ledger.append({
          ...(memo !== undefined && 'key' in memo ? { key: memo.key, commit: memo.commit } : {}),
          workflow: workflow.name,
          stepId: step.id,
          kind: arbiterName,
          verdict: ruled.verdict,
          note,
          outcome: result.outcome,
          rounds: result.rounds,
          decidedAt: this.clock.now().toISOString(),
        });
      // The engine's own line in the ledger is not a change of the step (specs/quick-run, AC-15).
      await (options.baseline === undefined
        ? append()
        : options.baseline.absorb(ledger.pathOf(workflow.name), append));
    }
    return this.afterRuling(ruled, arbiterName, unresolved);
  }

  /**
   * A participant keeps one line of a failed call's error. The error is redacted while it is still whole, because cutting
   * it first could leave part of a credential that no longer looks like one.
   */
  private cleanedFailure(result: RunResult): RunResult {
    return new RunResult({
      exitCode: result.exitCode,
      output: '',
      errorOutput: this.redact(sanitize(result.failureText())),
      durationMs: result.durationMs,
    });
  }

  /** `accept` completes the step; `reject` is the same escalation an unresolved debate always was. */
  private afterRuling(ruling: Ruling, kind: string, context: string): StepOutcome {
    if (ruling.accepted()) {
      return StepOutcome.ok();
    }
    const note = ruling.note === '' ? '(no note)' : ruling.note;
    return StepOutcome.escalated(`Rejected by the arbiter "${kind}": ${note}\n${context}`);
  }

  /** Names only: server definitions can carry secrets and never reach a span. */
  private recordMcp(span: Span, mcp: McpResolution): void {
    const groups: [string, readonly string[]][] = [
      ['servers', mcp.injected.map((d) => d.name)],
      ['assumed', mcp.assumed],
      ['skipped', mcp.skipped],
    ];
    for (const [key, names] of groups) {
      if (names.length === 0) {
        continue;
      }
      const attribute = `indaba.mcp.${key}`;
      const existing = span.attributes[attribute];
      const all = [typeof existing === 'string' ? existing : '', names.join(',')].filter((s) => s !== '');
      span.setAttribute(attribute, all.join(','));
    }
  }

  /**
   * One stream of one call (specs/logging, AC-26 to AC-28): what is delivered has lost its terminal control sequences,
   * so that removing them later cannot join a credential, and is redacted as a stream, so that a credential split across
   * chunks is found. With no redaction function given, a chunk is delivered as it came. After `end`, nothing more is.
   */
  private stream(deliver: (text: string) => void): { write(chunk: string): void; end(): void } {
    const filter = createSanitizer();
    const redactor = this.redactsStreams ? createStreamRedactor(this.redact) : undefined;
    let closed = false;
    const send = (text: () => string): void => {
      let safe: string;
      try {
        safe = text();
      } catch {
        return; // text that cannot be redacted is not delivered
      }
      if (safe !== '') {
        deliver(safe);
      }
    };
    return {
      write: (chunk) => {
        if (!closed) {
          send(() => (redactor === undefined ? chunk : redactor.write(filter(chunk))));
        }
      },
      end: () => {
        if (!closed && redactor !== undefined) {
          try {
            send(() => redactor.end());
          } catch {
            // an observer's failure must not replace the runner's own result or error
          }
        }
        closed = true;
      },
    };
  }

  /**
   * What a runner is given to stream into: the caller's own sink, and, when there is a dispatcher, a
   * `StepOutput` event for each piece delivered. Nothing is added when neither is wanted.
   */
  private outputSink(
    request: RunRequest,
    span: Span,
  ): { readonly sink: Pick<RunRequest, 'onOutput'>; readonly end: () => void } {
    const events = this.events;
    const caller = request.onOutput;
    // With nothing to redact or to announce, the caller's own sink is the sink.
    if (events === undefined && (caller === undefined || !this.redactsStreams)) {
      return { sink: caller === undefined ? {} : { onOutput: caller }, end: () => undefined };
    }
    let seq = 0;
    const stream = this.stream((text) => {
      caller?.(text);
      void events?.dispatch(new StepOutput(span.traceId, span.spanId, seq++, text));
    });
    return { sink: { onOutput: stream.write }, end: stream.end };
  }

  /**
   * What a runner is given for the model's reasoning: the caller's own sink and, when there is a dispatcher, a
   * `StepThought` event for each non-empty piece delivered, numbered from 0 within this span. It also counts the
   * characters received, which the span records when it ends. An observer that throws never fails the step, and the
   * text goes nowhere else: not to the output, a parser or a span attribute.
   */
  private thoughtSink(
    request: RunRequest,
    span: Span,
  ): {
    readonly sink: Pick<RunRequest, 'onThought'>;
    readonly chars: () => number;
    readonly end: () => void;
  } {
    const events = this.events;
    const caller = request.onThought;
    let seq = 0;
    let chars = 0;
    const stream = this.stream((text) => {
      try {
        caller?.(text);
      } catch {
        // an observer's failure is not the step's
      }
      if (events !== undefined) {
        try {
          events.dispatch(new StepThought(span.traceId, span.spanId, seq++, text)).catch(() => undefined);
        } catch {
          // as above
        }
      }
    });
    return {
      chars: () => chars,
      end: stream.end,
      sink: {
        onThought: (chunk) => {
          if (chunk === '') {
            return;
          }
          chars += chunk.length;
          stream.write(chunk);
        },
      },
    };
  }

  private async invoke(
    runner: Runner,
    request: RunRequest,
    parent: Span,
    operation: string,
    label: string,
    signal: AbortSignal | undefined,
    onSpan?: (span: Span) => void,
    extra: SpanAttributes = {},
  ): Promise<RunResult> {
    const span = await this.tracer.startSpan(`${operation} ${runner.name}`, parent, {
      [Tracer.ATTR_OPERATION]: operation,
      'indaba.runner': runner.name,
      'indaba.label': this.redact(label),
      ...extra,
    });
    onSpan?.(span);

    const thought = this.thoughtSink(request, span);
    const markThought = (): void => {
      if (thought.chars() > 0) {
        span.setAttribute(Tracer.ATTR_THOUGHT_CHARS, thought.chars());
      }
    };

    const output = this.outputSink(request, span);
    let result: RunResult;
    try {
      signal?.throwIfAborted();
      try {
        result = await runner.run(
          {
            ...request,
            onEvent: (name, attributes) => span.addEvent(name, attributes),
            ...output.sink,
            ...thought.sink,
          },
          signal,
        );
      } finally {
        // What is still held is delivered however the call ended, and before the span ends.
        output.end();
        thought.end();
      }
    } catch (error) {
      markThought();
      if (this.callRecords !== undefined && operation === 'invoke_agent') {
        span.setAttribute('indaba.tools.report', 'unknown');
      }
      await this.tracer.endSpan(
        span,
        SpanStatus.Error,
        error instanceof Error ? this.redact(error.message) : 'failed',
      );
      throw error;
    }

    // Both models, whatever the usage: the one asked for and the one the tool says it ran (specs/model-mismatch-notice).
    this.tracer.recordModels(span, request.model, result.model);
    const model = result.model ?? request.model;
    if (result.usage !== undefined && model !== undefined) {
      this.tracer.recordUsage(span, runner.name, model, result.usage);
    }
    // What the runner reported is what was charged, so it replaces the figure worked out from the pricing table
    // (specs/cost-source, AC-03). An unusable value changes nothing, and nothing is invented when neither exists.
    const reported = result.reportedCostUsd;
    if (reported !== undefined && Number.isFinite(reported) && reported >= 0) {
      span.setAttribute(Tracer.ATTR_COST_USD, reported);
      span.setAttribute(Tracer.ATTR_COST_SOURCE, 'reported');
    }
    span.setAttribute('indaba.exit_code', result.exitCode);
    if (result.stalled === true && request.stallSeconds !== undefined) {
      // The limit that elapsed: a number from the workflow, never anything the agent printed (AC-19).
      span.setAttribute('indaba.stall.silent_seconds', request.stallSeconds);
    }
    markThought();
    // Before the span ends: whoever hears it ended may open the files it names (AC-13).
    if (this.callRecords !== undefined && operation === 'invoke_agent') {
      const attributes = await this.callRecords.record({
        traceId: span.traceId,
        spanId: span.spanId,
        workdir: request.workdir,
        result,
      });
      for (const [name, value] of Object.entries(attributes)) {
        span.setAttribute(name, value);
      }
    }
    await this.tracer.endSpan(span, result.succeeded() ? SpanStatus.Ok : SpanStatus.Error);
    return result;
  }
}

/**
 * specs/quick-run, AC-17: a participant that was refused a permission in headless mode can exit 0 with nothing but the
 * refusal. Only a runner that recognises it, and only a reply that does not begin with a reply keyword, so one that
 * quotes the message and answers stays an answer. The error output counts only where there is no reply at all: beside
 * one, a notice there does not take it away. A refused participant took no part: the reason is fixed text.
 */
function answerOfParticipant(step: StepDefinition, runner: Runner, result: RunResult): RunResult {
  const level = step.permissions?.level;
  if (level === PermissionLevel.Full || !result.succeeded() || !isPermissionCapable(runner)) {
    return result;
  }
  // The parser takes a keyword off the front of a reply, so a reply it leaves whole began with none.
  const answered = AgentMessage.fromReply('', result.output, 1).content !== result.output.trim();
  const said = result.output.trim() === '' ? result.errorOutput : result.output;
  if (answered || !runner.permissionDenied(said)) {
    return result;
  }
  const ran =
    level === undefined
      ? `under the built-in default of the ${runner.name} runner`
      : `at the level "${level}"`;
  return new RunResult({
    exitCode: 1,
    output: '',
    errorOutput: `The agent was refused a permission it needed and gave no reply. It ran ${ran}.`,
    durationMs: result.durationMs,
    ...(result.model !== undefined ? { model: result.model } : {}),
  });
}

/** Each participant whose latest turn failed, with the line it kept. */
function failedParticipants(result: ConsensusResult): string {
  const latest = new Map(result.transcript.map((message) => [message.sender, message]));
  return [...latest.values()]
    .filter((message) => message.failed === true)
    .map((message) => `${message.sender}: ${message.content}`)
    .join('\n');
}

/**
 * What a level written on a debate step adds to each participant's request, as for an agent step: at `full` no limits are
 * sent. A block with no level sends nothing, and no role's or `defaults`'s block reaches a participant.
 */
function levelOf(step: StepDefinition): Pick<RunRequest, 'permissions' | 'permissionLevel'> {
  const permissions = step.permissions;
  if (permissions?.level === undefined) {
    return {};
  }
  return {
    ...(permissions.level === PermissionLevel.Full ? {} : { permissions }),
    permissionLevel: permissions.level,
  };
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** The debate round and participant of an agent call, as span attributes; nothing outside a debate (AC-03). */
function meshAttributes(call: ParticipantCall | undefined): SpanAttributes {
  return call === undefined
    ? {}
    : {
        [Tracer.ATTR_MESH_ROUND]: call.round,
        [Tracer.ATTR_MESH_PARTICIPANT]: call.role,
        ...promptByteAttributes(call.bytes),
      };
}
