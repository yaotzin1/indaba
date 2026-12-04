import { chmodSync, existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { RunnerUnavailableError } from '@indaba/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AcpRunner,
  buildRunnerEnvironment,
  ClaudeRunner,
  CodexRunner,
  CommandRunner,
  NodeProcessSpawner,
  NodeStreamingProcessSpawner,
  type ProcessSession,
  ShellRunner,
  type StreamingProcessSpawner,
  type StreamingProcessSpec,
} from '../src/index.js';
import { resolveProgram, withoutProjectBins, withoutProjectPath } from '../src/program.js';
import { FakeSpawner, TMP } from './support.js';

// The home folder follows the stubbed HOME. Native `homedir()` reads the process environment, which a test running in a
// worker thread (as under Stryker, which forces `pool: 'threads'`) cannot change: `vi.stubEnv` changes only the
// thread's copy.
vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:os')>();
  return { ...actual, homedir: () => process.env.HOME ?? actual.homedir() };
});

const windows = process.platform === 'win32';
const NODE_DIR = dirname(process.execPath);
const TOOL = windows ? 'tool.exe' : 'tool';
const none = {};
type Env = Readonly<Record<string, string>>;

afterEach(() => {
  vi.unstubAllEnvs();
});

function folder(): string {
  return mkdtempSync(join(TMP, 'dir-'));
}

/** A folder inside `parent`, holding the named programs. */
function holding(parent: string, relative: string, ...names: string[]): string {
  const dir = join(parent, ...relative.split('/'));
  mkdirSync(dir, { recursive: true });
  for (const name of names) {
    writeFileSync(join(dir, name), '#!/bin/sh\necho stand-in\n');
    chmodSync(join(dir, name), 0o755);
  }
  return dir;
}

/** A repository with a program of its own, and the same program installed elsewhere. */
function installedAndInside() {
  const project = folder();
  mkdirSync(join(project, '.git'));
  const inside = holding(project, 'node_modules/.bin', TOOL);
  const installed = holding(folder(), 'bin', TOOL);
  return { project, inside, installed, path: [inside, installed].join(delimiter) };
}

describe('a PATH entry inside the project', () => {
  const find = (path: string, startsIn: string, home = join(tmpdir(), 'nobody')) =>
    resolveProgram('tool', { PATH: path }, none, process.platform, startsIn, home);

  it('is passed over, from the project and from any folder of it', () => {
    const { project, installed, path } = installedAndInside();
    const below = holding(project, 'src/deep');

    expect(find(path, project)).toBe(join(installed, TOOL));
    expect(find(path, below)).toBe(join(installed, TOOL));
  });

  it('is passed over from a task worktree of the project', () => {
    const { project, installed, path } = installedAndInside();
    const worktree = holding(project, '.indaba/worktrees/task-1');
    writeFileSync(join(worktree, '.git'), 'gitdir: elsewhere\n');

    expect(find(path, worktree)).toBe(join(installed, TOOL));
  });

  it('leaves nothing when the project holds the only one', () => {
    const { project, inside } = installedAndInside();

    expect(find(inside, project)).toBeUndefined();
  });

  it('counts from the folder itself where there is no repository', () => {
    const plain = folder();
    const inside = holding(plain, 'bin', TOOL);

    expect(find(inside, plain)).toBeUndefined();
    expect(find(inside, folder())).toBe(join(inside, TOOL));
  });

  it('is passed over when a link leads into the project', () => {
    const { project, inside } = installedAndInside();
    const link = join(folder(), 'linked');
    symlinkSync(inside, link, 'junction');

    expect(find(link, project)).toBeUndefined();
  });

  it('keeps what is installed for the person when the start is in their home folder', () => {
    const home = folder();
    const own = holding(home, '.local/bin', TOOL);

    expect(find(own, home, home)).toBe(join(own, TOOL));
    expect(find(own, dirname(home), home)).toBe(join(own, TOOL));
  });

  it('keeps it when the home folder is itself a repository', () => {
    const home = folder();
    mkdirSync(join(home, '.git'));
    const own = holding(home, '.local/bin', TOOL);
    const plain = holding(home, 'notes');

    expect(find(own, plain, home)).toBe(join(own, TOOL));
  });

  it('is passed over from a repository inside the project, such as a submodule', () => {
    const { project, installed, path } = installedAndInside();
    const nested = holding(project, 'vendor/library');
    mkdirSync(join(nested, '.git'));

    expect(find(path, nested)).toBe(join(installed, TOOL));
  });

  it('keeps what is installed for the person when their home folder is reached through a link', () => {
    const home = folder();
    const own = holding(home, '.local/bin', TOOL);
    const link = join(folder(), 'home');
    symlinkSync(home, link, 'junction');

    expect(find(own, home, link)).toBe(join(own, TOOL));

    mkdirSync(join(home, '.git'));
    const notes = holding(home, 'notes');
    expect(find(own, join(link, 'notes'), home)).toBe(join(own, TOOL));
    expect(find(own, notes, link)).toBe(join(own, TOOL));
  });

  it('is passed over when it is written through a link to the project, wherever it leads', () => {
    const { project } = installedAndInside();
    const elsewhere = holding(folder(), 'bin', TOOL);
    symlinkSync(elsewhere, join(project, 'out'), 'junction');
    const link = join(folder(), 'project');
    symlinkSync(project, link, 'junction');

    expect(find(join(link, 'out'), project)).toBeUndefined();
    expect(find(join(project, 'out'), link)).toBeUndefined();
  });

  it('is left out of an environment that is handed on', () => {
    const { project, inside, installed } = installedAndInside();
    const env = { PATH: [inside, installed].join(delimiter), OTHER: 'kept' };

    expect(withoutProjectPath(env, project, none)).toEqual({ PATH: installed, OTHER: 'kept' });
    expect(withoutProjectPath({ OTHER: 'kept' }, project, env)).toEqual({ PATH: installed, OTHER: 'kept' });
  });

  /** A project holding its own `node`, first in PATH. */
  function projectWithNode() {
    vi.stubEnv('NoDefaultCurrentDirectoryInExePath', undefined);
    const project = folder();
    mkdirSync(join(project, '.git'));
    const inside = holding(project, 'node_modules/.bin', windows ? 'node.exe' : 'node');
    return { project, env: { PATH: [inside, NODE_DIR].join(delimiter) } };
  }

  const PRINT = ['node', '-e', 'process.stdout.write("installed")'];

  it('gives no program to a start on plain pipes', async () => {
    const { project, env } = projectWithNode();
    let out = '';

    await new NodeProcessSpawner().run({
      command: PRINT,
      cwd: project,
      env,
      inheritEnv: false,
      usePty: false,
      timeoutSeconds: 60,
      onData: (_stream, chunk) => {
        out += chunk;
      },
    });

    expect(out).toBe('installed');
  });

  it('starts a program under its full path, except on Windows, where it keeps the name as written', async () => {
    // A program that looks for itself by the name it was started under would search `PATH` again, project and all.
    let out = '';

    await new NodeProcessSpawner().run({
      command: ['node', '-e', 'process.stdout.write(process.argv0)'],
      cwd: folder(),
      env: { PATH: NODE_DIR },
      inheritEnv: false,
      usePty: false,
      timeoutSeconds: 60,
      onData: (_stream, chunk) => {
        out += chunk;
      },
    });

    expect(out).toBe(windows ? 'node' : join(NODE_DIR, 'node'));
  });

  it('gives none to a protocol agent', async () => {
    const { project, env } = projectWithNode();

    const session = await new NodeStreamingProcessSpawner().start({ command: PRINT, cwd: project, env });
    const lines: string[] = [];
    for await (const line of session.lines) {
      lines.push(line);
    }
    await session.kill();

    expect(lines).toEqual(['installed']);
  });
});

