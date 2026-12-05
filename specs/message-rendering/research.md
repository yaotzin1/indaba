# Research: message-rendering

## R-01 The diagram library and its licences (C-08, AC-21)

**Mermaid 12** (12.4.1, the latest on 2026-12-05) depends directly on `elkjs`, licensed `EPL-2.0 OR GPL-3.0-or-later`.
Neither is MIT-compatible in the sense the project uses (permissive, no copyleft), so Mermaid 12 is refused while it keeps
that dependency.

**Mermaid 11.17.2** has no `elkjs`. Installed alone on 2026-12-05 (`npm install --ignore-scripts mermaid@11.17.2` in an
empty folder), it brings 113 packages. Their `license` fields, counted by a script that walks `node_modules`:

| Licence | Packages | Which |
| :--- | ---: | :--- |
| MIT | 70 | |
| ISC | 33 | the `d3-*` family and others |
| BSD-3-Clause | 6 | `d3-ease`, `d3-sankey`, `d3-array@2`, `d3-path@1`, `d3-shape@1`, `rw` |
| Apache-2.0 | 1 | `@chevrotain/types` |
| MPL-2.0 OR Apache-2.0 | 1 | `dompurify` (used under Apache-2.0) |
| Unlicense | 1 | `robust-predicates` |
| no `license` field | 1 | `khroma`, whose `license` file is the MIT licence |

Apache-2.0 was accepted by the maintainer for this bundle on 2026-12-05. **The Unlicense** (`robust-predicates`) is a
public-domain dedication, more permissive than MIT, but it is not on the list of AC-21; it is named here for the
maintainer to accept with the plan. No package under a copyleft licence is in the tree.

The count is of one install on one day. The tree is checked again when the dependency is added (task T-40), against the
lockfile that is committed, and the result replaces this table if it differs.

## R-02 What the licences ask of a bundled copy

MIT, ISC, BSD and Apache-2.0 each ask that the licence text (and, for Apache-2.0, any `NOTICE` file) goes with a copy
that is redistributed. The page of `indaba ui` is a bundle inside `@indaba/server`'s npm tarball, so it is a
redistributed copy. Today the page bundles React, React DOM, `@xyflow/react`, `@dagrejs/dagre` and others with no
licence file beside it. Slice 4 adds the notices for every bundled package, not only Mermaid's (plan section 5).

## R-03 How big the diagram library is

Mermaid 11's distribution is a small entry (32 KB) and about 17 MB of chunks, one per diagram type and its helpers, most
of which a page never loads. The page imports it with a dynamic `import()` only when a `mermaid` block is first shown
(AC-16), so the first load of `indaba ui` does not grow by its size. The sizes are of the installed files, not of what a
browser downloads; the build reports the real chunk sizes (task T-46).

## R-04 Putting a drawn diagram on the page without inserting HTML

Mermaid's `render()` returns an SVG document as a string. Inserting it with `innerHTML` would put agent-derived markup
into the page. Instead the page wraps the string in a `Blob` of type `image/svg+xml` and shows it with an `<img>` whose
`src` is an object URL. A browser draws an SVG in an `<img>` with no scripts, no event handlers, no external loads and
no links, so even a diagram that got past Mermaid's own sanitiser cannot act. The cost is that a diagram's links are not
clickable, which C-08 does not need. The URL is revoked when the image leaves the page.

## R-05 Where a debate's round is known

The round is a parameter of `Participant.respond(topic, board, round)` in `@indaba/core`'s `ConsensusEngine`.
`RunnerParticipant` passes the request to its `invoke` hook, and the engine's hook runs the runner chain, which starts the
`invoke_agent` span. The round is not in `RunRequest` and should not be (it is the runner contract). The hook gains a
third argument with the round and the role, and the engine passes it to the span through the chain (plan section 2).
