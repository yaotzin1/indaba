import { lstat, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';

/** True when the path stays inside the root once links are followed. */
export async function isInsideProject(projectDir: string, path: string): Promise<boolean> {
  if (isAbsolute(path) || path === '' || path.split(/[\\/]/).includes('..')) {
    return false;
  }
  try {
    const root = await realpath(projectDir);
    const rel = relative(root, await realpath(join(root, path)));
    return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
  } catch {
    // A file that is not there leaves nothing to follow; the written path was checked above.
    return true;
  }
}

/** What a record's file turns out to be: `other` is anything that is not a plain file, a link included. */
export async function fileKind(
  projectDir: string,
  path: string,
): Promise<'file' | 'absent' | 'other' | 'outside'> {
  if (!(await isInsideProject(projectDir, path))) {
    return 'outside';
  }
  try {
    return (await lstat(join(projectDir, path))).isFile() ? 'file' : 'other';
  } catch {
    return 'absent';
  }
}