describe('where a protocol agent starts', () => {
  let home = '';
  beforeEach(() => {
    home = folder();
    vi.stubEnv('HOME', home);
    vi.stubEnv('USERPROFILE', home);
  });

  /** Notes what it is asked to start, and what the folder holds at that moment; starts nothing. */
  class Recording implements StreamingProcessSpawner {
    spec: StreamingProcessSpec | undefined;
    manifestThere = false;

    start(spec: StreamingProcessSpec): Promise<ProcessSession> {
      this.spec = spec;
      this.manifestThere = existsSync(join(spec.cwd, 'package.json'));
      return Promise.reject(new RunnerUnavailableError('not started'));
    }
  }

  async function start(agent: { preset: string } | { command: readonly string[] }) {
    const { project, inside, installed } = installedAndInside();
    const spawner = new Recording();
    const runner = new AcpRunner({ spawner, env: { PATH: [inside, installed].join(delimiter) } });
    await expect(runner.run({ prompt: 'p', workdir: project, agent })).rejects.toThrow('not started');
    const spec = spawner.spec;
    if (spec === undefined) {
      throw new Error('The spawner was not called.');
    }
    return { project, inside, installed, spec, manifestThere: spawner.manifestThere };
  }

  it.each(['claude', 'codex'])(
    'is a folder of its own for the %s preset, which starts through npx',
    async (preset) => {
      const { project, installed, spec, manifestThere } = await start({ preset });

      expect(spec.cwd.startsWith(project)).toBe(false);
      // Not a folder others can write above, as a shared temporary directory would be.
      expect(dirname(spec.cwd)).toBe(join(home, '.indaba'));
      expect(manifestThere).toBe(true);
      expect(spec.env.PATH).toBe(installed);
      expect(existsSync(spec.cwd)).toBe(false);
    },
  );

  it('is a runner that could not run when the folder cannot be made', async () => {
    const taken = join(folder(), 'a-file');
    writeFileSync(taken, 'x');
    vi.stubEnv('HOME', taken);
    vi.stubEnv('USERPROFILE', taken);
    const spawner = new Recording();
    const runner = new AcpRunner({ spawner });

    const run = runner.run({ prompt: 'p', workdir: folder(), agent: { preset: 'claude' } });

    await expect(run).rejects.toBeInstanceOf(RunnerUnavailableError);
    await expect(run).rejects.toThrow('Cannot make the folder the agent starts in.');
    expect(spawner.spec).toBeUndefined();
  });

  it('is the working directory for a preset that is a program of its own', async () => {
    const { project, installed, spec } = await start({ preset: 'gemini' });

    expect(spec.cwd).toBe(project);
    expect(spec.env.PATH).toBe(installed);
  });

  it('is the working directory for a command the author wrote, npx or not', async () => {
    const { project, spec } = await start({ command: ['npx', 'my-agent'] });

    expect(spec.cwd).toBe(project);
  });
});

