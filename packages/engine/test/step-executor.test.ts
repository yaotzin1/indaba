import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  createRedactor,
  DecisionType,
  GuardResult,
  Isolation,
  McpPolicy,
  PricingTable,
  type Runner,
  RunnerError,
  type RunRequest,
  RunResult,
  SimpleEventDispatcher,
  type Span,
  SpanEnded,
  SpanStarted,
  type StepDefinition,
  StepOutput,
  StepThought,
  TokenUsage,
  Tracer,
  type WorkflowDefinition,
} from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { GuardRegistry, StepExecutor, StepOutcome } from '../src/index.js';
import { FakeRegistry, FakeRunner, FixedClock, makeTempDir, SequenceIds } from './support.js';

const ok = (output = 'ok'): RunResult => new RunResult({ exitCode: 0, output });

function step(overrides: Partial<StepDefinition> & { id: string }): StepDefinition {
  return {
    goal: '',
    dependsOn: [],
    inputArtifacts: [],
    outputs: [],
    commands: [],
    guards: [],
    isolation: Isolation.None,
    consensusWith: [],
    mcp: [],
    ...overrides,
  };
}

function workflow(steps: StepDefinition[], extra: Partial<WorkflowDefinition> = {}): WorkflowDefinition {
  return {
    version: '1.0',
    name: 't',
    artifacts: {},
    roles: {
      a: { name: 'a', runner: 'agent', mcp: [] },
      b: { name: 'b', runner: 'other', model: 'm-b', mcp: [] },
    },
    steps,
    mcpServers: {},
    defaultMcpPolicy: McpPolicy.Required,
    ...extra,
  };
}

async function fixture(runners: readonly Runner[], guards = new GuardRegistry()) {
  const tracer = new Tracer(new FixedClock(), new SimpleEventDispatcher(), new SequenceIds());
  const executor = new StepExecutor({ runners: new FakeRegistry(runners), guards, tracer });
  const span = await tracer.startTrace('root');
  return { executor, tracer, span };
}

function capable(
  name: string,
  capability: string,
  seen: RunRequest[] = [],
): Runner & { mcpCapability(): string } {
  return {
    name,
    mcpCapability: () => capability,
    run: async (request) => {
      seen.push(request);
      return ok('AGREEMENT: fine');
    },
  };
}

