import { GuardType } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import {
  buildContextPack,
  type Catalog,
  explainGuard,
  parseAssistantProfiles,
  UNKNOWN_GUARD_TEXT,
} from '../src/index.js';

// specs/workflow-assistant, T-04 (context pack), T-08 (profiles) and T-15 (what a guard checks).

const catalog: Catalog = {
  catalog: 1,
  runners: [{ name: 'claude-code', description: 'Claude Code' }],
  guards: [{ name: 'frozen', description: 'frozen files' }],
  arbiters: [],
  voters: [],
  prompts: [],
  values: { decisionTypes: [], isolation: [], failureActions: [], mcpPolicies: [], promptAdditions: [] },
};

const sources = {
  format: 'FORMAT-TEXT',
  schema: { type: 'object', title: 'SCHEMA-MARK' },
  catalog,
  examples: [
    { name: 'task-pipeline', text: 'EXAMPLE-ONE' },
    { name: 'review-debate', text: 'EXAMPLE-TWO' },
  ],
};

describe('buildContextPack (AC-08)', () => {
  it('holds the format, the catalog, the schema and the two examples, in that order', () => {
    const pack = buildContextPack(sources);
    expect(pack.parts).toEqual(['format', 'catalog', 'schema', 'examples']);
    expect(pack.omitted).toEqual([]);
    const at = (s: string): number => pack.text.indexOf(s);
    expect(at('FORMAT-TEXT')).toBeGreaterThanOrEqual(0);
    expect(at('FORMAT-TEXT')).toBeLessThan(at('claude-code'));
    expect(at('claude-code')).toBeLessThan(at('SCHEMA-MARK'));
    expect(at('SCHEMA-MARK')).toBeLessThan(at('EXAMPLE-ONE'));
    expect(at('EXAMPLE-ONE')).toBeLessThan(at('EXAMPLE-TWO'));
    expect(pack.chars).toBe(pack.text.length);
  });

  it('leaves out the examples first, then the schema, and says so', () => {
    const full = buildContextPack(sources);
    const noExamples = buildContextPack(sources, full.chars - 1);
    expect(noExamples.parts).toEqual(['format', 'catalog', 'schema']);
    expect(noExamples.omitted).toEqual(['examples']);
    expect(noExamples.text).not.toContain('EXAMPLE-ONE');
    const tight = buildContextPack(sources, noExamples.chars - 1);
    expect(tight.parts).toEqual(['format', 'catalog']);
    expect(tight.omitted).toEqual(['examples', 'schema']);
    expect(tight.text).toContain('FORMAT-TEXT');
    expect(tight.text).not.toContain('SCHEMA-MARK');
  });

  it('keeps the format and the catalog even when they alone are over the bound', () => {
    const pack = buildContextPack(sources, 10);
    expect(pack.parts).toEqual(['format', 'catalog']);
  });

  it('has no path of the machine and no environment value of its own', () => {
    const pack = buildContextPack(sources);
    expect(pack.text).not.toContain(process.cwd());
    expect(pack.text).not.toContain(process.env['HOME'] ?? '/nonexistent-home');
  });

  it('is the same for the same inputs', () => {
    expect(buildContextPack(sources)).toEqual(buildContextPack(sources));
  });
});

