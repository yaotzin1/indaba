import { createHash } from 'node:crypto';
import { createReadStream, type Stats } from 'node:fs';
import { lstat, readlink, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { WorkspaceError } from '@indaba/core';
import type { Git } from './git.js';

/** How much file content one fingerprint hashes. A file beyond it is compared by its size and times. */
const MAX_HASHED_BYTES = 256 * 1024 * 1024;

/** Indaba's own state in the working directory; never part of what a step changed. */
const RUNTIME_DIRECTORY = '.indaba';

/** The key of what is checked out. No path in a repository is empty. */
const CHECKED_OUT = '';

/** A repository can name a program for git to run while it only reads its state; these commands never run it. */
const QUIET = ['-c', 'core.fsmonitor=false'];

interface Content {
  readonly content: string;
  readonly size: number;
  /** `hash`: the content was read; `times`: only the size and times are compared. */
  readonly method: 'hash' | 'times' | 'none';
}

interface Item extends Content {
  /** The two letters of `git status`. */
  readonly state: string;
  /** Mode and object of the staged version, when something is staged. */
  readonly staged: string;
}

type Items = Map<string, Item>;

interface Repository {
  readonly root: string;
  /** The working directory within the repository: empty, or ending in `/`. */
  readonly prefix: string;
  /** Where git is started, always: another directory is named to it with `-C`. */
  readonly workdir: string;
}

/** What one reading pass does with a file: the first pass decides by the budget, a later one reads as the first did. */
interface Reading {
  readonly like?: ReadonlyMap<string, Item>;
  budget: number;
}

export interface ReadBaselineOptions {
  readonly maxHashedBytes?: number;
}

/** Whether the directory, or one above it, holds a `.git`. Asks the disk, so it needs no git program. */
export async function inRepository(directory: string): Promise<boolean> {
  let current: string;
  try {
    current = await realpath(directory);
  } catch {
    throw new WorkspaceError(`The directory ${directory} cannot be read.`);
  }
  for (;;) {
    if ((await statsOf(join(current, '.git')).catch(() => undefined)) !== undefined) {
      return true;
    }
    const parent = dirname(current);
    if (parent === current) {
      return false;
    }
    current = parent;
  }
}

/**
 * The working tree as it was before a step at `read` ran, so the step is judged by what changed during it and not by
 * what was there already (specs/quick-run, AC-15). It holds the commit and branch checked out, what is staged, and the
 * state and content of every path `git status` lists. Ignored files and `.indaba/` are unseen.
 */
export class ReadBaseline {
  /** What the last comparison found changed; a retry of the step is held to it. */
  private violated: ReadonlySet<string> = new Set();
  /** The tree as that comparison left it, which tells whether someone has changed a path since. */
  private after: ReadonlyMap<string, Item> = new Map();

  private constructor(
    private readonly git: Git,
    private readonly repository: Repository,
    private readonly items: Items,
    private readonly maxHashedBytes: number,
  ) {}

  /**
   * @internal `undefined` outside a git repository. Throws `WorkspaceError` when there is one and it cannot be read.
   */
  static async capture(
    git: Git,
    workdir: string,
    earlier?: ReadBaseline,
    options: ReadBaselineOptions = {},
  ): Promise<ReadBaseline | undefined> {
    if (!(await inRepository(workdir))) {
      return undefined;
    }
    return await readable(async () => {
      const ask = async (flag: string): Promise<string> =>
        (await git.run([...QUIET, 'rev-parse', flag], workdir)).replace(/\r?\n$/, '');
      const repository = {
        root: await realpath(await ask('--show-toplevel')),
        prefix: await ask('--show-prefix'),
        workdir,
      };
      const budget = options.maxHashedBytes ?? MAX_HASHED_BYTES;
      const baseline = new ReadBaseline(git, repository, await take(git, repository, { budget }), budget);
      if (
        earlier !== undefined &&
        earlier.violated.size > 0 &&
        earlier.repository.root === repository.root &&
        earlier.repository.prefix === repository.prefix
      ) {
        await baseline.hold(earlier);
      }
      return baseline;
    });
  }

  /** @internal The paths, from the working directory, that differ now. */
  async changes(): Promise<readonly string[]> {
    const keys = await readable(async () => {
      const found = await this.differing();
      this.after =
        found.size === 0 ? new Map() : await take(this.git, this.repository, { budget: this.maxHashedBytes });
      this.violated = found;
      return found;
    });
    const { prefix } = this.repository;
    const shown = [...keys].map((key) => {
      if (key === CHECKED_OUT) {
        return '(the commit or branch checked out)';
      }
      return key.startsWith(prefix) ? key.slice(prefix.length) : '(outside the working directory)';
    });
    return [...new Set(shown)].sort();
  }

  /**
   * @internal Runs a write of the engine's own and takes its result into the baseline, unless the file had already
   * changed before it. The write happens whatever the repository says; a later comparison reports what it cannot read.
   */
  async absorb(path: string, write: () => Promise<void>): Promise<void> {
    let before: ReadonlySet<string> | undefined;
    try {
      before = await this.differing();
    } catch {
      before = undefined;
    }
    await write();
    if (before === undefined) {
      return;
    }
    try {
      const key = relative(this.repository.root, await realpath(path))
        .split(sep)
        .join('/');
      if (before.has(key) || key.startsWith('../') || isAbsolute(key)) {
        return;
      }
      const now = await take(this.git, this.repository, { budget: this.maxHashedBytes }, key);
      const item = now.get(key);
      if (item === undefined) {
        this.items.delete(key);
      } else {
        this.items.set(key, item);
      }
    } catch {
      // the comparison after the step says what it cannot read
    }
  }

  /**
   * Keeps holding the step to what an earlier attempt changed, for each path that is still as that attempt left it. A
   * path changed again since, by an earlier step run again, by a person, or because the worktree is a new one, is judged
   * from what it is now.
   */
  private async hold(earlier: ReadBaseline): Promise<void> {
    const now = await take(this.git, this.repository, { like: earlier.after, budget: 0 });
    const held = new Set<string>();
    for (const key of earlier.violated) {
      if (!same(now.get(key), earlier.after.get(key))) {
        continue;
      }
      const was = earlier.items.get(key);
      if (was === undefined) {
        this.items.delete(key);
      } else {
        this.items.set(key, was);
      }
      held.add(key);
    }
    // so that an attempt that ends without a comparison still hands them on
    this.violated = held;
    this.after = earlier.after;
  }

  private async differing(): Promise<ReadonlySet<string>> {
    const now = await take(this.git, this.repository, { like: this.items, budget: 0 });
    const keys = new Set<string>();
    for (const key of new Set([...this.items.keys(), ...now.keys()])) {
      if (!same(this.items.get(key), now.get(key))) {
        keys.add(key);
      }
    }
    return keys;
  }
}

function same(a: Item | undefined, b: Item | undefined): boolean {
  if (a === undefined || b === undefined) {
    return a === b;
  }
  return a.state === b.state && a.staged === b.staged && a.content === b.content;
}

/** Reports anything that goes wrong while reading as one kind of error, which fails the step and not the run. */
async function readable<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof WorkspaceError) {
      throw error;
    }
    const code: unknown = error instanceof Error ? Reflect.get(error, 'code') : undefined;
    throw new WorkspaceError(
      `The working tree could not be read${typeof code === 'string' ? ` (${code})` : ''}.`,
    );
  }
}

