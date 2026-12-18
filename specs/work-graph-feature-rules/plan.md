# Plan: work-graph-feature-rules, slice 1

> **Status**: from the team debate of 2026-12-18; all thresholds and name lists are unmeasured.

## Decisions

I accept QA's five changes. The one design for slice 1 is below, and all its thresholds and name lists are still unmeasured.

1. **Order:** The first rule that applies wins: trailer, `specs/<name>/`, layout, merge, ticket, scope, then `unsorted`. Detection is a pure, path-only module, `core/src/work-graph/auto-layout.ts`.

2. **Tiers:** Detection takes the first accepted tier of `packages`, `containers`, `source-folders` and `top-folders`, and otherwise answers `none`.
   - The single-folder descent under a source root repeats.
   - A container path may have up to four segments.
   - `services` and `components` are not containers anywhere below a `src`, `app` or `lib` segment.

3. **Dropped and layer folders:** The architecture's lists apply, and `*.Tests` and `*.Test` folders are also dropped. The layer list gains `console jobs events listeners mail notifications exceptions services repositories entities enums policies requests commands handlers components hooks pages styles`, and it applies only to the last two tiers.

4. **Thresholds:** A module needs 3 considered files. A tier needs 2 modules (3 for `top-folders`) holding at least 50% of those files. The 80% ceiling applies only to the last two tiers. A nested module that is too small gives its files to the enclosing module.

5. **Assignment:** Each commit has one feature, and the winning module holds strictly more than half of the commit's paths that lie in modules.
   - Tests inside a module vote for it.
   - Each change votes with the path it had after that commit, and later renames are not followed.
   - A claimed merge commit skips the layout rule.
   - Old commits of a deleted or renamed module fall to the later rules.

6. **Names:** A module takes its folder name, or its full path when the name is shared or is `unsorted`. Excluded merge and scope names fall through to the next rule without searching for an outer merge. `mergeGroups` is unchanged, and `demo` stays allowed unless the maintainer excludes it.

7. **Time spans:** The layout is detected once from the whole history read and passed into `workGraphBetween`.

8. **Data:** `grouping` holds `layout`, `modules`, `covered`, `considered`, up to two `examples` and, for `none`, a `reason`.
   - `too-few-files` means fewer than 6 considered files, and every other `none` is `no-clear-modules`.
   - The examples are the two modules with the most files, with ties broken by name.
   - `summary.ts`, `web-contract` and the web shape check carry and validate the object.

9. **Surfaces:** The CLI prints one grouping line and adds `grouping` to `--json`. The web view shows the same line above the toolbar and names the rule "project folder".
   - The line reads like "212 of 240 files, not counting docs, tests and tooling folders".
   - It says that other rules also apply, and it never claims that folders are technical layers.
   - The panel, custom features and settings wait for slices 2 and 3, so slice 1 writes nothing.

10. **Semver:** The change is major, and the JSON `version` stays 1. The implementer checks whether the cache's grouping-rule version must be bumped.

11. **Spec and documentation:**
    - Before code, AC-01 says "the default is `Auto`" and defines the order, the layout and multi-module commits.
    - AC-02 defines the data shape, AC-03 covers merge names, and C-05 changes to one feature per commit.
    - `api-surface.md` and `review.md` are written.
    - The slice also updates `docs/` (including `docs/cli.md`), the README, both playbooks, `CHANGELOG.md` and `DEPENDENCY_MAP.md`, and the site build passes.

12. **Tests:** QA's section 3 list applies, adjusted to these decisions, with observed runs recorded on this repository and on a large layered monolith.

**The maintainer must confirm C-05 (one feature per commit) before any code is written.**

The spec should record these limits:

- A commit that spans two modules lists all its files under one feature.
- A layered monolith may stay mostly `unsorted` until slice 3.
- The added layer names can hide a real product area under `src/`.
- Sample folders such as `demo/` or `sandbox/` can become modules.
- A very small package can fill the second module slot.
- A top-level folder named `unsorted` would still collide with the reserved name, because its full path is the same word.

I read the three documents and `model.ts` in this round. I ran no tests and changed no file.

