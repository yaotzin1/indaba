# API surface: work-graph-feature-rules

> **Status**: the contract between the three builders of slice 1 (2026-12-18). The builders are **core**, **surfaces**
> and **docs**. A builder who needs a different shape or string asks the architect and does not change it alone.

## 1. Semver

The change is **major**: the default grouping changes, and `WorkRule` and `WorkRuleName` gain a member. The new types
and fields come with it. `WorkGraph.version` and `WorkGraphSummary.version` stay `1`. The engine cache holds raw
records, so it needs no new version. No CLI option is added, and slice 1 writes no setting.

## 2. Who owns which file

| Owner | Files |
| :--- | :--- |
| core | `packages/core/**`, including `src/work-graph/auto-layout.ts` (new), `src/work-graph/model.ts`, `src/work-graph/summary.ts`, `src/web-contract/graph.ts`, `src/web-contract/index.ts`, `src/index.ts` and `test/**` |
| surfaces | `packages/cli/**`, `packages/web/**` and `packages/server/**`, with their tests |
| docs | `docs/**` (with both playbooks), `README.md`, `CHANGELOG.md`, `specs/DEPENDENCY_MAP.md`, `specs/work-graph-index/spec.md` (AC-02) and this directory's `review.md` and `tasks.md` |
| nobody | `packages/engine/**`, `packages/runners/**`, `packages/tui/**`, `scripts/**` |

`src/work-graph/layout.ts` and `layout-types.ts` draw the radial picture. They are unrelated to the folder layout and
do not change. The new names below say `Grouping` or `Module` so that they do not collide with `WorkLayout`.

The surfaces code compiles only against the core change, so it is verified after that change is merged.

## 3. Core: types

In `web-contract/graph.ts`:

```ts
export type WorkRuleName = 'trailer' | 'spec-directory' | 'layout' | 'merge' | 'ticket' | 'scope' | 'unsorted';

export type WorkGroupingLayout = 'packages' | 'containers' | 'source-folders' | 'top-folders' | 'none';

export type WorkGroupingReason = 'too-few-files' | 'no-clear-modules';

/** Which project folders `Auto` took as features, and why. The numbers describe the whole history read. */
export interface WorkGrouping {
  readonly layout: WorkGroupingLayout;
  /** How many modules; 0 when `layout` is `none`. */
  readonly modules: number;
  /** Considered files that lie in a module; 0 when `layout` is `none`. */
  readonly covered: number;
  readonly considered: number;
  /** The names of the two modules with the most considered files, ties by name; empty when `layout` is `none`. */
  readonly examples: readonly string[];
  /** Present exactly when `layout` is `none`. */
  readonly reason?: WorkGroupingReason;
}

export interface WorkGraphSummary {
  // every existing field, unchanged
  readonly grouping: WorkGrouping;
}
```

In `work-graph/model.ts`, which imports `WorkGrouping` as a type from the web contract:

```ts
export type WorkRule = 'trailer' | 'spec-directory' | 'layout' | 'merge' | 'ticket' | 'scope' | 'unsorted';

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
  readonly kind: WorkLinkKind; // 'layout' gives 'guessed'
  /**
   * The commit's files that lie in a module, in the order of `commit.files`, whatever rule assigned the commit.
   * Absent when there are none, and on a claimed merge commit.
   */
  readonly fileModules?: readonly WorkFileModule[];
}

export interface WorkGraph {
  // every existing field, unchanged
  readonly grouping: WorkGrouping;
  /** Sorted by `folder`; empty when `grouping.layout` is `none`. */
  readonly moduleFolders: readonly WorkModuleFolder[];
}
```

`src/index.ts` and `web-contract/index.ts` export the types `WorkGrouping`, `WorkGroupingLayout` and
`WorkGroupingReason`. `src/index.ts` also exports the types `WorkModuleFolder` and `WorkFileModule`.

