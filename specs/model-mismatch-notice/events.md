# Events and span attributes: model-mismatch-notice

No new event and no new span. One attribute is added to an existing span and one changes meaning.

| Attribute | Type | On | Set when | Value |
| :--- | :--- | :--- | :--- | :--- |
| `gen_ai.request.model` | string | `invoke_agent <runner>` | the request named a model (a role's `model`, `--agent <runner>:<model>`) | the model as the workflow wrote it, an alias included (`haiku`) |
| `gen_ai.response.model` | string | `invoke_agent <runner>` | the tool reported the model it ran | the model as the tool reported it (`claude-haiku-5-5`) |

Both are set when the call ends, with or without token usage (before this feature the model was recorded only beside
usage). `indaba.cost.usd` is computed from `gen_ai.response.model`, or from `gen_ai.request.model` when the tool reported
none, as before.

**Changed meaning.** Before this feature `gen_ai.request.model` held the reported model, or the requested one when none
was reported. A reader of an older trace finds only `gen_ai.request.model`; the run view reads it as the model that ran,
as it always did, and shows no notice for such a call.

Neither value is used in a path, a shell or a URL; both are made printable before a front end or the terminal shows them,
and the log record carries them as fields, through the one redaction. The names follow the OpenTelemetry GenAI
semantic conventions (`gen_ai.request.model`, `gen_ai.response.model`); the constants are `Tracer.ATTR_MODEL` and
`Tracer.ATTR_RESPONSE_MODEL`.

## Log record

| Component | Level | Message | Fields | Context |
| :--- | :--- | :--- | :--- | :--- |
| `engine.model` | `info` | a tool ran another model than the one asked for | `runner`, `requested`, `reported`, `spanId` | `traceId` |

Written by `logEngineEvents` when an `invoke_agent` span ends with both attributes and `modelsDiffer` is true.
