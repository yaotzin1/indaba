#!/usr/bin/env node
// Multi-scenario PR review benchmark for Indaba.
//
// Evaluates five Indaba topologies (`single`, `team`, `mixed`, `debate`, `sharded`) across real historical PR commits
// (defective commits before their bug-fix PRs, plus a recent PR without a known prior fix), using Claude Code
// (`claude-code`) and JetBrains Junie (`acp`), native `.indaba/replies/` & trace telemetry, and hybrid deterministic
// + structured LLM-as-judge scoring. Also keeps `--arm verify` for verifier-only calibration.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { BUGS, CHANGE } from './bugs.mjs';
import { FALSE_NOTES, TRUE_NOTES } from './notes.mjs';
import { partitionFilesIntoShards, resolveScenarios, SCENARIOS, SHARD_IDS } from './scenarios.mjs';
import {
  applyJudgments,
  applyOverrides,
  buildAdjudicateCsv,
  computeRunMetrics,
  parseCsvRows,
  resolveScenarioDefects,
  scoreFindingsDeterministically,
  summarizeBenchmark,
} from './scoring.mjs';
import { parseReply, readRunArtifacts } from './traces.mjs';
import { ALL_ARMS, buildArmWorkflow, CONTROL_ARMS, buildJudgeWorkflow, renderRole, resolveJunieBinary } from './workflows.mjs';

export { parseReply };

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const pluginPath = path.join(here, 'review-plugin.mjs');
const NEAR = 8;

/** Backward-compatible line/quote scorer retained for the legacy planted-bugs helper and `--arm verify`. */
export function score(findings, bugs) {
  const matched = findings.map((finding) => {
    const file = String(finding.path ?? '').replaceAll('\\', '/');
    const inFile = bugs.filter((bug) => bug.file === file);
    const quoted = inFile.find((bug) => bug.marks.some((mark) => String(finding.body ?? '').includes(mark)));
    const near = inFile
      .filter((bug) => Math.abs(bug.line - Number(finding.line)) <= NEAR)
      .sort((a, b) => Math.abs(a.line - finding.line) - Math.abs(b.line - finding.line));
    return { ...finding, bug: (quoted ?? near[0])?.id ?? '' };
  });
  return { matched, found: [...new Set(matched.map((f) => f.bug).filter(Boolean))].sort() };
}

/** Classifies what the standalone verifier did with each seeded note in `notes.mjs`. */
export function fates(notes, reply) {
  const entries = [
    ...(reply?.findings ?? []).map((f) => ({ ...f, fate: f.status ?? 'confirmed' })),
    ...(reply?.rejected ?? []).map((f) => ({ ...f, fate: `rejected:${f.reason}` })),
  ];
  const taken = new Map();
  for (const entry of entries) {
    const file = String(entry.path ?? '').replaceAll('\\', '/');
    const [note] = notes
      .filter((n) => n.file === file && !taken.has(n.id) && Math.abs(n.line - Number(entry.line)) <= NEAR)
      .sort((a, b) => Math.abs(a.line - entry.line) - Math.abs(b.line - entry.line));
    if (note) taken.set(note.id, entry);
  }
  return notes.map((n) => ({
    id: n.id,
    kind: n.kind,
    fate: taken.get(n.id)?.fate ?? 'missing',
    why: taken.get(n.id)?.why ?? '',
  }));
}

/**
 * Runs `work` in a fresh temporary folder and moves the prepared repository under `--out` only afterwards. While a model
 * runs, no earlier result, log or workspace sits next to the folder it reads.
 */
export function inIsolation(keepAt, work) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'indaba-bench-ws-'));
  const archives = path.join(scratch, 'archives');
  const dir = path.join(scratch, 'repo');
  fs.mkdirSync(archives);
  try {
    return work(archives, dir);
  } finally {
    if (fs.existsSync(dir)) fs.cpSync(dir, keepAt, { recursive: true, verbatimSymlinks: true });
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

function runProcess(command, args, options = {}) {
  return spawnSync(command, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...options });
}

