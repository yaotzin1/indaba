/**
 * Which project folders the `Auto` grouping takes as features (specs/work-graph-feature-rules). Pure and path-only: it
 * reads the paths of the commit records and no file content, and the same records give the same answer.
 */

import type { WorkGrouping, WorkGroupingLayout } from '../web-contract/graph.js';
import type { WorkCommit, WorkModuleFolder } from './model.js';

/** The part of a grouping that names project folders. */
export type FolderGrouping = Pick<
  WorkGrouping,
  'layout' | 'modules' | 'covered' | 'considered' | 'examples' | 'reason'
>;

export interface DetectedLayout {
  readonly grouping: FolderGrouping;
  readonly moduleFolders: readonly WorkModuleFolder[];
}

type Tier = Exclude<WorkGroupingLayout, 'none'>;
/** A considered path, split at `/`; the last segment is the file name. */
type Segments = readonly string[];

const MIN_MODULE_FILES = 3;
const MIN_CONSIDERED_FILES = 6;
const MAX_CONTAINER_SEGMENTS = 4;

const words = (text: string): ReadonlySet<string> => new Set(text.split(' '));

const DROPPED = words(
  'vendor node_modules third_party dist build out target coverage docs doc specs test tests __tests__ spec ' +
    'fixtures examples scripts',
);
const MANIFESTS = words(
  'package.json composer.json go.mod cargo.toml pyproject.toml pom.xml build.gradle build.gradle.kts',
);
const CONTAINERS = words(
  'packages apps modules services libs plugins components features domains bundles crates addons',
);
/** Inside a source tree these two name a layer and hold no modules. */
const LAYER_CONTAINERS = words('services components');
const SOURCE_ROOTS = words('src app lib');
const LAYERS = words(
  'controllers models views helpers utils util common shared core config http providers middleware resources ' +
    'routes database migrations public assets static types interfaces src app lib bin include console jobs events ' +
    'listeners mail notifications exceptions services repositories entities enums policies requests commands ' +
    'handlers components hooks pages styles',
);

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const lower = (text: string): string => text.toLowerCase();
const lastSegment = (folder: string): string => folder.slice(folder.lastIndexOf('/') + 1);

/** The paths that exist after the newest commit. */
function livePaths(commits: readonly WorkCommit[]): ReadonlySet<string> {
  const live = new Set<string>();
  for (const commit of [...commits].reverse()) {
    for (const file of commit.files) {
      if (file.from !== undefined) {
        live.delete(file.from);
      }
    }
    for (const file of commit.files) {
      if (file.blob === null) {
        live.delete(file.path);
      } else {
        live.add(file.path);
      }
    }
  }
  return live;
}

function isConsidered(segments: Segments): boolean {
  return segments.every((segment, i) => {
    const name = lower(segment);
    const testProject = i < segments.length - 1 && (name.endsWith('.tests') || name.endsWith('.test'));
    return !name.startsWith('.') && !DROPPED.has(name) && !testProject;
  });
}

/** The folders that hold a path, deepest first. */
export function enclosing(path: string): readonly string[] {
  const folders: string[] = [];
  for (let end = path.lastIndexOf('/'); end > 0; end = path.lastIndexOf('/', end - 1)) {
    folders.push(path.slice(0, end));
  }
  return folders;
}

function packageFolders(files: readonly Segments[]): ReadonlySet<string> {
  const folders = new Set<string>();
  for (const segments of files) {
    const name = lower(segments[segments.length - 1] ?? '');
    if (segments.length > 1 && (MANIFESTS.has(name) || name.endsWith('.csproj'))) {
      folders.add(segments.slice(0, -1).join('/'));
    }
  }
  return folders;
}

function containerFolders(files: readonly Segments[]): ReadonlySet<string> {
  const folders = new Set<string>();
  for (const segments of files) {
    let inSource = false;
    // `i + 2 < length` leaves room for a child folder and a file below the container.
    for (let i = 0; i < MAX_CONTAINER_SEGMENTS && i + 2 < segments.length; i += 1) {
      const name = lower(segments[i] ?? '');
      if (CONTAINERS.has(name) && !(inSource && LAYER_CONTAINERS.has(name))) {
        folders.add(segments.slice(0, i + 2).join('/'));
      }
      inSource ||= SOURCE_ROOTS.has(name);
    }
  }
  return folders;
}

/** The folders directly in `folder`, and whether it also holds a file. */
function contents(files: readonly Segments[], folder: Segments) {
  const folders = new Set<string>();
  let holdsFile = false;
  for (const segments of files) {
    if (segments.length <= folder.length || !folder.every((name, i) => segments[i] === name)) {
      continue;
    }
    if (segments.length === folder.length + 1) {
      holdsFile = true;
    } else {
      folders.add(segments[folder.length] ?? '');
    }
  }
  return { folders: [...folders], holdsFile };
}

function sourceFolders(files: readonly Segments[]): ReadonlySet<string> {
  const candidates = new Set<string>();
  for (const root of contents(files, []).folders) {
    if (!SOURCE_ROOTS.has(lower(root))) {
      continue;
    }
    let folder = [root];
    let held = contents(files, folder);
    while (!held.holdsFile && held.folders.length === 1) {
      folder = [...folder, ...held.folders];
      held = contents(files, folder);
    }
    for (const child of held.folders) {
      if (!LAYERS.has(lower(child))) {
        candidates.add([...folder, child].join('/'));
      }
    }
  }
  return candidates;
}

function topFolders(files: readonly Segments[]): ReadonlySet<string> {
  return new Set(contents(files, []).folders.filter((name) => !LAYERS.has(lower(name))));
}

