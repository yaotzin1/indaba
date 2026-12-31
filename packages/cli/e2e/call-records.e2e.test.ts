import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeGitRepo, pluginSource, requireBuild, runCli, writeFileIn } from './support.js';

// specs/agent-call-records, T-09: the built command line keeps the reply and the tool calls of each agent call.

requireBuild();

const WORKFLOW = `version: "1.0"
name: "records"
roles:
  worker:
    runner: "canned"
steps:
  - id: "work"
    role: "worker"
    goal: "do the thing"
`;

const PLUGIN = pluginSource(`
export default {
  name: 'records-plugin',
  register(host) {
    host.registerRunner({
      name: 'canned',
      async run() {
        const toolCalls = { complete: true, calls: [{ tool: 'Read', kind: 'read', paths: ['a.txt'], outcome: 'ok' }] };
        return new RunResult({ exitCode: 0, output: 'y'.repeat(9000), toolCalls });
      },
    });
  },
};
`);

const LEAKING = pluginSource(`
export default {
  name: 'leaking-plugin',
  register(host) {
    host.registerRunner({
      name: 'canned',
      async run() {
        const value = process.env.MY_API_TOKEN;
        const toolCalls = { complete: true, calls: [{ tool: 'Bash', kind: 'shell', command: 'echo ' + value, outcome: 'ok' }] };
        return new RunResult({ exitCode: 0, output: 'the token is ' + value, toolCalls });
      },
    });
  },
};
`);

describe('run records each agent call', () => {
  it('redacts a credential in both files', async () => {
    const dir = await makeGitRepo();
    await writeFileIn(dir, 'flow.workflow.ai.yml', WORKFLOW);
    await writeFileIn(dir, 'plugin.mjs', LEAKING);
    const secret = ['e2e', 'value', '5f4d3c2b'].join('-');

    const run = await runCli(['run', 'flow.workflow.ai.yml', '--plugin', './plugin.mjs'], dir, {
      MY_API_TOKEN: secret,
    });
    expect(run.code).toBe(0);

    const traces = join(dir, '.indaba', 'traces');
    const folder = (await readdir(traces)).find((name) => name.endsWith('.calls')) ?? '';
    const files = await readdir(join(traces, folder));
    expect(files).toHaveLength(2);
    for (const file of files) {
      const text = await readFile(join(traces, folder, file), 'utf8');
      expect(text).not.toContain(secret);
      expect(text).toContain('[redacted]');
    }
  });

  it('writes the whole reply and the tool records and names them in the trace', async () => {
    const dir = await makeGitRepo();
    await writeFileIn(dir, 'flow.workflow.ai.yml', WORKFLOW);
    await writeFileIn(dir, 'plugin.mjs', PLUGIN);

    const run = await runCli(['run', 'flow.workflow.ai.yml', '--plugin', './plugin.mjs'], dir);
    expect(run.code).toBe(0);

    const traces = join(dir, '.indaba', 'traces');
    const folder = (await readdir(traces)).find((name) => name.endsWith('.calls'));
    expect(folder).toBeDefined();
    const files = (await readdir(join(traces, folder ?? ''))).sort();
    expect(files.map((f) => f.replace(/^[0-9a-f]+/, ''))).toEqual(['.reply.txt', '.tools.jsonl']);
    expect(await readFile(join(traces, folder ?? '', files[0] ?? ''), 'utf8')).toBe('y'.repeat(9000));
    const events = await readFile(join(traces, `${folder?.replace('.calls', '')}.events.jsonl`), 'utf8');
    expect(events).toContain(`"indaba.reply.file":"${folder}/${files[0]}"`);

    const watch = await runCli(['watch'], dir);
    expect(watch.code).toBe(0);
  });
});
