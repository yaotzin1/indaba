# Data model: Runs screen redesign

One value object changes shape: `RunSummary` (`@indaba/core`, web contract).

| Field | Type | Source in the trace | Absent when |
| :--- | :--- | :--- | :--- |
| `endedAt` | ISO 8601 string | the end time of the trace's root span | the run is running, or the trace has no end |
| `stoppedAt` | step id, matching the step-id pattern | the step span that is open (running), or that ended in error (failed), or that ended escalated | the trace names no such step |
| `goal` | string, at most 80 characters | the workflow's own goal, else the first step's goal, as the run recorded it | the run recorded none |

All three are optional and are never filled with a guess. A trace written before this feature simply has the fields absent,
so no migration is needed. The strip's figures are derived in the page and are not stored.
