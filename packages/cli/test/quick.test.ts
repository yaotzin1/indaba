import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { main } from '../src/index.js';
import { projectState } from '../src/quick.js';
import { captureIo, makeGitRepo, makeTempDir, writePlugin } from './support.js';

/**
 * specs/quick-run, slice 3: `indaba quick` through `main`, with plugin runners that record what they were asked. The
 * agents are fakes: no real agent program is started.
 */

const PLUGIN = (log: string) => `import { appendFileSync } from 'node:fs';
import { RunResult } from '@indaba/core';

const caps = (levels) => () =>
  levels.map((level) => ({
    level,
    mode: level === 'full' ? 'none' : 'native',
    scope: level === 'full' ? 'none' : 'guard',
    note: 'test',
  }));
const runner = (name, levels) => ({
  name,
  permissionCapabilities: caps(levels),
  permissionDenied: () => false,
  async run(request) {
    appendFileSync(${JSON.stringify(log)}, JSON.stringify({
      runner: name,
      model: request.model ?? null,
      level: request.permissionLevel ?? null,
      timeout: request.timeoutSeconds ?? null,
      prompt: request.prompt,
    }) + '\\n');
    if (request.prompt.includes('SPEAK')) {
      const key = process.env.QUICK_TEST_SECRET_KEY ?? 'none';
      request.onOutput?.('the reply of ' + name + '\\nkey=' + key.slice(0, 6));
      request.onOutput?.(key.slice(6) + ' end');
    }
    if (request.prompt.includes('ENDLESS')) {
      // A line with no end, longer than what is held, with the credential across the cut.
      const key = process.env.QUICK_TEST_SECRET_KEY ?? 'none';
      request.onOutput?.('a'.repeat(70000) + key.slice(0, 6));
      request.onOutput?.(key.slice(6) + 'z');
    }
    if (request.prompt.includes('HOSTILE')) {
      const key = process.env.QUICK_TEST_SECRET_KEY ?? 'none';
      // A control sequence inside the credential, a private key block in chunks, and a long line of words.
      request.onOutput?.('k=' + key.slice(0, 5) + '\\u001b[0m' + key.slice(5) + '\\n');
      const marks = '-'.repeat(5);
      request.onOutput?.(marks + 'BEGIN PRIVATE KEY' + marks + '\\n');
      request.onOutput?.('bodyofthekey\\n');
      request.onOutput?.(marks + 'END PRIVATE KEY' + marks + '\\n');
      request.onOutput?.('word '.repeat(10000));
      request.onOutput?.('\\n' + marks + 'BEGIN PRIVATE KEY' + marks + '\\n' + 'b'.repeat(70000));
      request.onOutput?.('stillthekey\\n');
      return new RunResult({ exitCode: 0, output: 'done' });
    }
    if (request.prompt.includes('THROWS')) {
      request.onOutput?.('partial diagnostic');
      throw new Error('the plugin broke');
    }
    return new RunResult({ exitCode: 0, output: request.prompt.includes('Before you start') ? '' : 'AGREEMENT: the same answer' });
  },
});

export default {
  name: 'quick-test',
  register(host) {
    host.registerRunner(runner('fake', ['read', 'edit', 'full']));
    host.registerRunner(runner('other', ['read', 'edit', 'full']));
    host.registerRunner(runner('readonly', ['read']));
  },
};
`;

interface Call {
  readonly runner: string;
  readonly model: string | null;
  readonly level: string | null;
  readonly timeout: number | null;
  readonly prompt: string;
}

// Built from parts, so no file holds anything shaped like a credential.
const secret = ['quick', 'test', 'secret', 'value'].join('-');

async function setup(git = true) {
  const project = git ? await makeGitRepo() : await makeTempDir();
  const outside = await makeTempDir();
  const log = join(outside, 'calls.jsonl');
  await writeFile(log, '');
  const plugin = await writePlugin(outside, 'quick-plugin.mjs', PLUGIN(log));
  const quick = async (...args: string[]) => {
    const captured = captureIo(project, { QUICK_TEST_SECRET_KEY: secret });
    const code = await main(['quick', ...args, '--plugin', plugin], captured.io);
    return { code, out: captured.stdout(), err: captured.stderr() };
  };
  const calls = async (): Promise<Call[]> =>
    (await readFile(log, 'utf8'))
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as Call)
      .filter((call) => !call.prompt.includes('Before you start'));
  return { project, outside, plugin, quick, calls };
}

