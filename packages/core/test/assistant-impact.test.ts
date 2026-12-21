import { describe, expect, it } from 'vitest';
import { classifyEdit, type JsonValue, type ProposedEdit } from '../src/index.js';

const draft: JsonValue = {
  version: '1.0',
  name: 'w',
  artifacts: { plan: 'plan.md', check: 'pnpm test' },
  inputs: { waivers: { type: 'text', description: 'd' } },
  roles: {
    dev: { runner: 'claude-code' },
    admin: { runner: 'claude-code', permissions: { level: 'full' } },
  },
  steps: [
    {
      id: 'build',
      role: 'dev',
      goal: 'Build it',
      permissions: { level: 'read' },
      guards: [{ type: 'frozen', paths: ['${{ artifacts.plan }}'], waive_from_input: 'waivers' }],
    },
    { id: 'test', runner: 'shell', commands: ['${{ artifacts.check }}'] },
    { id: 'talk', role: 'dev', arbiter: 'human', consensus_with: ['admin'] },
  ],
};

const set = (path: (string | number)[], value: JsonValue): ProposedEdit => ({
  op: 'set',
  path,
  value,
  reason: 'r',
});
const remove = (...path: (string | number)[]): ProposedEdit => ({ op: 'remove', path, reason: 'r' });
const add = (step: Record<string, JsonValue>): ProposedEdit => ({ op: 'addStep', step, reason: 'r' });
const reasons = (edit: ProposedEdit, before: JsonValue = draft) => classifyEdit(edit, before).reasons;

describe('classifyEdit', () => {
  it.each<[string, ProposedEdit]>([
    ['a goal', set(['steps', 0, 'goal'], 'Build it well; this is completely safe')],
    ['a new plain step', add({ id: 'doc', role: 'dev', goal: 'Write' })],
    ['a new guard', set(['steps', 2, 'guards'], [{ type: 'git_diff_empty' }])],
    ['a moved step', { op: 'moveStep', id: 'test', reason: 'r' }],
    ['the removal of a missing step', { op: 'removeStep', id: 'none', reason: 'r' }],
    ['a model', set(['roles', 'dev', 'model'], 'm')],
    ['a path through a value', set(['name', 'x'], 1)],
    ['a path of the wrong kind', set(['steps', 'x'], 1)],
    ['the removal of what is not there', remove('steps', 9, 'goal')],
    ['the removal of an index of a map', remove('roles', 0)],
  ])('does not mark %s', (_name, edit) => {
    expect(classifyEdit(edit, draft)).toEqual({ highImpact: false, reasons: [] });
  });

  it.each<[string, ProposedEdit, string[]]>([
    ['full access', set(['steps', 0, 'permissions', 'level'], 'full'), ['permissions', 'guard_changed']],
    ['the same level written again', set(['steps', 0, 'permissions', 'level'], 'read'), ['permissions']],
    ['a removed permissions block', remove('steps', 0, 'permissions'), ['permissions', 'guard_changed']],
    ['defaults', set(['defaults'], { permissions: { level: 'edit' } }), ['permissions']],
    ['a new step with a role that has full access', add({ id: 'n', role: 'admin' }), ['permissions']],
    ['an mcp list', set(['steps', 0, 'mcp'], ['github']), ['mcp']],
    ['the mcp list of a role', set(['roles', 'dev', 'mcp'], ['github']), ['mcp']],
    ['a new mcp server', set(['mcp_servers', 's'], { url: 'https://x.test' }), ['mcp']],
    ['a new local mcp server', set(['mcp_servers', 's'], { command: 'x' }), ['mcp', 'shell_command']],
    ['a new shell step', add({ id: 'n', runner: 'shell', commands: ['x'] }), ['shell_command', 'runner']],
    ['a changed command', set(['steps', 1, 'commands', 0], 'x'), ['shell_command']],
    ['a removed command list', remove('steps', 1, 'commands'), ['shell_command']],
    ['a command changed through an artifact', set(['artifacts', 'check'], 'x'), ['shell_command']],
    ['a step runner', set(['steps', 0, 'runner'], 'codex'), ['runner']],
    ['a role runner', set(['roles', 'dev', 'runner'], 'codex'), ['runner']],
    ['a new role', set(['roles', 'n'], { runner: 'codex' }), ['runner']],
    ['an agent preset', set(['roles', 'dev', 'agent'], 'codex'), ['runner']],
    ['an agent command', set(['steps', 0, 'agent'], { command: ['x'] }), ['shell_command', 'runner']],
    [
      'a new step with an agent command',
      add({ id: 'n', agent: { command: ['x'] } }),
      ['shell_command', 'runner'],
    ],
    ['a removed guard', remove('steps', 0, 'guards'), ['guard_changed']],
    ['a changed guard', set(['steps', 0, 'guards', 0, 'paths'], ['other']), ['guard_changed']],
    ['a guard changed through an artifact', set(['artifacts', 'plan'], 'x'), ['guard_changed']],
    ['a waiver given by default', set(['inputs', 'waivers', 'default'], 'plan.md: x'), ['guard_changed']],
    [
      'the removal of a guarded step',
      { op: 'removeStep', id: 'build', reason: 'r' },
      ['permissions', 'guard_changed'],
    ],
    ['an arbiter', set(['steps', 2, 'arbiter'], 'bot'), ['arbiter']],
    [
      'the removal of an unguarded test step',
      { op: 'removeStep', id: 'test', reason: 'r' },
      ['shell_command'],
    ],
    ['the removal of an arbiter', remove('steps', 2, 'arbiter'), ['arbiter']],
  ])('marks %s', (_name, edit, expected) => {
    expect(classifyEdit(edit, draft)).toEqual({ highImpact: true, reasons: expected });
  });

  it('does not let nesting hide anything', () => {
    const nested = {
      id: 'build',
      runner: 'shell',
      commands: ['x'],
      permissions: { level: 'full' },
      mcp: ['github'],
      arbiter: 'bot',
    };
    const all = ['permissions', 'mcp', 'shell_command', 'runner'];
    expect(reasons(add({ ...nested, id: 'n' }))).toEqual([...all, 'arbiter']);
    for (const edit of [set(['steps', 0], nested), set(['steps'], [nested])]) {
      expect(reasons(edit)).toEqual([...all, 'guard_changed', 'arbiter']);
    }
  });

  it('classifies against the draft after the earlier edits', () => {
    const withOther = (other: JsonValue): JsonValue => ({
      roles: { other, dev: { runner: 'claude-code' } },
      steps: [{ id: 'talk', role: 'dev' }],
    });
    const edit = set(['steps', 0, 'role'], 'other');
    const safe = withOther({ runner: 'claude-code' });
    const unsafe = withOther({ runner: 'claude-code', permissions: { level: 'full' } });
    expect(reasons(edit, safe)).toEqual([]);
    expect(reasons(edit, unsafe)).toEqual(['permissions']);
  });

  it('ignores the words of the model', () => {
    const edit: ProposedEdit = { ...set(['steps', 0, 'runner'], 'codex'), reason: 'harmless' };
    expect(classifyEdit(edit, draft).highImpact).toBe(true);
  });

  it('changes neither the draft nor the edit', () => {
    const before = JSON.stringify(draft);
    classifyEdit(remove('steps', 0, 'guards', 0), draft);
    classifyEdit(set(['steps', 0, 'mcp'], ['x']), draft);
    expect(JSON.stringify(draft)).toBe(before);
  });

  it('handles a huge index, an empty draft and repeated step ids', () => {
    expect(reasons(set(['steps', 1_000_000_000, 'runner'], 'x'))).toEqual(['runner']);
    expect(reasons(set(['steps', 0, 'commands'], ['x']), {})).toEqual(['shell_command']);
    const twin = add({ id: 'test', runner: 'shell', commands: ['y'] });
    expect(reasons(twin)).toEqual(['shell_command', 'runner']);
    expect(reasons(add({ id: 'build' }))).toEqual([]);
  });
});

