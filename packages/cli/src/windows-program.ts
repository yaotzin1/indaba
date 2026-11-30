import { win32 } from 'node:path';

/**
 * A program that ships with Windows, by its full path, so that no search for it takes place. `systemRoot` is where
 * Windows is installed, which the composition root reads.
 */
export function windowsSystemProgram(name: string, systemRoot: string | undefined): string {
  const base = systemRoot !== undefined && win32.isAbsolute(systemRoot) ? systemRoot : 'C:\\Windows';
  return win32.join(base, 'System32', name);
}
