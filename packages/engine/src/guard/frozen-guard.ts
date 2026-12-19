import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readdir, readlink, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type {
  BaselineCapableGuard,
  BaselineEntry,
  GuardBaseline,
  GuardCheckContext,
  GuardDefinition,
} from '@indaba/core';
import {
  diffFrozenBaseline,
  formatFrozenFailure,
  GuardResult,
  GuardType,
  matchesAny,
  WorkspaceError,
} from '@indaba/core';

/** Maximum file size hashed by `FrozenGuard` (256 MiB, matching `ReadBaseline`); larger files fail closed. */
export const MAX_FROZEN_FILE_BYTES = 256 * 1024 * 1024;
/** Maximum directory entries walked in one snapshot so a symlink loop or giant tree fails closed. */
export const MAX_FROZEN_WALK_ENTRIES = 100_000;

const SKIPPED_DIRS = new Set(['.git', '.indaba']);

export interface FrozenInspectionReport {
  readonly baselineCount: number;
  readonly violations: number;
  readonly waived: readonly string[];
}

const inspectionReports = new WeakMap<GuardBaseline, FrozenInspectionReport>();

/** `@internal` Reads the last `FrozenGuard` inspection summary recorded for a baseline object. */
export function frozenReportOf(baseline: GuardBaseline): FrozenInspectionReport | undefined {
  return inspectionReports.get(baseline);
}

