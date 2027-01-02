import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type {
  BoardLimits,
  EventDispatcher,
  ExpansionContext,
  GraphExpander,
  GuardBaseline,
  IdGenerator,
  Intent,
  Logger,
  NegotiationDecider,
  ReadinessReport,
  ResolvedInputs,
  Span,
  StepDefinition,
  Timer,
  Tracer,
  WorkflowDefinition,
} from '@indaba/core';
import {
  admit,
  BoardRecorded,
  contractSection,
  DagBuilder,
  DEFAULT_MAX_FAN_OUT,
  FailureAction,
  failureTail,
  IndabaError,
  MAX_REQUESTS_PER_CALL,
  McpUnavailableError,
  mayRoleChangePath,
  noopLogger,
  ownerOf,
  RunBoard,
  resumeStepReason,
  roleOwnsPath,
  runsInProject,
  SpanStatus,
  StepState,
  StepStatus,
  StepStatusChanged,
  utf8Bytes,
  WorkflowValidationError,
  WorkspaceError,
  WRITE_FAILURE_BYTES,
} from '@indaba/core';
import { DEFAULT_CONTEST_TIMEOUT_SECONDS } from '../config/project-config.js';
import { loadStepGuardBaselines, saveStepGuardBaselines } from '../guard/baseline-store.js';
import { inputsAttributes, inputsEvent } from '../inputs/section.js';
import { SystemTimer } from '../observability/system.js';
import { readinessAttributes } from '../readiness/attributes.js';
import { listOf, type RecordedBaseline, type ResumeStart } from '../resume/assess.js';
import { baselineGuardList, guardDigest, headerDigest, stepDigest } from '../resume/digest.js';
import { RunRecording } from '../resume/recording.js';
import { noteResumed } from '../resume/resumed.js';
import {
  artifactDigest,
  baselineDigest,
  type RunSealer,
  type SealedFacts,
  sealedProject,
  sealedText,
  writeSeal,
} from '../resume/seal.js';
import { restoreWorkspace } from '../resume/start.js';
import {
  describeStructure,
  EXPANSION_STRUCTURE_ATTRIBUTE,
  WORKFLOW_STRUCTURE_ATTRIBUTE,
} from '../trace/structure.js';
import { diffPaths, splitDiffByPaths } from '../workspace/diff-split.js';
import type { ReadBaseline } from '../workspace/read-baseline.js';
import {
  type ForkableWorkspace,
  isForkable,
  isRestorable,
  type LandResult,
  type Workspace,
  type WorkspaceCheckpoint,
  type WorkspaceManager,
} from '../workspace/workspace.js';
import { Coordination, type Decision, describe } from './coordination.js';
import { ForEachExpander } from './for-each-expander.js';
import { digestOf, LiveGraph } from './live-graph.js';
import { StepOutcome, WorkflowResult, WorkflowStatus } from './outcome.js';
import { continuationPromptSection, formatOwnershipOutcomes, OwnershipCoordinator } from './ownership.js';
import { Resolver } from './resolution.js';
import { describeStallFinding } from './stall.js';
import type { StepExecutor } from './step-executor.js';
import { StepPool } from './step-pool.js';

/** How many tampered references a failure names, and how long each name may be, so a hostile agent cannot flood the feedback. */
const MAX_LISTED_REFS = 10;
const MAX_REF_NAME_LENGTH = 120;

/** Where the resolved limit of steps came from, written on the root span (specs/parallel-steps, AC-31). */
export type ParallelSource = 'flag' | 'env' | 'config' | 'workflow' | 'default';

export interface WorkflowEngineOptions {
  /** Seals the records of a run that can be resumed (specs/resume-safety, AC-05); without one nothing is sealed. */
  readonly sealer?: RunSealer;
  readonly executor: StepExecutor;
  readonly tracer: Tracer;
  readonly events: EventDispatcher;
  readonly workspaces: WorkspaceManager;
  /** The checkout the workflow works on; isolated steps get a worktree of it. */
  readonly projectDir: string;
  /** Names the task when `run` is not given a `taskId`. */
  readonly ids: IdGenerator;
  readonly dag?: DagBuilder;
  /** How many steps may run at once (specs/parallel-steps, AC-02). A workflow's `max_parallel` can lower it. Default 1. */
  /** The checked inputs of the run (specs/workflow-inputs): the root span records their count, digest and what was asked, never a value. */
  readonly inputs?: ResolvedInputs;
  readonly maxParallelSteps?: number;
  /** Where `maxParallelSteps` came from, for the root span. Absent means the default. */
  readonly maxParallelSource?: Exclude<ParallelSource, 'workflow'>;
  /** How often a step is put back to wait before it is admitted alone (AC-13). A workflow's `max_waits` can lower it. Default 3. */
  readonly maxWaits?: number;
  /**
   * Who decides when steps that run side by side could not agree on a split and the arbiter did not settle it (specs/parallel-steps,
   * AC-16). The composition root passes what a plugin registered; with none, those steps run one after another.
   */
  readonly negotiationDecider?: NegotiationDecider;
  /** How the run's board limits and redacts the notes steps post (specs/run-blackboard). */
  readonly board?: {
    readonly limits?: Partial<BoardLimits>;
    readonly redact?: (text: string) => string;
  };
  /**
   * Plugins' graph expanders, asked in this order after the built-in `for_each` when a step becomes ready (specs/step-fanout,
   * AC-08). The composition root passes what `PluginHost.registerGraphExpander` collected.
   */
  readonly graphExpanders?: readonly GraphExpander[];
  /** The most steps one expansion may add (specs/step-fanout, AC-02b). Default 8; a workflow cannot raise it. */
  readonly maxFanOut?: number;
  /** Seconds an expander may take before it is aborted and the expanded step fails (AC-11). Default 30. */
  readonly expanderTimeoutSeconds?: number;
  /** Injected deadline timer for ownership contests (specs/path-ownership, AC-09); defaults to `SystemTimer`. */
  readonly timer?: Timer;
  /** Seconds an ownership contest waits for a ruling before standing (specs/path-ownership, AC-09). Default 900. */
  readonly contestTimeoutSeconds?: number;
  /** Structured logger for engine ownership records (specs/path-ownership, AC-18); defaults to `noopLogger`. */
  readonly logger?: Logger;
}

export interface RunOptions {
  readonly signal?: AbortSignal;
  readonly taskId?: string;
  /** Live output of the running step; of every running step, interleaved, when several run. */
  readonly onOutput?: (chunk: string) => void;
  /** Live output of every running step, told apart (specs/parallel-steps). */
  readonly onStepOutput?: (stepId: string, chunk: string) => void;
  /** How the person acknowledged the steps at the level `full`, recorded on the task span (specs/agent-permissions, AC-05). */
  readonly fullAccessAcknowledged?: 'terminal' | 'run_option' | 'page';
  /** The readiness report computed before the start; its counts and the id and state of each item are recorded (specs/run-readiness, AC-17). */
  readonly readiness?: ReadinessReport;
  /**
   * The file the run was started from. Without it the run records nothing a resume needs (specs/resume-run, AC-01).
   * `declared` is the file parsed with placeholders for its inputs, which is what the digests are taken from.
   */
  readonly source?: {
    readonly path: string;
    readonly sha256: string;
    readonly declared: WorkflowDefinition;
  };
  /** Continues a failed or escalated run, as `decideResume` found it. */
  readonly resume?: ResumeStart;
}

/**
 * Executes a workflow in dependency order, drives each step's state machine, applies the retry
 * policy and tears the isolated workspace down however the run ends.
 */
export class WorkflowEngine {
  /** Artifact key that receives the diff of an isolated workspace after each isolated step. */
  static readonly PATCH_ARTIFACT = 'patch';

  private readonly executor: StepExecutor;
  private readonly tracer: Tracer;
  private readonly events: EventDispatcher;
  private readonly workspaces: WorkspaceManager;
  private readonly projectDir: string;
  private readonly ids: IdGenerator;
  private readonly dag: DagBuilder;
  private readonly inputs: ResolvedInputs | undefined;
  private readonly boardOptions: NonNullable<WorkflowEngineOptions['board']>;
  private readonly maxParallelSteps: number;
  private readonly maxParallelSource: ParallelSource;
  private readonly maxWaits: number;
  private readonly negotiationDecider: NegotiationDecider | undefined;
  private readonly timer: Timer;
  private readonly expanders: readonly GraphExpander[];
  private readonly maxFanOut: number;
  private readonly expanderTimeoutSeconds: number;
  private readonly contestTimeoutSeconds: number;
  private readonly logger: Logger;
  private readonly sealer: RunSealer | undefined;

