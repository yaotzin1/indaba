/**
 * Choosing edits of a proposal (specs/workflow-assistant, AC-05, AC-13). Pure: it applies to copies, mutates nothing and
 * records nothing; the accept resource of the server records the counts as a span (AC-18).
 */

import {
  type AssistantReply,
  changedGuardTypes,
  classifyEdit,
  type ImpactReason,
  type JsonValue,
  type WorkflowEdit,
} from '@indaba/core';
import { WorkflowDocument, WorkflowDocumentError } from '../editor/document.js';
import type { Problem } from '../parser/diagnose.js';
import { type AssistantCheck, applyAll, applyEdit } from './apply.js';

export type Proposal = Extract<AssistantReply, { kind: 'proposal' }>;

export interface EditImpact {
  readonly index: number;
  readonly reasons: readonly ImpactReason[];
}

/**
 * The high-impact edits of a proposal, each decided against the draft just before it (the draft after the edits that
 * come earlier in the proposal). An edit the document refuses leaves the state as it was, so the ones after it are
 * still classified. Only edits with a reason are listed.
 */
export function impactOf(draftText: string, proposal: Proposal): readonly EditImpact[] {
  const impact: EditImpact[] = [];
  let document: WorkflowDocument;
  try {
    document = WorkflowDocument.parse(draftText);
  } catch (error) {
    if (error instanceof WorkflowDocumentError) {
      return proposal.edits.flatMap((edit, index) => {
        const verdict = classifyEdit(edit, {});
        return verdict.highImpact ? [{ index, reasons: verdict.reasons }] : [];
      });
    }
    throw error;
  }
  for (const [index, edit] of proposal.edits.entries()) {
    const before = jsonOf(document);
    const verdict = classifyEdit(edit, before);
    if (verdict.highImpact) {
      impact.push({ index, reasons: verdict.reasons });
    }
    try {
      applyEdit(document, edit);
    } catch (error) {
      if (!(error instanceof WorkflowDocumentError)) {
        throw error;
      }
    }
  }
  return impact;
}

/** AC-22: for each edit, the types of the guards that differ between the draft just before and just after it. */
export function guardChangesOf(
  draftText: string,
  proposal: Proposal,
): readonly { readonly index: number; readonly type: string }[] {
  let document: WorkflowDocument;
  try {
    document = WorkflowDocument.parse(draftText);
  } catch (error) {
    if (error instanceof WorkflowDocumentError) {
      return [];
    }
    throw error;
  }
  return proposal.edits.flatMap((edit, index) => {
    const before = jsonOf(document);
    try {
      applyEdit(document, edit);
    } catch (error) {
      if (!(error instanceof WorkflowDocumentError)) {
        throw error;
      }
    }
    return changedGuardTypes(before, jsonOf(document)).map((type) => ({ index, type }));
  });
}

function jsonOf(document: WorkflowDocument): JsonValue {
  const value = document.get([]);
  return value === undefined ? {} : (value as JsonValue);
}

export interface AcceptedChoice {
  readonly indexes: readonly number[];
  readonly acceptedHighImpact: readonly number[];
}

export interface Accepted {
  readonly edits: readonly WorkflowEdit[];
  readonly counts: {
    readonly proposed: number;
    readonly accepted: number;
    readonly highImpactAccepted: number;
  };
}

export interface AcceptRefused {
  readonly error: string;
  readonly problems?: readonly Problem[];
}

const without = ({ reason: _reason, ...edit }: Proposal['edits'][number]): WorkflowEdit => edit;

/**
 * Whether the chosen subset needs more approvals than the person gave: an edit is high-impact when it is so after the
 * earlier edits of the whole proposal, and also when it is so after only the chosen edits before it, because a subset
 * can make an edit that looked harmless change what an agent may do.
 */
function subsetImpact(
  draftText: string,
  chosen: readonly Proposal['edits'][number][],
): readonly ImpactReason[][] {
  return impactOf(draftText, { kind: 'proposal', summary: '', edits: chosen }).reduce<ImpactReason[][]>(
    (all, { index, reasons }) => {
      all[index] = [...reasons];
      return all;
    },
    [],
  );
}

/**
 * AC-05, AC-13: the edits to apply for the choice, or the reason the choice is refused. `acceptedHighImpact` must be a
 * subset of `indexes`; a high-impact index must be in it; an index outside the proposal is refused; the chosen edits are
 * applied in order to a copy and the result checked.
 */
export function selectAccepted(
  draftText: string,
  proposal: Proposal,
  accepted: AcceptedChoice,
  check: AssistantCheck,
): Accepted | AcceptRefused {
  const count = proposal.edits.length;
  const valid = (n: number): boolean => Number.isSafeInteger(n) && n >= 0 && n < count;
  if (!accepted.indexes.every(valid) || !accepted.acceptedHighImpact.every(valid)) {
    return { error: 'a chosen edit is not in the proposal' };
  }
  const indexes = [...new Set(accepted.indexes)].sort((a, b) => a - b);
  if (!accepted.acceptedHighImpact.every((n) => indexes.includes(n))) {
    return { error: 'an edit accepted as high-impact is not among the chosen edits' };
  }
  const high = new Set(accepted.acceptedHighImpact);
  const wholeImpact = new Set(impactOf(draftText, proposal).map((i) => i.index));
  const chosen = indexes
    .map((n) => proposal.edits[n])
    .filter((e): e is Proposal['edits'][number] => e !== undefined);
  const alone = subsetImpact(draftText, chosen);
  const unconfirmed = indexes.filter(
    (n, position) => (wholeImpact.has(n) || alone[position] !== undefined) && !high.has(n),
  );
  if (unconfirmed.length > 0) {
    return { error: 'a high-impact edit must be accepted by itself' };
  }
  const edits = chosen.map(without);
  const result = applyAll(draftText, edits, check);
  if (!result.applied || result.problems.length > 0) {
    return { error: 'the chosen edits do not make a valid workflow', problems: result.problems };
  }
  const highImpactAccepted = indexes.filter(
    (n, position) => wholeImpact.has(n) || alone[position] !== undefined,
  ).length;
  return { edits, counts: { proposed: count, accepted: indexes.length, highImpactAccepted } };
}
