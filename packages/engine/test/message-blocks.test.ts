import {
  AdjudicatorRegistry,
  DecisionType,
  Isolation,
  McpPolicy,
  RunResult,
  SimpleEventDispatcher,
  type Span,
  SpanEnded,
  type StepDefinition,
  Tracer,
  type WorkflowDefinition,
} from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { GuardRegistry, StepExecutor } from '../src/index.js';
import { FakeRegistry, FakeRunner, FixedClock, makeGitRepo, SequenceIds } from './support.js';

function step(overrides: Partial<StepDefinition> = {}): StepDefinition {
  return {
    id: 'debate',
    role: 'a',
    goal: 'Is src fine?',
    dependsOn: [],
    inputArtifacts: [],
    outputs: [],
    commands: [],
    guards: [],
    isolation: Isolation.None,
    consensusWith: ['b'],
    decisionType: DecisionType.Consensus,
    mcp: [],
    ...overrides,
  };
}

const workflow: WorkflowDefinition = {
  version: '1.0',
  name: 'review',
  artifacts: {},
  roles: {
    a: { name: 'a', runner: 'ra', mcp: [] },
    b: { name: 'b', runner: 'rb', mcp: [] },
  },
  steps: [],
  mcpServers: {},
  defaultMcpPolicy: McpPolicy.Required,
};

const says = (name: string, ...replies: string[]): FakeRunner =>
  new FakeRunner(
    name,
    (_request, n) =>
      new RunResult({ exitCode: 0, output: replies[n - 1] ?? replies.at(-1) ?? 'AGREEMENT: ok' }),
  );

async function agentSpans(definition: StepDefinition, runners: FakeRunner[]): Promise<Span[]> {
  const repo = await makeGitRepo();
  const events = new SimpleEventDispatcher();
  const spans: Span[] = [];
  events.addListener(SpanEnded, (e) => {
    spans.push(e.span);
  });
  const tracer = new Tracer(new FixedClock(), events, new SequenceIds());
  const executor = new StepExecutor({
    runners: new FakeRegistry(runners),
    guards: new GuardRegistry(),
    tracer,
    adjudicators: new AdjudicatorRegistry(),
  });
  const root = await tracer.startTrace('root');
  await executor.run(definition, workflow, repo, root, {});
  return spans.filter((s) => s.name.startsWith('invoke_agent'));
}

describe('the round and participant of a debate call (specs/message-rendering, AC-03)', () => {
  it('are on every agent call of a debate, in the order the calls were made', async () => {
    const spans = await agentSpans(step(), [
      says('ra', 'PROPOSAL: use a map', 'AGREEMENT: fine'),
      says('rb', 'CRITIQUE: a map leaks', 'AGREEMENT: fine'),
    ]);
    expect(
      spans.map((s) => [s.attributes[Tracer.ATTR_MESH_PARTICIPANT], s.attributes[Tracer.ATTR_MESH_ROUND]]),
    ).toEqual([
      ['a', 1],
      ['b', 1],
      ['a', 2],
      ['b', 2],
    ]);
  });

  it('are on no call of a step that is not a debate', async () => {
    const plain = step({ consensusWith: [] });
    const { decisionType: _debate, ...single } = plain;
    const spans = await agentSpans(single, [says('ra', 'done')]);
    expect(spans).toHaveLength(1);
    expect(spans[0]?.attributes[Tracer.ATTR_MESH_ROUND]).toBeUndefined();
    expect(spans[0]?.attributes[Tracer.ATTR_MESH_PARTICIPANT]).toBeUndefined();
  });
});