  constructor(options: WorkflowEngineOptions) {
    this.sealer = options.sealer;
    this.executor = options.executor;
    this.tracer = options.tracer;
    this.events = options.events;
    this.workspaces = options.workspaces;
    this.projectDir = options.projectDir;
    this.ids = options.ids;
    this.dag = options.dag ?? new DagBuilder();
    this.inputs = options.inputs;
    this.boardOptions = options.board ?? {};
    this.maxParallelSteps = options.maxParallelSteps ?? 1;
    this.maxParallelSource = options.maxParallelSource ?? 'default';
    this.maxWaits = options.maxWaits ?? 3;
    this.negotiationDecider = options.negotiationDecider;
    this.timer = options.timer ?? new SystemTimer();
    this.expanders = [new ForEachExpander(), ...(options.graphExpanders ?? [])];
    this.maxFanOut = options.maxFanOut ?? DEFAULT_MAX_FAN_OUT;
    this.expanderTimeoutSeconds = options.expanderTimeoutSeconds ?? 30;
    this.contestTimeoutSeconds = options.contestTimeoutSeconds ?? DEFAULT_CONTEST_TIMEOUT_SECONDS;
    this.logger = options.logger ?? noopLogger;
  }

  async run(declared: WorkflowDefinition, options: RunOptions = {}): Promise<WorkflowResult> {
    // The graph grows when a step is expanded; every component reads the steps through this one value (specs/step-fanout).
    const graph = new LiveGraph(declared, this.dag);
    const workflow = graph.workflow;
    const { signal, onOutput, onStepOutput } = options;
    const taskId = options.taskId ?? `task-${this.ids.next(8)}`;
    const projectDir = this.projectDir;

    const blocking = this.executor
      .mcpIssues(workflow)
      .filter((issue) => issue.isError)
      .map((issue) => issue.describe());
    if (blocking.length > 0) {
      throw new McpUnavailableError(blocking);
    }

    // The engine, not only the command line, refuses a level a runner cannot hold and a `full` step nobody acknowledged
    // (specs/agent-permissions, AC-05, AC-07).
    const findings = this.executor.permissionFindings(workflow);
    const refused = findings.filter((finding) => finding.severity === 'error');
    if (refused.length > 0) {
      throw new IndabaError(
        `The permissions cannot be honoured: ${refused
          .map((f) =>
            f.code === 'unsupported'
              ? `step "${f.stepId}" level "${f.level}" on ${f.runner}`
              : `step "${f.stepId}" ${f.code}`,
          )
          .join('; ')}`,
      );
    }
    // The same for a stall limit on a runner that cannot report activity (specs/step-stalls, AC-12, AC-21).
    const stallRefused = this.executor.stallFindings(workflow);
    if (stallRefused.length > 0) {
      throw new IndabaError(
        `The stall limits cannot be honoured: ${stallRefused.map(describeStallFinding).join('; ')}`,
      );
    }
    const notToolFree = this.executor.writeFileFindings(workflow);
    if (notToolFree.length > 0) {
      throw new IndabaError(
        `A write_file step needs a runner that can run without tools: ${notToolFree.join('; ')}`,
      );
    }
    const full = findings.filter((finding) => finding.code === 'full');
    if (full.length > 0 && options.fullAccessAcknowledged === undefined) {
      throw new IndabaError(
        `Steps at the level "full" need an acknowledgement before the run starts: ${[...new Set(full.map((f) => f.stepId))].join(', ')}`,
      );
    }

    let order = graph.order();
    const states = new Map<string, StepState>();
    order.forEach((step) => {
      states.set(step.id, new StepState(step.id));
    });

    // The limit is the smaller of the run's and the workflow's, never raised by the workflow (AC-03).
    const asked = this.maxParallelSteps;
    const wanted =
      workflow.maxParallel !== undefined && workflow.maxParallel < asked ? workflow.maxParallel : asked;
    const limit = wanted;
    const limitSource: ParallelSource = wanted !== asked ? 'workflow' : this.maxParallelSource;
    const maxWaits = Math.min(this.maxWaits, workflow.maxWaits ?? this.maxWaits);

    const { source, resume } = options;
    const digests = new Map(
      source === undefined
        ? []
        : source.declared.steps.map((step) => [step.id, stepDigest(step, source.declared)]),
    );
    // Before the trace: a resume that cannot rebuild its worktree is refused, and there is no run to show for it.
    const restored =
      resume === undefined ? undefined : await restoreWorkspace(this.workspaces, taskId, resume.from);

    const root = await this.tracer.startTrace(`indaba.task ${workflow.name}`, {
      'indaba.task.id': taskId,
      'indaba.workflow.name': workflow.name,
      'indaba.workflow.max_parallel': limit,
      'indaba.workflow.max_parallel.source': limitSource,
      [WORKFLOW_STRUCTURE_ATTRIBUTE]: describeStructure(order),
      ...(options.fullAccessAcknowledged !== undefined
        ? { 'indaba.permissions.full_acknowledged': options.fullAccessAcknowledged }
        : {}),
      ...(options.readiness !== undefined ? readinessAttributes(options.readiness) : {}),
      ...(this.inputs !== undefined ? inputsAttributes(this.inputs) : {}),
      ...(source === undefined
        ? {}
        : {
            'indaba.workflow.source': source.path,
            'indaba.workflow.sha256': source.sha256,
            'indaba.workflow.header_digest': headerDigest(source.declared),
          }),
      ...(resume === undefined ? {} : resumeAttributes(resume, digests)),
    });
    if (this.inputs !== undefined) {
      root.addEvent('inputs_resolved', inputsEvent(workflow.inputs ?? {}, this.inputs));
    }
    if (options.readiness !== undefined) {
      root.addEvent('indaba.readiness', readinessAttributes(options.readiness));
    }

    // Every record of the board reaches the listeners in order; `delivered` is awaited before the run ends.
    /** The board as the seal of the run holds it: from memory, not from the file a listener writes. */
    const posted: unknown[] = [];
    let delivered: Promise<void> = Promise.resolve();
    const board = new RunBoard({
      traceId: root.traceId,
      workflow: workflow.name,
      clock: this.tracer,
      ...(this.boardOptions.limits !== undefined ? { limits: this.boardOptions.limits } : {}),
      ...(this.boardOptions.redact !== undefined ? { redact: this.boardOptions.redact } : {}),
      sink: (record) => {
        posted.push(record);
        delivered = delivered.then(() => this.events.dispatch(new BoardRecorded(root.traceId, record)));
      },
    });

    let workspace: Workspace | undefined = restored;
    let recording: RunRecording | undefined;
    let unrecorded = false;
    const record = async (created: Workspace): Promise<void> => {
      if (source !== undefined) {
        recording = await RunRecording.start({
          workspace: created,
          projectDir,
          root,
          logger: this.logger,
          ...(resume === undefined
            ? {}
            : { carried: resume.from.landings, carriedFrom: resume.from.traceId }),
        });
        unrecorded ||= recording === undefined;
      }
    };
    /** steps whose working directory is the worktree */
    const isolated = new Set<string>();
    const retries = new Map<string, number>();
    /** Where the guard baselines of each step are, as the next resume has to find them and the seal holds them. */
    const savedBaselines = new Map<string, Map<string, RecordedBaseline>>(
      [...(resume?.from.baselines ?? [])].map(([id, guards]) => [id, new Map(guards)]),
    );
    /** What each step at `read` was last compared with; a retry is held to what an earlier attempt changed. */
    const baselines = new Map<string, ReadBaseline>();
    /** Pre-Attempt-1 snapshots for `BaselineCapableGuard`s (specs/frozen-guard, AC-04, AC-06). */
    const guardBaselines = new Map<string, ReadonlyMap<number, GuardBaseline>>();
    const feedback = new Map<string, string>();
    /** The last failure of another step each `write_file` step was given, kept across its own refused replies (AC-13). */
    const writeFailures = new Map<string, string>();
    let status: WorkflowStatus = WorkflowStatus.Completed;
    let reason: string | undefined;
    let failure: { readonly error: unknown } | undefined;

    interface DeferredOwnership {
      readonly ownDiff: string;
      readonly requests: readonly { readonly owner: string; readonly ownedDiff: string }[];
      readonly ignoredRequests: number;
      readonly spanId: string;
    }
    interface Finished {
      readonly outcome: StepOutcome;
      readonly attempt: number;
      /** The step's worktree, when it had one. */
      readonly workspace: Workspace | undefined;
      /** Set when the step was put back to wait for this step instead of running (AC-13, AC-16); `outcome` is then not read. */
      readonly putBack?: string;
      /** Set when an intent call sent ownership requests and the step freed its slot to wait (specs/path-ownership, AC-06). */
      readonly waitingOnOwner?: boolean;
      /** Set when a first landing touched owned paths and deferred to change requests (specs/path-ownership, AC-07). */
      readonly deferredOwnership?: DeferredOwnership;
      /** True when this pool entry was an owner call rather than a workflow step. */
      readonly ownerCall?: boolean;
    }
    const pool = new StepPool<Finished>(signal);
    let byId = new Map(order.map((step) => [step.id, step]));
    /** No new step is admitted once a run is cancelled or a step failed for good; the steps running finish (AC-27). */
    let halted = false;
    const halt = (next: WorkflowStatus, why: string): void => {
      if (!halted) {
        halted = true;
        status = next;
        reason = why;
      }
    };
    const output = (id: string): ((chunk: string) => void) | undefined =>
      onOutput === undefined && onStepOutput === undefined
        ? undefined
        : (chunk) => {
            onOutput?.(chunk);
            onStepOutput?.(id, chunk);
          };

    /** The run worktree, created by whichever step needs it first; steps starting together share the one creation. */
    let creating: Promise<Workspace> | undefined =
      restored === undefined ? undefined : Promise.resolve(restored);
    const runWorkspace = (): Promise<Workspace> => {
      creating ??= this.workspaces.create(taskId).then(
        async (created) => {
          workspace = created;
          await record(created);
          return created;
        },
        (error: unknown) => {
          creating = undefined;
          throw error;
        },
      );
      return creating;
    };
    /**
     * Landings and forks take turns on the run worktree: a landing is one apply nobody may see half done, a fork stages the
     * run worktree's index, and landings go in the order steps ask for the lock, which is the order they finished (AC-22).
     */
    let landings: Promise<unknown> = Promise.resolve();
    const underWorkspaceLock = <T>(job: () => Promise<T>): Promise<T> => {
      const result = landings.then(job, job);
      landings = result.catch(() => undefined);
      return result;
    };
    /** A worktree that could not be removed: the run goes on and ends FAILED once everything has settled. */
    let removeFailed = false;
    const remove = async (target: Workspace): Promise<void> => {
      try {
        await target.destroy();
      } catch {
        removeFailed = true;
      }
    };
    /** Steps aborted because a retry reset them (AC-28): they go back to PENDING and nothing halts. */
    const retryAborted = new Map<string, string>();
    /** How often each step was put back to wait (AC-13), and the step it waits for until that one is COMPLETED. */
    const waits = new Map<string, number>();
    const blockedBy = new Map<string, string>();
    /**
     * One open `indaba.step.wait` span per step that is waiting, so a view can show it waiting and for whom (AC-30). It opens
     * when the step is first put back, keeps the latest blocker and count, and ends when the step is admitted or reset, or
     * when the run ends.
     */
    const waitSpans = new Map<string, Span>();
    const openWait = async (id: string, blocker: string, count: number): Promise<void> => {
      const open = waitSpans.get(id);
      if (open !== undefined) {
        open.setAttribute('indaba.wait.blocker', blocker);
        open.setAttribute('indaba.wait.count', count);
        return;
      }
      waitSpans.set(
        id,
        await this.tracer.startSpan('indaba.step.wait', root, {
          'indaba.step.id': id,
          'indaba.wait.blocker': blocker,
          'indaba.wait.count': count,
        }),
      );
    };
    const closeWait = async (id: string): Promise<void> => {
      const open = waitSpans.get(id);
      if (open !== undefined) {
        waitSpans.delete(id);
        await this.tracer.endSpan(open, SpanStatus.Ok);
      }
    };
    const isBlocked = (id: string): boolean => {
      const blocker = blockedBy.get(id);
      if (blocker !== undefined && states.get(blocker)?.status() === StepStatus.Completed) {
        blockedBy.delete(id);
        return false;
      }
      return blocker !== undefined;
    };
    /** The intents of the steps that passed the check and are not COMPLETED yet. */
    const working = new Map<string, Intent>();
    /** Settles a landing that conflicts (specs/parallel-steps, AC-24) and remembers what each step said and what landed. */
    const resolver = new Resolver({ executor: this.executor, tracer: this.tracer, board, root, workflow });
    /** Path-ownership coordinator when `workflow.owners` is declared (specs/path-ownership). */
    const hasOwners = workflow.owners !== undefined && Object.keys(workflow.owners).length > 0;
    const ownership = hasOwners
      ? new OwnershipCoordinator({
          executor: this.executor,
          tracer: this.tracer,
          board,
          root,
          workflow,
          taskId,
          runWorkspace,
          underWorkspaceLock,
          remove,
          resolver,
          exportPatch: (ws) => this.exportPatch(workflow, ws, projectDir),
          timer: this.timer,
          contestTimeoutSeconds: this.contestTimeoutSeconds,
          logger: this.logger,
          redact: this.boardOptions.redact,
        })
      : undefined;
    const waitingForOwnership = new Set<string>();
    const pendingContinuations = new Map<
      string,
      { readonly ownDiff: string; readonly ignoredRequests: number }
    >();
    const declaredSummaries = new Map<string, { readonly intent: string; readonly contract?: string }>();
    /** With the limit above 1 the steps that work in a worktree say what they will change before they start (AC-09). */
    const coordination =
      limit > 1
        ? new Coordination({
            executor: this.executor,
            tracer: this.tracer,
            board,
            root,
            workflow,
            signal,
            decider: this.negotiationDecider,
            workdir: async () => (await runWorkspace()).path(),
            working,
            attemptOf: (id) => (states.get(id)?.attempts() ?? 0) + 1,
            ...(ownership === undefined
              ? {}
              : {
                  ownershipContextOf: (id) => {
                    const { outcomes, ignoredRequests } = ownership.consumeStepOutcomes(id);
                    return outcomes.length === 0 && ignoredRequests === 0
                      ? undefined
                      : formatOwnershipOutcomes(outcomes, ignoredRequests);
                  },
                }),
          })
        : undefined;

    /** Starts one step in the pool: its workspace, its staged artifacts, then the attempt. */
    const startStep = (
      step: StepDefinition,
      state: StepState,
      decision?: Promise<Decision | undefined>,
      continuation?: { readonly ownDiff: string; readonly ignoredRequests: number },
    ): void => {
      const work = async (stepSignal: AbortSignal, contract: string | undefined): Promise<Finished> => {
        let current: Workspace | undefined;
        /** The run worktree and the step's fork of it: set when parallel (`limit > 1`) or when `owners` is declared (AC-07, AC-08). */
        let parent: ForkableWorkspace | undefined;
        let own: Workspace | undefined;
        const attempt = state.attempts() + 1;
        if (!runsInProject(step, isolated)) {
          const run = await runWorkspace();
          isolated.add(step.id);
          current = run;
          if ((limit > 1 || hasOwners) && isForkable(run)) {
            try {
              own = await underWorkspaceLock(() => run.fork(step.id));
              parent = run;
              current = own;
            } catch (error) {
              const why = error instanceof IndabaError ? error.message : 'The worktree could not be created.';
              await this.move(state, taskId, StepStatus.Running);
              await this.move(state, taskId, StepStatus.Failed, why);
              return { outcome: StepOutcome.failed(why), attempt, workspace: undefined };
            }
          }
        }
        const forked = own;
        const forkedFrom = parent;
        let ownershipContext: string | undefined;
        if (continuation !== undefined && ownership !== undefined) {
          const { outcomes, ignoredRequests } = ownership.consumeStepOutcomes(step.id);
          ownershipContext = continuationPromptSection({
            ownDiff: continuation.ownDiff,
            outcomes,
            ignoredRequests: continuation.ignoredRequests + ignoredRequests,
          });
        }
        try {
          const workdir = current === undefined ? projectDir : current.path();
          if (workdir !== projectDir) {
            await this.stageArtifacts(step, projectDir, workdir);
          }
          let deferredOwnership: DeferredOwnership | undefined;
          const outcome = await this.execute(step, workflow, state, taskId, root, workdir, {
            feedback: feedback.get(step.id),
            onOutput: output(step.id),
            signal: stepSignal,
            board,
            attempt,
            workspace: current,
            contract,
            ownershipContext,
            baselines,
            guardBaselines,
            savedBaselines,
            digest: digests.get(step.id),
            resume,
            keep: async (span) => recording?.keep(step.id, span),
            land:
              forked !== undefined && forkedFrom !== undefined
                ? async (stepSpan) => {
                    const landed = await this.land(
                      step,
                      workflow,
                      forkedFrom,
                      forked,
                      stepSignal,
                      underWorkspaceLock,
                      remove,
                      resolver,
                      async () => {
                        await recording?.keep(step.id, stepSpan);
                        await this.exportPatch(workflow, forkedFrom, projectDir);
                      },
                      guardBaselines.get(step.id),
                      ownership,
                      continuation !== undefined,
                    );
                    if (landed !== undefined && 'deferred' in landed) {
                      deferredOwnership = { ...landed.deferred, spanId: stepSpan.spanId };
                      return { deferred: true };
                    }
                    return landed;
                  }
                : undefined,
          });
          // A fork's change is in the run worktree and its patch is written by the landing: nothing is left to export.
          return {
            outcome,
            attempt,
            workspace: forked === undefined ? current : undefined,
            ...(deferredOwnership !== undefined ? { deferredOwnership } : {}),
          };
        } finally {
          if (forked !== undefined) {
            await remove(forked);
          }
        }
      };
      pool.start(step.id, async (stepSignal) => {
        let contract: string | undefined;
        if (decision !== undefined) {
          const decided = await decision;
          if (stepSignal.aborted) {
            working.delete(step.id);
            return { outcome: StepOutcome.cancelled(), attempt: state.attempts() + 1, workspace: undefined };
          }
          if (decided?.kind !== 'wait' && decided?.kind !== 'requests') {
            await closeWait(step.id);
          }
          if (decided?.kind === 'requests') {
            return {
              outcome: StepOutcome.ok(),
              attempt: state.attempts() + 1,
              workspace: undefined,
              waitingOnOwner: true,
            };
          }
          if (decided?.kind === 'wait') {
            return {
              outcome: StepOutcome.ok(),
              attempt: state.attempts() + 1,
              workspace: undefined,
              putBack: decided.blocker,
            };
          }
          if (decided?.kind === 'end') {
            await this.move(state, taskId, StepStatus.Running);
            await this.move(state, taskId, StepStatus.Failed, decided.outcome.feedback);
            return { outcome: decided.outcome, attempt: state.attempts(), workspace: undefined };
          }
          waits.delete(step.id);
          contract = decided?.contract === undefined ? undefined : contractSection(decided.contract);
          if (decided?.kind === 'go') {
            resolver.declare(step.id, decided.intent, contract);
            declaredSummaries.set(step.id, {
              intent: describe(decided.intent),
              ...(contract === undefined ? {} : { contract }),
            });
          }
        }
        try {
          return await work(stepSignal, contract);
        } finally {
          working.delete(step.id);
        }
      });
    };

    /** Templates that were expanded and wait for their added steps; steps already asked whether an expander applies. */
    const expanded = new Set<string>();
    const considered = new Set<string>();
    const refreshGraph = (): void => {
      order = graph.order();
      byId = new Map(order.map((step) => [step.id, step]));
      const live = new Set(order.map((step) => step.id));
      for (const step of order) {
        if (!states.has(step.id)) {
          states.set(step.id, new StepState(step.id));
        }
      }
      for (const id of [...states.keys()]) {
        if (!live.has(id)) {
          states.delete(id);
        }
      }
    };
    /** Reads a declared artifact for an expander: the run worktree first, then the project; at most 1 MiB (AC-12). */
    const readArtifact = async (key: string): Promise<string | undefined> => {
      const declaredPath = workflow.artifacts[key];
      if (declaredPath === undefined) {
        return undefined;
      }
      const roots = [...(workspace === undefined ? [] : [workspace.path()]), projectDir];
      for (const base of roots) {
        const path = await this.executor.resolvePath(base, declaredPath);
        if (path === undefined || !(await isFile(path))) {
          continue;
        }
        if ((await stat(path)).size > MAX_ARTIFACT_BYTES) {
          throw new Error(`The artifact "${key}" is larger than ${MAX_ARTIFACT_BYTES} bytes.`);
        }
        return readFile(path, 'utf8');
      }
      return undefined;
    };
    /** Asks the expanders, in order, with the deadline and the run's abort signal (AC-08, AC-11). */
    const askExpanders = async (
      step: StepDefinition,
    ): Promise<{ readonly by: string; readonly steps: readonly StepDefinition[] } | undefined> => {
      const cancel = new AbortController();
      const stopTimer = new AbortController();
      const onRunAbort = (): void => cancel.abort();
      signal?.addEventListener('abort', onRunAbort, { once: true });
      const context: ExpansionContext = {
        workflow,
        readArtifact,
        maxSteps: this.maxFanOut,
        existingIds: graph.ids(),
        previous: graph.addedBy(step.id).flatMap((id) => {
          const added = byId.get(id);
          const status = states.get(id)?.status();
          return added === undefined || status === undefined ? [] : [{ step: added, status }];
        }),
        signal: cancel.signal,
      };
      try {
        for (const expander of this.expanders) {
          const timeout = new Promise<never>((_, reject) => {
            void this.timer.after(this.expanderTimeoutSeconds * 1000, stopTimer.signal).then(() => {
              if (!stopTimer.signal.aborted) {
                cancel.abort();
                reject(
                  new Error(
                    `The expander "${expander.name}" did not answer within ${this.expanderTimeoutSeconds} seconds.`,
                  ),
                );
              }
            });
          });
          let result: Awaited<ReturnType<GraphExpander['expand']>>;
          try {
            result = await Promise.race([expander.expand(step, context), timeout]);
          } catch (error) {
            const why = error instanceof Error ? error.message : 'It failed.';
            throw new Error(`The expander "${expander.name}" failed for step "${step.id}": ${why}`);
          }
          if (result !== null) {
            return { by: expander.name, steps: result.steps };
          }
        }
        return undefined;
      } finally {
        stopTimer.abort();
        signal?.removeEventListener('abort', onRunAbort);
      }
    };
    /**
     * A step that is ready is offered to the expanders once. One that expands does no work of its own: it goes RUNNING, holds
     * no slot and completes when every added step has (AC-08a). A failure ends it as any step's failure does (AC-10).
     */
    const expandReady = async (): Promise<void> => {
      for (const step of [...order]) {
        const state = states.get(step.id);
        if (
          halted ||
          state === undefined ||
          state.status() !== StepStatus.Pending ||
          considered.has(step.id) ||
          pool.has(step.id) ||
          !step.dependsOn.every((id) => states.get(id)?.status() === StepStatus.Completed) ||
          graph.addedBy(step.id).some((id) => pool.has(id))
        ) {
          continue;
        }
        considered.add(step.id);
        const failExpansion = (why: string): void => {
          pool.start(step.id, async () => {
            await this.move(state, taskId, StepStatus.Running);
            await this.move(state, taskId, StepStatus.Failed, why);
            return { outcome: StepOutcome.failed(why), attempt: state.attempts(), workspace: undefined };
          });
        };
        let found: Awaited<ReturnType<typeof askExpanders>>;
        try {
          found = await askExpanders(step);
        } catch (error) {
          failExpansion(error instanceof Error ? error.message : 'The step could not be expanded.');
          continue;
        }
        if (found === undefined) {
          continue;
        }
        const span = await this.tracer.startSpan(`expansion ${step.id}`, root, {
          'indaba.step.id': step.id,
          'indaba.expander': found.by,
          'indaba.expansion.count': found.steps.length,
          'indaba.expansion.digest': digestOf(found.steps),
          [EXPANSION_STRUCTURE_ATTRIBUTE]: describeStructure(found.steps, step.id),
        });
        const previous = graph.addedBy(step.id);
        const keep = new Set(previous.filter((id) => states.get(id)?.status() === StepStatus.Completed));
        try {
          const added = graph.expand(step.id, found.steps, this.maxFanOut, keep);
          span.setAttribute('indaba.expansion.kept', added.kept.length);
          refreshGraph();
        } catch (error) {
          const why =
            error instanceof WorkflowValidationError
              ? error.problems.join('; ')
              : 'The expansion is not valid.';
          await this.tracer.endSpan(span, SpanStatus.Error);
          failExpansion(`The expansion of step "${step.id}" is not valid: ${why}`);
          continue;
        }
        await this.tracer.endSpan(span, SpanStatus.Ok);
        expanded.add(step.id);
        await this.move(state, taskId, StepStatus.Running, `expanded into ${found.steps.length} steps`);
        if (found.steps.length === 0) {
          root.addEvent('indaba.expansion.empty', { 'indaba.step.id': step.id });
          this.logger
            .child({ taskId, stepId: step.id })
            .warn('engine.expansion', 'The expansion added no steps.', {
              expander: found.by,
            });
        }
      }
    };
    /** An expanded step is VALIDATING, then COMPLETED, once every step it added is COMPLETED (AC-08a, AC-05). */
    const finishExpanded = async (): Promise<void> => {
      for (const id of [...expanded]) {
        const state = states.get(id);
        if (state === undefined || state.status() !== StepStatus.Running) {
          continue;
        }
        if (graph.addedBy(id).every((added) => states.get(added)?.status() === StepStatus.Completed)) {
          expanded.delete(id);
          await this.move(state, taskId, StepStatus.Validating);
          await this.move(state, taskId, StepStatus.Completed);
        }
      }
    };

    try {
      if (resume !== undefined) {
        if (restored !== undefined) {
          await record(restored);
        }
        await this.restoreRun(resume, graph.workflow, states, isolated, board, root, taskId);
        this.logger.info('engine.resume', 'resume started', {
          runId: resume.from.traceId,
          stepId: resume.plan.stoppingStep,
          reused: resume.plan.reused.length,
        });
      }
      for (;;) {
        await finishExpanded();
        await expandReady();
        await finishExpanded();
        const unfinished = order.some((step) => states.get(step.id)?.status() !== StepStatus.Completed);
        if (!halted && signal?.aborted === true && unfinished) {
          ownership?.withdrawAll('The run was cancelled.');
          halt(WorkflowStatus.Cancelled, 'The run was cancelled.');
        }
        if (!halted) {
          const admitted = admit({
            // A step put back to wait (for another step or for an owner) is not offered until unblocked; it keeps its place.
            order: order.filter((step) => !isBlocked(step.id) && !waitingForOwnership.has(step.id)),
            states: new Map([...states].map(([id, state]) => [id, state.status()])),
            running: new Set(pool.ids()),
            waiting: waits,
            limit,
            maxWaits,
            ownerQueue: ownership === undefined ? [] : [...ownership.readyOwners()],
            runsInProject: (step) => runsInProject(step, isolated),
            halted,
          });
          const picked: { readonly step: StepDefinition; readonly state: StepState }[] = [];
          for (const admission of admitted) {
            if (admission.kind === 'owner' && ownership !== undefined) {
              const claimed = ownership.claimNextForOwner(admission.role);
              if (claimed !== undefined) {
                pool.start(claimed.poolId, async (ownerSignal) => {
                  await claimed.run(ownerSignal);
                  return {
                    outcome: StepOutcome.ok(),
                    attempt: 1,
                    workspace: undefined,
                    ownerCall: true,
                  };
                });
              }
              continue;
            }
            const step = admission.kind === 'step' ? byId.get(admission.stepId) : undefined;
            const state = step === undefined ? undefined : states.get(step.id);
            if (step !== undefined && state !== undefined) {
              picked.push({ step, state });
            }
          }
          // The steps admitted together that work in a worktree (and are not resuming an AC-07 continuation) say what
          // they will change, and the engine decides what each does next (AC-09 to AC-16).
          const coordinated = picked
            .filter(({ step }) => !runsInProject(step, isolated) && !pendingContinuations.has(step.id))
            .map(({ step }) => step);
          const decisions =
            coordination !== undefined && coordinated.length > 0
              ? coordination.coordinate(coordinated).then((all) => {
                  if (ownership !== undefined) {
                    // AC-10: requests produced in the same turn are written in topological order of requesting steps.
                    for (const step of coordinated) {
                      const decided = all.get(step.id);
                      if (decided?.kind === 'requests') {
                        const attempt = (states.get(step.id)?.attempts() ?? 0) + 1;
                        for (const req of decided.requests) {
                          ownership.enqueue({
                            requesterStep: step,
                            attempt,
                            owner: req.owner,
                            text: req.text,
                            intentSummary: describe(decided.intent),
                          });
                        }
                        ownership.recordIgnoredRequests(step.id, decided.ignoredRequests);
                        waitingForOwnership.add(step.id);
                      }
                    }
                  }
                  return all;
                })
              : undefined;
          for (const { step, state } of picked) {
            const continuation = pendingContinuations.get(step.id);
            if (continuation !== undefined) {
              pendingContinuations.delete(step.id);
            }
            startStep(
              step,
              state,
              decisions !== undefined && coordinated.includes(step)
                ? decisions.then((all) => all.get(step.id))
                : undefined,
              continuation,
            );
          }
        }
        if (pool.size === 0) {
          break;
        }

        const settled = await pool.next();
        if (!settled.result.ok) {
          throw settled.result.error;
        }
        if (settled.result.value.ownerCall === true) {
          if (ownership !== undefined) {
            for (const waitingId of [...waitingForOwnership]) {
              if (!ownership.hasOpenRequests(waitingId)) {
                waitingForOwnership.delete(waitingId);
                await closeWait(waitingId);
              }
            }
          }
          continue;
        }
        const step = byId.get(settled.id);
        const state = states.get(settled.id);
        if (step === undefined || state === undefined) {
          continue;
        }
        const {
          outcome,
          attempt,
          workspace: current,
          putBack,
          waitingOnOwner,
          deferredOwnership,
        } = settled.result.value;

        const abortedFor = retryAborted.get(step.id);
        if (abortedFor !== undefined) {
          // A retry reset it while it ran (AC-28): whatever it ended as, it goes back to PENDING and settles nothing.
          retryAborted.delete(step.id);
          feedback.delete(step.id);
          ownership?.withdrawForStep(step.id, abortedFor);
          waitingForOwnership.delete(step.id);
          pendingContinuations.delete(step.id);
          if (state.status() !== StepStatus.Pending) {
            await this.move(state, taskId, StepStatus.Pending, abortedFor);
          }
          continue;
        }
        if (waitingOnOwner === true && ownership !== undefined) {
          // AC-06: intent call sent requests to owners; slot is free until all settle.
          const openOwners = ownership.openOwnersOf(step.id);
          if (openOwners.length > 0) {
            await openWait(step.id, openOwners.map((o) => `owner:${o}`).join(', '), 1);
          } else {
            waitingForOwnership.delete(step.id);
            await closeWait(step.id);
          }
          continue;
        }
        if (deferredOwnership !== undefined && ownership !== undefined) {
          // AC-07: first landing touched owned paths; nothing landed yet. Enqueue requests and free slot until settled.
          const declared = declaredSummaries.get(step.id);
          for (const req of deferredOwnership.requests) {
            ownership.enqueue({
              requesterStep: step,
              requesterSpanId: deferredOwnership.spanId,
              attempt,
              owner: req.owner,
              text: step.goal,
              ownedDiff: req.ownedDiff,
              ...(declared === undefined
                ? {}
                : {
                    intentSummary: declared.intent,
                    ...(declared.contract === undefined ? {} : { contractSummary: declared.contract }),
                  }),
            });
          }
          pendingContinuations.set(step.id, {
            ownDiff: deferredOwnership.ownDiff,
            ignoredRequests: deferredOwnership.ignoredRequests,
          });
          waitingForOwnership.add(step.id);
          const openOwners = ownership.openOwnersOf(step.id);
          if (openOwners.length > 0) {
            await openWait(step.id, openOwners.map((o) => `owner:${o}`).join(', '), 1);
          }
          continue;
        }
        if (putBack !== undefined) {
          // Put back before it began (AC-13, AC-16): still PENDING, its slot is free, and it waits for the step it met. The
          // feedback of a retry stays for the attempt that finally runs.
          const count = (waits.get(step.id) ?? 0) + 1;
          waits.set(step.id, count);
          blockedBy.set(step.id, putBack);
          await openWait(step.id, putBack, count);
          continue;
        }
        feedback.delete(step.id);

        // A cancelled attempt settles nothing: its notes stay pending. Otherwise the step's own result decides.
        if (!outcome.cancelled) {
          board.settle({ stepId: step.id, attempt, outcome: outcome.ok ? 'accepted' : 'discarded' });
        }

        if (outcome.cancelled) {
          ownership?.withdrawAll('The run was cancelled.');
          halt(WorkflowStatus.Cancelled, `Step "${step.id}": ${outcome.feedback}`);
          continue;
        }

        if (outcome.ok) {
          if (current !== undefined) {
            await this.exportPatch(workflow, current, projectDir);
          }
          continue;
        }

        const policy = step.onFailure;
        const used = retries.get(step.id) ?? 0;
        const target =
          policy !== undefined &&
          !outcome.escalate &&
          policy.action === FailureAction.RetryStep &&
          used < policy.maxRetries
            ? policy.target
            : undefined;

        if (target !== undefined) {
          retries.set(step.id, used + 1);
          // A refused reply is never quoted back: its retry gets a fixed line and the earlier failure (AC-13). A failure that
          // resets a `write_file` step reaches it, whatever step the retry targets (AC-10).
          const note = outcome.retryNote;
          const forwarded = retryMessage(note, outcome.feedback, writeFailures.get(step.id));
          feedback.set(target, forwarded);

          // The target and its descendants go back to PENDING and are admitted again in order. Steps that do not depend on
          // the target are not touched. A descendant that is still running is aborted and goes back to PENDING when it
          // settles (specs/parallel-steps, AC-28); it is not admitted again before, because the pool still holds it.
          // A completed step that the failed one does not depend on had no part in the failure, so it keeps its result
          // and what it did is not done twice (specs/resume-safety, AC-01, AC-02).
          const path = new Set([step.id, ...this.dag.ancestorsOf(workflow, step.id)]);
          const kept = (id: string): boolean =>
            !path.has(id) && states.get(id)?.status() === StepStatus.Completed;
          const descendants = this.dag.descendantsOf(workflow, target);
          const dependants = [target, ...descendants.filter((id) => !kept(id))];
          for (const id of descendants.filter(kept)) {
            root.addEvent('indaba.step.kept', { 'indaba.step.id': id, 'indaba.retry.failed_step': step.id });
            this.logger.info('engine.run', 'completed step kept through a retry', {
              stepId: id,
              failedStepId: step.id,
            });
          }
          const why =
            target === step.id
              ? `retry of ${step.id}`
              : `retry of ${step.id}: it failed and sends the work back to ${target}`;
          // An expanded step that is reset takes the steps it added that are not COMPLETED with it; a COMPLETED one whose
          // item is unchanged is kept when the step expands again (specs/step-fanout, AC-06).
          const reset = [
            ...new Set([
              ...dependants,
              ...dependants.flatMap((id) =>
                graph.addedBy(id).filter((added) => states.get(added)?.status() !== StepStatus.Completed),
              ),
            ]),
          ];
          board.supersede(reset);
          for (const id of reset) {
            if (byId.get(id)?.writeFile !== undefined) {
              feedback.set(id, forwarded);
              if (note === undefined) {
                writeFailures.set(id, outcome.feedback);
              }
            }
          }
          for (const id of reset) {
            // Its waiting is over with its reset: a new attempt starts with no waits and no one to wait for (AC-28).
            waits.delete(id);
            blockedBy.delete(id);
            ownership?.withdrawForStep(id, `retry of ${step.id}`);
            waitingForOwnership.delete(id);
            pendingContinuations.delete(id);
            declaredSummaries.delete(id);
            await closeWait(id);
            for (const [waiter, blocker] of blockedBy) {
              if (blocker === id) {
                blockedBy.delete(waiter);
              }
            }
            const other = states.get(id);
            if (pool.has(id)) {
              retryAborted.set(id, why);
              pool.abort(id);
            } else if (other !== undefined && other.status() !== StepStatus.Pending) {
              if (other.status() === StepStatus.Running) {
                // An expanded step waiting for what it added: RUNNING cannot go straight back to PENDING.
                await this.move(other, taskId, StepStatus.Failed, why);
              }
              await this.move(other, taskId, StepStatus.Pending, why);
            }
            expanded.delete(id);
            considered.delete(id);
          }
          continue;
        }

        const escalate =
          outcome.escalate ||
          policy?.action === FailureAction.Escalate ||
          policy?.action === FailureAction.RetryStep;
        if (escalate && state.status() === StepStatus.Failed) {
          await this.move(state, taskId, StepStatus.Escalated, outcome.feedback);
        }
        halt(
          escalate ? WorkflowStatus.Escalated : WorkflowStatus.Failed,
          `Step "${step.id}": ${outcome.feedback}`,
        );
        ownership?.withdrawAll(`The run halted because step "${step.id}" failed.`);
      }
    } catch (error) {
      failure = { error };
      status = status === WorkflowStatus.Completed ? WorkflowStatus.Failed : status;
      pool.abortAll();
      while (pool.size > 0) {
        await pool.next();
      }
    }

    // An expanded step still waiting for what it added when the run ended did not complete: it follows its instances
    // (specs/step-fanout, AC-08a).
    for (const id of expanded) {
      const state = states.get(id);
      if (state !== undefined && state.status() === StepStatus.Running) {
        await this.move(state, taskId, StepStatus.Failed, reason ?? 'An added step did not complete.');
      }
    }

    // Before teardown, while nothing else writes: a completed run keeps no patches.
    await recording?.end(status === WorkflowStatus.Completed && failure === undefined && !removeFailed);

    // Teardown is never cancelled: the abort signal is deliberately not passed down here.
    let teardown: { readonly error: unknown } | undefined;
    try {
      await workspace?.destroy();
    } catch (error) {
      teardown = { error };
    }
    if ((teardown !== undefined || removeFailed) && failure === undefined) {
      status = WorkflowStatus.Failed;
      reason = 'The workspace could not be removed.';
    }
    for (const id of [...waitSpans.keys()]) {
      await closeWait(id);
    }
    await delivered;
    // A function, because the compiler does not follow the assignments made inside the closures above.
    if (this.sealer !== undefined && source !== undefined && isResumable(status)) {
      const sealed = recording?.sealed();
      const values = this.inputs === undefined ? {} : inputsEvent(declared.inputs ?? {}, this.inputs);
      await this.seal(root.traceId, {
        project: await sealedProject(this.projectDir),
        complete: !unrecorded && (sealed?.complete ?? true),
        taskId,
        workflowPath: source.path,
        workflowSha256: source.sha256,
        headerDigest: headerDigest(source.declared),
        baseCommit: sealed?.baseCommit,
        landings: sealed?.landings ?? [],
        completed: [...states]
          .filter(([, state]) => state.status() === StepStatus.Completed)
          .map(([id]) => [id, digests.get(id) ?? ''] as const),
        stopped: [...states].filter(([, state]) => isStopped(state.status())).map(([id]) => id),
        inputsDigest: this.inputs?.digest,
        inputValues: Object.fromEntries(
          Object.entries(values)
            .filter(([key]) => key.startsWith('value.'))
            .map(([key, value]) => [key.slice('value.'.length), listOf(value)]),
        ),
        depth: resume === undefined ? 0 : resume.from.depth + 1,
        baselines: [...savedBaselines].flatMap(([stepId, guards]) =>
          [...guards].map(([guard, at]) => [stepId, guard, at.taskId, at.index, at.sha256 ?? ''] as const),
        ),
        board: posted,
        artifacts: await Promise.all(
          [
            ...new Set(
              workflow.steps
                .filter((step) => states.get(step.id)?.status() === StepStatus.Completed)
                .flatMap((step) => step.outputs),
            ),
          ].map(async (path) => [path, await artifactDigest(this.projectDir, path)] as const),
        ),
      });
    }
    await this.closeTrace(root, status, reason ?? (failure === undefined ? undefined : 'The run failed.'));
    if (failure !== undefined) {
      throw failure.error;
    }
    if (teardown !== undefined) {
      throw teardown.error;
    }

    return new WorkflowResult(
      taskId,
      root.traceId,
      status,
      Object.fromEntries([...states].map(([id, s]) => [id, s.status()])),
      reason,
    );
  }

