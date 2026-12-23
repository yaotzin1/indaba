import { describe, expect, it } from 'vitest';
import type { CostRow } from '../src/cost.js';
import {
  attemptOutput,
  attemptsOf,
  COMMAND_CHARS,
  commandRows,
  costShares,
  cutCommand,
  findMatches,
  lineKind,
  MAX_OUTPUT_LINES,
  runnersOfAttempt,
  visibleOutput,
} from '../src/run-model.js';
import { attempt, runner, step, T } from './fixtures.js';

describe('which attempt is shown (AC-11)', () => {
  it('has no tabs and nothing shown for a step with no recorded attempts', () => {
    expect(attemptsOf(step('a'))).toEqual({ tabs: [], shown: undefined });
  });

  it('shows the newest attempt, and marks it as the latest', () => {
    const found = attemptsOf(
      step('a', { history: [attempt(1, 'FAILED', 0, 4), attempt(2, 'COMPLETED', 5, 9)] }),
    );
    expect(found.shown).toBe(2);
    expect(found.tabs.map((tab) => [tab.attempt, tab.latest, tab.look.word])).toEqual([
      [1, false, 'failed'],
      [2, true, 'completed'],
    ]);
  });

  it('shows the last attempt that ended badly when several did and the newest ended well', () => {
    const history = [
      attempt(1, 'FAILED', 0, 4),
      attempt(2, 'ESCALATED', 5, 9),
      attempt(3, 'COMPLETED', 10, 12),
    ];
    expect(attemptsOf(step('a', { history })).shown).toBe(2);
  });

  it('shows the newest when only one earlier attempt ended badly, or when the newest is the bad one', () => {
    expect(
      attemptsOf(step('a', { history: [attempt(1, 'FAILED', 0, 4), attempt(2, 'COMPLETED', 5, 9)] })).shown,
    ).toBe(2);
    expect(
      attemptsOf(
        step('a', {
          history: [attempt(1, 'FAILED', 0, 4), attempt(2, 'FAILED', 5, 9), attempt(3, 'FAILED', 10, 11)],
        }),
      ).shown,
    ).toBe(3);
  });

  it('shows the attempt that is still running, because it is the live one', () => {
    const history = [attempt(1, 'FAILED', 0, 4), attempt(2, 'FAILED', 5, 9), attempt(3, 'RUNNING', 10)];
    expect(attemptsOf(step('a', { history })).shown).toBe(3);
  });
});

describe('the commands of an attempt (AC-10)', () => {
  const calls = step('a', {
    history: [attempt(1, 'FAILED', 0, 10), attempt(2, 'COMPLETED', 20, 30)],
    runners: [
      runner({
        spanId: 'x1',
        name: 'shell',
        label: 'pnpm test --run\nsecond line',
        operation: 'execute_tool',
        startedAt: T(1),
        endedAt: T(3),
        exitCode: 2,
      }),
      runner({
        spanId: 'x2',
        name: 'shell',
        operation: 'execute_tool',
        startedAt: T(21),
        endedAt: T(26),
        exitCode: 0,
      }),
      runner({
        spanId: 'x3',
        name: 'shell',
        operation: 'execute_tool',
        startedAt: T(27),
        endedAt: undefined,
        exitCode: undefined,
      }),
    ],
  });

  it('keeps only the calls that began in the attempt', () => {
    const [first, second] = attemptsOf(calls).tabs;
    expect(runnersOfAttempt(calls, first).map((r) => r.spanId)).toEqual(['x1']);
    expect(runnersOfAttempt(calls, second).map((r) => r.spanId)).toEqual(['x2', 'x3']);
    expect(runnersOfAttempt(calls, undefined)).toHaveLength(3);
  });

  it('numbers the rows and says success or failure from the exit code, never from colour', () => {
    const [first, second] = attemptsOf(calls).tabs;
    expect(commandRows(calls, first).map((r) => [r.number, r.outcome, r.exitCode, r.ms])).toEqual([
      [1, 'failed', 2, 2000],
    ]);
    expect(commandRows(calls, second).map((r) => [r.number, r.outcome, r.exitCode, r.ms])).toEqual([
      [1, 'ok', 0, 5000],
      [2, 'unknown', undefined, undefined],
    ]);
  });

  it('shows the recorded label as the command, and the runner name when there is none', () => {
    const [first, second] = attemptsOf(calls).tabs;
    const [row] = commandRows(calls, first);
    expect(row?.text).toBe('pnpm test --run …');
    expect(row?.full).toBe('pnpm test --run\nsecond line');
    expect(row?.runner).toBe('shell');
    expect(commandRows(calls, second)[0]).toMatchObject({ text: 'shell', full: 'shell', runner: 'shell' });
  });

  it('cuts a command to its first line and 80 characters, and keeps the whole text', () => {
    expect(cutCommand('pnpm test')).toBe('pnpm test');
    expect(cutCommand('one\ntwo')).toBe('one …');
    const long = 'x'.repeat(100);
    expect(cutCommand(long)).toHaveLength(COMMAND_CHARS);
    expect(cutCommand(long).endsWith('…')).toBe(true);
    expect(cutCommand(`${'y'.repeat(100)}\nsecond`)).toHaveLength(COMMAND_CHARS);
  });
});

