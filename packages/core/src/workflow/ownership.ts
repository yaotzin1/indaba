import { pathsMeet } from '../mesh/intent.js';
import { matchesGlob } from '../support/glob.js';

const WILDCARD = /[*?[{]/;

function normalizePath(raw: string): string | undefined {
  let path = raw.trim().replaceAll('\\', '/');
  while (path.startsWith('./')) {
    path = path.slice(2);
  }
  if (path === '' || path.startsWith('/') || /^[A-Za-z]:/.test(path) || path.startsWith('~')) {
    return undefined;
  }
  const parts = path.split('/');
  if (parts.includes('..')) {
    return undefined;
  }
  return parts.filter((part, i) => part !== '.' && (part !== '' || i === parts.length - 1)).join('/');
}

function stripTrailingSlash(path: string): string {
  return path.endsWith('/') ? path.slice(0, -1) : path;
}

/**
 * Whether one ownership pattern covers `path`. For a concrete file path, glob patterns use exact glob matching and
 * literal/directory patterns match the exact path or anything inside that folder. When `path` itself is a glob or
 * directory prefix (as in an `INTENT` or `SPLIT` line), overlap is shared with `pathsMeet`.
 */
function patternCovers(rawPattern: string, path: string): boolean {
  const pattern = normalizePath(rawPattern);
  if (pattern === undefined) {
    return false;
  }
  const pathIsGlobOrDir = WILDCARD.test(path) || path.endsWith('/');
  if (pathIsGlobOrDir) {
    return pathsMeet([pattern], [path]);
  }
  if (WILDCARD.test(pattern)) {
    return matchesGlob(pattern, path);
  }
  const dir = stripTrailingSlash(pattern);
  return path === dir || path.startsWith(`${dir}/`);
}

/**
 * The role that owns `path` in `owners` (in declaration order), or `undefined` when no role owns it
 * (specs/path-ownership, AC-03).
 */
export function ownerOf(
  path: string,
  owners: Readonly<Record<string, readonly string[]>>,
): string | undefined {
  const clean = normalizePath(path);
  if (clean === undefined) {
    return undefined;
  }
  for (const [role, patterns] of Object.entries(owners)) {
    if (patterns.some((pattern) => patternCovers(pattern, clean))) {
      return role;
    }
  }
  return undefined;
}

/** Whether `role` itself owns `path` under `owners`. */
export function roleOwnsPath(
  role: string | undefined,
  path: string,
  owners: Readonly<Record<string, readonly string[]>>,
): boolean {
  if (role === undefined || !Object.hasOwn(owners, role)) {
    return false;
  }
  const clean = normalizePath(path);
  if (clean === undefined) {
    return false;
  }
  return owners[role]?.some((pattern) => patternCovers(pattern, clean)) ?? false;
}

/**
 * Whether `role` may change `path` directly (specs/path-ownership, AC-03): true when `role` owns `path` or when no
 * role owns `path`; false when another role owns it.
 */
export function mayRoleChangePath(
  role: string | undefined,
  path: string,
  owners: Readonly<Record<string, readonly string[]>>,
): boolean {
  if (roleOwnsPath(role, path, owners)) {
    return true;
  }
  return ownerOf(path, owners) === undefined;
}
