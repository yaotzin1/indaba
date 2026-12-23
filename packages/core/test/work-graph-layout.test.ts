import { describe, expect, it } from 'vitest';
import {
  buildWorkGraph,
  fileArcs,
  labelPlacement,
  layoutWorkGraph,
  summarizeWorkGraph,
  type WorkCommit,
  type WorkFileChange,
  type WorkGraphSummary,
  type WorkLayout,
  type WorkLayoutNode,
  type WorkSummaryFeature,
  type WorkSummaryFile,
} from '../src/index.js';

const change = (path: string, from?: string): WorkFileChange => ({
  path,
  ...(from === undefined ? {} : { from }),
  blob: 'b',
});

function makeCommit(
  id: string,
  subject: string,
  paths: readonly string[],
  more: Partial<WorkCommit> = {},
): WorkCommit {
  return {
    id,
    time: 100,
    subject,
    trailers: {},
    parents: [],
    files: paths.map((p) => change(p)),
    ...more,
  };
}

function makeFeature(name: string, overrides: Partial<WorkSummaryFeature> = {}): WorkSummaryFeature {
  return {
    name,
    commits: 1,
    fileCount: 1,
    firstTime: 100,
    lastTime: 100,
    rules: { trailer: 1 },
    ...overrides,
  };
}

function makeFile(
  path: string,
  touches: readonly (readonly [number, number])[],
  overrides: Partial<WorkSummaryFile> = {},
): WorkSummaryFile {
  return {
    path,
    touches,
    ...overrides,
  };
}

function makeSummary(
  features: readonly WorkSummaryFeature[],
  files: readonly WorkSummaryFile[],
  overrides: Partial<WorkGraphSummary> = {},
): WorkGraphSummary {
  const commitCount = features.reduce((sum, f) => sum + f.commits, 0);
  return {
    version: 1,
    project: 'indaba',
    head: 'abc1234',
    shallow: false,
    stoppedAt: null,
    commitCount,
    largeCommits: 0,
    features,
    files,
    unsortedCommits: [],
    grouping: {
      mode: 'auto',
      shared: 'one',
      choices: [],
      layout: 'none',
      modules: 0,
      covered: 0,
      considered: 0,
      examples: [],
      reason: 'too-few-files',
    },
    ...overrides,
  };
}

function clockwiseAngle(node: WorkLayoutNode): number {
  const raw = Math.atan2(node.x, -node.y);
  return raw < 0 ? raw + 2 * Math.PI : raw;
}

function radiusOf(node: WorkLayoutNode): number {
  return Math.hypot(node.x, node.y);
}

function assertInvariants(
  summary: WorkGraphSummary,
  layout: WorkLayout,
  options: { readonly maxNodes?: number; readonly atRest?: boolean } = {},
): void {
  const maxNodes = Math.max(8, options.maxNodes ?? 400);
  expect(layout.nodes.length).toBeLessThanOrEqual(maxNodes);

  const byId = new Map<string, WorkLayoutNode>();
  for (const node of layout.nodes) {
    expect(byId.has(node.id)).toBe(false);
    byId.set(node.id, node);
    expect(node.x).toBeGreaterThanOrEqual(-500);
    expect(node.x).toBeLessThanOrEqual(500);
    expect(node.y).toBeGreaterThanOrEqual(-500);
    expect(node.y).toBeLessThanOrEqual(500);
    expect(Object.is(node.x, -0)).toBe(false);
    expect(Object.is(node.y, -0)).toBe(false);
    expect(Math.round(node.x * 100) / 100).toBe(node.x);
    expect(Math.round(node.y * 100) / 100).toBe(node.y);
  }

  for (const node of layout.nodes) {
    if (node.parent !== undefined) {
      expect(byId.has(node.parent)).toBe(true);
    }
  }

  for (const link of layout.links) {
    expect(byId.has(link.from)).toBe(true);
    expect(byId.has(link.to)).toBe(true);
  }

  const namedCount = summary.features.filter((f) => f.name !== 'unsorted').length;
  const drawnFeatures = layout.nodes.filter((n) => n.kind === 'feature').length;
  const drawnFiles = layout.nodes.filter((n) => n.kind === 'file').length;

  expect(drawnFeatures + layout.folded.features).toBe(namedCount);
  expect(drawnFiles + layout.folded.files + layout.folded.shared).toBe(summary.files.length);

  if (options.atRest === true) {
    const sharedGroup = byId.get('group:shared');
    const unsortedGroup = byId.get('group:unsorted');
    const moreFilesCount = layout.nodes
      .filter((n) => n.kind === 'more' && n.unit === 'files')
      .reduce((sum, n) => sum + n.count, 0);
    expect(layout.folded.shared).toBe(sharedGroup?.count ?? 0);
    expect(layout.folded.files).toBe(moreFilesCount + (unsortedGroup?.count ?? 0));
  }
}

