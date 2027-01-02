// Hybrid scoring engine:
// 1. Resolves ground-truth defect cards against the extracted commit tree.
// 2. Runs a deterministic file + line-window + root-cause concept rubric pre-matcher.
// 3. Reconciles optional structured LLM-as-judge verdicts (and human CSV overrides).
// 4. Aggregates recall, severity-weighted recall, precision, F1, clean-PR false-alarm rate, board dedup and USD efficiency.

import fs from 'node:fs';
import path from 'node:path';
import { SEVERITY_WEIGHT } from './scenarios.mjs';

export function normalizePath(filePath) {
  return String(filePath ?? '')
    .trim()
    .replaceAll('\\', '/')
    .replace(/^\.\//, '');
}

/** Resolves each defect card's anchor snippet to its exact 1-based line number in the extracted commit tree. */
export function resolveScenarioDefects(dir, scenario) {
  return scenario.defects.map((defect) => {
    for (const relFile of defect.files) {
      const full = path.join(dir, relFile);
      if (!fs.existsSync(full)) continue;
      const text = fs.readFileSync(full, 'utf8');
      const idx = text.indexOf(defect.anchor);
      if (idx >= 0) {
        const line = text.slice(0, idx).split('\n').length;
        return { ...defect, anchorFile: relFile, line };
      }
    }
    throw new Error(
      `Scenario "${scenario.id}" defect "${defect.id}": anchor "${defect.anchor}" not found in ${defect.files.join(', ')}.`,
    );
  });
}

function countMatchedGroups(haystackLower, conceptGroups) {
  if (!Array.isArray(conceptGroups) || conceptGroups.length === 0) return 0;
  return conceptGroups.filter((group) =>
    group.some((token) => haystackLower.includes(String(token).toLowerCase())),
  ).length;
}

/**
 * Deterministic Stage-1 rubric scorer.
 * Assigns each ground-truth defect at most once; extra findings naming an already-matched defect become `duplicate_output`.
 */
export function scoreFindingsDeterministically(findings, resolvedDefects) {
  const list = Array.isArray(findings) ? findings : [];
  const candidates = list.map((finding, index) => {
    const file = normalizePath(finding.path);
    const line = Number(finding.line) || 0;
    const bodyLower = String(finding.body ?? '').toLowerCase();

    let best = null;
    for (const defect of resolvedDefects) {
      const inFile = defect.files.includes(file);
      const totalGroups = defect.conceptGroups?.length ?? 0;
      const matchedGroups = countMatchedGroups(bodyLower, defect.conceptGroups);
      const allConcepts = totalGroups > 0 && matchedGroups === totalGroups;
      const distance = defect.anchorFile === file && line > 0 ? Math.abs(defect.line - line) : Number.POSITIVE_INFINITY;
      const near = distance <= (defect.window ?? 25);

      // High-confidence deterministic hit requires either:
      // - file match + every root-cause concept group present, OR
      // - file match + within line window + at least one root-cause concept group.
      const hit = inFile && (allConcepts || (near && matchedGroups >= 1));
      const candidate = (inFile && (near || matchedGroups >= 1)) || allConcepts;
      if (!hit && !candidate) continue;

      const rank = (hit ? 1000 : 100) + matchedGroups * 20;
      if (!best || rank > best.rank || (rank === best.rank && distance < best.distance)) {
        best = { defectId: defect.id, hit, candidate, matchedGroups, totalGroups, distance, rank };
      }
    }
    return { index, finding, file, line, best };
  });

  // Claim each defect ID once: stronger concept coverage wins, and ties preserve the reviewer's presentation order
  // so the first finding is `matched_defect` and any later repeat is `duplicate_output`.
  const claimed = new Set();
  const assignment = new Map();
  const hitOrder = [...candidates]
    .filter((c) => c.best?.hit)
    .sort((a, b) => b.best.rank - a.best.rank || a.index - b.index);

  for (const item of hitOrder) {
    const id = item.best.defectId;
    if (!claimed.has(id)) {
      claimed.add(id);
      assignment.set(item.index, { verdict: 'matched_defect', defectId: id, source: 'deterministic' });
    } else {
      assignment.set(item.index, { verdict: 'duplicate_output', defectId: id, source: 'deterministic' });
    }
  }

  return candidates.map((item) => {
    const assigned = assignment.get(item.index);
    const base = {
      index: item.index,
      path: item.file,
      line: item.line,
      severity: String(item.finding.severity ?? 'medium').toLowerCase(),
      found_by: Array.isArray(item.finding.found_by)
        ? item.finding.found_by.join('+')
        : String(item.finding.found_by ?? ''),
      status: String(item.finding.status ?? 'confirmed'),
      body: String(item.finding.body ?? ''),
      deterministicBug: item.best?.hit ? item.best.defectId : '',
      candidateBug: item.best?.candidate ? item.best.defectId : '',
    };
    if (assigned) {
      return {
        ...base,
        verdict: assigned.verdict,
        bug: assigned.verdict === 'matched_defect' ? assigned.defectId : '',
        duplicateOf: assigned.verdict === 'duplicate_output' ? assigned.defectId : '',
        scoreSource: 'deterministic',
        reason: `Matched rubric for ${assigned.defectId} (${item.best.matchedGroups}/${item.best.totalGroups} concept groups).`,
      };
    }
    return {
      ...base,
      verdict: 'unjudged',
      bug: '',
      duplicateOf: '',
      scoreSource: 'pending_judge',
      reason: item.best?.candidate
        ? `Partial overlap with ${item.best.defectId}; requires judge or human check.`
        : 'Outside ground-truth defect cards; requires judge or human check.',
    };
  });
}

const VALID_VERDICTS = new Set(['matched_defect', 'bonus_true_defect', 'false_alarm', 'duplicate_output']);

/**
 * Reconciles structured LLM-as-judge judgments with deterministic pre-matches.
 * Enforces invariant: each ground-truth `defect_id` can be awarded `matched_defect` at most once per run.
 */
export function applyJudgments(deterministicItems, judgments, resolvedDefects) {
  if (!Array.isArray(judgments) || judgments.length === 0) return deterministicItems;
  const validIds = new Set(resolvedDefects.map((d) => d.id));
  const byIndex = new Map(
    judgments
      .filter((j) => typeof j === 'object' && j !== null && Number.isInteger(Number(j.index)))
      .map((j) => [Number(j.index), j]),
  );

  // A finding the judge left alone keeps its award, so its defect is taken before any judgment is applied.
  const judgmentOf = (item) => {
    const j = byIndex.get(item.index);
    return j && VALID_VERDICTS.has(j.verdict) ? j : undefined;
  };
  const claimed = new Set(
    deterministicItems.filter((i) => !judgmentOf(i) && i.verdict === 'matched_defect').map((i) => i.bug),
  );
  return deterministicItems.map((item) => {
    const j = judgmentOf(item);
    if (!j) return item;

    let verdict = j.verdict;
    let defectId = typeof j.defect_id === 'string' ? j.defect_id.trim() : '';
    if (verdict === 'matched_defect') {
      if (!validIds.has(defectId)) {
        // Judge hallucinated an unknown defect id: keep deterministic verdict if it had one, else false_alarm.
        defectId = item.deterministicBug;
        if (!defectId) verdict = 'false_alarm';
      }
    }
    if (verdict === 'matched_defect') {
      if (claimed.has(defectId)) verdict = 'duplicate_output';
      else claimed.add(defectId);
    }

    return {
      ...item,
      verdict,
      bug: verdict === 'matched_defect' ? defectId : '',
      duplicateOf: verdict === 'duplicate_output' ? defectId : '',
      scoreSource: 'llm_judge',
      reason: typeof j.reason === 'string' && j.reason.trim() !== '' ? j.reason.trim() : item.reason,
    };
  });
}

/**
 * Applies the `human_override` cells of `adjudicate.csv` to one run. A person's award wins over a scored one, and each
 * defect is still awarded at most once. An unknown value throws, so that a typo is not silently erased.
 */
export function applyOverrides(findings, overrideOf, validIds) {
  const plain = ['bonus_true_defect', 'false_alarm', 'duplicate_output'];
  const claimed = new Set();
  const overridden = findings.map((f) => {
    const ov = overrideOf(f);
    if (!ov) return f;
    const marked = { ...f, humanOverride: ov, scoreSource: 'human_override', duplicateOf: '' };
    if (plain.includes(ov)) return { ...marked, verdict: ov, bug: '' };
    if (!validIds.has(ov)) {
      throw new Error(`Unknown human_override "${ov}". Use one of: ${[...validIds, ...plain].join(', ')}.`);
    }
    if (claimed.has(ov)) return { ...marked, verdict: 'duplicate_output', bug: '', duplicateOf: ov };
    claimed.add(ov);
    return { ...marked, verdict: 'matched_defect', bug: ov };
  });
  return overridden.map((f) => {
    if (overrideOf(f) || f.verdict !== 'matched_defect') return f;
    if (!claimed.has(f.bug)) {
      claimed.add(f.bug);
      return f;
    }
    return { ...f, verdict: 'duplicate_output', bug: '', duplicateOf: f.bug };
  });
}

/** Computes precision, recall, severity-weighted recall, F1 and false-alarm counts for a single run. */
export function computeRunMetrics(evaluatedFindings, resolvedDefects, expectedClean = false) {
  const foundIds = [...new Set(evaluatedFindings.map((f) => f.bug).filter(Boolean))].sort();
  const totalDefects = resolvedDefects.length;
  const totalWeight = resolvedDefects.reduce((sum, d) => sum + (SEVERITY_WEIGHT[d.severity] ?? 1), 0);
  const foundWeight = resolvedDefects
    .filter((d) => foundIds.includes(d.id))
    .reduce((sum, d) => sum + (SEVERITY_WEIGHT[d.severity] ?? 1), 0);

  const bonusTrue = evaluatedFindings.filter((f) => f.verdict === 'bonus_true_defect').length;
  const falseAlarms = evaluatedFindings.filter((f) => f.verdict === 'false_alarm').length;
  const duplicates = evaluatedFindings.filter((f) => f.verdict === 'duplicate_output').length;
  const unjudged = evaluatedFindings.filter((f) => f.verdict === 'unjudged').length;

  const trueFindings = foundIds.length + bonusTrue;
  const judgedCount = trueFindings + falseAlarms + duplicates;

  const recall = totalDefects > 0 ? foundIds.length / totalDefects : null;
  const weightedRecall = totalWeight > 0 ? foundWeight / totalWeight : null;
  // An unjudged finding may be true or false, so no precision is claimed while one is left.
  const precision =
    unjudged > 0
      ? null
      : judgedCount > 0
        ? trueFindings / judgedCount
        : evaluatedFindings.length === 0 && expectedClean
          ? 1
          : null;
  const f1 =
    unjudged > 0
      ? null
      : recall !== null && precision !== null && recall + precision > 0
        ? (2 * recall * precision) / (recall + precision)
        : recall === 0 || precision === 0
          ? 0
          : null;

  return {
    found: foundIds,
    foundCount: foundIds.length,
    totalDefects,
    foundWeight,
    totalWeight,
    bonusTrue,
    trueFindings,
    falseAlarms,
    duplicates,
    unjudged,
    totalReported: evaluatedFindings.length,
    recall,
    weightedRecall,
    precision,
    f1,
  };
}

const pct = (value) => (typeof value === 'number' ? `${(value * 100).toFixed(1)}%` : 'n/a');
const num = (value, digits = 2) => (typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : 'n/a');

/** Aggregates all runs by arm and scenario into decision-grade tables and renders a Markdown report. */
export function summarizeBenchmark(results, scenarios) {
  const arms = [...new Set(results.map((r) => r.arm))];
  const totalCorpusDefects = scenarios.reduce((sum, s) => sum + s.defects.length, 0);
  const totalCorpusWeight = scenarios.reduce(
    (sum, s) => sum + s.defects.reduce((w, d) => w + (SEVERITY_WEIGHT[d.severity] ?? 1), 0),
    0,
  );

  const armSummaries = arms.map((arm) => {
    const runs = results.filter((r) => r.arm === arm);
    const okRuns = runs.filter((r) => r.ok);
    const defectiveRuns = okRuns.filter((r) => !r.expectedClean);
    const cleanRuns = okRuns.filter((r) => r.expectedClean);

    const foundDefects = defectiveRuns.reduce((s, r) => s + r.metrics.foundCount, 0);
    const possibleDefects = defectiveRuns.reduce((s, r) => s + r.metrics.totalDefects, 0);
    const foundWeight = defectiveRuns.reduce((s, r) => s + r.metrics.foundWeight, 0);
    const possibleWeight = defectiveRuns.reduce((s, r) => s + r.metrics.totalWeight, 0);

    const trueFindings = okRuns.reduce((s, r) => s + r.metrics.trueFindings, 0);
    const falseAlarms = okRuns.reduce((s, r) => s + r.metrics.falseAlarms, 0);
    const duplicates = okRuns.reduce((s, r) => s + r.metrics.duplicates, 0);
    const bonusTrue = okRuns.reduce((s, r) => s + r.metrics.bonusTrue, 0);
    const cleanFalseAlarms = cleanRuns.reduce((s, r) => s + r.metrics.falseAlarms, 0);

    const recall = possibleDefects > 0 ? foundDefects / possibleDefects : null;
    const weightedRecall = possibleWeight > 0 ? foundWeight / possibleWeight : null;
    const unjudged = okRuns.reduce((s, r) => s + (r.metrics.unjudged ?? 0), 0);
    const judgeFailures = okRuns.filter((r) => r.judgeOk === false).length;
    const cleanUnjudged = cleanRuns.some((r) => r.metrics.unjudged > 0);
    const judged = trueFindings + falseAlarms + duplicates;
    const precision =
      unjudged > 0 ? null : judged > 0 ? trueFindings / judged : cleanRuns.length > 0 ? 1 : null;
    const f1 =
      unjudged > 0
        ? null
        : recall !== null && precision !== null && recall + precision > 0
        ? (2 * recall * precision) / (recall + precision)
        : recall === 0 || precision === 0
          ? 0
          : null;

    const allPriced = okRuns.length > 0 && okRuns.every((r) => typeof r.cost === 'number');
    const totalKnownCost = okRuns.reduce((s, r) => s + (typeof r.cost === 'number' ? r.cost : r.reportedCost), 0);
    const meanCost = allPriced ? totalKnownCost / okRuns.length : null;
    const costPerTrueDefect = allPriced && trueFindings > 0 ? totalKnownCost / trueFindings : null;
    const meanSeconds =
      okRuns.length > 0 ? okRuns.reduce((s, r) => s + r.seconds, 0) / okRuns.length : null;

    const rawBoardCount = okRuns.reduce((s, r) => s + (r.boardStats?.rawNotes ?? 0), 0);
    const dupRejected = okRuns.reduce((s, r) => s + (r.boardStats?.rejectedDuplicate ?? 0), 0);
    const wrongRejected = okRuns.reduce((s, r) => s + (r.boardStats?.rejectedWrongOrSpeculative ?? 0), 0);

    const uniqueFoundSet = new Set(okRuns.flatMap((r) => r.metrics.found));

    return {
      arm,
      runs: runs.length,
      okRuns: okRuns.length,
      foundDefects,
      possibleDefects,
      uniqueDefectsFound: [...uniqueFoundSet].sort(),
      recall,
      weightedRecall,
      bonusTrue,
      falseAlarms,
      cleanFalseAlarmsMean: cleanRuns.length > 0 && !cleanUnjudged ? cleanFalseAlarms / cleanRuns.length : null,
      unjudged,
      judgeFailures,
      precision,
      f1,
      meanCost,
      reportedCostSum: totalKnownCost,
      allPriced,
      costPerTrueDefect,
      meanSeconds,
      rawBoardCount,
      dupRejected,
      wrongRejected,
    };
  });

  const lines = [
    '# Indaba Pull-Request Review Benchmark Report',
    '',
    `- **Scenarios evaluated**: ${scenarios.length} (${totalCorpusDefects} historical ground-truth defects, severity weight ${totalCorpusWeight}, plus ${scenarios.filter((s) => s.expectedClean).length} PR without a known prior fix)`,
    `- **Total runs**: ${results.length}`,
    '',
    '## Overall Comparison by Topology Arm',
    '',
    '| Arm | Runs (ok) | Ground-Truth Recall | Weighted Recall | Precision | F1 | Clean-PR False Alarms / run | Bonus True | Unjudged | Judge failures | Mean Cost (USD) | USD / True Defect | Mean Time (s) |',
    '| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...armSummaries.map(
      (a) =>
        `| \`${a.arm}\` | ${a.okRuns}/${a.runs} | ${pct(a.recall)} (${a.foundDefects}/${a.possibleDefects}) | ${pct(a.weightedRecall)} | ${pct(a.precision)} | ${pct(a.f1)} | ${a.cleanFalseAlarmsMean === null ? 'n/a' : num(a.cleanFalseAlarmsMean, 2)} | ${a.bonusTrue} | ${a.unjudged} | ${a.judgeFailures} | ${a.meanCost === null ? `unknown (>=${num(a.reportedCostSum)})` : `$${num(a.meanCost, 2)}`} | ${a.costPerTrueDefect === null ? 'unknown' : `$${num(a.costPerTrueDefect, 2)}`} | ${num(a.meanSeconds, 0)} |`,
    ),
    '',
    '## Defect Discovery Matrix (Across Runs)',
    '',
    `| Defect | Scenario | Severity | ${arms.map((a) => `\`${a}\``).join(' | ')} |`,
    `| :--- | :--- | :--- | ${arms.map(() => '---:').join(' | ')} |`,
  ];

  for (const scenario of scenarios) {
    for (const defect of scenario.defects) {
      const cells = arms.map((arm) => {
        const armRuns = results.filter((r) => r.arm === arm && r.scenario === scenario.id && r.ok);
        if (armRuns.length === 0) return '-';
        const hits = armRuns.filter((r) => r.metrics.found.includes(defect.id)).length;
        return `${hits}/${armRuns.length}`;
      });
      lines.push(`| \`${defect.id}\` | \`${scenario.id}\` | ${defect.severity} | ${cells.join(' | ')} |`);
    }
  }

  const multiAgent = armSummaries.filter((a) => a.rawBoardCount > 0);
  if (multiAgent.length > 0) {
    lines.push(
      '',
      '## Verifier Filtering and Board Deduplication',
      '',
      '| Arm | Raw Board Notes | Duplicate Notes Merged | Wrong/Speculative Refuted |',
      '| :--- | ---: | ---: | ---: |',
      ...multiAgent.map(
        (a) => `| \`${a.arm}\` | ${a.rawBoardCount} | ${a.dupRejected} | ${a.wrongRejected} |`,
      ),
    );
  }

  return { armSummaries, markdown: `${lines.join('\n')}\n` };
}

