import type {
  ReadinessRequest,
  ReadinessResponse,
  ResumeOffer,
  ResumeRunRequest,
  StartRunRequest,
  StartRunResponse,
  StartStatusResponse,
  StopRunResponse,
  WorkflowListResponse,
} from '@indaba/core';

/**
 * What the command line supplies so the server itself spawns and writes nothing (specs/web-app-actions, AC-17). It
 * mirrors {@link LoggingSettingsBackend}: without it the server is the read-only one of delivery step 1.
 */
export interface RunControl {
  /** The workflows of the served roots; a bounded scan, fresh at every call. */
  list(): Promise<WorkflowListResponse>;
  /**
   * Starts the workflow `workflowId` names. Resolves with the start id, or rejects with a {@link RunControlError} whose
   * `code` is `workflow_not_found`, `workflow_invalid` (detail: problems), `confirmation_required` (detail: contentHash,
   * use), `full_access_required` (detail: contentHash, steps), `too_many_runs`, `not_saved` or `start_failed`.
   */
  start(request: StartRunRequest): Promise<StartRunResponse>;
  /**
   * What the workflow `request.workflowId` names needs before it runs (specs/run-readiness). Optional: a control that
   * cannot say leaves it out and the route answers 404. Rejects with a {@link RunControlError} whose `code` is
   * `workflow_not_found` or `workflow_invalid`. It never blocks a start.
   */
  readiness?(request: ReadinessRequest): Promise<ReadinessResponse>;
  /**
   * Whether the run `runId` (a trace id) can be resumed and what would happen (specs/resume-run). A refusal is an answer
   * with `available: false`, never a rejection. Optional: without it `GET /runs/{id}` carries no `resume`.
   */
  resumeOffer?(runId: string): Promise<ResumeOffer>;
  /**
   * Resumes the run from the step that stopped it; followed like a start. Rejects with a {@link RunControlError} whose
   * `code` is `bad_request`, `run_not_found`, `not_resumable` (detail: refusal), `step_mismatch` (stoppingStep),
   * `workflow_not_found`, `workflow_invalid` (problems), `workflow_changed` (changes), `confirmation_required`,
   * `full_access_required`, `rerun_acknowledgement_required` (stepId, commands), `inputs_required`, `resume_in_progress`,
   * `too_many_runs` or
   * `start_failed`. Optional: without it the route answers 404 `runs_unavailable`.
   */
  resume?(runId: string, request: ResumeRunRequest): Promise<StartRunResponse>;
  /** `undefined` for an id this control never issued. */
  startStatus(startId: string): StartStatusResponse | undefined;
  /** `undefined` when this server did not start the run `runId` (a trace id). Idempotent. */
  stop(runId: string): StopRunResponse | undefined;
  /** True while a run this server started is alive. Keyed by trace id. */
  isAlive(runId: string): boolean;
  /** Cancels every child, waits at most `STOP_GRACE_MS`, kills the tree of any still alive. */
  stopAll(): Promise<void>;
}

/** A start the control refused, by a `code` the server maps to a status and plain words. */
export class RunControlError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly detail?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = 'RunControlError';
  }
}

/** How many runs started by one server may be alive at once. A starting value, not a measurement. */
export const MAX_CONCURRENT_RUNS = 4;
