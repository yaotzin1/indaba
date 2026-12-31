# API surface: agent call records

## Semver classification

**minor** (C-13). Every change below adds an export, an optional field or a span attribute. No signature, default,
workflow field, CLI option, existing event or existing attribute changes, and no runner's command line changes. No
runtime dependency is added.

## `@indaba/core` (`runner/index.ts`)

```ts
export type ToolCallKind = 'read' | 'search' | 'shell';
export type ToolCallOutcome = 'ok' | 'error' | 'refused' | 'unknown';

/** 1-based line numbers, as the tool gave them. */
export interface LineRange {
  readonly start: number;
  readonly end?: number;
}

export interface ToolCallRecord {
  /** The tool's own name; for ACP, which names none, the protocol's kind. */
  readonly tool: string;
  readonly kind: ToolCallKind;
  /** Paths as the tool reported them. They are data and are never opened. */
  readonly paths?: readonly string[];
  readonly pattern?: string;
  readonly command?: string;
  readonly requestedRange?: LineRange;
  readonly returnedRange?: LineRange;
  readonly outcome: ToolCallOutcome;
}

export interface ToolCallReport {
  /** False when the stream ended early, held a skipped line or held a call with no result. */
  readonly complete: boolean;
  readonly calls: readonly ToolCallRecord[];
  /** Calls seen beyond `MAX_TOOL_CALLS` and not held. */
  readonly omitted?: number;
}

export const MAX_TOOL_CALLS = 1000;
```

`RunResultInit` and `RunResult` gain three optional fields:

| Field | Meaning when absent | Meaning when present |
| :--- | :--- | :--- |
| `toolCalls?: ToolCallReport` | The runner does not say (`unknown`). | The calls the tool reported, possibly none. |
| `partial?: true` | The output is what the tool ended with. | The stream did not finish. |
| `outputUnreadable?: true` | The output is text to keep. | The output is raw stream lines, and the engine records no reply. |

`truncated` keeps its meaning. A plugin runner that sets none of the new fields keeps working and records `unknown`.

## `@indaba/engine` (`trace/call-records.ts`)

```ts
export const DEFAULT_MAX_REPLY_BYTES = 1024 * 1024;
export const DEFAULT_MAX_FIELD_CHARS = 2048;
export const DEFAULT_MAX_CALL_RECORD_BYTES = 64 * 1024 * 1024; // per run

export interface CallRecordInput {
  readonly traceId: string;
  readonly spanId: string;
  readonly workdir: string;
  readonly result: RunResult;
}

export interface CallRecorder {
  /** Never rejects. Resolves, after the files are written or have failed, to the span attributes to set. */
  record(input: CallRecordInput): Promise<SpanAttributes>;
}

export interface CallRecordWriterOptions {
  /** The trace folder. */
  readonly directory: string;
  /** Required: nothing is stored unredacted. */
  readonly redact: (text: string) => string;
  readonly logger?: Logger;
  readonly maxReplyBytes?: number;
  readonly maxFieldChars?: number;
  readonly maxRunBytes?: number;
}

export class CallRecordWriter implements CallRecorder {
  constructor(options: CallRecordWriterOptions);
}
```

`StepExecutorOptions` gains `readonly callRecords?: CallRecorder`. Without it the executor writes nothing and sets none
of the attributes below. `createEngine` in the command line always supplies one, and gains no option.

## Span attributes on `invoke_agent` spans

| Attribute | Type | Set when |
| :--- | :--- | :--- |
| `indaba.reply.file` | string, relative to the trace folder | a reply file was written |
| `indaba.reply.bytes` | number, after redaction and before the cut | a reply file was written |
| `indaba.reply.cut` | `true` | Indaba cut the file |
| `indaba.reply.partial` | `true` | `result.partial` or `result.truncated` |
| `indaba.reply.omitted` | `unreadable`, `run_limit` or `failed` | no reply file was written for a returned result |
| `indaba.tools.report` | `reported`, `partial` or `unknown` | always, `unknown` also when the runner throws |
| `indaba.tools.count` | number, omitted calls included | the report is not `unknown` |
| `indaba.tools.file` | string, relative to the trace folder | a tool file was written |
| `indaba.tools.cut` | `true` | records were left out of the file |
| `indaba.tools.omitted` | `run_limit` or `failed` | calls exist and no file was written |

The attributes reach `<traceId>.jsonl` and the `span_ended` line of `events.jsonl` as every attribute does. No new event
and no new record type is added.

## Files

`<trace folder>/<traceId>.calls/<spanId>.reply.txt` holds the redacted output. A cut file ends with the line
`[indaba: cut; <n> bytes after redaction]`, which counts within the limit.

`<trace folder>/<traceId>.calls/<spanId>.tools.jsonl` holds one JSON object per line:

```json
{"type":"call","tool":"Read","kind":"read","paths":["src/a.ts"],"requestedRange":{"start":2,"end":3},"outcome":"ok"}
{"type":"cut","recorded":1000,"omitted":12}
```

A call may also carry `pattern`, `command`, `returnedRange`, and `outside: true` when a path leaves the working
directory.