describe('StepExecutor.run', () => {
  it('runs shell commands, streaming output, and reports the failing one', async () => {
    const chunks: string[] = [];
    const shell = new FakeRunner('shell', (request) => {
      request.onOutput?.(`ran ${request.prompt}`);
      return request.prompt === 'bad'
        ? new RunResult({ exitCode: 3, output: '', errorOutput: 'boom' })
        : ok();
    });
    const { executor, span } = await fixture([shell]);
    const wf = workflow([]);

    const good = await executor.run(step({ id: 's', runner: 'shell', commands: ['one'] }), wf, '.', span, {
      onOutput: (c) => chunks.push(c),
    });
    const bad = await executor.run(
      step({ id: 's', runner: 'shell', commands: ['one', 'bad', 'never'] }),
      wf,
      '.',
      span,
    );

    expect(good.ok).toBe(true);
    expect(chunks).toEqual(['ran one']);
    expect(bad.ok).toBe(false);
    expect(bad.feedback).toContain('`bad` exited with code 3');
    expect(bad.feedback).toContain('boom');
    expect(shell.requests.map((r) => r.prompt)).toEqual(['one', 'one', 'bad']);
  });

  it('runs an agent step through a plain runner without a role', async () => {
    const agent = new FakeRunner('plain', () => ok());
    const { executor, span } = await fixture([agent]);

    const outcome = await executor.run(
      step({ id: 's', runner: 'plain', goal: 'g' }),
      workflow([]),
      '.',
      span,
    );

    expect(outcome.ok).toBe(true);
    expect(agent.requests[0]?.model).toBeUndefined();
    expect(agent.requests[0]?.prompt).toContain('# Role: agent');
  });

  it('fails an agent step that names neither role nor runner', async () => {
    const { executor, span } = await fixture([]);

    const outcome = await executor.run(step({ id: 's' }), workflow([]), '.', span);

    expect(outcome.ok).toBe(false);
    expect(outcome.feedback).toContain('neither role nor runner');
  });

  it('fails when a role names an unknown runner', async () => {
    const { executor, span } = await fixture([]);

    const outcome = await executor.run(step({ id: 's', role: 'a' }), workflow([]), '.', span);

    expect(outcome.ok).toBe(false);
    expect(outcome.feedback).toContain('Unknown runner "agent"');
  });

  it('reports a failing agent with the tail of its error', async () => {
    const agent = new FakeRunner(
      'agent',
      () => new RunResult({ exitCode: 9, output: '', errorOutput: 'it broke' }),
    );
    const { executor, span } = await fixture([agent]);

    const outcome = await executor.run(step({ id: 's', role: 'a' }), workflow([]), '.', span);

    expect(outcome.ok).toBe(false);
    expect(outcome.feedback).toContain('Runner agent exited with code 9.');
    expect(outcome.feedback).toContain('it broke');
  });

  it('records usage against the role model, preferring the model the runner reports', async () => {
    const usage = new TokenUsage(10, 5);
    const first = new FakeRunner('other', () => new RunResult({ exitCode: 0, output: '', usage }));
    const second = new FakeRunner(
      'agent',
      () => new RunResult({ exitCode: 0, output: '', usage, model: 'reported' }),
    );
    const third = new FakeRunner('plain', () => new RunResult({ exitCode: 0, output: '', usage }));
    const spans: Span[] = [];
    const tracer = new Tracer(new FixedClock(), new SimpleEventDispatcher(), new SequenceIds());
    const original = tracer.endSpan.bind(tracer);
    tracer.endSpan = async (span, status, message) => {
      spans.push(span);
      await original(span, status, message);
    };
    const executor = new StepExecutor({
      runners: new FakeRegistry([first, second, third]),
      guards: new GuardRegistry(),
      tracer,
    });
    const root = await tracer.startTrace('root');
    const wf = workflow([]);

    await executor.run(step({ id: 's', role: 'b' }), wf, '.', root);
    await executor.run(step({ id: 's', role: 'a' }), wf, '.', root);
    await executor.run(step({ id: 's', runner: 'plain' }), wf, '.', root);

    expect(spans[0]?.attributes[Tracer.ATTR_MODEL]).toBe('m-b');
    expect(spans[0]?.attributes[Tracer.ATTR_RESPONSE_MODEL]).toBeUndefined();
    expect(spans[1]?.attributes[Tracer.ATTR_MODEL]).toBeUndefined();
    expect(spans[1]?.attributes[Tracer.ATTR_RESPONSE_MODEL]).toBe('reported');
    expect(spans[2]?.attributes[Tracer.ATTR_MODEL]).toBeUndefined();
    expect(spans[2]?.attributes[Tracer.ATTR_INPUT_TOKENS]).toBeUndefined();
    expect(spans[0]?.attributes['indaba.exit_code']).toBe(0);
  });

  it('keeps the model asked for and the one that ran, and prices the one that ran (specs/model-mismatch-notice)', async () => {
    const usage = new TokenUsage(1_000_000, 0);
    const swapped = new FakeRunner(
      'other',
      () => new RunResult({ exitCode: 0, output: 'done', usage, model: 'claude-sonnet-5-5' }),
    );
    const silent = new FakeRunner(
      'agent',
      () => new RunResult({ exitCode: 0, output: 'done', model: 'x-1' }),
    );
    const spans: Span[] = [];
    const tracer = new Tracer(
      new FixedClock(),
      new SimpleEventDispatcher(),
      new SequenceIds(),
      new PricingTable({ 'claude-sonnet-5-5': { input: 3, output: 15 }, 'm-b': { input: 1, output: 1 } }),
    );
    const original = tracer.endSpan.bind(tracer);
    tracer.endSpan = async (span, status, message) => {
      spans.push(span);
      await original(span, status, message);
    };
    const executor = new StepExecutor({
      runners: new FakeRegistry([swapped, silent]),
      guards: new GuardRegistry(),
      tracer,
    });
    const root = await tracer.startTrace('root');
    const wf = workflow([], {
      roles: {
        a: { name: 'a', runner: 'agent', model: 'x', mcp: [] },
        b: { name: 'b', runner: 'other', model: 'm-b', mcp: [] },
      },
    });

    const outcome = await executor.run(step({ id: 's', role: 'b' }), wf, '.', root);
    await executor.run(step({ id: 't', role: 'a' }), wf, '.', root);

    expect(outcome.ok).toBe(true);
    expect(spans[0]?.attributes[Tracer.ATTR_MODEL]).toBe('m-b');
    expect(spans[0]?.attributes[Tracer.ATTR_RESPONSE_MODEL]).toBe('claude-sonnet-5-5');
    expect(spans[0]?.attributes[Tracer.ATTR_COST_USD]).toBe(3);
    // No usage reported: both models are still kept.
    expect(spans[1]?.attributes[Tracer.ATTR_MODEL]).toBe('x');
    expect(spans[1]?.attributes[Tracer.ATTR_RESPONSE_MODEL]).toBe('x-1');
  });

  it('rethrows what is not an Indaba error and reports cancellation when aborted', async () => {
    const exploding = new FakeRunner('agent', () => {
      throw new TypeError('bug');
    });
    const { executor, span } = await fixture([exploding]);
    const wf = workflow([]);

    await expect(executor.run(step({ id: 's', role: 'a' }), wf, '.', span)).rejects.toThrow(TypeError);

    const controller = new AbortController();
    controller.abort();
    const cancelled = await executor.run(step({ id: 's', role: 'a' }), wf, '.', span, {
      signal: controller.signal,
    });
    expect(cancelled.cancelled).toBe(true);
    expect(exploding.requests).toHaveLength(1);
  });

  it('turns an Indaba error from the runner into a failed step', async () => {
    const failing = new FakeRunner('agent', () => {
      throw new RunnerError('cannot start');
    });
    const { executor, span } = await fixture([failing]);

    const outcome = await executor.run(step({ id: 's', role: 'a' }), workflow([]), '.', span);

    expect(outcome.feedback).toBe('cannot start');
  });

  it('fails a step before running it when a required MCP server is unavailable', async () => {
    const bare = new FakeRunner('agent', () => ok());
    const { executor, span } = await fixture([bare]);
    const wf = workflow([], { mcpServers: { docs: { name: 'docs', command: 'run', args: [], env: {} } } });

    const outcome = await executor.run(step({ id: 's', role: 'a', mcp: ['docs'] }), wf, '.', span);

    expect(outcome.ok).toBe(false);
    expect(outcome.feedback).toContain('No runner could run');
    expect(outcome.feedback).toContain('agent: Required MCP server(s) unavailable: docs');
    expect(bare.requests).toHaveLength(0);
  });

  it('records MCP names on the span, appending across calls and never the definition', async () => {
    const seen: RunRequest[] = [];
    const { executor, span } = await fixture([
      capable('agent', 'injected', seen),
      capable('other', 'agent_managed'),
    ]);
    const docs = { name: 'docs', command: 'run', args: [], env: { K: 'v' } };
    const wf = workflow([], { mcpServers: { docs, more: { ...docs, name: 'more' } } });

    await executor.run(step({ id: 's', role: 'a', mcp: ['docs'] }), wf, '.', span);
    await executor.run(step({ id: 's', role: 'a', mcp: ['more'] }), wf, '.', span);
    await executor.run(step({ id: 's', role: 'b', mcp: ['docs'] }), wf, '.', span);

    expect(span.attributes['indaba.mcp.servers']).toBe('docs,more');
    expect(span.attributes['indaba.mcp.assumed']).toBe('docs');
    expect(JSON.stringify(span.attributes)).not.toContain('"v"');
    expect(seen[0]?.mcpServers?.map((d) => d.name)).toEqual(['docs']);
  });
});

