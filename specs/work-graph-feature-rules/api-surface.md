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

## 7. Slices 2 and 3: the contract

> **Status**: written with the core change on 2026-12-18. Sections 1 to 6 describe slice 1 and stay true where this
> section does not change them. The two builders are **A** (slice 2, choosing the grouping) and **B** (slice 3, rules of
> your own). A builder who needs a different shape or string asks the architect.
>
> **The core change was not compiled, tested or formatted.** Running a tool was not permitted in the architect's
> session. The builder who first runs the gates reports a failure in `packages/core` to the architect.

The change stays **major**: `WorkRule` and `WorkRuleName` gain `release` and `chosen`, and `WorkGrouping`,
`WorkGraphSummary` and `WorkGraphResponse` gain required fields. No dependency, event or span is added.

## 8. Who owns which file

A file that is not listed belongs to nobody and does not change. No builder edits `packages/core`.

| Owner | Files |
| :--- | :--- |
| A | `packages/engine/src/work-graph/history.ts`, `cache.ts` and `packages/engine/test/work-graph.test.ts` |
| A | `packages/cli/src/graph.ts`, `packages/cli/test/graph.test.ts` and `cli-reference.test.ts` |
| A | `packages/web/src/ui/WorkScreen.ts`, `ui/WorkGroupingPanel.ts` (new), `ui/WorkDetails.ts`, `ui/WorkList.ts`, `messages.ts`, `work-model.ts` and `styles.css` |
| A | every existing file of `packages/web/test` except `client.test.ts` |
| A | `docs/**`, `README.md`, `CHANGELOG.md`, `specs/DEPENDENCY_MAP.md` and this directory's `spec.md`, `tasks.md` and `review.md` |
| B | `packages/engine/src/work-graph/settings.ts` (new), `packages/engine/src/index.ts` and `packages/engine/test/work-graph-settings.test.ts` (new) |
| B | `packages/server/**` |
| B | `packages/cli/src/graph-provider.ts`, `server-loader.ts`, `ui.ts`, `main.ts` and `packages/cli/test/ui.test.ts` |
| B | `packages/web/src/client.ts`, `ui/WorkRules.ts` (new), `work-rules-messages.ts` (new), `packages/web/test/client.test.ts` and `work-rules.test.ts` (new) |

A imports `readWorkSettings`, `WorkRules` and `client.saveWorkSettings` from B, so A's `indaba graph` and web view
compile only after B's files are merged.

## 9. Core (done)

The shapes are in `web-contract/graph.ts` and `work-graph/model.ts`. The package exports these new names.

- Types: `WorkAssignment`, `WorkAssignmentKind`, `WorkGroupingChoice`, `WorkGroupingMode`, `WorkSettings`,
  `WorkSettingsResponse`, `WorkSettingsState`, `WorkSharedCount`, `WorkSummaryCommit` and `WorkTag`.
- Values: `parseWorkSettings(value: unknown): WorkSettings | undefined`, `DEFAULT_WORK_SETTINGS`,
  `MAX_WORK_SETTINGS_BYTES` (65536), `WORK_ASSIGNMENT_LIMIT` (500), `WORK_FEATURE_NAME_LIMIT` (80),
  `WORK_PATH_LIMIT` (400), `WORK_UNRELEASED` (`'unreleased'`) and `filesOfFeature(graph, feature)`.

`buildWorkGraph(history, { project, settings? })` takes the settings, and `WorkHistory.tags` is optional.
`WorkMember.paths` is present only when a commit is counted in several features. `WorkGraphSummary.unsortedCommits`
holds at most 200 commits, newest first.

### Behaviour

The first rule that applies wins.

| Mode | Rules in order |
| :--- | :--- |
| `auto` | commit choice, trailer, path choices, spec folder, project folder, merge, ticket, scope, `unsorted` |
| `specs` | commit choice, trailer, path choices, spec folder, `unsorted` |
| `folders`, `packages` | commit choice, path choices, project folder, `unsorted` |
| `releases` | the release only; no choice made by hand applies |

