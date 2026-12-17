/**
 * The work graph (specs/work-graph-index): which features changed which files, computed from commit records. Pure: it
 * reads no clock and no repository, and the same records give the same graph.
 */

export interface WorkFileChange {
  readonly path: string;
  /** The earlier path of a renamed file. */
  readonly from?: string;
  /** Lines added and removed; absent for a binary file. */
  readonly changed?: number;
  /** The content after the commit, null when the file was deleted. */
  readonly blob: string | null;
}

export interface WorkCommit {
  readonly id: string;
  /** Seconds since the epoch, as git recorded it. */
  readonly time: number;
  readonly subject: string;
  readonly trailers: Readonly<Record<string, readonly string[]>>;
  readonly parents: readonly string[];
  readonly files: readonly WorkFileChange[];
}

/** Commit records, newest first, parents after children. */
export interface WorkHistory {
  readonly head: string | null;
  readonly commits: readonly WorkCommit[];
  readonly shallow: boolean;
  /** The oldest commit read, when a bound cut the history. */
  readonly stoppedAt: string | null;
}

export type WorkLinkKind = 'recorded' | 'guessed';
export type WorkRule = 'trailer' | 'spec-directory' | 'merge' | 'ticket' | 'scope' | 'unsorted';

export interface WorkMember {
  readonly id: string;
  readonly rule: WorkRule;
  readonly kind: WorkLinkKind;
}

export interface WorkFeature {
  readonly name: string;
  readonly commits: readonly WorkMember[];
}

export interface WorkFile {
  /** The newest path. */
  readonly path: string;
  readonly earlier: readonly string[];
  readonly commits: readonly string[];
}

export interface WorkPair {
  readonly a: string;
  readonly b: string;
  readonly count: number;
}

export interface WorkGraph {
  readonly version: 1;
  readonly project: string;
  readonly head: string | null;
  readonly commits: readonly WorkCommit[];
  readonly features: readonly WorkFeature[];
  readonly files: readonly WorkFile[];
  readonly pairs: readonly WorkPair[];
  readonly shallow: boolean;
  readonly stoppedAt: string | null;
  /** How many commits changed too many files to link them with each other. */
  readonly largeCommits: number;
}

/** A commit that changes more files than this links none of them with each other. */
export const WORK_PAIR_FILE_LIMIT = 50;
export const WORK_FEATURE_TRAILER = 'Indaba-Feature';
export const WORK_UNSORTED = 'unsorted';

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The name a merge subject gives its branch, without the remote owner. */
function branchName(subject: string): string | undefined {
  const pull = /^Merge pull request #\d+ from [^/\s]+\/(\S+)/.exec(subject);
  if (pull?.[1] !== undefined) {
    return pull[1];
  }
  return /^Merge (?:remote-tracking )?branch '([^']+)'/.exec(subject)?.[1];
}

/**
 * The merge that brought each commit in. Merges are visited newest first and each walks the first parents of the merged
 * side until the main line, so a merge inside a branch claims its own commits, which the outer walk does not reach.
 */
function mergeGroups(history: WorkHistory): ReadonlyMap<string, string> {
  const byId = new Map(history.commits.map((c) => [c.id, c]));
  const mainLine = new Set<string>();
  for (let id = history.head; id !== null && id !== undefined && !mainLine.has(id); ) {
    mainLine.add(id);
    id = byId.get(id)?.parents[0] ?? null;
  }
  const groups = new Map<string, string>();
  for (const merge of history.commits) {
    if (merge.parents.length < 2) {
      continue;
    }
    const name = branchName(merge.subject) ?? `merge ${merge.id.slice(0, 7)}`;
    let claimed = false;
    for (const parent of merge.parents.slice(1)) {
      let commit = byId.get(parent);
      while (commit !== undefined && !mainLine.has(commit.id) && !groups.has(commit.id)) {
        groups.set(commit.id, name);
        claimed = true;
        commit = byId.get(commit.parents[0] ?? '');
      }
    }
    if (claimed && !groups.has(merge.id)) {
      groups.set(merge.id, name);
    }
  }
  return groups;
}

function specDirectory(commit: WorkCommit): string | undefined {
  const names = new Set<string>();
  for (const file of commit.files) {
    const name = /^specs\/([^/]+)\//.exec(file.path)?.[1];
    if (name !== undefined && !name.startsWith('_')) {
      names.add(name);
    }
  }
  return names.size === 1 ? [...names][0] : undefined;
}

