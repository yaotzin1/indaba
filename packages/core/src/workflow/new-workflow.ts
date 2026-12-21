/** A workflow started from a goal, before it is a file (specs/assistant-goal-first). */

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** Names Windows gives to devices: a file of such a name cannot be made there, whatever follows the first dot. */
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** AC-02: a name that is both a workflow's `name` and the start of its file name, on every system. */
export function isWorkflowName(name: string): boolean {
  return NAME.test(name) && !DEVICE.test(name);
}

/**
 * The first draft of a new workflow: the smallest valid one. The comment also tells the assistant, which reads the
 * draft, that the step is to be replaced (C-03). The name must satisfy {@link isWorkflowName}.
 */
export function newWorkflowText(name: string): string {
  return [
    '# A new workflow. The step below is a placeholder: replace it with the steps that achieve what the person asks',
    '# for, and remove it. Say it to the assistant in your own words, or change the file yourself.',
    'version: "1.0"',
    `name: "${name}"`,
    '',
    'steps:',
    '  - id: "placeholder"',
    '    runner: "shell"',
    '    commands:',
    '      - echo "Replace this step"',
    '',
  ].join('\n');
}
