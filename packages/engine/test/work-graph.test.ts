import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cachedWorkHistory,
  openWorkRepository,
  parseWorkLog,
  readWorkHistory,
  workPath,
} from '../src/index.js';
import { makeTempDir } from './support.js';

/**
 * A test's git must never see the variables a hook exports: with `GIT_DIR` set, `init`, `config` and `commit` work on
 * the repository being committed to and not on the temporary one.
 */
const CLEAN_ENV = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)));

const record = (id: string, subject: string) =>
  `\x01${id}\0\x00100\0${subject}\0Indaba-Feature: A\x02Indaba-Feature: B\0\n:100644 100644 x y M\0\x01odd\0` +
  `1\t2\t\x01odd\0`;

describe('the git log reader', () => {
  it('takes fields by position, so a subject or a path cannot pose as a commit', () => {
    const [first, second] = parseWorkLog(record('a', '\x01b') + record('c', 's'), false);
    expect(first).toMatchObject({ id: 'a', subject: '\x01b', trailers: { 'Indaba-Feature': ['A', 'B'] } });
    expect(first?.files).toEqual([{ path: '\x01odd', blob: 'y', changed: 3 }]);
    expect(second?.id).toBe('c');
  });

  it('drops the last commit of output that was cut off', () => {
    expect(parseWorkLog(record('a', 's') + record('c', 's').slice(0, 20), true).map((c) => c.id)).toEqual([
      'a',
    ]);
  });

  it('refuses a path that leaves the repository', () => {
    expect(workPath('/r', '/r/a', '../b')).toBe('b');
    expect(workPath('/r', '/r', '../b')).toBeUndefined();
    expect(workPath('/r', '/r', '.')).toBeUndefined();
  });

  it('says where the history was cut by a bound of commits or of bytes', async () => {
    const dir = await makeTempDir();
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args], {
        cwd: dir,
        stdio: 'ignore',
        env: CLEAN_ENV,
      });
    git('init', '-b', 'main');
    for (const name of ['a', 'b', 'c']) {
      await writeFile(join(dir, name), name);
      git('add', '.');
      git('commit', '-m', name);
    }
    const repository = await openWorkRepository(dir);
    const two = await readWorkHistory(repository, { limit: 2 });
    expect(two.commits.map((c) => c.subject)).toEqual(['c', 'b']);
    expect(two.stoppedAt).toBe(two.commits[1]?.id);
    const cut = await readWorkHistory(repository, { maxBytes: 1 });
    expect(cut.commits.length).toBeLessThan(3);
    expect((await readWorkHistory(repository)).stoppedAt).toBeNull();
  });

  it('reads tags, naming the commit of an annotated one, and notices a new tag despite the cache', async () => {
    const dir = await makeTempDir();
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args], {
        cwd: dir,
        stdio: 'ignore',
        env: CLEAN_ENV,
      });
    git('init', '-b', 'main');
    await writeFile(join(dir, 'a'), 'a');
    git('add', '.');
    git('commit', '-m', 'a');
    const repository = await openWorkRepository(dir);
    expect((await cachedWorkHistory(repository)).history.tags).toEqual([]);
    git('tag', 'light');
    git('tag', '-a', 'heavy', '-m', 'heavy');
    const { history } = await cachedWorkHistory(repository);
    expect([...(history.tags ?? [])].sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: 'heavy', commit: repository.head },
      { name: 'light', commit: repository.head },
    ]);
    expect((await cachedWorkHistory(repository)).history).toEqual(history);
  });
});
