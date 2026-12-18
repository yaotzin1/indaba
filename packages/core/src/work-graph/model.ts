/**
 * The work graph (specs/work-graph-index): which features changed which files, computed from commit records. Pure: it
 * reads no clock and no repository, and the same records give the same graph.
 */

import type {
  WorkGrouping,
  WorkGroupingChoice,
  WorkGroupingMode,
  WorkSettings,
} from '../web-contract/graph.js';
import { detectFolders, detectLayout, detectPackages, enclosing, moduleLookup } from './auto-layout.js';
import { DEFAULT_WORK_SETTINGS } from './settings.js';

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
  /** The tags of the repository, for grouping by release; absent is the same as none. */
  readonly tags?: readonly WorkTag[];
}

export interface WorkTag {
  readonly name: string;
  /** The id of the tagged commit; for an annotated tag, the commit it points at. */
  readonly commit: string;
}

export type WorkLinkKind = 'recorded' | 'guessed';
export type WorkRule =
  | 'trailer'
  | 'spec-directory'
  | 'layout'
  | 'merge'
  | 'ticket'
  | 'scope'
  | 'unsorted'
  | 'release'
  | 'chosen';

export interface WorkModuleFolder {
  /** Relative to the repository, with `/` and no trailing slash. */
  readonly folder: string;
  /** The feature name the `layout` rule gives. */
  readonly name: string;
}

export interface WorkFileModule {
  readonly path: string;
  /** The `name` of the module the file lies in. */
  readonly module: string;
}

export interface WorkMember {
  readonly id: string;
  readonly rule: WorkRule;
  readonly kind: WorkLinkKind;
  /**
   * The commit's files that lie in a module, in the order of `commit.files`, whatever rule assigned the commit.
   * Absent when there are none, and on a claimed merge commit.
   */
  readonly fileModules?: readonly WorkFileModule[];
  /**
   * The commit's files counted in this feature, named as in `commit.files`. Present only when the commit is counted in
   * more than one feature; absent means all of its files.
   */
  readonly paths?: readonly string[];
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
  readonly grouping: WorkGrouping;
  /** Sorted by `folder`; empty when `grouping.layout` is `none`. */
  readonly moduleFolders: readonly WorkModuleFolder[];
}

/** A commit that changes more files than this links none of them with each other. */
export const WORK_PAIR_FILE_LIMIT = 50;
export const WORK_FEATURE_TRAILER = 'Indaba-Feature';
export const WORK_UNSORTED = 'unsorted';
/** The release group of the commits no tag holds yet. */
export const WORK_UNRELEASED = 'unreleased';

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const words = (text: string): ReadonlySet<string> => new Set(text.split(' '));

/** Kinds of change and main lines, which name no feature. */
const EXCLUDED_NAMES = words(
  'release releases docs doc ci cd deps deps-dev dependencies build chore test tests lint style config main master',
);
const EXCLUDED_BRANCHES = words('develop development dev trunk next staging production prod');
const EXCLUDED_PREFIXES = words('release releases hotfix version dependabot renovate');

function isExcluded(name: string, rule: 'merge' | 'scope'): boolean {
  const text = name.toLowerCase();
  return (
    EXCLUDED_NAMES.has(text) ||
    EXCLUDED_PREFIXES.has(text.split('/')[0] ?? '') ||
    /^v?\d+(\.(\d+|x))+$/.test(text) ||
    (rule === 'merge' && (EXCLUDED_BRANCHES.has(text) || /^merge [0-9a-f]{7}$/.test(text)))
  );
}

/**
 * A branch without the prefixes that say where the ref lives: `refs/heads/`, `refs/remotes/<remote>/` and a remote
 * name. `tracking` says that git called it a remote-tracking branch, so its first segment is the remote, whatever it is.
 */
function cleanBranch(name: string, tracking: boolean): string {
  const remote = /^(?:refs\/)?remotes\/(?:[^/]+\/)?(?=.)/;
  if (remote.test(name)) {
    return name.replace(remote, '');
  }
  const local = name.replace(/^refs\/heads\/(?=.)/, '');
  return local.replace(tracking ? /^[^/]+\/(?=.)/ : /^(?:origin|upstream)\/(?=.)/, '');
}

