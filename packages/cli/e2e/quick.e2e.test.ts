import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeGitRepo, pluginSource, readTraceRecords, requireBuild, runCli, writeFileIn } from './support.js';

requireBuild();

// specs/quick-run, T-14: the built `indaba quick`, with a plugin runner that answers without any shell or real agent.
const PLUGIN = pluginSource(`
const capabilities = () =>
  ['read', 'edit', 'full'].map((level) => ({
    level,
    mode: level === 'full' ? 'none' : 'native',
    scope: level === 'full' ? 'none' : 'guard',
    note: 'e2e',
  }));
const runner = (name) => ({
  name,
  permissionCapabilities: capabilities,
  permissionDenied: () => false,
  async run(request) {
    if (!request.prompt.includes('Before you start')) {
      process.stderr.write('[' + name + '] model=' + (request.model ?? '-') + ' level=' + request.permissionLevel + '\\n');
    }
    return new RunResult({ exitCode: 0, output: request.prompt.includes('Before you start') ? '' : 'AGREEMENT: agreed' });
  },
});
export default {
  name: 'quick-e2e',
  register(host) {
    host.registerRunner(runner('alpha'));
    host.registerRunner(runner('beta'));
  },
};
`);

async function project(): Promise<{ readonly dir: string; readonly plugin: string }> {
  const dir = await makeGitRepo();
  return { dir, plugin: await writeFileIn(dir, '.plugins/quick.mjs', PLUGIN) };
}

describe('indaba quick, built (specs/quick-run, T-14)', () => {
  it('runs one agent on its model at read, and traces it like any run', async () => {
    const { dir, plugin } = await project();
    const result = await runCli(
      ['quick', 'Is readme.txt clear?', '--agent', 'alpha:small', '--plugin', plugin],
      dir,
    );
    expect(result.code, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toContain('Quick run quick_');
    // The plugin was written into the project and not committed.
    expect(result.stdout).toContain('with uncommitted changes');
    expect(result.stderr).toContain('[alpha] model=small level=read');
    expect((await readTraceRecords(dir)).length).toBeGreaterThan(0);
  });

  it('debates with two agents and prints where the transcript is', async () => {
    const { dir, plugin } = await project();
    const result = await runCli(
      ['quick', 'Which name is better?', '--agent', 'alpha:a', '--agent', 'beta:b', '--plugin', plugin],
      dir,
    );
    expect(result.code, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toContain('[alpha] model=a level=read');
    expect(result.stderr).toContain('[beta] model=b level=read');
    const path = result.stdout.match(/Transcript: (\S+)/)?.[1];
    expect(path).toBeDefined();
    expect(await readFile(join(dir, path ?? ''), 'utf8')).toContain('AGREEMENT');
  });

  it('saves with --plan, starts nothing, and the saved file runs', async () => {
    const { dir, plugin } = await project();
    const saved = await runCli(
      [
        'quick',
        'Check it',
        '--agent',
        'alpha',
        '--save',
        'quick.workflow.ai.yml',
        '--plan',
        '--plugin',
        plugin,
      ],
      dir,
    );
    expect(saved.code, saved.stdout + saved.stderr).toBe(0);
    expect(saved.stderr).not.toContain('[alpha]');
    const ran = await runCli(['run', 'quick.workflow.ai.yml', '--plugin', plugin], dir);
    expect(ran.code, ran.stdout + ran.stderr).toBe(0);
    expect(ran.stderr).toContain('[alpha] model=- level=read');
  });

  it('is a usage error, exit 2, with no agent', async () => {
    const { dir } = await project();
    const result = await runCli(['quick', 'Anything'], dir);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('Name at least one --agent');
  });
});
