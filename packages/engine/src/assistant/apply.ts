/**
 * Applying the edits of a proposal to a copy of the draft and reading the result with the caller's check
 * (specs/workflow-assistant, AC-05, AC-12). Nothing here changes the draft the person has: the text goes in and a new
 * text comes out.
 */

import type { WorkflowEdit } from '@indaba/core';
import { WorkflowDocument, WorkflowDocumentError } from '../editor/document.js';
import type { Problem } from '../parser/diagnose.js';

/**
 * What reads a workflow text and says what is wrong with it: the same check the store uses (`problemsOf`), supplied by
 * the caller so the engine does not depend on the registries. Only errors, placed in the text when they can be.
 */
export type AssistantCheck = (text: string) => readonly Problem[];

function after(id: string | undefined): { readonly after?: string } {
  return id === undefined ? {} : { after: id };
}

/** One edit of the web contract, made with the operations of the form. */
export function applyEdit(document: WorkflowDocument, edit: WorkflowEdit): void {
  switch (edit.op) {
    case 'set':
      document.set(edit.path, edit.value);
      return;
    case 'remove':
      document.remove(edit.path);
      return;
    case 'addStep':
      document.addStep(edit.step, after(edit.after));
      return;
    case 'removeStep':
      document.removeStep(edit.id);
      return;
    case 'moveStep':
      document.moveStep(edit.id, after(edit.after));
      return;
  }
}

/** The result of the edits on a copy: the new text, and the problems of that text. */
export type Applied =
  | { readonly applied: true; readonly text: string; readonly problems: readonly Problem[] }
  | { readonly applied: false; readonly problems: readonly Problem[] };

const refusalOf = (message: string, path: string | undefined): Problem => ({
  path: path ?? '$',
  message,
  severity: 'error',
});

/**
 * Applies `edits` in order to a copy of `draftText` and checks the result. An edit the document refuses stops the
 * application and is the only problem returned, named by its position; the draft text is never changed.
 */
export function applyAll(draftText: string, edits: readonly WorkflowEdit[], check: AssistantCheck): Applied {
  let document: WorkflowDocument;
  try {
    document = WorkflowDocument.parse(draftText);
  } catch (error) {
    if (error instanceof WorkflowDocumentError) {
      return {
        applied: false,
        problems: [refusalOf(`the draft cannot be edited: ${error.message}`, error.path)],
      };
    }
    throw error;
  }
  for (const [index, edit] of edits.entries()) {
    try {
      applyEdit(document, edit);
    } catch (error) {
      if (error instanceof WorkflowDocumentError) {
        return {
          applied: false,
          problems: [refusalOf(`edit ${index + 1} is refused: ${error.message}`, error.path)],
        };
      }
      throw error;
    }
  }
  const text = edits.length === 0 ? draftText : document.toString();
  return { applied: true, text, problems: check(text).filter((p) => p.severity === 'error') };
}
