import { cleanBoardText } from './board.js';
import { MAX_INTENT_CHARS } from './intent.js';

/** At most 5 requests per intent call or landing (specs/path-ownership, AC-09). */
export const MAX_REQUESTS_PER_CALL = 5;
const MAX_REASON_CHARS = 1000;

/** The final outcomes of a change request (specs/path-ownership, AC-04). */
export type RequestOutcome = 'accepted' | 'rejected' | 'failed' | 'withdrawn';

/** What the owner's reply says (specs/path-ownership, AC-11 to AC-13). */
export type OwnerAnswer =
  | { readonly kind: 'rejected'; readonly reason: string; readonly instead: string }
  | { readonly kind: 'changed' }
  | { readonly kind: 'unreadable' };

/** Whether the requester accepts or contests a rejected change request (specs/path-ownership, AC-14). */
export type ContestDecision =
  | { readonly contest: false }
  | { readonly contest: true; readonly reason: string };

function cut(text: string, max: number): string {
  const clean = cleanBoardText(text);
  return clean.length > max ? `${clean.slice(0, max - 3)}...` : clean;
}

function prefixed(line: string, label: string): string | undefined {
  if (!line.startsWith(label)) {
    return undefined;
  }
  return line.slice(label.length).trim();
}

/**
 * Reads an owner call's reply (specs/path-ownership, AC-11 to AC-13):
 * - A `REJECT: <reason>` line paired with an `INSTEAD: <how>` line (both non-empty) returns `rejected`.
 * - An incomplete rejection (only `REJECT:` or only `INSTEAD:`, or either empty) or blank reply returns `unreadable`.
 * - Any other non-empty reply returns `changed`; the engine still checks that the worktree diff is non-empty and
 *   touches only owned paths.
 */
export function parseOwnerAnswer(text: string): OwnerAnswer {
  const bounded = text.slice(0, MAX_INTENT_CHARS);
  const lines = bounded
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  if (lines.length === 0) {
    return { kind: 'unreadable' };
  }
  let sawReject = false;
  let sawInstead = false;
  let reason = '';
  let instead = '';
  for (const line of lines) {
    const r = prefixed(line, 'REJECT:');
    if (r !== undefined) {
      sawReject = true;
      if (reason === '') {
        reason = cut(r, MAX_REASON_CHARS);
      }
      continue;
    }
    const i = prefixed(line, 'INSTEAD:');
    if (i !== undefined) {
      sawInstead = true;
      if (instead === '') {
        instead = cut(i, MAX_REASON_CHARS);
      }
    }
  }
  if (sawReject || sawInstead) {
    if (reason !== '' && instead !== '') {
      return { kind: 'rejected', reason, instead };
    }
    return { kind: 'unreadable' };
  }
  return { kind: 'changed' };
}

/**
 * Reads the requester's reply to a rejected change request (specs/path-ownership, AC-14):
 * a `CONTEST: <reason>` line contests the rejection once; any other reply accepts the rejection.
 */
export function parseContestDecision(text: string): ContestDecision {
  const bounded = text.slice(0, MAX_INTENT_CHARS);
  for (const raw of bounded.split(/\r?\n/)) {
    const rest = prefixed(raw.trim(), 'CONTEST:');
    if (rest !== undefined) {
      const reason = cut(rest, MAX_REASON_CHARS);
      if (reason !== '') {
        return { contest: true, reason };
      }
    }
  }
  return { contest: false };
}

/**
 * The owned-paths addition to the intent call instruction (specs/path-ownership, AC-05).
 * Lists every role's owned paths and tells the agent to request changes via `REQUEST <owner role>: <what and why>`.
 */
export function ownershipIntentInstruction(
  owners: Readonly<Record<string, readonly string[]>>,
  stepRole?: string,
): string {
  const otherOwners = Object.entries(owners).filter(([role]) => role !== stepRole);
  if (otherOwners.length === 0) {
    return '';
  }
  const lines = [
    'Some paths are owned by other roles. You may read them, and you may not change them directly:',
    ...otherOwners.map(([role, paths]) => `- ${role} owns: ${paths.join(', ')}`),
    `If your work needs a change in owned paths, add at most ${MAX_REQUESTS_PER_CALL} lines of this form:`,
    'REQUEST <owner role>: <what you need and why, one paragraph>',
    'Do not list paths owned by another role in INTENT lines.',
  ];
  return lines.join('\n');
}