describe('indaba quick: usage errors before anything starts (AC-01, AC-03, AC-09)', () => {
  it('prints its usage with --help', async () => {
    const t = await setup();
    const result = await t.quick('--help');
    expect(result.code).toBe(0);
    expect(result.out).toContain('Usage: indaba quick <goal> --agent');
  });

  it('starts nothing without an agent: Indaba does not choose one', async () => {
    const t = await setup();
    const result = await t.quick('Is it ready?');
    expect(result.code).toBe(2);
    expect(result.err).toContain('Name at least one --agent');
    expect(await t.calls()).toEqual([]);
  });

  it('reports every problem at once: no goal, a bad agent, shell and acp', async () => {
    const t = await setup();
    const result = await t.quick('--agent', 'fake: x', '--agent', 'shell', '--agent', 'acp:m');
    expect(result.code).toBe(2);
    expect(result.err).toContain('A goal is needed');
    expect(result.err).toContain('--agent "fake: x" is not <runner> or <runner>:<model>');
    expect(result.err).toContain('The shell runner runs commands');
    expect(result.err).toContain('The acp runner also needs the command of an agent');
  });

  it('reports an unknown runner together with the other problems, and a bad goal file without "no goal"', async () => {
    const t = await setup();
    const result = await t.quick('--goal-file', 'missing.md', '--agent', 'nosuch', '--file', 'gone.md');
    expect(result.code).toBe(2);
    expect(result.err).toContain('--goal-file "missing.md" does not exist');
    expect(result.err).toContain('--file "gone.md" does not exist');
    expect(result.err).toContain('--agent "nosuch": no runner of that name');
    expect(result.err).not.toContain('A goal is needed');
  });

  it('refuses a runner that is not registered, naming it', async () => {
    const t = await setup();
    const result = await t.quick('Go', '--agent', 'nosuch:model');
    expect(result.code).toBe(2);
    expect(result.err).toContain('--agent "nosuch": no runner of that name is registered here');
  });

  it('refuses a level a runner cannot hold, before the start', async () => {
    const t = await setup();
    const result = await t.quick(
      'Fix it',
      '--agent',
      'readonly',
      '--permissions',
      'edit',
      '--write',
      'src/**',
    );
    expect(result.code).toBe(2);
    expect(await t.calls()).toEqual([]);
  });

  it.each([
    [['Go', '--agent', 'fake', '--permissions', 'edit'], '--permissions edit needs --write'],
    [
      ['Go', '--agent', 'fake', '--write', 'src/**'],
      '--write names what an agent at --permissions edit may change',
    ],
    [['Go', '--agent', 'fake', '--agent', 'other', '--permissions', 'full'], 'a debate only reads'],
    [['Go', '--agent', 'fake', '--permissions', 'owner'], '--permissions is read, edit or full'],
    [
      ['Go', '--agent', 'fake', '--timeout', '1.5'],
      '--timeout is a whole number of seconds from 1 to 86400; got "1.5"',
    ],
    [['Go', '--agent', 'fake', '--timeout', 'soon'], 'got "soon"'],
    // Only digits are a number of seconds (found by the T-16 debate).
    [['Go', '--agent', 'fake', '--timeout', '0x10'], 'got "0x10"'],
    [['Go', '--agent', 'fake', '--timeout', '1e2'], 'got "1e2"'],
    [['Go', '--agent', 'fake', '--goal-file', 'g.md'], 'either as the argument or with --goal-file'],
    [['Go', 'and more', '--agent', 'fake'], 'Give the goal as one argument'],
    [['Go', '--agent', 'fake', '--parallel', '2'], "Unknown option '--parallel'"],
    [['Go', '--agent', 'fake', '--task-id', 't'], "Unknown option '--task-id'"],
    [['Go', '--agent', 'fake', '--input', 'a=b'], "Unknown option '--input'"],
    // A reference opening, built from fragments so the test holds no template-looking string.
    [[`Use ${'$'}{{ inputs.x }}`, '--agent', 'fake'], 'which a workflow reads as the start of a reference'],
  ])('is a usage error: %j', async (args, message) => {
    const t = await setup();
    const result = await t.quick(...args);
    expect(result.code).toBe(2);
    expect(result.err).toContain(message);
    expect(await t.calls()).toEqual([]);
  });
});

