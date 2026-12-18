import { describe, expect, it } from 'vitest';
import {
  buildWorkGraph,
  featureByName,
  summarizeWorkGraph,
  type WorkCommit,
  type WorkFileChange,
  workGraphBetween,
} from '../src/index.js';
import { detectLayout, moduleOf } from '../src/work-graph/auto-layout.js';

// specs/work-graph-feature-rules: AC-01 to AC-03.

const change = (path: string): WorkFileChange => ({ path, blob: 'b' });

function commit(
  id: string,
  subject: string,
  paths: readonly string[],
  more: Partial<WorkCommit> = {},
): WorkCommit {
  return { id, time: 0, subject, trailers: {}, parents: [], files: paths.map(change), ...more };
}

const files = (folder: string, count: number): string[] =>
  Array.from({ length: count }, (_, i) => `${folder}/f${i}.ts`);

const detect = (...paths: string[]) => detectLayout([commit('a', 'x', paths)]);
const foldersOf = (...paths: string[]) => detect(...paths).moduleFolders.map((m) => m.folder);

function graphOf(commits: readonly WorkCommit[]) {
  return buildWorkGraph(
    { head: commits[0]?.id ?? null, commits, shallow: false, stoppedAt: null },
    { project: 'p' },
  );
}

describe('the tiers', () => {
  it('takes every folder with a manifest first', () => {
    const found = detect(
      'package.json',
      'tools/cli/package.json',
      'tools/cli/a.ts',
      'tools/cli/b.ts',
      'net/Api.csproj',
      'net/a.cs',
      'net/b.cs',
    );
    expect(found.grouping).toEqual({
      layout: 'packages',
      modules: 2,
      covered: 6,
      considered: 7,
      examples: ['cli', 'net'],
    });
    expect(found.moduleFolders).toEqual([
      { folder: 'net', name: 'net' },
      { folder: 'tools/cli', name: 'cli' },
    ]);
  });

  it('takes the children of a container folder, up to four segments deep', () => {
    const found = detect(...files('packages/a', 3), ...files('x/y/z/Modules/b', 3));
    expect(found.grouping.layout).toBe('containers');
    expect(found.moduleFolders.map((m) => m.folder)).toEqual(['packages/a', 'x/y/z/Modules/b']);
    expect(detect(...files('v/w/x/y/modules/a', 3), ...files('v/w/x/y/modules/b', 3)).grouping.layout).toBe(
      'none',
    );
  });

  it('does not count services or components as containers inside a source tree', () => {
    // the folders are still found by the next tier, which descends into the single folder of the source root
    expect(detect(...files('src/services/a', 3), ...files('src/services/b', 3)).grouping.layout).toBe(
      'source-folders',
    );
    expect(detect(...files('services/a', 3), ...files('services/b', 3)).grouping.layout).toBe('containers');
  });

  it('descends a source root that holds one folder, and repeats', () => {
    const found = detect(...files('src/com/acme/billing', 3), ...files('src/com/acme/orders', 3));
    expect(found.grouping.layout).toBe('source-folders');
    expect(found.grouping.examples).toEqual(['billing', 'orders']);
  });

  it('does not descend past a root that holds a file', () => {
    expect(foldersOf('src/main.ts', ...files('src/a/x', 3), ...files('src/b', 3))).toEqual([
      'src/a',
      'src/b',
    ]);
  });

  it('never takes a layer name as a module in a source tree or at the top', () => {
    expect(detect(...files('app/Http', 4), ...files('app/Models', 4)).grouping).toEqual({
      layout: 'none',
      modules: 0,
      covered: 0,
      considered: 8,
      examples: [],
      reason: 'no-clear-modules',
    });
  });

  it('takes three top-level folders, and not two', () => {
    expect(detect(...files('a', 3), ...files('b', 3), ...files('c', 3)).grouping.layout).toBe('top-folders');
    expect(detect(...files('a', 3), ...files('b', 3)).grouping.layout).toBe('none');
  });
});

