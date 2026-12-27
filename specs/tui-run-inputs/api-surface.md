# API surface: `tui-run-inputs`

> This surface is proposed and is confirmed together with section 8 of the specification. The change is a minor.

```ts
// @indaba/core, web contract
interface WorkflowSummary {
  /** Present when the file declares inputs. */
  readonly inputs?: readonly InputDescription[];
}

interface StartRunRequest {
  /** One list of lines for each input, as `--input` would carry them. */
  readonly inputs?: Readonly<Record<string, readonly string[]>>;
}
```

```ts
// @indaba/tui
interface FormField {
  /** Shown to the person; an empty answer keeps it and yields no entry for this input. */
  readonly default?: string | number | boolean | readonly string[];
}
```

`run --tui` passes no default, so its form behaves as it does today.

A refused start has the code `inputs_invalid` and the detail `{ problems: { input: string; message: string }[] }`.