  /** Never throws into the run: a run that could not be sealed is one whose resume asks for the person's word. */
  private async seal(traceId: string, facts: Omit<SealedFacts, 'traceId'>): Promise<void> {
    const sealer = this.sealer;
    if (sealer === undefined) {
      return;
    }
    try {
      const file = { seal: sealer.seal(sealedText({ traceId, ...facts })), artifacts: facts.artifacts };
      if (await writeSeal(this.projectDir, traceId, file)) {
        return;
      }
    } catch {
      // Logged below.
    }
    this.logger.warn('engine.resume', 'run records not sealed', { traceId });
  }

  /** The start of a resumed run: the reused steps as completed, the board as it was accepted (specs/resume-run). */
  private async restoreRun(
    resume: ResumeStart,
    workflow: WorkflowDefinition,
    states: ReadonlyMap<string, StepState>,
    isolated: Set<string>,
    board: RunBoard,
    root: Span,
    taskId: string,
  ): Promise<void> {
    const { from, plan } = resume;
    await noteResumed(this.projectDir, from.traceId, root.traceId);
    root.addEvent('indaba.run.resumed', {
      'indaba.run.resumed_from': from.traceId,
      'indaba.run.resume.step': plan.stoppingStep,
      'indaba.run.resume.reused': listed(plan.reused),
      'indaba.run.resume.changed': listed(plan.changedSteps),
      'indaba.run.resume.restored_landings': from.landings.length,
      ...(plan.baseMovedBy === undefined ? {} : { 'indaba.run.resume.base_moved_by': plan.baseMovedBy }),
      'indaba.run.resume.inputs_digest_matched': true,
      'indaba.run.resume.rerun_acknowledged': plan.rerunNeedsAcknowledgement,
    });
    const records = from.board.filter((record) => record.type !== 'unknown');
    const original = RunBoard.replay(records, {
      traceId: from.traceId,
      workflow: workflow.name,
      clock: this.tracer,
    });
    board.carryOver(original.entries(), from.traceId);
    const reason = resumeStepReason(from.traceId);
    const byId = new Map(workflow.steps.map((step) => [step.id, step]));
    for (const id of plan.reused) {
      const step = byId.get(id);
      const state = states.get(id);
      if (step === undefined || state === undefined) {
        continue;
      }
      if (!runsInProject(step, isolated)) {
        isolated.add(id);
      }
      state.restore(StepStatus.Completed, 0, reason);
      await this.events.dispatch(
        new StepStatusChanged(taskId, id, StepStatus.Pending, StepStatus.Completed, reason),
      );
    }
  }

