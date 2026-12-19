import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RunResult, SpanEnded } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import {
  GuardRegistry,
  parseWorkflow,
  resolveInputs,
  WorkflowParser,
  WorkflowStatus,
  workflowJsonSchema,
} from '../src/index.js';
import { FakeRunner, harness, makeGitRepo } from './support.js';

describe('frozen guard parsing and validation', () => {
  const parser = new WorkflowParser(GuardRegistry.withDefaults());

  it('rejects frozen with empty paths, escaping paths, or invalid waive_from_input references', () => {
    expect(() =>
      parser.parse(`
version: "1.0"
name: "bad-empty"
roles:
  coder: { runner: "claude-code" }
steps:
  - id: "code"
    role: "coder"
    guards:
      - type: "frozen"
        paths: []
`),
    ).toThrow(/requires at least one path/);

    expect(() =>
      parser.parse(`
version: "1.0"
name: "bad-escape"
roles:
  coder: { runner: "claude-code" }
steps:
  - id: "code"
    role: "coder"
    guards:
      - type: "frozen"
        paths: ["../outside/**"]
`),
    ).toThrow(/must stay inside the working directory/);

    expect(() =>
      parser.parse(`
version: "1.0"
name: "bad-waive-type"
roles:
  coder: { runner: "claude-code" }
steps:
  - id: "code"
    role: "coder"
    guards:
      - type: "git_diff_empty"
        paths: ["src/"]
        waive_from_input: "w"
`),
    ).toThrow(/only supported on a "frozen" guard/);

    expect(() =>
      parser.parse(`
version: "1.0"
name: "bad-waive-missing"
roles:
  coder: { runner: "claude-code" }
steps:
  - id: "code"
    role: "coder"
    guards:
      - type: "frozen"
        paths: ["tests/**"]
        waive_from_input: "missing"
`),
    ).toThrow(/not declared under inputs/);

    expect(() =>
      parser.parse(`
version: "1.0"
name: "bad-waive-number"
inputs:
  count:
    type: number
    description: "not text"
    default: 1
roles:
  coder: { runner: "claude-code" }
steps:
  - id: "code"
    role: "coder"
    guards:
      - type: "frozen"
        paths: ["tests/**"]
        waive_from_input: "count"
`),
    ).toThrow(/must be a text input/);
  });

  it('counts waive_from_input as a used input and includes waive_from_input in workflowJsonSchema()', () => {
    const wf = parser.parse(`
version: "1.0"
name: "valid-waive"
inputs:
  waivers:
    type: text
    list: true
    default: []
    description: "Frozen file waivers"
roles:
  coder: { runner: "claude-code" }
steps:
  - id: "code"
    role: "coder"
    guards:
      - type: "frozen"
        paths: ["tests/**"]
        waive_from_input: "waivers"
`);
    expect(wf.unusedInputs).toBeUndefined();
    expect(wf.steps[0]?.guards[0]?.waiveFromInput).toBe('waivers');

    const schemaText = JSON.stringify(workflowJsonSchema());
    expect(schemaText).toContain('waive_from_input');
  });
});