describe('StepExecutor consensus', () => {
  it('debates with the declared topic, artifacts and a model per role', async () => {
    const a = new FakeRunner('agent', () => ok('AGREEMENT: fine'));
    const b = new FakeRunner('other', () => ok('AGREEMENT: fine'));
    const { executor, span } = await fixture([a, b]);

    const outcome = await executor.run(
      step({
        id: 's',
        role: 'a',
        goal: 'Decide X',
        consensusWith: ['b'],
        inputArtifacts: ['spec.md', 'plan.md'],
        decisionType: DecisionType.Consensus,
      }),
      workflow([]),
      await makeTempDir(),
      span,
    );

    expect(outcome.ok).toBe(true);
    expect(a.requests[0]?.prompt).toContain('Decide X');
    expect(a.requests[0]?.prompt).toContain('Relevant artifacts:\n- spec.md\n- plan.md');
    expect(a.requests[0]?.model).toBeUndefined();
    expect(b.requests[0]?.model).toBe('m-b');
    expect(span.attributes['indaba.consensus.rounds']).toBeGreaterThan(0);
  });

  it('uses a default topic, defaults the decision type and works without a step role', async () => {
    const b = new FakeRunner('other', () => ok('AGREEMENT: fine'));
    const { executor, span } = await fixture([b]);

    const outcome = await executor.run(
      step({ id: 's', consensusWith: ['b'] }),
      workflow([]),
      await makeTempDir(),
      span,
    );

    expect(outcome.ok).toBe(true);
    expect(b.requests[0]?.prompt).toContain('Review the work produced so far');
    expect(b.requests[0]?.prompt).not.toContain('Relevant artifacts');
  });

  it('escalates when no consensus is reached', async () => {
    const a = new FakeRunner('agent', () => ok('OBJECTION: no'));
    const { executor, span } = await fixture([a]);

    const outcome = await executor.run(
      step({ id: 's', role: 'a', decisionType: DecisionType.Consensus }),
      workflow([]),
      await makeTempDir(),
      span,
    );

    expect(outcome.escalate).toBe(true);
    expect(outcome.feedback).toContain('No consensus');
  });

  it('fails the step when a participant needs an MCP server its runner cannot provide', async () => {
    const a = new FakeRunner('agent', () => ok('AGREEMENT: fine'));
    const { executor, span } = await fixture([a]);
    const wf = workflow([], { mcpServers: { docs: { name: 'docs', command: 'run', args: [], env: {} } } });

    const outcome = await executor.run(
      step({ id: 's', role: 'a', mcp: ['docs'], decisionType: DecisionType.Consensus }),
      wf,
      await makeTempDir(),
      span,
    );

    expect(outcome.ok).toBe(false);
    expect(outcome.feedback).toContain('step "s", role "a": docs');
  });
});