function featureOf(
  commit: WorkCommit,
  merges: ReadonlyMap<string, string>,
): { name: string; rule: WorkRule } {
  const stated = commit.trailers[WORK_FEATURE_TRAILER]?.find((v) => v.trim() !== '');
  if (stated !== undefined) {
    return { name: stated.trim(), rule: 'trailer' };
  }
  const spec = specDirectory(commit);
  if (spec !== undefined) {
    return { name: spec, rule: 'spec-directory' };
  }
  const merged = merges.get(commit.id);
  if (merged !== undefined) {
    return { name: merged, rule: 'merge' };
  }
  // A squash merge ends the subject with the pull request's number, which names one commit and no feature.
  const subject = commit.subject.replace(/\s*\(#\d+\)\s*$/, '');
  const ticket = /\b[A-Z][A-Z0-9]{1,9}-\d+\b/.exec(subject)?.[0] ?? /(?<![\w&])#\d+\b/.exec(subject)?.[0];
  if (ticket !== undefined) {
    return { name: ticket, rule: 'ticket' };
  }
  const scope = /^[a-z]+\(([^)]+)\)!?:/.exec(subject)?.[1];
  if (scope !== undefined) {
    return { name: scope, rule: 'scope' };
  }
  return { name: WORK_UNSORTED, rule: 'unsorted' };
}

interface MutableFile {
  path: string;
  readonly earlier: string[];
  readonly commits: string[];
}

export function buildWorkGraph(history: WorkHistory, options: { readonly project: string }): WorkGraph {
  const merges = mergeGroups(history);
  const features = new Map<string, WorkMember[]>();
  const live = new Map<string, MutableFile>();
  const all: MutableFile[] = [];
  const pairCounts = new Map<MutableFile, Map<MutableFile, number>>();
  let largeCommits = 0;

  const oldestFirst = [...history.commits].reverse();
  for (const commit of oldestFirst) {
    const { name, rule } = featureOf(commit, merges);
    const members = features.get(name) ?? [];
    members.push({ id: commit.id, rule, kind: rule === 'trailer' ? 'recorded' : 'guessed' });
    features.set(name, members);

    // A merge repeats what its branch already changed.
    if (commit.parents.length > 1 && merges.get(commit.id) !== undefined) {
      continue;
    }
    const touched: MutableFile[] = [];
    for (const change of commit.files) {
      const known = live.get(change.from ?? change.path);
      const file = known ?? live.get(change.path) ?? { path: change.path, earlier: [], commits: [] };
      if (!all.includes(file)) {
        all.push(file);
      }
      if (change.from !== undefined && change.from !== change.path) {
        live.delete(change.from);
        if (!file.earlier.includes(change.from)) {
          file.earlier.push(change.from);
        }
      }
      file.path = change.path;
      live.set(change.path, file);
      file.commits.push(commit.id);
      touched.push(file);
    }
    if (touched.length > WORK_PAIR_FILE_LIMIT) {
      largeCommits += 1;
      continue;
    }
    for (const [i, a] of touched.entries()) {
      for (const b of touched.slice(i + 1)) {
        const [first, second] = byText(a.path, b.path) <= 0 ? [a, b] : [b, a];
        const row = pairCounts.get(first) ?? new Map<MutableFile, number>();
        const reverse = pairCounts.get(second)?.get(first) ?? 0;
        row.set(second, (row.get(second) ?? 0) + 1 + reverse);
        pairCounts.get(second)?.delete(first);
        pairCounts.set(first, row);
      }
    }
  }

  const pairs: WorkPair[] = [];
  for (const [a, row] of pairCounts) {
    for (const [b, count] of row) {
      const [first, second] = byText(a.path, b.path) <= 0 ? [a.path, b.path] : [b.path, a.path];
      pairs.push({ a: first, b: second, count });
    }
  }

  return {
    version: 1,
    project: options.project,
    head: history.head,
    commits: history.commits,
    features: [...features]
      .map(([name, commits]) => ({ name, commits }))
      .sort((x, y) => y.commits.length - x.commits.length || byText(x.name, y.name)),
    files: all
      .map((f) => ({ path: f.path, earlier: f.earlier, commits: f.commits }))
      .sort((x, y) => byText(x.path, y.path)),
    pairs: pairs.sort((x, y) => y.count - x.count || byText(x.a, y.a) || byText(x.b, y.b)),
    shallow: history.shallow,
    stoppedAt: history.stoppedAt,
    largeCommits,
  };
}

function fileAt(graph: WorkGraph, path: string): WorkFile | undefined {
  return graph.files.find((f) => f.path === path) ?? graph.files.find((f) => f.earlier.includes(path));
}

/** The features that changed a file, named by its newest or an earlier path. */
export function featuresOfFile(graph: WorkGraph, path: string): readonly WorkFeature[] {
  const commits = new Set(fileAt(graph, path)?.commits ?? []);
  return graph.features.filter((feature) => feature.commits.some((c) => commits.has(c.id)));
}

/** The files that changed together with this one, most often first. */
export function filesChangingWith(graph: WorkGraph, path: string): readonly WorkPair[] {
  const current = fileAt(graph, path)?.path;
  return graph.pairs.filter((pair) => pair.a === current || pair.b === current);
}

export function featureByName(graph: WorkGraph, name: string): WorkFeature | undefined {
  return graph.features.find((feature) => feature.name === name);
}

/** The graph of the commits made in a span of time, in seconds since the epoch, both ends included. */
export function workGraphBetween(graph: WorkGraph, since?: number, until?: number): WorkGraph {
  const commits = graph.commits.filter(
    (c) => (since === undefined || c.time >= since) && (until === undefined || c.time <= until),
  );
  return buildWorkGraph(
    { head: graph.head, commits, shallow: graph.shallow, stoppedAt: graph.stoppedAt },
    { project: graph.project },
  );
}