describe('indaba quick: files of the project (AC-08, AC-11)', () => {
  it('refuses a --file that is missing or outside the project', async () => {
    const t = await setup();
    await writeFile(join(t.outside, 'secret.txt'), 'x');
    const result = await t.quick(
      'Go',
      '--agent',
      'fake',
      '--file',
      'missing.md',
      '--file',
      join(t.outside, 'secret.txt'),
    );
    expect(result.code).toBe(2);
    expect(result.err).toContain('--file "missing.md" does not exist');
    // A long path is shortened in the message (macOS temporary folders are long), so only its sentence is checked.
    expect(result.err).toMatch(/--file "[^"]+" is outside the folder the workflow runs in/);
    expect(await t.calls()).toEqual([]);
  });

  it('reads the goal from a file inside the project, and refuses one outside', async () => {
    const t = await setup();
    await writeFile(join(t.project, 'question.md'), 'Is the plan "ready"?\nSay why: #1');
    const read = await t.quick('--goal-file', 'question.md', '--agent', 'fake');
    expect(read.code, read.out + read.err).toBe(0);
    expect((await t.calls())[0]?.prompt).toContain('Is the plan "ready"?\nSay why: #1');

    await writeFile(join(t.outside, 'q.md'), 'x');
    const refused = await t.quick('--goal-file', join(t.outside, 'q.md'), '--agent', 'fake');
    expect(refused.code).toBe(2);
    expect(refused.err).toContain('--goal-file');
  });

  it('refuses a goal file larger than a workflow file may be', async () => {
    const t = await setup();
    await writeFile(join(t.project, 'huge.md'), 'x'.repeat(1024 * 1024 + 1));
    const result = await t.quick('--goal-file', 'huge.md', '--agent', 'fake');
    expect(result.code).toBe(2);
    expect(result.err).toContain('is larger than 1 MiB');
    expect(await t.calls()).toEqual([]);
  });

  it('confines paths to the project named with -w, and says how to run the saved file from where it was typed', async () => {
    const t = await setup();
    await writeFile(join(t.project, 'notes.md'), 'n');
    const captured = captureIo(t.outside);
    const code = await main(
      [
        'quick',
        'Go',
        '--agent',
        'fake',
        '-w',
        t.project,
        '--file',
        'notes.md',
        '--save',
        'w.yml',
        '--plan',
        '--plugin',
        t.plugin,
      ],
      captured.io,
    );
    expect(code, captured.stderr()).toBe(0);
    const rel = relative(t.outside, t.project);
    expect(captured.stdout()).toContain(`indaba run ${join(rel, 'w.yml')} -w ${rel} runs it again`);
  });
});

describe('indaba quick: the preview (AC-06, AC-10, AC-12)', () => {
  it('shows the folder, the commit, the agents, the level and the goal, and --plan starts nothing', async () => {
    const t = await setup();
    const result = await t.quick('Is it ready?', '--agent', 'fake:big', '--agent', 'other', '--plan');
    expect(result.code, result.err).toBe(0);
    expect(result.out).toContain(`folder: ${t.project}`);
    expect(result.out).toMatch(/reads: {2}commit [0-9a-f]{12}, with no uncommitted changes/);
    expect(result.out).toContain(
      "agents: agent1 = fake (model big); agent2 = other (the runner's own model)",
    );
    expect(result.out).toContain('level:  read');
    expect(result.out).toContain('  | Is it ready?');
    expect(result.out).toContain('  | How to take part: in your first reply');
    expect(await t.calls()).toEqual([]);
    await expect(readdir(join(t.project, '.indaba', 'quick'))).rejects.toThrow();
  });

  it('says when there are uncommitted changes, and when there is no git at all', async () => {
    const t = await setup();
    await writeFile(join(t.project, 'src', 'app.txt'), 'v2\n');
    const dirty = await t.quick('Go', '--agent', 'fake', '--plan');
    expect(dirty.out).toContain('with uncommitted changes: the agents read the files as they are now');

    const plain = await setup(false);
    const none = await plain.quick('Go', '--agent', 'fake', '--plan');
    expect(none.code, none.err).toBe(0);
    expect(none.out).toContain('not a git repository');
  });

  it('shows a goal with control characters as printable text only', async () => {
    const t = await setup();
    const result = await t.quick('Go \u001b[31mred\u001b[0m', '--agent', 'fake', '--plan');
    expect(result.code, result.err).toBe(0);
    expect(result.out).not.toContain('\u001b[31m');
  });
});