describe('the PATH an agent is given', () => {
  /** A project with package binaries of its own and a folder the person added, and a program installed elsewhere. */
  function surroundings() {
    const { project, inside, installed } = installedAndInside();
    const nested = holding(project, 'packages/one/node_modules/.bin', TOOL);
    const added = holding(project, '.venv/bin', TOOL);
    const outside = holding(folder(), 'node_modules/.bin', TOOL);
    const linked = join(folder(), 'linked');
    symlinkSync(inside, linked, 'junction');
    const entries = [inside, '', '.', 'relative/bin', nested, linked, added, outside, installed];
    const env = { PATH: entries.join(delimiter), HOME: '/home/x' };
    return { project, env, kept: [added, outside, installed].join(delimiter) };
  }

  it('lacks empty and relative entries and the package binaries of the project, and nothing else', () => {
    const { project, env, kept } = surroundings();

    expect(withoutProjectBins(env, project, none)).toEqual({ PATH: kept, HOME: '/home/x' });
  });

  it('is not made up where there is none, outside Windows', () => {
    const host = { PATH: folder() };

    expect(withoutProjectBins({ HOME: '/home/x' }, folder(), host, 'linux')).toEqual({ HOME: '/home/x' });
  });

  it('is the narrowed one of the host on Windows, which hands that to a child given none', () => {
    const { project, inside, installed } = installedAndInside();
    const host = { Path: [inside, installed].join(';') };

    expect(withoutProjectBins({ HOME: 'x' }, project, host, 'win32')).toEqual({ HOME: 'x', PATH: installed });
  });

  it('is never left empty outside Windows, where that means the current folder', () => {
    const { project, inside } = installedAndInside();
    const env = { PATH: [inside, '.'].join(':') };

    expect(withoutProjectBins({ PATH: '.' }, project, none, 'linux')).toEqual({ PATH: '/usr/bin:/bin' });
    expect(withoutProjectPath(env, project, none, 'linux')).toEqual({ PATH: '/usr/bin:/bin' });
  });

  const program = process.execPath;

  it.each([
    [
      'a command runner',
      (spawner: FakeSpawner, env: Env) => new CommandRunner('t', [program], { spawner, env }),
    ],
    ['claude-code', (spawner: FakeSpawner, env: Env) => new ClaudeRunner({ spawner, env })],
    ['codex', (spawner: FakeSpawner, env: Env) => new CodexRunner({ spawner, env })],
  ])('is what %s starts with', async (_name, runner) => {
    const { project, env, kept } = surroundings();
    const spawner = new FakeSpawner();

    await runner(spawner, env).run({ prompt: 'p', workdir: project });

    expect(spawner.last.env.PATH).toBe(kept);
  });

  it('is not touched for the command lines of a shell step', async () => {
    const { project, env } = surroundings();
    const spawner = new FakeSpawner();

    await new ShellRunner({ spawner, env }).run({ prompt: 'echo', workdir: project });

    expect(spawner.last.env.PATH).toBe(env.PATH);
  });

  it.skipIf(windows)(
    'keeps a script from being run by a project file standing in for its interpreter',
    async () => {
      const project = folder();
      mkdirSync(join(project, '.git'));
      const inside = holding(project, 'node_modules/.bin', 'node');
      const installed = holding(folder(), 'bin');
      writeFileSync(join(installed, 'agent'), '#!/usr/bin/env node\nprocess.stdout.write("installed");\n');
      chmodSync(join(installed, 'agent'), 0o755);
      const env = { PATH: [inside, installed, NODE_DIR].join(delimiter) };

      const result = await new CommandRunner('t', ['agent'], { env, usePty: false }).run({
        prompt: 'p',
        workdir: project,
      });

      expect(result.output).toBe('installed');
    },
  );
});

describe('the variable that keeps Windows out of the current folder', () => {
  it('reaches a child when the person has set it', () => {
    const env = buildRunnerEnvironment({ source: { NoDefaultCurrentDirectoryInExePath: '1', OTHER: 'x' } });

    expect(env).toEqual({ NoDefaultCurrentDirectoryInExePath: '1' });
  });

  it('is not made up when they have not', () => {
    expect(buildRunnerEnvironment({ source: { OTHER: 'x' } })).toEqual({});
  });
});