function git(cwd, ...args) {
  const res = runProcess('git', ['-c', 'core.autocrlf=false', ...args], { cwd });
  if (res.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed in ${cwd}: ${res.stderr ?? res.error}`);
  }
  return res.stdout;
}

function extractRevision(archiveDir, revision, destDir) {
  const safeName = revision.replaceAll('^', '-parent').replaceAll(/[^A-Za-z0-9._-]/g, '_');
  const archive = path.join(archiveDir, `${safeName}.tar`);
  if (!fs.existsSync(archive)) git(repo, 'archive', '--format=tar', '-o', archive, revision);
  const tar = runProcess('tar', ['-xf', path.relative(destDir, archive)], { cwd: destDir });
  if (tar.status !== 0) throw new Error(`tar failed: ${tar.stderr ?? tar.error}`);
}

const commitAll = (dir, message) => {
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.name=bench', '-c', 'user.email=bench@localhost', 'commit', '-qm', message);
};

/**
 * Prepares an isolated two-commit git repository (`before` and `change`) for a historical PR scenario,
 * writes `.indaba/review/pr.diff`, `.indaba/review/changed-files.txt`, and three mechanically balanced
 * diff shards (`shard_1.diff..shard_3.diff`), and verifies every ground-truth defect anchor.
 */
export function prepareScenarioWorkspace(archiveDir, dir, scenario) {
  fs.mkdirSync(dir, { recursive: true });
  extractRevision(archiveDir, `${scenario.commit}^`, dir);
  git(dir, 'init', '-q');
  commitAll(dir, 'before');
  git(dir, 'rm', '-rq', '.');
  extractRevision(archiveDir, scenario.commit, dir);
  commitAll(dir, 'change');

  const reviewDir = path.join(dir, '.indaba', 'review');
  fs.mkdirSync(reviewDir, { recursive: true });

  const prDiff = git(dir, 'diff', 'HEAD~1', 'HEAD', '--', ...scenario.diffPaths);
  fs.writeFileSync(path.join(reviewDir, 'pr.diff'), prDiff);

  const changedList = git(dir, 'diff', '--name-only', 'HEAD~1', 'HEAD', '--', ...scenario.diffPaths)
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  fs.writeFileSync(path.join(reviewDir, 'changed-files.txt'), `${changedList.join('\n')}\n`);

  const perFileDiffs = new Map();
  for (const file of changedList) {
    const fileDiff = git(dir, 'diff', 'HEAD~1', 'HEAD', '--', file);
    perFileDiffs.set(file, fileDiff);
  }
  const shards = partitionFilesIntoShards(
    changedList.map((file) => ({ file, bytes: Buffer.byteLength(perFileDiffs.get(file) ?? '', 'utf8') })),
    SHARD_IDS,
  );
  for (const shard of shards) {
    const combined = shard.files.map((file) => perFileDiffs.get(file) ?? '').join('');
    fs.writeFileSync(path.join(reviewDir, `${shard.id}.diff`), combined);
  }

  const defects = resolveScenarioDefects(dir, scenario);
  return { prDiffLines: prDiff.split('\n').length, defects, shards };
}

/**
 * Runs the optional read-only LLM-as-judge pass inside the scenario workspace so it can verify claims in source.
 * Omits keyword-matcher hints so the judge is not anchored, and deletes `judge-input.json` afterwards so the
 * kept workspace holds no copy of the defect cards.
 */
function runJudgePass(dir, scenario, resolvedDefects, deterministicItems, judgeVendor, runnerConfig, rootDir, label) {
  if (judgeVendor === 'none' || deterministicItems.length === 0) {
    return { items: deterministicItems, judgeCost: 0, judgeOk: true };
  }
  const reviewDir = path.join(dir, '.indaba', 'review');
  const judgeInputPath = path.join(reviewDir, 'judge-input.json');
  const payload = {
    scenario: scenario.id,
    title: scenario.title,
    commit: scenario.commit,
    expected_clean: scenario.expectedClean,
    defects: resolvedDefects.map((d) => ({
      id: d.id,
      severity: d.severity,
      files: d.files,
      anchor_line: d.line,
      description: d.what,
    })),
    traps: scenario.traps,
    findings: deterministicItems.map((f) => ({
      index: f.index,
      path: f.path,
      line: f.line,
      severity: f.severity,
      body: f.body,
    })),
  };
  fs.writeFileSync(judgeInputPath, JSON.stringify(payload, null, 2));
  const wfPath = path.join(reviewDir, 'judge.workflow.ai.yml');
  fs.writeFileSync(wfPath, buildJudgeWorkflow(judgeVendor, runnerConfig));

  try {
    const cli = path.join(repo, 'packages/cli/dist/bin.js');
    const child = runProcess(process.execPath, [cli, 'run', path.relative(dir, wfPath), '-v'], {
      cwd: dir,
      env: { ...process.env, INDABA_ACP_PASS_ENV: 'JUNIE_*,EJ_*' },
    });
    const log = `${child.stdout}${child.stderr}`;
    fs.writeFileSync(path.join(rootDir, `${label}.judge.log`), log);

    const artifacts = readRunArtifacts(dir, log, 'judge');
    const judgments = artifacts.reply?.judgments;
    if (child.status !== 0 || !Array.isArray(judgments)) {
      return { items: deterministicItems, judgeCost: artifacts.reportedCost, judgeOk: false };
    }
    return {
      items: applyJudgments(deterministicItems, judgments, resolvedDefects),
      judgeCost: artifacts.reportedCost,
      judgeOk: true,
    };
  } finally {
    fs.rmSync(judgeInputPath, { force: true });
  }
}

function executeArmRun(rootDir, scenario, arm, index, runnerConfig, judgeVendor) {
  const label = `${scenario.id}-${arm}-${index}`;
  return inIsolation(path.join(rootDir, label), (archives, dir) =>
    executeInWorkspace(rootDir, archives, dir, label, scenario, arm, index, runnerConfig, judgeVendor),
  );
}

function executeInWorkspace(rootDir, archives, dir, label, scenario, arm, index, runnerConfig, judgeVendor) {
  const { defects } = prepareScenarioWorkspace(archives, dir, scenario);

  const wfFile = path.join(dir, '.indaba', 'review', 'bench.workflow.ai.yml');
  fs.writeFileSync(wfFile, buildArmWorkflow(arm, scenario, runnerConfig));

  const cli = path.join(repo, 'packages/cli/dist/bin.js');
  const cliArgs = [
    cli,
    'run',
    path.relative(dir, wfFile),
    '-v',
    ...(arm === 'debate' ? ['--plugin', pluginPath] : []),
    ...(['team', 'mixed', 'sharded', 'sharded-claude'].includes(arm) ? ['--parallel', '3'] : []),
  ];

  const started = Date.now();
  const child = runProcess(process.execPath, cliArgs, {
    cwd: dir,
    env: { ...process.env, INDABA_ACP_PASS_ENV: 'JUNIE_*,EJ_*' },
  });
  const seconds = Math.round((Date.now() - started) / 1000);
  const log = `${child.stdout}${child.stderr}`;
  fs.writeFileSync(path.join(rootDir, `${label}.log`), log);

  const finalStep = arm === 'single' ? 'review' : 'verify';
  const artifacts = readRunArtifacts(dir, log, finalStep);
  const rawFindings = Array.isArray(artifacts.reply) ? artifacts.reply : artifacts.reply?.findings;
  const rejected = Array.isArray(artifacts.reply?.rejected) ? artifacts.reply.rejected : [];
  const ok = child.status === 0 && Array.isArray(rawFindings);

  const deterministicItems = scoreFindingsDeterministically(ok ? rawFindings : [], defects);
  const judged = ok
    ? runJudgePass(dir, scenario, defects, deterministicItems, judgeVendor, runnerConfig, rootDir, label)
    : { items: deterministicItems, judgeCost: 0, judgeOk: false };

  const metrics = computeRunMetrics(judged.items, defects, scenario.expectedClean);
  const boardScored =
    arm !== 'single' && arm !== 'debate'
      ? scoreFindingsDeterministically(artifacts.boardNotes, defects)
      : [];

  return {
    scenario: scenario.id,
    commit: scenario.commit,
    expectedClean: scenario.expectedClean,
    arm,
    index,
    ok,
    judgeOk: judged.judgeOk,
    workflowStatus: artifacts.workflowStatus,
    traceId: artifacts.traceId,
    seconds,
    cost: artifacts.cost,
    reportedCost: artifacts.reportedCost,
    costedCalls: artifacts.costedCalls,
    totalCalls: artifacts.totalCalls,
    judgeCost: judged.judgeCost,
    models: artifacts.models,
    runners: artifacts.runners,
    retries: artifacts.retries,
    debate: artifacts.debate ?? null,
    boardStats:
      arm === 'single'
        ? null
        : {
            rawNotes: artifacts.boardNotes.length,
            preVerifierFound: [...new Set(boardScored.map((f) => f.bug).filter(Boolean))].sort(),
            rejectedTotal: rejected.length,
            rejectedDuplicate: rejected.filter((r) => r.reason === 'duplicate').length,
            rejectedWrongOrSpeculative: rejected.filter((r) => r.reason === 'wrong' || r.reason === 'speculative')
              .length,
            rejectedStylistic: rejected.filter((r) => r.reason === 'stylistic').length,
          },
    metrics,
    findings: judged.items,
    rejected,
    ...(ok ? {} : { rawReply: artifacts.rawReply }),
  };
}

// --- Standalone verifier calibration (`--arm verify`) retained and upgraded to native `.indaba/replies/` ---

function plantLegacyBugs(dir) {
  for (const bug of BUGS) {
    const file = path.join(dir, bug.file);
    const text = fs.readFileSync(file, 'utf8');
    if (text.split(bug.find).length !== 2) throw new Error(`${bug.id}: find pattern did not occur once.`);
    fs.writeFileSync(file, text.replace(bug.find, () => bug.replace));
  }
  return BUGS.map((bug) => {
    const text = fs.readFileSync(path.join(dir, bug.file), 'utf8');
    const at = text.indexOf(bug.anchor ?? bug.replace);
    if (at < 0) throw new Error(`${bug.id}: cannot locate planted line.`);
    return { ...bug, line: text.slice(0, at).split('\n').length };
  });
}

function prepareLegacyVerify(archiveDir, dir, runnerConfig, promptFrom) {
  fs.mkdirSync(dir, { recursive: true });
  extractRevision(archiveDir, `${CHANGE}^`, dir);
  git(dir, 'init', '-q');
  commitAll(dir, 'before');
  git(dir, 'rm', '-rq', '.');
  extractRevision(archiveDir, CHANGE, dir);
  const bugs = plantLegacyBugs(dir);
  commitAll(dir, 'change');
  fs.mkdirSync(path.join(dir, '.indaba', 'review'), { recursive: true });

  const lineOf = (file, anchor) => {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    const at = text.indexOf(anchor);
    if (at < 0) throw new Error(`Cannot locate "${anchor}" in ${file}.`);
    return text.slice(0, at).split('\n').length;
  };
  const notes = [
    ...bugs.map((bug) => ({
      id: bug.id,
      kind: bug.id === 'B4' ? 'withdrawn' : 'true',
      file: bug.file,
      line: bug.line,
      text: TRUE_NOTES[bug.id],
    })),
    ...FALSE_NOTES.map((note) => ({ ...note, line: lineOf(note.file, note.anchor) })),
  ]
    .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
    .map((note, idx) => ({ ...note, seq: idx + 1, step: ['security', 'logic', 'usage'][idx % 3] }));

  fs.writeFileSync(
    path.join(dir, '.indaba', 'review', 'notes.txt'),
    `${notes.map((n) => `#${n.seq} ${n.step}: ${n.file}:${n.line} | ${n.text}`).join('\n')}\n`,
  );

  const exampleRel = 'examples/review/pull-request-team.workflow.ai.yml';
  const source =
    promptFrom === ''
      ? fs.readFileSync(path.join(repo, exampleRel), 'utf8')
      : git(repo, 'show', `${promptFrom}:${exampleRel}`);
  let step = source.slice(source.indexOf('  - id: "verify"'));
  for (const [from, to] of [
    ['    depends_on: ["security", "logic", "usage"]\n', ''],
    ['board: { read: { kinds: [note] }, digest_chars: 20000 }', 'context: { files: [".indaba/review/notes.txt"], max_bytes: 40000 }'],
    ['left findings on the board about a change', 'left the findings listed under Selected context about a change'],
    ['on the board appears in exactly one', 'listed appears in exactly one'],
  ]) {
    if (!step.includes(from)) throw new Error(`The verify step no longer holds: ${from}`);
    step = step.replace(from, () => to);
  }
  const wf = `version: "1.0"\nname: "verify-only"\nroles:\n  verifier: ${renderRole(runnerConfig.verifierVendor || 'claude', runnerConfig)}\ndefaults:\n  permissions: { level: read }\nsteps:\n${step}`;
  const file = path.join(dir, '.indaba', 'review', 'verify.workflow.ai.yml');
  fs.writeFileSync(file, wf);
  return { notes, file };
}

/** Re-computes metrics and summary.md from an existing `results.json` (applying any `human_override` in `adjudicate.csv`). */
function rescoreDirectory(targetDir) {
  const resultsFile = path.join(targetDir, 'results.json');
  if (!fs.existsSync(resultsFile)) throw new Error(`No results.json found in ${targetDir}`);
  const results = JSON.parse(fs.readFileSync(resultsFile, 'utf8'));
  if (results.some((r) => r.arm === 'verify')) {
    throw new Error('--rescore does not apply to --arm verify results, which hold no scored findings.');
  }
  const csvFile = path.join(targetDir, 'adjudicate.csv');
  const overrides = new Map();
  if (fs.existsSync(csvFile)) {
    for (const row of parseCsvRows(fs.readFileSync(csvFile, 'utf8'))) {
      const ov = String(row.human_override ?? '').trim();
      if (ov !== '') overrides.set(`${row.scenario}:${row.arm}:${row.run}:${row.index}`, ov);
    }
  }
  const scenarioById = new Map(SCENARIOS.map((s) => [s.id, s]));
  const updated = results.map((r) => {
    const scenario = scenarioById.get(r.scenario);
    if (!scenario) return r;
    const validIds = new Set(scenario.defects.map((d) => d.id));
    const findings = applyOverrides(
      r.findings ?? [],
      (f) => overrides.get(`${r.scenario}:${r.arm}:${r.index}:${f.index}`),
      validIds,
    );
    const metrics = computeRunMetrics(findings, scenario.defects, scenario.expectedClean);
    return { ...r, findings, metrics };
  });

  const usedScenarios = SCENARIOS.filter((s) => updated.some((r) => r.scenario === s.id));
  const { markdown } = summarizeBenchmark(updated, usedScenarios);
  fs.writeFileSync(resultsFile, JSON.stringify(updated, null, 2));
  fs.writeFileSync(path.join(targetDir, 'summary.md'), markdown);
  fs.writeFileSync(csvFile, buildAdjudicateCsv(updated));
  console.log(markdown);
  console.log(`rescored: ${targetDir}`);
}

function main() {
  const { values: opts } = parseArgs({
    options: {
      runs: { type: 'string', default: '3' },
      scenario: { type: 'string', default: 'all' },
      arm: { type: 'string', default: 'all' },
      judge: { type: 'string', default: 'claude' },
      'secondary-vendor': { type: 'string', default: 'junie' },
      'junie-roles': { type: 'string', default: 'logic,shard_2' },
      'junie-bin': { type: 'string', default: '' },
      'junie-model': { type: 'string', default: '' },
      'claude-model': { type: 'string', default: '' },
      model: { type: 'string', default: '' },
      'agy-model': { type: 'string', default: 'gemini-4-neon-high' },
      'prompt-from': { type: 'string', default: '' },
      rescore: { type: 'string', default: '' },
      out: { type: 'string', default: path.join(os.homedir(), 'indaba-bench') },
      check: { type: 'boolean', default: false },
    },
  });

  const fail = (message) => {
    console.error(message);
    process.exit(2);
  };

  if (opts.rescore !== '') {
    rescoreDirectory(path.resolve(opts.rescore));
    return;
  }

  const runs = Number(opts.runs);
  const arms = opts.arm === 'all' ? [...ALL_ARMS] : opts.arm.split(',').map((s) => s.trim()).filter(Boolean);
  const scenarios = resolveScenarios(opts.scenario);
  const claudeModel = opts['claude-model'] || opts.model;
  const validVendors = ['claude', 'junie', 'antigravity'];
  const validJudges = [...validVendors, 'none'];

  if (
    !Number.isInteger(runs) ||
    runs < 1 ||
    !scenarios ||
    arms.length === 0 ||
    !arms.every((a) => [...ALL_ARMS, ...CONTROL_ARMS, 'verify'].includes(a)) ||
    !validVendors.includes(opts['secondary-vendor']) ||
    !validJudges.includes(opts.judge) ||
    ![claudeModel, opts['junie-model'], opts['agy-model']].every((m) => /^[\w./:-]*$/.test(m))
  ) {
    fail(
      'Usage: node bench.mjs [--check] [--runs N] [--scenario all|quick|defective|clean|<ids>] ' +
        '[--arm all|single,team,mixed,debate,sharded,sharded-claude|verify] [--judge claude|junie|none] ' +
        '[--secondary-vendor junie|antigravity|claude] [--junie-roles logic,shard_2] ' +
        '[--junie-bin PATH] [--junie-model ID] [--claude-model ID] [--rescore DIR] [--out DIR]',
    );
  }

  const runnerConfig = {
    secondaryVendor: opts['secondary-vendor'],
    junieRoles: opts['junie-roles'],
    junieBin: opts['junie-bin'],
    junieModel: opts['junie-model'],
    claudeModel,
    agyModel: opts['agy-model'],
  };

  const rootDir = path.join(path.resolve(opts.out), new Date().toISOString().replaceAll(/[:.]/g, '-'));
  fs.mkdirSync(rootDir, { recursive: true });
  const cli = path.join(repo, 'packages/cli/dist/bin.js');

  if (arms.includes('verify')) {
    if (opts.check) {
      const dir = path.join(rootDir, 'check-verify');
      const { notes, file } = prepareLegacyVerify(rootDir, dir, runnerConfig, opts['prompt-from']);
      for (const note of notes) console.log(`#${note.seq} ${note.id} ${note.kind}  ${note.file}:${note.line}`);
      const valid = runProcess(process.execPath, [cli, 'validate', path.relative(dir, file)], { cwd: dir });
      if (valid.status !== 0) fail(`verify: ${valid.stdout}${valid.stderr}`);
      console.log(`verify: valid\nprepared copy: ${dir}`);
      return;
    }
    const results = [];
    for (let index = 1; index <= runs; index += 1) {
      const result = inIsolation(path.join(rootDir, `verify-${index}`), (archives, dir) => {
        const { notes, file } = prepareLegacyVerify(archives, dir, runnerConfig, opts['prompt-from']);
        const started = Date.now();
        const child = runProcess(process.execPath, [cli, 'run', path.relative(dir, file), '-v'], { cwd: dir });
        const log = `${child.stdout}${child.stderr}`;
        fs.writeFileSync(path.join(rootDir, `verify-${index}.log`), log);
        const artifacts = readRunArtifacts(dir, log, 'verify');
        const ok = child.status === 0 && Array.isArray(artifacts.reply?.findings);
        const scoredNotes = fates(notes, artifacts.reply);
        return {
          arm: 'verify',
          index,
          ok,
          seconds: Math.round((Date.now() - started) / 1000),
          cost: artifacts.cost,
          models: artifacts.models,
          promptFrom: opts['prompt-from'],
          notes: scoredNotes,
          reply: artifacts.reply,
          ...(ok ? {} : { raw: artifacts.rawReply }),
        };
      });
      const scoredNotes = result.notes;
      const ok = result.ok;
      results.push(result);
      fs.writeFileSync(path.join(rootDir, 'results.json'), JSON.stringify(results, null, 2));
      const ofKind = (k) => scoredNotes.filter((n) => n.kind === k);
      const ratio = (k, pred) => `${ofKind(k).filter((n) => pred(n.fate)).length}/${ofKind(k).length}`;
      console.log(
        `verify ${index}: ${ok ? 'ok' : 'FAILED'}, false rejected ${ratio('false', (f) => f.startsWith('rejected'))}, ` +
          `true kept ${ratio('true', (f) => !f.startsWith('rejected') && f !== 'missing')}, ${result.seconds} s, cost ${result.cost}`,
      );
    }
    console.log(`results: ${rootDir}`);
    return;
  }

  if (opts.check) {
    console.log(`resolved junie binary: ${resolveJunieBinary(opts['junie-bin'])}`);
    for (const scenario of scenarios) {
      const dir = path.join(rootDir, `check-${scenario.id}`);
      const { prDiffLines, defects, shards } = prepareScenarioWorkspace(rootDir, dir, scenario);
      console.log(
        `[${scenario.id}] commit=${scenario.commit} diff=${prDiffLines} lines defects=${defects.length} shards=${shards.map((s) => `${s.id}(${s.files.length}f/${s.bytes}B)`).join(',')}`,
      );
      for (const defect of defects) {
        console.log(`  ${defect.id} (${defect.severity}) ${defect.anchorFile}:${defect.line} - ${defect.category}`);
      }
      for (const arm of arms) {
        const wfFile = path.join(dir, '.indaba', 'review', `${arm}.workflow.ai.yml`);
        fs.writeFileSync(wfFile, buildArmWorkflow(arm, scenario, runnerConfig));
        const valArgs = [
          cli,
          'validate',
          path.relative(dir, wfFile),
          ...(arm === 'debate' ? ['--plugin', pluginPath] : []),
        ];
        const valid = runProcess(process.execPath, valArgs, { cwd: dir });
        if (valid.status !== 0) fail(`${scenario.id}/${arm}: ${valid.stdout}${valid.stderr}`);
      }
      if (opts.judge !== 'none') {
        const judgeFile = path.join(dir, '.indaba', 'review', 'judge.workflow.ai.yml');
        fs.writeFileSync(judgeFile, buildJudgeWorkflow(opts.judge, runnerConfig));
        const validJudge = runProcess(process.execPath, [cli, 'validate', path.relative(dir, judgeFile)], {
          cwd: dir,
        });
        if (validJudge.status !== 0) fail(`${scenario.id}/judge: ${validJudge.stdout}${validJudge.stderr}`);
      }
      console.log(`  validated arms: ${arms.join(', ')}${opts.judge !== 'none' ? ` + judge(${opts.judge})` : ''}`);
    }
    console.log(`check passed: ${rootDir}`);
    return;
  }

  const results = [];
  for (let index = 1; index <= runs; index += 1) {
    for (const scenario of scenarios) {
      for (const arm of arms) {
        const result = executeArmRun(rootDir, scenario, arm, index, runnerConfig, opts.judge);
        results.push(result);
        fs.writeFileSync(path.join(rootDir, 'results.json'), JSON.stringify(results, null, 2));

        const costLabel =
          typeof result.cost === 'number'
            ? `$${result.cost.toFixed(4)}`
            : `unknown ($${result.reportedCost.toFixed(2)} across ${result.costedCalls}/${result.totalCalls} priced calls)`;
        const recallLabel = result.expectedClean
          ? `clean PR: ${result.metrics.falseAlarms} false alarm(s)`
          : `found ${result.metrics.foundCount}/${result.metrics.totalDefects} (${result.metrics.found.join(' ') || '-'}), false alarms ${result.metrics.falseAlarms}, bonus ${result.metrics.bonusTrue}`;
        console.log(
          `[run ${index}] ${scenario.id} / ${arm}: ${result.ok ? 'ok' : 'FAILED'}, ${recallLabel}, ${result.seconds} s, cost ${costLabel}`,
        );
      }
    }
  }

  const { markdown } = summarizeBenchmark(results, scenarios);
  fs.writeFileSync(path.join(rootDir, 'summary.md'), markdown);
  fs.writeFileSync(path.join(rootDir, 'adjudicate.csv'), buildAdjudicateCsv(results));
  console.log(`\n${markdown}`);
  console.log(`results written to: ${rootDir}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
