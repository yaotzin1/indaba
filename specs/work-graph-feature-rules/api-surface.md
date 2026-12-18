# API surface: work-graph-feature-rules

> **Status**: Draft; the names wait for the plan.

- **Slice 1:** `@indaba/core` gains the `Auto` grouping and reports which grouping it chose. The default graph of an
  existing project changes, and `workflow.ai.yml` classifies a changed default as major.
- **Slice 2:** a new option of `indaba graph`, a grouping argument of the model, and a query parameter of the graph
  request. A new member of the `WorkRule` union is major.
- **Slice 3:** a new local server request that saves the settings, and a settings file under `.indaba/graph/`.