describe('summarizeWorkGraph', () => {
  it('preserves feature and file order, counts files and rules, and caps cochange partners', () => {
    const sixFiles = ['old0.ts', 'f1.ts', 'f2.ts', 'f3.ts', 'f4.ts', 'f5.ts'];
    const commits: WorkCommit[] = [
      makeCommit('c5', 'feat(beta): three', ['f0.ts', 'f1.ts'], { time: 500 }),
      makeCommit('c4', 'feat(alpha): empty', [], {
        time: 400,
        trailers: { 'Indaba-Feature': ['alpha'] },
      }),
      makeCommit('c3', 'feat(alpha): rename', [], {
        time: 300,
        files: [change('f0.ts', 'old0.ts'), change('f1.ts'), change('f2.ts')],
      }),
      makeCommit('c2', 'feat(alpha): pair', sixFiles, { time: 200 }),
      makeCommit('c1', 'feat(alpha): start', sixFiles, {
        time: 100,
        trailers: { 'Indaba-Feature': ['alpha'] },
      }),
    ];
    const chained = commits.map((c, index) => {
      const parent = commits[index + 1]?.id;
      return parent === undefined ? c : { ...c, parents: [parent] };
    });
    const graph = buildWorkGraph(
      { head: 'c5', commits: chained, shallow: true, stoppedAt: 'c1' },
      { project: 'demo' },
    );
    const enrichedGraph = {
      ...graph,
      pairs: [...graph.pairs, { a: 'f0.ts', b: 'f6.ts', count: 5 }, { a: 'f1.ts', b: 'f5.ts', count: 1 }],
      files: [...graph.files, { path: 'f6.ts', earlier: [], commits: ['c5'] }],
    };

    const summary = summarizeWorkGraph(enrichedGraph);

    expect(summary.version).toBe(1);
    expect(summary.project).toBe('demo');
    expect(summary.head).toBe('c5');
    expect(summary.shallow).toBe(true);
    expect(summary.stoppedAt).toBe('c1');
    expect(summary.commitCount).toBe(5);
    expect(summary.features.map((f) => f.name)).toEqual(enrichedGraph.features.map((f) => f.name));
    expect(summary.files.map((f) => f.path)).toEqual(enrichedGraph.files.map((f) => f.path));

    const alpha = summary.features[0];
    expect(alpha).toEqual({
      name: 'alpha',
      commits: 4,
      fileCount: 6,
      firstTime: 100,
      lastTime: 400,
      rules: { trailer: 2, scope: 2 },
    });

    const f0 = summary.files.find((f) => f.path === 'f0.ts');
    expect(f0?.earlier).toEqual(['old0.ts']);
    expect(f0?.touches).toEqual([
      [0, 3],
      [1, 1],
    ]);
    expect(f0?.with).toHaveLength(5);
    expect(f0?.with?.[0]?.[1]).toBe(5);
    expect(f0?.with?.[1]?.[1]).toBe(4);
    expect(f0?.with?.every(([, count]) => count >= 2)).toBe(true);

    const f6 = summary.files.find((f) => f.path === 'f6.ts');
    expect(f6 !== undefined && 'earlier' in f6).toBe(false);

    const soloCommits = [makeCommit('x', 'chore: solo', ['solo.ts'])];
    const lonelyGraph = buildWorkGraph(
      { head: 'x', commits: soloCommits, shallow: false, stoppedAt: null },
      { project: 'p' },
    );
    const lonelySummary = summarizeWorkGraph(lonelyGraph);
    const soloFile = lonelySummary.files[0];
    expect(soloFile !== undefined && 'with' in soloFile).toBe(false);
  });
});

