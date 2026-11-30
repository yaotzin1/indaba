import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createReadinessProbe } from '../src/index.js';

let root = '';
/** Where programs are installed: outside the project. */
let bin = '';
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'indaba-ready-'));
  bin = mkdtempSync(join(tmpdir(), 'indaba-ready-bin-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(bin, { recursive: true, force: true });
});

/** An empty program file that may be run. */
function program(path: string): void {
  writeFileSync(path, '');
  chmodSync(path, 0o755);
}

const registry = (...names: string[]) => ({ has: (n: string) => names.includes(n) });

describe('createReadinessProbe', () => {
  it('says whether a variable is set and nothing else; empty is not set', () => {
    const probe = createReadinessProbe(root, { A: 'x', B: '' }, registry());
    expect([probe.isEnvSet('A'), probe.isEnvSet('B'), probe.isEnvSet('C')]).toEqual([true, false, false]);
  });

  it('reads variable names case-insensitively on Windows only', () => {
    expect(
      createReadinessProbe(root, { path: 'x' }, registry(), { platform: 'win32' }).isEnvSet('PATH'),
    ).toBe(true);
    expect(
      createReadinessProbe(root, { path: 'x' }, registry(), { platform: 'linux' }).isEnvSet('PATH'),
    ).toBe(false);
  });

  it('classifies a file, a folder, a missing path and a path outside the project', () => {
    mkdirSync(join(root, 'docs'));
    writeFileSync(join(root, 'docs', 'a.md'), 'x');
    const probe = createReadinessProbe(root, {}, registry());
    expect(probe.fileState('docs/a.md')).toBe('file');
    expect(probe.fileState('docs')).toBe('directory');
    expect(probe.fileState('docs/none.md')).toBe('missing');
    expect(probe.fileState('../x')).toBe('outside');
    expect(probe.fileState(join(tmpdir(), 'x'))).toBe('outside');
  });

  it('treats a link that leads out of the project as outside', () => {
    const elsewhere = mkdtempSync(join(tmpdir(), 'indaba-elsewhere-'));
    try {
      symlinkSync(elsewhere, join(root, 'link'), 'dir');
    } catch {
      rmSync(elsewhere, { recursive: true, force: true });
      return; // creating a link needs a privilege on some machines
    }
    try {
      expect(createReadinessProbe(root, {}, registry()).fileState('link')).toBe('outside');
    } finally {
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  it('finds a program on PATH by scanning directories', () => {
    program(join(bin, 'tool'));
    const probe = createReadinessProbe(root, { PATH: bin }, registry(), { platform: 'linux' });
    expect(probe.hasExecutable('tool')).toBe(true);
    expect(probe.hasExecutable('other')).toBe(false);
    expect(probe.hasExecutable('../tool')).toBe(false);
  });

  it('looks in no relative PATH entry, as the start of a program does', () => {
    // `node_modules/.bin` is there, relative to the repository the tests run in.
    const probe = createReadinessProbe(root, { PATH: 'node_modules/.bin' }, registry(), {
      platform: 'linux',
    });
    expect(probe.hasExecutable('biome')).toBe(false);
  });

  it('does not count a program the project holds, as the start of a program does not', () => {
    const inside = join(root, 'bin');
    mkdirSync(inside);
    program(join(inside, 'tool'));
    const probe = createReadinessProbe(root, { PATH: inside }, registry(), { platform: 'linux' });
    expect(probe.hasExecutable('tool')).toBe(false);
  });

  it.runIf(process.platform === 'win32')('does not count a PATH entry that leaves the drive out', () => {
    const rooted = join(process.cwd(), 'node_modules', '.bin').slice(2);
    // The repository the tests run in is not the project here, so only the missing drive stands against the entry.
    const probe = createReadinessProbe(root, { PATH: rooted }, registry(), { platform: 'linux' });
    expect(probe.hasExecutable('biome')).toBe(false);
  });

  it('on Windows finds an .exe but not a .cmd shim', () => {
    writeFileSync(join(bin, 'real.exe'), '');
    writeFileSync(join(bin, 'shim.cmd'), '');
    const probe = createReadinessProbe(root, { Path: bin, PATHEXT: '.COM;.EXE;.BAT;.CMD' }, registry(), {
      platform: 'win32',
    });
    expect(probe.hasExecutable('real')).toBe(true);
    expect(probe.hasExecutable('shim')).toBe(false);
  });

  it('on Windows does not take a batch file named by its full path for a program', () => {
    const shim = join(bin, 'shim.cmd');
    const real = join(bin, 'real.exe');
    program(shim);
    program(real);
    const codex = (command: string, platform: NodeJS.Platform): boolean =>
      createReadinessProbe(root, { INDABA_CODEX_CMD: `${command} exec` }, registry('codex'), {
        platform,
      }).isRunnerRegistered('codex');
    expect(codex(shim, 'win32')).toBe(false);
    expect(codex(real, 'win32')).toBe(true);
    // elsewhere the name says nothing about how a file is run
    expect(codex(shim, 'linux')).toBe(true);
  });

  it('a runner is available when registered and, for an agent CLI, its program is found', () => {
    program(join(bin, 'claude'));
    const probe = createReadinessProbe(root, { PATH: bin }, registry('claude-code', 'codex', 'shell'), {
      platform: 'linux',
    });
    expect(probe.isRunnerRegistered('claude-code')).toBe(true);
    expect(probe.isRunnerRegistered('codex')).toBe(false);
    expect(probe.isRunnerRegistered('nope')).toBe(false);
    expect(probe.isRunnerRegistered('shell')).toBe(true);
  });

  it('looks for openclaw on the PATH, or for the program the author wrote for its agent (specs/openclaw, AC-04, AC-07)', () => {
    const bare = createReadinessProbe(root, { PATH: bin }, registry('openclaw'), { platform: 'linux' });
    expect(bare.isRunnerRegistered('openclaw')).toBe(false);
    program(join(bin, 'openclaw'));
    expect(bare.isRunnerRegistered('openclaw')).toBe(true);
    // a native executable named by the author stands in for `openclaw`, absolute or on the PATH
    const own = join(root, 'tools', 'openclaw-native');
    mkdirSync(join(root, 'tools'));
    program(own);
    const empty = mkdtempSync(join(tmpdir(), 'indaba-ready-empty-'));
    try {
      const none = createReadinessProbe(root, { PATH: empty }, registry('openclaw'), { platform: 'linux' });
      expect(none.isRunnerRegistered('openclaw')).toBe(false);
      expect(none.isRunnerRegistered('openclaw', undefined, [own, 'acp'])).toBe(true);
      expect(none.isRunnerRegistered('openclaw', undefined, [join(root, 'tools', 'missing'), 'acp'])).toBe(
        false,
      );
      expect(none.isRunnerRegistered('openclaw', undefined, [])).toBe(false);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  it('applies INDABA_ACP_PASS_ENV to openclaw as it does to acp', () => {
    const probe = createReadinessProbe(root, { INDABA_ACP_PASS_ENV: 'GATEWAY_EXTRA' }, registry('openclaw'));
    expect(probe.envNamesOf('openclaw')).toEqual(['GATEWAY_EXTRA']);
  });

  it('names the variables a runner reads and never lists a value', () => {
    const env = {
      INDABA_ACP_PASS_ENV: 'GEMINI_API_KEY, HOME_*',
      INDABA_OPENAI_COMPAT_MY_LLM_KEY_ENV: 'MY_LLM_KEY',
      MY_LLM_KEY: 'sk-secret',
    };
    const probe = createReadinessProbe(root, env, registry());
    expect(probe.envNamesOf('openrouter')).toEqual(['OPENROUTER_API_KEY']);
    expect(probe.envNamesOf('acp')).toEqual(['GEMINI_API_KEY']);
    expect(probe.envNamesOf('my-llm')).toEqual(['MY_LLM_KEY']);
    expect(probe.envNamesOf('codex')).toEqual([]);
    expect(JSON.stringify(probe.envNamesOf('my-llm'))).not.toContain('sk-secret');
  });

  it('tells a git folder from a plain one', () => {
    expect(createReadinessProbe(root, {}, registry()).workspaceKind()).toBe('plain');
    mkdirSync(join(root, '.git'));
    expect(createReadinessProbe(root, {}, registry()).workspaceKind()).toBe('git');
  });
});

describe('review corrections', () => {
  it('a configured codex command replaces the default program, as the registry does', () => {
    program(join(bin, 'codex-x'));
    const probe = createReadinessProbe(
      root,
      { PATH: bin, INDABA_CODEX_CMD: 'codex-x exec {prompt}' },
      registry('codex'),
      { platform: 'linux' },
    );
    expect(probe.isRunnerRegistered('codex')).toBe(true);
  });

  it('a file without the execute bit is not a program on POSIX; a name that carries .exe is found on Windows', () => {
    if (process.platform !== 'win32') {
      writeFileSync(join(bin, 'plain'), '');
      chmodSync(join(bin, 'plain'), 0o644);
      expect(
        createReadinessProbe(root, { PATH: bin }, registry(), { platform: 'linux' }).hasExecutable('plain'),
      ).toBe(false);
    }
    writeFileSync(join(bin, 'git.exe'), '');
    const win = createReadinessProbe(root, { PATH: bin }, registry(), { platform: 'win32' });
    expect(win.hasExecutable('git.exe')).toBe(true);
    expect(win.hasExecutable('git')).toBe(true);
  });

  it('sees the git folder from a subfolder', () => {
    mkdirSync(join(root, '.git'));
    mkdirSync(join(root, 'sub'));
    expect(createReadinessProbe(join(root, 'sub'), {}, registry()).workspaceKind()).toBe('git');
  });
});
