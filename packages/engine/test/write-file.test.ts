import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  EnforcementMode,
  EnforcementScope,
  explainPlan,
  type PermissionCapability,
  PermissionLevel,
  packetDigestInput,
  RunResult,
  SimpleEventDispatcher,
  Tracer,
} from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { checkTarget, loadPacket, writeTarget } from '../src/engine/write-file.js';
import {
  CallRecordWriter,
  GitWorktreeManager,
  GuardRegistry,
  parseWorkflow,
  StepExecutor,
  WorkflowEngine,
  WorkflowStatus,
} from '../src/index.js';
import {
  FakeRegistry,
  FakeRunner,
  FixedClock,
  type Handler,
  harness,
  makeGitRepo,
  makeTempDir,
  SequenceIds,
} from './support.js';

/** A chat API as the engine sees one: it can hold any level, because it cannot act on files. */
class ChatRunner extends FakeRunner {
  readonly canRecogniseDenial = false;

  permissionCapabilities(): readonly PermissionCapability[] {
    return [PermissionLevel.Read, PermissionLevel.Edit, PermissionLevel.Full].map((level) => ({
      level,
      mode: EnforcementMode.Native,
      scope: EnforcementScope.Guard,
      note: 'cannot_act',
    }));
  }

  permissionDenied(): boolean {
    return false;
  }
}

class TextRunner extends ChatRunner {
  readonly canRunWithoutTools = true;
}

const TARGET = 'src/app.txt';
const PACKET = '.isk/packets/p.json';
const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const ok = (output: string): RunResult => new RunResult({ exitCode: 0, output });
const reply = (content: string): string => `<<<ISK_FILE\n${content}ISK_FILE>>>\n`;

interface PacketOptions {
  readonly target?: string;
  readonly sha256?: string | null;
  readonly prompt?: string;
  readonly max?: number;
  readonly hash?: string;
}

async function packet(dir: string, options: PacketOptions = {}): Promise<void> {
  const target = options.target ?? TARGET;
  const current = await readFile(join(dir, target), 'utf8').catch(() => undefined);
  const sha256 = options.sha256 !== undefined ? options.sha256 : current === undefined ? null : sha(current);
  const prompt = options.prompt ?? 'Write the file.';
  const maxOutputBytes = options.max ?? 100;
  const digest = sha(
    packetDigestInput({ target: { path: target, sha256 }, prompt, maxOutputBytes, packetSha256: '' }),
  );
  await mkdir(join(dir, '.isk', 'packets'), { recursive: true });
  await writeFile(
    join(dir, PACKET),
    JSON.stringify({
      version: 1,
      target: { path: target, sha256 },
      prompt,
      max_output_bytes: maxOutputBytes,
      manifest: { packet_sha256: options.hash ?? digest },
    }),
  );
}

async function repo(): Promise<string> {
  const dir = await makeGitRepo();
  await writeFile(join(dir, '.git', 'info', 'exclude'), '.isk/\n.indaba/\n');
  return dir;
}

const workflow = (extra = '', retries = 'implement') => `
version: "1.0"
name: write
roles:
  coder: {runner: model}
steps:
  - id: packet
    runner: shell
    commands: ["compile"]
  - id: implement
    depends_on: [packet]
    role: coder
    goal: SECRET-GOAL
    write_file: {packet: "${PACKET}"}
    permissions: {level: edit, fs: {write: ["src/**"]}}
    on_failure: {action: retry_step, target: ${retries}, max_retries: 2}
${extra}`;

const TEST_STEP = `  - id: test
    depends_on: [implement]
    runner: shell
    commands: ["test"]
    on_failure: {action: retry_step, target: packet, max_retries: 2}
`;

function shell(dir: string, options: PacketOptions = {}): FakeRunner {
  return new FakeRunner('shell', async (request) => {
    if (request.prompt === 'compile') {
      await packet(dir, options);
      return ok('');
    }
    const text = await readFile(join(dir, TARGET), 'utf8');
    return text === 'good\n'
      ? ok('')
      : new RunResult({ exitCode: 1, output: '', errorOutput: 'expected good' });
  });
}

async function runWith(dir: string, handler: Handler, extra = '', options: PacketOptions = {}) {
  const model = new TextRunner('model', handler);
  const { engine } = harness(dir, [shell(dir, options), model]);
  const result = await engine.run(parseWorkflow(workflow(extra)));
  return { result, model };
}

