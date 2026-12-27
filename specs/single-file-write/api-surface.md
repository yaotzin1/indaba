# API surface contract: `single-file-write`

> Implemented.

## Semver classification

**minor** (below 1.0). Every addition is optional, and a workflow without `write_file` behaves as before.

## Workflow schema

```yaml
steps:
  - id: "packet"
    runner: "shell"
    commands: ["node scripts/isk-packet.mjs 048-partial-refunds T-02"]

  - id: "implement"
    depends_on: ["packet"]
    role: "coder"                 # a role on an API runner
    goal: "Implement AC-01"
    write_file:
      packet: ".isk/packets/048-partial-refunds-T-02.json"
    permissions: { level: edit, fs: { write: ["services/orders/src/**"] } }
    on_failure: { action: "retry_step", target: "implement", max_retries: 1 }

  - id: "test"
    depends_on: ["implement"]
    runner: "shell"
    commands: ["node --test services/orders/tests/specs/*.test.mjs"]
    on_failure: { action: "retry_step", target: "packet", max_retries: 2 }
```

The example assumes that the workflow runs from a project which holds the Spec Kit script and topology.

## Symbols

| Package | Symbol | Signature |
| :--- | :--- | :--- |
| `@indaba/core` | `WriteFileSpec` | `{ readonly packet: string }` |
| `@indaba/core` | `StepDefinition.writeFile` | `readonly writeFile?: WriteFileSpec` |
| `@indaba/core` | `TaskPacket` | the version 1 shape: `target`, `prompt`, `maxOutputBytes`, `packetSha256` |
| `@indaba/core` | `parseFileReply` | `(reply: string) => { readonly content: string } \| { readonly error: 'format_error' }` |
| `@indaba/core` | `RunResultInit.truncated`, `RunResult.truncated` | `readonly truncated?: true` |
| `@indaba/core` | `readTaskPacket`, `packetDigestInput` | check a packet's JSON; the text its hash covers |
| `@indaba/core` | `failureTail`, `isForbiddenWriteTarget` | the byte-bounded failure; the targets no step may write |
| `@indaba/core` | `MAX_PACKET_PROMPT_BYTES`, `MAX_PACKET_OUTPUT_BYTES`, `WRITE_FAILURE_BYTES`, `REPLY_OPENING`, `REPLY_CLOSING` | constants |
| `@indaba/core` | `SettingKey` | gains `write_file.packet` |

## Span attributes

They are on the step span.

| Attribute | Value |
| :--- | :--- |
| `indaba.write.outcome` | `written`, `bad_packet`, `format_error`, `truncated`, `too_large`, `stale_target`, `path_denied` |
| `indaba.write.path` | the target relative to the step's directory |
| `indaba.write.bytes` | the bytes written; absent when nothing was written |
| `indaba.write.packet_sha256` | the packet hash |

## Removed or deprecated

None.