const TIERS: readonly (readonly [Tier, (files: readonly Segments[]) => ReadonlySet<string>])[] = [
  ['packages', packageFolders],
  ['containers', containerFolders],
  ['source-folders', sourceFolders],
  ['top-folders', topFolders],
];

/** How many files each module holds; a candidate that is too small hands its files to the enclosing one. */
function moduleSizes(
  paths: readonly string[],
  candidates: ReadonlySet<string>,
  least: number = MIN_MODULE_FILES,
): ReadonlyMap<string, number> {
  const sizes = new Map<string, number>();
  const add = (path: string, count: number): void => {
    const folder = enclosing(path).find((f) => candidates.has(f));
    if (folder !== undefined) {
      sizes.set(folder, (sizes.get(folder) ?? 0) + count);
    }
  };
  for (const path of paths) {
    add(path, 1);
  }
  const depth = (folder: string): number => folder.split('/').length;
  for (const folder of [...candidates].sort((a, b) => depth(b) - depth(a))) {
    const size = sizes.get(folder) ?? 0;
    if (size < least) {
      sizes.delete(folder);
      add(folder, size);
    }
  }
  return sizes;
}

function accepts(tier: Tier, sizes: readonly number[], considered: number): boolean {
  const covered = sizes.reduce((sum, size) => sum + size, 0);
  const enough = sizes.length >= (tier === 'top-folders' ? 3 : 2) && covered * 2 >= considered;
  // A folder that holds nearly everything says nothing about the parts of a project.
  const capped = tier === 'source-folders' || tier === 'top-folders';
  return enough && (!capped || sizes.every((size) => size * 5 <= considered * 4));
}

function named(tier: Tier, sizes: ReadonlyMap<string, number>, considered: number): DetectedLayout {
  const shared = new Map<string, number>();
  for (const folder of sizes.keys()) {
    const name = lower(lastSegment(folder));
    shared.set(name, (shared.get(name) ?? 0) + 1);
  }
  const modules = [...sizes]
    .map(([folder, size]) => {
      const last = lastSegment(folder);
      const full = (shared.get(lower(last)) ?? 0) > 1 || lower(last) === 'unsorted';
      return { folder, name: full ? folder : last, size };
    })
    .sort((a, b) => b.size - a.size || byText(a.name, b.name));
  return {
    grouping: {
      layout: tier,
      modules: modules.length,
      covered: modules.reduce((sum, m) => sum + m.size, 0),
      considered,
      examples: modules.slice(0, 2).map((m) => m.name),
    },
    moduleFolders: modules
      .map(({ folder, name }) => ({ folder, name }))
      .sort((a, b) => byText(a.folder, b.folder)),
  };
}

const consideredFiles = (commits: readonly WorkCommit[]): readonly Segments[] =>
  [...livePaths(commits)].map((path) => path.split('/')).filter(isConsidered);

/** The first of these tiers that is accepted. */
function accepted(files: readonly Segments[], tiers: typeof TIERS): DetectedLayout | undefined {
  const paths = files.map((segments) => segments.join('/'));
  for (const [tier, candidatesOf] of tiers) {
    const sizes = moduleSizes(paths, candidatesOf(files));
    if (accepts(tier, [...sizes.values()], files.length)) {
      return named(tier, sizes, files.length);
    }
  }
  return undefined;
}

/** Every candidate that holds a file, for a grouping a person asked for: no threshold applies. */
function asked(tier: Tier, files: readonly Segments[], candidates: ReadonlySet<string>): DetectedLayout {
  const paths = files.map((segments) => segments.join('/'));
  const sizes = moduleSizes(paths, candidates, 1);
  return sizes.size > 0 ? named(tier, sizes, files.length) : nothing(files.length);
}

function nothing(considered: number): DetectedLayout {
  return {
    grouping: {
      layout: 'none',
      modules: 0,
      covered: 0,
      considered,
      examples: [],
      reason: considered < MIN_CONSIDERED_FILES ? 'too-few-files' : 'no-clear-modules',
    },
    moduleFolders: [],
  };
}

/** `commits` as a `WorkHistory` holds them, newest first. */
export function detectLayout(commits: readonly WorkCommit[]): DetectedLayout {
  const files = consideredFiles(commits);
  return accepted(files, TIERS) ?? nothing(files.length);
}

/** Every folder with a manifest is a module, however small. */
export function detectPackages(commits: readonly WorkCommit[]): DetectedLayout {
  const files = consideredFiles(commits);
  return asked('packages', files, packageFolders(files));
}

/** The folder tiers of `Auto` without packages; when none is accepted, every top-level folder. */
export function detectFolders(commits: readonly WorkCommit[]): DetectedLayout {
  const files = consideredFiles(commits);
  const folderTiers = TIERS.filter(([tier]) => tier !== 'packages');
  return accepted(files, folderTiers) ?? asked('top-folders', files, new Set(contents(files, []).folders));
}

/** `moduleOf` for many paths over the same folders. */
export function moduleLookup(
  moduleFolders: readonly WorkModuleFolder[],
): (path: string) => string | undefined {
  const names = new Map(moduleFolders.map((m) => [m.folder, m.name]));
  return (path) => {
    const folder = enclosing(path).find((f) => names.has(f));
    return folder === undefined ? undefined : names.get(folder);
  };
}

/** The module with the deepest folder that holds the path. */
export function moduleOf(path: string, moduleFolders: readonly WorkModuleFolder[]): string | undefined {
  return moduleLookup(moduleFolders)(path);
}
