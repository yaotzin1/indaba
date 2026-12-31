import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type Guard, GuardResult, RunResult } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { GuardRegistry, WorkflowParser } from '../src/index.js';
import { FakeRunner, harness, makeGitRepo } from './support.js';

const BROKEN = '{"findings":[{"line":1}},{"line":2}],"rejected":[]}';
const GOOD = '{"findings":[],"rejected":[]}';

const workflow = (step: string, extra = ''): string => `version: "1.0"
name: reply
roles:
  verifier: { runner: fake }
${extra}steps:
  - id: verify
    goal: reply with JSON
${step}`;

const CHECKED = `    role: verifier
    guards: [{ type: reply_is_json, keys: [findings, rejected] }]
    on_failure: { action: retry_step, target: verify, max_retries: 1 }
`;

async function run(replies: readonly string[], source = workflow(CHECKED)) {
  const repo = await makeGitRepo();
  const runner = new FakeRunner(
    'fake',
    (_request, call) => new RunResult({ exitCode: 0, output: replies[call - 1] ?? GOOD }),
  );
  const { engine } = harness(repo, [runner]);
  const result = await engine.run(new WorkflowParser().parse(source));
  const folder = join(repo, '.indaba', 'replies', result.traceId);
  const files = await readdir(folder).catch((): string[] => []);
  const read = (name: string): Promise<string> => readFile(join(folder, name), 'utf8');
  return { result, runner, files: files.sort(), read };
}

describe('the reply_is_json guard in a run', () => {
  it('retries with the reason in the next prompt and keeps both replies', async () => {
    const { result, runner, files, read } = await run([BROKEN, `\`\`\`json\n${GOOD}\n\`\`\``]);

    expect(result.status).toBe('COMPLETED');
    expect(runner.requests).toHaveLength(2);
    expect(runner.requests[1]?.prompt).toContain(
      'Guard reply_is_json failed: The reply is not valid JSON: unexpected "}" at line 1, column 24.',
    );
    expect(files).toEqual(['verify.1.txt', 'verify.2.json']);
    expect(await read('verify.1.txt')).toBe(BROKEN);
    expect(await read('verify.2.json')).toBe(GOOD);
  });

  it('escalates when no attempt is left', async () => {
    const { result, files } = await run([BROKEN, BROKEN]);

    expect(result.status).toBe('ESCALATED');
    expect(result.failureReason).toContain('unexpected "}"');
    expect(files).toEqual(['verify.1.txt', 'verify.2.txt']);
  });

  it('keeps the reply when an earlier check fails the step', async () => {
    const { result, files } = await run(
      [GOOD],
      workflow(`    role: verifier
    outputs: [never.txt]
    guards: [{ type: reply_is_json }]
`),
    );

    expect(result.status).toBe('FAILED');
    expect(files).toEqual(['verify.1.json']);
  });

  it('writes nothing for a step without the guard', async () => {
    const { result, files } = await run([BROKEN], workflow('    role: verifier\n'));

    expect(result.status).toBe('COMPLETED');
    expect(files).toEqual([]);
  });

  it('fails a guard that gets no reply', async () => {
    const guards = GuardRegistry.withDefaults();
    const checked = await guards.check({ type: 'reply_is_json', paths: [] }, '.');

    expect(checked.message).toBe('There is no reply to check.');
  });
});

describe('where a reply guard may stand', () => {
  const problems = (step: string, extra = '', guards = GuardRegistry.withDefaults()): string => {
    try {
      new WorkflowParser(guards).parse(workflow(step, extra));
      return '';
    } catch (error) {
      return String(error instanceof Error ? error.message : error);
    }
  };
  const guard = '    guards: [{ type: reply_is_json }]\n';

  it('is refused where no agent replies once', () => {
    expect(problems(`    runner: shell\n    commands: [echo]\n${guard}`)).toContain(
      'not allowed on a shell step',
    );
    expect(problems(`    role: verifier\n    consensus_with: [verifier]\n${guard}`)).toContain(
      'not allowed on a debate step',
    );
    expect(problems(`    role: verifier\n    board: { post: [note] }\n${guard}`)).toContain('board.post');
    expect(problems('    role: verifier\n    guards: [{ type: reply_is_json, paths: [a] }]\n')).toContain(
      'takes no paths',
    );
    expect(problems('    role: verifier\n    guards: [{ type: reply_is_json, keys: [""] }]\n')).toContain(
      'keys',
    );
    expect(problems('    role: verifier\n    guards: [{ type: reply_is_json, keys: findings }]\n')).toContain(
      'keys',
    );
  });

  it('holds a plugin guard that reads the reply to the same rules', () => {
    const plugin: Guard = { type: 'mine', readsReply: true, check: async () => GuardResult.pass() };
    const guards = GuardRegistry.withDefaults().register(plugin);

    expect(
      problems('    runner: shell\n    commands: [echo]\n    guards: [{ type: mine }]\n', '', guards),
    ).toContain('not allowed on a shell step');
  });
});