describe('the thresholds', () => {
  it('leaves out dropped, hidden and test folders', () => {
    const found = detect(
      ...files('a', 3),
      ...files('Docs', 3),
      ...files('.github/x', 3),
      ...files('Acme.Tests', 3),
      'a/__tests__/t.ts',
    );
    expect(found.grouping.considered).toBe(3);
    expect(found.grouping.reason).toBe('too-few-files');
  });

  it('needs three files in a module, and six to judge at all', () => {
    expect(detect(...files('packages/a', 3), ...files('packages/b', 2)).grouping.reason).toBe(
      'too-few-files',
    );
    expect(detect(...files('packages/a', 4), ...files('packages/b', 2)).grouping.reason).toBe(
      'no-clear-modules',
    );
    expect(detect().grouping.reason).toBe('too-few-files');
  });

  it('gives the files of a small nested module to the enclosing one', () => {
    const found = detect(
      ...files('packages/a', 1),
      ...files('packages/a/plugins/small', 2),
      ...files('packages/b', 3),
    );
    expect(found.moduleFolders.map((m) => m.folder)).toEqual(['packages/a', 'packages/b']);
    expect(found.grouping.covered).toBe(6);
  });

  it('needs the modules to hold half of the files', () => {
    const modules = [...files('packages/a', 3), ...files('packages/b', 3)];
    const loose = (count: number) => Array.from({ length: count }, (_, i) => `f${i}`);
    expect(detect(...modules, ...loose(6)).grouping.layout).toBe('containers');
    expect(detect(...modules, ...loose(7)).grouping.layout).toBe('none');
  });

  it('refuses a source folder that holds more than four fifths, but not such a package', () => {
    expect(detect(...files('src/a', 12), ...files('src/b', 3)).grouping.layout).toBe('source-folders');
    expect(detect(...files('src/a', 13), ...files('src/b', 3)).grouping.layout).toBe('none');
    expect(detect(...files('packages/a', 13), ...files('packages/b', 3)).grouping.layout).toBe('containers');
  });

  it('orders the examples by size, then by name', () => {
    const found = detect(...files('packages/c', 3), ...files('packages/b', 3), ...files('packages/a', 4));
    expect(found.grouping.examples).toEqual(['a', 'b']);
  });

  it('names a module by its path when the name is shared or reserved', () => {
    const found = detect(
      ...files('apps/Web', 3),
      ...files('libs/web', 3),
      ...files('libs/unsorted', 3),
      ...files('libs/ok', 3),
    );
    expect(found.moduleFolders.map((m) => m.name)).toEqual(['apps/Web', 'ok', 'libs/unsorted', 'libs/web']);
  });

  it('looks only at the paths that still exist', () => {
    const gone = (path: string): WorkFileChange => ({ path, blob: null });
    const found = detectLayout([
      commit('b', 'x', [], {
        files: [
          gone('packages/old/f0.ts'),
          { path: 'packages/new/f1.ts', from: 'packages/old/f1.ts', blob: 'b' },
        ],
      }),
      commit('a', 'x', [...files('packages/old', 3), ...files('packages/keep', 3)]),
    ]);
    // old/f2, the three kept files and the renamed one
    expect(found.grouping.considered).toBe(5);
  });

  it('finds the deepest module of a path', () => {
    const folders = [
      { folder: 'a', name: 'a' },
      { folder: 'a/b', name: 'b' },
    ];
    expect(moduleOf('a/b/c/d.ts', folders)).toBe('b');
    expect(moduleOf('a/x.ts', folders)).toBe('a');
    expect(moduleOf('ab/x.ts', folders)).toBeUndefined();
  });
});

const base = commit('base', 'start', [...files('packages/a', 3), ...files('packages/b', 3)], { time: 1 });
const ruleOf = (subject: string, paths: readonly string[], more: Partial<WorkCommit> = {}) => {
  const graph = graphOf([commit('x', subject, paths, { time: 2, parents: ['base'], ...more }), base]);
  const feature = graph.features.find((f) => f.commits.some((c) => c.id === 'x'));
  return [feature?.name, feature?.commits.find((c) => c.id === 'x')?.rule];
};

