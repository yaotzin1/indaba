import { accessSync, constants, existsSync, lstatSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep, win32 } from 'node:path';

type Environment = Readonly<Record<string, string | undefined>>;

const SYSTEM_PATH = '/usr/bin:/bin';

/**
 * The file to start for a program name. A name written with a directory is used as written. A bare name is looked for in
 * the directories `PATH` names in full, outside the project, and nowhere else: handed to the system as it is, it could be taken from the folder
 * the program starts in, which holds the project's own files. `undefined` means `PATH` does not hold it, and the caller
 * must not start the bare name. `fallback` gives the `PATH` of an environment that has none, `startsIn` the folder the
 * program starts in, whose project is passed over.
 *
 * The engine package has the same function: neither package may import the other, and the core imports no `node:`.
 */
export function resolveProgram(
  name: string,
  env: Environment,
  fallback: Environment,
  platform: NodeJS.Platform = process.platform,
  startsIn?: string,
  home: string = homedir(),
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
  const outside = outsideProject(startsIn, home);
  for (const directory of searchedFolders(list, windows)) {
    const found = candidates(name, windows)
      .map((file) => join(directory, file))
      .find((file) => isProgram(file, windows));
    // Asked only of a folder that holds the program: it reads the disk, and a `PATH` is long.
    if (found !== undefined && outside(directory)) {
      return found;
    }
  }
  return undefined;
}

/** The folders of a `PATH` a program is looked for in: those written in full. */
export function searchedFolders(list: string, windows: boolean): readonly string[] {
  return entriesOf(list, windows)
    .map((entry) => unquoted(entry, windows))
    .filter(isFullPath);
}

/** `env` with the project's folders taken out of its `PATH`, for a program that is to find nothing of the project there. */
export function withoutProjectPath(
  env: Readonly<Record<string, string>>,
  startsIn: string,
  fallback: Environment,
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
): Record<string, string> {
  const windows = platform === 'win32';
  const list = pathOf(env, windows) ?? pathOf(fallback, windows) ?? '';
  return withPath(env, list, windows, outsideProject(startsIn, home));
}

/**
 * `env` as an agent is to have it. Its `PATH` loses the entries that mean another folder wherever a program starts (empty
 * and relative ones) and the project's `node_modules/.bin`, which `npm` adds by itself: an agent that is a script looks
 * its interpreter up there. Folders of the project that a person added stay, for the agent's own commands. An
 * environment with no `PATH` is returned as it is, except on Windows, where a child given none receives the host's:
 * there the one of `fallback` is narrowed.
 */
export function withoutProjectBins<Value extends string | undefined>(
  env: Readonly<Record<string, Value>>,
  startsIn: string,
  fallback: Environment,
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
): Record<string, Value | string> {
  const windows = platform === 'win32';
  const list = pathOf(env, windows) ?? (windows ? pathOf(fallback, windows) : undefined);
  if (list === undefined) {
    return { ...env };
  }
  const outside = outsideProject(startsIn, home);
  return withPath(env, list, windows, (folder) => !isPackageBin(folder) || outside(folder));
}

/** `env` with a `PATH` of the entries of `list` that are written in full and that `keep` accepts. */
function withPath<Value extends string | undefined>(
  env: Readonly<Record<string, Value>>,
  list: string,
  windows: boolean,
  keep: (folder: string) => boolean,
): Record<string, Value | string> {
  const kept = entriesOf(list, windows)
    .filter((entry) => {
      const folder = unquoted(entry, windows);
      return isFullPath(folder) && keep(folder);
    })
    .join(windows ? ';' : ':');
  const others = Object.entries(env).filter(([key]) => (windows ? key.toUpperCase() : key) !== 'PATH');
  // Outside Windows an empty `PATH` means the current folder, so the system's own folders stand for "nothing left".
  const path = kept === '' && !windows ? SYSTEM_PATH : kept;
  return { ...Object.fromEntries(others), PATH: path };
}

/** Whether a folder is where a package manager links the programs of installed packages, under either spelling. */
function isPackageBin(folder: string): boolean {
  return [folder, realOf(folder)].some(
    (path) =>
      basename(path).toLowerCase() === '.bin' && basename(dirname(path)).toLowerCase() === 'node_modules',
  );
}

/** A program that ships with Windows, by its full path, so that no search for it takes place. */
export function windowsSystemProgram(name: string, env: Environment = process.env): string {
  const root = env.SystemRoot;
  const base = root !== undefined && win32.isAbsolute(root) ? root : 'C:\\Windows';
  return win32.join(base, 'System32', name);
}

/**
 * The folder whose content is the project's, for a program that starts in `startsIn`: the outermost repository around it,
 * for a task worktree that of the project that holds it, and with no repository the folder itself. `undefined` for the
 * home folder, for what contains it and for a whole drive: what a person installs for themselves lives there.
 */
export function projectFolder(startsIn: string, home: string): string | undefined {
  // Followed through links, so that one folder reached by two spellings is one folder.
  const [start = ''] = realOf(resolve(startsIn)).split(`${sep}.indaba${sep}worktrees${sep}`);
  const person = realOf(resolve(home));
  if (dirname(start) === start || liesIn(start, person)) {
    return undefined;
  }
  let repository = start;
  // A repository inside another, such as a submodule, is part of the outer one's project.
  for (let folder = start; !liesIn(folder, person) && dirname(folder) !== folder; folder = dirname(folder)) {
    if (existsSync(join(folder, '.git'))) {
      repository = folder;
    }
  }
  return repository;
}

/** Whether a folder is no part of the project of a program that starts in `startsIn`. With no start, none is. */
export function outsideProject(startsIn: string | undefined, home: string): (folder: string) => boolean {
  const project = startsIn === undefined ? undefined : projectFolder(startsIn, home);
  if (project === undefined) {
    return () => true;
  }
  // Neither what lies in the project, nor what is written through it and leads elsewhere.
  return (folder) => !liesIn(project, realOf(folder)) && !leadsThrough(project, folder);
}

/** Whether the path, or one of the folders above it, is `folder` under some spelling. */
function leadsThrough(folder: string, path: string): boolean {
  for (let part = path; ; part = dirname(part)) {
    if (relative(folder, realOf(part)) === '') {
      return true;
    }
    if (dirname(part) === part) {
      return false;
    }
  }
}

function liesIn(folder: string, path: string): boolean {
  const rest = relative(folder, path);
  return rest === '' || (rest !== '..' && !rest.startsWith(`..${sep}`) && !isAbsolute(rest));
}

function realOf(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

/** The entries of a `PATH`, each as written. */
function entriesOf(list: string, windows: boolean): readonly string[] {
  return windows ? (list.match(/(?:"[^"]*"?|[^;"])+/g) ?? []) : list.split(':');
}

function unquoted(entry: string, windows: boolean): string {
  return windows ? entry.replaceAll('"', '') : entry;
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