  private async closeTrace(root: Span, status: WorkflowStatus, reason: string | undefined): Promise<void> {
    if (root.isEnded()) {
      return;
    }
    root.setAttribute('indaba.workflow.status', status);
    await this.tracer.endSpan(
      root,
      status === WorkflowStatus.Completed ? SpanStatus.Ok : SpanStatus.Error,
      reason,
    );
  }

  private async execute(
    step: StepDefinition,
    workflow: WorkflowDefinition,
    state: StepState,
    taskId: string,
    root: Span,
    workdir: string,
    options: {
      readonly feedback: string | undefined;
      readonly onOutput: ((chunk: string) => void) | undefined;
      readonly signal: AbortSignal | undefined;
      readonly board: RunBoard;
      readonly attempt: number;
      /** The step's worktree, when it has one: what a stall retry puts back. */
      readonly workspace: Workspace | undefined;
      /** The split the step's negotiation agreed, as the prompt section its work carries (AC-15). */
      readonly contract: string | undefined;
      /** Settled ownership outcomes and earlier own-path diff for an AC-07 continuation (specs/path-ownership). */
      readonly ownershipContext?: string | undefined;
      /** The run's baselines of the steps at `read`, by step id. */
      readonly baselines: Map<string, ReadBaseline>;
      /** Pre-Attempt-1 baselines for baseline-capable guards, by step id. */
      readonly guardBaselines: Map<string, ReadonlyMap<number, GuardBaseline>>;
      readonly savedBaselines: Map<string, Map<string, RecordedBaseline>>;
      /** The digest of the step as the file declares it; absent when the run records nothing for a resume. */
      readonly digest: string | undefined;
      readonly resume: ResumeStart | undefined;
      /** Keeps what the step added to the run worktree. A forked step's is kept by its landing. */
      readonly keep: (span: Span) => Promise<void>;
      /** Lands the step's change while it is VALIDATING; an outcome it returns ends the step. Only forked steps have one. */
      readonly land:
        | ((span: Span) => Promise<StepOutcome | { readonly deferred: true } | undefined>)
        | undefined;
    },
  ): Promise<StepOutcome> {
    const policy = step.stall;
    const span = await this.tracer.startSpan(`step ${step.id}`, root, {
      'indaba.step.id': step.id,
      'indaba.step.attempt': state.attempts() + 1,
      ...(options.digest === undefined ? {} : { 'indaba.step.definition_digest': options.digest }),
      ...(step.timeoutSeconds !== undefined ? { 'indaba.step.timeout_seconds': step.timeoutSeconds } : {}),
      ...(policy !== undefined
        ? { 'indaba.stall.after_seconds': policy.afterSeconds, 'indaba.stall.retries': policy.retries }
        : {}),
    });

    // What a stalled attempt is put back to, taken once, before the first attempt (specs/step-stalls, C-06). A workspace that
    // cannot be restored, or a checkpoint that cannot be taken, is found out only if an attempt stalls (restore_failed).
    const workspace = options.workspace;
    let checkpoint: WorkspaceCheckpoint | undefined;
    const guardsRefs =
      workspace !== undefined && isRestorable(workspace) && workspace.verifyRefs !== undefined;
    if (
      workspace !== undefined &&
      isRestorable(workspace) &&
      ((policy !== undefined && policy.retries > 0) || guardsRefs)
    ) {
      try {
        checkpoint = await workspace.checkpoint();
      } catch {
        checkpoint = undefined;
      }
    }

    // Each pass is one attempt. The stall retries are counted here, so they begin again whenever the step is executed again,
    // for instance after an `on_failure` retry reset it (AC-09), and they use none of that budget (AC-08).
    let stalls = 0;
    let feedback = options.feedback;
    let outcome: StepOutcome;
    let baseline: ReadBaseline | undefined;
    let stepGuardBaselines: ReadonlyMap<number, GuardBaseline> | undefined = options.guardBaselines.get(
      step.id,
    );
    for (;;) {
      await this.move(state, taskId, StepStatus.Running);
      try {
        this.executor.validateStepWaivers(step);
        baseline = await this.executor.baseline(step, workdir, options.baselines.get(step.id));
      } catch (error) {
        if (!(error instanceof WorkspaceError)) {
          throw error;
        }
        // Said before any agent is called: a result that cannot be checked is not worth paying for.
        outcome = StepOutcome.failed(
          error.message.startsWith('Invalid frozen waiver')
            ? error.message
            : `Cannot inspect git state: ${error.message}`,
        );
        break;
      }
      if (baseline !== undefined) {
        options.baselines.set(step.id, baseline);
      }
      if (stepGuardBaselines === undefined) {
        try {
          // A resumed run takes its baselines from the verified run it continues, not from a file already there.
          const persisted =
            options.resume?.from.baselines.get(step.id) === undefined
              ? await loadStepGuardBaselines(this.projectDir, taskId, step.id)
              : undefined;
          let written: string | undefined;
          if (persisted !== undefined) {
            stepGuardBaselines = persisted;
          } else {
            stepGuardBaselines = await this.executor.prepareGuards(step, workdir);
            stepGuardBaselines = await this.originalBaselines(step, stepGuardBaselines, options.resume);
            written = await saveStepGuardBaselines(this.projectDir, taskId, step.id, stepGuardBaselines);
          }
          options.guardBaselines.set(step.id, stepGuardBaselines);
          if (stepGuardBaselines.size > 0) {
            const saved = options.savedBaselines.get(step.id) ?? new Map<string, RecordedBaseline>();
            const digest = written ?? (await baselineDigest(this.projectDir, taskId, step.id));
            for (const index of stepGuardBaselines.keys()) {
              saved.set(guardDigest(step, index), { taskId, index, sha256: digest });
            }
            options.savedBaselines.set(step.id, saved);
            span.setAttribute(
              'indaba.step.baseline_guards',
              baselineGuardList(step, stepGuardBaselines.keys()),
            );
          }
        } catch (error) {
          if (!(error instanceof WorkspaceError)) {
            throw error;
          }
          outcome = StepOutcome.failed(error.message);
          break;
        }
      }
      outcome = await this.executor.run(step, workflow, workdir, span, { ...options, feedback, baseline });
      // An isolated step shares the repository's branches and tags with the person's checkout: any it moved are put back
      // and the step fails, whatever else it did (specs/host-process-containment, AC-12).
      const tampered = await this.tamperedRefs(step.id, workspace, checkpoint);
      if (tampered !== undefined) {
        outcome = tampered;
        break;
      }
      const silent = outcome.stalledSeconds;
      if (silent === undefined || policy === undefined) {
        break;
      }
      stalls += 1;
      span.setAttribute('indaba.stall.count', stalls);
      if (stalls > policy.retries) {
        span.addEvent('indaba.step.stalled', stallEvent(stalls, silent, 'exhausted'));
        break;
      }
      let restored = false;
      if (workspace !== undefined && checkpoint !== undefined && isRestorable(workspace)) {
        try {
          await workspace.restore(checkpoint);
          restored = true;
        } catch {
          restored = false;
        }
      }
      if (!restored) {
        span.addEvent('indaba.step.stalled', stallEvent(stalls, silent, 'restore_failed'));
        outcome = StepOutcome.failed('The worktree could not be restored after a stall.');
        break;
      }
      span.addEvent('indaba.step.stalled', stallEvent(stalls, silent, 'restored'));
      await this.move(state, taskId, StepStatus.Failed, outcome.feedback);
      await this.move(
        state,
        taskId,
        StepStatus.Pending,
        `Stalled: no activity for ${silent} seconds (retry ${stalls} of ${policy.retries}).`,
      );
      // A write step keeps the failure it was given: nothing of a stalled call was written.
      if (step.writeFile !== undefined) {
        continue;
      }
      feedback = `Your previous attempt stalled: no activity for ${silent} seconds. Nothing it did was kept.`;
    }

    if (outcome.ok) {
      await this.move(state, taskId, StepStatus.Validating);
      outcome = await this.executor.validate(step, workdir, baseline, stepGuardBaselines, span, {
        text: outcome.reply,
        keep: (form, content) => this.keepReply(step.id, options.attempt, form, content, span),
      });
    }

    if (outcome.ok && options.land !== undefined) {
      const landed = await options.land(span);
      if (landed !== undefined && 'deferred' in landed) {
        // AC-07: touched owned paths; nothing landed yet, return to PENDING without counting against max_retries.
        await this.move(
          state,
          taskId,
          StepStatus.Failed,
          'Touched owned paths; waiting for change requests.',
        );
        await this.move(
          state,
          taskId,
          StepStatus.Pending,
          'Waiting for ownership change requests to settle.',
        );
        await this.tracer.endSpan(span, SpanStatus.Ok);
        return StepOutcome.ok();
      }
      outcome = landed ?? outcome;
    }

    if (outcome.ok) {
      if (options.land === undefined && options.workspace !== undefined) {
        await options.keep(span);
      }
      await this.move(state, taskId, StepStatus.Completed);
      await this.tracer.endSpan(span, SpanStatus.Ok);
      return outcome;
    }

    await this.move(state, taskId, StepStatus.Failed, outcome.feedback);
    await this.tracer.endSpan(span, SpanStatus.Error, outcome.feedback);
    return outcome;
  }