describe('StepExecutor.validate and resolvePath', () => {
  it('passes with the outputs present and every guard satisfied', async () => {
    const dir = await makeTempDir();
    await mkdir(join(dir, 'out'));
    await writeFile(join(dir, 'out', 'a.txt'), 'x');
    const guards = new GuardRegistry().register({ type: 'pass', check: async () => GuardResult.pass() });
    const { executor } = await fixture([], guards);

    const outcome = await executor.validate(
      step({ id: 's', outputs: ['out/a.txt', '/out\\a.txt'], guards: [{ type: 'pass', paths: [] }] }),
      dir,
    );

    expect(outcome.ok).toBe(true);
  });

  it('names the guard that failed, with its message', async () => {
    const dir = await makeTempDir();
    const guards = new GuardRegistry().register({
      type: 'deny',
      check: async () => GuardResult.fail('nope'),
    });
    const { executor } = await fixture([], guards);

    const outcome = await executor.validate(step({ id: 's', guards: [{ type: 'deny', paths: [] }] }), dir);

    expect(outcome).toEqual(StepOutcome.failed('Guard deny failed: nope'));
  });

  it('refuses outputs that are missing, directories, escaping or poisoned', async () => {
    const dir = await makeTempDir();
    await mkdir(join(dir, 'folder'));
    const { executor } = await fixture([]);

    for (const output of ['missing.txt', 'folder', '../outside.txt', `bad${String.fromCharCode(0)}name`]) {
      const outcome = await executor.validate(step({ id: 's', outputs: [output] }), dir);
      expect(outcome.ok, output).toBe(false);
    }
  });

  it('resolves nothing for a working directory that does not exist', async () => {
    const dir = await makeTempDir();
    const { executor } = await fixture([]);

    expect(await executor.resolvePath(join(dir, 'gone'), 'a.txt')).toBeUndefined();
    expect(await executor.resolvePath(dir, 'new/a.txt')).toBe(join(dir, 'new', 'a.txt'));
  });

  it('refuses a symlink that leads out of the working directory', async () => {
    const dir = await makeTempDir();
    const outside = await makeTempDir();
    await writeFile(join(outside, 'secret.txt'), 'x');
    try {
      await symlink(outside, join(dir, 'link'), 'junction');
    } catch {
      return; // the platform does not allow creating links here
    }
    const { executor } = await fixture([]);

    expect(await executor.resolvePath(dir, 'link/secret.txt')).toBeUndefined();
  });

  it('refuses a file that does not exist yet behind a symlink that leads out', async () => {
    const dir = await makeTempDir();
    const outside = await makeTempDir();
    await writeFile(join(outside, 'secret.txt'), 'x');
    try {
      await symlink(outside, join(dir, 'link'), 'junction');
    } catch {
      return; // the platform does not allow creating links here
    }
    const { executor } = await fixture([]);

    expect(await executor.resolvePath(dir, 'link/new/reply.json')).toBeUndefined();
  });
});

