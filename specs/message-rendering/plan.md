# Plan: message-rendering

> Stage 3, written 2026-12-05 against `main` at 6146b68 plus #198 (a call's open line ends with the call). Signatures are
> in `api-surface.md`; this file says how they are built. One pull request per slice (C-07).

## 1. Shape

```mermaid
graph LR
    Exec["engine: step executor<br/>round + participant on the span"] --> Trace[(JSONL trace)]
    Trace --> View["engine: run view<br/>blocks per call"]
    View --> Hdr["core: outputBlockHeaders"]
    View --> MD["core: readMarkdown"]
    Hdr --> TUI["tui: rows with segments"]
    MD --> TUI
    Hdr --> Web["web: React elements"]
    MD --> Web
    Web --> Mer["web: Mermaid, on demand<br/>SVG in an img"]
```

Parsing and every decision about what a header says live in `@indaba/core`, pure, so the dashboard and the page show
the same thing (AC-06). Each front end only draws.

## 2. Slice 1: message blocks

**Engine, span attributes.** `RunnerParticipant.respond` passes `{ round, role }` as the third argument of its `invoke`
hook. In `StepExecutor.deliberateStep` the hook stores them on the participant's chain before it runs
(`chain.run(...)`); `chainRunner` gains an optional `callAttributes: () => Attributes` that `invoke` merges into the
span's start attributes. A participant's calls are sequential (`ConsensusEngine` awaits each `respond`), so the stored
value is the current call's. Outside a debate nothing is set.

**Engine, run view.** In `reduceRun`:

- `span_started` of a runner span opens an empty block `{ spanId, lines: [], partialLine: '' }` at the end of
  `step.blocks`, and copies `indaba.mesh.round` and `indaba.mesh.participant` into the `RunnerView`.
- `output` appends to the block whose `spanId` is the record's; if there is none (a record from before the span start,
  which the exporter does not write, or a damaged trace), it appends to a new block for that span. The flat `output` and
  `partialLine` are updated exactly as today.
- `span_ended` of a runner span ends the block's open line, as #198 does for the flat output.
- Bounds: after each change, while the lines of all blocks exceed `MAX_OUTPUT_LINES`, the oldest line is dropped, and a
  block left with no line and no open line is removed. Then, while there are more than `MAX_OUTPUT_BLOCKS` blocks, the
  first is removed and `blocksDropped` grows. Both loops are bounded by the size of one record's change.

**Core, headers.** `outputBlockHeaders(step)` returns `undefined` for every block when the step has fewer than two
blocks with any text (AC-04). Otherwise each block's header takes `participant`, `name`, `model` and `round` from the
`RunnerView` with the same `spanId`, and the kind from the first non-blank line, using the same tag rule as
`AgentMessage.fromReply` (the `REPLY_TAG` pattern, exported for the purpose) but without its default: no tag, no kind.

**Dashboard.** `outputWrapped` draws, per block: the header (tone `accent`, clipped), then the block's lines wrapped as
today. With no header the result is identical to today's, which the existing tests pin. The scroll limit counts the
header rows.

**Web view.** `StepPanel`'s output section draws the same headers as an `<h5>` per block and the lines in a `<pre>`,
from `step.blocks` when present and `step.output` otherwise. The line limit shown stays `OUTPUT_LINES_SHOWN`, counted
across the blocks shown.

## 3. Slice 2: Markdown

**Reader.** `readMarkdown` makes one pass over the lines, then one pass over each block's text for inline runs:

- Block rules are line-prefix tests in a fixed order: fence (```` ``` ```` or `~~~`, with an optional language word;
  closes on the same fence; an unclosed fence runs to the end), heading (`#` to `######` then a space), rule (three or
  more `-`, `*` or `_` alone), quote (`>`), bullet (`-`, `*`, `+` then a space), numbered item (digits then `.` or `)` then a
  space), blank line (ends a paragraph), anything else (paragraph text, joined with a space). Depth is the leading
  spaces divided by two, at most 6.
- Inline runs: a left-to-right scan with no backtracking. `` ` `` opens code to the next `` ` `` on the same block, or
  is text when there is none. `**` and `__` open strong, `*` and `_` open emphasis, each closed by the next identical
  mark; an unclosed mark is text. `[text](url)` is a link only when the `)` is found; otherwise text. No nesting inside
  code; strong and emphasis do not nest in each other (a mark inside is text). Each scan looks ahead for a closing mark
  at most once per opening, and a failed look-ahead records the position so the same mark is never searched again:
  linear time (AC-08).
- Tables, HTML, images and everything else stay paragraph text as written (spec section 4).

**Dashboard.** `Row` gains optional `segments`. `markdownRows(document, width, ascii)` wraps runs into rows:

| Block | Rows |
| :--- | :--- |
| heading | the text, style `heading` (bold); followed by a row of `─` (`-` in ASCII) under its length, always: the rows are built before the colour is known, and a heading must stand out with no style at all (AC-10) |
| paragraph | wrapped at the width |
| item | `marker + ' '` on the first row; following rows indented by the marker's width plus two spaces per depth level (the hanging indent, AC-09) |
| quote | `│ ` (`| ` in ASCII) on every row, style `quote` (dim) |
| code | indented two spaces, never wrapped inside a word unless one word is wider than the pane; a `mermaid` block has the header row "Mermaid diagram, drawn in the web view (indaba ui)" (AC-19) |
| rule | `─` across the width (`-` in ASCII) |

