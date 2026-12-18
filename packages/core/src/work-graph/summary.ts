import type {
  WorkGraphSummary,
  WorkRuleName,
  WorkSummaryFeature,
  WorkSummaryFile,
} from '../web-contract/graph.js';
import { memberHolds, WORK_UNSORTED, type WorkGraph, type WorkMember } from './model.js';

const MAX_WITH_PARTNERS = 5;
const MIN_WITH_COUNT = 2;
const MAX_UNSORTED_COMMITS = 200;

/** Builds the wire summary of a work graph while preserving feature and file order. */
export function summarizeWorkGraph(graph: WorkGraph): WorkGraphSummary {
  const timeByCommit = new Map<string, number>();
  for (const commit of graph.commits) {
    timeByCommit.set(commit.id, commit.time);
  }

  const featuresByCommit = new Map<string, (readonly [number, WorkMember])[]>();
  const featureDrafts = graph.features.map((feature, featureIndex) => {
    const rules: Partial<Record<WorkRuleName, number>> = {};
    const seenCommits = new Set<string>();
    let firstTime = Number.POSITIVE_INFINITY;
    let lastTime = Number.NEGATIVE_INFINITY;
    for (const member of feature.commits) {
      rules[member.rule] = (rules[member.rule] ?? 0) + 1;
      const time = timeByCommit.get(member.id);
      if (time !== undefined) {
        if (time < firstTime) {
          firstTime = time;
        }
        if (time > lastTime) {
          lastTime = time;
        }
      }
      if (!seenCommits.has(member.id)) {
        seenCommits.add(member.id);
        const owners = featuresByCommit.get(member.id);
        if (owners !== undefined) {
          owners.push([featureIndex, member]);
        } else {
          featuresByCommit.set(member.id, [[featureIndex, member]]);
        }
      }
    }
    const hasTime = Number.isFinite(firstTime);
    return {
      name: feature.name,
      commits: feature.commits.length,
      fileCount: 0,
      firstTime: hasTime ? firstTime : 0,
      lastTime: hasTime ? lastTime : 0,
      rules,
    };
  });

  const fileIndexByPath = new Map<string, number>();
  for (const [index, file] of graph.files.entries()) {
    fileIndexByPath.set(file.path, index);
  }

  const partnerMaps = graph.files.map(() => new Map<number, number>());
  for (const pair of graph.pairs) {
    if (pair.count < MIN_WITH_COUNT) {
      continue;
    }
    const aIndex = fileIndexByPath.get(pair.a);
    const bIndex = fileIndexByPath.get(pair.b);
    if (aIndex === undefined || bIndex === undefined || aIndex === bIndex) {
      continue;
    }
    const aPartners = partnerMaps[aIndex];
    const bPartners = partnerMaps[bIndex];
    if (aPartners !== undefined) {
      aPartners.set(bIndex, (aPartners.get(bIndex) ?? 0) + pair.count);
    }
    if (bPartners !== undefined) {
      bPartners.set(aIndex, (bPartners.get(aIndex) ?? 0) + pair.count);
    }
  }

  const files: WorkSummaryFile[] = graph.files.map((file, fileIndex) => {
    const touchCounts = new Map<number, number>();
    const seenFileCommits = new Set<string>();
    for (const commitId of file.commits) {
      if (seenFileCommits.has(commitId)) {
        continue;
      }
      seenFileCommits.add(commitId);
      const owners = featuresByCommit.get(commitId);
      if (owners === undefined) {
        continue;
      }
      for (const [owner, member] of owners) {
        if (memberHolds(member, file)) {
          touchCounts.set(owner, (touchCounts.get(owner) ?? 0) + 1);
        }
      }
    }

    const touches = [...touchCounts.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([feature, commits]): readonly [number, number] => [feature, commits]);
    for (const [owner] of touches) {
      const draft = featureDrafts[owner];
      if (draft !== undefined) {
        draft.fileCount += 1;
      }
    }

    const partners = [...(partnerMaps[fileIndex]?.entries() ?? [])]
      .filter(([, count]) => count >= MIN_WITH_COUNT)
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, MAX_WITH_PARTNERS)
      .map(([partner, count]): readonly [number, number] => [partner, count]);

    return {
      path: file.path,
      ...(file.earlier.length > 0 ? { earlier: [...file.earlier] } : {}),
      touches,
      ...(partners.length > 0 ? { with: partners } : {}),
    };
  });

  const features: WorkSummaryFeature[] = featureDrafts.map((draft) => ({
    name: draft.name,
    commits: draft.commits,
    fileCount: draft.fileCount,
    firstTime: draft.firstTime,
    lastTime: draft.lastTime,
    rules: draft.rules,
  }));

  const unsorted = new Set(
    graph.features.find((feature) => feature.name === WORK_UNSORTED)?.commits.map((member) => member.id),
  );
  // The history is newest first.
  const unsortedCommits = graph.commits
    .filter((commit) => unsorted.has(commit.id))
    .slice(0, MAX_UNSORTED_COMMITS)
    .map(({ id, time, subject }) => ({ id, time, subject }));

  return {
    version: graph.version,
    project: graph.project,
    head: graph.head,
    shallow: graph.shallow,
    stoppedAt: graph.stoppedAt,
    commitCount: graph.commits.length,
    largeCommits: graph.largeCommits,
    features,
    files,
    grouping: graph.grouping,
    unsortedCommits,
  };
}
