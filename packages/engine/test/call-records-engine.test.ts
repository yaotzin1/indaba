import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  RunnerUnavailableError,
  RunResult,
  SimpleEventDispatcher,
  type Span,
  SpanEnded,
  Tracer,
} from '@indaba/core';
import { describe, expect, it } from 'vitest';
import {
  type CallRecorder,
  CallRecordWriter,
  GitWorktreeManager,
  GuardRegistry,
  parseWorkflow,
  StepExecutor,
  WorkflowEngine,
} from '../src/index.js';
import {
  FakeRegistry,
  FakeRunner,
  FixedClock,
  harness,
  makeGitRepo,
  makeTempDir,
  SequenceIds,
} from './support.js';

// specs/agent-call-records, T-04: the executor records each agent call before its span ends.

const WORKFLOW = `
version: "1.0"
name: records
roles:
  a: {runner: work}
  b: {runner: work}
steps:
  - id: talk
    role: a
    consensus_with: [b]
    decision_type: consensus
    goal: GOAL
  - id: check
    runner: shell
    commands: ["echo ok"]
`;

async function run(handler: (call: number) => RunResult, withRecorder = true) {
  const repo = await makeGitRepo();
  const traces = await makeTempDir();
  const events = new SimpleEventDispatcher();
  const ended: { span: Span; onDisk: string | undefined }[] = [];
  events.addListener(SpanEnded, async (e) => {
    const file = e.span.attributes['indaba.reply.file'];
    ended.push({
      span: e.span,
      onDisk: typeof file === 'string' ? await readFile(join(traces, file), 'utf8') : undefined,
    });
  });
  const runners = new FakeRegistry([
    new FakeRunner('work', (_request, call) => handler(call)),
    new FakeRunner('shell', () => new RunResult({ exitCode: 0, output: 'ok' })),
  ]);
  const ids = new SequenceIds();
  const tracer = new Tracer(new FixedClock(), events, ids);
  const recorder: CallRecorder = new CallRecordWriter({ directory: traces, redact: (t) => t });
  const engine = new WorkflowEngine({
    executor: new StepExecutor({
      runners,
      guards: GuardRegistry.withDefaults(),
      tracer,
      events,
      ...(withRecorder ? { callRecords: recorder } : {}),
    }),
    tracer,
    events,
    workspaces: new GitWorktreeManager(repo),
    projectDir: repo,
    ids,
  });
  // A runner that throws something unforeseen ends the run by throwing; the spans are what is looked at.
  await engine.run(parseWorkflow(WORKFLOW)).catch(() => undefined);
  return {
    calls: ended.filter((e) => e.span.name.startsWith('invoke_agent')),
    others: ended.filter((e) => !e.span.name.startsWith('invoke_agent')),
  };
}

describe('recording agent calls (AC-01, AC-13)', () => {
  it('has each debate turn on disk when its span ends, and records no shell command', async () => {
    const { calls, others } = await run(
      (n) => new RunResult({ exitCode: 0, output: `AGREEMENT: turn ${n}` }),
    );
    expect(calls.map((c) => c.onDisk)).toEqual(['AGREEMENT: turn 1', 'AGREEMENT: turn 2']);
    expect(calls[0]?.span.attributes['indaba.tools.report']).toBe('unknown');
    expect(others.every((o) => o.span.attributes['indaba.tools.report'] === undefined)).toBe(true);
  });

  it('records a failed call and its retry, and says unknown for a call that threw', async () => {
    const { calls } = await run((n) => {
      if (n === 1) {
        return new RunResult({ exitCode: 1, output: 'first try' });
      }
      if (n === 2) {
        return new RunResult({ exitCode: 0, output: 'AGREEMENT: ok' });
      }
      throw new Error('broke');
    });
    expect(calls.map((c) => c.onDisk)).toEqual(['first try', 'AGREEMENT: ok', undefined]);
    expect(calls[2]?.span.attributes['indaba.tools.report']).toBe('unknown');
  });

  it('writes nothing and sets no attribute without a recorder', async () => {
    const { calls } = await run(() => new RunResult({ exitCode: 0, output: 'AGREEMENT: ok' }), false);
    expect(calls.map((c) => c.span.attributes['indaba.tools.report'])).toEqual([undefined, undefined]);
  });
});

describe('a fallback chain (AC-01)', () => {
  it('says unknown for the runner that could not run and records the one that did', async () => {
    const repo = await makeGitRepo();
    const traces = await makeTempDir();
    const spans: Span[] = [];
    const { engine, events } = harness(
      repo,
      [
        new FakeRunner('gone', () => {
          throw new RunnerUnavailableError('not installed');
        }),
        new FakeRunner('work', () => new RunResult({ exitCode: 0, output: 'from the fallback' })),
      ],
      undefined,
      undefined,
      new CallRecordWriter({ directory: traces, redact: (t) => t }),
    );
    events.addListener(SpanEnded, (e) => {
      spans.push(e.span);
    });
    await engine.run(
      parseWorkflow(`
version: "1.0"
name: chain
roles:
  a: {runner: [gone, work]}
steps:
  - id: build
    role: a
    goal: GOAL
`),
    );
    const calls = spans.filter((span) => span.name.startsWith('invoke_agent'));
    expect(calls.map((c) => [c.name, c.attributes['indaba.reply.file'] !== undefined])).toEqual([
      ['invoke_agent gone', false],
      ['invoke_agent work', true],
    ]);
    expect(calls[0]?.attributes['indaba.tools.report']).toBe('unknown');
  });
});
