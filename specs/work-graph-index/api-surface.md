# API surface contract: work-graph-index

> Draft until stage 3.

## Semver classification

**minor**: a new command, new exports, nothing changed.

## Public symbols added

`@indaba/core`:

```ts
export interface WorkCommit {
  readonly id: string;
  readonly time: number;            // seconds since the epoch, from git
  readonly subject: string;
  readonly trailers: Readonly<Record<string, readonly string[]>>;
  readonly parents: readonly string[];
  readonly files: readonly {
    readonly path: string;
    readonly from?: string;
    readonly changed?: number;
    readonly blob: string | null;    // the content after the commit, null when deleted
  }[];
}
export type WorkLinkKind = 'recorded' | 'guessed';
export type WorkRule = 'trailer' | 'spec-directory' | 'ticket' | 'scope' | 'merge' | 'unsorted';
export interface WorkFeature {
  readonly name: string;
  readonly commits: readonly { readonly id: string; readonly rule: WorkRule; readonly kind: WorkLinkKind }[];
}
export interface WorkFile { readonly path: string; readonly earlier: readonly string[]; readonly commits: readonly string[] }
export interface WorkPair { readonly a: string; readonly b: string; readonly count: number }
export interface WorkHistory {
  readonly head: string | null;      // null in a repository with no commit
  readonly commits: readonly WorkCommit[];
  readonly shallow: boolean;
  readonly stoppedAt: string | null; // the oldest commit read, when a bound cut the history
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
  readonly largeCommits: number;
}
export function buildWorkGraph(history: WorkHistory, options: { readonly project: string }): WorkGraph;
export function featuresOfFile(graph: WorkGraph, path: string): readonly WorkFeature[];
export function filesChangingWith(graph: WorkGraph, path: string): readonly WorkPair[];
export function featureByName(graph: WorkGraph, name: string): WorkFeature | undefined;
export function workGraphBetween(graph: WorkGraph, since?: number, until?: number): WorkGraph; // UTC seconds
```

`@indaba/engine`: `openWorkRepository`, `readWorkHistory`, `cachedWorkHistory`, `parseWorkLog`, `workPath`,
`NotAWorkRepository` and the two bounds. `Git.run` accepts `maxBytes`, `onTruncated` and `env`.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| CLI | `indaba graph [--file <path>] [--feature <name>] [--since <date>] [--until <date>] [--json]` | new |
| Commit trailer | `Indaba-Feature: <name>` | new, read only |

## Defaults introduced or changed

At most 20,000 commits are read, and a commit with more than 50 files adds no pair.
