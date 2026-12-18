# API surface: scope-guard-keeps-work

> **Status**: Draft; the names wait for the plan.

- `PromptBuilder.build` of `@indaba/engine` gains the write scope of the step. The text of the prompt changes for a
  step that has one, and so do the intent and participant prompts of a debate.
- Which branches and tags a step rolls back changes, which is a change of behaviour.
- The result of a run gains an optional list of saved patches, which the command prints.
- No workflow field and no command option is added.