describe('the layout rule', () => {
  it('takes the module with more than half of the module paths, tests and deletions included', () => {
    expect(ruleOf('x(s): y', ['packages/a/test/t.ts', 'packages/a/f0.ts', 'packages/b/f0.ts', 'r'])).toEqual([
      'a',
      'layout',
    ]);
    expect(ruleOf('y', [], { files: [{ path: 'packages/b/gone.ts', blob: null }] })).toEqual(['b', 'layout']);
  });

  it('falls through on a tie', () => {
    expect(ruleOf('x(s): y', ['packages/a/f0.ts', 'packages/b/f0.ts'])).toEqual(['s', 'scope']);
  });

  it('comes after a trailer and a spec folder, and before a ticket', () => {
    const inA = 'packages/a/f0.ts';
    expect(ruleOf('y', [inA], { trailers: { 'Indaba-Feature': ['T'] } })).toEqual(['T', 'trailer']);
    expect(ruleOf('y', [inA, 'specs/s/spec.md'])).toEqual(['s', 'spec-directory']);
    expect(ruleOf('AB-1', [inA])).toEqual(['a', 'layout']);
  });

  it('records the module of each file, whatever rule assigned the commit', () => {
    const graph = graphOf([
      commit('x', 'y', ['r', 'packages/b/f0.ts', 'packages/a/f0.ts'], {
        trailers: { 'Indaba-Feature': ['T'] },
      }),
      base,
    ]);
    expect(featureByName(graph, 'T')?.commits[0]?.fileModules).toEqual([
      { path: 'packages/b/f0.ts', module: 'b' },
      { path: 'packages/a/f0.ts', module: 'a' },
    ]);
    const none = graphOf([commit('x', 'y', ['r'])]);
    expect(none.features[0]?.commits[0]).not.toHaveProperty('fileModules');
  });

  it('skips a claimed merge commit', () => {
    const graph = graphOf([
      commit('m', "Merge branch 'topic'", ['packages/a/f0.ts'], { parents: ['base', 's'] }),
      commit('s', 'side', ['r'], { parents: ['base'] }),
      base,
    ]);
    const member = featureByName(graph, 'topic')?.commits.find((c) => c.id === 'm');
    expect(member).toEqual({ id: 'm', rule: 'merge', kind: 'guessed' });
  });

  it('keeps the layout of the whole history for a span of time', () => {
    const graph = graphOf([commit('x', 'y', ['packages/a/f0.ts'], { time: 2, parents: ['base'] }), base]);
    const span = workGraphBetween(graph, 2);
    expect(span.grouping).toEqual(graph.grouping);
    expect(span.moduleFolders).toEqual(graph.moduleFolders);
    expect(span.features.map((f) => f.name)).toEqual(['a']);
  });

  it('carries the grouping into the summary, without the folders', () => {
    const graph = graphOf([base]);
    const summary = summarizeWorkGraph(graph);
    expect(summary.grouping).toEqual(graph.grouping);
    expect(summary).not.toHaveProperty('moduleFolders');
    expect(graphOf([base])).toEqual(graph);
  });
});

describe('excluded names', () => {
  const merged = (branch: string) => {
    const graph = graphOf([
      commit('m', `Merge branch '${branch}'`, [], { parents: ['r', 's'] }),
      commit('s', 'side', ['q'], { parents: ['r'] }),
      commit('r', 'start', []),
    ]);
    return graph.features.find((f) => f.commits.some((c) => c.id === 's'))?.name;
  };

  it.each([
    'main',
    'Develop',
    'docs',
    'deps',
    'release/1.4.5',
    'hotfix/x',
    'dependabot/npm/y',
    'v1.2',
    '2.0.x',
  ])('takes no merged branch named %s', (branch) => {
    expect(merged(branch)).toBe('unsorted');
  });

  it.each(['release', 'DOCS', 'ci', 'main', 'release/1.4.5', 'v1.2.3'])('takes no scope %s', (scope) => {
    expect(ruleOf(`chore(${scope}): y`, [])).toEqual(['unsorted', 'unsorted']);
  });

  it.each([
    "Merge branch 'refs/heads/develop'",
    "Merge branch 'origin/develop'",
    "Merge branch 'refs/remotes/origin/main'",
    "Merge remote-tracking branch 'mirror/develop'",
    "Merge remote-tracking branch 'refs/remotes/origin/develop'",
    'Merge pull request #1 from someone/origin/develop',
  ])('strips the ref and remote prefixes of %s before it compares', (subject) => {
    const graph = graphOf([
      commit('m', subject, [], { parents: ['r', 's'] }),
      commit('s', 'side', ['q'], { parents: ['r'] }),
      commit('r', 'start', []),
    ]);
    // The merge commit itself may still name a ticket; the branch's commit must not get a feature from the branch.
    expect(featureByName(graph, 'unsorted')?.commits.map((c) => c.id)).toContain('s');
  });

  it.each([
    ["Merge branch 'feature/x'", 'feature/x'],
    ["Merge branch 'origin/feature/x'", 'feature/x'],
    ["Merge remote-tracking branch 'origin/billing'", 'billing'],
  ])('shows the cleaned name of %s', (subject, name) => {
    const graph = graphOf([
      commit('m', subject, [], { parents: ['r', 's'] }),
      commit('s', 'side', ['q'], { parents: ['r'] }),
      commit('r', 'start', []),
    ]);
    expect(featureByName(graph, name)?.commits.map((c) => c.id)).toContain('s');
  });

  it('keeps a name that only a branch may not have, and demo', () => {
    expect(ruleOf('feat(dev): y', [])).toEqual(['dev', 'scope']);
    expect(merged('demo')).toBe('demo');
  });

  it('falls through from an excluded branch to the ticket', () => {
    const graph = graphOf([
      commit('m', "Merge branch 'develop'", [], { parents: ['r', 's'] }),
      commit('s', 'AB-2 side', ['q'], { parents: ['r'] }),
      commit('r', 'start', []),
    ]);
    expect(featureByName(graph, 'AB-2')?.commits.map((c) => c.id)).toEqual(['s']);
  });

  it('takes a trailer and a module as they are', () => {
    expect(ruleOf('y', [], { trailers: { 'Indaba-Feature': ['release'] } })).toEqual(['release', 'trailer']);
  });
});
