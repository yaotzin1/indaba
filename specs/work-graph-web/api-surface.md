# API surface contract: work-graph-web

> Draft until stage 3.

## Semver classification

**minor**: additions only.

## Public symbols added

`@indaba/core`: `layoutWorkGraph(graph, options)`, which returns positioned nodes and links; the exact types are fixed
at stage 3.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| CLI | `indaba graph --open` | new option |
| HTTP | `GET /api/v1/graph` | new, read-only, behind the server's token |
| Web route | `/graph` | new |

## Defaults introduced or changed

At most 400 nodes are drawn at once.