/** Formats `adjudicate.csv` with deterministic pre-match, judge verdict, reason, and `human_override` column. */
export function buildAdjudicateCsv(results) {
  const esc = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const header = [
    'scenario',
    'arm',
    'run',
    'index',
    'deterministic_bug',
    'verdict',
    'matched_bug',
    'severity',
    'found_by',
    'path',
    'line',
    'score_source',
    'reason',
    'body',
    'human_override',
  ].join(',');

  const rows = results.flatMap((r) =>
    (r.findings ?? []).map((f) =>
      [
        r.scenario,
        r.arm,
        r.index,
        f.index,
        f.deterministicBug,
        f.verdict,
        f.bug,
        f.severity,
        f.found_by,
        f.path,
        f.line,
        f.scoreSource,
        f.reason,
        f.body,
        f.humanOverride ?? '',
      ]
        .map(esc)
        .join(','),
    ),
  );
  return [header, ...rows].join('\n');
}

/** Minimal RFC-4180 CSV parser so `--rescore` can apply human overrides from `adjudicate.csv`. */
export function parseCsvRows(csvText) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && csvText[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  if (rows.length < 2) return [];
  const headers = rows[0];
  return rows.slice(1).map((values) => Object.fromEntries(headers.map((h, idx) => [h, values[idx] ?? ''])));
}