/** One pass over the repository; with `only`, over that path and what is checked out. */
async function take(git: Git, repository: Repository, reading: Reading, only?: string): Promise<Items> {
  const { root } = repository;
  const paths = only === undefined ? [] : ['--', `:(literal)${only}`];
  const run = (args: readonly string[]): Promise<string> => gitIn(git, repository, root, args);
  const status = await run([
    'status',
    '--porcelain=v1',
    '-z',
    '--untracked-files=all',
    '--no-renames',
    ...paths,
  ]);
  const staged = stagedOf(
    await run(['diff', '--cached', '--raw', '-z', '--no-renames', '--abbrev=64', ...paths]),
  );

  const items: Items = new Map();
  const head = `${await optional(run(['symbolic-ref', '-q', 'HEAD']))} ${await optional(run(['rev-parse', '-q', '--verify', 'HEAD']))}`;
  items.set(CHECKED_OUT, { state: '', staged: '', content: head, size: 0, method: 'none' });

  const listed = status
    .split('\0')
    .filter((entry) => entry !== '')
    .map((entry) => ({ state: entry.slice(0, 2), path: entry.slice(3).replace(/\/$/, '') }))
    // by name, so that the same tree spends the hashing budget the same way
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  for (const { state, path } of listed) {
    if (isRuntime(repository, path)) {
      continue;
    }
    await add(git, repository, reading, items, path, state, staged.get(path) ?? '');
  }
  return items;
}

function gitIn(
  git: Git,
  repository: Repository,
  directory: string,
  args: readonly string[],
): Promise<string> {
  return git.run([...QUIET, '-C', directory, ...args], repository.workdir);
}

