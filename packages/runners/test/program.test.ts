import { chmodSync, lstatSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { RunnerUnavailableError } from '@indaba/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NodeProcessSpawner,
  NodeStreamingProcessSpawner,
  type ProcessSpec,
  type PtyModule,
} from '../src/index.js';
import { resolveProgram, windowsSystemProgram } from '../src/program.js';
import { TMP } from './support.js';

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
const NODE_DIR = dirname(process.execPath);

afterEach(() => {
  vi.unstubAllEnvs();
});

function directory(): string {
  return mkdtempSync(join(TMP, 'dir-'));
}

/** A directory holding the named files, each executable where the system has such a bit. */
function directoryWith(...names: string[]): string {
  const dir = directory();
  for (const name of names) {
    writeFileSync(join(dir, name), '#!/bin/sh\necho stand-in\n');
    chmodSync(join(dir, name), 0o755);
  }
  return dir;
}

/** A working directory holding a stand-in for `node`, with a PATH that names that directory first, as `.`. */
function folderWithItsOwnNode(): { readonly cwd: string; readonly env: Record<string, string> } {
  // Windows searches the starting directory unless this variable is set; some shells set it.
  vi.stubEnv('NoDefaultCurrentDirectoryInExePath', undefined);
  const cwd = directoryWith(windows ? 'node.exe' : 'node');
  return { cwd, env: { PATH: ['.', NODE_DIR].join(delimiter) } };
}

const PRINT = ['node', '-e', 'process.stdout.write("installed")'];

function spec(command: readonly string[], overrides: Partial<ProcessSpec> = {}): ProcessSpec {
  return {
    command,
    cwd: TMP,
    env: {},
    inheritEnv: false,
    usePty: false,
    timeoutSeconds: 60,
    onData: () => undefined,
    ...overrides,
  };
}

describe('a program is taken from PATH', () => {
  it('not from the folder it starts in, on plain pipes', async () => {
    const { cwd, env } = folderWithItsOwnNode();
    const out: string[] = [];

    const outcome = await new NodeProcessSpawner().run(
      spec(PRINT, { cwd, env, onData: (_stream, chunk) => out.push(chunk) }),
    );

    expect(outcome.exitCode).toBe(0);
    expect(out.join('')).toBe('installed');
  });

  it('not from the folder it starts in, for a protocol agent', async () => {
    const { cwd, env } = folderWithItsOwnNode();

    const session = await new NodeStreamingProcessSpawner().start({ command: PRINT, cwd, env });
    const lines: string[] = [];
    for await (const line of session.lines) {
      lines.push(line);
    }
    await session.kill();

    expect(lines).toEqual(['installed']);
  });

  it('by its full path, in a pseudo-terminal', async () => {
    const started: string[] = [];
    const module: PtyModule = {
      spawn: (file) => {
        started.push(file);
        return {
          pid: 0,
          onData: () => undefined,
          onExit: (listener) => queueMicrotask(() => listener({ exitCode: 0 })),
          kill: () => undefined,
        };
      },
    };
    const name = windows ? 'agent.exe' : 'agent';
    const dir = directoryWith(name);

    await new NodeProcessSpawner({ loadPty: async () => module }).run(
      spec(['agent'], { cwd: directory(), usePty: true, env: { PATH: dir } }),
    );

    expect(started).toEqual([join(dir, name)]);
  });

  it('and one that PATH does not hold is not started at all', async () => {
    const cwd = directoryWith('indaba-stand-in', 'indaba-stand-in.exe');
    const started: string[] = [];
    const module: PtyModule = {
      spawn: (file) => {
        started.push(file);
        throw new Error('not to be reached');
      },
    };
    const request = { cwd, env: { PATH: ['.', directory()].join(delimiter) } };

    const piped = new NodeProcessSpawner({ loadPty: async () => module }).run(
      spec(['indaba-stand-in'], { ...request, usePty: true }),
    );
    await expect(piped).rejects.toBeInstanceOf(RunnerUnavailableError);
    await expect(piped).rejects.toThrow('Cannot start "indaba-stand-in": ENOENT.');
    const streaming = new NodeStreamingProcessSpawner().start({ command: ['indaba-stand-in'], ...request });
    await expect(streaming).rejects.toThrow('Cannot start "indaba-stand-in": ENOENT.');
    expect(started).toEqual([]);
  });
});

