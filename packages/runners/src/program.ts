import { accessSync, constants, lstatSync, statSync } from 'node:fs';
import { extname, isAbsolute, join, sep, win32 } from 'node:path';

type Environment = Readonly<Record<string, string | undefined>>;

/**
 * The file to start for a program name. A name written with a directory is used as written. A bare name is looked for in
 * the directories `PATH` names in full and nowhere else: handed to the system as it is, it could be taken from the folder
 * the program starts in, which holds the project's own files. `undefined` means `PATH` does not hold it, and the caller
 * must not start the bare name. `fallback` gives the `PATH` of an environment that has none.
 *
 * The engine package has the same function: neither package may import the other, and the core imports no `node:`.
 */
export function resolveProgram(
  name: string,
  env: Environment,
  fallback: Environment,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const windows = platform === 'win32';
  const written = windows ? /[\\/:]/ : /\//;
  // An empty name and one with a NUL are left for the start itself to refuse.
  if (name === '' || name.includes('\0') || written.test(name) || isAbsolute(name)) {
    return name;
  }
  // The command interpreter is part of Windows, so `PATH` has no say in which one it is.
  if (windows && name.toLowerCase() === 'cmd.exe') {
    return windowsSystemProgram(name, fallback);
  }
  const list = pathOf(env, windows) ?? pathOf(fallback, windows) ?? '';
  const entries = windows
    ? (list.match(/(?:"[^"]*"?|[^;"])+/g) ?? []).map((entry) => entry.replaceAll('"', ''))
    : list.split(':');
  for (const directory of entries.filter(isFullPath)) {
    const found = candidates(name, windows)
      .map((file) => join(directory, file))
      .find((file) => isProgram(file, windows));
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

/** A program that ships with Windows, by its full path, so that no search for it takes place. */
export function windowsSystemProgram(name: string, env: Environment = process.env): string {
  const root = env.SystemRoot;
  const base = root !== undefined && win32.isAbsolute(root) ? root : 'C:\\Windows';
  return win32.join(base, 'System32', name);
}

/** On Windows the name of a variable has no case; of several spellings Node gives a child the first in sort order. */
function pathOf(env: Environment, windows: boolean): string | undefined {
  if (!windows) {
    return env.PATH;
  }
  const [key] = Object.keys(env)
    .filter((candidate) => candidate.toUpperCase() === 'PATH')
    .sort();
  return key === undefined ? undefined : env[key];
}

/**
 * Whether a `PATH` entry means the same wherever the program starts: absolute, and on a Windows disk with its drive or
 * server named, because `\tools` is a folder on whichever drive the program starts on.
 */
function isFullPath(entry: string): boolean {
  return isAbsolute(entry) && !(sep === '\\' && /^[\\/](?![\\/])/.test(entry));
}

/** Windows starts a `.com` or an `.exe`. A batch file needs a command interpreter, so none is looked for. */
function candidates(name: string, windows: boolean): readonly string[] {
  if (!windows) {
    return [name];
  }
  const added = [`${name}.com`, `${name}.exe`];
  return extname(name) === '' ? added : [name, ...added];
}

function isProgram(file: string, windows: boolean): boolean {
  try {
    if (!statSync(file).isFile()) {
      return false;
    }
    if (!windows) {
      accessSync(file, constants.X_OK);
    }
    return true;
  } catch (error) {
    // An app alias of Windows can be started but not read: `stat` is refused, and `lstat` sees a link.
    return windows && !isMissing(error) && isLink(file);
  }
}

function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

function isLink(file: string): boolean {
  try {
    return lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
}
