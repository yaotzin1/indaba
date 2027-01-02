import { lstat, mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import type { BaselineEntry, GuardBaseline } from '@indaba/core';
import { WorkspaceError } from '@indaba/core';
import { sha256 } from '../resume/digest.js';

const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function isInside(base: string, candidate: string): boolean {
  const rel = relative(base, candidate);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

async function ensureNotLink(dirPath: string, base: string): Promise<void> {
  try {
    const info = await lstat(dirPath);
    if (info.isSymbolicLink()) {
      throw new WorkspaceError('Refusing to access guard baselines through a symbolic link.');
    }
    const resolved = await realpath(dirPath);
    if (!isInside(base, resolved)) {
      throw new WorkspaceError('Guard baselines directory escapes the project root.');
    }
  } catch (error) {
    if (error instanceof WorkspaceError) {
      throw error;
    }
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') {
      throw new WorkspaceError('Cannot inspect guard baselines directory.');
    }
  }
}

async function baselineFilePath(
  projectDir: string,
  taskId: string,
  stepId: string,
  createDirs: boolean,
): Promise<string> {
  if (!SAFE_SEGMENT.test(taskId) || !SAFE_SEGMENT.test(stepId)) {
    throw new WorkspaceError('Invalid task or step identifier for guard baseline storage.');
  }
  let base: string;
  try {
    base = await realpath(projectDir);
  } catch {
    throw new WorkspaceError('Cannot resolve project directory for guard baseline storage.');
  }

  const indabaDir = join(base, '.indaba');
  const baselinesDir = join(indabaDir, 'baselines');
  const taskDir = join(baselinesDir, taskId);

  await ensureNotLink(indabaDir, base);
  await ensureNotLink(baselinesDir, base);
  await ensureNotLink(taskDir, base);

  if (createDirs) {
    await mkdir(taskDir, { recursive: true });
    await ensureNotLink(indabaDir, base);
    await ensureNotLink(baselinesDir, base);
    await ensureNotLink(taskDir, base);
  }

  const target = join(taskDir, `${stepId}.json`);
  if (!isInside(base, target)) {
    throw new WorkspaceError('Guard baseline path escapes the project directory.');
  }
  return target;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseGuardBaseline(raw: unknown): GuardBaseline | undefined {
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.entries)) {
    return undefined;
  }
  const entries: Record<string, BaselineEntry> = {};
  for (const [pathKey, val] of Object.entries(raw.entries)) {
    if (
      pathKey === '' ||
      pathKey.includes('\0') ||
      pathKey.split('/').includes('..') ||
      !isRecord(val) ||
      (val.kind !== 'file' && val.kind !== 'symlink') ||
      typeof val.sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(val.sha256)
    ) {
      return undefined;
    }
    entries[pathKey] = { kind: val.kind, sha256: val.sha256 };
  }
  return { version: 1, entries };
}

function parsePersistedMap(text: string): ReadonlyMap<number, GuardBaseline> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new WorkspaceError('Persisted guard baseline file is corrupt JSON.');
  }
  if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.guards)) {
    throw new WorkspaceError('Persisted guard baseline file has an invalid structure.');
  }
  const result = new Map<number, GuardBaseline>();
  for (const [indexKey, rawBaseline] of Object.entries(parsed.guards)) {
    if (!/^\d+$/.test(indexKey)) {
      throw new WorkspaceError('Persisted guard baseline index is invalid.');
    }
    const baseline = parseGuardBaseline(rawBaseline);
    if (baseline === undefined) {
      throw new WorkspaceError('Persisted guard baseline entry is invalid.');
    }
    result.set(Number(indexKey), baseline);
  }
  return result;
}

/**
 * Loads a previously persisted pre-Attempt-1 guard baseline map for `(taskId, stepId)`, or returns
 * `undefined` when none has been recorded yet. Fails closed with `WorkspaceError` if the file exists
 * and is unreadable, a symlink, or malformed (specs/frozen-guard, AC-06).
 */
export async function loadStepGuardBaselines(
  projectDir: string,
  taskId: string,
  stepId: string,
  /** The digest the file had when it was verified; other content is refused (specs/resume-safety). */
  expectedSha256?: string,
): Promise<ReadonlyMap<number, GuardBaseline> | undefined> {
  const filePath = await baselineFilePath(projectDir, taskId, stepId, false);
  let info: Awaited<ReturnType<typeof lstat>>;
  try {
    info = await lstat(filePath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return undefined;
    }
    throw new WorkspaceError('Cannot inspect persisted guard baseline file.');
  }
  if (info.isSymbolicLink() || !info.isFile()) {
    throw new WorkspaceError('Persisted guard baseline path is not a regular file.');
  }
  let text: string;
  try {
    text = await readFile(filePath, 'utf8');
  } catch {
    throw new WorkspaceError('Cannot read persisted guard baseline file.');
  }
  if (expectedSha256 !== undefined && sha256(text) !== expectedSha256) {
    throw new WorkspaceError(
      'Persisted guard baseline file changed after the records of the run were checked.',
    );
  }
  return parsePersistedMap(text);
}

/** Atomically persists the pre-Attempt-1 guard baseline map for `(taskId, stepId)` under `.indaba/baselines/`. */
export async function saveStepGuardBaselines(
  projectDir: string,
  taskId: string,
  stepId: string,
  baselines: ReadonlyMap<number, GuardBaseline>,
): Promise<string> {
  if (baselines.size === 0) {
    return '';
  }
  const filePath = await baselineFilePath(projectDir, taskId, stepId, true);
  const guardsObj: Record<string, GuardBaseline> = {};
  for (const [index, baseline] of [...baselines.entries()].sort(([a], [b]) => a - b)) {
    guardsObj[String(index)] = baseline;
  }
  const payload = `${JSON.stringify({ version: 1, guards: guardsObj }, null, 2)}\n`;
  const tempPath = `${filePath}.tmp`;
  try {
    await writeFile(tempPath, payload, 'utf8');
    await rename(tempPath, filePath);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new WorkspaceError(`Cannot persist guard baseline: ${detail}`);
  }
  // The digest of what was written, never of what a file holds later.
  return sha256(payload);
}