describe('layoutWorkGraph overview rules', () => {
  it('places the project at (0,0) with radius 26 and handles an empty summary', () => {
    const empty = makeSummary([], [], { commitCount: 0, project: 'empty-repo' });
    const layout = layoutWorkGraph(empty);

    assertInvariants(empty, layout, { atRest: true });
    expect(layout.nodes).toEqual([
      {
        id: 'project',
        kind: 'project',
        label: 'empty-repo',
        x: 0,
        y: 0,
        r: 26,
        count: 0,
        unit: 'commits',
        guessed: false,
      },
    ]);
    expect(layout.links).toEqual([]);
    expect(layout.folded).toEqual({ features: 0, files: 0, shared: 0 });
  });

  it('clamps the shared-file threshold to [6, 16] over named features only', () => {
    const tenNamed = Array.from({ length: 10 }, (_, i) => makeFeature(`f${i}`, { commits: 10 - i }));
    const unsorted = makeFeature('unsorted', { commits: 4, rules: { unsorted: 4 } });
    const fivePlusUnsorted = makeFile('almost.ts', [
      [0, 1],
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 1],
      [10, 2],
    ]);
    const sixNamed = makeFile('shared6.ts', [
      [0, 1],
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 1],
      [5, 1],
    ]);
    const smallSummary = makeSummary([...tenNamed, unsorted], [fivePlusUnsorted, sixNamed]);
    const smallLayout = layoutWorkGraph(smallSummary);

    assertInvariants(smallSummary, smallLayout, { atRest: true });
    expect(smallLayout.nodes.some((n) => n.id === 'file:almost.ts')).toBe(true);
    expect(smallLayout.nodes.some((n) => n.id === 'file:shared6.ts')).toBe(false);
    expect(smallLayout.nodes.find((n) => n.id === 'group:shared')?.count).toBe(1);

    // At 47 named features, ceil(0.15 * 47) = 8.
    const midNamed = Array.from({ length: 47 }, (_, i) => makeFeature(`m${i}`, { commits: 50 - i }));
    const sevenTouches = makeFile(
      'seven.ts',
      Array.from({ length: 7 }, (_, i): readonly [number, number] => [i, 1]),
    );
    const eightTouches = makeFile(
      'eight.ts',
      Array.from({ length: 8 }, (_, i): readonly [number, number] => [i, 1]),
    );
    const midSummary = makeSummary(midNamed, [sevenTouches, eightTouches]);
    const midLayout = layoutWorkGraph(midSummary);

    assertInvariants(midSummary, midLayout, { atRest: true });
    expect(midLayout.nodes.some((n) => n.id === 'file:seven.ts')).toBe(true);
    expect(midLayout.folded.shared).toBe(1);

    // At 120 named features, ceil(0.15 * 120) = 18 -> clamped to 16.
    const manyNamed = Array.from({ length: 120 }, (_, i) => makeFeature(`n${i}`, { commits: 200 - i }));
    const fifteenTouches = makeFile(
      'fifteen.ts',
      Array.from({ length: 15 }, (_, i): readonly [number, number] => [i, 1]),
    );
    const sixteenTouches = makeFile(
      'sixteen.ts',
      Array.from({ length: 16 }, (_, i): readonly [number, number] => [i, 1]),
    );
    const largeSummary = makeSummary(manyNamed, [fifteenTouches, sixteenTouches]);
    const largeLayout = layoutWorkGraph(largeSummary);

    assertInvariants(largeSummary, largeLayout, { atRest: true });
    expect(largeLayout.nodes.some((n) => n.id === 'file:fifteen.ts')).toBe(true);
    expect(largeLayout.folded.shared).toBe(1);
  });

  it('ranks named features by (commits, fileCount, name), draws 36, and folds the rest', () => {
    const features: WorkSummaryFeature[] = [];
    for (let i = 0; i < 34; i += 1) {
      features.push(makeFeature(`top-${String(i).padStart(2, '0')}`, { commits: 50 - i, fileCount: 2 }));
    }
    // Tie-breaking candidates for slots 35 and 36:
    features.push(makeFeature('tie-z', { commits: 5, fileCount: 3 }));
    features.push(makeFeature('tie-a', { commits: 5, fileCount: 3 }));
    features.push(makeFeature('tie-low-files', { commits: 5, fileCount: 1 }));
    features.push(makeFeature('low-commits', { commits: 2, fileCount: 9 }));

    const summary = makeSummary(features, []);
    const layout = layoutWorkGraph(summary);

    assertInvariants(summary, layout, { atRest: true });
    const drawnNames = layout.nodes.filter((n) => n.kind === 'feature').map((n) => n.label);
    expect(drawnNames).toHaveLength(36);
    expect(drawnNames).toContain('tie-a');
    expect(drawnNames).toContain('tie-z');
    expect(drawnNames).not.toContain('tie-low-files');
    expect(drawnNames).not.toContain('low-commits');

    const groupFeatures = layout.nodes.find((n) => n.id === 'group:features');
    expect(groupFeatures?.unit).toBe('features');
    expect(groupFeatures?.count).toBe(2);
    expect(groupFeatures?.r).toBe(13);
    expect(layout.folded.features).toBe(2);
  });

  it('orders the inner ring clockwise from the top by (firstTime, name), then groups, with exact radii', () => {
    const features: WorkSummaryFeature[] = [
      makeFeature('zeta', { commits: 10, fileCount: 9, firstTime: 300, rules: { trailer: 10 } }),
      makeFeature('alpha', { commits: 10, fileCount: 0, firstTime: 200, rules: { scope: 10 } }),
      makeFeature('beta', { commits: 10, fileCount: 4, firstTime: 200, rules: { trailer: 5, scope: 5 } }),
    ];
    for (let i = 0; i < 35; i += 1) {
      features.push(makeFeature(`extra-${String(i).padStart(2, '0')}`, { commits: 1, firstTime: 400 + i }));
    }
    // Unsorted has commits, even though it owns 0 non-shared files here.
    features.push(makeFeature('unsorted', { commits: 2, fileCount: 0, rules: { unsorted: 2 } }));

    const sharedFile = makeFile(
      'shared.ts',
      Array.from({ length: 8 }, (_, i): readonly [number, number] => [i, 1]),
    );
    const summary = makeSummary(features, [sharedFile]);
    const layout = layoutWorkGraph(summary);

    assertInvariants(summary, layout, { atRest: true });
    const innerRing = layout.nodes.filter((n) => n.kind === 'feature' || n.kind === 'group');
    expect(innerRing).toHaveLength(39);

    for (const node of innerRing) {
      expect(radiusOf(node)).toBeCloseTo(235, 1);
    }

    expect(innerRing[0]?.id).toBe('feature:alpha');
    expect(innerRing[0]?.x).toBe(0);
    expect(innerRing[0]?.y).toBe(-235);
    expect(innerRing[0]?.guessed).toBe(true);
    expect(innerRing[0]?.r).toBe(5);

    expect(innerRing[1]?.id).toBe('feature:beta');
    expect(innerRing[1]?.guessed).toBe(true);
    // 5 + round(8 * sqrt(4 / 9)) = 5 + round(16 / 3) = 10
    expect(innerRing[1]?.r).toBe(10);

    expect(innerRing[2]?.id).toBe('feature:zeta');
    expect(innerRing[2]?.guessed).toBe(false);
    expect(innerRing[2]?.r).toBe(13);

    expect(innerRing.slice(-3).map((n) => n.id)).toEqual([
      'group:features',
      'group:unsorted',
      'group:shared',
    ]);
    expect(innerRing.find((n) => n.id === 'group:unsorted')?.count).toBe(0);
    for (const group of innerRing.slice(-3)) {
      expect(group.r).toBe(13);
    }

    const angles = innerRing.map(clockwiseAngle);
    for (let i = 1; i < angles.length; i += 1) {
      const prev = angles[i - 1] ?? 0;
      const curr = angles[i] ?? 0;
      expect(curr).toBeGreaterThan(prev);
      expect(curr - prev).toBeCloseTo((2 * Math.PI) / innerRing.length, 2);
    }
  });

  it('assigns non-shared files once by touch count and ring order with secondary links', () => {
    const features: WorkSummaryFeature[] = [
      makeFeature('early', { commits: 20, fileCount: 5, firstTime: 100 }),
      makeFeature('late', { commits: 20, fileCount: 3, firstTime: 200 }),
      ...Array.from({ length: 35 }, (_, i) =>
        makeFeature(`pad-${String(i).padStart(2, '0')}`, { commits: 5, firstTime: 300 + i }),
      ),
      makeFeature('folded-only', { commits: 1, firstTime: 900 }),
      makeFeature('unsorted', { commits: 2, firstTime: 950, rules: { unsorted: 2 } }),
    ];
    const foldedIndex = 37;
    const unsortedIndex = 38;

    const files: WorkSummaryFile[] = [
      // Tied 2 commits each between early (0) and late (1): early wins by ring order; late gets secondary link.
      // Weight in early = 2 / 2 = 1.
      makeFile('tied.ts', [
        [0, 2],
        [1, 2],
      ]),
      // 4 commits in early, only 1 feature touched -> weight = 4 / 1 = 4, file radius = min(6, 3 + round(2)) = 5.
      makeFile('heavy1.ts', [[0, 4]]),
      // 9 commits in early, 1 feature -> weight = 9, file radius = min(6, 3 + 3) = 6.
      makeFile('heavy2.ts', [[0, 9]]),
      // 3 commits in early, also touched by unsorted -> weight = 3 / 2 = 1.5.
      makeFile('heavy3.ts', [
        [0, 3],
        [unsortedIndex, 1],
      ]),
      // 1 commit in early -> 5th heaviest under early, folded into more:files:feature:early.
      makeFile('light.ts', [[0, 1]]),
      // Owned by late (3 > 1 in early); early gets secondary link with weight 1 / 2 = 0.5. File radius for 1 commit:
      makeFile('one-commit.ts', [[1, 1]]),
      makeFile('late-owned.ts', [
        [0, 1],
        [1, 3],
      ]),
      // No drawn owner, touched by unsorted -> counted in group:unsorted.
      makeFile('unsorted-only.ts', [
        [foldedIndex, 1],
        [unsortedIndex, 2],
      ]),
      // No drawn owner, not touched by unsorted -> counted in more:files:group:features.
      makeFile('folded-orphan.ts', [[foldedIndex, 1]]),
    ];

    const summary = makeSummary(features, files);
    const layout = layoutWorkGraph(summary, { filesPerFeature: 3 });

    assertInvariants(summary, layout, { atRest: true });

    const earlyFiles = layout.nodes.filter((n) => n.kind === 'file' && n.parent === 'feature:early');
    expect(earlyFiles.map((n) => n.id)).toEqual(['file:heavy2.ts', 'file:heavy1.ts', 'file:heavy3.ts']);
    expect(earlyFiles[0]?.r).toBe(6);
    expect(earlyFiles[1]?.r).toBe(5);
    if (earlyFiles[0] !== undefined) {
      expect(radiusOf(earlyFiles[0])).toBeCloseTo(425, 1);
    }

    const oneCommitNode = layout.nodes.find((n) => n.id === 'file:one-commit.ts');
    expect(oneCommitNode?.r).toBe(4);

    // tied.ts and light.ts were early's 4th and 5th files -> folded into more:files:feature:early (count 2, r 6).
    const moreEarly = layout.nodes.find((n) => n.id === 'more:files:feature:early');
    expect(moreEarly?.count).toBe(2);
    expect(moreEarly?.r).toBe(6);
    expect(moreEarly?.unit).toBe('files');

    // late-owned.ts is drawn under late, with a secondary link from early (weight 1/2).
    const latePrimary = layout.links.find((l) => l.from === 'feature:late' && l.to === 'file:late-owned.ts');
    expect(latePrimary).toEqual({
      from: 'feature:late',
      to: 'file:late-owned.ts',
      weight: 1.5,
      kind: 'primary',
    });
    const earlySecondary = layout.links.find(
      (l) => l.from === 'feature:early' && l.to === 'file:late-owned.ts',
    );
    expect(earlySecondary).toEqual({
      from: 'feature:early',
      to: 'file:late-owned.ts',
      weight: 0.5,
      kind: 'secondary',
    });

    expect(layout.nodes.find((n) => n.id === 'group:unsorted')?.count).toBe(1);
    expect(layout.nodes.find((n) => n.id === 'more:files:group:features')?.count).toBe(1);
  });
});

