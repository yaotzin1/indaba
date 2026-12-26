import type { RunSummary } from '@indaba/engine';

/**
 * The rules of the runs screen without a screen, the same as the web view's `runs-model` (specs/runs-screen-redesign):
 * the strip, the filters and the duration. Pure; `now` is given.
 */

/** The window of the strip's success rate and cost, in milliseconds. */
export const WINDOW_MS = 7 * 86_400_000;
/** The most runs the strip reads; past it the strip says "at least". */
export const STRIP_RUN_CAP = 500;

export interface Summary {
  readonly active: number;
  readonly needsAttention: number;
  /** Completed over finished in the window, 0 to 1; undefined with no finished run. */
  readonly successRate: number | undefined;
  /** The known costs of the window added up; undefined when none is known. */
  readonly costUsd: number | undefined;
  readonly costIsLowerBound: boolean;
}

function startedMs(run: RunSummary): number | undefined {
  const at = run.startedAt === undefined ? Number.NaN : Date.parse(run.startedAt);
  return Number.isFinite(at) ? at : undefined;
}

/** Whether the run started in the seven days that end at `now`. */
export function inWindow(run: RunSummary, now: Date): boolean {
  const at = startedMs(run);
  return at !== undefined && at <= now.getTime() && at > now.getTime() - WINDOW_MS;
}

export function summaryOf(all: readonly RunSummary[], now: Date, cap: number = STRIP_RUN_CAP): Summary {
  const runs = all.slice(0, cap);
  let active = 0;
  let needsAttention = 0;
  let completed = 0;
  let finished = 0;
  let usd = 0;
  let known = false;
  let lowerBound = all.slice(cap).some((run) => inWindow(run, now));
  for (const run of runs) {
    active += run.status === 'running' ? 1 : 0;
    needsAttention += run.status === 'escalated' ? 1 : 0;
    if (!inWindow(run, now)) {
      continue;
    }
    if (run.status === 'completed' || run.status === 'failed' || run.status === 'escalated') {
      finished += 1;
      completed += run.status === 'completed' ? 1 : 0;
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

export const STATE_FILTERS = ['all', 'running', 'escalated', 'failed', 'completed'] as const;
export type StateFilter = (typeof STATE_FILTERS)[number];

export interface RunFilter {
  readonly state: StateFilter;
  /** A workflow name; undefined is every workflow. */
  readonly workflow: string | undefined;
  /** Matches the run id, the workflow name and the goal, case-insensitively. */
  readonly search: string;
}

/** The workflow names that occur, each once, in alphabetical order. */
export function workflowNames(runs: readonly RunSummary[]): string[] {
  return [...new Set(runs.flatMap((run) => (run.workflow === undefined ? [] : [run.workflow])))].sort(
    (a, b) => a.localeCompare(b),
  );
}

export function ofWorkflow(runs: readonly RunSummary[], workflow: string | undefined): readonly RunSummary[] {
  return workflow === undefined ? runs : runs.filter((run) => run.workflow === workflow);
}

export function filterRuns(runs: readonly RunSummary[], filter: RunFilter): readonly RunSummary[] {
  const needle = filter.search.trim().toLowerCase();
  return ofWorkflow(runs, filter.workflow).filter(
    (run) =>
      (filter.state === 'all' || run.status === filter.state) &&
      (needle === '' ||
        [run.runId, run.workflow ?? '', run.goal ?? ''].some((text) => text.toLowerCase().includes(needle))),
  );
}

/** Start to end, or start to now for a running run; undefined without a start or an end, or for a negative span. */
export function durationMs(run: RunSummary, now?: Date): number | undefined {
  const start = startedMs(run);
  const end =
    run.status === 'running'
      ? (now?.getTime() ?? Number.NaN)
      : run.endedAt === undefined
        ? Number.NaN
        : Date.parse(run.endedAt);
  return start === undefined || !Number.isFinite(end) || end < start ? undefined : end - start;
}
