import { describe, expect, it } from 'vitest';
import { main } from '../src/index.js';
import { captureIo, makeTempDir, writePlugin, writeWorkflow } from './support.js';

// specs/context-selection, AC-08: `indaba plan --explain` and `--json` report the context settings with their origin, and
// say that context bounds only what Indaba injects when the runner can read files itself.

const PLUGIN = `export default {
  name: 'context-plan-plugin',
  register(host) {
    host.registerRunner({ name: 'fake', async run() { throw new Error('never run'); } });
  },
};
`;

const workflow = (runner: string, extra = ''): string => `version: "1.0"
name: context-plan
roles:
  reviewer:
    runner: ${runner}
    model: m
    context:
      max_bytes: 4096
steps:
  - id: review
    role: reviewer
    goal: check
    context:
      files: [rules/a.md, "specs/s.md#invariants"]
${extra}  - id: plain
    role: reviewer
    goal: no context here
    context: {}
`;

async function invoke(text: string, args: string[]) {
  const dir = await makeTempDir();
  const file = await writeWorkflow(dir, 'w.yml', text);
  const plugin = await writePlugin(dir, 'p.mjs', PLUGIN);
  const captured = captureIo(dir, {});
  const code = await main(['plan', file, ...args, '--plugin', plugin], captured.io);
  return { code, out: captured.stdout(), err: captured.stderr() };
}

describe('plan --explain with context', () => {
  it('prints the three settings, each with where it came from', async () => {
    const r = await invoke(workflow('fake'), ['--explain']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/context\.files: rules\/a\.md, specs\/s\.md#invariants {2}<- file, line \d+/);
    expect(r.out).toContain('context.inline_artifacts: false  <- fallback, engine');
    expect(r.out).toMatch(/context\.max_bytes: 4096 bytes {2}<- role reviewer, line \d+/);
  });

  it('prints the defaults for a step whose context is empty, all from the role or the fallback', async () => {
    const r = await invoke(workflow('fake'), ['--explain']);
    const plain = r.out.slice(r.out.indexOf('plain ['));
    expect(plain).toContain('context.files: nothing');
    expect(plain).toContain('context.max_bytes: 4096 bytes  <- role reviewer');
  });

  it('says, as information, that context bounds only what Indaba injects when the runner can read files', async () => {
    const r = await invoke(workflow('fake'), ['--explain']);
    expect(r.out).toMatch(
      / {3}i context_injects_only: The context of this step bounds what Indaba puts in its prompt/,
    );
    expect(r.out).toContain('AGENTS.md');
  });

  it('keeps quiet about it for a chat API runner, which cannot read files itself', async () => {
    const r = await invoke(workflow('openrouter'), ['--explain']);
    expect(r.out).toContain('context.files:');
    expect(r.out).not.toContain('context_injects_only');
  });

  it('adds nothing to a workflow without context', async () => {
    const text = `version: "1.0"
name: bare
roles:
  w: {runner: fake}
steps:
  - {id: s, role: w, goal: g}
`;
    const r = await invoke(text, ['--explain']);
    expect(r.out).not.toContain('context.');
    expect(r.out).not.toContain('context_injects_only');
  });

  it('reports the settings and the notice in --json, keys in a fixed order', async () => {
    const r = await invoke(workflow('fake'), ['--explain', '--json']);
    const doc = JSON.parse(r.out) as {
      steps: {
        id: string;
        settings: { key: string; value: unknown; origin: { kind: string; ref?: string } }[];
        gaps: { code: string }[];
      }[];
    };
    const review = doc.steps.find((s) => s.id === 'review');
    const keys = review?.settings.map((s) => s.key) ?? [];
    expect(keys.indexOf('context.files')).toBeGreaterThan(-1);
    expect(keys.indexOf('context.files') + 1).toBe(keys.indexOf('context.inline_artifacts'));
    expect(keys.indexOf('context.inline_artifacts') + 1).toBe(keys.indexOf('context.max_bytes'));
    const byKey = Object.fromEntries((review?.settings ?? []).map((s) => [s.key, s]));
    expect(byKey['context.files']?.value).toEqual(['rules/a.md', 'specs/s.md#invariants']);
    expect(byKey['context.inline_artifacts']?.value).toBe(false);
    expect(byKey['context.max_bytes']).toMatchObject({
      value: 4096,
      origin: { kind: 'role', ref: 'reviewer' },
    });
    expect(review?.gaps.map((g) => g.code)).toContain('context_injects_only');
  });
});
