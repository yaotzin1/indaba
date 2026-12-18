import { describe, expect, it } from 'vitest';
import {
  buildWorkGraph,
  DEFAULT_WORK_SETTINGS,
  featureByName,
  featuresOfFile,
  filesOfFeature,
  layoutWorkGraph,
  parseWorkSettings,
  summarizeWorkGraph,
  type WorkAssignment,
  type WorkCommit,
  type WorkGraph,
  type WorkSettings,
  type WorkTag,
  workGraphBetween,
} from '../src/index.js';

// specs/work-graph-feature-rules: AC-04 to AC-10.

const id = (n: number): string => n.toString(16).padStart(40, '0');

function commit(
  n: number,
  subject: string,
  paths: readonly string[],
  more: Partial<WorkCommit> = {},
): WorkCommit {
  return {
    id: id(n),
    time: n,
    subject,
    trailers: {},
    parents: n > 1 ? [id(n - 1)] : [],
    files: paths.map((path) => ({ path, blob: 'b' })),
    ...more,
  };
}

const files = (folder: string, count: number): string[] =>
  Array.from({ length: count }, (_, i) => `${folder}/f${i}.ts`);

/** Given oldest first, held newest first. */
function graphOf(
  commits: readonly WorkCommit[],
  settings: Partial<WorkSettings> = {},
  tags: readonly WorkTag[] = [],
): WorkGraph {
  const newest = [...commits].reverse();
  return buildWorkGraph(
    { head: newest[0]?.id ?? null, commits: newest, shallow: false, stoppedAt: null, tags },
    { project: 'p', settings: { ...DEFAULT_WORK_SETTINGS, ...settings } },
  );
}

/** Feature name to the numbers of its commits. */
const members = (graph: WorkGraph): Record<string, number[]> =>
  Object.fromEntries(graph.features.map((f) => [f.name, f.commits.map((m) => Number.parseInt(m.id, 16))]));

const modules = [
  commit(1, 'feat: a', [...files('packages/a', 3), 'packages/a/package.json']),
  commit(2, 'feat: b', [...files('packages/b', 3), 'packages/b/package.json']),
];
const shared = commit(3, 'feat(x): both', [
  'packages/a/f0.ts',
  'packages/a/f1.ts',
  'packages/b/f0.ts',
  'notes.md',
]);

describe('the grouping modes', () => {
  const trailer = { trailers: { 'Indaba-Feature': ['billing'] } };
  const history = [
    ...modules,
    commit(3, 'feat(x): y', ['specs/login/spec.md'], trailer),
    commit(4, 'feat(x): y', ['specs/login/plan.md']),
    commit(5, 'feat(x): y', ['top.md']),
  ];

  it('takes only the trailer and spec folders with specs', () => {
    expect(members(graphOf(history, { grouping: 'specs' }))).toEqual({
      unsorted: [1, 2, 5],
      billing: [3],
      login: [4],
    });
  });

  it('takes only folders or packages when asked for them', () => {
    for (const grouping of ['folders', 'packages'] as const) {
      expect(members(graphOf(history, { grouping }))).toEqual({ unsorted: [3, 4, 5], a: [1], b: [2] });
    }
  });

  it('keeps small packages and falls back to every top-level folder', () => {
    const small = [commit(1, 'x', ['one/package.json', 'lib/a.ts'])];
    expect(graphOf(small, { grouping: 'packages' }).grouping).toMatchObject({
      layout: 'packages',
      modules: 1,
    });
    expect(graphOf(small, { grouping: 'folders' }).grouping).toMatchObject({
      layout: 'top-folders',
      modules: 2,
    });
    expect(graphOf([commit(1, 'x', ['a.md'])], { grouping: 'packages' }).grouping.layout).toBe('none');
  });

  it('says what every mode would find', () => {
    const tags = [{ name: 'v1', commit: id(2) }];
    expect(graphOf(history, {}, tags).grouping.choices).toEqual([
      { mode: 'auto', count: 2, examples: ['a', 'b'] },
      { mode: 'specs', count: 1, examples: ['login'] },
      { mode: 'folders', count: 2, examples: ['a', 'b'] },
      { mode: 'packages', count: 2, examples: ['a', 'b'] },
      { mode: 'releases', count: 1, examples: ['v1'] },
    ]);
    expect(graphOf(history, { grouping: 'specs' }).grouping).toMatchObject({ layout: 'none', modules: 0 });
    expect(graphOf(history, { grouping: 'specs' }).grouping.reason).toBeUndefined();
  });

  it('groups by the earliest tag that holds a commit, newest release first', () => {
    const tags = [
      { name: 'v2', commit: id(4) },
      { name: 'v1', commit: id(2) },
      { name: 'v1-again', commit: id(2) },
      { name: 'gone', commit: id(99) },
    ];
    const graph = graphOf(history, { grouping: 'releases' }, tags);
    expect(graph.features.map((f) => f.name)).toEqual(['unreleased', 'v2', 'v1']);
    expect(members(graph)).toEqual({ unreleased: [5], v2: [3, 4], v1: [1, 2] });
    expect(featureByName(graph, 'v1')?.commits[0]).toMatchObject({ rule: 'release', kind: 'recorded' });
    expect(members(workGraphBetween(graph, 2, 3))).toEqual({ v2: [3], v1: [2] });
  });
});

