import { appendFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isRunId } from '../trace/records.js';
import { isInsideProject } from './confine.js';

/**
 * Which runs have already continued a run. It only warns: a resume that was cancelled has to stay possible to repeat,
 * and the note is not sealed.
 */
const MAX_LISTED = 20;

const noteOf = (traceId: string): string => `.indaba/runs/${traceId}/resumed.txt`;

export async function resumedBefore(projectDir: string, traceId: string): Promise<readonly string[]> {
  try {
    if (!(await isInsideProject(projectDir, noteOf(traceId)))) {
      return [];
    }
    const text = await readFile(join(projectDir, noteOf(traceId)), 'utf8');
    return text.split('\n').filter(isRunId).slice(-MAX_LISTED);
  } catch {
    return [];
  }
}

/** Never throws into the run. */
export async function noteResumed(projectDir: string, from: string, by: string): Promise<void> {
  try {
    if (await isInsideProject(projectDir, noteOf(from))) {
      await appendFile(join(projectDir, noteOf(from)), `${by}\n`, { mode: 0o600 });
    }
  } catch {
    // The warning is lost and nothing else.
  }
}
