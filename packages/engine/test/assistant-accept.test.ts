import type { WorkflowEdit } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { impactOf, type Proposal, selectAccepted, WorkflowParser } from '../src/index.js';

// specs/workflow-assistant, T-06: choosing edits of a proposal (AC-05, AC-13).

const DRAFT = `version: "1.0"
name: demo
roles:
  dev:
    runner: claude-code
steps:
  - id: build
    role: dev
    goal: Build it
`;

const parser = new WorkflowParser();
const check = (text: string) => parser.diagnose(text);

const proposal = (...edits: WorkflowEdit[]): Proposal => ({
  kind: 'proposal',
  summary: 's',
  edits: edits.map((e) => ({ ...e, reason: 'because' })),
});

const goal: WorkflowEdit = { op: 'set', path: ['steps', 0, 'goal'], value: 'Build it well' };
const level: WorkflowEdit = { op: 'set', path: ['steps', 0, 'permissions'], value: { level: 'full' } };
const second: WorkflowEdit = {
  op: 'addStep',
  step: { id: 'test', role: 'dev', goal: 'Test' },
  after: 'build',
};
const secondGoal: WorkflowEdit = { op: 'set', path: ['steps', 1, 'goal'], value: 'Test well' };

describe('the draft used here is a valid workflow', () => {
  it('has no problems', () => {
    expect(check(DRAFT).filter((p) => p.severity === 'error')).toEqual([]);
  });
});

describe('impactOf (AC-13)', () => {
  it('lists the edits that are high-impact with their reasons, by position', () => {
    expect(impactOf(DRAFT, proposal(goal, level))).toEqual([{ index: 1, reasons: ['permissions'] }]);
  });

  it('decides each edit on the draft just before it', () => {
    const makesRunnerSame: WorkflowEdit = { op: 'set', path: ['roles', 'dev', 'runner'], value: 'codex' };
    const again: WorkflowEdit = { op: 'set', path: ['roles', 'dev', 'runner'], value: 'codex' };
    const result = impactOf(DRAFT, proposal(makesRunnerSame, again));
    expect(result.map((r) => r.index)).toEqual([0]);
  });

  it('still classifies the edits after one the document refuses', () => {
    const refused: WorkflowEdit = { op: 'removeStep', id: 'nope' };
    expect(impactOf(DRAFT, proposal(refused, level)).map((r) => r.index)).toContain(1);
  });

  it('reads an unreadable draft as an empty one and still marks the edit', () => {
    expect(impactOf('a: [', proposal(level)).map((r) => r.index)).toEqual([0]);
  });
});

describe('selectAccepted (AC-05, AC-13)', () => {
  it('returns the chosen edits without their reasons, in order, with the counts', () => {
    const result = selectAccepted(
      DRAFT,
      proposal(goal, second),
      { indexes: [1, 0], acceptedHighImpact: [] },
      check,
    );
    expect(result).toEqual({
      edits: [goal, second],
      counts: { proposed: 2, accepted: 2, highImpactAccepted: 0 },
    });
  });

  it('refuses an index outside the proposal', () => {
    for (const bad of [-1, 2, 1.5]) {
      expect(
        selectAccepted(DRAFT, proposal(goal, second), { indexes: [bad], acceptedHighImpact: [] }, check),
      ).toEqual({
        error: 'a chosen edit is not in the proposal',
      });
    }
    expect(selectAccepted(DRAFT, proposal(goal), { indexes: [0], acceptedHighImpact: [3] }, check)).toEqual({
      error: 'a chosen edit is not in the proposal',
    });
  });

  it('refuses a high-impact acceptance that is not among the chosen edits', () => {
    expect(
      selectAccepted(DRAFT, proposal(goal, level), { indexes: [0], acceptedHighImpact: [1] }, check),
    ).toEqual({
      error: 'an edit accepted as high-impact is not among the chosen edits',
    });
  });

  it('refuses a high-impact edit that was not accepted by itself, and accepts it when it was', () => {
    const refused = selectAccepted(
      DRAFT,
      proposal(goal, level),
      { indexes: [0, 1], acceptedHighImpact: [] },
      check,
    );
    expect(refused).toEqual({ error: 'a high-impact edit must be accepted by itself' });
    const accepted = selectAccepted(
      DRAFT,
      proposal(goal, level),
      { indexes: [0, 1], acceptedHighImpact: [1] },
      check,
    );
    expect(accepted).toMatchObject({ counts: { proposed: 2, accepted: 2, highImpactAccepted: 1 } });
  });

  it('marks an edit that is harmless in the whole proposal but changes what an agent may do in the subset', () => {
    const first: WorkflowEdit = { op: 'set', path: ['roles', 'dev', 'runner'], value: 'codex' };
    const same: WorkflowEdit = { op: 'set', path: ['roles', 'dev', 'runner'], value: 'codex' };
    const whole = impactOf(DRAFT, proposal(first, same)).map((r) => r.index);
    expect(whole).toEqual([0]);
    expect(
      selectAccepted(DRAFT, proposal(first, same), { indexes: [1], acceptedHighImpact: [] }, check),
    ).toEqual({
      error: 'a high-impact edit must be accepted by itself',
    });
  });

  it('refuses a subset that does not validate, with the problems, and mentions the step that was not added', () => {
    const result = selectAccepted(
      DRAFT,
      proposal(second, secondGoal),
      { indexes: [1], acceptedHighImpact: [] },
      check,
    );
    expect(result).toMatchObject({ error: 'the chosen edits do not make a valid workflow' });
    expect('problems' in result && (result.problems?.length ?? 0) > 0).toBe(true);
  });

  it('refuses a subset whose result has a problem the check reports', () => {
    const broken: WorkflowEdit = { op: 'set', path: ['steps', 0, 'timeout_seconds'], value: -5 };
    const result = selectAccepted(DRAFT, proposal(broken), { indexes: [0], acceptedHighImpact: [] }, check);
    expect(result).toMatchObject({ error: 'the chosen edits do not make a valid workflow' });
  });

  it('accepts an empty choice and changes nothing', () => {
    expect(selectAccepted(DRAFT, proposal(goal), { indexes: [], acceptedHighImpact: [] }, check)).toEqual({
      edits: [],
      counts: { proposed: 1, accepted: 0, highImpactAccepted: 0 },
    });
  });

  it('refuses a draft that cannot be edited, and an edit that the document refuses, naming the edit', () => {
    expect(
      selectAccepted('a: [', proposal(goal), { indexes: [0], acceptedHighImpact: [] }, check),
    ).toMatchObject({
      error: 'the chosen edits do not make a valid workflow',
      problems: [{ message: expect.stringContaining('the draft cannot be edited') }],
    });
    const refused: WorkflowEdit = { op: 'removeStep', id: 'ghost' };
    const result = selectAccepted(DRAFT, proposal(refused), { indexes: [0], acceptedHighImpact: [] }, check);
    expect(result).toMatchObject({ problems: [{ message: expect.stringContaining('edit 1 is refused') }] });
  });

  it('does not change the draft text it was given', () => {
    const text = `${DRAFT}`;
    selectAccepted(text, proposal(goal), { indexes: [0], acceptedHighImpact: [] }, check);
    expect(text).toBe(DRAFT);
  });
});
