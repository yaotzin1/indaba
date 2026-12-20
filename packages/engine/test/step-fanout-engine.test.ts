import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type GraphExpander,
  RunResult,
  SimpleEventDispatcher,
  type Span,
  SpanEnded,
  StepStatus,
  StepStatusChanged,
  Tracer,
} from '@indaba/core';
import { describe, expect, it } from 'vitest';
import {
  GitWorktreeManager,
  GuardRegistry,
  parseWorkflow,
  StepExecutor,
  WorkflowEngine,
  WorkflowStatus,
} from '../src/index.js';
import { FakeRegistry, FakeRunner, FixedClock, makeGitRepo, SequenceIds } from './support.js';

// specs/step-fanout, slice 2: a template expands into instances when it is ready, dependants wait for every instance, and
// the expanded step completes when its instances have.

const FLAT = `version: "1.0"
name: t
roles:
  w: {runner: work}
artifacts:
  items: plan.json
steps:
  - {id: plan, role: w, goal: PLAN}
  - {id: build, role: w, goal: "BUILD \${{ item.name }}", for_each: items, depends_on: [plan]}
  - {id: ship, role: w, goal: SHIP, depends_on: [build]}
`;

interface Setup {
  readonly list?: string | undefined;
  readonly maxFanOut?: number;
  readonly maxParallelSteps?: number;
  readonly expanders?: readonly GraphExpander[];
  readonly expanderTimeoutSeconds?: number;
  readonly handler?: (goal: string, calls: number, repo: string) => RunResult | Promise<RunResult>;
}

async function run(workflow: string, setup: Setup = {}) {
  const repo = await makeGitRepo();
  const events = new SimpleEventDispatcher();
  const spans: Span[] = [];
  const moves: { id: string; to: string }[] = [];
  events.addListener(SpanEnded, (e) => {
    spans.push(e.span);
  });
  events.addListener(StepStatusChanged, (e) => {
    moves.push({ id: e.stepId, to: e.to });
  });
  const goals: string[] = [];
  const work = new FakeRunner('work', async (request, calls) => {
    const goal =
      request.prompt.match(/(PLAN|SHIP|BUILD [A-Za-z]+|[A-Z]{3,})/)?.[1] ?? request.prompt.slice(0, 12);
    goals.push(goal);
    const attempt = goals.filter((entry) => entry === goal).length;
    if (goal === 'PLAN' && setup.list !== undefined) {
      await writeFile(join(repo, 'plan.json'), setup.list);
    }
    return setup.handler?.(goal, attempt, repo) ?? new RunResult({ exitCode: 0, output: 'done' });
  });
  const ids = new SequenceIds();
  const tracer = new Tracer(new FixedClock(), events, ids);
  const engine = new WorkflowEngine({
    executor: new StepExecutor({
      runners: new FakeRegistry([work]),
      guards: GuardRegistry.withDefaults(),
      tracer,
      events,
    }),
    tracer,
    events,
    workspaces: new GitWorktreeManager(repo),
    projectDir: repo,
    ids,
    ...(setup.maxFanOut !== undefined ? { maxFanOut: setup.maxFanOut } : {}),
    ...(setup.maxParallelSteps !== undefined ? { maxParallelSteps: setup.maxParallelSteps } : {}),
    ...(setup.expanders !== undefined ? { graphExpanders: setup.expanders } : {}),
    ...(setup.expanderTimeoutSeconds !== undefined
      ? { expanderTimeoutSeconds: setup.expanderTimeoutSeconds }
      : {}),
  });
  const result = await engine.run(parseWorkflow(workflow));
  return { result, spans, moves, goals, repo };
}

const statusOf = (moves: readonly { id: string; to: string }[], id: string): string | undefined =>
  [...moves].reverse().find((move) => move.id === id)?.to;