describe('indaba quick: the run (AC-02, AC-04, AC-05, AC-13)', () => {
  it('runs one agent once, on its model, at read, with the timeout of each call', async () => {
    const t = await setup();
    const result = await t.quick('Is plan.md ready?', '--agent', 'fake:big', '--timeout', '120');
    expect(result.code, result.out + result.err).toBe(0);
    expect(result.out).toMatch(/Task task-\w+ finished: COMPLETED/);
    const calls = await t.calls();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ runner: 'fake', model: 'big', level: 'read', timeout: 120 });
    expect(calls[0]?.prompt).toContain('Is plan.md ready?');
    expect(result.out).not.toContain('Transcript:');
  });

  it('prints what one agent streams without -vv, with a credential redacted across chunks (AC-18, AC-19)', async () => {
    const t = await setup();
    process.env.QUICK_TEST_SECRET_KEY = secret;
    try {
      const result = await t.quick('SPEAK', '--agent', 'fake');
      expect(result.code, result.out + result.err).toBe(0);
      // Above the line that says the step moved on, not after it.
      expect(result.out).toMatch(
        /the reply of fake\nkey=\[redacted\] end\n +quick_\w+ RUNNING -> VALIDATING/,
      );
      expect(result.out).not.toContain(secret);
      expect(result.out).not.toContain('$0');
    } finally {
      delete process.env.QUICK_TEST_SECRET_KEY;
    }
  });

  it('leaves a line too long to check out of what it prints, never a part of it (AC-19)', async () => {
    const t = await setup();
    process.env.QUICK_TEST_SECRET_KEY = secret;
    try {
      const result = await t.quick('ENDLESS', '--agent', 'fake');
      expect(result.code, result.out + result.err).toBe(0);
      expect(result.out).toContain('[redacted] (a line too long to check was left out)\n');
      expect(result.out).not.toContain('aaaa');
      expect(result.out).not.toContain(secret.slice(0, 6));
    } finally {
      delete process.env.QUICK_TEST_SECRET_KEY;
    }
  });

  it('redacts across control sequences, key blocks and long lines (AC-19)', async () => {
    const t = await setup();
    process.env.QUICK_TEST_SECRET_KEY = secret;
    try {
      const result = await t.quick('HOSTILE', '--agent', 'fake');
      expect(result.code, result.out + result.err).toBe(0);
      expect(result.out).toContain('k=[redacted]\n');
      expect(result.out).not.toContain(secret);
      expect(result.out).not.toContain('bodyofthekey');
      expect(result.out).not.toContain('stillthekey');
      expect(result.out.match(/word /g)).toHaveLength(10000);
    } finally {
      delete process.env.QUICK_TEST_SECRET_KEY;
    }
  });

  it('prints what an agent wrote before its runner threw (AC-18)', async () => {
    const t = await setup();
    const result = await t.quick('THROWS', '--agent', 'fake');
    expect(result.code).not.toBe(0);
    expect(result.out).toContain('partial diagnostic');
  });

  it('does not print what the agents of a debate write (AC-18)', async () => {
    const t = await setup();
    const quiet = await t.quick('SPEAK', '--agent', 'fake', '--agent', 'other');
    expect(quiet.out).not.toContain('the reply of');
  });

  it('debates with two agents, adds how to take part, and prints a transcript a later run does not overwrite', async () => {
    const t = await setup();
    const first = await t.quick('Which is better?', '--agent', 'fake:a', '--agent', 'other:b');
    expect(first.code, first.out + first.err).toBe(0);
    const calls = await t.calls();
    expect(new Set(calls.map((call) => call.runner))).toEqual(new Set(['fake', 'other']));
    expect(calls.every((call) => call.level === 'read')).toBe(true);
    expect(calls[0]?.prompt).toContain('To agree is to accept the other participants');
    const path = first.out.match(/Transcript: (\S+)/)?.[1];
    expect(path).toMatch(/^\.indaba[\\/]artifacts[\\/]quick_[0-9a-f]{8}\.transcript\.md$/);

    const second = await t.quick('Which is better?', '--agent', 'fake:a', '--agent', 'other:b');
    const other = second.out.match(/Transcript: (\S+)/)?.[1];
    expect(other).toBeDefined();
    expect(other).not.toBe(path);
    expect(await readdir(join(t.project, '.indaba', 'artifacts'))).toHaveLength(2);
  });

  it('runs at edit only what it was allowed to change', async () => {
    const t = await setup();
    const result = await t.quick('Fix it', '--agent', 'fake', '--permissions', 'edit', '--write', 'src/**');
    expect(result.code, result.out + result.err).toBe(0);
    expect((await t.calls())[0]?.level).toBe('edit');
  });

  it('refuses full without a terminal unless it is acknowledged', async () => {
    const t = await setup();
    const refused = await t.quick('Do it', '--agent', 'fake', '--permissions', 'full');
    expect(refused.code).toBe(2);
    expect(refused.err).toContain('pass --allow-full-access');
    expect(await t.calls()).toEqual([]);
    const allowed = await t.quick('Do it', '--agent', 'fake', '--permissions', 'full', '--allow-full-access');
    expect(allowed.code, allowed.out + allowed.err).toBe(0);
  });
});

