import type { StepView } from '@indaba/engine';
import { describe, expect, it } from 'vitest';
import { stepLine } from '../src/screen.js';

// specs/step-fanout, AC-07: a step that an expansion added is shown as a branch of the step that was expanded.

function view(id: string, patch: Partial<StepView> = {}): StepView {
  return {
    id,
    status: 'RUNNING',
    attempts: 1,
    history: [],
    reason: undefined,
    startedAt: undefined,
    endedAt: undefined,
    runners: [],
    skipped: [],
    toolCalls: {},
    permissions: { allowed: 0, rejected: 0 },
    consensus: undefined,
    output: [],
    partialLine: '',
    outputTruncated: false,
    thoughts: [],
    partialThought: '',
    ...patch,
  };
}

describe('stepLine and an added step', () => {
  it('is unchanged for a step of the workflow file', () => {
    expect(stepLine(view('plan'), true)).not.toContain('from');
    expect(stepLine(view('plan'), true)).toContain('plan');
  });

  it('marks an added step as a branch and names the step it came from', () => {
    const line = stepLine(view('build-a'), false, 'build');
    expect(line).toContain('└ build-a');
    expect(line.endsWith('from build')).toBe(true);
  });

  it('uses a plain branch mark on an ascii terminal and still shows retries and waiting', () => {
    const line = stepLine(view('build-a', { attempts: 2, waitingFor: 'build-b' }), true, 'build');
    expect(line).toContain('`- build-a');
    expect(line).toContain('x2');
    expect(line).toContain('waiting for build-b');
    expect(line.endsWith('from build')).toBe(true);
  });
});
