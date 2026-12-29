# API surface: `tui-run-inputs`

> This surface was confirmed with section 8 of the specification on 2026-12-29. The change is a minor.

```ts
// @indaba/core, web contract (contract 1.13)
/** The wire shape of one declared input; the domain's `InputDescription` fits it, so the contract imports nothing. */
interface WorkflowInputView {
  readonly name: string;
  readonly type: 'text' | 'path' | 'choice' | 'number' | 'boolean';
  readonly description: string;
  readonly list: boolean;
  readonly choices?: readonly string[];
  readonly limits: Readonly<Record<string, number | boolean | string>>;
  readonly default?: string | number | boolean | readonly string[];
  readonly hasDefault: boolean;
}

interface WorkflowSummary {
  /** Present when the file declares inputs. */
  readonly inputs?: readonly WorkflowInputView[];
}

interface StartRunRequest {
  /** One list of lines for each input, as `--input` would carry them. An input left out keeps its default. */
  readonly inputs?: Readonly<Record<string, readonly string[]>>;
}

interface InputProblemView {
  readonly input: string;
  readonly message: string;
  /** The workflow declares no input of this name, so the form that sent it is out of date. */
  readonly unknown?: boolean;
}

/** `422`: a value breaks its declaration, or a needed one is missing. */
interface InputsInvalid extends ApiError {
  readonly code: 'inputs_invalid';
  readonly inputProblems: readonly InputProblemView[];
}
```

```ts
// @indaba/engine re-exports the types `WorkflowInputView` and `InputProblemView` for @indaba/tui.

// @indaba/tui
interface FormField {
  /** Shown to the person; an empty answer keeps it and yields no entry for this input. */
  readonly default?: string | number | boolean | readonly string[];
}

/** `initialForm` takes what a refused start had: the earlier answers, and a sentence per refused input. */
function initialForm(
  fields: readonly FormField[],
  earlier?: { readonly answers: Readonly<Record<string, readonly string[]>>; readonly problems: Readonly<Record<string, string>> },
): FormState;

/** The start flow gains the state `inputs`, and `openStart` begins by listing the workflows. */
```

`run --tui` passes no default and no earlier answers, so its form behaves as it does today.

A control refuses a start with the code `inputs_invalid` and the detail `{ problems: { input: string; message: string }[] }`.
The argument bound of C-03 is refused with the same code and names the longest input.

The server reads `inputs` in `POST /runs` and accepts at most 200 names and 5000 lines; the command line refuses more than
200 lines with `inputs_invalid`. That route alone takes a body of up to
256 KiB. The web client's `startRun` takes the values as its fifth parameter, and `StartAnswer` gains the kind
`inputs_invalid`.