/** The name a merge subject gives its branch, without the remote owner or a ref prefix. */
function branchName(subject: string): string | undefined {
  const pull = /^Merge pull request #\d+ from [^/\s]+\/(\S+)/.exec(subject);
  if (pull?.[1] !== undefined) {
    return cleanBranch(pull[1], false);
  }
  const merged = /^Merge (remote-tracking )?branch '([^']+)'/.exec(subject);
  return merged?.[2] === undefined ? undefined : cleanBranch(merged[2], merged[1] !== undefined);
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

const specName = (path: string): string | undefined => {
  const name = /^specs\/([^/]+)\//.exec(path)?.[1];
  return name?.startsWith('_') === true ? undefined : name;
};

interface Share {
  readonly name: string;
  readonly rule: WorkRule;
  readonly paths?: readonly string[];
}

/** The name that holds strictly more than half of `total`, the number of names when not given. */
function majority(names: readonly string[], total: number = names.length): string | undefined {
  const votes = new Map<string, number>();
  for (const name of names) {
    votes.set(name, (votes.get(name) ?? 0) + 1);
  }
  return [...votes].find(([, count]) => count * 2 > total)?.[0];
}

/**
 * One share for each place the commit touches. A file that lies in none goes to the share with the most files, ties by
 * name, so every file of a commit is counted exactly once.
 */
function split(
  commit: WorkCommit,
  placeOf: (path: string) => string | undefined,
  rule: WorkRule,
): readonly Share[] {
  const placed = new Map<string, number>();
  for (const { path } of commit.files) {
    const name = placeOf(path);
    if (name !== undefined) {
      placed.set(name, (placed.get(name) ?? 0) + 1);
    }
  }
  const ordered = [...placed].sort((a, b) => b[1] - a[1] || byText(a[0], b[0]));
  const largest = ordered[0]?.[0];
  return ordered.map(([name]) => ({
    name,
    rule,
    ...(ordered.length > 1
      ? {
          paths: commit.files.map((file) => file.path).filter((path) => (placeOf(path) ?? largest) === name),
        }
      : {}),
  }));
}

interface Choices {
  readonly commits: ReadonlyMap<string, string>;
  readonly pathAt: (path: string) => string | undefined;
}

/** A choice of the file itself wins over one of its folder, and a deeper folder over a shallower one. */
function choicesOf(settings: WorkSettings): Choices {
  const byKind = (kind: string) =>
    new Map(settings.assignments.filter((a) => a.kind === kind).map((a) => [a.target, a.feature]));
  const files = byKind('file');
  const folders = byKind('folder');
  return {
    commits: byKind('commit'),
    pathAt: (path) => {
      const folder = enclosing(path).find((f) => folders.has(f));
      return files.get(path) ?? (folder === undefined ? undefined : folders.get(folder));
    },
  };
}

interface Rules {
  readonly settings: WorkSettings;
  readonly choices: Choices;
  readonly merges: ReadonlyMap<string, string>;
  readonly moduleAt: (path: string) => string | undefined;
}

