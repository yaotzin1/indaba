/** The work graph as the server sends it (specs/work-graph-web). Types only. */

export type WorkRuleName =
  | 'trailer'
  | 'spec-directory'
  | 'layout'
  | 'merge'
  | 'ticket'
  | 'scope'
  | 'unsorted'
  | 'release'
  | 'chosen';

export type WorkGroupingLayout = 'packages' | 'containers' | 'source-folders' | 'top-folders' | 'none';

export type WorkGroupingReason = 'too-few-files' | 'no-clear-modules';

/** How the commits are grouped into features. */
export type WorkGroupingMode = 'auto' | 'specs' | 'folders' | 'packages' | 'releases';

/** Whether a commit that touches several features counts in one of them or in each, with its own files. */
export type WorkSharedCount = 'one' | 'each';

export type WorkAssignmentKind = 'folder' | 'file' | 'commit';

/** One choice made by hand. Removing it undoes it. */
export interface WorkAssignment {
  readonly kind: WorkAssignmentKind;
  /** A path relative to the repository with `/` separators, or a full commit id. */
  readonly target: string;
  /** The name of the feature it goes to. */
  readonly feature: string;
}

/** What is saved for a project in `.indaba/graph/settings.json`. */
export interface WorkSettings {
  readonly version: 1;
  readonly grouping: WorkGroupingMode;
  readonly shared: WorkSharedCount;
  readonly assignments: readonly WorkAssignment[];
}

/**
 * `none`: nothing is saved. `saved`: the settings are what the file holds. `unreadable`: the file is damaged, so `Auto`
 * is used. `unsaved`: the settings could not be written and apply until the server stops.
 */
export type WorkSettingsState = 'none' | 'saved' | 'unreadable' | 'unsaved';

/** The answer to `PUT /api/v1/graph/settings`, whose body is a `WorkSettings`. */
export interface WorkSettingsResponse {
  readonly settingsState: 'saved' | 'unsaved';
}

/** What one grouping would find in this project, for the sentence that describes it. */
export interface WorkGroupingChoice {
  readonly mode: WorkGroupingMode;
  /** Modules, spec folders or releases found. */
  readonly count: number;
  /** At most two names from the project. */
  readonly examples: readonly string[];
}

/**
 * The grouping in use. `layout`, `modules`, `covered`, `considered` and `examples` describe the project folders taken
 * by `auto`, `folders` or `packages`; with `specs` and `releases` the layout is `none` and the numbers are 0. All of it
 * describes the whole history read.
 */
export interface WorkGrouping {
  readonly mode: WorkGroupingMode;
  readonly shared: WorkSharedCount;
  /** One entry per mode, in the order auto, specs, folders, packages, releases. */
  readonly choices: readonly WorkGroupingChoice[];
  readonly layout: WorkGroupingLayout;
  /** How many modules; 0 when `layout` is `none`. */
  readonly modules: number;
  /** Considered files that lie in a module; 0 when `layout` is `none`. */
  readonly covered: number;
  readonly considered: number;
  /** The names of the two modules with the most considered files, ties by name; empty when `layout` is `none`. */
  readonly examples: readonly string[];
  /** Present exactly when `mode` is `auto` and `layout` is `none`. */
  readonly reason?: WorkGroupingReason;
}

export interface WorkSummaryFeature {
  readonly name: string;
  readonly commits: number;
  readonly fileCount: number;
  /** Seconds since the epoch. */
  readonly firstTime: number;
  readonly lastTime: number;
  readonly rules: Readonly<Partial<Record<WorkRuleName, number>>>;
}

export interface WorkSummaryCommit {
  readonly id: string;
  /** Seconds since the epoch. */
  readonly time: number;
  readonly subject: string;
}

export interface WorkSummaryFile {
  readonly path: string;
  readonly earlier?: readonly string[];
  /** Index into `features`, and how many of its commits changed this file. */
  readonly touches: readonly (readonly [feature: number, commits: number])[];
  /** At most five other files it changed with at least twice: index into `files`, and how often. */
  readonly with?: readonly (readonly [file: number, count: number])[];
}

export interface WorkGraphSummary {
  readonly version: 1;
  readonly project: string;
  readonly head: string | null;
  readonly shallow: boolean;
  readonly stoppedAt: string | null;
  readonly commitCount: number;
  readonly largeCommits: number;
  readonly features: readonly WorkSummaryFeature[];
  readonly files: readonly WorkSummaryFile[];
  readonly grouping: WorkGrouping;
  /** The newest commits of `unsorted`, at most 200, so that a person can give them a feature. */
  readonly unsortedCommits: readonly WorkSummaryCommit[];
}

export interface WorkGraphResponse {
  /** Index of the folder shown, among `roots`. */
  readonly root: number;
  /** The folder names the server was started with. */
  readonly roots: readonly string[];
  readonly state: 'ok' | 'not_git_repository';
  readonly graph?: WorkGraphSummary;
  /** The settings the graph was built with. */
  readonly settings: WorkSettings;
  readonly settingsState: WorkSettingsState;
}
