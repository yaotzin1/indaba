import { describe, expect, it } from 'vitest';
import {
  buildWorkGraph,
  featureByName,
  featuresOfFile,
  filesChangingWith,
  type WorkCommit,
  type WorkFileChange,
  workGraphBetween,
} from '../src/index.js';

// specs/work-graph-index: AC-01 to AC-05.

const change = (path: string, from?: string): WorkFileChange => ({
  path,
  ...(from === undefined ? {} : { from }),
  blob: 'b',
});

function commit(
  id: string,
  subject: string,
  paths: readonly string[],
  more: Partial<WorkCommit> = {},
): WorkCommit {
  return { id, time: 0, subject, trailers: {}, parents: [], files: paths.map((p) => change(p)), ...more };
}

/** Newest first, as the reader gives them; each is the parent of the one before unless said otherwise. */
function graphOf(commits: readonly WorkCommit[]) {
  const chained = commits.map((c, i) => {
    const parent = commits[i + 1]?.id;
    return c.parents.length > 0 || parent === undefined ? c : { ...c, parents: [parent] };
  });
  return buildWorkGraph(
    { head: chained[0]?.id ?? null, commits: chained, shallow: false, stoppedAt: null },
    { project: 'p' },
  );
}

const ruleOf = (commits: readonly WorkCommit[]) =>
  graphOf(commits).features.map((f) => [f.name, f.commits[0]?.rule, f.commits[0]?.kind]);

describe('the feature of a commit', () => {
  it('takes a stated trailer first, and only that one is recorded', () => {
    const stated = commit('a', 'feat(x): y', ['specs/s/spec.md'], {
      trailers: { 'Indaba-Feature': [' Alpha '] },
    });
    expect(ruleOf([stated])).toEqual([['Alpha', 'trailer', 'recorded']]);
  });

  it('takes the one specs folder, and not the template or one of two', () => {
    expect(ruleOf([commit('a', 'x', ['specs/logging/spec.md', 'src/a.ts'])])).toEqual([
      ['logging', 'spec-directory', 'guessed'],
    ]);
    expect(ruleOf([commit('a', 'x', ['specs/_template/spec.md'])])[0]?.[0]).toBe('unsorted');
    expect(ruleOf([commit('a', 'x', ['specs/a/spec.md', 'specs/b/spec.md'])])[0]?.[0]).toBe('unsorted');
  });

  it('takes a ticket, ignoring the number a squash merge appends, then the scope', () => {
    expect(ruleOf([commit('a', 'fix(api): ABC-12 broke (#4)', [])])[0]?.slice(0, 2)).toEqual([
      'ABC-12',
      'ticket',
    ]);
    expect(ruleOf([commit('a', 'close #7', [])])[0]?.slice(0, 2)).toEqual(['#7', 'ticket']);
    expect(ruleOf([commit('a', 'feat(engine)!: faster (#230)', [])])[0]?.slice(0, 2)).toEqual([
      'engine',
      'scope',
    ]);
    expect(ruleOf([commit('a', 'wip (#230)', [])])[0]?.slice(0, 2)).toEqual(['unsorted', 'unsorted']);
  });

  it('gives the commits of a merged branch its name, and an inner branch its own', () => {
    const commits = [
      commit('m', "Merge branch 'outer'", ['a', 'b'], { parents: ['root', 'o2'] }),
      commit('o2', "Merge branch 'inner'", ['b'], { parents: ['o1', 'i1'] }),
      commit('i1', 'inner work', ['b'], { parents: ['o1'] }),
      commit('o1', 'outer work', ['a'], { parents: ['root'] }),
      commit('root', 'start', ['z']),
    ];
    const graph = graphOf(commits);
    expect(featureByName(graph, 'inner')?.commits.map((c) => c.id)).toEqual(['i1']);
    expect(featureByName(graph, 'outer')?.commits.map((c) => c.id)).toEqual(['o1', 'o2', 'm']);
    // the merge commits repeat their branches' changes and are not counted again
    expect(graph.files.find((f) => f.path === 'a')?.commits).toEqual(['o1']);
  });

  it('names a merge from a pull request subject, or by its id', () => {
    const merged = (subject: string) =>
      graphOf([
        commit('abcdef012', subject, [], { parents: ['r', 's'] }),
        commit('s', 'side', ['a'], { parents: ['r'] }),
        commit('r', 'start', []),
      ]).features.map((f) => f.name);
    expect(merged('Merge pull request #3 from someone/feat/new')).toContain('feat/new');
    // the fallback name is no feature, so the commits fall through to the later rules
    expect(merged('join them')).toEqual(['unsorted']);
  });
});

describe('files and pairs', () => {
  it('keeps one node through a rename, answering for either name', () => {
    const graph = graphOf([
      commit('c', 'x(u): three', ['new.ts']),
      commit('b', 'x(u): two', [], { files: [change('new.ts', 'old.ts'), change('other.ts')] }),
      commit('a', 'x(u): one', ['old.ts', 'other.ts']),
    ]);
    expect(graph.files.map((f) => [f.path, f.earlier, f.commits.length])).toEqual([
      ['new.ts', ['old.ts'], 3],
      ['other.ts', [], 2],
    ]);
    expect(graph.pairs).toEqual([{ a: 'new.ts', b: 'other.ts', count: 2 }]);
    expect(featuresOfFile(graph, 'old.ts').map((f) => f.name)).toEqual(['u']);
    expect(filesChangingWith(graph, 'old.ts')).toHaveLength(1);
    expect(featuresOfFile(graph, 'missing')).toEqual([]);
  });

  it('links nothing for a commit that changes too many files, and counts it', () => {
    const many = Array.from({ length: 51 }, (_, i) => `f${i}`);
    const graph = graphOf([commit('a', 'reformat', many)]);
    expect(graph.pairs).toEqual([]);
    expect(graph.largeCommits).toBe(1);
    expect(graph.files).toHaveLength(51);
  });

  it('gives the same graph for the same records, and narrows it by time', () => {
    const commits = [
      commit('b', 'x(u): two', ['b'], { time: 200 }),
      commit('a', 'x(v): one', ['a'], { time: 100 }),
    ];
    expect(graphOf(commits)).toEqual(graphOf(commits));
    const graph = graphOf(commits);
    expect(workGraphBetween(graph, 150).files.map((f) => f.path)).toEqual(['b']);
    expect(workGraphBetween(graph, undefined, 100).features.map((f) => f.name)).toEqual(['v']);
  });
});
