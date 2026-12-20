import { describe, expect, it } from 'vitest';
import { main } from '../src/index.js';
import { captureIo, makeTempDir, writePlugin, writeWorkflow } from './support.js';

// specs/step-fanout, AC-02b and the settings: `indaba plan` names a template and the cap that would apply, and `indaba run`
// refuses a bad --max-fan-out as a usage error.

const WORKFLOW = `version: "1.0"
name: fanout-plan
roles:
  worker: {runner: fake}
artifacts:
  items: plan.json
steps:
  - {id: plan, role: worker, goal: find}
  - {id: build, role: worker, goal: "build \${{ item.name }}", for_each: items, depends_on: [plan]}
`;

const PLUGIN = `export default {
  name: 'fanout-plan-plugin',
  register(host) {
    host.registerRunner({ name: 'fake', async run() { throw new Error('never run'); } });
  },
};
`;

async function invoke(args: string[], env: Record<string, string> = {}, config?: string) {
  const dir = await makeTempDir();
  const file = await writeWorkflow(dir, 'w.yml', WORKFLOW);
  const plugin = await writePlugin(dir, 'p.mjs', PLUGIN);
  if (config !== undefined) {
    await writeWorkflow(dir, 'indaba.config', config);
  }
  const captured = captureIo(dir, env);
  const code = await main([...args, file, '--plugin', plugin], captured.io);
  return { code, out: captured.stdout(), err: captured.stderr() };
}

describe('indaba plan and a for_each step', () => {
  it('names the template, its list and the default cap', async () => {
    const r = await invoke(['plan']);
    expect(r.out).toContain(
      'build expands into one step per item of the list "items", at most 8, when it is ready',
    );
  });

  it('uses the cap the variable sets', async () => {
    const r = await invoke(['plan'], { INDABA_MAX_FAN_OUT: '3' });
    expect(r.out).toContain('at most 3, when it is ready');
  });

  it('uses the cap indaba.config sets', async () => {
    const r = await invoke(['plan'], {}, 'parallel:\n  max_fan_out: 5\n');
    expect(r.out).toContain('at most 5, when it is ready');
  });
});

describe('indaba run --max-fan-out', () => {
  it.each(['0', 'x', '1.5'])('refuses %s as a usage error', async (value) => {
    const r = await invoke(['run', '--max-fan-out', value]);
    expect(r.code).toBe(2);
    expect(r.err).toContain('--max-fan-out must be a whole number of at least 1');
  });

  it('refuses the flag on a command other than run', async () => {
    const r = await invoke(['plan', '--max-fan-out', '3']);
    expect(r.code).toBe(2);
  });
});
