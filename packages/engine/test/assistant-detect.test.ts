import { describe, expect, it } from 'vitest';
import { addProfiles, detectModels, isModelName, parseAssistantProfiles } from '../src/index.js';

/** specs/assistant-model-picker: the choices from what was found, the model name, and adding to the profiles file. */

const none = { programs: [], scriptOnly: [], openRouterKey: false, endpoints: [] };

describe('detectModels (AC-04, AC-05)', () => {
  it('offers nothing and lists nothing on an empty machine', () => {
    expect(detectModels(none)).toEqual({ choices: [], unavailable: [] });
  });

  it('offers claude, openrouter and the configured endpoints', () => {
    const { choices } = detectModels({
      ...none,
      programs: ['claude'],
      openRouterKey: true,
      endpoints: [{ name: 'lm-studio', model: 'qwen/3' }, { name: 'bare' }, { name: 'odd', model: '-x' }],
    });
    expect(choices.map((c) => [c.id, c.runner, c.model, c.needsModel])).toEqual([
      ['found:claude', 'claude-code', undefined, false],
      ['found:openrouter', 'openrouter', undefined, true],
      ['found:endpoint:lm-studio', 'lm-studio', 'qwen/3', false],
      ['found:endpoint:bare', 'bare', undefined, true],
      ['found:endpoint:odd', 'odd', undefined, true],
    ]);
  });

  it('lists the agents it cannot offer, with the reason', () => {
    const { choices, unavailable } = detectModels({
      ...none,
      programs: ['gemini', 'agy'],
      scriptOnly: ['claude', 'codex'],
    });
    expect(choices.map((c) => [c.id, c.runner])).toEqual([['found:antigravity', 'antigravity']]);
    expect(unavailable.map((u) => u.label)).toEqual(['claude', 'gemini', 'codex']);
    const scripts = detectModels({ ...none, scriptOnly: ['agy'] });
    expect(scripts.unavailable[0]?.reason).toContain('.cmd');
    expect(unavailable[0]?.reason).toContain('.cmd');
    expect(unavailable[1]?.reason).toContain('without its own tools');
  });
});

describe('isModelName (AC-06)', () => {
  it('takes the usual names and refuses options, spaces and long text', () => {
    for (const ok of ['opus', 'claude-sonnet-5-5', 'google/gemini-2.5-flash', 'llama3:8b', 'a@b']) {
      expect(isModelName(ok)).toBe(true);
    }
    for (const bad of ['', '-p', '--tools', 'a b', 'a;b', 'a'.repeat(129), 'a\nb']) {
      expect(isModelName(bad)).toBe(false);
    }
  });
});

describe('addProfiles (AC-09)', () => {
  const claude = { name: 'found-claude', kind: 'agent', runner: 'claude-code' } as const;
  const svc = { name: 'found-openrouter', kind: 'service', runner: 'openrouter', model: 'a/b' } as const;

  it('writes a new file', () => {
    const result = addProfiles(undefined, [claude, svc]);
    if ('problems' in result) throw new Error(result.problems.join());
    expect(result.added).toEqual(['found-claude', 'found-openrouter']);
    expect(parseAssistantProfiles(result.text)).toEqual({ profiles: [claude, svc] });
  });

  it('keeps what is there, comments included, and does not add a choice twice', () => {
    const before =
      '# mine\nprofiles:\n  # the one I use\n  - {name: work, kind: agent, runner: claude-code}\n';
    const result = addProfiles(before, [claude, svc]);
    if ('problems' in result) throw new Error(result.problems.join());
    expect(result.added).toEqual(['found-openrouter']);
    expect(result.text).toContain('# mine');
    expect(result.text).toContain('# the one I use');
    expect(addProfiles(result.text, [claude, svc])).toEqual({ text: result.text, added: [] });
  });

  it('keeps a second model of the same service under a name of its own', () => {
    const first = addProfiles(undefined, [svc]);
    if ('problems' in first) throw new Error(first.problems.join());
    const second = addProfiles(first.text, [{ ...svc, model: 'c/d' }]);
    if ('problems' in second) throw new Error(second.problems.join());
    expect(second.added).toEqual(['found-openrouter-2']);
  });

  it('fills an empty list key', () => {
    const result = addProfiles('profiles:\n', [claude]);
    if ('problems' in result) throw new Error(result.problems.join());
    expect(parseAssistantProfiles(result.text)).toEqual({ profiles: [claude] });
  });

  it('changes nothing in a file with problems, and refuses to make one', () => {
    expect(addProfiles('profiles: 3\n', [claude])).toHaveProperty('problems');
    expect(addProfiles(undefined, [{ ...svc, model: '' }])).toHaveProperty('problems');
  });
});