describe('StepExecutor: streamed output as events', () => {
  async function withEvents(runner: Runner) {
    const events = new SimpleEventDispatcher();
    const outputs: StepOutput[] = [];
    events.addListener(StepOutput, (e) => {
      outputs.push(e);
    });
    const spans: Span[] = [];
    events.addListener(SpanStarted, (e) => {
      spans.push(e.span);
    });
    const tracer = new Tracer(new FixedClock(), events, new SequenceIds());
    const executor = new StepExecutor({
      runners: new FakeRegistry([runner]),
      guards: new GuardRegistry(),
      tracer,
      events,
    });
    const root = await tracer.startTrace('root');
    return { executor, root, outputs, spans };
  }

  const streamer = (chunks: string[]): FakeRunner =>
    new FakeRunner('agent', (request) => {
      for (const chunk of chunks) {
        request.onOutput?.(chunk);
      }
      return ok();
    });

  it('dispatches one event per chunk, in order, tagged with the span of the runner call', async () => {
    const { executor, root, outputs, spans } = await withEvents(streamer(['one', 'two', 'three']));

    await executor.run(step({ id: 's', role: 'a' }), workflow([]), '.', root);
    await Promise.resolve();

    const invoked = spans.find((s) => s.name === 'invoke_agent agent');
    expect(invoked).toBeDefined();
    expect(outputs.map((o) => [o.seq, o.text])).toEqual([
      [0, 'one'],
      [1, 'two'],
      [2, 'three'],
    ]);
    for (const output of outputs) {
      expect(output.traceId).toBe(root.traceId);
      expect(output.spanId).toBe(invoked?.spanId);
    }
  });

  it('numbers the chunks of each runner call from zero', async () => {
    const { executor, root, outputs } = await withEvents(streamer(['x']));

    await executor.run(step({ id: 's', role: 'a' }), workflow([]), '.', root);
    await executor.run(step({ id: 's', role: 'a' }), workflow([]), '.', root);
    await Promise.resolve();

    expect(outputs.map((o) => o.seq)).toEqual([0, 0]);
    expect(new Set(outputs.map((o) => o.spanId)).size).toBe(2);
  });

  it('still hands every chunk to the sink the caller gave', async () => {
    const { executor, root, outputs } = await withEvents(streamer(['a', 'b']));
    const seen: string[] = [];

    await executor.run(step({ id: 's', role: 'a' }), workflow([]), '.', root, {
      onOutput: (c) => seen.push(c),
    });
    await Promise.resolve();

    expect(seen).toEqual(['a', 'b']);
    expect(outputs.map((o) => o.text)).toEqual(['a', 'b']);
  });

  it('covers a shell step too', async () => {
    const shell = new FakeRunner('shell', (request) => {
      request.onOutput?.('built\n');
      return ok();
    });
    const { executor, root, outputs } = await withEvents(shell);

    const outcome = await executor.run(
      step({ id: 's', runner: 'shell', commands: ['make'] }),
      workflow([]),
      '.',
      root,
    );
    await Promise.resolve();

    expect(outcome.ok).toBe(true);
    expect(outputs.map((o) => o.text)).toEqual(['built\n']);
  });

  it('adds nothing, and leaves the runner without a sink, when there is no dispatcher and no caller sink', async () => {
    const requests: RunRequest[] = [];
    const runner = new FakeRunner('agent', (request) => {
      requests.push(request);
      return ok();
    });
    const { executor, span } = await fixture([runner]);

    await executor.run(step({ id: 's', role: 'a' }), workflow([]), '.', span);

    expect(requests[0]?.onOutput).toBeUndefined();
  });

  it('passes the caller sink through unchanged when there is no dispatcher', async () => {
    const requests: RunRequest[] = [];
    const runner = new FakeRunner('agent', (request) => {
      requests.push(request);
      return ok();
    });
    const { executor, span } = await fixture([runner]);
    const sink = (_chunk: string): void => undefined;

    await executor.run(step({ id: 's', role: 'a' }), workflow([]), '.', span, { onOutput: sink });

    expect(requests[0]?.onOutput).toBe(sink);
  });
});

