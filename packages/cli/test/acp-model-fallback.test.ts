import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { main } from '../src/index.js';
import { captureIo, makeTempDir, writeWorkflow } from './support.js';

/**
 * specs/acp-model-choice, AC-03, through the real command, runners and engine: an ACP agent that cannot take the
 * role's model leaves its runner unavailable before the prompt, and the next runner of the chain runs the step. One
 * fixture agent serves both: it offers models only to `openclaw`, which passes `OPENCLAW_*` variables on.
 */

const AGENT = fileURLToPath(new URL('../../runners/test/fixtures/fake-acp-agent.mjs', import.meta.url));

/** What a child needs to start at all on this machine. */
function systemEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP', 'HOME', 'USERPROFILE']) {
    const value = process.env[name];
    if (value !== undefined) {
      env[name] = value;
    }
  }
  return env;
}

describe('a model an ACP agent cannot take (specs/acp-model-choice, AC-03)', () => {
  it('skips that runner with the fixed reason, and the next runner of the chain answers on the model', async () => {
    const dir = await makeTempDir();
    const file = await writeWorkflow(
      dir,
      'w.yml',
      [
        'version: "1.0"',
        'name: fallback',
        'roles:',
        '  agent:',
        '    runner: [acp, openclaw]',
        '    model: big',
        `    agent: { command: [${JSON.stringify(process.execPath)}, ${JSON.stringify(AGENT)}] }`,
        'steps:',
        '  - id: ask',
        '    role: agent',
        '    goal: hello',
        '',
      ].join('\n'),
    );
    const captured = captureIo(dir, { ...systemEnv(), OPENCLAW_FAKE_MODELS: '1' });
    const code = await main(['run', file], captured.io);
    const out = captured.stdout() + captured.stderr();

    expect(code, out).toBe(0);
    const traces = join(dir, '.indaba', 'traces');
    const events = (
      await Promise.all(
        (
          await readdir(traces)
        )
          .filter((name) => name.endsWith('.jsonl'))
          .map((name) => readFile(join(traces, name), 'utf8')),
      )
    ).join('\n');
    expect(events).toContain('The agent offers no choice of model, so it cannot run on \\"big\\".');
    expect(events).toContain('pong:');
  });
});