/** Adds a path, and for a nested repository or a submodule every file git lists in it. */
async function add(
  git: Git,
  repository: Repository,
  reading: Reading,
  items: Items,
  path: string,
  state: string,
  staged: string,
): Promise<void> {
  const full = join(repository.root, path);
  const was = reading.like?.get(path);
  const unread = (content: string): void => {
    items.set(path, { state, staged, content, size: 0, method: 'none' });
  };
  // A path the first pass did not see is a change whatever it holds, so nothing of it is read.
  if (reading.like !== undefined && was === undefined) {
    return unread('');
  }
  if (!(await withinProject(repository.root, dirname(full)))) {
    return unread('reached through a link that leads out of the project');
  }
  const stats = await statsOf(full);
  // git's answer is read as UTF-8: a name that is not cannot be found again, and a change to it would pass unseen
  if (stats === undefined && path.includes('\uFFFD')) {
    throw new WorkspaceError(`A file name is not valid UTF-8, so a change to it could not be seen: ${path}`);
  }
  if (stats === undefined || !stats.isDirectory()) {
    items.set(path, { state, staged, ...(await contentOf(full, stats, reading, was)) });
    return;
  }
  // A directory with no `.git` holds files that `git status` lists by themselves.
  if ((await statsOf(join(full, '.git'))) === undefined) {
    return unread('directory');
  }
  const nested = await nestedRepository(git, repository, full);
  unread(nested.content);
  for (const name of nested.files) {
    await add(git, repository, reading, items, `${path}/${name}`, state, '');
  }
}

/**
 * What a nested repository or a submodule has checked out and staged, and the files it holds that it does not ignore.
 * The commands used here only list: none compares content, so nothing the nested repository configures is run.
 */
async function nestedRepository(
  git: Git,
  repository: Repository,
  directory: string,
): Promise<{ readonly content: string; readonly files: readonly string[] }> {
  const ask = (args: readonly string[]): Promise<string> => gitIn(git, repository, directory, args);
  let staged: string;
  let listed: string;
  try {
    staged = await ask(['ls-files', '--stage', '-z']);
    listed = await ask(['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return { content: 'a repository that cannot be read', files: [] };
    }
    throw error;
  }
  const branch = await optional(ask(['symbolic-ref', '-q', 'HEAD']));
  const commit = await optional(ask(['rev-parse', '-q', '--verify', 'HEAD']));
  const files = listed
    .split('\0')
    .map((name) => name.replace(/\/$/, ''))
    .filter((name) => name !== '' && name !== '.');
  return {
    content: `repository ${branch} ${commit} ${createHash('sha256').update(staged).digest('hex')}`,
    files: [...new Set(files)].sort(),
  };
}

/** Whether a directory, with every link in it resolved, is still in the repository. One that is gone holds nothing. */
async function withinProject(root: string, directory: string): Promise<boolean> {
  let real: string;
  try {
    real = await realpath(directory);
  } catch {
    return true;
  }
  const from = relative(root, real);
  return from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from);
}

/** The content of a file or a link. A link is never followed. */
async function contentOf(
  path: string,
  stats: Stats | undefined,
  reading: Reading,
  was: Item | undefined,
): Promise<Content> {
  if (stats === undefined) {
    return { content: 'absent', size: 0, method: 'none' };
  }
  const { size } = stats;
  if (stats.isSymbolicLink()) {
    return { content: `link ${await optional(readlink(path))}`, size, method: 'none' };
  }
  const mode = stats.mode & 0o777;
  const times: Content = {
    content: `${mode} ${size} ${stats.mtimeMs} ${stats.ctimeMs}`,
    size,
    method: 'times',
  };
  if (!stats.isFile()) {
    return times;
  }
  const hashed = was === undefined ? size <= reading.budget : was.method === 'hash';
  if (!hashed) {
    return times;
  }
  if (was !== undefined && was.size !== size) {
    return { content: 'another size', size, method: 'hash' };
  }
  reading.budget -= was === undefined ? size : 0;
  try {
    const hash = createHash('sha256');
    if (size > 0) {
      for await (const chunk of createReadStream(path, { end: size - 1 })) {
        hash.update(chunk as Buffer);
      }
    }
    return { content: `${mode} ${size} ${hash.digest('hex')}`, size, method: 'hash' };
  } catch {
    return times;
  }
}

function isRuntime({ prefix }: Repository, path: string): boolean {
  const own = `${prefix}${RUNTIME_DIRECTORY}`;
  return path === own || path.startsWith(`${own}/`);
}

/** `git diff --cached --raw -z`: `:<mode> <mode> <object> <object> <letter>`, then the path. */
function stagedOf(raw: string): ReadonlyMap<string, string> {
  const entries = raw.split('\0');
  const found = new Map<string, string>();
  for (let i = 0; i + 1 < entries.length; i += 2) {
    found.set(entries[i + 1] ?? '', entries[i] ?? '');
  }
  return found;
}

/** The answer of a question that has none in some repositories (a detached head, no commit yet). */
async function optional(answer: Promise<string>): Promise<string> {
  try {
    return (await answer).trim();
  } catch {
    return '';
  }
}

/** `undefined` for a path that is not there. Any other failure is not an answer. */
async function statsOf(path: string): Promise<Stats | undefined> {
  try {
    return await lstat(path);
  } catch (error) {
    const code: unknown = error instanceof Error ? Reflect.get(error, 'code') : undefined;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return undefined;
    }
    throw error;
  }
}