describe('StepExecutor: streamed output is redacted as a stream (specs/logging, AC-26 to AC-28)', () => {
  // Built from parts, so no file holds anything shaped like a credential.
  const secret = ['engine', 'stream', 'secret'].join('-');
  const redact = createRedactor({ environment: { ENGINE_TOKEN: secret } });

  async function redacting(runner: Runner, options: { redact?: (text: string) => string } = { redact }) {
    const events = new SimpleEventDispatcher();
    const seen: { kind: 'output' | 'thought' | 'ended'; text: string; seq: number }[] = [];
    events.addListener(StepOutput, (e) => {
      seen.push({ kind: 'output', text: e.text, seq: e.seq });
    });
    events.addListener(StepThought, (e) => {
      seen.push({ kind: 'thought', text: e.text, seq: e.seq });
    });
    events.addListener(SpanEnded, (e) => {
      if (e.span.name === 'invoke_agent agent') {
        seen.push({ kind: 'ended', text: '', seq: 0 });
      }
    });
    const tracer = new Tracer(new FixedClock(), events, new SequenceIds());
    const executor = new StepExecutor({
      runners: new FakeRegistry([runner]),
      guards: new GuardRegistry(),
      tracer,
      events,
      ...options,
    });
    const root = await tracer.startTrace('root');
    const caller: string[] = [];
    const run = () =>
      executor.run(step({ id: 's', role: 'a' }), workflow([]), '.', root, {
        onOutput: (text) => caller.push(text),
      });
    return { run, seen, caller };
  }

  const texts = (seen: { kind: string; text: string }[], kind: string): string =>
    seen
      .filter((e) => e.kind === kind)
      .map((e) => e.text)
      .join('');

  it('gives events and the caller no part of a credential split across chunks, in output or reasoning', async () => {
    const runner = new FakeRunner('agent', (request) => {
      request.onOutput?.(`key ${secret.slice(0, 5)}`);
      request.onThought?.(secret.slice(0, 9));
      request.onOutput?.(`${secret.slice(5)}\nlast ${secret.slice(0, 3)}`);
      request.onThought?.(secret.slice(9));
      // A control sequence inside the credential would otherwise hide it from the redaction.
      request.onOutput?.(`\u001b[0m${secret.slice(3)}`);
      return ok();
    });
    const t = await redacting(runner);

    await t.run();

    expect(texts(t.seen, 'output')).toBe('key [redacted]\nlast [redacted]');
    expect(texts(t.seen, 'thought')).toBe('[redacted]');
    expect(t.caller.join('')).toBe('key [redacted]\nlast [redacted]');
    expect(t.seen.filter((e) => e.kind === 'output').map((e) => e.seq)).toEqual([0, 1]);
    // What was held is delivered before the call's span ends.
    expect(t.seen.at(-1)?.kind).toBe('ended');
  });

  it('delivers what is held when the runner throws, and nothing that arrives afterwards', async () => {
    let late: ((chunk: string) => void) | undefined;
    const runner = new FakeRunner('agent', (request) => {
      late = request.onOutput;
      request.onOutput?.('partial');
      throw new RunnerError('broke');
    });
    const t = await redacting(runner);

    await t.run().catch(() => undefined);
    late?.('after the end\n');

    expect(texts(t.seen, 'output')).toBe('partial');
  });

  it('drops text that cannot be redacted', async () => {
    const runner = new FakeRunner('agent', (request) => {
      request.onOutput?.('line\n');
      return ok();
    });
    const t = await redacting(runner, {
      redact: (text) => {
        if (text.startsWith('line')) {
          throw new Error('no');
        }
        return text;
      },
    });

    await t.run();

    expect(texts(t.seen, 'output')).toBe('');
  });
});