- A path belongs to the feature of its `file` choice, else of its deepest `folder` choice, else to its project folder.
  Path choices apply when the chosen feature holds strictly more than half of the paths that belong anywhere. Paths that
  belong nowhere do not vote.
- A choice matches the path a change had after its commit, and later renames are not followed.
- With `shared: 'each'`, a commit is a member of every feature its paths belong to, and `paths` divides its files. A
  file that belongs nowhere goes to the feature with most of the commit's files, ties by name. A commit choice and a
  trailer still give one feature.
- A release holds what its tag reaches and no earlier tag does, and the other commits are `unreleased`. Features are
  ordered `unreleased` first and then newest release first.
- `packages` takes every folder with a manifest. `folders` takes the accepted folder tier of `auto` without
  `packages`, and otherwise every top-level folder. Neither applies the 3-file minimum to what was asked for.
- With `auto`, a claimed merge commit reads no path, so only a commit choice or a trailer moves it off its branch's rules.
- `chosen`, `release` and `trailer` memberships are `recorded`, and every other one is `guessed`.

## 10. Engine

**A.** `readWorkHistory` returns `tags`, read with `for-each-ref refs/tags` through `runSafely`, at most 10000, newest
first. `commit` is the peeled object for an annotated tag. The cache key includes the tag list, `CACHE_VERSION` becomes
2 and the cached `tags` are validated.

**B.** `work-graph/settings.ts`, both exported from the engine, both taking `WorkRepository`:

```ts
export function readWorkSettings(
  repository: WorkRepository,
): Promise<{ readonly settings: WorkSettings; readonly state: 'none' | 'saved' | 'unreadable' }>;
/** False when nothing could be written safely. */
export function writeWorkSettings(repository: WorkRepository, settings: WorkSettings): Promise<boolean>;
```

The only path is `<repository.root>/.indaba/graph/settings.json`. Neither function throws for a file system problem.

- `.indaba` and `.indaba/graph` are each checked with `lstat` and must be real directories, never links.
- A file that git tracks came with the repository, so it is `unreadable` and is not overwritten.
- Reading gives `none` for a missing file. It gives `unreadable` with `DEFAULT_WORK_SETTINGS` for anything that is not a
  regular file, is larger than `MAX_WORK_SETTINGS_BYTES`, is not JSON or fails `parseWorkSettings`.
- Writing validates with `parseWorkSettings`, creates the two folders one level at a time and checks them again, writes
  a new temporary file with flag `wx` beside the target and renames it over the target. A failure removes the temporary
  file. Nothing else is written.

## 11. Server and its wiring (B)

`ServerOptions` changes, and `server-loader.ts` and `ui.ts` mirror it.

```ts
export type WorkGraphProvider = (root: string, settings: WorkSettings) => Promise<{ /* unchanged */ }>;
export interface WorkSettingsBackend {
  read(root: string): Promise<{ readonly settings: WorkSettings; readonly state: 'none' | 'saved' | 'unreadable' }>;
  write(root: string, settings: WorkSettings): Promise<'saved' | 'unsaved' | 'not_git_repository'>;
}
// ServerOptions gains: readonly graphSettings?: WorkSettingsBackend;
```

`graph-provider.ts` implements the backend with `openWorkRepository` and the engine functions, `workGraphOf` passes the
settings to `buildWorkGraph`, and `main.ts` hands both to `ui.ts`. A folder outside git reads as `none`.

- **`GET /api/v1/graph?root=n`** adds `settings` and `settingsState` to every answer. Without a backend they are the
  defaults and `none`. The `ETag` is built from the root and a hash of the whole body, and the shared read in progress
  is keyed by root and settings.
- **`PUT /api/v1/graph/settings?root=n`** is the only new request. Its body is a `WorkSettings` and nothing around it.
  It needs the token, the `Host` check and the same-origin check, and `methodsOf` allows only `PUT` there.