Ink's view draws a row with segments as one `Text` with nested `Text` children: `strong` bold, `emphasis` italic, `code`
in the `info` colour, `link` underlined followed by ` (address)`. A segment never carries a raw escape sequence: the
text was sanitised before parsing (AC-14), and styles are Ink props. The indent shrinks to one column when the pane is
narrower than four columns.

`UiState.source` (`m`) switches every rendered area of the run screen (output pane and board detail) back to today's
plain rows. The footer and help screen show `m rendered` or `m source`.

**Web view.** A `Markdown` component maps blocks to `h2`-`h6` (`h1` is taken by the page; levels shift down by one and
cap at `h6`), `p`, nested `ul`/`ol`, `blockquote`, `pre > code`, `hr`; runs to `strong`, `em`, `code`, and `a` for a
link whose address starts with `http://` or `https://` (`target="_blank"`, `rel="noopener noreferrer"`,
`referrerPolicy="no-referrer"`), otherwise the text followed by the address in parentheses. Text is always a React
child, never `dangerouslySetInnerHTML` (AC-11). It is used in the output blocks and in `Discussion`'s messages; a "Show
source" checkbox in each section switches back to today's `<pre>`.

## 4. Slice 3: the board in full

The dashboard's board already has a detail mode (Enter on a note) that wraps the note. It gains: the note is rendered
with `markdownRows` unless `source` is on; when it is taller than the pane, PgUp and PgDn scroll it (in detail mode
only; in the list they still move by a page) and the last row says how many rows are above and below. The current
"N more lines do not fit; make the terminal taller" row goes.

The web view has no board today, so it has nothing to render. Showing the board in the web view is its own feature
(spec section 4).

## 5. Slice 4: Mermaid

- `mermaid@11.17.2`, exact, in `@indaba/web`'s `devDependencies` (the page bundles everything it uses, so it is not a
  runtime dependency of any published package and `project.runtime_dependencies` does not change). The tree is
  re-checked against the lockfile (research R-01).
- A `MermaidDiagram` component, used by `Markdown` for a `code` block whose language is `mermaid`. On first use it runs
  `import('mermaid')` once per page and `initialize({ startOnLoad: false, securityLevel: 'strict', maxTextSize })`, with
  `flowchart.htmlLabels: false`. `maxTextSize` is Mermaid's own default (50,000 characters), named so the limit is
  visible. A block longer than that, a parse error or a failed import shows the source `pre` with a one-line notice
  (AC-18).
- The SVG string becomes a `Blob` (`image/svg+xml`) shown in an `<img>` through an object URL, revoked on unmount
  (research R-04). Nothing is inserted as HTML.
- Licence notices: a small Vite plugin in `packages/web/vite.config.ts` lists the packages of the bundled modules in
  `generateBundle`, reads each one's licence file and `NOTICE` file, and writes `THIRD_PARTY_NOTICES.txt` beside the page.
  `@indaba/server` already ships the built page folder, so the file is in its tarball; the smoke test checks it is there.
  Touching `vite.config.ts` needs a `Workflow-Change:` trailer only if it is a protected path; `check-track` says so.
- The protocol sentence: `DIAGRAM_INSTRUCTION` is appended to the `## Reply protocol` section of
  `RunnerParticipant.prompt` and to `QUICK_DEBATE_INSTRUCTION`. The prompt tests and the quick-run preview tests change
  with it. Labelled breaking in the CHANGELOG.

## 6. Documentation, per slice

| Slice | Pages |
| :--- | :--- |
| 1 | `docs/terminal.md` (blocks and headers in the output pane), `docs/web-view.md`, `docs/observability` section of `workflow-format.md` (the two span attributes), `CHANGELOG.md`, `whats-new.md` |
| 2 | `docs/terminal.md` (rendering, `m`), `docs/web-view.md` (Show source), `CHANGELOG.md`, `whats-new.md` |
| 3 | `docs/terminal.md` (board detail scrolling), `CHANGELOG.md` |
| 4 | `docs/web-view.md` (diagrams), `docs/workflow-format.md` (the protocol sentence), `docs/upgrading.md` (the breaking sentence), `CHANGELOG.md`, `whats-new.md`, the notices file in `README.md`'s licence section |

Every slice runs `node scripts/build-site.mjs --check`, and the docs site is built with `pnpm site`.

## 7. Analyze (stage 5)

- **A published signature broken?** No. `invoke`'s third parameter is assignable from two-parameter hooks; every new
  field is optional; the protocol sentence is a changed prompt and is labelled breaking (minor below 1.0).
- **`node:` or I/O in core?** No. The reader and the header functions are pure string work.
- **A new runtime dependency?** No. Mermaid is a build-time dependency of the private page package (C-08).
- **Untrusted data reaching a shell, path, URL or log?** Agent text reaches the screen only after `sanitize`; a link is
  followed only for `http:`/`https:` and only by a click in the browser; the SVG is shown in an `<img>`, never inserted.
- **Clock, randomness or environment in decision logic?** None.
- **Unbounded loop, retry or buffer?** Blocks and lines are bounded (`MAX_OUTPUT_BLOCKS`, `MAX_OUTPUT_LINES`,
  `MAX_LINE_CHARS`); the reader is linear; Mermaid input is capped by `maxTextSize`.

Nothing returns to the plan.