The signatures of `buildWorkGraph`, `workGraphBetween` and `summarizeWorkGraph` do not change.
`workGraphBetween` reuses `graph.grouping` and `graph.moduleFolders` and never detects again, through an unexported
helper in `model.ts`. `summarizeWorkGraph` passes `grouping` through and leaves out `moduleFolders` and `fileModules`.

`auto-layout.ts` is internal and is not exported from the package:

```ts
export interface DetectedLayout {
  readonly grouping: WorkGrouping;
  readonly moduleFolders: readonly WorkModuleFolder[];
}
/** `commits` as a `WorkHistory` holds them, newest first. */
export function detectLayout(commits: readonly WorkCommit[]): DetectedLayout;
/** The module with the deepest folder that holds the path. */
export function moduleOf(path: string, moduleFolders: readonly WorkModuleFolder[]): string | undefined;
```

## 4. Core: behaviour

### Detection

All comparisons of folder and file names in this subsection ignore case unless it says otherwise.

1. **Live paths.** Fold the commits oldest first. Within one commit, remove every `from`, then add every `path` whose
   `blob` is not null and remove every `path` whose `blob` is null.
2. **Considered files** are the live paths without those that have a segment starting with `.`, or a segment equal to
   `vendor node_modules third_party dist build out target coverage docs doc specs test tests __tests__ spec fixtures
   examples scripts`, or a folder segment ending in `.Tests` or `.Test`.
3. **Candidates** come from the considered files only. The first accepted tier wins, in this order.

| Tier | Candidate module folders |
| :--- | :--- |
| `packages` | every folder below the root that directly holds `package.json`, `composer.json`, `go.mod`, `Cargo.toml`, `pyproject.toml`, `pom.xml`, `build.gradle`, `build.gradle.kts` or `*.csproj` |
| `containers` | the child folders of every folder named `packages apps modules services libs plugins components features domains bundles crates addons` whose own path has at most four segments; `services` and `components` do not count below a `src`, `app` or `lib` segment |
| `source-folders` | the child folders of the top-level `src`, `app` and `lib`; while such a root holds exactly one folder and no file, detection descends into that folder, and this repeats |
| `top-folders` | the top-level folders |

4. In `source-folders` and `top-folders` only, these folder names are never modules: `controllers models views helpers
   utils util common shared core config http providers middleware resources routes database migrations public assets
   static types interfaces src app lib bin include console jobs events listeners mail notifications exceptions services
   repositories entities enums policies requests commands handlers components hooks pages styles`.
5. A file belongs to its deepest candidate. A candidate with fewer than 3 files is not a module, and its files go to
   the enclosing candidate, deepest first.
6. A tier is accepted when it has at least 2 modules (3 for `top-folders`) and `covered * 2 >= considered`. In
   `source-folders` and `top-folders` it also needs every module to have `files * 5 <= considered * 4`.
7. A module is named by its last folder segment as written. When two modules share that name, or the name is
   `unsorted`, each such module is named by its full folder path.
8. When no tier is accepted, `layout` is `none`. The reason is `too-few-files` when `considered < 6` (an empty history
   included) and `no-clear-modules` otherwise.

### Assignment

The first rule that applies wins: `trailer`, `spec-directory`, `layout`, `merge`, `ticket`, `scope`, `unsorted`. A
commit belongs to exactly one feature. Equal names from different rules are one feature.

- **`layout`** applies when one module holds strictly more than half of the commit's paths that lie in modules. Each
  change votes with its `path`, deleted files included, and later renames are not followed. A file inside a module
  votes even when detection did not consider it, such as a test. The rule is skipped for a claimed merge commit (more
  than one parent, and `mergeGroups` holds its id).
- **`merge`** and **`scope`** skip an excluded name, and the commit falls through to the next rule. No outer merge is
  searched. `mergeGroups` does not change. The `trailer`, `spec-directory` and `layout` names are never excluded.

A name is excluded, ignoring case, when any line of this table matches.

