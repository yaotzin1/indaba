import { basename, isAbsolute, relative, resolve, sep } from 'node:path';
import type { WorkCommit, WorkFileChange, WorkHistory, WorkTag } from '@indaba/core';
import { WorkspaceError } from '@indaba/core';
import { Git } from '../workspace/git.js';

/** The most commits read, newest first (specs/work-graph-index, C-02). */
export const WORK_COMMIT_LIMIT = 20_000;
/** The most bytes of `git log` read before the history is cut at the last whole commit. */
export const WORK_LOG_BYTE_LIMIT = 64 * 1024 * 1024;
/** The most tags read, newest first. */
const WORK_TAG_LIMIT = 10_000;

export interface WorkRepository {
  /** The top folder of the work tree. */
  readonly root: string;
  readonly project: string;
  readonly head: string | null;
}

export interface ReadWorkOptions {
  readonly limit?: number;
  readonly maxBytes?: number;
  readonly signal?: AbortSignal;
}

/** Nothing is fetched: a repository that names a remote for missing objects cannot make git run a transport. */
const ENVIRONMENT = { GIT_NO_LAZY_FETCH: '1' } as const;

/** Settings a repository's own configuration must not choose. */
const SAFE = [
  '-c',
  'core.fsmonitor=false',
  '-c',
  'log.showRoot=true',
  '-c',
  'diff.relative=false',
  '-c',
  'diff.renameLimit=1000',
] as const;

const FORMAT = '--format=%x01%H%x00%P%x00%ct%x00%s%x00%(trailers:only,unfold,separator=%x02)';

export class NotAWorkRepository extends WorkspaceError {}

/** Every git command of the work graph goes through here: any of them can otherwise start a program. */
export function runSafely(
  git: Git,
  args: readonly string[],
  cwd: string,
  signal?: AbortSignal,
): Promise<string> {
  return git.run([...SAFE, ...args], cwd, { env: ENVIRONMENT, ...(signal === undefined ? {} : { signal }) });
}

/** The repository a folder is in. A partial clone is refused, because reading its history could fetch from a remote. */
export async function openWorkRepository(
  directory: string,
  signal?: AbortSignal,
  git: Git = new Git(),
): Promise<WorkRepository> {
  let root: string;
  try {
    root = resolve((await runSafely(git, ['rev-parse', '--show-toplevel'], directory, signal)).trim());
  } catch {
    signal?.throwIfAborted();
    throw new NotAWorkRepository('This folder is not inside a git repository.');
  }
  const partial = await runSafely(
    git,
    ['config', '--get-regexp', '^(extensions\\.partialclone|remote\\..*\\.(promisor|partialclonefilter))$'],
    root,
    signal,
  ).catch(() => '');
  if (partial.trim() !== '') {
    throw new WorkspaceError(
      'A partial clone is not read: its history could be fetched from a remote while reading.',
    );
  }
  const head = await runSafely(git, ['rev-parse', '--verify', '--quiet', 'HEAD'], root, signal)
    .then((out) => out.trim())
    .catch(() => null);
  return { root, project: basename(root), head };
}

/** A path as git names it, relative to the top folder, or undefined when it leaves the repository. */
export function workPath(root: string, cwd: string, path: string): string | undefined {
  const from = relative(root, resolve(cwd, path));
  if (from === '' || from === '..' || from.startsWith(`..${sep}`) || isAbsolute(from)) {
    return undefined;
  }
  return from.split(sep).join('/');
}

function trailersOf(text: string): Record<string, string[]> {
  const trailers = new Map<string, string[]>();
  for (const line of text.split('\x02')) {
    const colon = line.indexOf(':');
    if (colon > 0) {
      const key = line.slice(0, colon).trim();
      const values = trailers.get(key) ?? [];
      values.push(line.slice(colon + 1).trim());
      trailers.set(key, values);
    }
  }
  return Object.fromEntries(trailers);
}

/**
 * Reads `git log -z --raw --numstat`. Every field is taken by its position, so a subject or a path cannot pose as the
 * start of a commit. A commit that is cut off at the end of the output is dropped.
 */
