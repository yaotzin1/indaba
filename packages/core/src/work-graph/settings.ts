/**
 * The saved grouping of a project (specs/work-graph-feature-rules). The one validator of it, for the request of the
 * page and for the file on disk, both of which are untrusted. Pure.
 */

import type { WorkAssignment, WorkSettings } from '../web-contract/graph.js';

export const WORK_ASSIGNMENT_LIMIT = 500;
export const WORK_FEATURE_NAME_LIMIT = 80;
export const WORK_PATH_LIMIT = 400;
/** The most bytes of a request body or of the settings file. */
export const MAX_WORK_SETTINGS_BYTES = 64 * 1024;

export const DEFAULT_WORK_SETTINGS: WorkSettings = {
  version: 1,
  grouping: 'auto',
  shared: 'one',
  assignments: [],
};

/** Control and format characters, which can hide or reorder what a name shows. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/** A record with exactly these keys, or undefined. */
function exact(value: unknown, keys: readonly string[]): Readonly<Record<string, unknown>> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key))
    ? (value as Readonly<Record<string, unknown>>)
    : undefined;
}

const isName = (value: unknown): value is string =>
  typeof value === 'string' &&
  value !== '' &&
  value === value.trim() &&
  value.length <= WORK_FEATURE_NAME_LIMIT &&
  !HIDDEN.test(value) &&
  value.toLowerCase() !== 'unsorted';

/** A path inside the repository: relative, `/` separated, with no segment that leaves or repeats a folder. */
const isPath = (value: string): boolean =>
  value.length <= WORK_PATH_LIMIT &&
  !HIDDEN.test(value) &&
  !value.includes('\\') &&
  !/^[A-Za-z]:/.test(value) &&
  value.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');

function assignmentOf(value: unknown): WorkAssignment | undefined {
  const record = exact(value, ['kind', 'target', 'feature']);
  if (record === undefined) {
    return undefined;
  }
  const { kind, target, feature } = record;
  if (typeof target !== 'string' || !isName(feature)) {
    return undefined;
  }
  if (kind === 'commit') {
    return /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(target) ? { kind, target, feature } : undefined;
  }
  return (kind === 'folder' || kind === 'file') && isPath(target) ? { kind, target, feature } : undefined;
}

/** The settings, or undefined when anything in the value is not allowed. Nothing is repaired or dropped. */
export function parseWorkSettings(value: unknown): WorkSettings | undefined {
  const record = exact(value, ['version', 'grouping', 'shared', 'assignments']);
  if (record === undefined) {
    return undefined;
  }
  const { version, grouping, shared, assignments } = record;
  if (
    version !== 1 ||
    (grouping !== 'auto' &&
      grouping !== 'specs' &&
      grouping !== 'folders' &&
      grouping !== 'packages' &&
      grouping !== 'releases') ||
    (shared !== 'one' && shared !== 'each') ||
    !Array.isArray(assignments) ||
    assignments.length > WORK_ASSIGNMENT_LIMIT
  ) {
    return undefined;
  }
  const parsed: WorkAssignment[] = [];
  const targets = new Set<string>();
  for (const item of assignments) {
    const assignment = assignmentOf(item);
    const key = `${assignment?.kind} ${assignment?.target}`;
    if (assignment === undefined || targets.has(key)) {
      return undefined;
    }
    targets.add(key);
    parsed.push(assignment);
  }
  return { version, grouping, shared, assignments: parsed };
}
