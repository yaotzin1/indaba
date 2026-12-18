import { execFileSync } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_WORK_SETTINGS, MAX_WORK_SETTINGS_BYTES, type WorkSettings } from '@indaba/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readWorkSettings, type WorkRepository, writeWorkSettings } from '../src/index.js';

// specs/work-graph-feature-rules, AC-08 and AC-09: the saved grouping.

const SETTINGS: WorkSettings = {
  version: 1,
  grouping: 'folders',
  shared: 'each',
  assignments: [{ kind: 'folder', target: 'src/a', feature: 'login' }],
};

/** Under the commit hook, git's own variables would point every call at this repository. */
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
const git = (cwd: string, ...args: string[]): void => {
  execFileSync('git', args, { cwd, env, stdio: 'ignore' });
};

let root: string;
let repository: WorkRepository;
let folder: string;
let file: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'indaba-settings-'));
  git(root, 'init');
  repository = { root, project: 'p', head: null };
  folder = join(root, '.indaba', 'graph');
  file = join(folder, 'settings.json');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const put = async (text: string): Promise<void> => {
  await mkdir(folder, { recursive: true });
  await writeFile(file, text);
};

const UNREADABLE = { settings: DEFAULT_WORK_SETTINGS, state: 'unreadable' };

describe('the saved grouping', () => {
  it('is none until written, then is read back and can be replaced', async () => {
    expect(await readWorkSettings(repository)).toEqual({ settings: DEFAULT_WORK_SETTINGS, state: 'none' });
    await mkdir(join(root, '.indaba'));
    expect((await readWorkSettings(repository)).state).toBe('none');
    expect(await writeWorkSettings(repository, SETTINGS)).toBe(true);
    expect(await readWorkSettings(repository)).toEqual({ settings: SETTINGS, state: 'saved' });
    expect(await writeWorkSettings(repository, DEFAULT_WORK_SETTINGS)).toBe(true);
    expect((await readWorkSettings(repository)).settings).toEqual(DEFAULT_WORK_SETTINGS);
    expect(await readdir(folder)).toEqual(['settings.json']);
  });

  it('keeps every one of the writes that overlap whole', async () => {
    const both = await Promise.all([
      writeWorkSettings(repository, SETTINGS),
      writeWorkSettings(repository, SETTINGS),
    ]);
    expect(both).toContain(true);
    expect((await readWorkSettings(repository)).settings).toEqual(SETTINGS);
    expect(await readdir(folder)).toEqual(['settings.json']);
  });

  it.each([
    ['text that is not JSON', '{'],
    ['a value that is not allowed', JSON.stringify({ ...SETTINGS, grouping: 'other' })],
    ['a file that is too large', ' '.repeat(MAX_WORK_SETTINGS_BYTES + 1)],
  ])('is unreadable for %s, and a write replaces it', async (_, text) => {
    await put(text);
    expect(await readWorkSettings(repository)).toEqual(UNREADABLE);
    expect(await writeWorkSettings(repository, SETTINGS)).toBe(true);
    expect((await readWorkSettings(repository)).state).toBe('saved');
  });

  it('is unreadable when a folder stands where the file belongs, and leaves no temporary file', async () => {
    await mkdir(file, { recursive: true });
    expect(await readWorkSettings(repository)).toEqual(UNREADABLE);
    expect(await writeWorkSettings(repository, SETTINGS)).toBe(false);
    expect(await readdir(folder)).toEqual(['settings.json']);
  });

  it.each(['.indaba', '.indaba/graph'])('never goes through %s when it is a link', async (linked) => {
    const outside = await mkdtemp(join(tmpdir(), 'indaba-outside-'));
    try {
      if (linked !== '.indaba') {
        await mkdir(join(root, '.indaba'));
      }
      // A junction needs no privilege on Windows; elsewhere the type is ignored.
      await symlink(outside, join(root, linked), 'junction');
      expect(await readWorkSettings(repository)).toEqual(UNREADABLE);
      expect(await writeWorkSettings(repository, SETTINGS)).toBe(false);
      expect(await readdir(outside)).toEqual([]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('writes nothing when a file stands where a folder belongs', async () => {
    await writeFile(join(root, '.indaba'), 'x');
    expect(await readWorkSettings(repository)).toEqual(UNREADABLE);
    expect(await writeWorkSettings(repository, SETTINGS)).toBe(false);
    expect((await lstat(join(root, '.indaba'))).isFile()).toBe(true);
  });

  it('neither reads nor overwrites a file that git tracks', async () => {
    const text = JSON.stringify(SETTINGS);
    await put(text);
    git(root, 'add', '-f', '.indaba/graph/settings.json');
    expect(await readWorkSettings(repository)).toEqual(UNREADABLE);
    expect(await writeWorkSettings(repository, DEFAULT_WORK_SETTINGS)).toBe(false);
    expect(await readFile(file, 'utf8')).toBe(text);
  });

  it('refuses settings that are not allowed, and writes nothing', async () => {
    const bad = { ...SETTINGS, assignments: [{ kind: 'file', target: '../x', feature: 'a' }] };
    expect(await writeWorkSettings(repository, bad as WorkSettings)).toBe(false);
    expect((await readWorkSettings(repository)).state).toBe('none');
  });

  it('is not taken as its own when git cannot answer', async () => {
    await put(JSON.stringify(SETTINGS));
    await rm(join(root, '.git'), { recursive: true, force: true });
    await writeFile(join(root, '.git'), 'gitdir: nowhere');
    expect(await readWorkSettings(repository)).toEqual(UNREADABLE);
    expect(await writeWorkSettings(repository, SETTINGS)).toBe(false);
  });
});