export function parseWorkLog(output: string, truncated: boolean): WorkCommit[] {
  const tokens = output.split('\0');
  const commits: WorkCommit[] = [];
  let at = 0;
  const next = (): string => tokens[at++] ?? '';
  while (at < tokens.length) {
    const start = next().replace(/^\n+/, '');
    if (!start.startsWith('\x01')) {
      continue;
    }
    const parents = next();
    const time = Number(next());
    const subject = next();
    const trailers = trailersOf(next());
    const files = new Map<string, WorkFileChange>();
    while (at < tokens.length) {
      const token = tokens[at]?.replace(/^\n+/, '') ?? '';
      if (token.startsWith('\x01')) {
        break;
      }
      at += 1;
      if (token.startsWith(':')) {
        const [, , , blob = '', status = ''] = token.split(' ');
        const renamed = status.startsWith('R') || status.startsWith('C');
        const from = renamed ? next() : undefined;
        const path = next();
        files.set(path, {
          path,
          ...(from !== undefined && status.startsWith('R') ? { from } : {}),
          blob: status.startsWith('D') ? null : blob,
        });
        continue;
      }
      const stat = token.match(/^(\d+|-)\t(\d+|-)\t([\s\S]*)$/);
      if (stat === null) {
        continue;
      }
      let path = stat[3] ?? '';
      if (path === '') {
        next();
        path = next();
      }
      const change = files.get(path);
      if (change !== undefined && stat[1] !== '-' && stat[2] !== '-') {
        files.set(path, { ...change, changed: Number(stat[1]) + Number(stat[2]) });
      }
    }
    commits.push({
      id: start.slice(1),
      time,
      subject,
      trailers,
      parents: parents === '' ? [] : parents.split(' '),
      files: [...files.values()],
    });
  }
  if (truncated) {
    commits.pop();
  }
  return commits;
}

/** The tags of the repository, newest first; an annotated tag names the commit it points at. */
export async function readWorkTags(
  repository: WorkRepository,
  git: Git = new Git(),
  signal?: AbortSignal,
): Promise<WorkTag[]> {
  const output = await runSafely(
    git,
    [
      'for-each-ref',
      '--sort=-creatordate',
      `--count=${WORK_TAG_LIMIT}`,
      '--format=%(refname:strip=2)%00%(objectname)%00%(*objectname)',
      'refs/tags',
    ],
    repository.root,
    signal,
  );
  return output.split('\n').flatMap((line) => {
    const [name = '', object = '', peeled = ''] = line.trim().split('\0');
    return name === '' || object === '' ? [] : [{ name, commit: peeled === '' ? object : peeled }];
  });
}

export async function readWorkHistory(
  repository: WorkRepository,
  options: ReadWorkOptions = {},
  git: Git = new Git(),
): Promise<WorkHistory> {
  const limit = options.limit ?? WORK_COMMIT_LIMIT;
  const signal = options.signal;
  const shallow =
    (await runSafely(git, ['rev-parse', '--is-shallow-repository'], repository.root, signal)).trim() ===
    'true';
  if (repository.head === null) {
    return { head: null, commits: [], shallow, stoppedAt: null, tags: [] };
  }
  const tags = await readWorkTags(repository, git, signal);
  let truncated = false;
  const output = await git.run(
    [
      ...SAFE,
      'log',
      '-z',
      '--topo-order',
      '--no-color',
      '--no-notes',
      '--no-show-signature',
      '--no-ext-diff',
      '--no-textconv',
      '--diff-merges=first-parent',
      '-M',
      '--raw',
      '--numstat',
      '--no-abbrev',
      '--encoding=UTF-8',
      FORMAT,
      `--max-count=${limit + 1}`,
      repository.head,
      '--',
    ],
    repository.root,
    {
      env: ENVIRONMENT,
      maxBytes: options.maxBytes ?? WORK_LOG_BYTE_LIMIT,
      onTruncated: () => {
        truncated = true;
      },
      ...(signal === undefined ? {} : { signal }),
    },
  );
  const read = parseWorkLog(output, truncated);
  const commits = read.slice(0, limit);
  const cut = truncated || read.length > limit;
  const stoppedAt = cut ? (commits.at(-1)?.id ?? null) : null;
  return { head: repository.head, commits, shallow, stoppedAt, tags };
}
