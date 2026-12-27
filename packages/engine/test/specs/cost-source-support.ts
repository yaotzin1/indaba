import {
  Isolation,
  McpPolicy,
  PricingTable,
  type RunResult,
  SimpleEventDispatcher,
  type SpanAttributes,
  SpanEnded,
  Tracer,
  type WorkflowDefinition,
} from '@indaba/core';
import { GuardRegistry, StepExecutor } from '../../src/index.js';
import { FakeRegistry, FakeRunner, FixedClock, SequenceIds } from '../support.js';

/** The attributes of the call span of one agent step whose runner returns `result`, on the model `priced`. */
export async function callAttributes(result: RunResult): Promise<SpanAttributes> {
  const events = new SimpleEventDispatcher();
  let attributes: SpanAttributes = {};
  events.addListener(SpanEnded, (e) => {
    if (e.span.name === 'invoke_agent agent') {
      attributes = e.span.attributes;
    }
  });
  const tracer = new Tracer(
    new FixedClock(),
    events,
    new SequenceIds(),
    new PricingTable({ priced: { input: 1, output: 1 } }),
  );
  const executor = new StepExecutor({
    runners: new FakeRegistry([new FakeRunner('agent', () => result)]),
    guards: new GuardRegistry(),
    tracer,
  });
  const step = {
    id: 's',
    role: 'a',
    goal: '',
    dependsOn: [],
    inputArtifacts: [],
    outputs: [],
    commands: [],
    guards: [],
    isolation: Isolation.None,
    consensusWith: [],
    mcp: [],
  };
  const workflow: WorkflowDefinition = {
    version: '1.0',
    name: 't',
    artifacts: {},
    roles: { a: { name: 'a', runner: 'agent', model: 'priced', mcp: [] } },
    steps: [],
    mcpServers: {},
    defaultMcpPolicy: McpPolicy.Required,
  };
  await executor.run(step, workflow, '.', await tracer.startTrace('root'));
  return attributes;
}
