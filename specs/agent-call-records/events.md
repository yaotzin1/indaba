# Events and spans: agent call records

The feature adds no event, span or `events.jsonl` record type. It adds attributes to `invoke_agent` spans, listed in
`api-surface.md`.

**Order within a call.** The runner returns, the executor records the usage and cost, awaits
`CallRecorder.record`, sets the returned attributes and ends the span. `SpanEnded` therefore carries them, and a file a
span names is already on disk. When the runner throws, the executor sets `indaba.tools.report` to `unknown` and ends the
span without calling the recorder.

**Logging.** The writer logs under `engine.calls` with the fixed sentences `a call record could not be written` and
`a call record could not be redacted`, once per run. The fields hold the trace id and the error's class, and never a path
or any recorded text.
