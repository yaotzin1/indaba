import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BoardKind,
  BoardRecorded,
  RunResult,
  SimpleEventDispatcher,
  type Span,
  SpanEnded,
  SpanStarted,
  type StepDefinition,
  StepStatusChanged,
  Tracer,
  type WorkflowDefinition,
} from '@indaba/core';
import { describe, expect, it } from 'vitest';
import {
  BoardWriter,
  decideResume,
  GitWorktreeManager,
  GuardRegistry,
  JsonlSpanExporter,
  parseWorkflow,
  RunEventWriter,
  StepExecutor,
  StepOutcome,
  type StepRunOptions,
  sha256,
  WorkflowEngine,
  type WorkspaceManager,
} from '../src/index.js';
import { FakeRegistry, FakeRunner, FixedClock, makeGitRepo, SequenceIds } from './support.js';

/** An engine that writes the trace, event and board files a resume reads, as the command line composes it. */
function traced(repo: string, executorOf: (tracer: Tracer) => StepExecutor, workspaces?: WorkspaceManager) {
  const events = new SimpleEventDispatcher();
  const directory = join(repo, '.indaba', 'traces');
  const clock = new FixedClock();
  const exporter = new JsonlSpanExporter(directory);
  const stream = new RunEventWriter({ directory, clock });
  const board = new BoardWriter({ directory });
  events.addListener(SpanStarted, (event) => stream.onSpanStarted(event));
  events.addListener(SpanEnded, (event) => exporter.onSpanEnded(event));
  events.addListener(SpanEnded, (event) => stream.onSpanEnded(event));
  events.addListener(StepStatusChanged, (event) => stream.onStepStatus(event));
  events.addListener(BoardRecorded, (event) => board.onRecorded(event));
  const ids = new SequenceIds();
  const tracer = new Tracer(clock, events, ids);
  const engine = new WorkflowEngine({
    executor: executorOf(tracer),
    tracer,
    events,
    workspaces: workspaces ?? new GitWorktreeManager(repo),
    projectDir: repo,
    ids,
  });
  return { engine, directory };
}

const sourceOf = (text: string) => ({
  path: 'flow.yml',
  sha256: sha256(text),
  declared: parseWorkflow(text, { placeholders: true }),
});

const decide = (repo: string, runId: string, text: string) =>
  decideResume({
    projectDir: repo,
    runId,
    workflowSource: { bytes: Buffer.from(text), relativePath: 'flow.yml' },
    inputs: undefined,
  });

type Script = (step: StepDefinition, options: StepRunOptions) => boolean;

class ScriptedExecutor extends StepExecutor {
  constructor(
    private readonly script: Script,
    tracer: Tracer,
  ) {
    const idle = new FakeRunner('work', () => new RunResult({ exitCode: 0, output: '' }));
    super({ runners: new FakeRegistry([idle]), guards: GuardRegistry.withDefaults(), tracer });
  }

  override async run(
    step: StepDefinition,
    _workflow: WorkflowDefinition,
    _workdir: string,
    _span: Span,
    options: StepRunOptions = {},
  ): Promise<StepOutcome> {
    return this.script(step, options) ? StepOutcome.ok() : StepOutcome.failed('it failed');
  }

  override async validate(): Promise<StepOutcome> {
    return StepOutcome.ok();
  }
}

const TWO_STEPS = (isolation: string): string => `
version: "1.0"
name: two-steps
roles:
  worker: {runner: work}
steps:
  - {id: a, role: worker, goal: first${isolation}}
  - {id: b, role: worker, goal: second, depends_on: [a]}
`;

describe('resume: a workspace that cannot be recorded', () => {
  it('is refused rather than resumed without the changes of the reused steps', async () => {
    const repo = await makeGitRepo();
    const plain: WorkspaceManager = {
      create: async () => ({ path: () => repo, diff: async () => '', destroy: async () => undefined }),
    };
    const text = TWO_STEPS(', isolation: git_worktree');
    const { engine } = traced(
      repo,
      (tracer) => new ScriptedExecutor((step) => step.id === 'a', tracer),
      plain,
    );
    const run = await engine.run(parseWorkflow(text), { taskId: 'T1', source: sourceOf(text) });
    const decision = await decide(repo, run.traceId, text);
    expect(decision).toMatchObject({ resumable: false, refusal: { code: 'landing_too_large' } });
  });
});

describe('resume: the board', () => {
  it('carries over the accepted posts only and leaves the original file as it was', async () => {
    const repo = await makeGitRepo();
    const text = TWO_STEPS('');
    let label = 'first-run';
    const { engine, directory } = traced(
      repo,
      (tracer) =>
        new ScriptedExecutor((step, options) => {
          options.board?.post({
            stepId: step.id,
            attempt: options.attempt ?? 0,
            source: 'agent',
            sender: 'writer',
            kind: BoardKind.Note,
            text: `${step.id} ${label}`,
          });
          return step.id === 'a';
        }, tracer),
    );
    const workflow = parseWorkflow(text);
    const first = await engine.run(workflow, { taskId: 'T1', source: sourceOf(text) });
    const file = join(directory, `${first.traceId}.board.jsonl`);
    const before = await readFile(file);
    expect(before.toString('utf8')).toContain('b first-run');

    const decision = await decide(repo, first.traceId, text);
    if (!decision.resumable) {
      throw new Error(decision.refusal.message);
    }
    label = 'second-run';
    const second = await engine.run(workflow, {
      taskId: 'T2',
      source: sourceOf(text),
      resume: decision.start,
    });
    const carried = await readFile(join(directory, `${second.traceId}.board.jsonl`), 'utf8');
    expect(carried).toContain('a first-run');
    expect(carried).toContain('b second-run');
    expect(carried).not.toContain('b first-run');
    expect(carried).toContain(`"carried_from":"${first.traceId}"`);
    expect((await readFile(file)).equals(before)).toBe(true);
  });
});

describe('resume: retries', () => {
  it('starts with no failure text of the original and the full number of retries', async () => {
    const repo = await makeGitRepo();
    const text = `
version: "1.0"
name: retries
roles:
  worker: {runner: work}
steps:
  - {id: a, role: worker, goal: first, on_failure: {action: retry_step, target: a, max_retries: 2}}
`;
    const runner = new FakeRunner('work', (_request, call) => {
      const errorOutput = call <= 3 ? 'old-failure-text' : 'new-failure-text';
      return new RunResult({ exitCode: 1, output: '', errorOutput });
    });
    const { engine } = traced(
      repo,
      (tracer) =>
        new StepExecutor({
          runners: new FakeRegistry([runner]),
          guards: GuardRegistry.withDefaults(),
          tracer,
        }),
    );
    const workflow = parseWorkflow(text);
    const first = await engine.run(workflow, { taskId: 'T1', source: sourceOf(text) });
    expect(runner.requests).toHaveLength(3);
    expect(runner.requests[1]?.prompt).toContain('old-failure-text');

    const decision = await decide(repo, first.traceId, text);
    if (!decision.resumable) {
      throw new Error(decision.refusal.message);
    }
    await engine.run(workflow, { taskId: 'T2', source: sourceOf(text), resume: decision.start });
    expect(runner.requests).toHaveLength(6);
    expect(runner.requests[3]?.prompt).not.toContain('old-failure-text');
    expect(runner.requests[4]?.prompt).toContain('new-failure-text');
  });
});
