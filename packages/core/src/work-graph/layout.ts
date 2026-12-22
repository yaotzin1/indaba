import type { WorkGraphSummary, WorkSummaryFeature, WorkSummaryFile } from '../web-contract/graph.js';
import type {
  WorkLayout,
  WorkLayoutLink,
  WorkLayoutNode,
  WorkLayoutOptions,
  WorkNodeUnit,
} from './layout-types.js';
import { WORK_UNSORTED } from './model.js';

/** What a person or git stated; every other rule is a guess. */
const RECORDED_RULES: ReadonlySet<string> = new Set(['trailer', 'chosen', 'release']);
const DEFAULT_MAX_NODES = 400;
const MIN_MAX_NODES = 8;
const DEFAULT_FILES_PER_FEATURE = 3;
const MAX_DRAWN_FEATURES = 36;
const MAX_OPEN_CHILDREN = 60;
const MAX_FOCUS_NEIGHBOURS = 60;

const PROJECT_RADIUS = 26;
const GROUP_RADIUS = 13;
const MORE_RADIUS = 6;
const INNER_RING_RADIUS = 235;
const OUTER_RING_RADIUS = 425;
const FOCUS_RING_RADIUS = 300;
const OPEN_ARC_RADII = [395, 430, 465] as const;
const MIN_OPEN_SECTOR = Math.PI / 2;

const PROJECT_ID = 'project';
const GROUP_FEATURES_ID = 'group:features';
const GROUP_UNSORTED_ID = 'group:unsorted';
const GROUP_SHARED_ID = 'group:shared';

interface Point {
  readonly x: number;
  readonly y: number;
}

const ORIGIN: Point = { x: 0, y: 0 };

interface Sector {
  readonly start: number;
  readonly end: number;
  readonly mid: number;
}

interface IndexedFeature {
  readonly index: number;
  readonly id: string;
  readonly data: WorkSummaryFeature;
  readonly guessed: boolean;
}

interface IndexedFile {
  readonly index: number;
  readonly id: string;
  readonly path: string;
  readonly data: WorkSummaryFile;
  readonly totalCommits: number;
  readonly touchFeatureCount: number;
  readonly namedTouches: ReadonlyMap<number, number>;
  readonly unsortedCommits: number;
  readonly isShared: boolean;
}

interface PreparedSummary {
  readonly summary: WorkGraphSummary;
  readonly namedFeatures: readonly IndexedFeature[];
  readonly rankedNamedFeatures: readonly IndexedFeature[];
  readonly namedByIndex: ReadonlyMap<number, IndexedFeature>;
  readonly namedById: ReadonlyMap<string, IndexedFeature>;
  readonly largestFileCount: number;
  readonly unsortedCommits: number;
  readonly files: readonly IndexedFile[];
  readonly fileById: ReadonlyMap<string, IndexedFile>;
  readonly sharedFiles: readonly IndexedFile[];
  readonly nonSharedFiles: readonly IndexedFile[];
}

interface FeatureRingSlot {
  readonly kind: 'feature';
  readonly id: string;
  readonly feature: IndexedFeature;
}

interface GroupRingSlot {
  readonly kind: 'group';
  readonly id: string;
  readonly label: string;
  readonly count: number;
  readonly unit: WorkNodeUnit;
}

type RingSlot = FeatureRingSlot | GroupRingSlot;

interface SelectedRingFeatures {
  readonly selected: readonly IndexedFeature[];
  readonly folded: readonly IndexedFeature[];
}

interface OverviewPlan {
  readonly ringFeatures: readonly IndexedFeature[];
  readonly foldedFeatures: readonly IndexedFeature[];
  readonly ringSlots: readonly RingSlot[];
  readonly activeOpenId: string | undefined;
  readonly ownedFilesByFeature: ReadonlyMap<number, readonly IndexedFile[]>;
  readonly unsortedGroupFiles: readonly IndexedFile[];
  readonly groupFeaturesOrphanFiles: readonly IndexedFile[];
  readonly hasGroupFeatures: boolean;
  readonly hasGroupUnsorted: boolean;
  readonly hasGroupShared: boolean;
  readonly openChildLimit: number;
  readonly filesPerFeature: number;
  readonly openCandidateCount: number;
  readonly maxRestingOwned: number;
  readonly totalNodes: number;
}

interface FocusRingSpec {
  readonly build: (pos: Point) => WorkLayoutNode;
  readonly link: (node: WorkLayoutNode) => WorkLayoutLink;
}