C-05 is confirmed: one feature per commit by default. The model also records which module each file of a commit lies
in, so that a later slice can count a shared commit in each feature with its own files.

## Layout detection

Where this section and the decisions differ, the decisions win.

A new pure module, `packages/core/src/work-graph/auto-layout.ts`. It reads only paths from the commit records.

1. **Live paths.** Fold the commits oldest first: add each `path`, remove each `from`, and remove a path whose
   `blob` is null.
2. **Considered files.** Drop a path with any segment (compared in lower case) that starts with `.` or is one of
   `vendor node_modules third_party dist build out target coverage docs doc specs test tests __tests__ spec
   fixtures examples scripts`.
3. **Try the tiers in this order, and take the first that is accepted.**

| Tier | Candidate module folders |
| :--- | :--- |
| `packages` | every folder below the root that directly holds `package.json`, `composer.json`, `go.mod`, `Cargo.toml`, `pyproject.toml`, `pom.xml`, `build.gradle`, `build.gradle.kts` or `*.csproj`; a nested one wins over its parent for its own files |
| `containers` | the child folders of any folder, at depth 3 or less, named `packages apps modules services libs plugins components features domains bundles crates addons` |
| `source-folders` | the child folders of `src/`, `app/` and `lib/`; a source root whose only content is one folder is descended into |
| `top-folders` | the top-level folders |

4. **Layer names are never modules** in the last two tiers: `controllers models views helpers utils util common
   shared core config http providers middleware resources routes database migrations public assets static types
   interfaces src app lib bin include`.
5. **A module** holds at least 3 considered files. **A tier is accepted** when it has at least 2 modules (3 for
   `top-folders`), the modules hold at least 50% of the considered files, and no module holds more than 80%.
6. **Name.** A module is named by its last folder name. When two modules share it, both are named by their path.
7. When no tier is accepted, the layout is `none` and only the other rules apply.

A layered monolith (`app/Http`, `app/Models`) correctly ends as `none`, because its folders are not features.

## Excluded names

These apply to the `merge` and `scope` rules only; a trailer, a spec folder and a module are taken as they are.
An excluded name makes the commit **fall through** to the next rule rather than become `unsorted`. The comparison
ignores case.

- **Merge:** the branches `main master develop development dev trunk next staging production prod`; a branch whose
  first segment is `release`, `releases`, `hotfix`, `version` or `dependabot`, `renovate`; a version such as
  `v1.2` or `2.0.x`; and the fallback name `merge <id>`.
- **Scope:** `release releases docs doc ci cd deps deps-dev dependencies build chore test tests lint style config`.

`demo` is not listed, because it can be a real product part; the spec mentions it, so the maintainer may add it.
`mergeGroups` itself does not change, since the file skip depends on it.

## Files to change

| File | Change |
| :--- | :--- |
| `core/src/work-graph/auto-layout.ts` (new) | `detectLayout(commits)`, `moduleOf(path, layout)` |
| `core/src/work-graph/model.ts` | the `layout` rule, the excluded names, `WorkGraph.grouping`; `workGraphBetween` reuses the whole graph's layout, so a time span does not regroup |
| `core/src/work-graph/summary.ts`, `web-contract/graph.ts` | pass `grouping` through; add `'layout'` to `WorkRuleName` |
| `core/src/index.ts` | export the new type |
| `cli/src/graph.ts` | print one line with the grouping and its reason; include `grouping` in `--json` |
| `web/src/messages.ts`, `web/src/ui/WorkScreen.ts` | name the `layout` rule ("folder layout") and show the same line |
| docs, `CHANGELOG.md`, `specs/work-graph-index` AC-02 | state the new order |

`grouping` is `{ layout: 'packages'|'containers'|'source-folders'|'top-folders'|'none', modules, covered,
considered }`. The interface words the reason from these numbers, for example "packages: 6 modules hold 212 of
240 files". The engine, its cache (it holds raw records) and the server need no change.

**Tests:** one fixture per tier and each threshold edge, majority and tie, each excluded name falling through,
a time span keeping the layout, and the same records giving the same graph.
