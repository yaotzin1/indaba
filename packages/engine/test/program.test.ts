import { lstatSync } from 'node:fs';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Git } from '../src/index.js';
import { resolveProgram } from '../src/workspace/program.js';
import { makeGitRepo, makeTempDir } from './support.js';

const windows = process.platform === 'win32';
/** Where a desktop Windows keeps its app aliases; `winget` is one of them there. */
const apps = join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WindowsApps');
const aliasThere = windows && isThere(join(apps, 'winget.exe'));

function isThere(file: string): boolean {
  try {
    return lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A directory holding the named files, each executable where the system has such a bit. */
async function directoryWith(...names: string[]): Promise<string> {
  const dir = await makeTempDir();
  for (const name of names) {
    await writeFile(join(dir, name), '#!/bin/sh\necho stand-in\n');
    await chmod(join(dir, name), 0o755);
  }
  return dir;
}

describe('git is taken from PATH', () => {
  it('is not taken from the directory it starts in', async () => {
    // Windows searches the starting directory unless this variable is set; some shells set it.
    vi.stubEnv('NoDefaultCurrentDirectoryInExePath', undefined);
    const repo = await makeGitRepo();
    const file = join(repo, windows ? 'git.exe' : 'git');
    await writeFile(file, '#!/bin/sh\necho stand-in\n');
    await chmod(file, 0o755);
    const path = Object.entries(process.env).find(([key]) => key.toUpperCase() === 'PATH')?.[1] ?? '';

    const out = await new Git({ env: { ...process.env, PATH: `.${delimiter}${path}`, Path: undefined } }).run(
      ['--version'],
      repo,
    );

    expect(out).toContain('git version');
  });

  it('is not taken from a PATH entry inside the project', async () => {
    const repo = await makeGitRepo();
    const inside = join(repo, 'tools');
    await mkdir(inside);
    const file = join(inside, windows ? 'git.exe' : 'git');
    await writeFile(file, '#!/bin/sh\necho stand-in\n');
    await chmod(file, 0o755);
    const path = Object.entries(process.env).find(([key]) => key.toUpperCase() === 'PATH')?.[1] ?? '';
    const env = { ...process.env, PATH: `${inside}${delimiter}${path}`, Path: undefined };

    const out = await new Git({ env }).run(['--version'], join(repo, 'src'));

    expect(out).toContain('git version');
  });

  it('says it cannot be found when PATH holds none', async () => {
    const repo = await makeGitRepo();
    const empty = await makeTempDir();

    await expect(new Git({ env: { PATH: empty } }).run(['--version'], repo)).rejects.toThrow(
      'spawn git ENOENT',
    );
  });
});

describe('resolveProgram', () => {
  const none = {};

  it('keeps a name written with a directory', () => {
    expect(resolveProgram('./tool', none, none)).toBe('./tool');
    expect(resolveProgram('/opt/tool', none, none)).toBe('/opt/tool');
    expect(resolveProgram('C:\\tools\\tool.exe', none, none, 'win32')).toBe('C:\\tools\\tool.exe');
    expect(resolveProgram('tools\\tool', none, none, 'win32')).toBe('tools\\tool');
    expect(resolveProgram('C:tool', none, none, 'win32')).toBe('C:tool');
  });

  it('leaves an empty name, or one with a NUL, for the start to refuse', () => {
    expect(resolveProgram('', none, none)).toBe('');
    expect(resolveProgram('to\0ol', none, none)).toBe('to\0ol');
  });

  it('answers nothing for a name PATH does not hold', async () => {
    const dir = await directoryWith();

    expect(resolveProgram('tool', { PATH: dir }, none)).toBeUndefined();
    expect(resolveProgram('tool', none, none)).toBeUndefined();
  });

  it('takes the first directory that holds it', async () => {
    const name = windows ? 'tool.exe' : 'tool';
    const first = await directoryWith(name);
    const second = await directoryWith(name);

    const path = [await directoryWith(), first, second].join(delimiter);

    expect(resolveProgram('tool', { PATH: path }, none)).toBe(join(first, name));
  });

  it('looks in no relative entry', () => {
    // `node_modules/.bin` holds `biome`, relative to the repository the tests run in. Read as another system reads it,
    // so that the name is that of the file.
    expect(resolveProgram('biome', { PATH: 'node_modules/.bin' }, none, 'linux')).toBeUndefined();
  });

  it.runIf(windows)('looks in no entry that leaves the drive out', () => {
    const rooted = join(process.cwd(), 'node_modules', '.bin').slice(2);

    expect(resolveProgram('biome', { PATH: rooted }, none, 'linux')).toBeUndefined();
  });

  it("uses the second environment's PATH only when the first has none", async () => {
    const name = windows ? 'tool.exe' : 'tool';
    const dir = await directoryWith(name);

    expect(resolveProgram('tool', none, { PATH: dir })).toBe(join(dir, name));
    expect(resolveProgram('tool', { PATH: '' }, { PATH: dir })).toBeUndefined();
  });

  it('passes over a directory of that name', async () => {
    const name = windows ? 'tool.exe' : 'tool';
    const holder = await makeTempDir();
    await mkdir(join(holder, name));
    const dir = await directoryWith(name);

    expect(resolveProgram('tool', { PATH: [holder, dir].join(delimiter) }, none)).toBe(join(dir, name));
  });

  it.skipIf(windows)('passes over a file that may not be executed', async () => {
    const holder = await directoryWith('tool');
    await chmod(join(holder, 'tool'), 0o644);

    expect(resolveProgram('tool', { PATH: holder }, none, 'linux')).toBeUndefined();
  });

  // The next ones read the Windows rules on files of this system, whose own paths must survive a split at `;`.
  describe('on Windows', () => {
    const find = (name: string, path: string, key = 'PATH') =>
      resolveProgram(name, { [key]: path }, none, 'win32');

    it('adds .com, then .exe, and never a batch extension', async () => {
      const both = await directoryWith('tool.exe', 'tool.com');
      const batch = await directoryWith('tool.cmd', 'tool.bat', 'tool');

      expect(find('tool', both)).toBe(join(both, 'tool.com'));
      expect(find('tool', batch)).toBeUndefined();
    });

    it('takes a name with an extension as written before adding one', async () => {
      const dir = await directoryWith('tool.exe', 'v1.2.exe');

      expect(find('tool.exe', dir)).toBe(join(dir, 'tool.exe'));
      expect(find('v1.2', dir)).toBe(join(dir, 'v1.2.exe'));
    });

    it('reads PATH under any spelling, and entries in quotes', async () => {
      const dir = await directoryWith('tool.exe');

      expect(find('tool', `"${dir}";`, 'Path')).toBe(join(dir, 'tool.exe'));
    });

    it('takes of several spellings the one the program is given: the first in sort order', async () => {
      const dir = await directoryWith('tool.exe');
      const other = await directoryWith();

      for (const env of [
        { PATH: dir, Path: other },
        { path: other, Path: dir },
      ]) {
        expect(resolveProgram('tool', env, none, 'win32')).toBe(join(dir, 'tool.exe'));
      }
    });

    it.runIf(aliasThere)('finds an app alias, which Windows lets nobody read', () => {
      expect(resolveProgram('winget', { PATH: apps }, none)).toBe(join(apps, 'winget.exe'));
    });
  });
});