function isInside(base: string, candidate: string): boolean {
  const rel = relative(base, candidate);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

export function isValidFrozenGlob(glob: string): boolean {
  if (glob.includes('\0')) {
    return false;
  }
  const trimmed = glob.trim();
  if (trimmed === '' || trimmed.startsWith('/') || trimmed.startsWith('\\') || /^[A-Za-z]:/.test(trimmed)) {
    return false;
  }
  const parts = trimmed.replaceAll('\\', '/').split('/');
  return !parts.includes('..');
}

function sha256String(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

async function sha256File(filePath: string): Promise<string> {
  return await new Promise<string>((resolveHash, rejectHash) => {
    const hash = createHash('sha256');
    let bytes = 0;
    const stream = createReadStream(filePath);
    stream.on('data', (chunk: Buffer | string) => {
      const size = typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length;
      bytes += size;
      if (bytes > MAX_FROZEN_FILE_BYTES) {
        stream.destroy(
          new WorkspaceError(`Frozen file exceeds the ${MAX_FROZEN_FILE_BYTES}-byte hashing ceiling.`),
        );
        return;
      }
      hash.update(chunk);
    });
    stream.on('error', (err) => {
      rejectHash(
        err instanceof WorkspaceError ? err : new WorkspaceError(`Cannot read frozen file: ${err.message}`),
      );
    });
    stream.on('end', () => {
      resolveHash(hash.digest('hex'));
    });
  });
}

async function resolveWorkdir(workdir: string): Promise<string> {
  try {
    return await realpath(workdir);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new WorkspaceError(`Cannot inspect working directory: ${detail}`);
  }
}

async function snapshotMatched(
  patterns: readonly string[],
  base: string,
): Promise<Record<string, BaselineEntry>> {
  for (const pattern of patterns) {
    if (!isValidFrozenGlob(pattern)) {
      throw new WorkspaceError(
        `Frozen guard glob "${pattern}" escapes or is invalid for the working directory.`,
      );
    }
  }

  const entries: Record<string, BaselineEntry> = {};
  let visited = 0;

  const walk = async (dirAbs: string, relPrefix: string): Promise<void> => {
    const items = await readdir(dirAbs, { withFileTypes: true });
    items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const item of items) {
      if (relPrefix === '' && SKIPPED_DIRS.has(item.name)) {
        continue;
      }
      visited += 1;
      if (visited > MAX_FROZEN_WALK_ENTRIES) {
        throw new WorkspaceError(`Frozen guard walk exceeded ${MAX_FROZEN_WALK_ENTRIES} filesystem entries.`);
      }

      const fullPath = join(dirAbs, item.name);
      const relPath = relPrefix === '' ? item.name : `${relPrefix}/${item.name}`;
      const info = await lstat(fullPath);

      if (info.isSymbolicLink()) {
        let targetAbs: string;
        try {
          targetAbs = await realpath(fullPath);
        } catch {
          // Broken symlink whose lexical target still must not escape base
          const rawTarget = await readlink(fullPath);
          const candidate = resolve(dirAbs, rawTarget);
          if (!isInside(base, candidate)) {
            throw new WorkspaceError(`Symlink "${relPath}" escapes the working directory.`);
          }
          if (matchesAny(patterns, relPath)) {
            entries[relPath] = { kind: 'symlink', sha256: sha256String(rawTarget) };
          }
          continue;
        }
        if (!isInside(base, targetAbs)) {
          throw new WorkspaceError(`Symlink "${relPath}" escapes the working directory.`);
        }
        if (matchesAny(patterns, relPath)) {
          const rawTarget = await readlink(fullPath);
          entries[relPath] = { kind: 'symlink', sha256: sha256String(rawTarget) };
        }
      } else if (info.isDirectory()) {
        await walk(fullPath, relPath);
      } else if (info.isFile()) {
        if (matchesAny(patterns, relPath)) {
          entries[relPath] = { kind: 'file', sha256: await sha256File(fullPath) };
        }
      }
    }
  };

  await walk(base, '');
  return entries;
}

/**
 * Git-independent immutability ratchet (`type: "frozen"`, specs/frozen-guard).
 * Captures SHA-256 digests of matched existing files once before Attempt 1, allows new files,
 * and refuses modifications, deletions, or replacements of baseline entries unless waived.
 */
export class FrozenGuard implements BaselineCapableGuard {
  readonly type: string = GuardType.Frozen;
  readonly description =
    'Passes when every pre-existing file matching the listed globs is unchanged; new files are allowed.';

  async prepare(guard: GuardDefinition, workdir: string): Promise<GuardBaseline> {
    if (guard.paths.length === 0) {
      throw new WorkspaceError('Guard "frozen" requires at least one path glob.');
    }
    const base = await resolveWorkdir(workdir);
    const entries = await snapshotMatched(guard.paths, base);
    return { version: 1, entries };
  }

  async checkWithBaseline(
    guard: GuardDefinition,
    workdir: string,
    baseline: GuardBaseline,
    context?: GuardCheckContext,
  ): Promise<GuardResult> {
    try {
      const base = await resolveWorkdir(workdir);
      const afterEntries = await snapshotMatched(guard.paths, base);

      // If a baseline file was replaced by a directory (or special node), `snapshotMatched` walked or skipped it
      // rather than recording a file entry. Check `lstat` on missing baseline paths to report `replaced` accurately.
      for (const [relPath, expected] of Object.entries(baseline.entries)) {
        if (Object.hasOwn(afterEntries, relPath)) {
          continue;
        }
        const candidate = resolve(base, relPath);
        if (!isInside(base, candidate)) {
          continue;
        }
        try {
          const stat = await lstat(candidate);
          if (stat.isDirectory() || (!stat.isFile() && !stat.isSymbolicLink())) {
            afterEntries[relPath] = {
              kind: expected.kind === 'file' ? 'symlink' : 'file',
              sha256: '',
            };
          }
        } catch {
          // Path no longer exists on disk -> remains absent so diffFrozenBaseline reports `deleted`.
        }
      }

      const diff = diffFrozenBaseline(baseline, { version: 1, entries: afterEntries }, context?.waivers);
      inspectionReports.set(baseline, {
        baselineCount: Object.keys(baseline.entries).length,
        violations: diff.violations.length,
        waived: diff.waived,
      });

      if (diff.violations.length === 0) {
        return GuardResult.pass();
      }
      return GuardResult.fail(formatFrozenFailure(diff.violations));
    } catch (error) {
      if (error instanceof WorkspaceError) {
        return GuardResult.fail(error.message);
      }
      throw error;
    }
  }

  async check(_guard: GuardDefinition, _workdir: string): Promise<GuardResult> {
    return GuardResult.fail('Guard "frozen" requires a pre-step baseline.');
  }
}
