import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rename, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_WORK_SETTINGS } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { main } from '../src/index.js';
import { captureIo, makeTempDir } from './support.js';

// specs/work-graph-index: the command against a real repository.

/**
 * A test's git must never see the variables a hook exports: with `GIT_DIR` set, `init`, `config` and `commit` work on
 * the repository being committed to and not on the temporary one.
 */
const CLEAN_ENV = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)));

function git(cwd: string, ...args: string[]): void {
  execFileSync(
    'git',
    ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', '-c', 'core.autocrlf=false', ...args],
    {
      cwd,
      stdio: 'ignore',
      env: CLEAN_ENV,
    },
  );
}

async function repository(): Promise<string> {
  const dir = await makeTempDir();
  git(dir, 'init', '-b', 'main');
  await mkdir(join(dir, 'src'));
  await writeFile(join(dir, 'src', 'a.ts'), 'one\ntwo\nthree\n');
  await writeFile(join(dir, 'src', 'b.ts'), 'b\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-m', 'feat(core): start');
  git(dir, 'mv', 'src/a.ts', 'src/c.ts');
  await writeFile(join(dir, 'src', 'b.ts'), 'b2\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-m', 'move it', '-m', 'Indaba-Feature: Alpha');
  return dir;
}

async function graph(dir: string, ...args: string[]) {
  const captured = captureIo(dir, {});
  const code = await main(['graph', ...args], captured.io);
  return { code, out: captured.stdout(), err: captured.stderr() };
}

