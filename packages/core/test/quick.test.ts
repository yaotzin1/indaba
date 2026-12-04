import { describe, expect, it } from 'vitest';
import {
  PermissionLevel,
  parseQuickAgent,
  QUICK_DEBATE_INSTRUCTION,
  QUICK_WORKFLOW_NAME,
  type QuickRunRequest,
  quickWorkflow,
} from '../src/index.js';

/** specs/quick-run, slice 2 (T-07): the builder of a quick run. */

const request = (overrides: Partial<QuickRunRequest> = {}): QuickRunRequest => ({
  stepId: 'quick-1',
  goal: 'Is plan.md ready to build?',
  agents: [{ runner: 'claude-code' }],
  files: [],
  level: PermissionLevel.Read,
  write: [],
  ...overrides,
});

const document = (overrides: Partial<QuickRunRequest> = {}): Record<string, unknown> => {
  const result = quickWorkflow(request(overrides));
  if (!('document' in result)) {
    throw new Error(`problems: ${JSON.stringify(result.problems)}`);
  }
  return { ...result.document };
};

const problems = (overrides: Partial<QuickRunRequest>): readonly unknown[] => {
  const result = quickWorkflow(request(overrides));
  return 'problems' in result ? result.problems : [];
};

describe('parseQuickAgent (AC-01)', () => {
  it('splits at the first colon, so a model keeps its own colons', () => {
    expect(parseQuickAgent('claude-code')).toEqual({ agent: { runner: 'claude-code' } });
    expect(parseQuickAgent('openrouter:anthropic/claude-3.7-sonnet:thinking')).toEqual({
      agent: { runner: 'openrouter', model: 'anthropic/claude-3.7-sonnet:thinking' },
    });
    expect(parseQuickAgent('openclaw:big')).toEqual({ agent: { runner: 'openclaw', model: 'big' } });
  });

  it.each([
    '',
    ':model',
    'runner:',
    '-runner',
    'runner:-model',
    'run ner',
    'runner:mo del',
    'runner:model\n',
    `runner:a${String.fromCharCode(0)}b`,
  ])('refuses %j as a bad agent, with the text as written', (text) => {
    expect(parseQuickAgent(text)).toEqual({ problem: { code: 'bad_agent', value: text } });
  });

  it('refuses shell and acp by name (AC-09, C-10)', () => {
    expect(parseQuickAgent('shell')).toEqual({ problem: { code: 'shell_agent' } });
    expect(parseQuickAgent('shell:x')).toEqual({ problem: { code: 'shell_agent' } });
    expect(parseQuickAgent('acp')).toEqual({ problem: { code: 'acp_agent' } });
    expect(parseQuickAgent('acp:big')).toEqual({ problem: { code: 'acp_agent' } });
  });
});

describe('quickWorkflow: one agent (AC-02, AC-05)', () => {
  it('is one agent step at read, with the goal as written', () => {
    expect(document({ goal: '  Is it ready?  ' })).toEqual({
      name: QUICK_WORKFLOW_NAME,
      roles: { agent1: { runner: 'claude-code' } },
      steps: [{ id: 'quick-1', role: 'agent1', goal: '  Is it ready?  ', permissions: { level: 'read' } }],
    });
  });

  it('writes the model, the files, the write globs at edit and the timeout, keys in order', () => {
    const built = document({
      agents: [{ runner: 'codex', model: 'gpt-x' }],
      files: ['specs/a.md', 'docs/b.md'],
      level: PermissionLevel.Edit,
      write: ['src/**'],
      timeoutSeconds: 120,
    });
    expect(built.roles).toEqual({ agent1: { runner: 'codex', model: 'gpt-x' } });
    const step = (built.steps as Record<string, unknown>[])[0] ?? {};
    expect(Object.keys(step)).toEqual([
      'id',
      'role',
      'goal',
      'input_artifacts',
      'permissions',
      'timeout_seconds',
    ]);
    expect(step.input_artifacts).toEqual(['specs/a.md', 'docs/b.md']);
    expect(step.permissions).toEqual({ level: 'edit', fs: { write: ['src/**'] } });
    expect(step.timeout_seconds).toBe(120);
  });

  it('writes full with no globs', () => {
    const step = (document({ level: PermissionLevel.Full }).steps as Record<string, unknown>[])[0];
    expect(step?.permissions).toEqual({ level: 'full' });
  });
});