describe('StepExecutor: cost on the span', () => {
  async function costOf(result: RunResult, model?: string): Promise<unknown> {
    const events = new SimpleEventDispatcher();
    const ended: Span[] = [];
    events.addListener(SpanEnded, (e) => {
      ended.push(e.span);
    });
    const tracer = new Tracer(new FixedClock(), events, new SequenceIds(), PricingTable.defaults());
    const runner = new FakeRunner('agent', () => result);
    const executor = new StepExecutor({
      runners: new FakeRegistry([runner]),
      guards: new GuardRegistry(),
      tracer,
    });
    const root = await tracer.startTrace('root');
    const wf = workflow([], {
      roles: { a: { name: 'a', runner: 'agent', ...(model === undefined ? {} : { model }), mcp: [] } },
    });

    await executor.run(step({ id: 's', role: 'a' }), wf, '.', root);

    return ended.find((s) => s.name === 'invoke_agent agent')?.attributes[Tracer.ATTR_COST_USD];
  }

  it('records a cost the runner reported when there is nothing to work one out from', async () => {
    expect(await costOf(new RunResult({ exitCode: 0, output: '', reportedCostUsd: 0.42 }))).toBe(0.42);
  });

  it('records a reported cost of zero, which is a real answer and not a missing one', async () => {
    expect(await costOf(new RunResult({ exitCode: 0, output: '', reportedCostUsd: 0 }))).toBe(0);
  });

  it('records nothing when the runner reported no cost and there is no usage to price', async () => {
    expect(await costOf(new RunResult({ exitCode: 0, output: '' }))).toBeUndefined();
  });

  it('replaces the cost worked out from the pricing table with the one the runner reported', async () => {
    const priced = await costOf(
      new RunResult({ exitCode: 0, output: '', usage: new TokenUsage(1000, 1000), reportedCostUsd: 99 }),
      'anthropic/claude-3.7-sonnet',
    );
    expect(priced).toBe(99); // the table would have said 0.018
  });

  it('uses a reported cost when the model is not in the pricing table', async () => {
    const reported = await costOf(
      new RunResult({ exitCode: 0, output: '', usage: new TokenUsage(10, 10), reportedCostUsd: 0.5 }),
      'some-unpriced-model',
    );
    expect(reported).toBe(0.5);
  });
});

