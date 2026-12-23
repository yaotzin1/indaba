import type { RunStatus, RunSummary } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import {
  capWindow,
  durationMs,
  filterRuns,
  inWindow,
  ofWorkflow,
  STRIP_RUN_CAP,
  summaryOf,
  workflowNames,
} from '../src/runs-model.js';

const NOW = new Date('2026-12-22T12:00:00.000Z');
const DAY = 86_400_000;
const ago = (ms: number): string => new Date(NOW.getTime() - ms).toISOString();

function run(patch: Partial<RunSummary> & { readonly status?: RunStatus } = {}): RunSummary {
  return {
    runId: 'abc123',
    startedAt: ago(DAY),
    status: 'completed',
    workflow: 'build',
    cost: { usd: 1, unknown: 0, calls: 2 },
    ...patch,
  };
}

describe('summaryOf (runs-screen-redesign, AC-01 to AC-03)', () => {
  it('counts the active and the escalated runs, and reads no rate or cost from an empty list', () => {
    const empty = summaryOf([], NOW);
    expect(empty).toEqual({
      active: 0,
      needsAttention: 0,
      successRate: undefined,
      costUsd: undefined,
      costIsLowerBound: false,
    });
    const some = summaryOf([run({ status: 'running' }), run({ status: 'escalated' }), run()], NOW);
    expect([some.active, some.needsAttention]).toEqual([1, 1]);
  });

  it('rates completed over finished runs of the seven days, and says nothing when none finished', () => {
    const rate = summaryOf(
      [
        run(),
        run(),
        run({ status: 'failed' }),
        run({ status: 'escalated' }),
        run({ status: 'cancelled' }),
        run({ status: 'running' }),
      ],
      NOW,
    );
    expect(rate.successRate).toBe(0.5);
    expect(
      summaryOf([run({ status: 'running' }), run({ status: 'cancelled' })], NOW).successRate,
    ).toBeUndefined();
  });

  it('leaves a run outside the seven days out of the rate and the cost, but not out of the counts', () => {
    const old = run({ startedAt: ago(8 * DAY), status: 'escalated', cost: { usd: 9, unknown: 0, calls: 1 } });
    const s = summaryOf([old, run()], NOW);
    expect(s.successRate).toBe(1);
    expect(s.costUsd).toBe(1);
    expect(s.needsAttention).toBe(1);
    expect(inWindow(run({ startedAt: undefined }), NOW)).toBe(false);
    expect(inWindow(run({ startedAt: 'not a time' }), NOW)).toBe(false);
    expect(inWindow(run({ startedAt: ago(-DAY) }), NOW)).toBe(false);
  });

  it('sums known costs; a partial or unknown cost makes it a lower bound, and nothing known is unknown, not zero', () => {
    expect(summaryOf([run(), run()], NOW)).toMatchObject({ costUsd: 2, costIsLowerBound: false });
    expect(summaryOf([run(), run({ cost: { usd: 0.5, unknown: 1, calls: 3 } })], NOW)).toMatchObject({
      costUsd: 1.5,
      costIsLowerBound: true,
    });
    expect(summaryOf([run({ cost: { usd: 0, unknown: 2, calls: 2 } })], NOW)).toMatchObject({
      costUsd: undefined,
      costIsLowerBound: true,
    });
    expect(summaryOf([run({ cost: { usd: 0, unknown: 0, calls: 0 } })], NOW)).toMatchObject({
      costUsd: 0,
      costIsLowerBound: false,
    });
    expect(
      summaryOf(
        [run({ cost: { usd: 0, unknown: 1, calls: 1 } }), run({ cost: { usd: 0, unknown: 0, calls: 0 } })],
        NOW,
      ),
    ).toMatchObject({ costUsd: 0, costIsLowerBound: true });
  });
});

describe('capWindow', () => {
  it('keeps every run under the cap and cuts the rest, saying whether a cut run was in the window', () => {
    const runs = [run(), run(), run()];
    expect(capWindow(runs, NOW, 3)).toEqual({ runs, cut: false });
    expect(capWindow(runs, NOW, 2)).toEqual({ runs: runs.slice(0, 2), cut: true });
    expect(capWindow([run(), run({ startedAt: ago(30 * DAY) })], NOW, 1).cut).toBe(false);
    expect(STRIP_RUN_CAP).toBe(500);
    expect(capWindow(runs, NOW).cut).toBe(false);
  });
});

describe('filterRuns', () => {
  const runs = [
    run({ runId: 'aaa111', workflow: 'Build', goal: 'Ship the Release', status: 'running' }),
    run({ runId: 'bbb222', workflow: 'deploy', status: 'failed' }),
    run({ runId: 'ccc333', workflow: undefined, status: 'completed' }),
  ];
  const all = { state: 'all', workflow: undefined, search: '' } as const;

  it('filters by state, by workflow and by a search over id, name and goal, all together', () => {
    expect(filterRuns(runs, all)).toHaveLength(3);
    expect(filterRuns(runs, { ...all, state: 'failed' }).map((r) => r.runId)).toEqual(['bbb222']);
    expect(filterRuns(runs, { ...all, workflow: 'Build' }).map((r) => r.runId)).toEqual(['aaa111']);
    expect(filterRuns(runs, { ...all, search: '  A111 ' }).map((r) => r.runId)).toEqual(['aaa111']);
    expect(filterRuns(runs, { ...all, search: 'DEPLOY' }).map((r) => r.runId)).toEqual(['bbb222']);
    expect(filterRuns(runs, { ...all, search: 'release' }).map((r) => r.runId)).toEqual(['aaa111']);
    expect(filterRuns(runs, { state: 'failed', workflow: 'Build', search: '' })).toEqual([]);
  });

  it('lists the workflow names once, sorted, and ofWorkflow keeps every state', () => {
    expect(workflowNames([...runs, run({ workflow: 'deploy' })])).toEqual(['Build', 'deploy']);
    expect(ofWorkflow(runs, undefined)).toBe(runs);
    expect(ofWorkflow(runs, 'deploy')).toHaveLength(1);
  });
});

describe('durationMs', () => {
  it('runs from the start to now for a running run and to the end for a finished one', () => {
    expect(durationMs(run({ status: 'running', startedAt: ago(5000) }), NOW)).toBe(5000);
    expect(durationMs(run({ startedAt: ago(5000), endedAt: ago(2000) }), NOW)).toBe(3000);
  });

  it('is undefined with no start, no end on a finished run, an unreadable time or a negative span', () => {
    expect(durationMs(run({ startedAt: undefined }), NOW)).toBeUndefined();
    expect(durationMs(run({ startedAt: 'nope' }), NOW)).toBeUndefined();
    expect(durationMs(run(), NOW)).toBeUndefined();
    expect(durationMs(run({ endedAt: 'nope' }), NOW)).toBeUndefined();
    expect(durationMs(run({ startedAt: ago(1000), endedAt: ago(2000) }), NOW)).toBeUndefined();
    expect(durationMs(run({ status: 'running', startedAt: ago(-1000) }), NOW)).toBeUndefined();
  });
});