describe('quickWorkflow: a debate (AC-02, AC-10, C-06)', () => {
  it('names the roles in order, the first takes the step, and the goal ends with the instruction', () => {
    const built = document({
      agents: [
        { runner: 'antigravity', model: 'a' },
        { runner: 'claude-code' },
        { runner: 'openclaw', model: 'b' },
      ],
    });
    expect(built.roles).toEqual({
      agent1: { runner: 'antigravity', model: 'a' },
      agent2: { runner: 'claude-code' },
      agent3: { runner: 'openclaw', model: 'b' },
    });
    expect((built.steps as unknown[])[0]).toEqual({
      id: 'quick-1',
      role: 'agent1',
      goal: `Is plan.md ready to build?\n\n${QUICK_DEBATE_INSTRUCTION}`,
      permissions: { level: 'read' },
      consensus_with: ['agent2', 'agent3'],
      decision_type: 'consensus',
      arbiter: 'human',
    });
  });

  it('says what agreement means, asks for an own answer first, and forbids changes', () => {
    expect(QUICK_DEBATE_INSTRUCTION).toContain('first reply');
    expect(QUICK_DEBATE_INSTRUCTION).toContain('not to approve');
    expect(QUICK_DEBATE_INSTRUCTION).toContain('Do not change any file');
  });
});

describe('quickWorkflow: problems (AC-09, AC-11, AC-16)', () => {
  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 86401])('refuses the timeout %s', (value) => {
    expect(problems({ timeoutSeconds: value })).toEqual([{ code: 'bad_timeout', value }]);
  });

  it('takes a timeout from 1 to 86400', () => {
    expect(problems({ timeoutSeconds: 1 })).toEqual([]);
    expect(problems({ timeoutSeconds: 86400 })).toEqual([]);
  });

  it.each(['\u009b', '\u0090', '\u202e', '\u200b', '\u00a0', '\u2028'])(
    'refuses a C1, format or separator character %j in a runner or a model',
    (char) => {
      expect(parseQuickAgent(`run${char}ner`)).toEqual({
        problem: { code: 'bad_agent', value: `run${char}ner` },
      });
      expect(parseQuickAgent(`runner:mo${char}del`)).toEqual({
        problem: { code: 'bad_agent', value: `runner:mo${char}del` },
      });
    },
  );

  it('needs a goal and an agent', () => {
    expect(problems({ goal: ' \n\t', agents: [] })).toEqual([{ code: 'no_goal' }, { code: 'no_agent' }]);
  });

  it('refuses a bad, shell or acp agent in the request too', () => {
    expect(
      problems({ agents: [{ runner: 'shell' }, { runner: 'acp' }, { runner: 'x', model: '-y' }] }),
    ).toEqual([{ code: 'shell_agent' }, { code: 'acp_agent' }, { code: 'bad_agent', value: 'x:-y' }]);
  });

  it('refuses a reference in the goal or a file, which the format would expand', () => {
    const open = ['$', '{{'].join('');
    expect(problems({ goal: `read ${open} inputs.x }}`, files: ['a.md', `${open} artifacts.y }}`] })).toEqual(
      [
        { code: 'reference', field: 'goal', value: `read ${open} inputs.x }}` },
        { code: 'reference', field: 'file', value: `${open} artifacts.y }}` },
      ],
    );
  });

  it('keeps a debate at read, and asks for globs at edit and only there', () => {
    const two = [{ runner: 'a' }, { runner: 'b' }];
    expect(problems({ agents: two, level: PermissionLevel.Edit, write: ['x'] })).toEqual([
      { code: 'debate_must_read' },
    ]);
    expect(problems({ agents: two, level: PermissionLevel.Full })).toEqual([{ code: 'debate_must_read' }]);
    expect(problems({ level: PermissionLevel.Edit })).toEqual([{ code: 'write_needed' }]);
    expect(problems({ write: ['x'] })).toEqual([{ code: 'write_refused' }]);
    expect(problems({ level: PermissionLevel.Full, write: ['x'] })).toEqual([{ code: 'write_refused' }]);
  });

  it('lists every problem in the documented order', () => {
    const open = ['$', '{{'].join('');
    expect(
      problems({
        goal: `${open} x }}`,
        agents: [{ runner: 'shell' }, { runner: 'b' }],
        level: PermissionLevel.Edit,
      }),
    ).toEqual([
      { code: 'shell_agent' },
      { code: 'reference', field: 'goal', value: `${open} x }}` },
      { code: 'debate_must_read' },
      { code: 'write_needed' },
    ]);
  });
});
