/**
 * The saved grouping of a project, `.indaba/graph/settings.json` (specs/work-graph-feature-rules). The file is untrusted:
 * it may have come with the repository, and its folders may be links that point anywhere.
 */

import type { Stats } from 'node:fs';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  DEFAULT_WORK_SETTINGS,
  MAX_WORK_SETTINGS_BYTES,
  parseWorkSettings,
  type WorkSettings,
} from '@indaba/core';
import { Git } from '../workspace/git.js';
import { runSafely, type WorkRepository } from './history.js';

interface ReadSettings {
  readonly settings: WorkSettings;
  readonly state: 'none' | 'saved' | 'unreadable';
}

const NONE: ReadSettings = { settings: DEFAULT_WORK_SETTINGS, state: 'none' };
const UNREADABLE: ReadSettings = { settings: DEFAULT_WORK_SETTINGS, state: 'unreadable' };

/** Tells the temporary files of writes that overlap in one process apart. */
let writes = 0;

const foldersOf = (root: string): readonly string[] => [
  join(root, '.indaba'),
  join(root, '.indaba', 'graph'),
];

/** What is at a path, without following a link; `failed` when the file system would not say. */
async function entryAt(path: string): Promise<Stats | 'missing' | 'failed'> {
  try {
    return await lstat(path);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'failed';
  }
}

/** A file that git tracks came with the repository. The case is ignored, as some file systems ignore it. */
async function tracked(root: string): Promise<boolean> {
  try {
    const listed = await runSafely(
      new Git(),
      ['ls-files', '--', ':(icase).indaba/graph/settings.json'],
      root,
    );
    return listed.trim() !== '';
  } catch {
    // Without an answer from git the file is not taken as Indaba's own.
    return true;
  }
}

export async function readWorkSettings(repository: WorkRepository): Promise<ReadSettings> {
  for (const folder of foldersOf(repository.root)) {
    const found = await entryAt(folder);
    if (found === 'missing') {
      return NONE;
    }
    if (found === 'failed' || !found.isDirectory()) {
      return UNREADABLE;
    }
  }
  const file = join(repository.root, '.indaba', 'graph', 'settings.json');
  const found = await entryAt(file);
  if (found === 'missing') {
    return NONE;
  }
  if (
    found === 'failed' ||
    !found.isFile() ||
    found.size > MAX_WORK_SETTINGS_BYTES ||
    (await tracked(repository.root))
  ) {
    return UNREADABLE;
  }
  try {
    const bytes = await readFile(file);
    if (bytes.length > MAX_WORK_SETTINGS_BYTES) {
      return UNREADABLE;
    }
    const settings = parseWorkSettings(JSON.parse(bytes.toString('utf8')));
    return settings === undefined ? UNREADABLE : { settings, state: 'saved' };
  } catch {
    return UNREADABLE;
  }
}

/** Creates a folder if it is not there, and says whether what is there now is a real folder. */
async function realFolder(path: string): Promise<boolean> {
  try {
    await mkdir(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      return false;
    }
  }
  const found = await entryAt(path);
  return typeof found !== 'string' && found.isDirectory();
}

/** False when nothing could be written safely. */
export async function writeWorkSettings(
  repository: WorkRepository,
  settings: WorkSettings,
): Promise<boolean> {
  const valid = parseWorkSettings(settings);
  if (valid === undefined) {
    return false;
  }
  const text = JSON.stringify(valid);
  if (Buffer.byteLength(text, 'utf8') > MAX_WORK_SETTINGS_BYTES || (await tracked(repository.root))) {
    return false;
  }
  for (const folder of foldersOf(repository.root)) {
    if (!(await realFolder(folder))) {
      return false;
    }
  }
  const file = join(repository.root, '.indaba', 'graph', 'settings.json');
  writes += 1;
  const temporary = `${file}.${process.pid}.${writes}.tmp`;
  try {
    await writeFile(temporary, text, { flag: 'wx' });
    await rename(temporary, file);
    return true;
  } catch {
    await rm(temporary, { force: true }).catch(() => undefined);
    return false;
  }
}
