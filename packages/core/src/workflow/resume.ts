/**
 * Resuming a failed or escalated run from the step that stopped it (specs/resume-run). Types, limits and the comparison of
 * two workflows by their digests; reading records and computing digests belong to the engine.
 */

/** Why a run cannot be resumed. A reader treats an unknown member as "not resumable, see the message". */
export type ResumeRefusalCode =
  | 'run_not_found'
  | 'run_completed'
  | 'run_cancelled'
  | 'run_not_ended'
  | 'recorded_before_resume'
  | 'landing_missing'
  | 'landing_damaged'
  | 'landing_too_large'
  | 'expanded_graph'
  | 'resume_depth_exceeded'
  | 'workflow_not_found'
  | 'workflow_invalid'
  | 'workflow_changed'
  | 'inputs_changed'
  | 'inputs_required'
  | 'base_commit_missing'
  | 'landing_does_not_apply'
  | 'records_unverified'
  | 'step_mismatch';

export interface ResumeRefusal {
  readonly code: ResumeRefusalCode;
  /** Plain words a person can act on. Never a path, a secret or file content. */
  readonly message: string;
  /** The step the refusal is about, when it is about one. */
  readonly stepId?: string;
}

/** What a resume would do, computed without changing anything. */
export interface ResumePlan {
  /** The first step, in declaration order, whose last status was FAILED or ESCALATED. */
  readonly stoppingStep: string;
  /** Steps whose result is reused and that are not run again, in the order they completed. */
  readonly reused: readonly string[];
  /** Steps that will run, in the order the engine would run them. */
  readonly willRun: readonly string[];
  /** Steps of `willRun` whose definition differs from the recorded one. */
  readonly changedSteps: readonly string[];
  /** Reused steps that are `shell` steps: they are not run again and their outside effects stay as they are. */
  readonly reusedShellSteps: readonly string[];
  /** The stopping step is a shell step, so its commands run again and the person must acknowledge that. */
  readonly rerunNeedsAcknowledgement: boolean;
  /** Commits between the recorded base and the project's `HEAD`; undefined when it could not be counted. */
  readonly baseMovedBy: number | undefined;
  /** The recorded base commit, abbreviated to 12 characters; empty when the run made no worktree. */
  readonly baseCommit: string;
  /** The files the restored changes write, relative to the project. */
  readonly restoredFiles?: readonly string[];
  /** The runs that already continued this one. */
  readonly resumedBefore?: readonly string[];
  /** Reused steps that run again when a retry sends the work back, and the step whose failure does it. */
  readonly retryReruns?: readonly RetryRerun[];
}

export interface RetryRerun {
  readonly failing: string;
  readonly target: string;
  readonly steps: readonly string[];
}

export type ResumeAssessment =
  | { readonly resumable: true; readonly plan: ResumePlan }
  | { readonly resumable: false; readonly refusal: ResumeRefusal };

/** How many resumes one chain may hold. A starting value, not a measurement. */
export const MAX_RESUME_DEPTH = 5;
/** The largest patch kept for one landing, 32 MiB. A starting value. */
export const MAX_LANDING_BYTES = 33_554_432;
/** The most patch bytes kept for one run, 256 MiB. A starting value. */
export const MAX_RUN_LANDING_BYTES = 268_435_456;

/** The reason of the status record of a reused step. */
export function resumeStepReason(runId: string): string {
  return `Reused from run ${runId}: not run again.`;
}

export interface WorkflowDigests {
  /** SHA-256 of the file's bytes. */
  readonly source: string;
  /** Digest of everything that is not a step. */
  readonly header: string;
  /** Digest of each step by id. */
  readonly steps: ReadonlyMap<string, string>;
}

export interface WorkflowComparison {
  readonly outcome: 'same' | 'changed_in_steps_that_run' | 'changed_where_it_matters';
  readonly changedSteps: readonly string[];
  readonly headerChanged: boolean;
  readonly reusedSetChanged: boolean;
}

/**
 * Compares the recorded workflow with the one in the file now. A step the record has no digest for never ran, so it has
 * nothing to differ from. `changedSteps` is in the order of the file, followed by reused steps that were removed.
 */
export function compareWorkflowDigests(
  recorded: WorkflowDigests,
  current: WorkflowDigests,
  reused: readonly string[],
): WorkflowComparison {
  if (recorded.source === current.source) {
    return { outcome: 'same', changedSteps: [], headerChanged: false, reusedSetChanged: false };
  }
  const changedSteps = [...current.steps]
    .filter(([id, digest]) => {
      const before = recorded.steps.get(id);
      return before !== undefined && before !== digest;
    })
    .map(([id]) => id);
  const removed = reused.filter((id) => !current.steps.has(id));
  const headerChanged = recorded.header !== current.header;
  const reusedSetChanged = removed.length > 0;
  const matters = headerChanged || reusedSetChanged || changedSteps.some((id) => reused.includes(id));
  return {
    outcome: matters ? 'changed_where_it_matters' : 'changed_in_steps_that_run',
    changedSteps: [...changedSteps, ...removed],
    headerChanged,
    reusedSetChanged,
  };
}
