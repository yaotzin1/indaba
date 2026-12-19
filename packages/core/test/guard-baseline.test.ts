import { describe, expect, it } from 'vitest';
import {
  type BaselineCapableGuard,
  defineStep,
  diffFrozenBaseline,
  type ExplainFacts,
  explainPlan,
  type Guard,
  type GuardBaseline,
  GuardResult,
  GuardType,
  isBaselineCapableGuard,
  McpPolicy,
  parseFrozenWaivers,
  type WorkflowDefinition,
} from '../src/index.js';

describe('GuardType.Frozen and isBaselineCapableGuard', () => {
  it('exposes the frozen guard type constant and narrows baseline-capable guards', () => {
    expect(GuardType.Frozen).toBe('frozen');

    const plain: Guard = {
      type: 'plain',
      check: async () => GuardResult.pass(),
    };
    const baselineGuard: BaselineCapableGuard = {
      type: GuardType.Frozen,
      prepare: async () => ({ version: 1, entries: {} }),
      checkWithBaseline: async () => GuardResult.pass(),
      check: async () => GuardResult.fail('requires baseline'),
    };

    expect(isBaselineCapableGuard(plain)).toBe(false);
    expect(isBaselineCapableGuard(baselineGuard)).toBe(true);
  });
});

describe('parseFrozenWaivers', () => {
  it('parses valid path and reason pairs, normalizing slashes and ignoring blank lines', () => {
    const result = parseFrozenWaivers([
      '',
      '  tests\\specs\\feat-01.test.ts: superseded by feat-02  ',
      'vitest.config.ts: add new workspace alias',
    ]);
    expect(result).toEqual({
      waivers: [
        { path: 'tests/specs/feat-01.test.ts', reason: 'superseded by feat-02' },
        { path: 'vitest.config.ts', reason: 'add new workspace alias' },
      ],
    });
  });

  it('splits multiline strings inside a single text input value', () => {
    const result = parseFrozenWaivers(['tests/a.test.ts: first reason\n\ntests/b.test.ts: second reason\n']);
    expect(result).toEqual({
      waivers: [
        { path: 'tests/a.test.ts', reason: 'first reason' },
        { path: 'tests/b.test.ts', reason: 'second reason' },
      ],
    });
  });

  it.each([
    ['missing colon', 'tests/a.test.ts'],
    ['empty path', ': some reason'],
    ['empty reason', 'tests/a.test.ts:   '],
    ['reason over 300 chars', `tests/a.test.ts: ${'x'.repeat(301)}`],
    ['star wildcard', 'tests/*.test.ts: too broad'],
    ['question wildcard', 'tests/a?.test.ts: too broad'],
    ['bracket wildcard', 'tests/[ab].test.ts: too broad'],
    ['parent traversal', '../outside.test.ts: escape'],
    ['inner parent traversal', 'tests/../outside.test.ts: escape'],
    ['leading slash', '/etc/passwd: absolute'],
    ['drive letter', 'C:/tests/a.test.ts: absolute'],
    ['nul byte', 'tests/a\0b.test.ts: nul'],
  ])('rejects invalid waiver entry (%s)', (_label, line) => {
    const result = parseFrozenWaivers([line]);
    expect('errors' in result && result.errors.length > 0).toBe(true);
  });
});

describe('diffFrozenBaseline', () => {
  const before: GuardBaseline = {
    version: 1,
    entries: {
      'tests/specs/b.test.ts': { kind: 'file', sha256: 'bbb' },
      'tests/specs/a.test.ts': { kind: 'file', sha256: 'aaa' },
      'tests/fixtures/link': { kind: 'symlink', sha256: 'lll' },
    },
  };

  it('passes when baseline files are unchanged and new files are added', () => {
    const after: GuardBaseline = {
      version: 1,
      entries: {
        ...before.entries,
        'tests/specs/c-new.test.ts': { kind: 'file', sha256: 'ccc' },
      },
    };
    expect(diffFrozenBaseline(before, after)).toEqual({
      violations: [],
      waived: [],
    });
  });

  it('reports modified, deleted and replaced entries in lexicographical order', () => {
    const after: GuardBaseline = {
      version: 1,
      entries: {
        'tests/specs/b.test.ts': { kind: 'file', sha256: 'modified-hash' },
        'tests/fixtures/link': { kind: 'file', sha256: 'lll' },
      },
    };
    expect(diffFrozenBaseline(before, after)).toEqual({
      violations: [
        { path: 'tests/fixtures/link', change: 'replaced' },
        { path: 'tests/specs/a.test.ts', change: 'deleted' },
        { path: 'tests/specs/b.test.ts', change: 'modified' },
      ],
      waived: [],
    });
  });

  it('moves matching waived violations into waived and ignores waivers for untouched files', () => {
    const after: GuardBaseline = {
      version: 1,
      entries: {
        'tests/specs/a.test.ts': { kind: 'file', sha256: 'aaa' },
        'tests/specs/b.test.ts': { kind: 'file', sha256: 'changed' },
      },
    };
    const diff = diffFrozenBaseline(before, after, [
      { path: 'tests/specs/b.test.ts', reason: 'refactor' },
      { path: 'tests/specs/a.test.ts', reason: 'untouched waiver should not count as waived' },
    ]);
    expect(diff).toEqual({
      violations: [{ path: 'tests/fixtures/link', change: 'deleted' }],
      waived: ['tests/specs/b.test.ts'],
    });
  });
});

describe('explainPlan with frozen guard waiveFromInput', () => {
  it('includes waiveFromInput on ExplainedGuard when declared', () => {
    const workflow: WorkflowDefinition = {
      version: '1.0',
      name: 'frozen-plan',
      artifacts: {},
      roles: { coder: { name: 'coder', runner: 'claude-code', mcp: [] } },
      steps: [
        defineStep({
          id: 'code',
          role: 'coder',
          guards: [{ type: GuardType.Frozen, paths: ['tests/specs/**'], waiveFromInput: 'waivers' }],
        }),
      ],
      mcpServers: {},
      defaultMcpPolicy: McpPolicy.Required,
    };
    const facts: ExplainFacts = {
      timeoutSeconds: { value: 900, by: 'engine' },
      runnerDefault: () => undefined,
    };
    const explained = explainPlan(workflow, new Map(), facts);
    const guardsSetting = explained.steps[0]?.settings.find((s) => s.key === 'guards');
    expect(guardsSetting?.value).toEqual([
      {
        type: 'frozen',
        paths: ['tests/specs/**'],
        source: 'declared',
        waiveFromInput: 'waivers',
      },
    ]);
  });
});
