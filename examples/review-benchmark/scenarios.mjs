// Real historical pull-request scenarios mined from Indaba's git history.
//
// Four defective commits are evaluated exactly as they originally landed (all passed Biome, strict tsc and Vitest),
// scored against the 14 atomic defects later fixed in follow-up pull requests. One clean security-sensitive commit
// (`clean-reply-check`) has zero defects and measures false-alarm rate (alert fatigue) on valid code.

export const SEVERITY_WEIGHT = Object.freeze({
  high: 3,
  medium: 2,
  low: 1,
});

export const SCENARIOS = Object.freeze([
  {
    id: 'host-containment',
    title: 'Host process containment and git ref protection (PR #139)',
    commit: 'd444f1f',
    expectedClean: false,
    diffPaths: ['packages/*/src/*', 'specs/*', 'docs/*', 'SECURITY.md'],
    shards: [
      {
        id: 'shard_1',
        area: 'process environment and confined temp folders in packages/runners/src',
        paths: ['packages/runners/src/*'],
      },
      {
        id: 'shard_2',
        area: 'git worktree staging, ref snapshots and engine execution in packages/engine/src',
        paths: ['packages/engine/src/*'],
      },
      {
        id: 'shard_3',
        area: 'specifications and security promises in specs/, docs/ and SECURITY.md',
        paths: ['specs/*', 'docs/*', 'SECURITY.md'],
      },
    ],
    defects: [
      {
        id: 'HC-1',
        severity: 'high',
        category: 'cross-process-git',
        fixCommit: '5640027',
        files: ['packages/runners/src/env.ts'],
        anchor: 'export async function withConfinedTemp',
        window: 45,
        what: 'withConfinedTemp sets TEMP/TMP/TMPDIR to <workdir>/.indaba/tmp inside the project repository without placing a .git barrier file there, so any child process running git in its temp folder walks up and discovers or mutates the surrounding project repository.',
        conceptGroups: [
          ['withConfinedTemp', '.indaba/tmp', 'tempDir', 'TEMP'],
          ['.git', 'parent', 'surrounding', 'walk', 'discover', 'repository'],
        ],
      },
      {
        id: 'HC-2',
        severity: 'high',
        category: 'git-worktree',
        fixCommit: 'bcaa6b3',
        files: ['packages/engine/src/workspace/git-worktree.ts'],
        anchor: ':(exclude).indaba',
        window: 20,
        what: 'GitWorktree passes :(exclude).indaba to git add -A -- . :(exclude).indaba, which exits non-zero whenever the host repository lists .indaba/ in .gitignore.',
        conceptGroups: [
          [':(exclude).indaba', 'stageAll', 'git-worktree', "'add', '-A'"],
          ['gitignore', 'ignored', 'fails', 'exit', 'error'],
        ],
      },
    ],
    traps: [],
  },
  {
    id: 'stream-redaction',
    title: 'Quick-run reply streaming and line redaction (PR #226)',
    commit: '7c7f335',
    expectedClean: false,
    diffPaths: ['packages/*/src/*', 'examples/*', 'specs/*', 'docs/*'],
    shards: [
      {
        id: 'shard_1',
        area: 'stream buffering and redaction in packages/cli/src/main.ts',
        paths: ['packages/cli/src/main.ts'],
      },
      {
        id: 'shard_2',
        area: 'quick command options and trace output reader in packages/cli/src/quick.ts and examples/',
        paths: ['packages/cli/src/quick.ts', 'examples/*'],
      },
      {
        id: 'shard_3',
        area: 'redaction guarantees promised in specs/quick-run and docs/',
        paths: ['specs/*', 'docs/*'],
      },
    ],
    defects: [
      {
        id: 'SR-1',
        severity: 'high',
        category: 'security-redaction',
        fixCommit: 'f02102e',
        files: ['packages/cli/src/main.ts'],
        anchor: 'const overflow = (text: string): string =>',
        window: 35,
        what: 'When a streamed line without a newline exceeds HELD_MAX, overflow() cuts at wordCut or -HELD_TAIL and flushes redact() on the prefix alone, which can split a credential across the cut boundary and print part of a secret unredacted.',
        conceptGroups: [
          ['overflow', 'HELD_MAX', 'HELD_TAIL', 'wordCut'],
          ['split', 'secret', 'credential', 'redact', 'boundary', 'leak'],
        ],
      },
      {
        id: 'SR-2',
        severity: 'high',
        category: 'architecture-security',
        fixCommit: 'f02102e',
        files: ['packages/cli/src/main.ts', 'specs/quick-run/spec.md'],
        anchor: 'onStepOutput: output.write',
        window: 40,
        what: 'Line-buffered stream redaction is implemented only in the CLI terminal printer (printed() in main.ts) rather than in StepExecutor before StepOutput events, traces and plugin listeners receive chunks, leaving split secrets exposed to non-terminal sinks.',
        conceptGroups: [
          ['StepOutput', 'onStepOutput', 'printed', 'trace', 'events', 'listener', 'StepExecutor'],
          ['chunk', 'split', 'redact', 'sink', 'stream'],
        ],
      },
    ],
    traps: [],
  },
  {
    id: 'model-mismatch',
    title: 'Model mismatch detection across core, engine, CLI, TUI and web (PR #201)',
    commit: '12c2a1e',
    expectedClean: false,
    diffPaths: ['packages/*/src/*', 'specs/model-mismatch-notice/*', 'docs/*'],
    shards: [
      {
        id: 'shard_1',
        area: 'model name matching and span/log recording in packages/core/src and packages/engine/src',
        paths: ['packages/core/src/*', 'packages/engine/src/*'],
      },
      {
        id: 'shard_2',
        area: 'terminal and TUI notice rendering in packages/cli/src and packages/tui/src',
        paths: ['packages/cli/src/*', 'packages/tui/src/*'],
      },
      {
        id: 'shard_3',
        area: 'web StepPanel rendering and specification alignment in packages/web/src, packages/server/src, specs/ and docs/',
        paths: ['packages/web/src/*', 'packages/server/src/*', 'specs/model-mismatch-notice/*', 'docs/*'],
      },
    ],
    defects: [
      {
        id: 'MM-1',
        severity: 'medium',
        category: 'logic-symmetry',
        fixCommit: 'bd4b413',
        files: ['packages/core/src/observability/models.ts'],
        anchor: 'export function modelsDiffer',
        window: 25,
        what: 'modelsDiffer checks only whether requested parts appear inside reported parts and not the reverse (nor ran.length === 0), so requesting a dated or provider-prefixed model ID when the tool reports a shorter canonical name triggers a false mismatch notice.',
        conceptGroups: [
          ['modelsDiffer', 'wanted', 'ran', 'partsOf'],
          ['dated', 'shorter', 'prefix', 'reverse', 'symmetric', 'within', 'ran.length === 0', 'both directions'],
        ],
      },
      {
        id: 'MM-2',
        severity: 'medium',
        category: 'ui-empty-state',
        fixCommit: 'bd4b413',
        files: ['packages/web/src/ui/StepPanel.ts'],
        anchor: 'function outputOf(step: StepView | undefined)',
        window: 20,
        what: 'outputOf in StepPanel.ts returns "Nothing yet." early when step.output is empty and partialLine is empty, before rendering modelNotices(step), so a silent agent call hides its model-mismatch notice in the web UI.',
        conceptGroups: [
          ['outputOf', 'StepPanel', 'outputNothing', 'step.output.length === 0'],
          ['notice', 'modelNotices', 'noticesOf', 'empty', 'silent', 'hidden', 'dropped'],
        ],
      },
      {
        id: 'MM-3',
        severity: 'low',
        category: 'tui-empty-state',
        fixCommit: 'bd4b413',
        files: ['packages/tui/src/screen.ts'],
        anchor: 'function outputWrapped(step: StepView',
        window: 25,
        what: 'outputWrapped in packages/tui/src/screen.ts omits the emptyOutputText "(no output, exit code N)" status line when a step has a model notice and zero output lines.',
        conceptGroups: [
          ['outputWrapped', 'noticeRows', 'emptyOutputText'],
          ['no output', 'empty', 'exit code', 'notice'],
        ],
      },
      {
        id: 'MM-4',
        severity: 'low',
        category: 'spec-disagreement',
        fixCommit: 'bd4b413',
        files: ['specs/model-mismatch-notice/spec.md', 'packages/engine/src/observability/log-events.ts'],
        anchor: 'modelsDiffer(requested, reported)',
        window: 60,
        what: 'Clarification C-02 in specs/model-mismatch-notice/spec.md still states a warn log entry while AC-04 and packages/engine/src/observability/log-events.ts log model mismatches at info.',
        conceptGroups: [
          ['C-02', 'spec.md', 'log-events'],
          ['warn', 'info'],
        ],
      },
    ],
    traps: [],
  },
  {
    id: 'run-inputs',
    title: 'Workflow input forms across CLI, server, TUI Home and web RunPanel (PR #291)',
    commit: '8b525e8',
    expectedClean: false,
    diffPaths: ['packages/*/src/*', 'specs/tui-run-inputs/*', 'docs/*'],
    shards: [
      {
        id: 'shard_1',
        area: 'CLI run-control and HTTP input validation in packages/cli/src and packages/server/src',
        paths: ['packages/cli/src/*', 'packages/server/src/*'],
      },
      {
        id: 'shard_2',
        area: 'TUI input form and flow reducer in packages/tui/src',
        paths: ['packages/tui/src/*'],
      },
      {
        id: 'shard_3',
        area: 'web InputsForm and RunPanel state transitions in packages/web/src, specs/ and docs/',
        paths: ['packages/web/src/*', 'specs/tui-run-inputs/*', 'docs/*'],
      },
    ],
    defects: [
      {
        id: 'RI-1',
        severity: 'medium',
        category: 'prototype-lookup',
        fixCommit: 'edc01d5',
        files: ['packages/tui/src/run-flow-screen.ts'],
        anchor: 'state.form.earlier?.problems[',
        window: 15,
        what: 'formScreen indexes state.form.earlier?.problems[name] without Object.hasOwn, so an input named "constructor" or "toString" resolves an inherited Object.prototype property and miscomputes headLines, clipping the form.',
        conceptGroups: [
          ['problems[', 'headLines', 'formScreen', 'run-flow-screen'],
          ['Object.hasOwn', 'prototype', 'constructor', 'toString', 'inherited'],
        ],
      },
      {
        id: 'RI-2',
        severity: 'medium',
        category: 'stale-choice',
        fixCommit: 'edc01d5',
        files: ['packages/web/src/ui/InputsForm.ts'],
        anchor: 'export function inputValues(',
        window: 20,
        what: 'inputValues() submits retained draft values for a choice input without filtering against input.choices, sending stale choices that the workflow file no longer offers.',
        conceptGroups: [
          ['inputValues', 'InputsForm', 'draft'],
          ['choice', 'choices', 'offered', 'stale', 'no longer'],
        ],
      },
      {
        id: 'RI-3',
        severity: 'medium',
        category: 'state-loss',
        fixCommit: 'edc01d5',
        files: ['packages/web/src/ui/RunPanel.ts'],
        anchor: 'onSubmit: () => check(workflow)',
        window: 25,
        what: 'Submitting the web InputsForm calls check(workflow) without passing previously confirmed readiness items, discarding user confirmations whenever inputs are asked again.',
        conceptGroups: [
          ['onSubmit', 'check(workflow', 'RunPanel'],
          ['confirmed', 'agreed', 'confirmation', 'twice', 'lost', 'dropped'],
        ],
      },
      {
        id: 'RI-4',
        severity: 'medium',
        category: 'ui-concurrency',
        fixCommit: 'edc01d5',
        files: ['packages/web/src/ui/RunPanel.ts'],
        anchor: 'messages.actions.tryAgain',
        window: 25,
        what: 'On the failed start view in RunPanel.ts, the Back button is not disabled while a Try again request is busy (allowing an in-flight reply to overwrite navigation) and Change inputs is omitted unlike on refused.',
        conceptGroups: [
          ['tryAgain', 'backToList', 'failed', 'RunPanel'],
          ['busy', 'disabled', 'inputsChange', 'Change inputs', 'late', 'in-flight'],
        ],
      },
      {
        id: 'RI-5',
        severity: 'low',
        category: 'stale-error',
        fixCommit: 'edc01d5',
        files: ['packages/tui/src/run-flow.ts'],
        anchor: 'error: state.note,',
        window: 15,
        what: 'reduceFlow copies state.note into error when the reloaded workflow list arrives without clearing note to undefined, so subsequent list reloads repeat the stale error.',
        conceptGroups: [
          ['state.note', 'error:', 'reduceFlow'],
          ['note: undefined', 'reload', 'clear', 'repeat', 'again', 'stale'],
        ],
      },
      {
        id: 'RI-6',
        severity: 'low',
        category: 'misleading-message',
        fixCommit: 'edc01d5',
        files: ['packages/tui/src/run-flow.ts'],
        anchor: 'asks for other inputs now',
        window: 15,
        what: 'askAgain reports "<workflow> asks for other inputs now" even when given is undefined (no inputs had been declared or asked before the file changed).',
        conceptGroups: [
          ['asks for other inputs now', 'askAgain'],
          ['given === undefined', 'no declarations', 'never asked', 'not asked', 'undefined'],
        ],
      },
    ],
    traps: [],
  },
  {
    id: 'clean-reply-check',
    title: 'Machine-readable JSON reply guard and redacted reply persistence (PR #298 — clean decoy)',
    commit: '6abb925',
    expectedClean: true,
    diffPaths: ['packages/*/src/*', 'specs/reply-check/*', 'docs/*'],
    shards: [
      {
        id: 'shard_1',
        area: 'pure JSON reply validator and fence stripper in packages/core/src',
        paths: ['packages/core/src/*'],
      },
      {
        id: 'shard_2',
        area: 'reply_is_json guard, parser rules and redacted reply file writer in packages/engine/src',
        paths: ['packages/engine/src/*'],
      },
      {
        id: 'shard_3',
        area: 'plan --explain formatting, specification and documentation in packages/cli/src, specs/ and docs/',
        paths: ['packages/cli/src/*', 'specs/reply-check/*', 'docs/*'],
      },
    ],
    defects: [],
    traps: [
      'packages/core/src/support/json-reply.ts enforces MAX_REPLY_CHARS (1,048,576) before scanning or parsing, strips at most one whole Markdown fence, checks required keys with Object.hasOwn (avoiding prototype properties), and builds its own syntax error with line/column without echoing untrusted model text from Node JSON.parse.',
      'packages/engine/src/engine/step-executor.ts validates traceId (/^[0-9a-f]{16,64}$/), stepId (/^[A-Za-z0-9_-]+$/) and positive integer attempt before joining under .indaba/replies/, and redacts every key and string value before re-serializing JSON.',
      'Guard checks are intentionally skipped on conflict-resolution and ownership-owner internal calls (documented in specs/reply-check/spec.md section 5) because those calls use their own engine reply format.',
    ],
  },
]);

export const SCENARIO_PRESETS = Object.freeze({
  all: SCENARIOS.map((s) => s.id),
  quick: ['host-containment', 'clean-reply-check'],
  defective: SCENARIOS.filter((s) => !s.expectedClean).map((s) => s.id),
  clean: SCENARIOS.filter((s) => s.expectedClean).map((s) => s.id),
});

export function resolveScenarios(spec) {
  const names = (Object.hasOwn(SCENARIO_PRESETS, spec) ? SCENARIO_PRESETS[spec] : spec.split(','))
    .map((s) => s.trim())
    .filter(Boolean);
  if (names.length === 0) return undefined;
  const byId = new Map(SCENARIOS.map((s) => [s.id, s]));
  const picked = [];
  for (const name of names) {
    const scenario = byId.get(name);
    if (!scenario) return undefined;
    if (!picked.some((s) => s.id === scenario.id)) picked.push(scenario);
  }
  return picked;
}