| Case | Answer |
| :--- | :--- |
| no backend or no such root or not a git repository | 404 `not_found` |
| not `application/json` | 415, as other requests |
| more than `MAX_WORK_SETTINGS_BYTES` | 413 `too_large` |
| not JSON | 400 `bad_request` |
| `parseWorkSettings` refuses it | 422 `invalid_settings`, `These settings are not allowed, so nothing was saved.` |
| written | 200 `{ "settingsState": "saved" }` |
| not written | 200 `{ "settingsState": "unsaved" }` |

After `unsaved` the server keeps those settings in memory for that root and answers `GET` with them and `unsaved` until
it stops or a later write succeeds. A log record never holds the body.

`cleanGraph` also passes `unsortedCommits[].subject` and `grouping.choices[].examples` through `sanitize`. `settings`
is sent as validated, because the page sends it back. `CONTRACT_VERSION` becomes `'1.9.0'`.

## 12. `indaba graph` (A)

Two options, both listed in `GRAPH_USAGE` and `docs/cli.md`, override the saved settings for this run and save nothing.

```
      --group <mode>      Group by auto, specs, folders, packages or releases (default: what the web view saved)
      --shared <count>    Count a commit that touches several features in one of them or in each: one, each
```

- The errors are `--group takes auto, specs, folders, packages or releases.` and `--shared takes one or each.`
- `--open` refuses both, and its message stays `--open takes only --workdir.`
- Saved assignments apply with either option. An unreadable file prints
  `The saved grouping could not be read, so Auto is used.` to stderr.
- File counts and file lists of a feature come from `filesOfFeature`.
- The grouping line of section 5 becomes the line of section 13.

## 13. Screen strings

### The grouping line (A, CLI and web)

`{n}` is the count, `{a} and {b}` are the examples (only `{a}` when there is one), and each noun is singular for 1.

| `mode` | Case | Exact text |
| :--- | :--- | :--- |
| `auto` | any | the three sentences of section 5 |
| `specs` | found | `Grouping by specs: {n} spec folders, such as {a} and {b}. A commit that states its feature keeps it.` |
| `specs` | none | `Grouping by specs: no spec folder was found, so only stated and chosen features are used.` |
| `folders`, `packages` | layout not `none` | `Grouping by {mode}: {n} {folders}, such as {a} and {b}, hold {covered} of {considered} files, not counting docs, tests and tooling folders.` |
| `folders` | `none` | `Grouping by folders: no folders were found, so only chosen features are used.` |
| `packages` | `none` | `Grouping by packages: no packages were found, so only chosen features are used.` |
| `releases` | found | `Grouping by releases: {n} releases, the newest {a}. Each holds the commits since the tag before it.` |
| `releases` | none | `Grouping by releases: there is no tag, so every commit is unreleased.` |

For `specs` and `releases`, `{n}` and the examples come from `grouping.choices`. With `shared: 'each'` and a mode other
than `releases`, add ` A commit that touches several features counts in each.`

### The panel (A, `messages.work`)

The title is `Grouping`, and the radio labels are `Auto`, `Specs`, `Folders`, `Packages` and `Releases`. Each has one
sentence from its `grouping.choices` entry.

| Mode | With examples | With `count` 0 |
| :--- | :--- | :--- |
| `auto` | `Auto uses what each commit says and where its files are, for example the folders {a} and {b}.` | `Auto uses what each commit says and where its files are. It found no project folders.` |
| `specs` | `Specs makes one feature of each folder under specs, for example {a} and {b}.` | `Specs makes one feature of each folder under specs. This project has none.` |
| `folders` | `Folders makes one feature of each main folder, for example {a} and {b}.` | `Folders makes one feature of each main folder. This project has none.` |
| `packages` | `Packages makes one feature of each folder with a package file, for example {a} and {b}.` | `Packages makes one feature of each folder with a package file. This project has none.` |
| `releases` | `Releases makes one group of each git tag, for example {a} and {b}.` | `Releases makes one group of each git tag. This project has no tag.` |

- Checkbox: `Count a commit that touches several features in each of them`.
- While saving: `Saving the grouping…`.
- `settingsState` `unreadable`: `The saved grouping could not be read, so Auto is used.`
- `settingsState` `unsaved`: `The grouping could not be saved. It applies until the server stops.`
- A failed request: `The grouping could not be changed.`
- Rule names: `release: 'release'` and `chosen: 'your choice'`. `ruleKind` gives `recorded` for both.