describe('a commit that touches several features', () => {
  it('counts in one by default', () => {
    expect(members(graphOf([...modules, shared]))).toEqual({ a: [1, 3], b: [2] });
  });

  it('counts in each with its own files, and every file once', () => {
    const graph = graphOf([...modules, shared], { shared: 'each' });
    expect(members(graph)).toEqual({ a: [1, 3], b: [2, 3] });
    expect(featureByName(graph, 'a')?.commits[1]?.paths).toEqual([
      'packages/a/f0.ts',
      'packages/a/f1.ts',
      'notes.md',
    ]);
    expect(featuresOfFile(graph, 'packages/b/f0.ts').map((f) => f.name)).toEqual(['b']);
    expect(featuresOfFile(graph, 'absent')).toEqual([]);
    const b = featureByName(graph, 'b');
    expect(b === undefined ? [] : filesOfFeature(graph, b).map((f) => f.path)).toContain('packages/b/f0.ts');
    const summary = summarizeWorkGraph(graph);
    expect(summary.features.map((f) => f.fileCount)).toEqual([5, 4]);
    expect(workGraphBetween(graph, 3).features.map((f) => f.commits.length)).toEqual([1, 1]);
  });

  it('counts in each spec folder it names', () => {
    const both = commit(1, 'x', ['specs/one/a.md', 'specs/two/a.md', 'z.ts']);
    expect(members(graphOf([both], { shared: 'each', grouping: 'specs' }))).toEqual({ one: [1], two: [1] });
    expect(members(graphOf([both], { grouping: 'specs' }))).toEqual({ unsorted: [1] });
  });
});

describe('choices made by hand', () => {
  const choose = (...assignments: WorkAssignment[]) => ({ assignments });
  const folder = (target: string, feature: string): WorkAssignment => ({ kind: 'folder', target, feature });
  const mono = [
    commit(1, 'x', ['src/pay/a.ts', 'src/pay/b.ts']),
    commit(2, 'x', ['src/pay/a.ts', 'src/mail/m.ts', 'src/mail/n.ts']),
    commit(3, 'x', ['loose.ts']),
  ];

  it('gives the commits of chosen folders and files a feature, and drops it when removed', () => {
    const chosen = choose(folder('src/pay', 'Payments'), {
      kind: 'file',
      target: 'loose.ts',
      feature: 'Extra',
    });
    const graph = graphOf(mono, chosen);
    // Commit 2 has one chosen file of three, so only that file moves and the other two stay.
    expect(members(graph)).toEqual({ Extra: [3], Payments: [1, 2], unsorted: [2] });
    expect(featureByName(graph, 'Payments')?.commits[1]?.paths).toEqual(['src/pay/a.ts']);
    expect(featureByName(graph, 'unsorted')?.commits[0]?.paths).toEqual(['src/mail/m.ts', 'src/mail/n.ts']);
    expect(featureByName(graph, 'Payments')?.commits[0]).toMatchObject({ rule: 'chosen', kind: 'recorded' });
    expect(members(graphOf(mono))).toEqual({ unsorted: [1, 2, 3] });
  });

  it('prefers the file to its folder and a deeper folder to a shallower one', () => {
    const chosen = choose(folder('src', 'All'), folder('src/mail', 'Mail'), {
      kind: 'file',
      target: 'src/pay/a.ts',
      feature: 'One',
    });
    expect(members(graphOf(mono, chosen))).toEqual({ All: [1], One: [1, 2], Mail: [2], unsorted: [3] });
  });

  it('moves a whole commit only when more than half of its files match', () => {
    const first = commit(1, 'x', [...files('small', 2), ...files('other', 8)]);
    const half = commit(2, 'x', ['small/f0.ts', 'other/f0.ts']);
    const most = commit(3, 'x', ['small/f0.ts', 'small/f1.ts', 'other/f0.ts']);
    const graph = graphOf([first, half, most], choose(folder('small', 'Small')));
    expect(members(graph)).toEqual({ Small: [1, 2, 3], unsorted: [1, 2] });
    const small = featureByName(graph, 'Small');
    expect(small?.commits.map((m) => m.paths)).toEqual([files('small', 2), ['small/f0.ts'], undefined]);
    const summary = summarizeWorkGraph(graph);
    const touches = summary.files.reduce((sum, f) => sum + f.touches.reduce((n, [, c]) => n + c, 0), 0);
    expect(touches).toBe(first.files.length + half.files.length + most.files.length);
  });

  it('keeps the files a rule does not match in the module they were in', () => {
    const graph = graphOf(
      [...modules, shared],
      choose({ kind: 'file', target: 'notes.md', feature: 'Notes' }),
    );
    expect(members(graph)).toEqual({ a: [1, 3], b: [2], Notes: [3] });
    expect(featureByName(graph, 'a')?.commits[1]).toMatchObject({ rule: 'layout' });
  });

  it('applies a commit choice to that commit only, above a trailer', () => {
    const stated = commit(1, 'x', ['a.ts'], { trailers: { 'Indaba-Feature': ['said'] } });
    const chosen = choose({ kind: 'commit', target: id(1), feature: 'Picked' });
    expect(members(graphOf([stated, commit(2, 'x', ['a.ts'])], chosen))).toEqual({
      Picked: [1],
      unsorted: [2],
    });
  });

  it('splits between chosen folders and modules', () => {
    const graph = graphOf([...modules, shared], { shared: 'each', ...choose(folder('packages/b', 'Bee')) });
    expect(members(graph)).toEqual({ a: [1, 3], Bee: [2, 3] });
    expect(featureByName(graph, 'a')?.commits[1]?.rule).toBe('layout');
  });

  it('lists unsorted commits for sorting and draws chosen features as recorded', () => {
    const summary = summarizeWorkGraph(graphOf(mono, choose(folder('src/mail', 'Mail'))));
    expect(summary.unsortedCommits.map((c) => c.id)).toEqual([id(3), id(1)]);
    const node = layoutWorkGraph(summary).nodes.find((n) => n.id === 'feature:Mail');
    expect(node?.guessed).toBe(false);
  });
});