  /**
   * The failure of a step that changed a branch or a tag, after the references were put back; undefined when it did not.
   * A check that cannot be made is not a reason to fail a step that did nothing wrong, but a rollback that cannot be made is.
   */
  private async tamperedRefs(
    stepId: string,
    workspace: Workspace | undefined,
    checkpoint: WorkspaceCheckpoint | undefined,
  ): Promise<StepOutcome | undefined> {
    if (
      workspace === undefined ||
      checkpoint === undefined ||
      !isRestorable(workspace) ||
      workspace.verifyRefs === undefined
    ) {
      return undefined;
    }
    let names: readonly string[];
    try {
      names = await workspace.verifyRefs(checkpoint);
    } catch {
      return undefined;
    }
    if (names.length === 0) {
      return undefined;
    }
    const listed = names.slice(0, MAX_LISTED_REFS).map((name) => name.slice(0, MAX_REF_NAME_LENGTH));
    const more = names.length > listed.length ? `, and ${names.length - listed.length} more` : '';
    const message = `Step "${stepId}" modified git references outside its isolated worktree (${listed.join(', ')}${more}); changes to branches and tags were rolled back.`;
    try {
      await workspace.restore(checkpoint);
    } catch {
      return StepOutcome.failed(
        `${message} The rollback itself failed: check the branches and tags of the repository.`,
      );
    }
    return StepOutcome.failed(message);
  }