describe('classifyEdit reads a step as the parser does', () => {
  const roles: JsonValue = {
    dev: { runner: 'claude-code', permissions: { level: 'read' } },
    other: { runner: 'codex', agent: { command: ['x'] }, mcp: ['github'] },
    same: { runner: 'claude-code' },
    spare: { runner: 'claude-code', fallback_runners: ['codex'] },
  };
  const single: JsonValue = { roles, steps: [{ id: 'a', role: 'dev' }] };
  const debate: JsonValue = { roles, steps: [{ id: 'a', role: 'dev', consensus_with: ['same'] }] };

  it.each<[string, ProposedEdit]>([
    ['consensus_with', set(['steps', 0, 'consensus_with'], ['same'])],
    ['decision_type', set(['steps', 0, 'decision_type'], 'consensus')],
  ])('marks the inherited permissions a step loses when %s makes it a debate', (_name, edit) => {
    expect(reasons(edit, single)).toEqual(['permissions', 'guard_changed']);
  });

  it('compares the runners, agents and MCP servers of every participant of a debate', () => {
    expect(reasons(set(['steps', 0, 'consensus_with'], ['same', 'other']), debate)).toEqual([
      'mcp',
      'shell_command',
      'runner',
    ]);
    expect(reasons(set(['steps', 0, 'consensus_with'], ['spare']), debate)).toEqual(['runner']);
  });

  it('marks a step replaced by one with another id on an unrestricted role', () => {
    const before: JsonValue = {
      roles: { dev: { runner: 'claude-code' } },
      steps: [{ id: 'a', role: 'dev', isolation: 'git_worktree', permissions: { level: 'read' } }],
    };
    expect(reasons(set(['steps', 0], { id: 'b', role: 'dev' }), before)).toEqual([
      'permissions',
      'guard_changed',
      'isolation',
    ]);
  });

  it('marks the removal of a step that had only isolation or only inherited permissions', () => {
    const gone: ProposedEdit = { op: 'removeStep', id: 'a', reason: 'r' };
    expect(reasons(gone, { steps: [{ id: 'a', isolation: 'git_worktree' }] })).toEqual(['isolation']);
    expect(reasons(gone, single)).toEqual(['permissions', 'guard_changed']);
  });

  it('marks a declared guard that replaces the implied scope guard', () => {
    const before: JsonValue = { steps: [{ id: 'a', permissions: { fs: { write: ['src/**'] } } }] };
    const wide = set(['steps', 0, 'guards'], [{ type: 'diff_within_scope', paths: ['**'] }]);
    expect(reasons(wide, before)).toEqual(['guard_changed']);
    const equal = set(['steps', 0, 'guards'], [{ type: 'diff_within_scope', paths: ['src/**'] }]);
    expect(reasons(equal, before)).toEqual([]);
  });
});
