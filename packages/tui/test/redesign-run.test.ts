import type { AttemptView, RunnerView, RunState, StepView } from '@indaba/engine';
import { describe, expect, it } from 'vitest';
import { computeLayout } from '../src/layout.js';
import {
  attemptOf,
  defaultStep,
  failurePolicy,
  runnersOfAttempt,
  shownAttempt,
  stepOfAttempt,
  stepSpends,
  tokens,
} from '../src/run-model.js';
import { buildScreen, costLinesOf } from '../src/screen.js';
import { initialUi } from '../src/ui-state.js';
import { MAX_BULK, type ManageState, openManage, reduceManage } from '../src/workflows-flow.js';
import { run, sampleRecords, T } from './fixtures.js';
import { entry, listing } from './workflows-fixtures.js';

const attempt = (n: number, outcome: string, from: number, to?: number): AttemptView =>
  ({ attempt: n, outcome, startedAt: T(from), endedAt: to === undefined ? undefined : T(to) }) as never;

const runner = (over: Partial<RunnerView>): RunnerView =>
  ({
    spanId: 's1',
    name: 'claude-code',
    operation: 'invoke_agent',
    status: 'ok',
    startedAt: T(1),
    endedAt: T(2),
    exitCode: 0,
    costUsd: 0.3,
    inputTokens: 1200,
    outputTokens: 50,
    ...over,
  }) as RunnerView;

const base = run(...sampleRecords());
const step = (over: Partial<StepView>): StepView => ({ ...(base.steps[0] as StepView), ...over });

const retried = step({
  id: 'build',
  status: 'COMPLETED',
  attempts: 2,
  history: [attempt(1, 'FAILED', 0, 10), attempt(2, 'COMPLETED', 20, 30)],
  runners: [
    runner({
      spanId: 'a',
      label: 'pnpm qa\nsecond',
      operation: 'execute_tool',
      exitCode: 1,
      startedAt: T(1),
    }),
    runner({ spanId: 'b', startedAt: T(21), costUsd: undefined }),
    runner({
      spanId: 'c',
      startedAt: T(22),
      endedAt: undefined,
      exitCode: undefined,
      status: 'running' as never,
    }),
  ],
  blocks: [
    { spanId: 'a', lines: ['old output'], partialLine: '' },
    { spanId: 'b', lines: ['new output'], partialLine: 'tail' },
  ] as never,
  output: ['old output', 'new output'],
});

describe('which step and attempt are shown', () => {
  it('prefers the running step, then the last that ended badly, then the first', () => {
    const at = (status: string) => step({ status: status as never });
    expect(defaultStep([at('COMPLETED'), at('RUNNING')])).toBe(1);
    expect(defaultStep([at('FAILED'), at('ESCALATED'), at('PENDING')])).toBe(1);
    expect(defaultStep([at('COMPLETED')])).toBe(0);
  });

  it('opens the latest attempt, or the last bad one when several were bad and the latest was good', () => {
    expect(shownAttempt(retried)).toBe(2);
    const many = step({
      history: [attempt(1, 'FAILED', 0, 1), attempt(2, 'FAILED', 2, 3), attempt(3, 'COMPLETED', 4, 5)],
    });
    expect(shownAttempt(many)).toBe(2);
    expect(shownAttempt(step({ history: [] }))).toBeUndefined();
    expect(attemptOf(retried, 1)?.attempt).toBe(1);
    expect(attemptOf(retried, 9)?.attempt).toBe(2);
  });

  it('keeps each attempt to its own calls and output', () => {
    expect(runnersOfAttempt(retried, attemptOf(retried, 1)).map((r) => r.spanId)).toEqual(['a']);
    expect(stepOfAttempt(retried, attemptOf(retried, 2)).output).toEqual(['new output', 'tail']);
    const unattributed = { ...retried, blocks: [] as never };
    expect(stepOfAttempt(unattributed, attemptOf(unattributed, 1)).output).toEqual([]);
    expect(stepOfAttempt(unattributed, attemptOf(unattributed, 2)).output).toEqual(retried.output);
  });
});

const state: RunState = {
  ...base,
  status: 'failed',
  steps: [retried, step({ id: 'free', history: [], runners: [runner({ spanId: 'd', costUsd: undefined })] })],
  cost: { usd: 0.3, unknown: 2, calls: 3 },
};