describe('indaba quick --save (AC-07)', () => {
  it('writes the workflow that runs, which validates and runs the same, and never overwrites a file', async () => {
    const t = await setup();
    await writeFile(join(t.project, 'notes.md'), 'n');
    const saved = await t.quick(
      'Review "notes.md": is it #1?',
      '--agent',
      'fake:m:with:colons',
      '--file',
      'notes.md',
      '--save',
      'kept.workflow.ai.yml',
      '--plan',
    );
    expect(saved.code, saved.err).toBe(0);
    expect(saved.out).toContain('Saved the workflow; indaba run kept.workflow.ai.yml runs it again.');
    expect(await t.calls()).toEqual([]);
    const text = await readFile(join(t.project, 'kept.workflow.ai.yml'), 'utf8');
    expect(text).toContain('notes.md');

    const captured = captureIo(t.project);
    expect(await main(['validate', 'kept.workflow.ai.yml', '--plugin', t.plugin], captured.io)).toBe(0);
    const ran = captureIo(t.project);
    expect(await main(['run', 'kept.workflow.ai.yml', '--plugin', t.plugin], ran.io), ran.stdout()).toBe(0);
    const calls = await t.calls();
    expect(calls[0]).toMatchObject({ runner: 'fake', model: 'm:with:colons', level: 'read' });
    expect(calls[0]?.prompt).toContain('Review "notes.md": is it #1?');

    const again = await t.quick('Other', '--agent', 'fake', '--save', 'kept.workflow.ai.yml');
    expect(again.code).toBe(2);
    expect(again.err).toContain('exists already');
    expect(await readFile(join(t.project, 'kept.workflow.ai.yml'), 'utf8')).toBe(text);
    expect(await t.calls()).toHaveLength(1);
  });

  it('reads the state of the project before it saves, so its own file is not an uncommitted change', async () => {
    const t = await setup();
    const result = await t.quick('Go', '--agent', 'fake', '--save', 'clean.workflow.ai.yml', '--plan');
    expect(result.code, result.err).toBe(0);
    expect(result.out).toContain('with no uncommitted changes');
  });

  it('refuses to save outside the project', async () => {
    const t = await setup();
    await mkdir(join(t.outside, 'there'));
    const result = await t.quick(
      'Go',
      '--agent',
      'fake',
      '--save',
      join(t.outside, 'there', 'w.yml'),
      '--plan',
    );
    expect(result.code).toBe(2);
    expect(result.err).toContain('--save');
  });
});

