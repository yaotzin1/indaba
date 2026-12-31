/**
 * What a guard checks and what it does not, in plain words (specs/workflow-assistant, AC-22). The text is the program's,
 * keyed by the guard type, and never the model's. A type without a text, a plugin's, says that Indaba does not know.
 */

import { GuardType } from '@indaba/core';

export interface GuardExplanation {
  readonly type: string;
  /** False for a type this version has no text for. */
  readonly known: boolean;
  readonly checks: string;
  readonly doesNotCheck: string;
}

export const UNKNOWN_GUARD_TEXT = 'Indaba does not know what this guard checks.';

const TEXTS: Readonly<Record<string, { readonly checks: string; readonly doesNotCheck: string }>> = {
  [GuardType.GitDiffEmpty]: {
    checks:
      'That nothing under the listed paths was changed, added or deleted by the step, tracked by git or not.',
    doesNotCheck:
      'Anything outside the listed paths, and whether the result is correct. It fails when the state of git cannot be read.',
  },
  [GuardType.DiffWithinScope]: {
    checks:
      'That every file the step changed matches one of the listed paths. An empty list means nothing may change.',
    doesNotCheck:
      'What the changes say, whether they are right, and anything the step did that is not a change to a file, such as a command it ran.',
  },
  [GuardType.ReplyIsJson]: {
    checks: "That the agent's reply is one JSON object and has the top-level keys the step names.",
    doesNotCheck: 'What the values are, whether they are right, and any file the step changed.',
  },
  [GuardType.Frozen]: {
    checks:
      'That files which already matched the listed paths before the step started keep their kind and content. New files under those paths are allowed.',
    doesNotCheck: 'Files outside the listed paths, new files, and whether the step did what was asked.',
  },
};

/** The explanation of one guard type. */
export function explainGuard(type: string): GuardExplanation {
  const text = Object.hasOwn(TEXTS, type) ? TEXTS[type] : undefined;
  return text === undefined
    ? { type, known: false, checks: UNKNOWN_GUARD_TEXT, doesNotCheck: '' }
    : { type, known: true, ...text };
}