describe('the command interpreter', () => {
  it('is the one Windows ships, whatever PATH holds', () => {
    const dir = directoryWith('cmd.exe');

    expect(resolveProgram('cmd.exe', { PATH: dir }, { SystemRoot: 'D:\\Win' }, 'win32')).toBe(
      'D:\\Win\\System32\\cmd.exe',
    );
  });
});

describe('windowsSystemProgram', () => {
  it('names a program of Windows by its full path', () => {
    expect(windowsSystemProgram('taskkill.exe', { SystemRoot: 'D:\\Win' })).toBe(
      'D:\\Win\\System32\\taskkill.exe',
    );
  });

  it('does not follow a root that is missing or relative', () => {
    for (const env of [{}, { SystemRoot: 'Win' }, { SystemRoot: '' }]) {
      expect(windowsSystemProgram('taskkill.exe', env)).toBe('C:\\Windows\\System32\\taskkill.exe');
    }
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

  it('answers nothing for a name PATH does not hold', () => {
    expect(resolveProgram('tool', { PATH: directory() }, none)).toBeUndefined();
    expect(resolveProgram('tool', none, none)).toBeUndefined();
  });

  it('takes the first directory that holds it', () => {
    const name = windows ? 'tool.exe' : 'tool';
    const first = directoryWith(name);
    const path = [directory(), first, directoryWith(name)].join(delimiter);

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

  it("uses the second environment's PATH only when the first has none", () => {
    const name = windows ? 'tool.exe' : 'tool';
    const dir = directoryWith(name);

    expect(resolveProgram('tool', none, { PATH: dir })).toBe(join(dir, name));
    expect(resolveProgram('tool', { PATH: '' }, { PATH: dir })).toBeUndefined();
  });

  it('passes over a directory of that name', () => {
    const name = windows ? 'tool.exe' : 'tool';
    const holder = directory();
    mkdirSync(join(holder, name));
    const dir = directoryWith(name);

    expect(resolveProgram('tool', { PATH: [holder, dir].join(delimiter) }, none)).toBe(join(dir, name));
  });

  it.skipIf(windows)('passes over a file that may not be executed', () => {
    const holder = directoryWith('tool');
    chmodSync(join(holder, 'tool'), 0o644);

    expect(resolveProgram('tool', { PATH: holder }, none, 'linux')).toBeUndefined();
  });

  // The next ones read the Windows rules on files of this system, whose own paths must survive a split at `;`.
  describe('on Windows', () => {
    const find = (name: string, path: string, key = 'PATH') =>
      resolveProgram(name, { [key]: path }, none, 'win32');

    it('adds .com, then .exe, and never a batch extension', () => {
      const both = directoryWith('tool.exe', 'tool.com');
      const batch = directoryWith('tool.cmd', 'tool.bat', 'tool');

      expect(find('tool', both)).toBe(join(both, 'tool.com'));
      expect(find('tool', batch)).toBeUndefined();
    });

    it('takes a name with an extension as written before adding one', () => {
      const dir = directoryWith('tool.exe', 'v1.2.exe');

      expect(find('tool.exe', dir)).toBe(join(dir, 'tool.exe'));
      expect(find('v1.2', dir)).toBe(join(dir, 'v1.2.exe'));
    });

    it('reads PATH under any spelling, and entries in quotes', () => {
      const dir = directoryWith('tool.exe');

      expect(find('tool', `"${dir}";`, 'Path')).toBe(join(dir, 'tool.exe'));
    });

    it('takes of several spellings the one the program is given: the first in sort order', () => {
      const dir = directoryWith('tool.exe');
      const other = directoryWith();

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
