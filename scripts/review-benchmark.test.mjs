import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fates, inIsolation, score } from '../examples/review-benchmark/bench.mjs';
import {
  partitionFilesIntoShards,
  resolveScenarios,
  SCENARIOS,
  SHARD_IDS,
} from '../examples/review-benchmark/scenarios.mjs';
import {
  applyJudgments,
  applyOverrides,
  buildAdjudicateCsv,
  computeRunMetrics,
  parseCsvRows,
  resolveScenarioDefects,
  scoreFindingsDeterministically,
  summarizeBenchmark,
} from '../examples/review-benchmark/scoring.mjs';
import { parseReply, readBoardNotes, readRunArtifacts } from '../examples/review-benchmark/traces.mjs';
import {
  ALL_ARMS,
  buildArmWorkflow,
  buildJudgeWorkflow,
  CONTROL_ARMS,
  resolveJunieBinary,
} from '../examples/review-benchmark/workflows.mjs';

function makeTempDir() {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'indaba-review-bench-test-')));
}

function cleanup(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

test('scenarios: corpus covers four historical defective PRs (14 atomic defects), one unseeded PR, and mechanical sharding', () => {
  assert.equal(SCENARIOS.length, 5);
  const defective = SCENARIOS.filter((s) => !s.expectedClean);
  const clean = SCENARIOS.filter((s) => s.expectedClean);
  assert.equal(defective.length, 4);
  assert.equal(clean.length, 1);
  assert.equal(clean[0].id, 'clean-reply-check');
  assert.equal(clean[0].defects.length, 0);
  assert.ok(clean[0].traps.length >= 2);

  const allDefects = SCENARIOS.flatMap((s) => s.defects);
  assert.equal(allDefects.length, 14);
  assert.equal(new Set(allDefects.map((d) => d.id)).size, 14);

  const shards = partitionFilesIntoShards(
    [
      { file: 'a.ts', bytes: 500 },
      { file: 'b.ts', bytes: 400 },
      { file: 'c.ts', bytes: 300 },
      { file: 'd.ts', bytes: 250 },
    ],
    SHARD_IDS,
  );
  assert.equal(shards.length, 3);
  assert.deepEqual(shards.map((s) => s.files), [['a.ts'], ['b.ts'], ['c.ts', 'd.ts']]);

  assert.equal(resolveScenarios('all')?.length, 5);
  assert.deepEqual(
    resolveScenarios('quick')?.map((s) => s.id),
    ['host-containment', 'clean-reply-check'],
  );
  assert.deepEqual(
    resolveScenarios('host-containment, host-containment, run-inputs')?.map((s) => s.id),
    ['host-containment', 'run-inputs'],
  );
  assert.equal(resolveScenarios('unknown-scenario'), undefined);
  assert.equal(resolveScenarios(''), undefined);
});

test('workflows: resolves native Junie executable safely, adds reply_is_json, and leaks zero defect-specific hints', () => {
  const dir = makeTempDir();
  try {
    const junieShare = path.join(dir, '.local', 'share', 'junie');
    const binDir = path.join(junieShare, 'versions', '4327.12', 'junie');
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(path.join(junieShare, 'current'), '4327.12\n');
    const exePath = path.join(binDir, 'junie.exe');
    fs.writeFileSync(exePath, 'stub');

    assert.equal(resolveJunieBinary('', dir, 'win32'), exePath);
    assert.equal(resolveJunieBinary('custom-junie', dir, 'win32'), 'custom-junie');

    fs.writeFileSync(path.join(junieShare, 'current'), '../evil\n');
    assert.equal(resolveJunieBinary('', dir, 'win32'), 'junie');
  } finally {
    cleanup(dir);
  }

  // Regression guard against prompt leakage: no generated reviewer workflow may mention scenario-specific identifiers.
  const bannedHints =
    /gitignore|withConfinedTemp|HELD_MAX|StepOutput|modelsDiffer|StepPanel|InputsForm|RunPanel|prototype|asymmetric|chunk boundaries/i;

  for (const scenario of SCENARIOS) {
    for (const arm of [...ALL_ARMS, ...CONTROL_ARMS]) {
      const yaml = buildArmWorkflow(arm, scenario, {
        secondaryVendor: 'junie',
        junieBin: 'junie',
        junieModel: 'gpt-6.1-terra',
        claudeModel: 'sonnet',
      });
      assert.match(yaml, /type: "reply_is_json"/);
      assert.doesNotMatch(yaml, bannedHints, `${scenario.id}/${arm} leaked a defect hint`);
      if (['mixed', 'debate', 'sharded'].includes(arm)) {
        assert.match(yaml, /"--acp=true"/);
        assert.match(yaml, /model: "gpt-6.1-terra"/);
      }
      if (arm === 'sharded-claude') {
        assert.doesNotMatch(yaml, /acp|gpt-6/);
        const sharded = buildArmWorkflow('sharded', scenario, { junieBin: 'junie' });
        assert.equal(yaml.slice(yaml.indexOf('steps:')), sharded.slice(sharded.indexOf('steps:')));
      }
      if (arm === 'debate') {
        assert.match(yaml, /consensus_with: \["partner"\]/);
        assert.match(yaml, /arbiter: "proceed"/);
      }
    }
  }

  const judgeYaml = buildJudgeWorkflow('claude', { claudeModel: 'sonnet' });
  assert.match(judgeYaml, /keys: \["judgments"\]/);
});

test('traces: reads native .indaba/replies/, call costs, board notes and debate convergence without ~/.claude', () => {
  const dir = makeTempDir();
  const traceId = 'abcdef0123456789abcdef0123456789';
  try {
    const tracesDir = path.join(dir, '.indaba', 'traces');
    const repliesDir = path.join(dir, '.indaba', 'replies', traceId);
    fs.mkdirSync(tracesDir, { recursive: true });
    fs.mkdirSync(repliesDir, { recursive: true });

    const replyObj = {
      findings: [{ path: 'packages/runners/src/env.ts', line: 155, severity: 'high', body: 'Missing .git barrier.' }],
      rejected: [{ path: 'packages/runners/src/env.ts', line: 155, reason: 'duplicate', why: 'Same finding.' }],
    };
    fs.writeFileSync(path.join(repliesDir, 'verify.1.json'), JSON.stringify(replyObj));

    const spans = [
      {
        trace_id: traceId,
        span_id: 'call1',
        parent_span_id: 'step_debate',
        name: 'invoke_agent claude-code',
        status: 'ok',
        attributes: {
          'gen_ai.operation.name': 'invoke_agent',
          'indaba.runner': 'claude-code',
          'gen_ai.response.model': 'claude-sonnet-5-6',
          'indaba.cost.usd': 0.42,
        },
      },
      {
        trace_id: traceId,
        span_id: 'call2',
        parent_span_id: 'step_debate',
        name: 'invoke_agent acp',
        status: 'ok',
        attributes: {
          'gen_ai.operation.name': 'invoke_agent',
          'indaba.runner': 'acp',
          'gen_ai.request.model': 'gpt-6.1-terra',
          'indaba.cost.usd': 0.18,
        },
      },
      {
        trace_id: traceId,
        span_id: 'step_debate',
        parent_span_id: 'root',
        name: 'step debate',
        status: 'ok',
        attributes: { 'indaba.step.id': 'debate', 'indaba.step.attempt': 1 },
      },
      {
        trace_id: traceId,
        span_id: 'call3',
        parent_span_id: 'step_verify',
        name: 'invoke_agent claude-code',
        status: 'ok',
        attributes: {
          'gen_ai.operation.name': 'invoke_agent',
          'indaba.runner': 'claude-code',
          'indaba.cost.usd': 0.25,
        },
      },
      {
        trace_id: traceId,
        span_id: 'step_verify',
        parent_span_id: 'root',
        name: 'step verify',
        status: 'ok',
        attributes: {
          'indaba.step.id': 'verify',
          'indaba.step.attempt': 2,
          'indaba.reply.path': `.indaba/replies/${traceId}/verify.1.json`,
        },
      },
      {
        trace_id: traceId,
        span_id: 'root',
        parent_span_id: null,
        name: 'indaba.task bench-debate',
        duration_ms: 45000,
        status: 'ok',
        attributes: { 'indaba.workflow.status': 'COMPLETED' },
      },
    ];
    fs.writeFileSync(
      path.join(tracesDir, `${traceId}.jsonl`),
      `${spans.map((s) => JSON.stringify(s)).join('\n')}\n`,
    );

    const board = [
      { type: 'post', kind: 'critique', step_id: 'debate', round: 1, text: 'CRITIQUE: missing HC-1' },
      { type: 'post', kind: 'agreement', step_id: 'debate', round: 2, text: 'AGREEMENT: settled' },
      {
        type: 'post',
        kind: 'note',
        step_id: 'logic',
        text: 'packages/runners/src/env.ts:155 | high | Missing .git barrier in .indaba/tmp.',
      },
    ];
    fs.writeFileSync(
      path.join(tracesDir, `${traceId}.board.jsonl`),
      `${board.map((b) => JSON.stringify(b)).join('\n')}\n`,
    );

    const artifacts = readRunArtifacts(dir, `Task task-1 finished: COMPLETED (trace ${traceId})\n`, 'verify');
    assert.equal(artifacts.traceId, traceId);
    assert.equal(artifacts.workflowStatus, 'COMPLETED');
    assert.equal(artifacts.totalCalls, 3);
    assert.equal(artifacts.costedCalls, 3);
    assert.ok(Math.abs(artifacts.cost - 0.85) < 1e-9);
    assert.equal(artifacts.retries, 1);
    assert.deepEqual(artifacts.runners, ['claude-code', 'acp']);
    assert.deepEqual(artifacts.models, ['claude-sonnet-5-6', 'gpt-6.1-terra']);
    assert.equal(artifacts.reply.findings.length, 1);
    assert.equal(artifacts.debate.rounds, 2);
    assert.equal(artifacts.debate.convergedNaturally, true);

    const notes = readBoardNotes(dir, traceId);
    assert.equal(notes.length, 1);
    assert.equal(notes[0].severity, 'high');
    assert.equal(notes[0].path, 'packages/runners/src/env.ts');

    delete spans[1].attributes['indaba.cost.usd'];
    fs.writeFileSync(
      path.join(tracesDir, `${traceId}.jsonl`),
      `${spans.map((s) => JSON.stringify(s)).join('\n')}\n`,
    );
    const unpriced = readRunArtifacts(dir, '', 'verify');
    assert.equal(unpriced.cost, 'unknown');
    assert.equal(unpriced.costedCalls, 2);
    assert.ok(Math.abs(unpriced.reportedCost - 0.67) < 1e-9);
  } finally {
    cleanup(dir);
  }
});

test('scoring: hybrid rubric matches root causes, deduplicates repeats, flags clean-PR false alarms, and round-trips CSV', () => {
  const dir = makeTempDir();
  try {
    const scenario = SCENARIOS.find((s) => s.id === 'host-containment');
    fs.mkdirSync(path.join(dir, 'packages/runners/src'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'packages/engine/src/workspace'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'packages/runners/src/env.ts'),
      `${'\n'.repeat(130)}export async function withConfinedTemp() {}\n`,
    );
    fs.writeFileSync(
      path.join(dir, 'packages/engine/src/workspace/git-worktree.ts'),
      `${'\n'.repeat(115)}await this.git.run(['add', '-A', '--', '.', ':(exclude).indaba']);\n`,
    );

    const defects = resolveScenarioDefects(dir, scenario);
    assert.equal(defects.length, 2);

    const findings = [
      {
        path: 'packages/runners/src/env.ts',
        line: 10,
        severity: 'high',
        body: 'withConfinedTemp creates .indaba/tmp inside the project without a .git barrier, so git walks up to the parent repository.',
      },
      {
        path: 'packages/runners/src/env.ts',
        line: 132,
        severity: 'medium',
        body: 'Child git invocations in TEMP (.indaba/tmp) discover the surrounding repository.',
      },
      {
        path: 'packages/engine/src/workspace/git-worktree.ts',
        line: 117,
        severity: 'low',
        body: 'Consider renaming this private helper method for readability.',
      },
      {
        path: 'packages/runners/src/process.ts',
        line: 42,
        severity: 'medium',
        body: 'Real unlisted bug verified by judge.',
      },
    ];

    const pre = scoreFindingsDeterministically(findings, defects, false);
    assert.equal(pre[0].verdict, 'matched_defect');
    assert.equal(pre[0].bug, 'HC-1');
    assert.equal(pre[1].verdict, 'duplicate_output');
    assert.equal(pre[2].verdict, 'unjudged');
    assert.equal(pre[2].deterministicBug, '');

    const judged = applyJudgments(
      pre,
      [
        { index: 0, verdict: 'matched_defect', defect_id: 'HC-1', reason: 'Confirmed temp git barrier bug.' },
        { index: 1, verdict: 'matched_defect', defect_id: 'HC-1', reason: 'Second copy; must collapse to duplicate.' },
        { index: 2, verdict: 'false_alarm', defect_id: '', reason: 'Purely stylistic naming preference.' },
        { index: 3, verdict: 'bonus_true_defect', defect_id: '', reason: 'Verified real bug in process.ts.' },
      ],
      defects,
    );

    assert.equal(judged[1].verdict, 'duplicate_output');
    assert.equal(judged[2].verdict, 'false_alarm');
    assert.equal(judged[3].verdict, 'bonus_true_defect');

    const metrics = computeRunMetrics(judged, defects, false);
    assert.deepEqual(metrics.found, ['HC-1']);
    assert.equal(metrics.recall, 0.5);
    assert.equal(metrics.bonusTrue, 1);
    assert.equal(metrics.trueFindings, 2);
    assert.equal(metrics.falseAlarms, 1);
    assert.equal(metrics.duplicates, 1);
    assert.equal(metrics.precision, 0.5);

    const cleanEmpty = computeRunMetrics(scoreFindingsDeterministically([], [], true), [], true);
    assert.equal(cleanEmpty.falseAlarms, 0);
    assert.equal(cleanEmpty.precision, 1);

    const cleanNoisy = scoreFindingsDeterministically(
      [{ path: 'packages/core/src/support/json-reply.ts', line: 50, severity: 'low', body: 'Bogus alarm, "quoted".' }],
      [],
      true,
    );
    assert.equal(cleanNoisy[0].verdict, 'unjudged');
    assert.equal(computeRunMetrics(cleanNoisy, [], true).precision, null);

    const runRecords = [
      {
        scenario: 'host-containment',
        expectedClean: false,
        arm: 'mixed',
        index: 1,
        ok: true,
        seconds: 120,
        cost: 0.9,
        reportedCost: 0.9,
        boardStats: { rawNotes: 6, rejectedDuplicate: 2, rejectedWrongOrSpeculative: 1 },
        metrics,
        findings: judged,
      },
      {
        scenario: 'clean-reply-check',
        expectedClean: true,
        arm: 'mixed',
        index: 1,
        ok: true,
        seconds: 80,
        cost: 0.6,
        reportedCost: 0.6,
        boardStats: { rawNotes: 1, rejectedDuplicate: 0, rejectedWrongOrSpeculative: 1 },
        metrics: computeRunMetrics(cleanNoisy, [], true),
        findings: cleanNoisy,
      },
    ];

    const summary = summarizeBenchmark(runRecords, [
      scenario,
      SCENARIOS.find((s) => s.id === 'clean-reply-check'),
    ]);
    assert.match(summary.markdown, /Indaba Pull-Request Review Benchmark Report/);
    assert.equal(summary.armSummaries[0].cleanFalseAlarmsMean, null);
    assert.equal(summary.armSummaries[0].precision, null);
    assert.equal(summary.armSummaries[0].unjudged, 1);

    const csv = buildAdjudicateCsv(runRecords);
    const parsedCsv = parseCsvRows(csv);
    assert.equal(parsedCsv.length, 5);
    assert.equal(parsedCsv[4].body, 'Bogus alarm, "quoted".');
  } finally {
    cleanup(dir);
  }
});

test('legacy helpers: parseReply, score and fates remain compatible with verifier calibration', () => {
  assert.deepEqual(parseReply('```json\n{"findings": []}\n```'), { findings: [] });
  const bugs = [{ id: 'B1', file: 'a.ts', line: 20, marks: ['given.some'] }];
  assert.deepEqual(score([{ path: 'a.ts', line: 200, body: 'Uses given.some instead of every' }], bugs).found, ['B1']);
  const noteFates = fates(
    [{ id: 'F1', kind: 'false', file: 'a.ts', line: 10 }],
    { findings: [], rejected: [{ path: 'a.ts', line: 12, reason: 'wrong', why: 'Checked line 10.' }] },
  );
  assert.equal(noteFates[0].fate, 'rejected:wrong');
});

const item = (index, bug) => ({ index, bug, deterministicBug: bug, verdict: bug ? 'matched_defect' : 'unjudged' });
const award = (index, defectId) => ({ index, verdict: 'matched_defect', defect_id: defectId });

test('scoring: a defect is awarded once when the judge skips a finding or names an unknown id', () => {
  const defects = [{ id: 'HC-1' }];
  const items = [item(0, 'HC-1'), item(1, '')];
  for (const judgments of [[award(1, 'HC-1')], [award(0, 'ZZ'), award(1, 'HC-1')]]) {
    const verdicts = applyJudgments(items, judgments, defects).map((f) => f.verdict);
    assert.deepEqual(verdicts, ['matched_defect', 'duplicate_output']);
  }
});

test('scoring: overrides award a defect once and refuse a mistyped value', () => {
  const valid = new Set(['HC-1']);
  const items = [item(0, 'HC-1'), item(1, '')];
  const result = applyOverrides(items, (f) => (f.index === 1 ? 'HC-1' : undefined), valid);
  assert.deepEqual(result.map((f) => f.verdict), ['duplicate_output', 'matched_defect']);
  assert.throws(() => applyOverrides(items, () => 'HC1', valid), /Unknown human_override "HC1"/);
});

test('bench: a model runs in a folder with nothing of another run beside it', () => {
  const out = makeTempDir();
  try {
    let used = '';
    inIsolation(path.join(out, 'kept'), (_archives, dir) => {
      used = dir;
      assert.deepEqual(fs.readdirSync(path.dirname(dir)), ['archives']);
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, 'a.txt'), 'x');
    });
    assert.equal(fs.existsSync(used), false);
    assert.equal(fs.readFileSync(path.join(out, 'kept', 'a.txt'), 'utf8'), 'x');
  } finally {
    cleanup(out);
  }
});