describe('cost and commands', () => {
  it('counts model calls only, and draws no bar for an unknown step', () => {
    const [build, free] = stepSpends(state.steps);
    expect(build).toMatchObject({ cost: { calls: 1, unknown: 1 }, running: 1, share: undefined });
    expect(free?.share).toBeUndefined();
    expect(stepSpends([step({ runners: [runner({})] })])[0]?.share).toBe(1);
    expect([tokens(undefined), tokens(12), tokens(8100), tokens(1_200_000)]).toEqual([
      '?',
      '12',
      '8.1k',
      '1.2M',
    ]);
  });

  it.each([
    [160, false],
    [80, true],
  ])('shows the cost panel at %i columns', (columns, ascii) => {
    const known = { ...state, steps: [step({ id: 'known', runners: [runner({})] }), ...state.steps] };
    const layout = computeLayout(columns, 30);
    const text = buildScreen(known, { ...initialUi(), panel: 'cost', chosen: true }, layout, {
      ascii,
      attached: false,
    })
      .detail.map((r) => r.text)
      .join('\n');
    expect(text).toContain('at least $0.30');
    expect(text).toContain('known');
    expect(text).toContain('unknown');
    expect(text).not.toContain('$0.00');
    expect(text.toLowerCase()).not.toContain('budget');
    expect(costLinesOf(known, layout.detailWidth, ascii)).toBeGreaterThan(5);
  });

  it('lists the calls of the attempt with a mark beside each exit code', () => {
    const layout = computeLayout(160, 30);
    for (const [ascii, mark] of [
      [false, '× 1'],
      [true, 'x 1'],
    ] as const) {
      const text = buildScreen(state, { ...initialUi(), chosen: true, attempt: 1 }, layout, {
        ascii,
        attached: false,
      })
        .detail.map((r) => r.text)
        .join('\n');
      expect(text).toContain('What happened');
      expect(text).toContain('pnpm qa');
      expect(text).toContain(mark);
    }
  });

  it('says the failure policy only when the run recorded its structure', () => {
    const policy = (onFailure: unknown) =>
      failurePolicy({ ...state, structure: [{ id: 'build', dependsOn: [], onFailure }] as never }, 'build');
    expect(policy(undefined)).toContain('none');
    expect(policy({ action: 'escalate' })).toContain('escalate to a person');
    expect(policy({ action: 'retry_step', maxRetries: 1 })).toContain('retry up to 1 time,');
    expect(policy({ action: 'rollback' })).toContain('rollback');
  });
});

describe('the Workflows screen starts and changes several (AC-18)', () => {
  const ids = Array.from({ length: MAX_BULK + 1 }, (_, i) => i.toString(16).padStart(16, '0'));
  const listed = (count: number): ManageState =>
    reduceManage(openManage(), {
      listed: listing(ids.slice(0, count).map((id, i) => entry({ id, name: `w${i}`, tags: ['a'] }))),
    }).state as ManageState;
  const keys = (from: ManageState, ...all: string[]): ManageState =>
    all.reduce(
      (s, k) =>
        reduceManage(s, { press: k === 'enter' || k === 'down' ? k : { char: k } }).state as ManageState,
      from,
    );

  it('starts a valid entry with Enter or n', () => {
    for (const press of ['enter', { char: 'n' }] as const) {
      expect(reduceManage(listed(1), { press }).start).toEqual({ id: ids[0], name: 'w0' });
    }
  });

  it('checks entries and assigns a project, adds tags or hides them', () => {
    const checked = keys(listed(3), ' ', 'down', ' ');
    expect(checked).toMatchObject({ checked: [ids[0], ids[1]] });
    expect(keys(checked, 'P', 'z', 'enter').effect).toMatchObject({
      type: 'bulk',
      items: [{ request: { project: 'z' } }, { request: { project: 'z' } }],
    });
    expect(keys(checked, 'T', 'b', 'enter').effect).toMatchObject({
      items: [{ request: { tags: ['a', 'b'] } }, { request: { tags: ['a', 'b'] } }],
    });
    expect(keys(checked, 'P', 'enter')).toMatchObject({
      kind: 'bulkEdit',
      problem: 'Type the project first.',
    });
    const hidden = keys(checked, 'X');
    expect(hidden.effect).toMatchObject({
      items: [{ request: { hidden: true } }, { request: { hidden: true } }],
    });
    const done = reduceManage(hidden, { bulked: { done: 1, failed: 1, why: 'locked' } }).state;
    expect(done).toMatchObject({ kind: 'list', notice: 'Changed 1, 1 failed: locked', checked: [] });
  });

  it('checks at most fifty', () => {
    let s = listed(MAX_BULK + 1);
    for (let i = 0; i <= MAX_BULK; i += 1) {
      s = keys(s, ' ', 'down');
    }
    expect(s).toMatchObject({ notice: `At most ${MAX_BULK} entries can be changed at once` });
    expect((s as { checked: readonly string[] }).checked).toHaveLength(MAX_BULK);
  });
});