describe('a feature made by hand in the drawn graph', () => {
  it('is drawn although more than 36 features hold more commits, and under a tight node budget', () => {
    const many = Array.from({ length: 40 }, (_, n) => [
      commit(2 * n + 1, `feat(f${n}): x`, [`f${n}.ts`]),
      commit(2 * n + 2, `feat(f${n}): y`, [`f${n}.ts`]),
    ]).flat();
    const chosen = { assignments: [{ kind: 'file' as const, target: 'own.ts', feature: 'Own' }] };
    const summary = summarizeWorkGraph(graphOf([...many, commit(99, 'x', ['own.ts'])], chosen));
    for (const options of [undefined, { maxNodes: 12 }]) {
      const node = layoutWorkGraph(summary, options).nodes.find((n) => n.id === 'feature:Own');
      expect(node).toMatchObject({ guessed: false });
    }
  });
});

describe('the settings validator', () => {
  const good = {
    version: 1,
    grouping: 'folders',
    shared: 'each',
    assignments: [
      { kind: 'folder', target: 'src/pay', feature: 'Payments' },
      { kind: 'file', target: 'a.ts', feature: 'Payments' },
      { kind: 'commit', target: id(1), feature: 'Payments' },
    ],
  };
  const withOne = (change: object) => ({ ...good, assignments: [{ ...good.assignments[0], ...change }] });

  it('takes what is allowed', () => {
    expect(parseWorkSettings(good)).toEqual(good);
    expect(parseWorkSettings(DEFAULT_WORK_SETTINGS)).toEqual(DEFAULT_WORK_SETTINGS);
  });

  it.each([
    ['nothing', undefined],
    ['a list', []],
    ['an extra key', { ...good, extra: 1 }],
    ['a missing key', { version: 1, grouping: 'auto', shared: 'one' }],
    ['another version', { ...good, version: 2 }],
    ['an unknown grouping', { ...good, grouping: 'x' }],
    ['an unknown count', { ...good, shared: 'x' }],
    ['no list', { ...good, assignments: {} }],
    ['too many', { ...good, assignments: Array.from({ length: 501 }, () => good.assignments[0]) }],
    ['a repeated target', { ...good, assignments: [good.assignments[0], good.assignments[0]] }],
    ['no record', { ...good, assignments: [null] }],
    ['an unknown kind', withOne({ kind: 'x' })],
    ['a target that is no text', withOne({ target: 1 })],
    ['a short commit id', withOne({ kind: 'commit', target: 'abc' })],
    ['a path that leaves', withOne({ target: 'a/../b' })],
    ['an absolute path', withOne({ target: '/a' })],
    ['a drive', withOne({ target: 'C:/a' })],
    ['a backslash', withOne({ target: 'a\\b' })],
    ['a trailing slash', withOne({ target: 'a/' })],
    ['a long path', withOne({ target: 'a'.repeat(401) })],
    ['an empty name', withOne({ feature: '' })],
    ['a padded name', withOne({ feature: ' a' })],
    ['a long name', withOne({ feature: 'a'.repeat(81) })],
    ['a hidden character', withOne({ feature: `a${String.fromCharCode(0x202e)}b` })],
    ['the reserved name', withOne({ feature: 'Unsorted' })],
  ])('refuses %s', (_, value) => {
    expect(parseWorkSettings(value)).toBeUndefined();
  });
});