| Test | `merge` | `scope` |
| :--- | :---: | :---: |
| It is `release releases docs doc ci cd deps deps-dev dependencies build chore test tests lint style config main master` | yes | yes |
| It is `develop development dev trunk next staging production prod` | yes | no |
| Its first segment before `/` is `release releases hotfix version dependabot renovate` | yes | yes |
| It matches `^v?\d+(\.(\d+\|x))+$` | yes | yes |
| It is the fallback `merge <7 hex digits>` | yes | no |

This table is slightly wider than the lists in `plan.md`, because AC-03 of `spec.md` forbids `docs`, `ci` and `deps` as
a merged branch and `main` and `release/1.4.5` as a scope. `demo` is not excluded.

## 5. Surfaces

### The grouping sentence

`indaba graph` and the web view show the same sentence. `{n}` is `modules`, `{a}` and `{b}` are the two `examples`,
and `{covered}` and `{considered}` are the counts, written as plain digits.

| Case | Exact text |
| :--- | :--- |
| `layout` is not `none` | `Auto grouping: {n} {folders}, such as {a} and {b}, hold {covered} of {considered} files, not counting docs, tests and tooling folders. Other rules also apply.` |
| `too-few-files` | `Auto grouping: no project folders are used, because there are fewer than 6 files to judge, not counting docs, tests and tooling folders. Other rules still apply.` |
| `no-clear-modules` | `Auto grouping: no project folders are used, because no clear set of modules was found. Other rules still apply.` |

| `layout` | `{folders}` |
| :--- | :--- |
| `packages` | `packages` |
| `containers` | `module folders` |
| `source-folders` | `source folders` |
| `top-folders` | `top-level folders` |

No surface calls a folder a technical layer.

### `indaba` (`cli/src/graph.ts`)

- The overview prints the sentence as its second line, directly under `{project}: … commits, … features, … files` and
  before the blank line. An empty history, `--file` and `--feature` print no sentence in text.
- The example names pass through `shown()`.
- The guessed list keeps the rule ids, so it reads `(guessed: layout)`.
- `--json` without `--file` or `--feature` prints the whole `WorkGraph`, which now holds `grouping`, `moduleFolders`
  and each member's `fileModules`. `--file --json` prints `{ version, path, grouping, features, pairs }`, and
  `--feature --json` prints `{ version, grouping, feature }`.
- `GRAPH_USAGE` does not change.

### `@indaba/web`

- `messages.work.grouping: (grouping: WorkGrouping): string` returns the sentence above.
- The names in `messages.work.rule` gain `layout: 'project folder'`, so a feature shows `project folder, guessed: 3`.
- `WorkScreen` shows `<p className="muted work-grouping">` with the sentence directly above the toolbar, in both the
  picture and the list view. `styles.css` may style `.work-grouping`.
- `isWorkGraph` in `client.ts` refuses a graph unless `grouping` is a record in which `layout` is a
  `WorkGroupingLayout`, `modules`, `covered` and `considered` are counts, `examples` is at most two strings, and
  `reason` is a `WorkGroupingReason` when `layout` is `none` and absent otherwise.

### `@indaba/server`

- `cleanGraph` passes every string of `grouping.examples` through `sanitize`.
- `CONTRACT_VERSION` becomes `'1.8.0'`, and the tests that expect `'1.7.0'` follow. The page's `CONTRACT_MAJOR` does
  not change.

## 6. Docs

- The order of the rules is: `Indaba-Feature:` trailer, `specs/<name>/`, project folder, merged branch, ticket, commit
  scope, `unsorted`.
- `docs/work-graph.md` currently names the trailer `Feature:`. The code reads **`Indaba-Feature:`**, so the page and
  its example are corrected.
- `docs/work-graph.md` explains how to work with git (AC-11): the trailer, spec folders, branch names, commit scopes and
  one feature per commit. It states the limits listed in `plan.md`.
- `docs/cli.md` shows the grouping sentence and the new JSON fields.
- Quoted interface text is copied from section 5.

## 7. Later slices (not built now)

Slice 2 adds a grouping option to `indaba graph`, a grouping argument of the model and a query parameter of the graph
request. It can count a shared commit in each feature from `fileModules`. Slice 3 adds a server request that saves
settings under `.indaba/graph/`.
