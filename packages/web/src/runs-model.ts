import type { RunStatus, RunSummary } from '@indaba/core';

/** The window of the strip's success rate and cost, in milliseconds (specs/runs-screen-redesign, AC-01). */
export const WINDOW_MS = 7 * 86_400_000;

/**
 * The most runs the strip reads. The list is read in full by the server; on this repository 69 runs took about 0.2 s, so
 * 500 runs are an estimated 1.5 s at the same rate (plan.md, T-03). Past the cap the strip says "at least".
 */
export const STRIP_RUN_CAP = 500;

export interface Summary {
  /** Runs in the state running. */
  readonly active: number;
  /** Runs that escalated. */
  readonly needsAttention: number;
  /** Completed over finished (completed, failed, escalated) in the window, in 0..1; undefined with no finished run. */
  readonly successRate: number | undefined;
  /** The sum of the known costs in the window; undefined when none is known, never 0 for unknown. */
  readonly costUsd: number | undefined;
  /** Some run in the window had an unknown or partial cost, so `costUsd` is at least that. */
  readonly costIsLowerBound: boolean;
}

function startedMs(run: RunSummary): number | undefined {
  if (run.startedAt === undefined) {
    return undefined;
  }
  const at = Date.parse(run.startedAt);
  return Number.isFinite(at) ? at : undefined;
}

/** Whether the run started in the seven days that end at `now`. A run with no readable start is outside. */
export function inWindow(run: RunSummary, now: Date): boolean {
  const at = startedMs(run);
  return at !== undefined && at <= now.getTime() && at > now.getTime() - WINDOW_MS;
}

/** The figures of the strip, from the runs given and nothing else (AC-01 to AC-03). */
export function summaryOf(runs: readonly RunSummary[], now: Date): Summary {
  let active = 0;
  let needsAttention = 0;
  let completed = 0;
  let finished = 0;
  let usd = 0;
  let known = false;
  let lowerBound = false;
  for (const run of runs) {
    if (run.status === 'running') {
      active += 1;
    }
    if (run.status === 'escalated') {
      needsAttention += 1;
    }
    if (!inWindow(run, now)) {
      continue;
    }
    if (run.status === 'completed' || run.status === 'failed' || run.status === 'escalated') {
      finished += 1;
      if (run.status === 'completed') {
        completed += 1;
      }
    }
    const { cost } = run;
    if (cost.calls === 0) {
      known = true; // no model call, so nothing was spent
    } else if (cost.unknown >= cost.calls) {
      lowerBound = true;
    } else {
      known = true;
      usd += cost.usd;
      lowerBound ||= cost.unknown > 0;
    }
  }
  return {
    active,
    needsAttention,
    successRate: finished === 0 ? undefined : completed / finished,
    costUsd: known ? usd : undefined,
    costIsLowerBound: lowerBound,
  };
}

/**
 * The runs the strip reads: at most `cap` of them, and whether the rest held a run of the window, in which case the
 * strip's cost is a lower bound.
 */
export function capWindow(
  runs: readonly RunSummary[],
  now: Date,
  cap: number = STRIP_RUN_CAP,
): { readonly runs: readonly RunSummary[]; readonly cut: boolean } {
  if (runs.length <= cap) {
    return { runs, cut: false };
  }
  return { runs: runs.slice(0, cap), cut: runs.slice(cap).some((run) => inWindow(run, now)) };
}

export type StateFilter = 'all' | Extract<RunStatus, 'running' | 'escalated' | 'failed' | 'completed'>;

export interface RunFilter {
  readonly state: StateFilter;
  /** A workflow name; undefined is every workflow. */
  readonly workflow: string | undefined;
  /** Matches the run id (any part), the workflow name and the goal, case-insensitively. */
  readonly search: string;
}

/** The workflow names that occur, each once, in alphabetical order. */
export function workflowNames(runs: readonly RunSummary[]): string[] {
  return [...new Set(runs.flatMap((run) => (run.workflow === undefined ? [] : [run.workflow])))].sort(
    (a, b) => a.localeCompare(b),
  );
}

/** Runs of one workflow, or all of them; the strip reads these and not the state pills (AC-02). */
export function ofWorkflow(runs: readonly RunSummary[], workflow: string | undefined): readonly RunSummary[] {
  return workflow === undefined ? runs : runs.filter((run) => run.workflow === workflow);
}

/** The runs that pass all three filters, in their order (AC-04). */
export function filterRuns(runs: readonly RunSummary[], filter: RunFilter): readonly RunSummary[] {
  const needle = filter.search.trim().toLowerCase();
  return ofWorkflow(runs, filter.workflow).filter((run) => {
    if (filter.state !== 'all' && run.status !== filter.state) {
      return false;
    }
    if (needle === '') {
      return true;
    }
    return [run.runId, run.workflow ?? '', run.goal ?? ''].some((text) =>
      text.toLowerCase().includes(needle),
    );
  });
}

/**
 * How long a run took: start to end for a finished one, start to now for a running one. Undefined for a run with no
 * start, for a finished run with no end (one that died) and for a negative span (clock skew).
 */
export function durationMs(run: RunSummary, now: Date): number | undefined {
  const start = startedMs(run);
  if (start === undefined) {
    return undefined;
  }
  let end: number | undefined;
  if (run.status === 'running') {
    end = now.getTime();
  } else if (run.endedAt !== undefined) {
    const at = Date.parse(run.endedAt);
    end = Number.isFinite(at) ? at : undefined;
  }
  if (end === undefined || end < start) {
    return undefined;
  }
  return end - start;
}
