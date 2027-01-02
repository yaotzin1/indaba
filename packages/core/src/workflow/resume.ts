/**
 * Resuming a failed or escalated run from the step that stopped it (specs/resume-run). Types, limits and the comparison of
 * two workflows by their digests; reading records and computing digests belong to the engine.
 */
import type {
  ResumeAssessment,
  ResumePlan,
  ResumeRefusal,
  ResumeRefusalCode,
  RetryRerun,
} from '../web-contract/run.js';

export type { ResumeAssessment, ResumePlan, ResumeRefusal, ResumeRefusalCode, RetryRerun };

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