describe('layoutWorkGraph open rules', () => {
  it('widens an opened feature sector, uses 395/430/465 arcs, and claims touched files', () => {
    const features = Array.from({ length: 8 }, (_, i) =>
      makeFeature(`f${i}`, { commits: 20 - i, firstTime: 100 + i * 10 }),
    );
    const claimedFile = makeFile('contested.ts', [
      [0, 5],
      [2, 1],
    ]);
    const f2Files = Array.from({ length: 64 }, (_, i) =>
      makeFile(`f2-${String(i).padStart(2, '0')}.ts`, [[2, 2]]),
    );
    const summary = makeSummary(features, [claimedFile, ...f2Files]);

    // Ignoring non-inner-ring open targets leaves the resting overview intact.
    expect(layoutWorkGraph(summary, { open: 'file:contested.ts' })).toEqual(layoutWorkGraph(summary));
    expect(layoutWorkGraph(summary, { open: 'project' })).toEqual(layoutWorkGraph(summary));

    const opened = layoutWorkGraph(summary, { open: 'feature:f2' });
    assertInvariants(summary, opened);

    // 8 slots: opened f2 gets 90° (pi/2), each of the other 7 gets (2*pi - pi/2)/7 = 3*pi/14.
    const f1Node = opened.nodes.find((n) => n.id === 'feature:f1');
    const f2Node = opened.nodes.find((n) => n.id === 'feature:f2');
    const f3Node = opened.nodes.find((n) => n.id === 'feature:f3');
    const f4Node = opened.nodes.find((n) => n.id === 'feature:f4');
    expect(f1Node).toBeDefined();
    expect(f2Node).toBeDefined();
    expect(f3Node).toBeDefined();
    expect(f4Node).toBeDefined();
    if (f1Node && f2Node && f3Node && f4Node) {
      const restGap = clockwiseAngle(f4Node) - clockwiseAngle(f3Node);
      const openNeighbourGap = clockwiseAngle(f3Node) - clockwiseAngle(f1Node);
      expect(restGap).toBeCloseTo((3 * Math.PI) / 14, 2);
      expect(openNeighbourGap).toBeCloseTo(Math.PI / 2 + (3 * Math.PI) / 14, 2);
    }

    // f2 touched 65 non-shared files (64 of its own + contested.ts): 60 drawn + more:files:feature:f2 with count 5.
    const f2DrawnChildren = opened.nodes.filter((n) => n.kind === 'file' && n.parent === 'feature:f2');
    expect(f2DrawnChildren).toHaveLength(60);

    const usedArcs = new Set<number>();
    for (const child of f2DrawnChildren) {
      const r = Math.round(radiusOf(child));
      expect([395, 430, 465]).toContain(r);
      usedArcs.add(r);
    }
    expect([...usedArcs].sort((a, b) => a - b)).toEqual([395, 430, 465]);

    const moreF2 = opened.nodes.find((n) => n.id === 'more:files:feature:f2');
    expect(moreF2?.count).toBe(5);

    // When contested.ts is within the top 60 (fewer files), f2 claims it and f0 keeps a secondary link.
    const smallClaimSummary = makeSummary(features, [claimedFile, makeFile('only-f2.ts', [[2, 3]])]);
    const claimedLayout = layoutWorkGraph(smallClaimSummary, { open: 'feature:f2' });
    assertInvariants(smallClaimSummary, claimedLayout);

    const contestedNodes = claimedLayout.nodes.filter((n) => n.id === 'file:contested.ts');
    expect(contestedNodes).toHaveLength(1);
    expect(contestedNodes[0]?.parent).toBe('feature:f2');
    expect(
      claimedLayout.links.find((l) => l.from === 'feature:f2' && l.to === 'file:contested.ts')?.kind,
    ).toBe('primary');
    expect(
      claimedLayout.links.find((l) => l.from === 'feature:f0' && l.to === 'file:contested.ts')?.kind,
    ).toBe('secondary');

    // A lone opened inner-ring feature gets the full 360° circle without dividing by zero.
    const loneFeatures = [makeFeature('solo', { commits: 3 })];
    const loneFiles = [makeFile('a.ts', [[0, 1]]), makeFile('b.ts', [[0, 1]])];
    const loneSummary = makeSummary(loneFeatures, loneFiles);
    const loneOpen = layoutWorkGraph(loneSummary, { open: 'feature:solo' });
    assertInvariants(loneSummary, loneOpen);
    expect(loneOpen.nodes.filter((n) => n.kind === 'file')).toHaveLength(2);
  });

  it('opens group:features (keeping more:files:group:features), group:shared, and group:unsorted', () => {
    // 36 top features + 65 folded features = 101 named features -> shared threshold ceil(0.15 * 101) = 16.
    const features: WorkSummaryFeature[] = Array.from({ length: 101 }, (_, i) =>
      makeFeature(`feat-${String(i).padStart(3, '0')}`, { commits: 200 - i, firstTime: 100 + i }),
    );
    features.push(makeFeature('unsorted', { commits: 3, rules: { unsorted: 3 } }));
    const unsortedIdx = 101;

    const orphanFoldedFile = makeFile('orphan.ts', [[50, 2]]);
    const unsortedFile = makeFile('misc.ts', [[unsortedIdx, 2]]);
    const sharedFile = makeFile(
      'core.ts',
      Array.from({ length: 16 }, (_, i): readonly [number, number] => [i, 1]),
    );
    const summary = makeSummary(features, [orphanFoldedFile, unsortedFile, sharedFile]);

    const openFeatures = layoutWorkGraph(summary, { open: 'group:features' });
    assertInvariants(summary, openFeatures);
    const revealedFeatures = openFeatures.nodes.filter(
      (n) => n.kind === 'feature' && n.parent === 'group:features',
    );
    expect(revealedFeatures).toHaveLength(60);
    expect(openFeatures.nodes.find((n) => n.id === 'more:features:group:features')?.count).toBe(5);
    expect(openFeatures.nodes.find((n) => n.id === 'more:files:group:features')?.count).toBe(1);
    expect(openFeatures.folded.features).toBe(5);

    const openShared = layoutWorkGraph(summary, { open: 'group:shared' });
    assertInvariants(summary, openShared);
    expect(openShared.nodes.find((n) => n.id === 'file:core.ts')?.parent).toBe('group:shared');
    expect(openShared.folded.shared).toBe(0);
    expect(openShared.links.filter((l) => l.to === 'file:core.ts' && l.kind === 'secondary')).toHaveLength(
      16,
    );

    const openUnsorted = layoutWorkGraph(summary, { open: 'group:unsorted' });
    assertInvariants(summary, openUnsorted);
    expect(openUnsorted.nodes.find((n) => n.id === 'file:misc.ts')?.parent).toBe('group:unsorted');
  });
});

