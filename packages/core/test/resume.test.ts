import { describe, expect, it } from 'vitest';
import { compareWorkflowDigests, type WorkflowDigests } from '../src/index.js';

const digests = (source: string, header: string, steps: Record<string, string>): WorkflowDigests => ({
  source,
  header,
  steps: new Map(Object.entries(steps)),
});

describe('compareWorkflowDigests', () => {
  const recorded = digests('s', 'h', { one: '1', two: '2' });

  it.each([
    ['the same file', digests('s', 'other', {}), 'same', []],
    ['a step that runs', digests('t', 'h', { one: '1', two: 'x' }), 'changed_in_steps_that_run', ['two']],
    ['an added step', digests('t', 'h', { one: '1', two: '2', three: '3' }), 'changed_in_steps_that_run', []],
    ['a reused step', digests('t', 'h', { one: 'x', two: '2' }), 'changed_where_it_matters', ['one']],
    ['the header', digests('t', 'x', { one: '1', two: '2' }), 'changed_where_it_matters', []],
    ['a removed reused step', digests('t', 'h', { two: '2' }), 'changed_where_it_matters', ['one']],
  ])('reports a change to %s', (_name, current, outcome, changed) => {
    const comparison = compareWorkflowDigests(recorded, current, ['one']);
    expect(comparison.outcome).toBe(outcome);
    expect(comparison.changedSteps).toEqual(changed);
  });
});
