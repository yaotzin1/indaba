import { randomBytes } from 'node:crypto';
import { link, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { hmacSealer, type RunSealer } from '@indaba/engine';

/**
 * The key that seals the records of a run (specs/resume-safety, AC-06): 32 random bytes in the user's configuration
 * folder, outside every project. It is made on first use and never printed or logged.
 */
export const SEAL_KEY_FILE = join('indaba', 'run-seal.key');

/** Without a usable key nothing verifies, so a resume asks for the person's word instead of skipping the check. */
const UNUSABLE: RunSealer = { seal: () => '', matches: () => false };

const KEY = /^[0-9a-f]{64}$/;

const inside = (folder: string, path: string): boolean => {
  const rel = relative(folder, path);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};

async function readKey(file: string): Promise<Buffer | undefined> {
  const text = (await readFile(file, 'utf8')).trim();
  return KEY.test(text) ? Buffer.from(text, 'hex') : undefined;
}

/** Written whole and then linked into place: only the first caller wins, and no reader sees half a key. */
async function makeKey(file: string): Promise<void> {
  const temporary = `${file}.${randomBytes(8).toString('hex')}.tmp`;
  await writeFile(temporary, `${randomBytes(32).toString('hex')}\n`, { flag: 'wx', mode: 0o600 });
  try {
    await link(temporary, file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      throw error;
    }
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function userSealer(
  configFolder: string,
  projectDir: string,
  warn: (problem: string) => void = () => undefined,
): Promise<RunSealer> {
  const file = join(configFolder, SEAL_KEY_FILE);
  try {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    // A configuration folder inside the project would hand the key to whoever writes the project.
    if (inside(await realpath(projectDir), await realpath(dirname(file)))) {
      warn(`The seal key would lie inside the project (${file}), so no run can be verified.`);
      return UNUSABLE;
    }
    await makeKey(file);
    const key = await readKey(file);
    if (key === undefined) {
      warn(`${file} does not hold a key, so no run can be verified. Delete it and a new one is made.`);
      return UNUSABLE;
    }
    return hmacSealer(key);
  } catch {
    warn(`The seal key ${file} could not be made or read, so no run can be verified.`);
    return UNUSABLE;
  }
}