describe('a write_file step', () => {
  it('keeps the reply of the call that wrote the file (specs/agent-call-records, AC-01)', async () => {
    const dir = await repo();
    const traces = await makeTempDir();
    const model = new TextRunner('model', () => ok(reply('good\n')));
    const { engine } = harness(
      dir,
      [shell(dir), model],
      undefined,
      undefined,
      new CallRecordWriter({ directory: traces, redact: (text) => text }),
    );
    await engine.run(parseWorkflow(workflow()));

    const folder = (await readdir(traces)).find((name) => name.endsWith('.calls')) ?? '';
    const files = await readdir(join(traces, folder));
    expect(await readFile(join(traces, folder, files[0] ?? ''), 'utf8')).toBe(reply('good\n'));
  });

  it('writes the file, forwards a test failure to the next write and keeps it across a refused reply', async () => {
    const dir = await repo();
    const replies = [reply('bad\n'), 'Sure! Here is the file.', reply('good\n')];
    const { result, model } = await runWith(dir, (_request, call) => ok(replies[call - 1] ?? ''), TEST_STEP);

    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(await readFile(join(dir, TARGET), 'utf8')).toBe('good\n');
    const [first, second, third] = model.requests.map((request) => request.prompt);
    expect(first).toBe('Write the file.');
    expect(second).toContain('expected good');
    expect(third).toContain('did not have the required form');
    expect(third).toContain('expected good');
    expect(third).not.toContain('Sure!');
    expect(model.requests.every((request) => request.withoutTools === true)).toBe(true);
    expect(model.requests.some((request) => request.prompt.includes('SECRET-GOAL'))).toBe(false);
    expect((await readdir(join(dir, 'src'))).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it.each([
    ['a cut-off reply', new RunResult({ exitCode: 0, output: reply('x\n'), truncated: true }), 'truncated'],
    ['a file over the limit', ok(reply(`${'x'.repeat(200)}\n`)), 'too_large'],
    ['a reply in another form', ok('nope'), 'format_error'],
    ['a failed runner', new RunResult({ exitCode: 1, output: '', errorOutput: 'down' }), 'down'],
  ])('leaves the file as it was after %s', async (_name, answer, reason) => {
    const dir = await repo();
    const { result } = await runWith(dir, () => answer);

    expect(result.status).not.toBe(WorkflowStatus.Completed);
    expect(result.failureReason).toContain(reason);
    expect(await readFile(join(dir, TARGET), 'utf8')).toBe('v1\n');
  });

  it.each([
    ['a target outside fs.write', { target: 'other.txt' }, 'path_denied'],
    ['a git hook', { target: '.git/hooks/pre-commit' }, 'path_denied'],
    ['a packet compiled from other content', { sha256: 'a'.repeat(64) }, 'stale_target'],
    ['a packet for a file that now exists', { sha256: null }, 'stale_target'],
    ['a wrong packet hash', { hash: 'b'.repeat(64) }, 'bad_packet'],
  ])('refuses %s before any call', async (_name, options, reason) => {
    const dir = await repo();
    const { result, model } = await runWith(dir, () => ok(reply('x\n')), '', options);

    expect(result.failureReason).toContain(reason);
    expect(model.requests).toEqual([]);
  });

  it('refuses a file that changed during the call', async () => {
    const dir = await repo();
    const { result } = await runWith(dir, async () => {
      await writeFile(join(dir, TARGET), 'someone else\n');
      return ok(reply('x\n'));
    });

    expect(result.failureReason).toContain('stale_target');
    expect(await readFile(join(dir, TARGET), 'utf8')).toBe('someone else\n');
  });

  it('refuses before the run a runner that cannot run without tools', async () => {
    const dir = await repo();
    const { engine } = harness(dir, [shell(dir), new ChatRunner('model', () => ok(''))]);

    await expect(engine.run(parseWorkflow(workflow()))).rejects.toThrow(/without tools/);
  });

  it.each([
    ['context', 'context: {files: ["a"]}'],
    ['input_artifacts', 'input_artifacts: ["a"]'],
    ['consensus_with', 'consensus_with: [coder]'],
    ['mcp', 'mcp: [x]'],
  ])('refuses %s on the step', (key, line) => {
    const text = workflow().replace('    goal: SECRET-GOAL\n', `    goal: g\n    ${line}\n`);

    expect(() => parseWorkflow(text)).toThrow(new RegExp(`${key}`));
  });

  it.each([
    ['no edit level', '    permissions: {level: edit, fs: {write: ["src/**"]}}\n', '', /level "edit"/],
    ['a packet outside the directory', PACKET, '../p.json', /inside the working directory/],
    [
      'an unknown key',
      `write_file: {packet: "${PACKET}"}`,
      'write_file: {path: "a"}',
      /not a write_file key/,
    ],
    ['no mapping', `write_file: {packet: "${PACKET}"}`, 'write_file: "a"', /write_file/],
  ])('refuses %s at parse time', (_name, from, to, message) => {
    expect(() => parseWorkflow(workflow().replace(from, to))).toThrow(message);
  });
});

describe('the writer', () => {
  const step = (guards = '') => {
    const text = workflow().replace('    goal: SECRET-GOAL\n', `    goal: g\n${guards}`);
    const found = parseWorkflow(text).steps[1];
    if (found === undefined) {
      throw new Error('no step');
    }
    return found;
  };
  const load = async (dir: string, redact = (text: string) => text) => {
    const loaded = await loadPacket(dir, PACKET, redact);
    if (!('packet' in loaded)) {
      throw new Error(loaded.reason);
    }
    return loaded.packet;
  };

  it('creates a new file and its folders, and refuses one that appeared meanwhile', async () => {
    const dir = await repo();
    await packet(dir, { target: 'src/deep/new.txt' });
    const target = await checkTarget(dir, step(), await load(dir));
    if (!('absolute' in target)) {
      throw new Error(target.reason);
    }
    expect(await writeTarget(target, 'one\n')).toBeUndefined();
    expect(await writeTarget(target, 'two\n')).toMatchObject({ refused: 'stale_target' });
    expect(await readFile(target.absolute, 'utf8')).toBe('one\n');
  });

  it('keeps the permission bits of a replaced file', async () => {
    const dir = await repo();
    await packet(dir);
    const before = (await lstat(join(dir, TARGET))).mode;
    const target = await checkTarget(dir, step(), await load(dir));
    if (!('absolute' in target)) {
      throw new Error(target.reason);
    }
    await writeTarget(target, 'v2\n');
    expect((await lstat(join(dir, TARGET))).mode).toBe(before);
  });

  it('refuses a locked target and an unreadable lock', async () => {
    const dir = await repo();
    await packet(dir);
    const locked = await load(dir);
    await writeFile(join(dir, '.isk', 'ratchet.lock.json'), '{"files": {"SRC/app.txt": {}}}');
    expect(await checkTarget(dir, step(), locked)).toMatchObject({ refused: 'path_denied' });
    for (const broken of ['not json', '{}']) {
      await writeFile(join(dir, '.isk', 'ratchet.lock.json'), broken);
      expect(await checkTarget(dir, step(), locked)).toMatchObject({ refused: 'path_denied' });
    }
    await writeFile(join(dir, '.isk', 'ratchet.lock.json'), '{"files": {}}');
    expect(await checkTarget(dir, step(), locked)).toHaveProperty('absolute');
  });

  it('refuses a target a frozen guard covers', async () => {
    const dir = await repo();
    await packet(dir);
    const frozen = step('    guards: [{type: frozen, paths: ["src/**"]}]\n');

    expect(await checkTarget(dir, frozen, await load(dir))).toMatchObject({ refused: 'path_denied' });
  });

  it.skipIf(process.platform === 'win32')('refuses a symlink anywhere on the path', async () => {
    const dir = await repo();
    await symlink(join(dir, '.git'), join(dir, 'src', 'link'));
    await symlink(join(dir, TARGET), join(dir, 'src', 'alias.txt'));
    for (const path of ['src/link/config', 'src/alias.txt', 'src/app.txt/inside']) {
      await packet(dir, { target: path, sha256: null });
      expect(await checkTarget(dir, step(), await load(dir))).toMatchObject({ refused: 'path_denied' });
    }
  });

  it('refuses a packet it cannot trust', async () => {
    const dir = await repo();
    const outside = await makeTempDir();
    await writeFile(join(outside, 'p.json'), '{}');
    const refused = { refused: 'bad_packet' };
    const same = (text: string) => text;

    expect(await loadPacket(dir, 'missing.json', same)).toMatchObject(refused);
    expect(await loadPacket(dir, join('..', '..', outside, 'p.json'), same)).toMatchObject(refused);
    expect(await loadPacket(dir, 'src', same)).toMatchObject(refused);
    await writeFile(join(dir, 'broken.json'), '{');
    expect(await loadPacket(dir, 'broken.json', same)).toMatchObject(refused);
    await writeFile(join(dir, 'empty.json'), '{}');
    expect(await loadPacket(dir, 'empty.json', same)).toMatchObject(refused);
    await packet(dir);
    expect(await loadPacket(dir, PACKET, () => '[redacted]')).toMatchObject(refused);
  });
});

describe('a write_file step beside other steps', () => {
  it('asks no intent and takes no part in a negotiation', async () => {
    const dir = await repo();
    await packet(dir);
    const two = `
version: "1.0"
name: two
max_parallel: 2
roles:
  coder: {runner: model}
steps:
  - id: implement
    role: coder
    goal: SECRET-GOAL
    write_file: {packet: "${PACKET}"}
    permissions: {level: edit, fs: {write: ["src/**"]}}
  - id: other
    runner: shell
    commands: ["other"]
    touches: ["docs/**"]
`;
    const model = new TextRunner('model', () => ok(reply('v2\n')));
    const events = new SimpleEventDispatcher();
    const tracer = new Tracer(new FixedClock(), events, new SequenceIds());
    const runners = new FakeRegistry([model, new FakeRunner('shell', () => ok(''))]);
    const engine = new WorkflowEngine({
      executor: new StepExecutor({ runners, guards: GuardRegistry.withDefaults(), tracer, events }),
      tracer,
      events,
      workspaces: new GitWorktreeManager(dir),
      projectDir: dir,
      ids: new SequenceIds(),
      maxParallelSteps: 2,
    });

    const result = await engine.run(parseWorkflow(two));

    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(model.requests.map((request) => request.prompt)).toEqual(['Write the file.']);
  });

  it('is shown by the explanation of a plan', () => {
    const explained = explainPlan(parseWorkflow(workflow()), new Map(), {
      timeoutSeconds: { value: 900, by: 'engine' },
      runnerDefault: () => undefined,
    });
    expect(JSON.stringify(explained)).toContain('"write_file.packet"');
  });
});
