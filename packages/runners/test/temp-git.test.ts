import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { RunnerUnavailableError } from '@indaba/core';
import { afterEach, describe, expect, it } from 'vitest';
import { withConfinedTemp } from '../src/env.js';

const run = promisify(execFile);
/** Without the variables a hook exports: with `GIT_DIR` set, git would work on the real repository. */
const CLEAN_ENV = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)));

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await run('git', args, { cwd, env: { ...CLEAN_ENV, LC_ALL: 'C' } });
  return stdout.trim();
}

/** How git words its refusal at the barrier depends on its version. */
const REFUSED = /not a git repository|gitfile does not point to a valid repository/;

const dirs: string[] = [];

afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

/** A working directory that is a real git repository, as a project is. */
async function repository(): Promise<string> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'indaba-temp-git-')));
  dirs.push(dir);
  await git(dir, 'init', '--quiet');
  return dir;
}

async function topLevel(cwd: string): Promise<string> {
  return realpath(await git(cwd, 'rev-parse', '--show-toplevel'));
}

describe('git under the confined temporary directory', () => {
  it('does not find the surrounding repository', async () => {
    const dir = await repository();
    await withConfinedTemp(dir, async (tempDir) => {
      const nested = join(tempDir, 'a', 'b');
      await mkdir(nested, { recursive: true });
      for (const cwd of [tempDir, nested]) {
        await expect(git(cwd, 'rev-parse', '--show-toplevel')).rejects.toThrow(REFUSED);
      }
    });
    expect(await topLevel(dir)).toBe(await realpath(dir));
  });

  it('leaves a repository created deeper inside working', async () => {
    const dir = await repository();
    await withConfinedTemp(dir, async (tempDir) => {
      const inner = join(tempDir, 'inner');
      await mkdir(inner);
      await git(inner, 'init', '--quiet');
      await writeFile(join(inner, 'file'), 'x');
      await git(inner, 'add', 'file');
      expect(await topLevel(inner)).toBe(await realpath(inner));
      expect(await git(inner, 'ls-files')).toBe('file');
    });
  });

  it('does not stop the surrounding repository from staging its files during a call', async () => {
    const dir = await repository();
    await writeFile(join(dir, 'kept'), 'x');
    await withConfinedTemp(dir, async () => {
      await git(dir, 'add', '-A');
      expect(await git(dir, 'ls-files')).toBe('kept');
    });
  });

  it('keeps the barrier for calls that overlap', async () => {
    const dir = await repository();
    await withConfinedTemp(dir, async (tempDir) => {
      await withConfinedTemp(dir, async () => undefined);
      await expect(git(tempDir, 'rev-parse', '--git-dir')).rejects.toThrow(REFUSED);
    });
  });

  it('refuses a folder or a linked folder planted where the file goes', async () => {
    const dir = await repository();
    const target = join(dir, 'target');
    await mkdir(target);
    await withConfinedTemp(dir, async (tempDir) => {
      const barrier = join(tempDir, '.git');
      for (const plant of [() => mkdir(barrier), () => symlink(target, barrier, 'junction')]) {
        await rm(barrier, { recursive: true, force: true });
        await plant();
        await expect(withConfinedTemp(dir, async () => undefined)).rejects.toBeInstanceOf(
          RunnerUnavailableError,
        );
      }
    });
  });

  // Windows lets only some accounts link to a file.
  it.skipIf(process.platform === 'win32')('never writes through a planted link', async () => {
    const dir = await repository();
    const target = join(dir, 'target');
    await writeFile(target, 'untouched');
    await withConfinedTemp(dir, async (tempDir) => {
      const barrier = join(tempDir, '.git');
      await rm(barrier);
      await symlink(target, barrier);
      await expect(withConfinedTemp(dir, async () => undefined)).rejects.toBeInstanceOf(
        RunnerUnavailableError,
      );
    });
    expect(await readFile(target, 'utf8')).toBe('untouched');
  });
});