  /**
   * Applies a forked step's change to the run worktree, one landing at a time (AC-22, AC-23). A conflict changes nothing and goes
   * to the resolver (AC-24), still under the lock: the run worktree must not change while a resolution works, so what it lands
   * applies cleanly. A landing is one apply: a step aborted before it gets the lock does not land, one aborted during it lands whole.
   */
  private async land(
    step: StepDefinition,
    workflow: WorkflowDefinition,
    parent: ForkableWorkspace,
    child: Workspace,
    signal: AbortSignal,
    underLock: <T>(job: () => Promise<T>) => Promise<T>,
    remove: (target: Workspace) => Promise<void>,
    resolver: Resolver,
    landed: () => Promise<void>,
    guardBaselines?: ReadonlyMap<number, GuardBaseline>,
    ownership?: OwnershipCoordinator,
    isOwnershipContinuation = false,
  ): Promise<
    | StepOutcome
    | {
        readonly deferred: {
          readonly ownDiff: string;
          readonly requests: readonly { readonly owner: string; readonly ownedDiff: string }[];
          readonly ignoredRequests: number;
        };
      }
    | undefined
  > {
    return await underLock(async () => {
      if (signal.aborted) {
        return StepOutcome.cancelled();
      }
      let change: string;
      try {
        change = await child.diff();
      } catch {
        return StepOutcome.failed(`The change of step "${step.id}" could not be landed.`);
      }
      const owners = workflow.owners;
      if (ownership !== undefined && owners !== undefined && change.trim() !== '') {
        const touched = diffPaths(change);
        const forbidden = touched.filter((path) => !mayRoleChangePath(step.role, path, owners));
        if (forbidden.length > 0) {
          const firstOwner = ownerOf(forbidden[0] ?? '', owners) ?? 'owner';
          if (isOwnershipContinuation) {
            // AC-08: an AC-07 continuation that touches an owned path again fails with the not-granted reason.
            return StepOutcome.failed(ownership.notGrantedMessage(step.id, firstOwner));
          }
          // AC-07: split owned paths per owner (up to 5 owners in declaration order) and defer without landing.
          const touchedOwners = Object.keys(owners).filter((ownerRole) =>
            forbidden.some(
              (path) => ownerOf(path, owners) === ownerRole && !roleOwnsPath(step.role, path, owners),
            ),
          );
          const acceptedOwners = touchedOwners.slice(0, MAX_REQUESTS_PER_CALL);
          const ignoredRequests = Math.max(0, touchedOwners.length - acceptedOwners.length);
          const requests = acceptedOwners.map((ownerRole) => ({
            owner: ownerRole,
            ownedDiff: splitDiffByPaths(
              change,
              (path) => ownerOf(path, owners) === ownerRole && !roleOwnsPath(step.role, path, owners),
            ).matched,
          }));
          const ownDiff = splitDiffByPaths(
            change,
            (path) => !mayRoleChangePath(step.role, path, owners),
          ).rest;
          return { deferred: { ownDiff, requests, ignoredRequests } };
        }
      }
      let result: LandResult;
      try {
        result = await parent.land(child);
      } catch {
        return StepOutcome.failed(`The change of step "${step.id}" could not be landed.`);
      }
      if (result.ok) {
        resolver.recordLanded(step.id, change);
        await landed();
        return undefined;
      }
      try {
        return await resolver.resolve({
          step,
          parent,
          conflict: result,
          signal,
          landed,
          remove,
          ...(guardBaselines !== undefined ? { guardBaselines } : {}),
          ...(ownership !== undefined && owners !== undefined
            ? {
                allowedPath: (path: string) => mayRoleChangePath(step.role, path, owners),
                forbiddenPathMessage: (path: string) =>
                  ownership.notGrantedMessage(step.id, ownerOf(path, owners) ?? 'owner'),
              }
            : {}),
        });
      } finally {
        await remove(result.workspace);
      }
    });
  }

