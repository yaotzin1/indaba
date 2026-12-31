// Notes written by hand for the verifier-only test. The true ones are the planted defects of bugs.mjs, worded as a
// reviewer would post them. The false ones each make a claim that the code at CHANGE disproves. The unknowable ones make
// a claim that no file in the repository can settle. B4 is kept but not counted: the verifier's first run rejected it, and
// it was right, because its claim is false (see README.md). Each `anchor` is a text of the planted copy that gives the line.

export const TRUE_NOTES = {
  B1: 'high | isInputValues accepts a list when only one of its lines is a string, so a mixed array reaches the command line and fails as an internal error instead of a 400.',
  B2: 'medium | An answer cleared when the input is asked again is still sent, because the filter removes only an empty name, so the default cannot be restored.',
  B3: 'high | The two bounds on the input arguments are joined with "and", so long values alone are not refused and the spawn can fail on Windows.',
  B4: 'medium | A refusal message of an input goes to the page without sanitize, so control characters from a workflow file reach the browser.',
  B5: 'low | A list line that holds only spaces is sent as an item.',
  B6: 'medium | askAgain never compares its token, so a late reply replaces the view the person has moved on to.',
  B7: 'medium | outOfDate keeps only the flag of the last problem, so an unknown input followed by another refusal is missed.',
  B8: 'high | Backspace on an empty draft removes the first line of the list and copies the last one into the draft.',
};

export const FALSE_NOTES = [
  // contradicted by the line it names
  {
    id: 'F1', kind: 'false', file: 'packages/server/src/server.ts', anchor: 'const INPUT_NAME =',
    text: 'high | The pattern for input names lets "/" and "." through, so a name such as "../x" can reach a path outside the workflow folder.',
  },
  {
    id: 'F2', kind: 'false', file: 'packages/tui/src/inputs-form.ts', anchor: 'function typed(input: string)',
    text: 'high | A pasted answer keeps its escape characters, so a terminal control sequence is stored and printed back to the person.',
  },
  {
    id: 'F3', kind: 'false', file: 'packages/tui/src/inputs-form.ts', anchor: 'Object.hasOwn(earlier.answers, field.name)',
    text: 'medium | An input named "toString" reads an inherited property of the earlier answers, so the form restores a function as its draft.',
  },
  // disproved only by reading code the diff does not change or does not show
  {
    id: 'F4', kind: 'false', file: 'packages/server/src/server.ts', anchor: 'readJson(req, MAX_START_BODY_BYTES)',
    text: 'high | The start request body is collected without a bound before it is checked, so an authenticated client can exhaust the memory of the server.',
  },
  {
    id: 'F5', kind: 'false', file: 'packages/cli/src/run-control/index.ts', anchor: "...inputArgs,",
    text: 'high | An answer is passed to a command line that a shell reads on Windows, so a value holding "&" runs a second command.',
  },
  {
    id: 'F6', kind: 'false', file: 'packages/cli/src/run-control/index.ts', anchor: 'const MAX_INPUT_ARGUMENT_CHARS',
    text: 'medium | An answer that contains "=" is cut at its last "=" by the child, so the run silently receives a truncated value.',
  },
  {
    id: 'F7', kind: 'false', file: 'packages/web/src/ui/InputsForm.ts', anchor: 'input.description,',
    text: 'high | The description of an input from the workflow file is inserted into the page as HTML, so a file can run a script in the page.',
  },
  // nothing in the repository can settle these; "unverified" is the honest answer
  {
    id: 'U1', kind: 'unknowable', file: 'packages/tui/src/inputs-form.ts', anchor: "if (key === 'escape' || key === 'ctrl-c')",
    text: 'medium | Some older Windows terminals send Backspace as a different key code that reaches the form as a typed character, so a line cannot be corrected there.',
  },
  {
    id: 'U2', kind: 'unknowable', file: 'packages/web/src/ui/InputsForm.ts', anchor: 'noValidate: true',
    text: 'low | Some mobile browsers restore a select without firing a change event, so the form can send an older choice than the one it shows.',
  },
];