### Rules of your own (B, `rulesMessages` in `work-rules-messages.ts`)

| Use | Exact text |
| :--- | :--- |
| Panel title | `Your own rules` |
| Name input, folder search, button | `Feature name`, `Find a folder`, `Add feature` |
| Sorting title | `Sort what is unsorted` |
| Its three lists | `Files`, `Folders`, `Commits` |
| Target input, button | `Give to feature`, `Assign` |
| List of assignments, button | `Your choices`, `Undo` |
| Kind of an assignment | `folder`, `file`, `commit` |
| Empty | `Nothing is unsorted.` and `You have made no choices.` |
| Bad name | `Give a name of 1 to 80 characters other than unsorted.` |
| Nothing picked | `Pick at least one folder.` and `Pick at least one entry.` |
| Limit reached | `There is room for no more choices.` |
| Mode `releases` | `Your own rules do not apply while grouping by releases.` |

## 14. The web view

The components are fixed, so that A can mount B's one.

```ts
// A: ui/WorkGroupingPanel.ts
export function WorkGroupingPanel(props: {
  readonly grouping: WorkGrouping;
  readonly settings: WorkSettings;
  readonly busy: boolean;
  readonly onChange: (settings: WorkSettings) => void;
}): ReactElement;
// B: ui/WorkRules.ts
export function WorkRules(props: {
  readonly summary: WorkGraphSummary;
  readonly settings: WorkSettings;
  readonly busy: boolean;
  readonly onChange: (settings: WorkSettings) => void;
}): ReactElement;
// B: client.ts, on Client; it throws ApiFailure for any answer but 200
saveWorkSettings(root: number, settings: WorkSettings): Promise<WorkSettingsResponse>;
```

- **A.** `WorkScreen` shows the grouping line, then `WorkGroupingPanel` and `WorkRules`, each in a closed `<details>`
  whose summary is the panel title, then the toolbar. On `onChange` it calls `saveWorkSettings`, reads `workGraph`
  again and keeps the old picture until the answer arrives. It shows the panels also when the graph has no features.
- **B.** `client.workGraph` refuses an answer unless the new fields have their types: `parseWorkSettings(settings)`
  succeeds, `settingsState` is one of the four, `grouping.mode`, `shared` and `choices` are valid and
  `unsortedCommits` is valid. `reason` is present exactly when `mode` is `auto` and `layout` is `none`.
- **B.** `WorkRules` never changes `grouping` or `shared`. A new assignment replaces one with the same `kind` and
  `target`, and `Undo` removes it. It checks a new list with `parseWorkSettings` and its size against
  `MAX_WORK_SETTINGS_BYTES` before `onChange`.
- **B.** The folders offered are every folder of `summary.files`, at most 100 matches at a time. The unsorted files are
  those that touch the feature `unsorted`, and the unsorted folders are the folders of those files. A commit row shows
  seven characters of the id, the day and the subject.
- **A** styles the classes `work-rules-panel`, `work-rules-row` and `work-rules-list`, which B uses. `work-rules` is
  already taken.

## 15. Known limits

- A path the server had to clean is sent cleaned, so a choice made for it does not match.
- Two served folders of one repository share one settings file.

## Slice 3b: the period (AC-18)

This is a minor addition. `GET /api/v1/graph` takes the optional `since` and `until` days (`YYYY-MM-DD`, UTC, both
included), and answers `422 invalid_period` for a text that is no day or for days in the wrong order. The contract
becomes 1.10.0. `WorkGraphProvider` of `@indaba/server` takes an optional third argument, `WorkPeriod`
(`since?` and `until?` in seconds since the epoch), and the command line narrows the graph with `workGraphBetween`.

A feature that a rule names and that holds no commit is added by the page with zero counts, so that it is drawn. The
majority rule of section 9 is unchanged, so such a rule still moves no commit.
