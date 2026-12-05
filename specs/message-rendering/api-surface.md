# API surface: message-rendering

> **Status**: stage 3, written 2026-12-05. **Semver impact**: minor below 1.0. Everything is an addition except one
> **breaking** change, labelled as such in the CHANGELOG: the debate protocol a participant is sent, and
> `QUICK_DEBATE_INSTRUCTION`, gain one sentence (a changed prompt changes how a run behaves).

Two agents who never speak should be able to build the halves from this file. Names are final; doc comments are
abridged.

## `@indaba/core`

### Run view contract (`web-contract/run.ts`), slice 1

```ts
/** One runner call's output, in the order the calls started (specs/message-rendering, AC-01). */
export interface OutputBlockView {
  /** The call's span: the `spanId` of one of the step's `runners`. */
  readonly spanId: string;
  /** Complete lines, oldest first. */
  readonly lines: readonly string[];
  /** The line being written, with no newline yet; ended when the call ends. */
  readonly partialLine: string;
}

export interface StepView {
  // ...every existing field, unchanged...
  /** The output again, one block per call; absent in a view built before this feature. Bounded with `output`. */
  readonly blocks?: readonly OutputBlockView[];
  /** Blocks dropped from the front to keep the bound (AC-02); absent or 0 when none were. */
  readonly blocksDropped?: number;
}

export interface RunnerView {
  // ...every existing field, unchanged...
  /** The debate round of this call, from `indaba.mesh.round`; absent outside a debate or in an older trace. */
  readonly round?: number;
  /** The debate participant (its role) of this call, from `indaba.mesh.participant`. */
  readonly participant?: string;
}
```

### Block header (`web-contract/output-blocks.ts`, new), slice 1

```ts
/** The debate protocol's message words, as a reply begins with them. */
export type MessageKindWord = 'AGREEMENT' | 'CRITIQUE' | 'PROPOSAL' | 'QUESTION';

export interface OutputBlockHeader {
  readonly participant: string | undefined;
  readonly runner: string;
  readonly model: string | undefined;
  readonly round: number | undefined;
  /** Read from the first word of the block, only when it is one of the protocol's words followed by a colon. */
  readonly kind: MessageKindWord | undefined;
}

/**
 * The header of each block, or undefined for a step whose output is a single call (AC-04). Pure; the same view gives the
 * same headers. A block whose span is not among the step's runners gets a header with runner "?".
 */
export function outputBlockHeaders(step: StepView): readonly (OutputBlockHeader | undefined)[];

/** One line for a header, e.g. `agent1 · claude-code (sonnet) · round 2 · AGREEMENT`; `ascii` uses ` - `. */
export function formatOutputBlockHeader(header: OutputBlockHeader, ascii: boolean): string;

/** The block's text with a leading protocol word and its colon removed, for the rendered view; the source keeps it. */
export function outputBlockBody(block: OutputBlockView): string;
```

### Markdown reader (`text/markdown.ts`, new), slice 2

```ts
export type MarkdownRun =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'strong'; readonly text: string }
  | { readonly kind: 'emphasis'; readonly text: string }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'link'; readonly text: string; readonly href: string };

export type MarkdownBlock =
  | { readonly kind: 'heading'; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly runs: readonly MarkdownRun[] }
  | { readonly kind: 'paragraph'; readonly runs: readonly MarkdownRun[] }
  | {
      readonly kind: 'item';
      /** 0 for a top-level item; one more for each level of nesting. */
      readonly depth: number;
      /** `•` for a bullet, or the number with its `.` or `)` as written. */
      readonly marker: string;
      readonly runs: readonly MarkdownRun[];
    }
  | { readonly kind: 'quote'; readonly runs: readonly MarkdownRun[] }
  | { readonly kind: 'code'; readonly language: string | undefined; readonly lines: readonly string[] }
  | { readonly kind: 'rule' };

export interface MarkdownDocument {
  readonly blocks: readonly MarkdownBlock[];
}

/**
 * Reads the subset of spec section 4. Total (never throws), linear in `text.length`, and lossless for visible text
 * (AC-07). Does not sanitise: callers pass text that was already made safe for where it is shown (AC-14).
 */
export function readMarkdown(text: string): MarkdownDocument;

/** The text of a run list as plain text, for tests and for widths. */
export function markdownRunsText(runs: readonly MarkdownRun[]): string;
```

### Debate protocol (slice 4, breaking)

```ts
/** The sentence added to the debate protocol and to `QUICK_DEBATE_INSTRUCTION` (AC-20). */
export const DIAGRAM_INSTRUCTION = 'Draw any diagram as a fenced code block whose language is mermaid.';
```

`QUICK_DEBATE_INSTRUCTION` keeps its name and type; its value gains `DIAGRAM_INSTRUCTION` at the end.

### Participant hook (`mesh/runner-participant.ts`), slice 1

```ts
/** What the hook is told about the call it wraps. */
export interface ParticipantCall {
  readonly round: number;
  readonly role: string;
}

export interface RunnerParticipantOptions {
  // ...unchanged, except:
  readonly invoke?: (runner: Runner, request: RunRequest, call: ParticipantCall) => Promise<RunResult>;
}
```

A hook written for two arguments is still assignable, so this is an addition.

## `@indaba/engine`

| Addition | Slice |
| :--- | :--- |
| span attribute `indaba.mesh.round` (int, from 1) and `indaba.mesh.participant` (string, the role name) on a debate call's `invoke_agent` span; constants `ATTR_MESH_ROUND`, `ATTR_MESH_PARTICIPANT` | 1 |
| `MAX_OUTPUT_BLOCKS` (exported constant, 100); the run view fills `blocks`, `blocksDropped`, `RunnerView.round`, `RunnerView.participant` | 1 |
| re-exports of the core additions above, as for the other web-contract types | 1, 2 |

`MAX_OUTPUT_BLOCKS` is a display bound chosen to hold 25 rounds of a 4-agent debate, not a measurement. The line bound
across all blocks is the existing `MAX_OUTPUT_LINES`.

## `@indaba/tui`

| Addition | Slice |
| :--- | :--- |
| `Row.segments?: readonly RowSegment[]` with `RowSegment { text: string; style: 'plain' \| 'strong' \| 'emphasis' \| 'code' \| 'link' \| 'heading' \| 'quote' }`; a row without segments is drawn as today | 2 |
| `UiState.source: boolean` (default `false`), toggled by `m` in the run screen; the help screen lists it | 2 |
| `markdownRows(document, width, ascii): Row[]`, pure | 2 |
| the board's detail mode scrolls with PgUp and PgDn when the note is taller than the pane | 3 |

`@indaba/tui`'s exports are used by `indaba` only; `Row` and `UiState` are exported, so the additions are minor.

## `@indaba/web` and `@indaba/server`

`@indaba/web` is private. What a consumer sees, through `@indaba/server`'s page: rendered output blocks, rendered
discussion messages, a "Show source" control on each, Mermaid diagrams loaded on demand, and
`page/THIRD_PARTY_NOTICES.txt` in the tarball. No server resource changes.

## Not changed

`watch --plain`, transcripts, the board file, discussion files, logs, the JSONL trace format (two attributes are added to
existing spans), every CLI option and every workflow field.

## Checks

- [ ] Every type in a new public signature is public
- [ ] `text/markdown.ts` and `web-contract/output-blocks.ts` import only relative core modules
- [ ] `watch --plain`, transcripts and files are unchanged (spec AC-15)
- [ ] The CHANGELOG labels the protocol sentence as breaking