describe('indaba graph', () => {
  it('shows features and files that change together, and says which are guessed', async () => {
    const dir = await repository();
    const { code, out } = await graph(dir);
    expect(code).toBe(0);
    expect(out).toContain(
      '2 commits, 2 features, 2 files\nAuto grouping: no project folders are used, because there are fewer than 6 files to judge, not counting docs, tests and tooling folders. Other rules still apply.\n\n',
    );
    expect(out).toContain('core  1 commit, 2 files (guessed: scope)');
    expect(out).toContain('Alpha  1 commit, 2 files\n');
    expect(out).toContain('2x  src/b.ts  src/c.ts');
  });

  it('answers for a file by its earlier name, for a feature, and as JSON', async () => {
    const dir = await repository();
    const file = await graph(join(dir, 'src'), '--file', 'c.ts');
    expect(file.out).toContain('Alpha');
    expect(file.out).toContain('src/b.ts');
    const feature = await graph(dir, '--feature', 'Alpha');
    expect(feature.out).toContain('move it');
    const json = await graph(dir, '--json');
    const parsed: unknown = JSON.parse(json.out);
    expect(parsed).toMatchObject({
      version: 1,
      files: [{ path: 'src/b.ts' }, { path: 'src/c.ts', earlier: ['src/a.ts'] }],
    });
    expect(json.out).not.toContain('example.invalid');
    expect(file.out).not.toContain('Auto grouping');
    expect(feature.out).not.toContain('Auto grouping');
    const grouping = { layout: 'none', reason: 'too-few-files' };
    expect(parsed).toMatchObject({ grouping, moduleFolders: [] });
    for (const narrowed of [
      ['--file', 'src/c.ts'],
      ['--feature', 'Alpha'],
    ]) {
      const answer: unknown = JSON.parse((await graph(dir, ...narrowed, '--json')).out);
      expect(answer).toMatchObject({ version: 1, grouping });
    }
  });

  it('says which folders Auto took as features', async () => {
    const dir = await repository();
    for (const name of ['alpha', 'beta']) {
      await mkdir(join(dir, 'packages', name), { recursive: true });
      for (const file of ['package.json', 'one.ts', 'two.ts']) {
        await writeFile(join(dir, 'packages', name, file), `${name} ${file}\n`);
      }
      git(dir, 'add', '.');
      git(dir, 'commit', '-m', `add ${name}`);
    }
    const { out } = await graph(dir);
    expect(out).toContain(
      'Auto grouping: 2 packages, such as alpha and beta, hold 6 of 8 files, not counting docs, tests and tooling folders. Other rules also apply.\n\n',
    );
    expect(out).toContain('alpha  1 commit, 3 files (guessed: layout)');
  });

  it('groups as --group and --shared ask, or as was saved, and saves nothing', async () => {
    const dir = await repository();
    git(dir, 'tag', 'v1');
    const releases = await graph(dir, '--group', 'releases', '--shared', 'each');
    expect(releases.out).toContain(
      'Grouping by releases: 1 release, the newest v1. Each holds the commits since the tag before it.\n',
    );
    expect(releases.out).toContain('v1  2 commits, ');
    const specs = await graph(dir, '--group', 'specs', '--shared', 'each');
    expect(specs.out).toContain(
      'Grouping by specs: no spec folder was found, so only stated and chosen features are used. A commit that touches several features counts in each.\n',
    );
    for (const mode of ['folders', 'packages']) {
      expect((await graph(dir, '--group', mode)).out).toContain(`Grouping by ${mode}: `);
    }
    const settings = join(dir, '.indaba', 'graph', 'settings.json');
    await expect(readFile(settings)).rejects.toThrow();
    await writeFile(settings, '{"version":1,"grouping":"specs","shared":"one","assignments":[]}');
    expect((await graph(dir)).out).toContain('Grouping by specs: ');
    await writeFile(settings, 'not json');
    const damaged = await graph(dir);
    expect(damaged.err).toContain('The saved grouping could not be read, so Auto is used.');
    expect(damaged.out).toContain('Auto grouping: ');
    for (const [args, message] of [
      [['--group', 'tags'], '--group takes auto, specs, folders, packages or releases.'],
      [['--shared', 'all'], '--shared takes one or each.'],
      [['--open', '--group', 'auto'], '--open takes only --workdir.'],
    ] as const) {
      const refused = await graph(dir, ...args);
      expect(refused.code).toBe(2);
      expect(refused.err).toContain(message);
    }
  });

  it('keeps a cache that git ignores and that a new commit replaces', async () => {
    const dir = await repository();
    await graph(dir);
    expect(await readFile(join(dir, '.indaba', 'graph', '.gitignore'), 'utf8')).toBe('*\n');
    expect((await graph(dir)).out).toContain('2 commits');
    await writeFile(join(dir, 'd'), 'd\n');
    git(dir, 'add', 'd');
    git(dir, 'commit', '-m', 'more');
    expect((await graph(dir)).out).toContain('3 commits');
  });

  it('ignores a cache the repository tracks', async () => {
    const dir = await repository();
    await graph(dir);
    const file = join(dir, '.indaba', 'graph', 'history.json');
    const forged = (await readFile(file, 'utf8')).replaceAll('move it', 'forged');
    await writeFile(file, forged);
    git(dir, 'add', '-f', '.indaba/graph/history.json');
    const { out, err } = await graph(dir, '--feature', 'Alpha');
    expect(out).toContain('move it');
    expect(err).toContain('without a cache');
  });

  it('writes nothing through a linked cache folder', async (context) => {
    const dir = await repository();
    const outside = await makeTempDir();
    await mkdir(join(dir, '.indaba'));
    try {
      await symlink(outside, join(dir, '.indaba', 'graph'), 'junction');
    } catch {
      context.skip();
    }
    const { code, err } = await graph(dir);
    expect(code).toBe(0);
    expect(err).toContain('without a cache');
    await expect(readFile(join(outside, 'history.json'))).rejects.toThrow();
    await rename(join(dir, '.indaba'), join(dir, '.gone'));
  });

  it('runs no program the repository configures', async () => {
    const dir = await repository();
    const marker = join(dir, 'ran');
    const command = `node -e "require('fs').writeFileSync('${marker.replaceAll('\\', '/')}','x')"`;
    git(dir, 'config', 'core.fsmonitor', command);
    git(dir, 'config', 'diff.external', command);
    expect((await graph(dir)).code).toBe(0);
    await expect(readFile(marker)).rejects.toThrow();
  });

  it('refuses a partial clone', async () => {
    const dir = await repository();
    git(dir, 'config', 'remote.origin.promisor', 'true');
    const { code, err } = await graph(dir);
    expect(code).toBe(1);
    expect(err).toContain('partial clone');
  });

  it('handles a repository with no commit and a folder that is none', async () => {
    const empty = await makeTempDir();
    git(empty, 'init', '-b', 'main');
    expect((await graph(empty)).out).toContain('no commits');
    const none = await graph(await makeTempDir());
    expect(none.code).toBe(2);
    expect(none.err).toContain('not inside a git repository');
  });

  it('refuses mistaken options', async () => {
    const dir = await repository();
    for (const args of [
      ['--since', '2026-02-30'],
      ['--file', 'a', '--feature', 'b'],
      ['--nope'],
      ['--file', '../x'],
    ]) {
      expect((await graph(dir, ...args)).code).toBe(2);
    }
    expect((await graph(dir, '--feature', 'none')).code).toBe(1);
    expect((await graph(dir, '--help')).out).toContain('--until');
    expect((await graph(dir, '--since', '2000-01-01', '--until', '2000-01-02')).out).toContain('no commits');
  });
});