describe('layoutWorkGraph focus rules', () => {
  it('overrides open, centres targets with neighbours at radius 300, and falls back on unknown', () => {
    const features: WorkSummaryFeature[] = Array.from({ length: 40 }, (_, i) =>
      makeFeature(`f${i}`, { commits: 50 - i, firstTime: 100 + i }),
    );
    features.push(makeFeature('unsorted', { commits: 2, rules: { unsorted: 2 } }));
    const unsortedIdx = 40;

    // With 40 named features, shared threshold = ceil(6) = 6.
    const sharedHub = makeFile(
      'hub.ts',
      Array.from({ length: 7 }, (_, i): readonly [number, number] => [i, 2]),
      {
        with: [
          [1, 6],
          [2, 5],
          [3, 4],
          [4, 3],
          [5, 2],
        ],
      },
    );
    const partnerA = makeFile('partner-a.ts', [[0, 3]], { with: [[0, 6]] });
    const partnerB = makeFile('partner-b.ts', [[1, 2]], { with: [[0, 5]] });
    const partnerC = makeFile('partner-c.ts', [[2, 2]], { with: [[0, 4]] });
    const partnerD = makeFile('partner-d.ts', [[3, 2]], { with: [[0, 3]] });
    const partnerE = makeFile('partner-e.ts', [[4, 2]], { with: [[0, 2]] });
    const manyFeatureFiles = Array.from({ length: 65 }, (_, i) =>
      makeFile(`f0-${String(i).padStart(2, '0')}.ts`, [[0, 1]]),
    );
    const unsortedOnly = makeFile('unsorted.ts', [[unsortedIdx, 1]]);
    const summary = makeSummary(features, [
      sharedHub,
      partnerA,
      partnerB,
      partnerC,
      partnerD,
      partnerE,
      ...manyFeatureFiles,
      unsortedOnly,
    ]);

    // Focus on 'project' or unknown id overrides open and returns the resting overview.
    const overview = layoutWorkGraph(summary);
    expect(layoutWorkGraph(summary, { focus: 'project', open: 'feature:f0' })).toEqual(overview);
    expect(layoutWorkGraph(summary, { focus: 'feature:missing', open: 'feature:f0' })).toEqual(overview);
    expect(layoutWorkGraph(summary, { focus: 'feature:unsorted', open: 'feature:f0' })).toEqual(overview);

    // Focus on feature:f0 (touched 67 files -> 60 neighbours at r=300 + more:files:feature:f0 with count 7).
    const focusFeature = layoutWorkGraph(summary, { focus: 'feature:f0', open: 'feature:f1' });
    assertInvariants(summary, focusFeature);
    expect(focusFeature.nodes[0]).toMatchObject({ id: 'feature:f0', x: 0, y: 0 });
    const featureNeighbours = focusFeature.nodes.filter((n) => n.kind === 'file');
    expect(featureNeighbours).toHaveLength(60);
    for (const node of focusFeature.nodes.slice(1)) {
      expect(radiusOf(node)).toBeCloseTo(300, 1);
    }
    expect(focusFeature.nodes.find((n) => n.id === 'more:files:feature:f0')?.count).toBe(7);

    // Focus on file:hub.ts: shows its 7 features (primary) and 5 with files (cochange).
    const focusFile = layoutWorkGraph(summary, { focus: 'file:hub.ts' });
    assertInvariants(summary, focusFile);
    expect(focusFile.nodes[0]).toMatchObject({ id: 'file:hub.ts', x: 0, y: 0 });
    expect(focusFile.nodes.filter((n) => n.kind === 'feature')).toHaveLength(7);
    const cochangeLinks = focusFile.links.filter((l) => l.kind === 'cochange');
    expect(cochangeLinks).toHaveLength(5);
    expect(cochangeLinks[0]).toEqual({
      from: 'file:hub.ts',
      to: 'file:partner-a.ts',
      weight: 6,
      kind: 'cochange',
    });

    // Small maxNodes on file:hub.ts emits both more:features:file:hub.ts and more:files:file:hub.ts.
    const cappedFocusFile = layoutWorkGraph(summary, { focus: 'file:hub.ts', maxNodes: 8 });
    assertInvariants(summary, cappedFocusFile, { maxNodes: 8 });
    expect(cappedFocusFile.nodes.find((n) => n.id === 'more:features:file:hub.ts')?.count).toBe(5);
    expect(cappedFocusFile.nodes.find((n) => n.id === 'more:files:file:hub.ts')?.count).toBe(2);

    // Focus on group:shared, group:unsorted, and group:features.
    const focusShared = layoutWorkGraph(summary, { focus: 'group:shared' });
    assertInvariants(summary, focusShared);
    expect(focusShared.nodes[0]?.id).toBe('group:shared');
    expect(focusShared.nodes.some((n) => n.id === 'file:hub.ts')).toBe(true);

    const focusUnsorted = layoutWorkGraph(summary, { focus: 'group:unsorted' });
    assertInvariants(summary, focusUnsorted);
    expect(focusUnsorted.nodes[0]?.id).toBe('group:unsorted');
    expect(focusUnsorted.nodes.some((n) => n.id === 'file:unsorted.ts')).toBe(true);

    const focusGroupFeatures = layoutWorkGraph(summary, { focus: 'group:features' });
    assertInvariants(summary, focusGroupFeatures);
    expect(focusGroupFeatures.nodes[0]?.id).toBe('group:features');
    expect(focusGroupFeatures.nodes.filter((n) => n.kind === 'feature')).toHaveLength(4);
  });
});