describe('for_each in a run', () => {
  it('runs one instance per item, then the dependants, and completes the template', async () => {
    const { result, goals, moves } = await run(FLAT, {
      list: '[{"id":"a","name":"Alpha"},{"id":"b","name":"Beta"}]',
    });
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(goals).toEqual(['PLAN', 'BUILD Alpha', 'BUILD Beta', 'SHIP']);
    expect(statusOf(moves, 'build-a')).toBe(StepStatus.Completed);
    expect(statusOf(moves, 'build-b')).toBe(StepStatus.Completed);
    expect(statusOf(moves, 'build')).toBe(StepStatus.Completed);
    expect(moves.filter((move) => move.id === 'build').map((move) => move.to)).toEqual([
      StepStatus.Running,
      StepStatus.Validating,
      StepStatus.Completed,
    ]);
    expect(moves.findIndex((m) => m.id === 'ship' && m.to === StepStatus.Running)).toBeGreaterThan(
      moves.findIndex((m) => m.id === 'build' && m.to === StepStatus.Completed),
    );
  });

  it('runs the instances side by side when the limit allows', async () => {
    const { result, goals } = await run(FLAT, {
      list: '[{"id":"a","name":"Alpha"},{"id":"b","name":"Beta"}]',
      maxParallelSteps: 2,
    });
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(goals.slice(1, 3).sort()).toEqual(['BUILD Alpha', 'BUILD Beta']);
  });

  it('completes the template with no instances for an empty list and records a warning event', async () => {
    const { result, goals, spans } = await run(FLAT, { list: '[]' });
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(goals).toEqual(['PLAN', 'SHIP']);
    const root = spans.find((span) => span.name.startsWith('indaba.task'));
    expect(root?.events.map((event) => event.name)).toContain('indaba.expansion.empty');
  });

  it('records the digest and the count of the expansion on a span of its own', async () => {
    const { spans } = await run(FLAT, { list: '[{"id":"a","name":"Alpha"}]' });
    const expansion = spans.find((span) => span.name === 'expansion build');
    expect(expansion?.attributes['indaba.expansion.count']).toBe(1);
    expect(expansion?.attributes['indaba.expansion.digest']).toMatch(/^[0-9a-f]{64}$/);
    expect(expansion?.attributes['indaba.expander']).toBe('for_each');
  });

  it.each([
    ['a list that is missing', undefined, /missing/],
    ['text that does not parse', 'a: [b', /neither valid JSON nor valid YAML/],
    ['a list longer than the cap', '[{"id":"a","name":"x"},{"id":"b","name":"y"}]', /at most 1/],
    ['an item with no field the step uses', '[{"id":"a"}]', /no field "name"/],
  ])('fails the template for %s, and runs nothing after it', async (_name, list, message) => {
    const { result, goals, moves } = await run(FLAT, { list, maxFanOut: 1 });
    expect(result.status).toBe(WorkflowStatus.Failed);
    expect(result.failureReason).toMatch(message);
    expect(goals).toEqual(['PLAN']);
    expect(statusOf(moves, 'build')).toBe(StepStatus.Failed);
  });

  it('fails the run when an instance fails, and not the other way round', async () => {
    const { result, moves } = await run(FLAT, {
      list: '[{"id":"a","name":"Alpha"}]',
      handler: (goal) =>
        goal === 'BUILD Alpha'
          ? new RunResult({ exitCode: 1, output: 'broken' })
          : new RunResult({ exitCode: 0, output: 'ok' }),
    });
    expect(result.status).toBe(WorkflowStatus.Failed);
    expect(statusOf(moves, 'build-a')).toBe(StepStatus.Failed);
    expect(moves.some((move) => move.id === 'ship')).toBe(false);
  });
});

describe('a plugin expander', () => {
  const plan = `version: "1.0"
name: t
roles:
  w: {runner: work}
steps:
  - {id: first, role: w, goal: FIRST}
  - {id: grow, role: w, goal: GROW, depends_on: [first]}
  - {id: last, role: w, goal: LAST, depends_on: [grow]}
`;

  it('adds steps for the step it expands and none for the others', async () => {
    const expander: GraphExpander = {
      name: 'dup',
      expand: async (step) =>
        step.id === 'grow'
          ? {
              steps: [
                { ...step, id: 'grow-one', goal: 'ONE', dependsOn: ['first'] },
                { ...step, id: 'grow-two', goal: 'TWO', dependsOn: ['first'] },
              ],
            }
          : null,
    };
    const { result, goals } = await run(plan, { expanders: [expander] });
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(goals).toEqual(['FIRST', 'ONE', 'TWO', 'LAST']);
  });

  it('fails the expanded step when the expander throws, naming it', async () => {
    const expander: GraphExpander = {
      name: 'bad',
      expand: async (step) => {
        if (step.id === 'grow') {
          throw new Error('no luck');
        }
        return null;
      },
    };
    const { result, goals } = await run(plan, { expanders: [expander] });
    expect(result.status).toBe(WorkflowStatus.Failed);
    expect(result.failureReason).toMatch(/expander "bad" failed for step "grow": no luck/);
    expect(goals).toEqual(['FIRST']);
  });

  it('fails the expanded step when an expander answers too late', async () => {
    const expander: GraphExpander = {
      name: 'slow',
      expand: (step, context) =>
        step.id === 'grow'
          ? new Promise((_resolve, reject) => {
              context.signal.addEventListener('abort', () => reject(new Error('aborted')));
            })
          : Promise.resolve(null),
    };
    const { result } = await run(plan, { expanders: [expander], expanderTimeoutSeconds: 0.01 });
    expect(result.status).toBe(WorkflowStatus.Failed);
    expect(result.failureReason).toMatch(/slow/);
  });

  it('fails the expanded step when an expansion is not valid: a taken id, or more steps than the cap', async () => {
    const taken: GraphExpander = {
      name: 'taken',
      expand: async (step) =>
        step.id === 'grow' ? { steps: [{ ...step, id: 'last', dependsOn: ['first'] }] } : null,
    };
    const first = await run(plan, { expanders: [taken] });
    expect(first.result.status).toBe(WorkflowStatus.Failed);
    expect(first.result.failureReason).toMatch(/not valid.*already a step/);
    const many: GraphExpander = {
      name: 'many',
      expand: async (step) =>
        step.id === 'grow'
          ? {
              steps: [
                { ...step, id: 'x1', dependsOn: ['first'] },
                { ...step, id: 'x2', dependsOn: ['first'] },
              ],
            }
          : null,
    };
    const second = await run(plan, { expanders: [many], maxFanOut: 1 });
    expect(second.result.failureReason).toMatch(/at most 1/);
  });
});