describe('indaba graph with a history or a cache that is not whole', () => {
  it('says that a shallow clone is missing history', async () => {
    const source = await repository();
    const target = join(await makeTempDir(), 'clone');
    git(source, 'clone', '--depth', '1', `file://${source.replaceAll('\\', '/')}`, target);
    expect((await graph(target)).out).toContain('shallow clone');
  });

  it('reads git again when the cache is damaged', async () => {
    const dir = await repository();
    await graph(dir);
    const file = join(dir, '.indaba', 'graph', 'history.json');
    for (const damage of ['not json', '{"key":1,"history":{"commits":[{}]}}']) {
      await writeFile(file, damage);
      expect((await graph(dir)).out).toContain('2 commits');
    }
  });
});

describe('indaba graph --open', () => {
  it('serves the web view on the graph page, with the graph of the repository', async () => {
    const dir = await repository();
    const stop = new AbortController();
    let provided: unknown;
    let narrowed: unknown;
    let opened = '';
    const captured = captureIo(dir, {});
    const done = main(['graph', '--open'], {
      ...captured.io,
      signal: stop.signal,
      openBrowser: async (url) => {
        opened = url;
        return true;
      },
      loadServer: async () => ({
        server: {
          defaultPageDirectory: () => '/page',
          startServer: async (options) => {
            provided = await options.graph?.(options.roots[0] ?? '', DEFAULT_WORK_SETTINGS);
            // A period that ends before any commit leaves the graph empty (AC-18).
            narrowed = await options.graph?.(options.roots[0] ?? '', DEFAULT_WORK_SETTINGS, { until: 1 });
            return { url: 'http://127.0.0.1:1/#token=abc', port: 1, close: async () => {} };
          },
        },
      }),
    });
    for (let waited = 0; waited < 20_000 && opened === ''; waited += 20) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    stop.abort();
    expect(await done).toBe(0);
    expect(opened).toBe('http://127.0.0.1:1/graph#token=abc');
    expect(provided).toMatchObject({ state: 'ok', graph: { commitCount: 2 } });
    expect(narrowed).toMatchObject({ state: 'ok', graph: { commitCount: 0 } });
  });

  it('says that a folder is no repository, and refuses options it cannot show', async () => {
    const dir = await repository();
    expect((await graph(dir, '--open', '--json')).code).toBe(2);
    expect((await graph(await makeTempDir(), '--open')).code).toBe(2);
  });
});