describe('layoutWorkGraph maxNodes capping and determinism', () => {
  it('caps features first, opened children second, and filesPerFeature last, down to maxNodes >= 8', () => {
    const features = Array.from({ length: 10 }, (_, i) =>
      makeFeature(`f${i}`, { commits: 30 - i, firstTime: 100 + i }),
    );
    const files: WorkSummaryFile[] = [];
    for (let fi = 0; fi < 10; fi += 1) {
      const fileTotal = fi === 0 ? 30 : 4;
      for (let k = 0; k < fileTotal; k += 1) {
        files.push(makeFile(`f${fi}-${k}.ts`, [[fi, 2]]));
      }
    }
    const summary = makeSummary(features, files);

    // 1. Features capped first: at maxNodes = 25 (resting, filesPerFeature = 3), fewer than 10 features are drawn,
    // while every drawn feature still renders all 3 of its filesPerFeature files.
    const capFeaturesOnly = layoutWorkGraph(summary, { maxNodes: 25, filesPerFeature: 3 });
    assertInvariants(summary, capFeaturesOnly, { maxNodes: 25, atRest: true });
    const drawnRestingFeatures = capFeaturesOnly.nodes.filter((n) => n.kind === 'feature');
    expect(drawnRestingFeatures.length).toBeGreaterThan(0);
    expect(drawnRestingFeatures.length).toBeLessThan(10);
    for (const feat of drawnRestingFeatures) {
      const childFiles = capFeaturesOnly.nodes.filter((n) => n.kind === 'file' && n.parent === feat.id);
      expect(childFiles).toHaveLength(3);
    }

    // 2. Opened children capped second: with feature:f0 opened (30 files) and maxNodes = 20, features drop to 1
    // first, and then f0's opened children are capped below 30 so nodes.length <= 20.
    const capOpenChildren = layoutWorkGraph(summary, { open: 'feature:f0', maxNodes: 20 });
    assertInvariants(summary, capOpenChildren, { maxNodes: 20 });
    expect(capOpenChildren.nodes.filter((n) => n.kind === 'feature').map((n) => n.id)).toEqual([
      'feature:f0',
    ]);
    const openedChildren = capOpenChildren.nodes.filter(
      (n) => n.kind === 'file' && n.parent === 'feature:f0',
    );
    expect(openedChildren.length).toBeGreaterThan(0);
    expect(openedChildren.length).toBeLessThan(30);

    // 3. filesPerFeature capped last (and maxNodes < 8 clamps to 8):
    const floorLayout = layoutWorkGraph(summary, { maxNodes: 3, filesPerFeature: 6 });
    assertInvariants(summary, floorLayout, { maxNodes: 8, atRest: true });
    expect(floorLayout.nodes.length).toBeLessThanOrEqual(8);
  });

  it('produces identical layouts with two-decimal coordinates for identical summaries', () => {
    const features = Array.from({ length: 7 }, (_, i) =>
      makeFeature(`branch-${i}`, { commits: 10 - i, fileCount: i + 1, firstTime: 1000 + i * 37 }),
    );
    const files = Array.from({ length: 14 }, (_, i) => makeFile(`src/mod-${i}.ts`, [[i % 7, (i % 3) + 1]]));
    const first = layoutWorkGraph(makeSummary(features, files), { open: 'feature:branch-2' });
    const second = layoutWorkGraph(makeSummary(features, files), { open: 'feature:branch-2' });

    expect(first).toEqual(second);
  });
});