  private async move(state: StepState, taskId: string, to: StepStatus, reason?: string): Promise<void> {
    const from = state.status();
    state.transitionTo(to, reason);
    await this.events.dispatch(new StepStatusChanged(taskId, state.stepId, from, to, reason));
  }

  /**
   * Writes a checked reply under the project directory, not the step's worktree, which is removed (specs/reply-check,
   * AC-07). A reply that cannot be written is said in the log, and the verdict of the check stands.
   */
  private async keepReply(
    stepId: string,
    attempt: number,
    form: 'json' | 'txt',
    content: string,
    span: Span,
  ): Promise<void> {
    // A step id is the author's text: nothing in it may name a folder.
    const name = `${stepId.replace(/[^A-Za-z0-9._-]/g, '_')}.${attempt}.${form}`;
    const relative = `.indaba/replies/${span.traceId}/${name}`;
    try {
      const target = await this.executor.resolvePath(this.projectDir, relative);
      if (target === undefined) {
        throw new WorkspaceError('The path leaves the project directory.');
      }
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content, 'utf8');
      span.setAttribute('indaba.reply.path', relative);
    } catch {
      this.logger.warn('engine', 'A step reply could not be written.', { step: stepId, path: relative });
    }
  }

  /**
   * A guard the resumed run's step already had is judged against the files as they were before its first attempt there,
   * never against a tree its failed attempts changed (specs/resume-run, AC-14). A guard that is new or edited since has no
   * earlier baseline and keeps the one just taken.
   */
  private async originalBaselines(
    step: StepDefinition,
    taken: ReadonlyMap<number, GuardBaseline>,
    resume: ResumeStart | undefined,
  ): Promise<ReadonlyMap<number, GuardBaseline>> {
    const recorded = resume?.from.baselines.get(step.id);
    if (recorded === undefined) {
      return taken;
    }
    const judged = new Map(taken);
    for (const index of taken.keys()) {
      const earlier = recorded.get(guardDigest(step, index));
      if (earlier === undefined) {
        continue;
      }
      const original = await loadStepGuardBaselines(this.projectDir, earlier.taskId, step.id, earlier.sha256);
      const kept = original?.get(earlier.index);
      if (kept === undefined) {
        throw new WorkspaceError('Persisted guard baseline file of the resumed run is missing.');
      }
      judged.set(index, kept);
    }
    return judged;
  }

  /** Copies input artifacts that live only in the project directory into the worktree. */
  private async stageArtifacts(step: StepDefinition, projectDir: string, workdir: string): Promise<void> {
    for (const artifact of step.inputArtifacts) {
      const source = await this.executor.resolvePath(projectDir, artifact);
      const target = await this.executor.resolvePath(workdir, artifact);
      if (source === undefined || target === undefined || !(await isFile(source)) || (await isFile(target))) {
        continue;
      }
      try {
        await mkdir(dirname(target), { recursive: true });
        await copyFile(source, target);
      } catch {
        // An artifact that cannot be staged is reported by the step that needs it.
      }
    }
  }

  private async exportPatch(
    workflow: WorkflowDefinition,
    workspace: Workspace,
    projectDir: string,
  ): Promise<void> {
    const relative = Object.hasOwn(workflow.artifacts, WorkflowEngine.PATCH_ARTIFACT)
      ? workflow.artifacts[WorkflowEngine.PATCH_ARTIFACT]
      : undefined;
    const target = relative === undefined ? undefined : await this.executor.resolvePath(projectDir, relative);
    if (target === undefined) {
      return;
    }
    const diff = await workspace.diff();
    try {
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, diff);
    } catch {
      // The patch is a convenience copy; the worktree diff itself is not lost by this failure.
    }
  }
}