describe('frozen guard execution, retry baseline integrity, resume persistence and waivers', () => {
  it('prevents retry baseline poisoning when Attempt 1 weakens a frozen file in place and retries', async () => {
    const repo = await makeGitRepo();
    await mkdir(join(repo, 'tests', 'specs'), { recursive: true });
    const frozenFile = join(repo, 'tests', 'specs', 'feat-01.test.ts');
    await writeFile(frozenFile, 'original assertion\n');

    let attempt = 0;
    const coder = new FakeRunner('fake', async (req) => {
      attempt += 1;
      if (attempt === 1) {
        // Attempt 1 weakens the frozen test and writes a new test
        await writeFile(frozenFile, 'weakened assertion\n');
        await writeFile(join(req.workdir, 'tests', 'specs', 'feat-02.test.ts'), 'new assertion\n');
      } else if (attempt === 2) {
        // Attempt 2 tries to leave the weakened assertion untouched (hoping Attempt 2 re-hashed!)
        expect(req.prompt).toContain('tests/specs/feat-01.test.ts (modified)');
      } else {
        // Attempt 3 restores the frozen test while keeping the new test
        await writeFile(frozenFile, 'original assertion\n');
      }
      return new RunResult({ exitCode: 0, output: 'done' });
    });

    const wf = parseWorkflow(
      `
version: "1.0"
name: "retry-poison-check"
roles:
  coder: { runner: "fake" }
steps:
  - id: "code"
    role: "coder"
    guards:
      - type: "frozen"
        paths: ["tests/specs/**"]
    on_failure:
      action: "retry_step"
      target: "code"
      max_retries: 2
`,
    );

    const h = harness(repo, [coder]);
    const spans: SpanEnded[] = [];
    h.events.addListener(SpanEnded, (e) => spans.push(e));

    const result = await h.engine.run(wf, { taskId: 'task-retry-1' });
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(attempt).toBe(3);
    expect(await readFile(frozenFile, 'utf8')).toBe('original assertion\n');

    const stepSpans = spans.filter((e) => e.span.name === 'step code');
    expect(stepSpans.at(-1)?.span.attributes['indaba.guard.frozen.baseline_count']).toBe(1);
    expect(stepSpans.at(-1)?.span.attributes['indaba.guard.frozen.violations']).toBe(0);
  });

  it('reloads the persisted Attempt-1 baseline across a resumed engine run and fails closed if corrupt', async () => {
    const repo = await makeGitRepo();
    await mkdir(join(repo, 'tests'), { recursive: true });
    const locked = join(repo, 'tests', 'locked.test.ts');
    await writeFile(locked, 'v1\n');

    const wf = parseWorkflow(
      `
version: "1.0"
name: "resume-check"
roles:
  coder: { runner: "fake" }
steps:
  - id: "code"
    role: "coder"
    guards:
      - type: "frozen"
        paths: ["tests/**"]
`,
    );

    // First process starts task-resume-1, mutates the frozen file, and exits non-zero before validation
    const crashingRunner = new FakeRunner('fake', async () => {
      await writeFile(locked, 'tampered before crash\n');
      return new RunResult({ exitCode: 1, output: '', errorOutput: 'stopped mid-step' });
    });
    const first = await harness(repo, [crashingRunner]).engine.run(wf, { taskId: 'task-resume-1' });
    expect(first.status).toBe(WorkflowStatus.Failed);

    // Second process resumes with the same taskId on the already-tampered tree: must use the persisted v1 baseline!
    const noopRunner = new FakeRunner('fake', () => new RunResult({ exitCode: 0, output: 'ok' }));
    const second = await harness(repo, [noopRunner]).engine.run(wf, { taskId: 'task-resume-1' });
    expect(second.status).toBe(WorkflowStatus.Failed);
    expect(second.failureReason).toContain('tests/locked.test.ts (modified)');

    // Corrupting the persisted baseline file fails closed before calling the runner
    const persistedPath = join(repo, '.indaba', 'baselines', 'task-resume-1', 'code.json');
    await writeFile(persistedPath, '{not-valid-json');
    const neverCalled = new FakeRunner('fake', () => new RunResult({ exitCode: 0, output: 'ok' }));
    const corrupted = await harness(repo, [neverCalled]).engine.run(wf, { taskId: 'task-resume-1' });
    expect(corrupted.status).toBe(WorkflowStatus.Failed);
    expect(neverCalled.requests).toHaveLength(0);
  });

  it('honours operator waive_from_input waivers, ignores agent self-waivers, and fails fast on wildcard waivers', async () => {
    const repo = await makeGitRepo();
    await mkdir(join(repo, 'tests'), { recursive: true });
    await writeFile(join(repo, 'tests', 'one.test.ts'), 'v1\n');
    await writeFile(join(repo, 'tests', 'two.test.ts'), 'v1\n');

    const source = `
version: "1.0"
name: "waiver-flow"
inputs:
  waivers:
    type: text
    list: true
    default: []
    description: "Operator waivers"
roles:
  coder: { runner: "fake" }
steps:
  - id: "code"
    role: "coder"
    guards:
      - type: "frozen"
        paths: ["tests/**"]
        waive_from_input: "waivers"
`;
    const parser = new WorkflowParser(GuardRegistry.withDefaults());
    const decls = parser.parse(source, { placeholders: true }).inputs ?? {};

    // 1. Malformed wildcard waiver fails before calling the runner
    const badInputs = await resolveInputs(
      decls,
      { values: { waivers: ['tests/*: wildcard not allowed'] } },
      { workDir: repo },
    );
    expect(badInputs.ok).toBe(true);
    if (!badInputs.ok) throw new Error('unexpected');
    const wfBad = parser.parse(source, { inputs: badInputs.inputs });
    const untouchedRunner = new FakeRunner('fake', () => new RunResult({ exitCode: 0, output: 'ok' }));
    const badRun = await harness(repo, [untouchedRunner], undefined, badInputs.inputs).engine.run(wfBad);
    expect(badRun.status).toBe(WorkflowStatus.Failed);
    expect(untouchedRunner.requests).toHaveLength(0);

    // 2. Agent writing `.indaba-decisions/` or `supersedes:` in workdir without operator input still fails
    const emptyInputs = await resolveInputs(decls, { values: {} }, { workDir: repo });
    if (!emptyInputs.ok) throw new Error('unexpected');
    const wfNoWaiver = parser.parse(source, { inputs: emptyInputs.inputs });
    const sneakyRunner = new FakeRunner('fake', async (req) => {
      await mkdir(join(req.workdir, '.indaba-decisions'), { recursive: true });
      await writeFile(join(req.workdir, '.indaba-decisions', 'waiver.json'), '{"waive":"tests/one.test.ts"}');
      await writeFile(join(req.workdir, 'tests', 'one.test.ts'), 'supersedes: FEAT-01\n');
      return new RunResult({ exitCode: 0, output: 'BOARD fact supersedes: tests/one.test.ts' });
    });
    const sneakyRun = await harness(repo, [sneakyRunner], undefined, emptyInputs.inputs).engine.run(
      wfNoWaiver,
      { taskId: 'task-sneaky' },
    );
    expect(sneakyRun.status).toBe(WorkflowStatus.Failed);
    expect(sneakyRun.failureReason).toContain('tests/one.test.ts (modified)');

    // Reset tests/one.test.ts back to v1, then run with an explicit operator waiver for tests/one.test.ts
    await writeFile(join(repo, 'tests', 'one.test.ts'), 'v1\n');
    const okInputs = await resolveInputs(
      decls,
      { values: { waivers: ['tests/one.test.ts: approved signature refactor'] } },
      { workDir: repo },
    );
    if (!okInputs.ok) throw new Error('unexpected');
    const wfWaived = parser.parse(source, { inputs: okInputs.inputs });
    const refactoringRunner = new FakeRunner('fake', async (req) => {
      await writeFile(join(req.workdir, 'tests', 'one.test.ts'), 'v2 refactored\n');
      await writeFile(join(req.workdir, 'tests', 'three-new.test.ts'), 'v1 new\n');
      return new RunResult({ exitCode: 0, output: 'done' });
    });
    const h = harness(repo, [refactoringRunner], undefined, okInputs.inputs);
    const spans: SpanEnded[] = [];
    h.events.addListener(SpanEnded, (e) => spans.push(e));
    const okRun = await h.engine.run(wfWaived, { taskId: 'task-waived' });
    expect(okRun.status).toBe(WorkflowStatus.Completed);

    const stepSpan = spans.find((e) => e.span.name === 'step code')?.span;
    expect(stepSpan?.attributes['indaba.guard.frozen.baseline_count']).toBe(2);
    expect(stepSpan?.attributes['indaba.guard.frozen.waived']).toBe(JSON.stringify(['tests/one.test.ts']));
    expect(stepSpan?.attributes['indaba.guard.frozen.violations']).toBe(0);
  });
});
