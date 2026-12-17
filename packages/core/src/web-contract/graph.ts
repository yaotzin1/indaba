/** The work graph as the server sends it (specs/work-graph-web). Types only. */

export type WorkRuleName = 'trailer' | 'spec-directory' | 'merge' | 'ticket' | 'scope' | 'unsorted';

export interface WorkSummaryFeature {
  readonly name: string;
  readonly commits: number;
  readonly fileCount: number;
  /** Seconds since the epoch. */
  readonly firstTime: number;
  readonly lastTime: number;
  readonly rules: Readonly<Partial<Record<WorkRuleName, number>>>;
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
}

export interface WorkGraphResponse {
  /** Index of the folder shown, among `roots`. */
  readonly root: number;
  /** The folder names the server was started with. */
  readonly roots: readonly string[];
  readonly state: 'ok' | 'not_git_repository';
  readonly graph?: WorkGraphSummary;
}
