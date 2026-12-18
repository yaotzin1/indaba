import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { WorkCommit, WorkHistory, WorkTag } from '@indaba/core';
import { Git } from '../workspace/git.js';
import {
  type ReadWorkOptions,
  readWorkHistory,
  readWorkTags,
  runSafely,
  WORK_COMMIT_LIMIT,
  type WorkRepository,
} from './history.js';

/** Raised whenever what is read from git, or how, changes: an older cache is then read again. */
const CACHE_VERSION = 2;
const CACHE_PATH = '.indaba/graph/history.json';

export interface CachedHistory {
  readonly history: WorkHistory;
  /** False when the folder cannot hold a cache safely; the history was still read. */
  readonly cacheable: boolean;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);

function isCommit(value: unknown): value is WorkCommit {
  return (
    isObject(value) &&
    isText(value.id) &&
    typeof value.time === 'number' &&
    isText(value.subject) &&
    isObject(value.trailers) &&
    Object.values(value.trailers).every(isTexts) &&
    isTexts(value.parents) &&
    Array.isArray(value.files) &&
    value.files.every(
      (file) =>
        isObject(file) &&
        isText(file.path) &&
        (file.from === undefined || isText(file.from)) &&
        (file.changed === undefined || typeof file.changed === 'number') &&
        (file.blob === null || isText(file.blob)),
    )
  );
}

const isTag = (value: unknown): value is WorkTag =>
  isObject(value) && isText(value.name) && isText(value.commit);

function asHistory(value: unknown): WorkHistory | undefined {
  if (!isObject(value) || !Array.isArray(value.commits) || !value.commits.every(isCommit)) {
    return undefined;
  }
  const { head, shallow, stoppedAt, commits, tags } = value;
  if (
    !(head === null || isText(head)) ||
    typeof shallow !== 'boolean' ||
    !(stoppedAt === null || isText(stoppedAt)) ||
    !(Array.isArray(tags) && tags.every(isTag))
  ) {
    return undefined;
  }
  return { head, commits, shallow, stoppedAt, tags };
}

/** A folder that is real or not there yet. A link could point anywhere, so nothing is read or written through it. */
async function plainFolder(path: string): Promise<boolean> {
  const found = await lstat(path).catch(() => undefined);
  return found === undefined || found.isDirectory();
}

/** Everything that changes what `git log` returns, without the log itself. */
async function cacheKey(repository: WorkRepository, limit: number, git: Git): Promise<string> {
  const optional = (args: readonly string[]) => runSafely(git, args, repository.root).catch(() => '');
  const shallowFile = (await optional(['rev-parse', '--git-path', 'shallow'])).trim();
  const shallow = await readFile(join(repository.root, shallowFile), 'utf8').catch(() => '');
  const replaced = await optional(['for-each-ref', '--format=%(refname) %(objectname)', 'refs/replace']);
  const tags = await readWorkTags(repository, git);
  return JSON.stringify([CACHE_VERSION, repository.head, limit, shallow, replaced, tags]);
}

/** The history, from `.indaba/graph/` when nothing that shapes it has changed. */
export async function cachedWorkHistory(
  repository: WorkRepository,
  options: ReadWorkOptions = {},
  git: Git = new Git(),
): Promise<CachedHistory> {
  const limit = options.limit ?? WORK_COMMIT_LIMIT;
  const folder = join(repository.root, '.indaba', 'graph');
  const file = join(repository.root, CACHE_PATH);
  const safe = (await plainFolder(join(repository.root, '.indaba'))) && (await plainFolder(folder));
  // A cache that git tracks came with the repository and is not Indaba's own.
  const tracked = safe
    ? (await runSafely(git, ['ls-files', '--', '.indaba/graph'], repository.root).catch(() => '')).trim() !==
      ''
    : false;
  if (!safe || tracked) {
    return { history: await readWorkHistory(repository, options, git), cacheable: false };
  }
  const key = await cacheKey(repository, limit, git);
  const found = await lstat(file).catch(() => undefined);
  if (found?.isFile() === true) {
    try {
      const stored: unknown = JSON.parse(await readFile(file, 'utf8'));
      const history = isObject(stored) && stored.key === key ? asHistory(stored.history) : undefined;
      if (history !== undefined) {
        return { history, cacheable: true };
      }
    } catch {
      // A damaged cache is read again from git.
    }
  }
  const history = await readWorkHistory(repository, options, git);
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, '.gitignore'), '*\n', { flag: 'wx' }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') {
          throw error;
        }
      },
    );
    await writeFile(temporary, JSON.stringify({ key, history }), { flag: 'wx' });
    await rename(temporary, file);
  } catch {
    await rm(temporary, { force: true }).catch(() => undefined);
    return { history, cacheable: false };
  }
  return { history, cacheable: true };
}