describe('the output of an attempt (AC-12)', () => {
  const two = step('a', {
    history: [attempt(1, 'FAILED', 0, 10), attempt(2, 'COMPLETED', 20, 30)],
    runners: [
      runner({ spanId: 'x1', startedAt: T(1), endedAt: T(3) }),
      runner({ spanId: 'x2', startedAt: T(21), endedAt: T(26) }),
    ],
    blocks: [
      { spanId: 'x1', lines: ['first try'], partialLine: '' },
      { spanId: 'x2', lines: ['second try', 'done'], partialLine: 'tail' },
    ],
    output: ['first try', 'second try', 'done'],
    partialLine: 'tail',
  });

  it('is the blocks of the calls in that attempt, with where each call begins', () => {
    const [first, second] = attemptsOf(two).tabs;
    expect(attemptOutput(two, first)).toMatchObject({
      lines: ['first try'],
      anchors: { x1: 0 },
      perCall: true,
    });
    expect(attemptOutput(two, second)).toMatchObject({
      lines: ['second try', 'done', 'tail'],
      anchors: { x2: 0 },
    });
  });

  it('puts a heading before each call of a debate and anchors the call at its heading', () => {
    const debate = step('a', {
      runners: [
        runner({ spanId: 'c1', participant: 'agent1', round: 1 }),
        runner({ spanId: 'c2', participant: 'agent2', round: 1 }),
      ],
      blocks: [
        { spanId: 'c1', lines: ['PROPOSAL: a'], partialLine: '' },
        { spanId: 'c2', lines: ['AGREEMENT: b'], partialLine: '' },
      ],
      blocksDropped: 3,
    });
    const out = attemptOutput(debate, undefined);
    expect(out.lines).toEqual([
      '── agent1 · claude-code · round 1 · PROPOSAL ──',
      'PROPOSAL: a',
      '── agent2 · claude-code · round 1 · AGREEMENT ──',
      'AGREEMENT: b',
    ]);
    expect(out.anchors).toEqual({ c1: 0, c2: 2 });
    expect(out.dropped).toBe(3);
  });

  it('falls back to the whole text of the step when the view kept no blocks', () => {
    const older = step('a', { output: ['one', 'two'], partialLine: 'three' });
    expect(attemptOutput(older, undefined)).toEqual({
      lines: ['one', 'two', 'three'],
      anchors: {},
      perCall: false,
      dropped: 0,
    });
  });

  it('cuts the text at the most lines the box holds and says how many are left out', () => {
    const lines = Array.from({ length: MAX_OUTPUT_LINES + 7 }, (_, i) => `line ${i}`);
    const shown = visibleOutput(lines);
    expect(shown.lines).toHaveLength(MAX_OUTPUT_LINES);
    expect(shown.hidden).toBe(7);
    expect(visibleOutput(['a'], 5)).toEqual({ lines: ['a'], hidden: 0 });
    expect(visibleOutput(['a', 'b', 'c'], 2)).toEqual({ lines: ['a', 'b'], hidden: 1 });
  });
});

describe('what a line looks like (AC-13)', () => {
  it.each([
    ['+added line', 'added'],
    ['-removed line', 'removed'],
    ['+++ b/file.ts', 'plain'],
    ['--- a/file.ts', 'plain'],
    ['  Expected: 1', 'expected'],
    ['Received: 2', 'received'],
    ['TypeError: x is not a function', 'error'],
    ['npm ERR! code 1', 'error'],
    ['FAIL packages/a.test.ts', 'error'],
    ['just text', 'plain'],
    ['', 'plain'],
  ])('%j is %s', (line, kind) => {
    expect(lineKind(line)).toBe(kind);
  });
});

describe('search', () => {
  it('finds every occurrence, ignoring case, in the order of the text', () => {
    expect(findMatches(['Foo bar foo', 'none', 'FOO'], 'foo')).toEqual([
      { line: 0, from: 0, to: 3 },
      { line: 0, from: 8, to: 11 },
      { line: 2, from: 0, to: 3 },
    ]);
  });

  it('finds nothing for an empty query', () => {
    expect(findMatches(['a'], '')).toEqual([]);
  });
});

describe('the share of each step in the cost (AC-17)', () => {
  const row = (id: string, usd: number, calls: number, unknown: number): CostRow => ({
    id,
    cost: { usd, unknown, calls },
    running: 0,
    inputTokens: undefined,
    outputTokens: undefined,
  });

  it('divides by the known costs, and gives a step with no price no bar instead of zero', () => {
    const shares = costShares([
      row('a', 0.3, 1, 0),
      row('b', 0.1, 2, 1),
      row('c', 0, 1, 1),
      row('d', 0, 0, 0),
    ]);
    expect(shares.map((s) => s.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(shares[0]?.share).toBeCloseTo(0.75);
    expect(shares[1]?.share).toBeCloseTo(0.25);
    expect(shares[2]?.share).toBeUndefined();
    expect(shares[3]?.share).toBeUndefined();
  });

  it('gives a known free step a share of zero rather than dividing by zero', () => {
    expect(costShares([row('a', 0, 1, 0)])[0]?.share).toBe(0);
  });
});
