# API surface contract: work-graph-web

> Immutable during stage 6. Agreed by a two-agent debate (run `quick_e2e73333`, 2026-12-17).

## Semver classification

**minor**: additions only.

## Public symbols added

`@indaba/core`: the types of `web-contract/graph.ts` and `work-graph/layout-types.ts`, and two pure functions:

```ts
export function summarizeWorkGraph(graph: WorkGraph): WorkGraphSummary;                 // work-graph/summary.ts
export function layoutWorkGraph(summary: WorkGraphSummary, options?: WorkLayoutOptions): WorkLayout; // work-graph/layout.ts
```

`summarizeWorkGraph`: `features` keep the graph's order; `fileCount` counts files with a commit of the feature; `rules`
counts commits per rule; `files` keep the graph's order; `with` holds at most five partners with a count of at least 2,
highest first.

## Layout rules

- The project is at `(0,0)`, radius 26, `unit: 'commits'`, `count` is `commitCount`.
- **Named features** are all but `unsorted`. A file is **shared** when at least `clamp(ceil(0.15 * named), 6, 16)` named
  features touched it.
- Named features are ranked by commits, then `fileCount`, then name. The first 36 are drawn; the rest fold into
  `group:features` (`unit: 'features'`).
- Inner ring, radius 235, equal sectors, clockwise from the top, by `(firstTime, name)`, followed by the groups
  `group:features`, `group:unsorted` and `group:shared`. An empty group is left out, except that `group:unsorted` is
  drawn whenever `unsorted` has commits.
- A feature's radius is `5 + round(8 * sqrt(fileCount / max(1, largestFileCount)))`; a group's is 13.
- Each non-shared file sits once, under the drawn feature that touched it most (ties: ring order). Its weight is its
  commits in that feature divided by the number of features that touched it. A feature shows its `filesPerFeature`
  heaviest and `more:files:<feature>` for the rest. Outer ring radius 425; file radius `min(6, 3 + round(sqrt(commits)))`;
  `more` radius 6.
- A non-shared file with no drawn owner is counted once in `group:unsorted` if `unsorted` touched it, and otherwise in
  `more:files:group:features`.
- Other drawn features that touched a drawn file link to it as `secondary`.
- **Open** (inner-ring ids only): its sector is `max(90°, 360°/slots)` (all of it when alone), the others share the
  rest. It shows up to 60 children on arcs of radius 395, 430 and 465, then `more:`. An opened feature claims every
  non-shared file it touched, keeping the ids, and the previous owner keeps a `secondary` link. An opened
  `group:features` shows folded features, `more:features:group:features` for the rest, and keeps
  `more:files:group:features`.
- **Focus** overrides `open`: the node at `(0,0)`, up to `min(60, maxNodes - 2)` neighbours at radius 300, then
  `more:features:<id>` and `more:files:<id>`. A feature's neighbours are its files; a file's are its features and its
  `with` files (link kind `cochange`); `group:shared` and `group:unsorted` show their files, `group:features` its
  features. `project` or an unknown id gives the overview.
- `nodes.length <= maxNodes`: features are capped first, opened children second, `filesPerFeature` last.
- Invariants: drawn feature nodes + `folded.features` = named features; drawn file nodes + `folded.files` +
  `folded.shared` = all files. At rest `folded.shared` is `group:shared`'s count, and `folded.files` is the `more` counts
  with `unit: 'files'` plus `group:unsorted`'s count.
- Coordinates are rounded to two decimals, so the same input gives the same output.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| CLI | `indaba graph --open` | new option: starts the web view on the graph |
| HTTP | `GET /api/v1/graph?root=<index>` | new, read-only, behind the token; `WorkGraphResponse`; `ETag` of the head, 304 |
| Web route | `/graph` | new |
| Contract | `CONTRACT_VERSION` | `1.6.0` to `1.7.0` |

`ServerOptions.graph?: (root: string) => Promise<{ state: 'ok' | 'not_git_repository'; graph?: WorkGraphSummary }>`.
The server starts no process; concurrent requests for one root share one call.

## Defaults introduced or changed

At most 400 nodes are drawn. Pinch zoom, filters (US-02) and reload on window focus (C-02) are deferred.