/** The rules of `auto` that read no path: the merged branch, a ticket, the commit scope. */
function guessedFromSubject(commit: WorkCommit, merges: ReadonlyMap<string, string>): Share {
  const merged = merges.get(commit.id);
  if (merged !== undefined && !isExcluded(merged, 'merge')) {
    return { name: merged, rule: 'merge' };
  }
  // A squash merge ends the subject with the pull request's number, which names one commit and no feature.
  const subject = commit.subject.replace(/\s*\(#\d+\)\s*$/, '');
  const ticket = /\b[A-Z][A-Z0-9]{1,9}-\d+\b/.exec(subject)?.[0] ?? /(?<![\w&])#\d+\b/.exec(subject)?.[0];
  if (ticket !== undefined) {
    return { name: ticket, rule: 'ticket' };
  }
  const scope = /^[a-z]+\(([^)]+)\)!?:/.exec(subject)?.[1];
  if (scope !== undefined && !isExcluded(scope, 'scope')) {
    return { name: scope, rule: 'scope' };
  }
  return { name: WORK_UNSORTED, rule: 'unsorted' };
}

/** Where the rules that read no file or folder choice put a commit. */
function foundShares(commit: WorkCommit, rules: Rules, claimedMerge: boolean): readonly Share[] {
  const { settings, merges, moduleAt } = rules;
  const mode: WorkGroupingMode = settings.grouping;
  const each = settings.shared === 'each';
  const placeOf = (path: string): string | undefined => (mode === 'specs' ? undefined : moduleAt(path));
  const places = claimedMerge
    ? []
    : commit.files.map((file) => placeOf(file.path)).filter((name) => name !== undefined);
  if (mode === 'auto' || mode === 'specs') {
    const specs = split(commit, specName, 'spec-directory');
    if (specs.length === 1 || (each && specs.length > 1)) {
      return specs;
    }
  }
  if (each && places.length > 0) {
    return split(commit, placeOf, 'layout');
  }
  const winner = majority(places);
  if (winner !== undefined) {
    return [{ name: winner, rule: 'layout' }];
  }
  return [mode === 'auto' ? guessedFromSubject(commit, merges) : { name: WORK_UNSORTED, rule: 'unsorted' }];
}

/**
 * Takes the files a person gave a feature out of the shares found, and leaves the others where they were. The whole
 * commit follows, in the count of one feature, only when more than half of all its files went to the same choice.
 */
function moveChosen(
  commit: WorkCommit,
  found: readonly Share[],
  choices: Choices,
  each: boolean,
): readonly Share[] {
  const chosen = new Map<string, string>();
  for (const { path } of commit.files) {
    const name = choices.pathAt(path);
    if (name !== undefined) {
      chosen.set(path, name);
    }
  }
  if (chosen.size === 0) {
    return found;
  }
  const whole = each ? undefined : majority([...chosen.values()], commit.files.length);
  const shares = new Map<string, { rule: WorkRule; readonly paths: string[] }>();
  for (const { path } of commit.files) {
    const stays = found.find((share) => share.paths?.includes(path) ?? true);
    const given = chosen.get(path) ?? whole;
    const name = given ?? stays?.name ?? WORK_UNSORTED;
    const share = shares.get(name) ?? { rule: stays?.rule ?? 'unsorted', paths: [] };
    share.rule = given === undefined ? share.rule : 'chosen';
    share.paths.push(path);
    shares.set(name, share);
  }
  return [...shares].map(([name, { rule, paths }]) => ({
    name,
    rule,
    ...(shares.size > 1 ? { paths } : {}),
  }));
}

/** The features of one commit, under every mode but `releases`. */
function sharesOf(commit: WorkCommit, rules: Rules): readonly Share[] {
  const { settings, choices, merges } = rules;
  const mode: WorkGroupingMode = settings.grouping;
  const picked = choices.commits.get(commit.id);
  if (picked !== undefined) {
    return [{ name: picked, rule: 'chosen' }];
  }
  const stated = commit.trailers[WORK_FEATURE_TRAILER]?.find((v) => v.trim() !== '');
  if ((mode === 'auto' || mode === 'specs') && stated !== undefined) {
    return [{ name: stated.trim(), rule: 'trailer' }];
  }
  // With `auto`, a merge repeats its branch's files, so they do not decide its feature.
  const claimedMerge = mode === 'auto' && commit.parents.length > 1 && merges.has(commit.id);
  const found = foundShares(commit, rules, claimedMerge);
  return claimedMerge ? found : moveChosen(commit, found, choices, settings.shared === 'each');
}

interface Release {
  readonly name: string;
  readonly commits: readonly string[];
}

/** Each release holds what its tag reaches and no earlier tag does; the newest release comes first. */
function releasesOf(history: WorkHistory): readonly Release[] {
  const byId = new Map(history.commits.map((c) => [c.id, c]));
  const position = new Map(history.commits.map((c, i) => [c.id, i]));
  // Parents come after children in the history, so the tag furthest down is the earliest.
  const tags = (history.tags ?? [])
    .filter((tag) => position.has(tag.commit))
    .sort((a, b) => (position.get(b.commit) ?? 0) - (position.get(a.commit) ?? 0) || byText(a.name, b.name));
  const taken = new Set<string>();
  const releases: Release[] = [];
  for (const tag of tags) {
    const commits: string[] = [];
    const waiting = [tag.commit];
    for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
      const commit = byId.get(id);
      if (commit !== undefined && !taken.has(id)) {
        taken.add(id);
        commits.push(id);
        waiting.push(...commit.parents);
      }
    }
    if (commits.length > 0) {
      releases.push({ name: tag.name, commits });
    }
  }
  return releases.reverse();
}