describe('parseAssistantProfiles (AC-03)', () => {
  const GOOD = [
    'profiles:',
    '  - name: my-claude',
    '    kind: agent',
    '    runner: acp',
    '    agent: claude',
    '  - name: cheap',
    '    kind: service',
    '    runner: openrouter',
    '    model: some/model-id',
    '',
  ].join('\n');

  it('reads an agent and a service', () => {
    expect(parseAssistantProfiles(GOOD)).toEqual({
      profiles: [
        { name: 'my-claude', kind: 'agent', runner: 'acp', agent: { preset: 'claude' } },
        { name: 'cheap', kind: 'service', runner: 'openrouter', model: 'some/model-id' },
      ],
    });
  });

  it('reads an agent given as a mapping', () => {
    const text =
      'profiles:\n  - {name: a, kind: agent, runner: acp, agent: {command: [x, --acp], auth: oauth}}\n';
    expect(parseAssistantProfiles(text)).toEqual({
      profiles: [
        { name: 'a', kind: 'agent', runner: 'acp', agent: { command: ['x', '--acp'], auth: 'oauth' } },
      ],
    });
  });

  it('reports a YAML alias as a problem instead of throwing', () => {
    const text = 'profiles:\n  - &a {name: a, kind: agent, runner: acp}\n  - *a\n';
    expect(parseAssistantProfiles(text)).toEqual({ problems: [expect.stringContaining('aliases')] });
  });

  it('is no profiles for an empty text, a comment or a file with no list', () => {
    expect(parseAssistantProfiles('')).toEqual({ profiles: [] });
    expect(parseAssistantProfiles('# nothing\n')).toEqual({ profiles: [] });
    expect(parseAssistantProfiles('profiles:\n')).toEqual({ profiles: [] });
  });

  const problemsOf = (text: string): readonly string[] => {
    const result = parseAssistantProfiles(text);
    return 'problems' in result ? result.problems : [];
  };

  it('names an unknown key, an unknown kind and a missing model, without repeating a value', () => {
    const text =
      'profiles:\n  - {name: a, kind: robot, runner: r, colour: crimsonvalue}\n  - {name: b, kind: service, runner: r}\n';
    const problems = problemsOf(text);
    expect(problems).toContain('profiles[0] has the key "colour", which is not allowed');
    expect(problems).toContain('profiles[0].kind must be "agent" or "service"');
    expect(problems).toContain('profiles[1].model is required for a service');
    expect(problems.join(' ')).not.toContain('crimsonvalue');
  });

  it('refuses a key that looks like a secret and never echoes its value', () => {
    const fragments = ['sk', '-live-', '0123456789'];
    const secret = fragments.join('');
    const text = `profiles:\n  - {name: a, kind: service, runner: r, model: m, api_key: ${secret}}\n`;
    const problems = problemsOf(text);
    expect(problems.some((p) => p.includes('"api_key"') && p.includes('looks like a secret'))).toBe(true);
    expect(problems.join(' ')).not.toContain(secret);
    expect(problemsOf(`apiKey: ${secret}\n`).join(' ')).not.toContain(secret);
    expect(problemsOf(`token: ${secret}\n`)[0]).toContain('looks like a secret');
  });

  it('refuses a repeated name, a bad name, an agent on a service, a bad agent and too many profiles', () => {
    expect(
      problemsOf('profiles:\n  - {name: a, kind: agent, runner: r}\n  - {name: a, kind: agent, runner: r}\n'),
    ).toContain('profiles[1].name repeats an earlier profile');
    expect(problemsOf('profiles:\n  - {name: "a b", kind: agent, runner: r}\n')[0]).toContain('name must be');
    expect(problemsOf('profiles:\n  - {name: a, kind: service, runner: r, model: m, agent: x}\n')).toContain(
      'profiles[0].agent applies to an agent, not a service',
    );
    expect(
      problemsOf('profiles:\n  - {name: a, kind: agent, runner: r, agent: {oops: 1}}\n').join(' '),
    ).toContain('agent has the key "oops"');
    expect(problemsOf('profiles:\n  - {name: a, kind: agent, runner: r, agent: 3}\n')[0]).toContain(
      'agent must be',
    );
    const many = `profiles:\n${Array.from({ length: 33 }, (_, i) => `  - {name: p${i}, kind: agent, runner: r}`).join('\n')}\n`;
    expect(problemsOf(many)).toEqual(['there are more than 32 profiles']);
  });

  it('refuses text that is not YAML, not a mapping, a list that is not a list, an item that is not a mapping, and a large file', () => {
    expect(problemsOf('a: [')).toEqual(['the profiles file is not valid YAML']);
    expect(problemsOf('- 1\n')).toEqual(['the profiles file must be a mapping with a "profiles" list']);
    expect(problemsOf('profiles: 3\n')).toEqual(['profiles must be a list']);
    expect(problemsOf('profiles:\n  - 3\n')).toEqual(['profiles[0] must be a mapping']);
    expect(problemsOf('other: 1\n')).toEqual(['the key "other" is not allowed at the top']);
    expect(problemsOf(`x: ${'a'.repeat(70_000)}`)).toEqual(['the profiles file is too large']);
  });
});

describe('explainGuard (AC-22)', () => {
  it('says what each built-in guard checks and what it does not', () => {
    for (const type of [GuardType.GitDiffEmpty, GuardType.DiffWithinScope, GuardType.Frozen]) {
      const text = explainGuard(type);
      expect(text.known).toBe(true);
      expect(text.checks.length).toBeGreaterThan(20);
      expect(text.doesNotCheck.length).toBeGreaterThan(20);
    }
  });

  it('says that Indaba does not know a guard of a plugin, and a name that is a property of Object', () => {
    for (const type of ['company_gate', 'constructor', '__proto__']) {
      expect(explainGuard(type)).toEqual({
        type,
        known: false,
        checks: UNKNOWN_GUARD_TEXT,
        doesNotCheck: '',
      });
    }
  });
});
