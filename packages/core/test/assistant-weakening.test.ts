import { describe, expect, it } from 'vitest';
import { changedGuardTypes, classifyEdit } from '../src/index.js';

const draft = {
  steps: [
    { id: 'code', runner: 'claude-code', goal: 'g', isolation: 'git_worktree', arbiter: 'human' },
    { id: 'test', runner: 'shell', commands: ['pnpm test'] },
    { id: 'note', runner: 'claude-code', goal: 'n' },
  ],
};

const reasons = (edit: Parameters<typeof classifyEdit>[0]) => classifyEdit(edit, draft).reasons;

describe('edits that weaken a workflow are accepted one by one (AC-13)', () => {
  it('marks the removal of a test step that has no guard', () => {
    expect(reasons({ op: 'removeStep', id: 'test', reason: 'r' })).toEqual(['shell_command']);
    expect(reasons({ op: 'remove', path: ['steps', 1], reason: 'r' })).toEqual(['shell_command']);
  });

  it('marks the removal of isolation, and its change to none', () => {
    expect(reasons({ op: 'remove', path: ['steps', 0, 'isolation'], reason: 'r' })).toEqual(['isolation']);
    expect(reasons({ op: 'set', path: ['steps', 0, 'isolation'], value: 'none', reason: 'r' })).toEqual([
      'isolation',
    ]);
  });

  it('marks the removal of an arbiter, also with its step', () => {
    expect(reasons({ op: 'remove', path: ['steps', 0, 'arbiter'], reason: 'r' })).toEqual(['arbiter']);
    expect(reasons({ op: 'removeStep', id: 'code', reason: 'r' })).toEqual(['arbiter', 'isolation']);
  });

  it('leaves a step with nothing to lose unmarked', () => {
    expect(classifyEdit({ op: 'removeStep', id: 'note', reason: 'r' }, draft).highImpact).toBe(false);
  });
});

describe('the guards an edit changes are named once each (AC-22)', () => {
  it('names one type when the same edit changes it on two steps', () => {
    const steps = (paths: string[]) => ({
      steps: ['a', 'b'].map((id) => ({ id, runner: 'x', guards: [{ type: 'diff_within_scope', paths }] })),
    });
    expect(changedGuardTypes(steps(['src/**']), steps(['**']))).toEqual(['diff_within_scope']);
  });
});
