import type { GuardDefinition } from '../workflow/model.js';
import type { Guard, GuardResult } from './index.js';

export type BaselineEntryKind = 'file' | 'symlink';

export interface BaselineEntry {
  readonly kind: BaselineEntryKind;
  readonly sha256: string;
}

/**
 * Pure, JSON-serializable snapshot of matched workspace entries captured once before a step's
 * first attempt (specs/frozen-guard, AC-04, AC-05). Keys are `/`-separated workspace-relative paths.
 */
export interface GuardBaseline {
  readonly version: 1;
  readonly entries: Readonly<Record<string, BaselineEntry>>;
}

export interface FrozenWaiver {
  readonly path: string;
  readonly reason: string;
}

export interface GuardCheckContext {
  readonly waivers?: readonly FrozenWaiver[];
  /** The reply of the step's agent, unredacted (specs/reply-check). Absent when there is none to judge. */
  readonly reply?: string;
}

/**
 * Optional capability for guards that compare post-step workspace state against a baseline captured
 * once before Attempt 1 (specs/frozen-guard, AC-03, C-01). Keeping this separate from `Guard` keeps
 * existing third-party guard plugins source- and binary-compatible.
 */
export interface BaselineCapableGuard extends Guard {
  prepare(guard: GuardDefinition, workdir: string): Promise<GuardBaseline>;
  checkWithBaseline(
    guard: GuardDefinition,
    workdir: string,
    baseline: GuardBaseline,
    context?: GuardCheckContext,
  ): Promise<GuardResult>;
}

export function isBaselineCapableGuard(guard: Guard): guard is BaselineCapableGuard {
  const candidate = guard as Partial<BaselineCapableGuard>;
  return typeof candidate.prepare === 'function' && typeof candidate.checkWithBaseline === 'function';
}

export const MAX_WAIVER_REASON_LENGTH = 300;
export const MAX_FROZEN_LISTED_VIOLATIONS = 20;

export type FrozenChangeKind = 'modified' | 'deleted' | 'replaced';

export interface FrozenViolation {
  readonly path: string;
  readonly change: FrozenChangeKind;
}

function hasControlChar(value: string): boolean {
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

function normalizeWaiverPath(raw: string): string | undefined {
  if (raw.includes('\0') || hasControlChar(raw)) {
    return undefined;
  }
  const trimmed = raw.trim().replaceAll('\\', '/');
  if (trimmed === '' || trimmed.startsWith('/') || /^[A-Za-z]:/.test(trimmed) || /[*?[\]]/.test(trimmed)) {
    return undefined;
  }
  const parts = trimmed.split('/').filter((part) => part !== '' && part !== '.');
  if (parts.length === 0 || parts.includes('..')) {
    return undefined;
  }
  return parts.join('/');
}

/**
 * Parses operator-supplied `<relative-path>: <reason>` waiver entries (specs/frozen-guard, AC-11).
 * Refuses wildcards, path traversal, drive letters, and empty or oversized reasons.
 */
export function parseFrozenWaivers(
  raw: readonly string[],
): { readonly waivers: readonly FrozenWaiver[] } | { readonly errors: readonly string[] } {
  const waivers: FrozenWaiver[] = [];
  const errors: string[] = [];
  let lineIndex = 0;

  for (const chunk of raw) {
    for (const rawLine of chunk.replaceAll('\r\n', '\n').split('\n')) {
      const line = rawLine.trim();
      if (line === '') {
        continue;
      }
      lineIndex += 1;
      if (/^[A-Za-z]:[/\\]/.test(line)) {
        errors.push(
          `waiver entry ${lineIndex} has an invalid path (must be workspace-relative without a Windows drive letter)`,
        );
        continue;
      }
      const colon = line.indexOf(':');
      if (colon <= 0) {
        errors.push(`waiver entry ${lineIndex} must have the form "<relative-path>: <reason>"`);
        continue;
      }
      const rawPath = line.slice(0, colon);
      const reason = line.slice(colon + 1).trim();
      const normalized = normalizeWaiverPath(rawPath);
      if (normalized === undefined) {
        errors.push(
          `waiver entry ${lineIndex} has an invalid path "${rawPath.trim()}" (must be an exact workspace-relative path without wildcards or "..")`,
        );
        continue;
      }
      if (reason === '') {
        errors.push(`waiver entry ${lineIndex} for "${normalized}" requires a non-empty reason`);
        continue;
      }
      if (Array.from(reason).length > MAX_WAIVER_REASON_LENGTH || hasControlChar(reason)) {
        errors.push(
          `waiver entry ${lineIndex} for "${normalized}" reason must be at most ${MAX_WAIVER_REASON_LENGTH} printable characters`,
        );
        continue;
      }
      waivers.push({ path: normalized, reason });
    }
  }

  return errors.length > 0 ? { errors } : { waivers };
}

/**
 * Pure comparison of pre-attempt-1 and post-attempt snapshots (specs/frozen-guard, AC-08).
 * New paths present only in `after` are permitted; missing, kind-changed, or hash-changed baseline
 * paths are reported in lexicographical order unless waived.
 */
export function diffFrozenBaseline(
  before: GuardBaseline,
  after: GuardBaseline,
  waivers: readonly FrozenWaiver[] = [],
): { readonly violations: readonly FrozenViolation[]; readonly waived: readonly string[] } {
  const waivedPaths = new Set(waivers.map((w) => w.path));
  const violations: FrozenViolation[] = [];
  const waived: string[] = [];

  const keys = Object.keys(before.entries).sort();
  for (const path of keys) {
    const expected = before.entries[path];
    if (expected === undefined) {
      continue;
    }
    const actual = Object.hasOwn(after.entries, path) ? after.entries[path] : undefined;
    let change: FrozenChangeKind | undefined;
    if (actual === undefined) {
      change = 'deleted';
    } else if (actual.kind !== expected.kind) {
      change = 'replaced';
    } else if (actual.sha256 !== expected.sha256) {
      change = 'modified';
    }
    if (change === undefined) {
      continue;
    }
    if (waivedPaths.has(path)) {
      waived.push(path);
    } else {
      violations.push({ path, change });
    }
  }

  return { violations, waived };
}

export function formatFrozenFailure(violations: readonly FrozenViolation[]): string {
  const shown = violations.slice(0, MAX_FROZEN_LISTED_VIOLATIONS).map((v) => `- ${v.path} (${v.change})`);
  const remaining = violations.length - shown.length;
  if (remaining > 0) {
    shown.push(`(+ ${remaining} more)`);
  }
  return [
    'Frozen files were altered:',
    ...shown,
    'Restore these pre-existing files to their original contents, or have the operator supply an explicit waiver.',
  ].join('\n');
}
