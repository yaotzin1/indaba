import { describe, expect, it } from 'vitest';
import { cutCommand, failurePolicy, lineKind, stepSpends, tokens } from '../src/run-model.js';
import { filterRuns, inWindow, summaryOf, workflowNames } from '../src/runs-model.js';
import { asciiOnly, clipStart, keyBar, money, runCostText, shortCostText, wrapWords } from '../src/text.js';
import { filterSummary, passes, tagBadges, type WorkflowFilters } from '../src/workflow-filter.js';
import { makeRun } from './home-fixtures.js';

const NOW = new Date('2026-11-14T00:00:00.000Z');
const ESC = String.fromCharCode(27);

describe('money in words (no invented numbers)', () => {
  it.each([
    [{ usd: 0, unknown: 0, calls: 0 }, '$0.00 (no model calls)', '-'],
    [{ usd: 0, unknown: 2, calls: 2 }, 'unknown', 'unknown'],
    [{ usd: 0.53, unknown: 1, calls: 3 }, 'at least $0.53 (partial)', 'at least $0.53'],
    [{ usd: 1.2, unknown: 0, calls: 1 }, '$1.20', '$1.20'],
  ])('%o', (cost, long, short) => {
    expect(runCostText(cost)).toBe(long);
    expect(shortCostText(cost)).toBe(short);
  });

  it('does not show a positive amount as zero', () => {
    expect(money(0.001)).toBe('<$0.01');
  });
});

describe('the strip', () => {
  it('counts a window with nothing finished as no rate, never zero', () => {
    const summary = summaryOf([makeRun({ status: 'running' })], NOW);
    expect(summary.successRate).toBeUndefined();
    expect(summary.active).toBe(1);
  });

  it('counts only the last seven days, and says at least when a cost is unknown or runs are cut off', () => {
    const old = makeRun({ startedAt: '2026-10-01T00:00:00.000Z' });
    expect(inWindow(old, NOW)).toBe(false);
    expect(inWindow(makeRun({ startedAt: 'nonsense' }), NOW)).toBe(false);
    const unknown = makeRun({ status: 'failed', cost: { usd: 0, unknown: 1, calls: 1 } });
    const summary = summaryOf([makeRun(), unknown, old], NOW);
    expect(summary.successRate).toBe(0.5);
    expect(summary.costIsLowerBound).toBe(true);
    expect(summaryOf([makeRun(), makeRun()], NOW, 1).costIsLowerBound).toBe(true);
    expect(summaryOf([unknown], NOW).costUsd).toBeUndefined();
  });

  it('filters by state, workflow and a search of id, workflow and goal', () => {
    const list = [
      makeRun({ runId: 'abc1', workflow: 'b', status: 'failed', goal: 'Fix the Thing' }),
      makeRun({ runId: 'def2', workflow: 'a' }),
    ];
    const all = { state: 'all', workflow: undefined, search: '' } as const;
    expect(workflowNames(list)).toEqual(['a', 'b']);
    expect(filterRuns(list, { ...all, state: 'failed' })).toHaveLength(1);
    expect(filterRuns(list, { ...all, workflow: 'a' })[0]?.runId).toBe('def2');
    expect(filterRuns(list, { ...all, search: 'thing' })[0]?.runId).toBe('abc1');
    expect(filterRuns(list, { ...all, search: 'DEF' })[0]?.runId).toBe('def2');
  });
});

describe('text rules', () => {
  it('wraps at spaces, and inside a word only when it must', () => {
    expect(wrapWords('one two three', 8)).toEqual(['one two', 'three']);
    expect(wrapWords('abcdefgh', 3)).toEqual(['abc', 'def', 'gh']);
  });

  it('keeps the end of a path', () => {
    expect(clipStart('a/b/c.yml', 6)).toBe('…c.yml');
    expect(clipStart('a/b/c.yml', 6, true)).toBe('~c.yml');
  });

  it('folds everything above 7 bits, escapes included', () => {
    expect(asciiOnly(`é${ESC}[31m`)).toBe('??[31m');
  });

  it('keeps the pinned keys and leaves out whole keys that do not fit', () => {
    const bar = keyBar(['Enter open', 'n new', 's stop'], '? help  q quit', 34);
    expect(bar.endsWith('? help  q quit')).toBe(true);
    expect(bar).toContain('Enter open');
    expect(bar).not.toContain('s stop');
    expect(Array.from(bar).length).toBeLessThanOrEqual(34);
  });
});

describe('the dashboard model', () => {
  it('cuts a command to its first line and says that it did', () => {
    expect(cutCommand('pnpm qa\nrm x')).toBe('pnpm qa …');
    expect(cutCommand('x'.repeat(100), true)).toBe(`${'x'.repeat(77)}...`);
    expect(cutCommand('ls')).toBe('ls');
  });

  it('knows a diff line, an expectation and an error from the rest', () => {
    expect(lineKind('+ a')).toBe('added');
    expect(lineKind('- b')).toBe('removed');
    expect(lineKind('+++ b/x')).toBe('plain');
    expect(lineKind('  Expected: 1')).toBe('expected');
    expect(lineKind('Error: no')).toBe('error');
  });

  it('says nothing of a failure policy the trace does not record, and no share of an unknown cost', () => {
    expect(failurePolicy({ structure: undefined } as never, 'a')).toBeUndefined();
    expect(stepSpends([])).toEqual([]);
    expect(tokens(0)).toBeDefined();
  });
});

describe('the workflow filters', () => {
  const item = {
    name: 'Review',
    project: 'app',
    path: 'x/r.yml',
    tags: ['ci'],
    hidden: false,
    broken: false,
  };
  const none: WorkflowFilters = {
    state: 'all',
    project: undefined,
    tag: undefined,
    search: '',
    showHidden: false,
  };

  it('applies state, project, tag, search and hidden', () => {
    expect(passes(item, none)).toBe(true);
    expect(passes(item, { ...none, state: 'valid' })).toBe(true);
    expect(passes(item, { ...none, state: 'errors' })).toBe(false);
    expect(passes({ ...item, broken: true }, { ...none, state: 'valid' })).toBe(false);
    expect(passes(item, { ...none, state: 'hidden' })).toBe(false);
    expect(passes({ ...item, hidden: true }, none)).toBe(false);
    expect(passes({ ...item, hidden: true }, { ...none, state: 'hidden' })).toBe(true);
    expect(passes(item, { ...none, project: 'lib' })).toBe(false);
    expect(passes(item, { ...none, tag: 'docs' })).toBe(false);
    expect(passes(item, { ...none, search: 'R.YML' })).toBe(true);
    expect(passes(item, { ...none, search: 'zzz' })).toBe(false);
  });

  it('names the filters in force and shows at most three tags', () => {
    expect(filterSummary({ ...none, state: 'errors', project: 'app', tag: 'ci' }, (t) => t)).toBe(
      'Has errors, project app, tag ci',
    );
    expect(tagBadges(['a', 'b', 'c', 'd', 'e'], (t) => t)).toBe('[a] [b] [c] +2');
  });
});