describe('labelPlacement', () => {
  const deg = (degrees: number): number => (degrees * Math.PI) / 180;
  it.each([
    [0, 0, 'start'],
    [90, 0, 'start'],
    [270, 0, 'start'],
    [-90, 0, 'start'],
    [45, 0, 'start'],
    [180, 180, 'end'],
    [91, 180, 'end'],
    [269, 180, 'end'],
    [-135, 180, 'end'],
  ] as const)('at %i degrees turns by %i and anchors at %s', (angle, rotate, anchor) => {
    expect(labelPlacement(deg(angle))).toEqual({ rotateDegrees: rotate, anchor });
  });

  it('turns exactly where the text would become upside down', () => {
    expect(labelPlacement(deg(89.9)).rotateDegrees).toBe(0);
    expect(labelPlacement(deg(90.1)).rotateDegrees).toBe(180);
  });
});

describe('fileArcs', () => {
  const full = Math.PI * 2;
  const lengthOf = (arc: { start: number; end: number }): number => arc.end - arc.start;

  it('is empty without features', () => {
    expect(fileArcs([], 0.02, 0.05)).toEqual([]);
  });

  it('gives longer arcs to features with more files, in order and without overlap', () => {
    const arcs = fileArcs(
      [
        { id: 'a', files: 10 },
        { id: 'b', files: 30 },
        { id: 'c', files: 60 },
      ],
      0.04,
      0.05,
    );
    expect(arcs.map((arc) => arc.id)).toEqual(['a', 'b', 'c']);
    expect(lengthOf(arcs[2] as { start: number; end: number })).toBeGreaterThan(
      lengthOf(arcs[1] as { start: number; end: number }),
    );
    expect(lengthOf(arcs[1] as { start: number; end: number })).toBeGreaterThan(
      lengthOf(arcs[0] as { start: number; end: number }),
    );
    for (let i = 1; i < arcs.length; i += 1) {
      expect((arcs[i] as { start: number }).start - (arcs[i - 1] as { end: number }).end).toBeCloseTo(
        0.04,
        9,
      );
    }
    expect((arcs[2] as { end: number }).end).toBeLessThanOrEqual(full);
  });

  it('keeps a minimum length for a feature with few or no files', () => {
    const arcs = fileArcs(
      [
        { id: 'big', files: 1000 },
        { id: 'small', files: 1 },
        { id: 'none', files: 0 },
      ],
      0.02,
      0.06,
    );
    expect(lengthOf(arcs[1] as { start: number; end: number })).toBeGreaterThanOrEqual(0.06 - 1e-9);
    expect(lengthOf(arcs[2] as { start: number; end: number })).toBeGreaterThanOrEqual(0.06 - 1e-9);
  });

  it('shares the circle equally when no feature has files', () => {
    const arcs = fileArcs(
      [
        { id: 'a', files: 0 },
        { id: 'b', files: 0 },
      ],
      0,
      0,
    );
    expect(lengthOf(arcs[0] as { start: number; end: number })).toBeCloseTo(Math.PI, 9);
    expect(lengthOf(arcs[1] as { start: number; end: number })).toBeCloseTo(Math.PI, 9);
  });

  it('shrinks every arc to fit when the minimums need more than a circle', () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ id: `f${i}`, files: 1 }));
    const arcs = fileArcs(many, 0.01, 0.2);
    expect((arcs[99] as { end: number }).end).toBeLessThanOrEqual(full + 1e-9);
    expect(lengthOf(arcs[0] as { start: number; end: number })).toBeGreaterThan(0);
  });

  it('ignores a negative count and caps an oversized gap', () => {
    const arcs = fileArcs([{ id: 'a', files: -3 }], 100, -1);
    expect(arcs).toHaveLength(1);
    expect(lengthOf(arcs[0] as { start: number; end: number })).toBeGreaterThan(0);
  });
});