describe('a retry of the template (AC-06)', () => {
  const RETRY = FLAT.replace(
    'for_each: items, depends_on: [plan]}',
    'for_each: items, depends_on: [plan], on_failure: {action: retry_step, target: build, max_retries: 1}}',
  );

  it('keeps an instance that is COMPLETED and unchanged, and runs the one that failed again', async () => {
    const { result, goals } = await run(RETRY, {
      list: '[{"id":"a","name":"Alpha"},{"id":"b","name":"Beta"}]',
      handler: (goal, calls) =>
        goal === 'BUILD Beta' && calls === 1
          ? new RunResult({ exitCode: 1, output: 'broken' })
          : new RunResult({ exitCode: 0, output: 'ok' }),
    });
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(goals.filter((goal) => goal === 'BUILD Alpha')).toHaveLength(1);
    expect(goals.filter((goal) => goal === 'BUILD Beta')).toHaveLength(2);
    expect(goals.at(-1)).toBe('SHIP');
  });

  it('reads the list again: an item that is gone is not run, a new one is', async () => {
    const { result, goals, moves } = await run(RETRY, {
      list: '[{"id":"a","name":"Alpha"},{"id":"b","name":"Beta"}]',
      handler: async (goal, calls, repo) => {
        if (goal === 'BUILD Beta' && calls === 1) {
          await writeFile(join(repo, 'plan.json'), '[{"id":"a","name":"Alpha"},{"id":"c","name":"Gamma"}]');
          return new RunResult({ exitCode: 1, output: 'broken' });
        }
        return new RunResult({ exitCode: 0, output: 'ok' });
      },
    });
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(goals.filter((goal) => goal === 'BUILD Alpha')).toHaveLength(1);
    expect(goals).toContain('BUILD Gamma');
    expect(goals.filter((goal) => goal === 'BUILD Beta')).toHaveLength(1);
    expect(statusOf(moves, 'build-c')).toBe(StepStatus.Completed);
    expect(result.steps['build-b']).toBeUndefined();
  });
});

describe('the guards of a template (specs/step-fanout, AC-08a)', () => {
  const GUARDED = `version: "1.0"
name: t
roles:
  w: {runner: work}
artifacts:
  items: plan.json
steps:
  - {id: plan, role: w, goal: PLAN}
  - id: build
    role: w
    goal: "BUILD \${{ item.name }}"
    for_each: items
    depends_on: [plan]
    guards:
      - {type: git_diff_empty, paths: ["src/\${{ item.id }}/"]}
  - {id: ship, role: w, goal: SHIP, depends_on: [build]}
`;

  it('runs the template guards on every instance and none on the template itself', async () => {
    const { result, moves } = await run(GUARDED, {
      list: '[{"id":"a","name":"Alpha"},{"id":"b","name":"Beta"}]',
      handler: async (goal, _attempt, repo) => {
        if (goal === 'BUILD Beta') {
          await mkdir(join(repo, 'src', 'b'), { recursive: true });
          await writeFile(join(repo, 'src', 'b', 'x.txt'), 'changed');
        }
        return new RunResult({ exitCode: 0, output: 'done' });
      },
    });
    expect(result.status).toBe(WorkflowStatus.Failed);
    expect(statusOf(moves, 'build-a')).toBe(StepStatus.Completed);
    expect(statusOf(moves, 'build-b')).toBe(StepStatus.Failed);
    expect(statusOf(moves, 'build')).toBe(StepStatus.Failed);
    expect(moves.some((move) => move.id === 'ship' && move.to === StepStatus.Running)).toBe(false);
  });
});