interface Detected {
  readonly grouping: WorkGrouping;
  readonly moduleFolders: readonly WorkModuleFolder[];
}

function specChoice(commits: readonly WorkCommit[]): WorkGroupingChoice {
  const counts = new Map<string, number>();
  for (const commit of commits) {
    const names = new Set(commit.files.map((file) => specName(file.path)).filter((n) => n !== undefined));
    for (const name of names) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  const ordered = [...counts].sort((a, b) => b[1] - a[1] || byText(a[0], b[0]));
  return { mode: 'specs', count: ordered.length, examples: ordered.slice(0, 2).map(([name]) => name) };
}

/** What the chosen grouping takes from the whole history, and what each grouping would find. */
function detect(history: WorkHistory, settings: WorkSettings, releases: readonly Release[]): Detected {
  const auto = detectLayout(history.commits);
  const folders = detectFolders(history.commits);
  const packages = detectPackages(history.commits);
  const used = { auto, specs: undefined, folders, packages, releases: undefined }[settings.grouping];
  const { layout, modules, covered, considered, examples, reason } = used?.grouping ?? {
    layout: 'none' as const,
    modules: 0,
    covered: 0,
    considered: 0,
    examples: [],
    reason: undefined,
  };
  const found = (mode: WorkGroupingMode, from: typeof auto): WorkGroupingChoice => ({
    mode,
    count: from.grouping.modules,
    examples: from.grouping.examples,
  });
  return {
    grouping: {
      mode: settings.grouping,
      shared: settings.shared,
      choices: [
        found('auto', auto),
        specChoice(history.commits),
        found('folders', folders),
        found('packages', packages),
        { mode: 'releases', count: releases.length, examples: releases.slice(0, 2).map((r) => r.name) },
      ],
      layout,
      modules,
      covered,
      considered,
      examples,
      ...(settings.grouping === 'auto' && reason !== undefined ? { reason } : {}),
    },
    moduleFolders: used?.moduleFolders ?? [],
  };
}

interface Membership {
  readonly name: string;
  readonly member: WorkMember;
}

interface MutableFile {
  path: string;
  readonly earlier: string[];
  readonly commits: string[];
}

export function buildWorkGraph(
  history: WorkHistory,
  options: { readonly project: string; readonly settings?: WorkSettings },
): WorkGraph {
  const settings = options.settings ?? DEFAULT_WORK_SETTINGS;
  const releases = releasesOf(history);
  const detected = detect(history, settings, releases);
  const moduleAt = moduleLookup(detected.moduleFolders);
  const merges = mergeGroups(history);
  const rules: Rules = { settings, choices: choicesOf(settings), merges, moduleAt };
  const releaseOf = new Map(releases.flatMap((r) => r.commits.map((id) => [id, r.name] as const)));

  const membersOf = (commit: WorkCommit): readonly Membership[] => {
    const fileModules: WorkFileModule[] = [];
    // A merge repeats what its branch already changed.
    for (const { path } of commit.parents.length > 1 && merges.has(commit.id) ? [] : commit.files) {
      const module = moduleAt(path);
      if (module !== undefined) {
        fileModules.push({ path, module });
      }
    }
    const shares: readonly Share[] =
      settings.grouping === 'releases'
        ? [{ name: releaseOf.get(commit.id) ?? WORK_UNRELEASED, rule: 'release' }]
        : sharesOf(commit, rules);
    return shares.map(({ name, rule, paths }) => ({
      name,
      member: {
        id: commit.id,
        rule,
        kind: rule === 'trailer' || rule === 'chosen' || rule === 'release' ? 'recorded' : 'guessed',
        ...(fileModules.length > 0 ? { fileModules } : {}),
        ...(paths === undefined ? {} : { paths }),
      },
    }));
  };
  const releaseOrder = [WORK_UNRELEASED, ...releases.map((r) => r.name)];
  return graphFrom(history, options.project, detected, membersOf, releaseOrder);
}

/** `order` places the features when they are releases; otherwise the one with the most commits comes first. */
function graphFrom(
  history: WorkHistory,
  project: string,
  detected: Detected,
  membersOf: (commit: WorkCommit) => readonly Membership[],
  order: readonly string[],
): WorkGraph {
  const merges = mergeGroups(history);
  const features = new Map<string, WorkMember[]>();
  const live = new Map<string, MutableFile>();
  const all: MutableFile[] = [];
  const pairCounts = new Map<MutableFile, Map<MutableFile, number>>();
  let largeCommits = 0;

  const oldestFirst = [...history.commits].reverse();
  for (const commit of oldestFirst) {
    for (const { name, member } of membersOf(commit)) {
      const members = features.get(name) ?? [];
      members.push(member);
      features.set(name, members);
    }

    // A merge repeats what its branch already changed.
    if (commit.parents.length > 1 && merges.has(commit.id)) {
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
    project,
    head: history.head,
    commits: history.commits,
    features: [...features]
      .map(([name, commits]) => ({ name, commits }))
      .sort(
        detected.grouping.mode === 'releases'
          ? (x, y) => order.indexOf(x.name) - order.indexOf(y.name)
          : (x, y) => y.commits.length - x.commits.length || byText(x.name, y.name),
      ),
    files: all
      .map((f) => ({ path: f.path, earlier: f.earlier, commits: f.commits }))
      .sort((x, y) => byText(x.path, y.path)),
    pairs: pairs.sort((x, y) => y.count - x.count || byText(x.a, y.a) || byText(x.b, y.b)),
    shallow: history.shallow,
    stoppedAt: history.stoppedAt,
    largeCommits,
    grouping: detected.grouping,
    moduleFolders: detected.moduleFolders,
  };
}

function fileAt(graph: WorkGraph, path: string): WorkFile | undefined {
  return graph.files.find((f) => f.path === path) ?? graph.files.find((f) => f.earlier.includes(path));
}

/** Whether a membership counts this file: a commit counted in several features divides its files between them. */
export function memberHolds(member: WorkMember, file: Pick<WorkFile, 'path' | 'earlier'>): boolean {
  return member.paths?.some((path) => path === file.path || file.earlier.includes(path)) ?? true;
}

/** The files a feature's commits changed. */
export function filesOfFeature(graph: WorkGraph, feature: WorkFeature): readonly WorkFile[] {
  const members = new Map(feature.commits.map((member) => [member.id, member]));
  return graph.files.filter((file) =>
    file.commits.some((id) => {
      const member = members.get(id);
      return member !== undefined && memberHolds(member, file);
    }),
  );
}

/** The features that changed a file, named by its newest or an earlier path. */
export function featuresOfFile(graph: WorkGraph, path: string): readonly WorkFeature[] {
  const file = fileAt(graph, path);
  if (file === undefined) {
    return [];
  }
  const commits = new Set(file.commits);
  return graph.features.filter((feature) =>
    feature.commits.some((member) => commits.has(member.id) && memberHolds(member, file)),
  );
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
  // Grouping and assignment stay those of the whole history, so a span of time does not regroup.
  const members = new Map<string, Membership[]>();
  for (const { name, commits: held } of graph.features) {
    for (const member of held) {
      const list = members.get(member.id) ?? [];
      list.push({ name, member });
      members.set(member.id, list);
    }
  }
  return graphFrom(
    { head: graph.head, commits, shallow: graph.shallow, stoppedAt: graph.stoppedAt },
    graph.project,
    { grouping: graph.grouping, moduleFolders: graph.moduleFolders },
    (commit) => members.get(commit.id) ?? [],
    graph.features.map((feature) => feature.name),
  );
}