describe('StepExecutor: a credential never reaches a failure message or a span', () => {
  // Built from pieces so the repository's security audit does not mistake this file for a leak.
  const SECRET = ['canary', 'key', '0123456789'].join('-');
  const redact = (text: string): string => text.split(SECRET).join('[redacted]');

  async function withSpans(runner: Runner, guards = new GuardRegistry()) {
    const events = new SimpleEventDispatcher();
    const started: Span[] = [];
    const ended: Span[] = [];
    events.addListener(SpanStarted, (e) => {
      started.push(e.span);
    });
    events.addListener(SpanEnded, (e) => {
      ended.push(e.span);
    });
    const tracer = new Tracer(new FixedClock(), events, new SequenceIds());
    const executor = new StepExecutor({
      runners: new FakeRegistry([runner]),
      guards,
      tracer,
      events,
      redact,
    });
    const root = await tracer.startTrace('root');
    return { executor, root, started, ended };
  }

  const everything = (spans: readonly Span[]): string => JSON.stringify(spans);

  it('redacts a failing command and its error output, in the outcome and on the span', async () => {
    const shell = new FakeRunner(
      'shell',
      async () => new RunResult({ exitCode: 3, output: '', errorOutput: `token rejected: ${SECRET}` }),
    );
    const { executor, root, started, ended } = await withSpans(shell);

    const outcome = await executor.run(
      step({ id: 's', runner: 'shell', commands: [`deploy --token ${SECRET}`] }),
      workflow([]),
      '.',
      root,
    );

    expect(outcome.ok).toBe(false);
    expect(outcome.feedback).toContain('[redacted]');
    expect(outcome.feedback).not.toContain(SECRET);
    expect(everything(started)).not.toContain(SECRET);
    expect(everything(ended)).not.toContain(SECRET);
  });

  it('redacts a failing agent', async () => {
    const agent = new FakeRunner(
      'agent',
      async () => new RunResult({ exitCode: 1, output: '', errorOutput: `auth failed for ${SECRET}` }),
    );
    const { executor, root, ended } = await withSpans(agent);

    const outcome = await executor.run(step({ id: 's', runner: 'agent' }), workflow([]), '.', root);

    expect(outcome.feedback).toContain('[redacted]');
    expect(outcome.feedback).not.toContain(SECRET);
    expect(everything(ended)).not.toContain(SECRET);
  });

  it('redacts the message of an error a runner throws', async () => {
    const agent = new FakeRunner('agent', async () => {
      throw new RunnerError(`rejected ${SECRET}`);
    });
    const { executor, root, ended } = await withSpans(agent);

    const outcome = await executor.run(step({ id: 's', runner: 'agent' }), workflow([]), '.', root);

    expect(outcome.feedback).not.toContain(SECRET);
    expect(everything(ended)).not.toContain(SECRET);
  });

  it('redacts the message of a failed guard', async () => {
    const guards = new GuardRegistry();
    guards.register({ type: 'leaky', check: async () => GuardResult.fail(`saw ${SECRET}`) });
    const { executor } = await withSpans(new FakeRunner('agent', async () => ok()), guards);

    const outcome = await executor.validate(
      step({ id: 's', runner: 'agent', guards: [{ type: 'leaky', paths: [] }] }),
      '.',
    );

    expect(outcome.feedback).not.toContain(SECRET);
  });
});
