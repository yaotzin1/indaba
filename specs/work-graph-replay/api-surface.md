# API surface contract: work-graph-replay

> Draft until stage 3.

## Semver classification

**minor**: one new pure function and a control in the web view.

## Public symbols added

`@indaba/core`: `visibleAt(graph, position): ReadonlySet<string>`, the node ids of the whole graph that exist at a position.

## Workflow schema, CLI, events and attributes

None.

## Defaults introduced or changed

The view opens at the newest commit and does not play by itself.