const isStopped = (status: StepStatus): boolean =>
  status === StepStatus.Failed || status === StepStatus.Escalated;

const isResumable = (status: WorkflowStatus): boolean =>
  status === WorkflowStatus.Failed || status === WorkflowStatus.Escalated;

/** Step ids for an event: at most 50, then how many more. */
function listed(ids: readonly string[]): string {
  const shown = ids.slice(0, 50).join(',');
  return ids.length > 50 ? `${shown},+${ids.length - 50} more` : shown;
}

function resumeAttributes(resume: ResumeStart, digests: ReadonlyMap<string, string>) {
  const { from, plan } = resume;
  // A step may not start in this run, and the next resume still has to find the baseline its guards were first given.
  const baselines = [...from.baselines].flatMap(([stepId, guards]) =>
    [...guards].map(([digest, at]) => `${stepId}=${at.index}:${digest}:${at.taskId}`),
  );
  return {
    ...(baselines.length === 0 ? {} : { 'indaba.run.resume.baselines': baselines.join(',') }),
    'indaba.run.resumed_from': from.traceId,
    'indaba.run.resume.step': plan.stoppingStep,
    'indaba.run.resume.reused_count': plan.reused.length,
    'indaba.run.resume.depth': from.depth + 1,
    'indaba.run.resume.changed_count': plan.changedSteps.length,
    // A reused step has no span, so its digest is carried here for the next resume of the chain.
    'indaba.run.resume.digests': plan.reused.map((id) => `${id}=${digests.get(id) ?? ''}`).join(','),
  };
}

/** The attributes of one `indaba.step.stalled` event: numbers and a fixed word, never anything the agent printed (AC-19). */
/**
 * What a retry is told. A refused `write_file` reply gives its fixed line and, after it, as much of the earlier failure
 * as fits with it (specs/single-file-write, AC-12, AC-13).
 */
function retryMessage(note: string | undefined, feedback: string, earlier: string | undefined): string {
  if (note === undefined) {
    return feedback;
  }
  return earlier === undefined
    ? note
    : `${note}\n\n${failureTail(earlier, WRITE_FAILURE_BYTES - utf8Bytes(note) - 2)}`;
}

function stallEvent(
  attempt: number,
  silentSeconds: number,
  retry: 'restored' | 'exhausted' | 'restore_failed',
) {
  return {
    'indaba.stall.attempt': attempt,
    'indaba.stall.silent_seconds': silentSeconds,
    'indaba.stall.retry': retry,
  };
}

/** The most an expander may read of one artifact (specs/step-fanout, AC-12). */
const MAX_ARTIFACT_BYTES = 1024 * 1024;

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}
