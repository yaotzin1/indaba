import { WorkflowDocument } from './document.js';

/**
 * The YAML text of a document from `quickWorkflow` (specs/quick-run, slice 2): `version` first, then each key in the
 * document's order. Built through `WorkflowDocument`, which checks every edit by reading it back, so a goal or a model
 * can hold any text without changing the file's shape. The text is what `--save` writes and what runs.
 */
export function quickWorkflowText(document: Readonly<Record<string, unknown>>): string {
  const name = document.name;
  const workflow = WorkflowDocument.create({ name: typeof name === 'string' ? name : '' });
  // `create` writes an empty `steps`; taken away here, so every key lands in the document's order.
  workflow.remove(['steps']);
  for (const [key, value] of Object.entries(document)) {
    if (key !== 'name') {
      workflow.set([key], value);
    }
  }
  return workflow.toString();
}