describe('indaba quick --tui (plan section 5)', () => {
  async function dashboard(answer: string, ...args: string[]) {
    const t = await setup();
    const leftBehind = async (): Promise<string[]> => {
      try {
        return await readdir(join(t.project, '.indaba', 'quick'));
      } catch {
        return [];
      }
    };
    const captured = captureIo(t.project);
    const stdin = new PassThrough();
    stdin.end(answer);
    const startedWith: string[][] = [];
    const io = {
      ...captured.io,
      terminal: { stdin, stdout: new PassThrough() },
      startRun: ((started: readonly string[]) => {
        startedWith.push([...started]);
        // As the real child would after a debate: the transcript of the step the file names.
        const id = (started[1] ?? '').match(/(quick_[0-9a-f]{8})/)?.[1];
        if (id !== undefined && args.filter((arg) => arg === '--agent').length > 1) {
          void mkdir(join(t.project, '.indaba', 'artifacts'), { recursive: true }).then(() =>
            writeFile(join(t.project, '.indaba', 'artifacts', `${id}.transcript.md`), 'x'),
          );
        }
        return {
          exited: Promise.resolve(0),
          stderr: () => '',
          cancel: () => undefined,
          kill: () => undefined,
          release: () => undefined,
        };
      }) as never,
      loadTui: async () => ({ tui: { watch: async () => ({ quit: 'close' as const, code: 0 }) } }),
    };
    const code = await main(['quick', ...args, '--plugin', t.plugin, '--tui'], io);
    return { t, code, startedWith, out: captured.stdout(), err: captured.stderr(), leftBehind };
  }

  it('writes the text it showed under .indaba/quick and starts the dashboard run on it', async () => {
    const r = await dashboard('', 'Is it ready?', '--agent', 'fake:big', '--timeout', '60');
    // The fake child writes no trace, so the dashboard says the run did not start: what was started is the point.
    expect(r.startedWith).toHaveLength(1);
    const started = r.startedWith[0] ?? [];
    expect(started[0]).toBe('run');
    const id = r.out.match(/Quick run (quick_[0-9a-f]{8})/)?.[1] ?? 'missing';
    expect(started[1]).toBe(join(r.t.project, '.indaba', 'quick', `${id}.workflow.ai.yml`));
    expect(started).toEqual(expect.arrayContaining(['--workdir', r.t.project, '--plugin', r.t.plugin]));
    expect(started).not.toContain('--tui');
    const text = await readFile(started[1] ?? '', 'utf8');
    expect(text).toContain(`id: ${id}`);
    expect(text).toContain('timeout_seconds: 60');
    expect(await r.t.calls()).toEqual([]);

    const ran = captureIo(r.t.project);
    expect(await main(['validate', started[1] ?? '', '--plugin', r.t.plugin], ran.io), ran.stdout()).toBe(0);
  });

  it('asks about full in the parent and tells the child who acknowledged it', async () => {
    const yes = await dashboard('y\n', 'Do it', '--agent', 'fake', '--permissions', 'full');
    expect(yes.startedWith.flat()).toContain('--allow-full-access=terminal');

    const no = await dashboard('n\n', 'Do it', '--agent', 'fake', '--permissions', 'full');
    expect(no.code).toBe(2);
    expect(no.startedWith).toEqual([]);
    // Refused before anything was written (review finding).
    expect(await no.leftBehind()).toEqual([]);
  });

  it('writes nothing and exits 2 without a terminal', async () => {
    const t = await setup();
    const result = await t.quick('Go', '--agent', 'fake', '--tui');
    expect(result.code).toBe(2);
    expect(result.err).toContain('--tui draws a dashboard and needs a terminal');
    await expect(readdir(join(t.project, '.indaba', 'quick'))).rejects.toThrow();
  });

  it('prints where the transcript of a debate is once the dashboard closes (AC-13)', async () => {
    const r = await dashboard('', 'Which?', '--agent', 'fake', '--agent', 'other');
    expect(r.startedWith).toHaveLength(1);
    expect(r.out).toMatch(/Transcript: \.indaba[\\/]artifacts[\\/]quick_[0-9a-f]{8}\.transcript\.md/);
  });
});

describe('projectState (AC-12)', () => {
  const failing = { run: () => Promise.reject(new Error('git refused')) };

  it('says a repository git cannot read is one, not that there is no git (found by the T-16 debate)', async () => {
    const repo = await makeGitRepo();
    expect(await projectState(repo, failing)).toEqual({ unreadable: true });
    await mkdir(join(repo, 'deeper'));
    expect(await projectState(join(repo, 'deeper'), failing)).toEqual({ unreadable: true });
  });

  it('is undefined where there is no .git at all', async () => {
    expect(await projectState(await makeTempDir(), failing)).toBeUndefined();
  });

  it('does not call a repository git can read unreadable', async () => {
    const t = await setup();
    const result = await t.quick('Go', '--agent', 'fake', '--plan');
    expect(result.out).not.toContain('could not read');
  });
});