interface FocusPlacement {
  readonly nodes: readonly WorkLayoutNode[];
  readonly links: readonly WorkLayoutLink[];
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function round2(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function polar(radius: number, angle: number): Point {
  return {
    x: round2(radius * Math.sin(angle)),
    y: round2(-radius * Math.cos(angle)),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function resolveBound(value: number | undefined, fallback: number, minimum: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(minimum, Math.floor(value));
}

function sharedThresholdFor(namedCount: number): number {
  return clamp(Math.ceil(0.15 * namedCount), 6, 16);
}

function featureRadius(fileCount: number, largestFileCount: number): number {
  return 5 + Math.round(8 * Math.sqrt(Math.max(0, fileCount) / Math.max(1, largestFileCount)));
}

function fileRadius(commits: number): number {
  return Math.min(6, 3 + Math.round(Math.sqrt(Math.max(0, commits))));
}

function openArcRadius(index: number): number {
  return OPEN_ARC_RADII[index % OPEN_ARC_RADII.length] ?? OPEN_ARC_RADII[0];
}

function sectorAngle(sector: Sector, index: number, total: number): number {
  if (total <= 1) {
    return sector.mid;
  }
  return sector.start + ((index + 0.5) / total) * (sector.end - sector.start);
}

function isFeatureGuessed(feature: WorkSummaryFeature): boolean {
  for (const [rule, count] of Object.entries(feature.rules)) {
    if (!RECORDED_RULES.has(rule) && (count ?? 0) > 0) {
      return true;
    }
  }
  const { trailer = 0, chosen = 0, release = 0 } = feature.rules;
  return feature.commits > 0 && trailer + chosen + release === 0;
}

function fileWeightInFeature(file: IndexedFile, featureIndex: number): number {
  if (file.touchFeatureCount <= 0) {
    return 0;
  }
  return (file.namedTouches.get(featureIndex) ?? 0) / file.touchFeatureCount;
}

function unsortedFileWeight(file: IndexedFile): number {
  if (file.touchFeatureCount <= 0) {
    return file.totalCommits;
  }
  return file.unsortedCommits / file.touchFeatureCount;
}

function compareFeatureRank(a: IndexedFeature, b: IndexedFeature): number {
  const byCommits = b.data.commits - a.data.commits;
  if (byCommits !== 0) {
    return byCommits;
  }
  return b.data.fileCount - a.data.fileCount || byText(a.data.name, b.data.name);
}

function compareRingOrder(a: IndexedFeature, b: IndexedFeature): number {
  return a.data.firstTime - b.data.firstTime || byText(a.data.name, b.data.name);
}

function compareFeatureFiles(featureIndex: number): (a: IndexedFile, b: IndexedFile) => number {
  return (a, b) => {
    const aCommits = a.namedTouches.get(featureIndex) ?? 0;
    const bCommits = b.namedTouches.get(featureIndex) ?? 0;
    const byWeight = bCommits * a.touchFeatureCount - aCommits * b.touchFeatureCount;
    if (byWeight !== 0) {
      return byWeight;
    }
    return bCommits - aCommits || b.totalCommits - a.totalCommits || byText(a.path, b.path);
  };
}

function compareUnsortedFiles(a: IndexedFile, b: IndexedFile): number {
  const byUnsorted = b.unsortedCommits - a.unsortedCommits;
  if (byUnsorted !== 0) {
    return byUnsorted;
  }
  return b.totalCommits - a.totalCommits || byText(a.path, b.path);
}

function compareSharedFiles(a: IndexedFile, b: IndexedFile): number {
  return b.totalCommits - a.totalCommits || byText(a.path, b.path);
}

function makeFeatureNode(
  feature: IndexedFeature,
  pos: Point,
  largestFileCount: number,
  parent?: string,
): WorkLayoutNode {
  return {
    id: feature.id,
    kind: 'feature',
    label: feature.data.name,
    x: pos.x,
    y: pos.y,
    r: featureRadius(feature.data.fileCount, largestFileCount),
    count: feature.data.commits,
    unit: 'commits',
    guessed: feature.guessed,
    ...(parent !== undefined ? { parent } : {}),
  };
}

function makeFileNode(file: IndexedFile, pos: Point, parent?: string): WorkLayoutNode {
  return {
    id: file.id,
    kind: 'file',
    label: file.path,
    x: pos.x,
    y: pos.y,
    r: fileRadius(file.totalCommits),
    count: file.totalCommits,
    unit: 'commits',
    guessed: false,
    ...(parent !== undefined ? { parent } : {}),
  };
}

function makeGroupNode(
  id: string,
  label: string,
  count: number,
  unit: WorkNodeUnit,
  pos: Point,
  parent?: string,
): WorkLayoutNode {
  return {
    id,
    kind: 'group',
    label,
    x: pos.x,
    y: pos.y,
    r: GROUP_RADIUS,
    count,
    unit,
    guessed: false,
    ...(parent !== undefined ? { parent } : {}),
  };
}

function makeMoreNode(
  kind: 'files' | 'features',
  parentId: string,
  count: number,
  pos: Point,
): WorkLayoutNode {
  return {
    id: `more:${kind}:${parentId}`,
    kind: 'more',
    label: kind === 'files' ? 'more files' : 'more features',
    x: pos.x,
    y: pos.y,
    r: MORE_RADIUS,
    count,
    unit: kind,
    guessed: false,
    parent: parentId,
  };
}

function prepareSummary(summary: WorkGraphSummary): PreparedSummary {
  const namedFeatures: IndexedFeature[] = [];
  const namedByIndex = new Map<number, IndexedFeature>();
  const namedById = new Map<string, IndexedFeature>();
  const unsortedIndices = new Set<number>();
  let unsortedCommits = 0;
  let largestFileCount = 0;

  for (const [index, feature] of summary.features.entries()) {
    if (feature.name === WORK_UNSORTED) {
      unsortedIndices.add(index);
      unsortedCommits += feature.commits;
      continue;
    }
    const indexed: IndexedFeature = {
      index,
      id: `feature:${feature.name}`,
      data: feature,
      guessed: isFeatureGuessed(feature),
    };
    namedFeatures.push(indexed);
    namedByIndex.set(index, indexed);
    namedById.set(indexed.id, indexed);
    if (feature.fileCount > largestFileCount) {
      largestFileCount = feature.fileCount;
    }
  }

  // Features made by hand come first, so that neither the cap nor the node budget folds them away.
  const rankedNamedFeatures = [...namedFeatures].sort(
    (a, b) => Number(isHandMade(b)) - Number(isHandMade(a)) || compareFeatureRank(a, b),
  );
  const sharedThreshold = sharedThresholdFor(namedFeatures.length);
  const files: IndexedFile[] = [];
  const fileById = new Map<string, IndexedFile>();
  const sharedFiles: IndexedFile[] = [];
  const nonSharedFiles: IndexedFile[] = [];

  for (const [index, file] of summary.files.entries()) {
    const namedTouches = new Map<number, number>();
    let fileUnsortedCommits = 0;
    let totalCommits = 0;
    for (const [featureIndex, commits] of file.touches) {
      if (commits <= 0) {
        continue;
      }
      if (unsortedIndices.has(featureIndex)) {
        fileUnsortedCommits += commits;
        totalCommits += commits;
      } else if (namedByIndex.has(featureIndex)) {
        namedTouches.set(featureIndex, (namedTouches.get(featureIndex) ?? 0) + commits);
        totalCommits += commits;
      }
    }
    const touchFeatureCount = namedTouches.size + (fileUnsortedCommits > 0 ? 1 : 0);
    const isShared = namedTouches.size >= sharedThreshold;
    const indexedFile: IndexedFile = {
      index,
      id: `file:${file.path}`,
      path: file.path,
      data: file,
      totalCommits,
      touchFeatureCount,
      namedTouches,
      unsortedCommits: fileUnsortedCommits,
      isShared,
    };
    files.push(indexedFile);
    fileById.set(indexedFile.id, indexedFile);
    if (isShared) {
      sharedFiles.push(indexedFile);
    } else {
      nonSharedFiles.push(indexedFile);
    }
  }

  return {
    summary,
    namedFeatures,
    rankedNamedFeatures,
    namedByIndex,
    namedById,
    largestFileCount,
    unsortedCommits,
    files,
    fileById,
    sharedFiles,
    nonSharedFiles,
  };
}

/** A feature a person made: a commit is there by their choice, or it holds none yet. Both are always drawn. */
function isHandMade(feature: IndexedFeature): boolean {
  return (feature.data.rules.chosen ?? 0) > 0 || feature.data.commits === 0;
}

const handMadeCount = (features: readonly IndexedFeature[]): number => features.filter(isHandMade).length;

/** How many features the inner ring offers: the cap, or more when more were made by hand. */
function drawnLimit(ranked: readonly IndexedFeature[]): number {
  return Math.min(Math.max(MAX_DRAWN_FEATURES, handMadeCount(ranked)), ranked.length);
}

/** How far a tight node budget may shrink the ring before the files give way instead. */
function leastFeatures(ranked: readonly IndexedFeature[]): number {
  return Math.min(ranked.length, Math.max(1, handMadeCount(ranked)));
}

function selectInnerRingFeatures(
  ranked: readonly IndexedFeature[],
  featureLimit: number,
  requestedOpenId: string | undefined,
): SelectedRingFeatures {
  if (featureLimit <= 0) {
    return { selected: [], folded: ranked };
  }
  const topUncapped = ranked.slice(0, drawnLimit(ranked));
  const openedUncapped = topUncapped.find((f) => f.id === requestedOpenId);
  const selected = ranked.slice(0, featureLimit);
  if (openedUncapped !== undefined && !selected.some((f) => f.id === openedUncapped.id)) {
    selected[selected.length - 1] = openedUncapped;
  }
  const selectedIds = new Set(selected.map((f) => f.id));
  const folded = ranked.filter((f) => !selectedIds.has(f.id));
  return { selected, folded };
}

function computePlan(
  prepared: PreparedSummary,
  requestedOpenId: string | undefined,
  featureLimit: number,
  openChildLimit: number,
  filesPerFeature: number,
): OverviewPlan {
  const { selected, folded } = selectInnerRingFeatures(
    prepared.rankedNamedFeatures,
    featureLimit,
    requestedOpenId,
  );
  const ringFeatures = [...selected].sort(compareRingOrder);

  const restingOwner = new Map<number, IndexedFeature>();
  const unsortedGroupFiles: IndexedFile[] = [];
  const groupFeaturesOrphanFiles: IndexedFile[] = [];

  for (const file of prepared.nonSharedFiles) {
    let bestOwner: IndexedFeature | undefined;
    let bestCommits = 0;
    for (const feature of ringFeatures) {
      const commits = file.namedTouches.get(feature.index) ?? 0;
      if (commits > bestCommits) {
        bestCommits = commits;
        bestOwner = feature;
      }
    }
    if (bestOwner !== undefined) {
      restingOwner.set(file.index, bestOwner);
    } else if (file.unsortedCommits > 0) {
      unsortedGroupFiles.push(file);
    } else {
      groupFeaturesOrphanFiles.push(file);
    }
  }

  const hasGroupFeatures = folded.length > 0;
  const hasGroupUnsorted = unsortedGroupFiles.length > 0 || prepared.unsortedCommits > 0;
  const hasGroupShared = prepared.sharedFiles.length > 0;

  const ringSlots: RingSlot[] = ringFeatures.map((feature) => ({
    kind: 'feature',
    id: feature.id,
    feature,
  }));
  if (hasGroupFeatures) {
    ringSlots.push({
      kind: 'group',
      id: GROUP_FEATURES_ID,
      label: 'other features',
      count: folded.length,
      unit: 'features',
    });
  }
  if (hasGroupUnsorted) {
    ringSlots.push({
      kind: 'group',
      id: GROUP_UNSORTED_ID,
      label: 'unsorted',
      count: unsortedGroupFiles.length,
      unit: 'files',
    });
  }
  if (hasGroupShared) {
    ringSlots.push({
      kind: 'group',
      id: GROUP_SHARED_ID,
      label: 'shared files',
      count: prepared.sharedFiles.length,
      unit: 'files',
    });
  }

  const isInnerSlot = ringSlots.some((slot) => slot.id === requestedOpenId);
  const activeOpenId = isInnerSlot ? requestedOpenId : undefined;
  const openedFeature = ringFeatures.find((f) => f.id === activeOpenId);

  const buckets = new Map<number, IndexedFile[]>();
  for (const feature of ringFeatures) {
    buckets.set(feature.index, []);
  }
  for (const file of prepared.nonSharedFiles) {
    if (openedFeature !== undefined && (file.namedTouches.get(openedFeature.index) ?? 0) > 0) {
      buckets.get(openedFeature.index)?.push(file);
      continue;
    }
    const owner = restingOwner.get(file.index);
    if (owner !== undefined) {
      buckets.get(owner.index)?.push(file);
    }
  }

  const ownedFilesByFeature = new Map<number, readonly IndexedFile[]>();
  let maxRestingOwned = 0;
  for (const feature of ringFeatures) {
    const list = buckets.get(feature.index) ?? [];
    list.sort(compareFeatureFiles(feature.index));
    ownedFilesByFeature.set(feature.index, list);
    if (feature.id !== activeOpenId && list.length > maxRestingOwned) {
      maxRestingOwned = list.length;
    }
  }

  let openCandidateCount = 0;
  let totalNodes = 1 + ringSlots.length;

  for (const feature of ringFeatures) {
    const owned = ownedFilesByFeature.get(feature.index) ?? [];
    if (feature.id === activeOpenId) {
      openCandidateCount = owned.length;
      const drawn = Math.min(openChildLimit, owned.length);
      totalNodes += drawn + (owned.length > drawn ? 1 : 0);
    } else {
      const drawn = Math.min(filesPerFeature, owned.length);
      totalNodes += drawn + (owned.length > drawn ? 1 : 0);
    }
  }

  if (activeOpenId === GROUP_FEATURES_ID) {
    openCandidateCount = folded.length;
    const drawnFolded = Math.min(openChildLimit, folded.length);
    totalNodes += drawnFolded + (folded.length > drawnFolded ? 1 : 0);
  }
  if (groupFeaturesOrphanFiles.length > 0) {
    totalNodes += 1;
  }

  if (activeOpenId === GROUP_UNSORTED_ID) {
    openCandidateCount = unsortedGroupFiles.length;
    const drawn = Math.min(openChildLimit, unsortedGroupFiles.length);
    totalNodes += drawn + (unsortedGroupFiles.length > drawn ? 1 : 0);
  }

  if (activeOpenId === GROUP_SHARED_ID) {
    openCandidateCount = prepared.sharedFiles.length;
    const drawn = Math.min(openChildLimit, prepared.sharedFiles.length);
    totalNodes += drawn + (prepared.sharedFiles.length > drawn ? 1 : 0);
  }

  return {
    ringFeatures,
    foldedFeatures: folded,
    ringSlots,
    activeOpenId,
    ownedFilesByFeature,
    unsortedGroupFiles,
    groupFeaturesOrphanFiles,
    hasGroupFeatures,
    hasGroupUnsorted,
    hasGroupShared,
    openChildLimit,
    filesPerFeature,
    openCandidateCount,
    maxRestingOwned,
    totalNodes,
  };
}

function computeSectors(slots: readonly RingSlot[], activeOpenId: string | undefined): readonly Sector[] {
  const count = slots.length;
  if (count === 0) {
    return [];
  }
  const openSpan = count === 1 ? 2 * Math.PI : Math.max(MIN_OPEN_SECTOR, (2 * Math.PI) / count);
  let restSpan = (2 * Math.PI) / count;
  if (count === 1) {
    restSpan = 2 * Math.PI;
  } else if (activeOpenId !== undefined) {
    restSpan = (2 * Math.PI - openSpan) / (count - 1);
  }
  const spans = slots.map((slot) => (slot.id === activeOpenId ? openSpan : restSpan));
  const firstSpan = spans[0] ?? 0;
  let cursor = -firstSpan / 2;
  return spans.map((span) => {
    const start = cursor;
    const end = cursor + span;
    cursor = end;
    return { start, end, mid: (start + end) / 2 };
  });
}

function computeFolded(
  prepared: PreparedSummary,
  drawnFeatureCount: number,
  drawnFiles: readonly IndexedFile[],
): WorkLayout['folded'] {
  let drawnShared = 0;
  let drawnNonShared = 0;
  for (const file of drawnFiles) {
    if (file.isShared) {
      drawnShared += 1;
    } else {
      drawnNonShared += 1;
    }
  }
  return {
    features: prepared.namedFeatures.length - drawnFeatureCount,
    files: prepared.nonSharedFiles.length - drawnNonShared,
    shared: prepared.sharedFiles.length - drawnShared,
  };
}

function renderOverviewOrOpen(
  prepared: PreparedSummary,
  requestedOpenId: string | undefined,
  maxNodes: number,
  requestedFilesPerFeature: number,
): WorkLayout {
  let featureLimit = drawnLimit(prepared.rankedNamedFeatures);
  let openChildLimit = MAX_OPEN_CHILDREN;
  let fpf = Math.min(requestedFilesPerFeature, prepared.nonSharedFiles.length);
  let plan = computePlan(prepared, requestedOpenId, featureLimit, openChildLimit, fpf);

  const minFeatures = leastFeatures(prepared.rankedNamedFeatures);
  while (plan.totalNodes > maxNodes && featureLimit > minFeatures) {
    featureLimit -= 1;
    plan = computePlan(prepared, requestedOpenId, featureLimit, openChildLimit, fpf);
  }

  if (plan.totalNodes > maxNodes && plan.activeOpenId !== undefined) {
    openChildLimit = Math.min(openChildLimit, plan.openCandidateCount);
    plan = computePlan(prepared, requestedOpenId, featureLimit, openChildLimit, fpf);
    while (plan.totalNodes > maxNodes && openChildLimit > 0) {
      openChildLimit -= 1;
      plan = computePlan(prepared, requestedOpenId, featureLimit, openChildLimit, fpf);
    }
  }

  if (plan.totalNodes > maxNodes && fpf > 0) {
    fpf = Math.min(fpf, plan.maxRestingOwned);
    plan = computePlan(prepared, requestedOpenId, featureLimit, openChildLimit, fpf);
    while (plan.totalNodes > maxNodes && fpf > 0) {
      fpf -= 1;
      plan = computePlan(prepared, requestedOpenId, featureLimit, openChildLimit, fpf);
    }
  }

  if (plan.totalNodes > maxNodes && featureLimit > 0) {
    featureLimit = 0;
    plan = computePlan(prepared, requestedOpenId, featureLimit, openChildLimit, fpf);
  }

  const nodes: WorkLayoutNode[] = [
    {
      id: PROJECT_ID,
      kind: 'project',
      label: prepared.summary.project,
      x: 0,
      y: 0,
      r: PROJECT_RADIUS,
      count: prepared.summary.commitCount,
      unit: 'commits',
      guessed: false,
    },
  ];
  const links: WorkLayoutLink[] = [];
  const drawnFeatures: IndexedFeature[] = [...plan.ringFeatures];
  const drawnFiles: IndexedFile[] = [];
  const primaryOwnerByFile = new Map<number, string>();
  const sectors = computeSectors(plan.ringSlots, plan.activeOpenId);

  for (const [slotIndex, slot] of plan.ringSlots.entries()) {
    const sector = sectors[slotIndex] ?? { start: 0, end: 2 * Math.PI, mid: 0 };
    const ringPos = polar(INNER_RING_RADIUS, sector.mid);
    if (slot.kind === 'feature') {
      nodes.push(makeFeatureNode(slot.feature, ringPos, prepared.largestFileCount, PROJECT_ID));
      links.push({
        from: PROJECT_ID,
        to: slot.id,
        weight: slot.feature.data.commits,
        kind: 'primary',
      });
    } else {
      nodes.push(makeGroupNode(slot.id, slot.label, slot.count, slot.unit, ringPos, PROJECT_ID));
      const isEmptyUnsorted = slot.id === GROUP_UNSORTED_ID && slot.count === 0;
      const groupWeight = isEmptyUnsorted ? prepared.unsortedCommits : slot.count;
      links.push({
        from: PROJECT_ID,
        to: slot.id,
        weight: groupWeight,
        kind: 'primary',
      });
    }
  }

  for (const [slotIndex, slot] of plan.ringSlots.entries()) {
    const sector = sectors[slotIndex] ?? { start: 0, end: 2 * Math.PI, mid: 0 };
    const isOpened = plan.activeOpenId === slot.id;

    if (slot.kind === 'feature') {
      const owned = plan.ownedFilesByFeature.get(slot.feature.index) ?? [];
      const limit = isOpened ? plan.openChildLimit : plan.filesPerFeature;
      const shown = owned.slice(0, limit);
      const hiddenCount = owned.length - shown.length;
      const totalOuter = shown.length + (hiddenCount > 0 ? 1 : 0);

      for (const [childIndex, file] of shown.entries()) {
        const radius = isOpened ? openArcRadius(childIndex) : OUTER_RING_RADIUS;
        const pos = polar(radius, sectorAngle(sector, childIndex, totalOuter));
        nodes.push(makeFileNode(file, pos, slot.id));
        drawnFiles.push(file);
        primaryOwnerByFile.set(file.index, slot.id);
        links.push({
          from: slot.id,
          to: file.id,
          weight: fileWeightInFeature(file, slot.feature.index),
          kind: 'primary',
        });
      }
      if (hiddenCount > 0) {
        const radius = isOpened ? openArcRadius(shown.length) : OUTER_RING_RADIUS;
        const pos = polar(radius, sectorAngle(sector, shown.length, totalOuter));
        const moreNode = makeMoreNode('files', slot.id, hiddenCount, pos);
        nodes.push(moreNode);
        links.push({ from: slot.id, to: moreNode.id, weight: hiddenCount, kind: 'primary' });
      }
      continue;
    }

    if (slot.id === GROUP_FEATURES_ID) {
      const orphanCount = plan.groupFeaturesOrphanFiles.length;
      if (isOpened) {
        const shownFeatures = plan.foldedFeatures.slice(0, plan.openChildLimit);
        const hiddenFeatures = plan.foldedFeatures.length - shownFeatures.length;
        const extraNodes = (hiddenFeatures > 0 ? 1 : 0) + (orphanCount > 0 ? 1 : 0);
        const totalOuter = shownFeatures.length + extraNodes;
        let cursor = 0;

        for (const feature of shownFeatures) {
          const pos = polar(openArcRadius(cursor), sectorAngle(sector, cursor, totalOuter));
          nodes.push(makeFeatureNode(feature, pos, prepared.largestFileCount, GROUP_FEATURES_ID));
          drawnFeatures.push(feature);
          links.push({
            from: GROUP_FEATURES_ID,
            to: feature.id,
            weight: feature.data.commits,
            kind: 'primary',
          });
          cursor += 1;
        }
        if (hiddenFeatures > 0) {
          const pos = polar(openArcRadius(cursor), sectorAngle(sector, cursor, totalOuter));
          const moreFeatures = makeMoreNode('features', GROUP_FEATURES_ID, hiddenFeatures, pos);
          nodes.push(moreFeatures);
          links.push({
            from: GROUP_FEATURES_ID,
            to: moreFeatures.id,
            weight: hiddenFeatures,
            kind: 'primary',
          });
          cursor += 1;
        }
        if (orphanCount > 0) {
          const pos = polar(openArcRadius(cursor), sectorAngle(sector, cursor, totalOuter));
          const moreFiles = makeMoreNode('files', GROUP_FEATURES_ID, orphanCount, pos);
          nodes.push(moreFiles);
          links.push({
            from: GROUP_FEATURES_ID,
            to: moreFiles.id,
            weight: orphanCount,
            kind: 'primary',
          });
        }
      } else if (orphanCount > 0) {
        const pos = polar(OUTER_RING_RADIUS, sector.mid);
        const moreFiles = makeMoreNode('files', GROUP_FEATURES_ID, orphanCount, pos);
        nodes.push(moreFiles);
        links.push({
          from: GROUP_FEATURES_ID,
          to: moreFiles.id,
          weight: orphanCount,
          kind: 'primary',
        });
      }
      continue;
    }

    if (slot.id === GROUP_UNSORTED_ID && isOpened) {
      const sortedUnsorted = [...plan.unsortedGroupFiles].sort(compareUnsortedFiles);
      const shown = sortedUnsorted.slice(0, plan.openChildLimit);
      const hiddenCount = sortedUnsorted.length - shown.length;
      const totalOuter = shown.length + (hiddenCount > 0 ? 1 : 0);

      for (const [childIndex, file] of shown.entries()) {
        const pos = polar(openArcRadius(childIndex), sectorAngle(sector, childIndex, totalOuter));
        nodes.push(makeFileNode(file, pos, GROUP_UNSORTED_ID));
        drawnFiles.push(file);
        primaryOwnerByFile.set(file.index, GROUP_UNSORTED_ID);
        const weight = unsortedFileWeight(file);
        links.push({ from: GROUP_UNSORTED_ID, to: file.id, weight, kind: 'primary' });
      }
      if (hiddenCount > 0) {
        const pos = polar(openArcRadius(shown.length), sectorAngle(sector, shown.length, totalOuter));
        const moreFiles = makeMoreNode('files', GROUP_UNSORTED_ID, hiddenCount, pos);
        nodes.push(moreFiles);
        links.push({ from: GROUP_UNSORTED_ID, to: moreFiles.id, weight: hiddenCount, kind: 'primary' });
      }
      continue;
    }

    if (slot.id === GROUP_SHARED_ID && isOpened) {
      const sortedShared = [...prepared.sharedFiles].sort(compareSharedFiles);
      const shown = sortedShared.slice(0, plan.openChildLimit);
      const hiddenCount = sortedShared.length - shown.length;
      const totalOuter = shown.length + (hiddenCount > 0 ? 1 : 0);

      for (const [childIndex, file] of shown.entries()) {
        const pos = polar(openArcRadius(childIndex), sectorAngle(sector, childIndex, totalOuter));
        nodes.push(makeFileNode(file, pos, GROUP_SHARED_ID));
        drawnFiles.push(file);
        primaryOwnerByFile.set(file.index, GROUP_SHARED_ID);
        links.push({ from: GROUP_SHARED_ID, to: file.id, weight: file.totalCommits, kind: 'primary' });
      }
      if (hiddenCount > 0) {
        const pos = polar(openArcRadius(shown.length), sectorAngle(sector, shown.length, totalOuter));
        const moreFiles = makeMoreNode('files', GROUP_SHARED_ID, hiddenCount, pos);
        nodes.push(moreFiles);
        links.push({ from: GROUP_SHARED_ID, to: moreFiles.id, weight: hiddenCount, kind: 'primary' });
      }
    }
  }

  if (!plan.hasGroupFeatures && plan.groupFeaturesOrphanFiles.length > 0) {
    const orphanCount = plan.groupFeaturesOrphanFiles.length;
    const moreFiles = makeMoreNode('files', PROJECT_ID, orphanCount, polar(OUTER_RING_RADIUS, 0));
    nodes.push(moreFiles);
    links.push({ from: PROJECT_ID, to: moreFiles.id, weight: orphanCount, kind: 'primary' });
  }

  for (const file of drawnFiles) {
    const ownerId = primaryOwnerByFile.get(file.index);
    for (const feature of drawnFeatures) {
      if (feature.id === ownerId) {
        continue;
      }
      if ((file.namedTouches.get(feature.index) ?? 0) > 0) {
        links.push({
          from: feature.id,
          to: file.id,
          weight: fileWeightInFeature(file, feature.index),
          kind: 'secondary',
        });
      }
    }
  }

  return {
    nodes,
    links,
    folded: computeFolded(prepared, drawnFeatures.length, drawnFiles),
  };
}

function placeFocusRing(centerNode: WorkLayoutNode, ringSpecs: readonly FocusRingSpec[]): FocusPlacement {
  const nodes: WorkLayoutNode[] = [centerNode];
  const links: WorkLayoutLink[] = [];
  const total = ringSpecs.length;
  for (const [index, spec] of ringSpecs.entries()) {
    const angle = (index * 2 * Math.PI) / total;
    const node = spec.build(polar(FOCUS_RING_RADIUS, angle));
    nodes.push(node);
    links.push(spec.link(node));
  }
  return { nodes, links };
}

function renderFocusedFeature(
  prepared: PreparedSummary,
  feature: IndexedFeature,
  maxNodes: number,
): WorkLayout {
  const centerNode = makeFeatureNode(feature, ORIGIN, prepared.largestFileCount);
  const matchingFiles = prepared.files
    .filter((file) => (file.namedTouches.get(feature.index) ?? 0) > 0)
    .sort(compareFeatureFiles(feature.index));
  const limit = Math.min(MAX_FOCUS_NEIGHBOURS, maxNodes - 2);
  const shown = matchingFiles.slice(0, limit);
  const hiddenCount = matchingFiles.length - shown.length;

  const ringSpecs: FocusRingSpec[] = shown.map((file) => ({
    build: (pos) => makeFileNode(file, pos, feature.id),
    link: (node) => ({
      from: feature.id,
      to: node.id,
      weight: fileWeightInFeature(file, feature.index),
      kind: 'primary',
    }),
  }));
  if (hiddenCount > 0) {
    ringSpecs.push({
      build: (pos) => makeMoreNode('files', feature.id, hiddenCount, pos),
      link: (node) => ({ from: feature.id, to: node.id, weight: hiddenCount, kind: 'primary' }),
    });
  }

  const { nodes, links } = placeFocusRing(centerNode, ringSpecs);
  return {
    nodes,
    links,
    folded: computeFolded(prepared, 1, shown),
  };
}

function renderFocusedFile(prepared: PreparedSummary, file: IndexedFile, maxNodes: number): WorkLayout {
  const centerNode = makeFileNode(file, ORIGIN);
  const touchingFeatures: IndexedFeature[] = [];
  for (const [featureIndex] of file.namedTouches) {
    const feature = prepared.namedByIndex.get(featureIndex);
    if (feature !== undefined) {
      touchingFeatures.push(feature);
    }
  }
  touchingFeatures.sort((a, b) => {
    const aCommits = file.namedTouches.get(a.index) ?? 0;
    const bCommits = file.namedTouches.get(b.index) ?? 0;
    const byTouch = bCommits - aCommits;
    if (byTouch !== 0) {
      return byTouch;
    }
    return compareFeatureRank(a, b);
  });

  const seenPartners = new Set<number>([file.index]);
  const cochangeCandidates: { readonly partner: IndexedFile; readonly count: number }[] = [];
  for (const [partnerIndex, count] of file.data.with ?? []) {
    if (count < 2 || seenPartners.has(partnerIndex)) {
      continue;
    }
    const partner = prepared.files[partnerIndex];
    if (partner !== undefined) {
      seenPartners.add(partnerIndex);
      cochangeCandidates.push({ partner, count });
    }
  }
  cochangeCandidates.sort((a, b) => b.count - a.count || a.partner.index - b.partner.index);

  const maxNeighbours = Math.min(MAX_FOCUS_NEIGHBOURS, maxNodes - 2);
  let fileQuota = cochangeCandidates.length;
  let featureQuota = touchingFeatures.length;
  if (featureQuota + fileQuota > maxNeighbours) {
    fileQuota = Math.min(cochangeCandidates.length, Math.floor(maxNeighbours / 2));
    featureQuota = Math.min(touchingFeatures.length, maxNeighbours - fileQuota);
    const hasMoreFeatures = featureQuota < touchingFeatures.length;
    const hasMoreFiles = fileQuota < cochangeCandidates.length;
    if (hasMoreFeatures && hasMoreFiles && 1 + featureQuota + fileQuota + 2 > maxNodes) {
      if (featureQuota > 0) {
        featureQuota -= 1;
      } else if (fileQuota > 0) {
        fileQuota -= 1;
      }
    }
  }

  const shownFeatures = touchingFeatures.slice(0, featureQuota);
  const shownCochange = cochangeCandidates.slice(0, fileQuota);
  const hiddenFeatures = touchingFeatures.length - shownFeatures.length;
  const hiddenFiles = cochangeCandidates.length - shownCochange.length;

  const ringSpecs: FocusRingSpec[] = [];
  for (const feature of shownFeatures) {
    ringSpecs.push({
      build: (pos) => makeFeatureNode(feature, pos, prepared.largestFileCount, file.id),
      link: (node) => ({
        from: file.id,
        to: node.id,
        weight: fileWeightInFeature(file, feature.index),
        kind: 'primary',
      }),
    });
  }
  for (const { partner, count } of shownCochange) {
    ringSpecs.push({
      build: (pos) => makeFileNode(partner, pos, file.id),
      link: (node) => ({ from: file.id, to: node.id, weight: count, kind: 'cochange' }),
    });
  }
  if (hiddenFeatures > 0) {
    ringSpecs.push({
      build: (pos) => makeMoreNode('features', file.id, hiddenFeatures, pos),
      link: (node) => ({ from: file.id, to: node.id, weight: hiddenFeatures, kind: 'primary' }),
    });
  }
  if (hiddenFiles > 0) {
    ringSpecs.push({
      build: (pos) => makeMoreNode('files', file.id, hiddenFiles, pos),
      link: (node) => ({ from: file.id, to: node.id, weight: hiddenFiles, kind: 'primary' }),
    });
  }

  const { nodes, links } = placeFocusRing(centerNode, ringSpecs);
  const drawnFiles = [file, ...shownCochange.map((entry) => entry.partner)];
  return {
    nodes,
    links,
    folded: computeFolded(prepared, shownFeatures.length, drawnFiles),
  };
}

function renderFocusedFileGroup(
  prepared: PreparedSummary,
  groupId: string,
  label: string,
  groupFiles: readonly IndexedFile[],
  maxNodes: number,
): WorkLayout {
  const centerNode = makeGroupNode(groupId, label, groupFiles.length, 'files', ORIGIN);
  const limit = Math.min(MAX_FOCUS_NEIGHBOURS, maxNodes - 2);
  const shown = groupFiles.slice(0, limit);
  const hiddenCount = groupFiles.length - shown.length;

  const ringSpecs: FocusRingSpec[] = shown.map((file) => ({
    build: (pos) => makeFileNode(file, pos, groupId),
    link: (node) => ({
      from: groupId,
      to: node.id,
      weight: groupId === GROUP_UNSORTED_ID ? unsortedFileWeight(file) : file.totalCommits,
      kind: 'primary',
    }),
  }));
  if (hiddenCount > 0) {
    ringSpecs.push({
      build: (pos) => makeMoreNode('files', groupId, hiddenCount, pos),
      link: (node) => ({ from: groupId, to: node.id, weight: hiddenCount, kind: 'primary' }),
    });
  }

  const { nodes, links } = placeFocusRing(centerNode, ringSpecs);
  return {
    nodes,
    links,
    folded: computeFolded(prepared, 0, shown),
  };
}

function renderFocusedFeatureGroup(
  prepared: PreparedSummary,
  foldedFeatures: readonly IndexedFeature[],
  maxNodes: number,
): WorkLayout {
  const count = foldedFeatures.length;
  const centerNode = makeGroupNode(GROUP_FEATURES_ID, 'other features', count, 'features', ORIGIN);
  const limit = Math.min(MAX_FOCUS_NEIGHBOURS, maxNodes - 2);
  const shown = foldedFeatures.slice(0, limit);
  const hiddenCount = count - shown.length;

  const ringSpecs: FocusRingSpec[] = shown.map((feature) => ({
    build: (pos) => makeFeatureNode(feature, pos, prepared.largestFileCount, GROUP_FEATURES_ID),
    link: (node) => ({
      from: GROUP_FEATURES_ID,
      to: node.id,
      weight: feature.data.commits,
      kind: 'primary',
    }),
  }));
  if (hiddenCount > 0) {
    ringSpecs.push({
      build: (pos) => makeMoreNode('features', GROUP_FEATURES_ID, hiddenCount, pos),
      link: (node) => ({ from: GROUP_FEATURES_ID, to: node.id, weight: hiddenCount, kind: 'primary' }),
    });
  }

  const { nodes, links } = placeFocusRing(centerNode, ringSpecs);
  return {
    nodes,
    links,
    folded: computeFolded(prepared, shown.length, []),
  };
}

function resolveRestingGroups(
  prepared: PreparedSummary,
  maxNodes: number,
  filesPerFeature: number,
): OverviewPlan {
  let featureLimit = drawnLimit(prepared.rankedNamedFeatures);
  let fpf = Math.min(filesPerFeature, prepared.nonSharedFiles.length);
  let plan = computePlan(prepared, undefined, featureLimit, MAX_OPEN_CHILDREN, fpf);

  const minFeatures = leastFeatures(prepared.rankedNamedFeatures);
  while (plan.totalNodes > maxNodes && featureLimit > minFeatures) {
    featureLimit -= 1;
    plan = computePlan(prepared, undefined, featureLimit, MAX_OPEN_CHILDREN, fpf);
  }
  if (plan.totalNodes > maxNodes && fpf > 0) {
    fpf = Math.min(fpf, plan.maxRestingOwned);
    plan = computePlan(prepared, undefined, featureLimit, MAX_OPEN_CHILDREN, fpf);
    while (plan.totalNodes > maxNodes && fpf > 0) {
      fpf -= 1;
      plan = computePlan(prepared, undefined, featureLimit, MAX_OPEN_CHILDREN, fpf);
    }
  }
  if (plan.totalNodes > maxNodes && featureLimit > 0) {
    featureLimit = 0;
    plan = computePlan(prepared, undefined, featureLimit, MAX_OPEN_CHILDREN, fpf);
  }
  return plan;
}

/** Computes the deterministic radial layout of a summarized work graph. */
export function layoutWorkGraph(summary: WorkGraphSummary, options?: WorkLayoutOptions): WorkLayout {
  const maxNodes = resolveBound(options?.maxNodes, DEFAULT_MAX_NODES, MIN_MAX_NODES);
  const filesPerFeature = resolveBound(options?.filesPerFeature, DEFAULT_FILES_PER_FEATURE, 0);
  const prepared = prepareSummary(summary);
  const focusId = options?.focus;

  if (focusId !== undefined) {
    if (focusId === PROJECT_ID) {
      return renderOverviewOrOpen(prepared, undefined, maxNodes, filesPerFeature);
    }
    const focusedFeature = prepared.namedById.get(focusId);
    if (focusedFeature !== undefined) {
      return renderFocusedFeature(prepared, focusedFeature, maxNodes);
    }
    const focusedFile = prepared.fileById.get(focusId);
    if (focusedFile !== undefined) {
      return renderFocusedFile(prepared, focusedFile, maxNodes);
    }
    if (focusId === GROUP_SHARED_ID && prepared.sharedFiles.length > 0) {
      const sortedShared = [...prepared.sharedFiles].sort(compareSharedFiles);
      return renderFocusedFileGroup(prepared, GROUP_SHARED_ID, 'shared files', sortedShared, maxNodes);
    }
    if (focusId === GROUP_FEATURES_ID || focusId === GROUP_UNSORTED_ID) {
      const resting = resolveRestingGroups(prepared, maxNodes, filesPerFeature);
      if (focusId === GROUP_FEATURES_ID && resting.hasGroupFeatures) {
        return renderFocusedFeatureGroup(prepared, resting.foldedFeatures, maxNodes);
      }
      if (focusId === GROUP_UNSORTED_ID && resting.hasGroupUnsorted) {
        const sortedUnsorted = [...resting.unsortedGroupFiles].sort(compareUnsortedFiles);
        return renderFocusedFileGroup(prepared, GROUP_UNSORTED_ID, 'unsorted', sortedUnsorted, maxNodes);
      }
    }
    return renderOverviewOrOpen(prepared, undefined, maxNodes, filesPerFeature);
  }

  return renderOverviewOrOpen(prepared, options?.open, maxNodes, filesPerFeature);
}

/** Where a label goes so that it reads left to right: turned over by half a turn, and anchored at its other end. */
export interface WorkLabelPlacement {
  readonly rotateDegrees: number;
  readonly anchor: 'start' | 'end';
}

/**
 * The extra turn of a label that runs outwards along `angleRadians` (0 is to the right, angles grow clockwise on the
 * screen). On the left half of the circle the text would be upside down, so it is turned by 180 degrees and ends at the
 * node instead of starting there. Exactly 90 and 270 degrees are not turned.
 */
export function labelPlacement(angleRadians: number): WorkLabelPlacement {
  const turned = Math.cos(angleRadians) < -1e-12;
  return turned ? { rotateDegrees: 180, anchor: 'end' } : { rotateDegrees: 0, anchor: 'start' };
}

/** The stretch of the outer ring that belongs to one feature, in radians. */
export interface WorkFileArc {
  readonly id: string;
  readonly start: number;
  readonly end: number;
}

/**
 * One arc of the full circle per feature, in the order given, whose length follows the feature's number of files. No
 * arc is shorter than `minRadians` (when the circle has room for that) and `gapRadians` separates neighbours. The
 * first arc starts half a gap after angle 0. When the minimums and gaps need more than a circle, every arc is shrunk
 * by the same factor so that they still fit.
 */
export function fileArcs(
  features: readonly { readonly id: string; readonly files: number }[],
  gapRadians: number,
  minRadians: number,
): readonly WorkFileArc[] {
  const count = features.length;
  if (count === 0) {
    return [];
  }
  const full = Math.PI * 2;
  const gap = Math.max(0, Math.min(gapRadians, full / count / 2));
  const room = full - gap * count;
  const floor = Math.max(0, minRadians);
  const weights = features.map((feature) => Math.max(0, feature.files));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  // Every arc has its minimum; what is left over is shared out by the number of files.
  const spare = Math.max(0, room - floor * count);
  const lengths = weights.map((weight) => floor + (total === 0 ? spare / count : (spare * weight) / total));
  const used = lengths.reduce((sum, length) => sum + length, 0);
  const scale = used > room && used > 0 ? room / used : 1;
  const arcs: WorkFileArc[] = [];
  let at = gap / 2;
  for (const [index, feature] of features.entries()) {
    const length = (lengths[index] ?? 0) * scale;
    arcs.push({ id: feature.id, start: at, end: at + length });
    at += length + gap;
  }
  return arcs;
}
