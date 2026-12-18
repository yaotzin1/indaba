import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  EnforcementMode,
  EnforcementScope,
  McpCapability,
  type PermissionCapability,
  type PermissionCapable,
  PermissionLevel,
  type Runner,
  RunResult,
  SpanEnded,
} from '@indaba/core';
import { describe, expect, it } from 'vitest';
import {
  applyRunBounds,
  checkPermissions,
  fullAccessSteps,
  parseWorkflow,
  WorkflowStatus,
  WorkflowValidator,
} from '../src/index.js';
import { FakeRunner, harness, makeGitRepo } from './support.js';

// specs/quick-run, AC-14: a level written on a debate step holds every participant to it.

/** What a command-line agent prints, with exit 0, when headless mode refused it a permission. */
const REFUSAL = 'a permission was refused: SECRET-WORDS';

const table = (modes: Partial<Record<PermissionLevel, EnforcementMode>>): PermissionCapability[] =>
  (['read', 'edit', 'full'] as const).map((level) => ({
    level,
    mode: modes[level] ?? EnforcementMode.Unsupported,
    scope: level === 'full' ? EnforcementScope.None : EnforcementScope.Guard,
    note: `${level}-note`,
  }));

const all = table({ read: 'native', edit: 'native', full: 'native' });
const noRead = table({ edit: 'after', full: 'native' });

class Participant extends FakeRunner implements PermissionCapable {
  readonly canRecogniseDenial = true;

  constructor(
    name: string,
    private readonly rows: PermissionCapability[] = all,
    said: { readonly output: string; readonly errorOutput?: string } = { output: 'AGREEMENT: ok' },
  ) {
    super(name, () => new RunResult({ exitCode: 0, ...said }));
  }

  permissionCapabilities(): readonly PermissionCapability[] {
    return this.rows;
  }

  permissionDenied(output: string): boolean {
    return output.includes(REFUSAL);
  }
}

function lookup(...runners: Runner[]) {
  const map = new Map(runners.map((r) => [r.name, r]));
  return {
    has: (name: string) => map.has(name),
    get: (name: string) => {
      const runner = map.get(name);
      if (runner === undefined) {
        throw new Error(`no ${name}`);
      }
      return runner;
    },
  };
}

function debate(step: string, extra = ''): string {
  return `version: "1.0"
name: d
roles:
  a: { runner: first, permissions: { level: edit, fs: { write: ["a/**"] } } }
  b: { runner: second }
defaults:
  permissions: { level: edit, fs: { write: ["d/**"] } }
${extra}steps:
  - id: talk
    role: a
    consensus_with: [b]
    goal: g
${step}`;
}

const READ = '    permissions: { level: read }\n';
const FULL = '    permissions: { level: full }\n';

describe('what each participant of a debate is sent', () => {
  it('gives every participant the level and the block the step wrote', async () => {
    const first = new Participant('first');
    const second = new Participant('second');
    const { engine } = harness(await makeGitRepo(), [first, second]);

    const result = await engine.run(parseWorkflow(debate(READ)));

    expect(result.status).toBe(WorkflowStatus.Completed);
    for (const runner of [first, second]) {
      expect(runner.requests).toHaveLength(1);
      expect(runner.requests[0]?.permissionLevel).toBe('read');
      expect(runner.requests[0]?.permissions).toEqual({
        level: 'read',
        fsRead: [],
        fsWrite: [],
        terminal: 'deny',
      });
    }
  });

  it('inherits no block from a role or from defaults', async () => {
    const first = new Participant('first');
    const second = new Participant('second');
    const { engine } = harness(await makeGitRepo(), [first, second]);

    await engine.run(parseWorkflow(debate('')));

    for (const request of [...first.requests, ...second.requests]) {
      expect(request.permissionLevel).toBeUndefined();
      expect(request.permissions).toBeUndefined();
    }
  });

  it('sends nothing for a block that writes no level, as before', async () => {
    const first = new Participant('first');
    const { engine } = harness(await makeGitRepo(), [first, new Participant('second')]);

    await engine.run(parseWorkflow(debate('    permissions: { fs: { read: ["src/**"] } }\n')));

    expect(first.requests[0]?.permissionLevel).toBeUndefined();
    expect(first.requests[0]?.permissions).toBeUndefined();
  });

  it('sends no limit at full', async () => {
    const first = new Participant('first');
    const { engine } = harness(await makeGitRepo(), [first, new Participant('second')]);

    await engine.run(parseWorkflow(debate(FULL)), { fullAccessAcknowledged: 'run_option' });

    expect(first.requests[0]?.permissionLevel).toBe('full');
    expect(first.requests[0]?.permissions).toBeUndefined();
  });

  it('records the level, mode and scope on each participant span', async () => {
    const { engine, events } = harness(await makeGitRepo(), [
      new Participant('first'),
      new Participant('second', table({ read: 'after' })),
    ]);
    const spans: SpanEnded['span'][] = [];
    events.addListener(SpanEnded, (e) => {
      spans.push(e.span);
    });

    await engine.run(parseWorkflow(debate(READ)));

    const calls = spans.filter((s) => s.name.startsWith('invoke_agent '));
    expect(calls.map((s) => [s.name, s.attributes['indaba.permissions.mode']])).toEqual([
      ['invoke_agent first', 'native'],
      ['invoke_agent second', 'after'],
    ]);
    for (const span of calls) {
      expect(span.attributes['indaba.permissions.level']).toBe('read');
      expect(span.attributes['indaba.permissions.scope']).toBe('guard');
    }
  });

  it('adds no permission attribute to a participant of a debate with no level', async () => {
    const { engine, events } = harness(await makeGitRepo(), [
      new Participant('first'),
      new Participant('second'),
    ]);
    const spans: SpanEnded['span'][] = [];
    events.addListener(SpanEnded, (e) => {
      spans.push(e.span);
    });

    await engine.run(parseWorkflow(debate('')));

    for (const span of spans.filter((s) => s.name.startsWith('invoke_agent '))) {
      expect(span.attributes['indaba.permissions.level']).toBeUndefined();
    }
  });
});

describe('a level a participant cannot hold, and full access', () => {
  it('names each runner of any participant that cannot hold the level', () => {
    const findings = checkPermissions(
      parseWorkflow(debate(READ)),
      lookup(new Participant('first'), new Participant('second', noRead)),
    );
    expect(findings.filter((f) => f.severity === 'error')).toEqual([
      {
        severity: 'error',
        code: 'unsupported',
        stepId: 'talk',
        runner: 'second',
        level: 'read',
        note: 'read-note',
      },
    ]);
  });

  it('says nothing about a debate with no level', () => {
    expect(
      checkPermissions(
        parseWorkflow(debate('')),
        lookup(new Participant('first', noRead), new Participant('second', noRead)),
      ),
    ).toEqual([]);
  });

  it('refuses to start before any participant is called', async () => {
    const first = new Participant('first');
    const { engine } = harness(await makeGitRepo(), [first, new Participant('second', noRead)]);

    await expect(engine.run(parseWorkflow(debate(READ)))).rejects.toThrow(
      'step "talk" level "read" on second',
    );
    expect(first.requests).toHaveLength(0);
  });

  it('refuses read with a tool server a participant role names', () => {
    const source = debate(READ, 'mcp_servers:\n  docs: { command: node }\n').replace(
      'b: { runner: second }',
      'b: { runner: second, mcp: [docs] }',
    );
    const second = Object.assign(new Participant('second'), {
      mcpCapability: () => McpCapability.Injected,
    });
    expect(checkPermissions(parseWorkflow(source), lookup(new Participant('first'), second))).toContainEqual({
      severity: 'error',
      code: 'read_with_mcp',
      stepId: 'talk',
    });
  });

  it('lists a debate at full with the runners of every participant, and the engine asks for the acknowledgement', async () => {
    const workflow = parseWorkflow(debate(FULL));
    const first = new Participant('first');
    const runners = lookup(first, new Participant('second'));

    expect(fullAccessSteps(workflow, runners)).toEqual([{ stepId: 'talk', runners: ['first', 'second'] }]);

    const { engine } = harness(await makeGitRepo(), [first, new Participant('second')]);
    await expect(engine.run(workflow)).rejects.toThrow('need an acknowledgement');
    expect(first.requests).toHaveLength(0);
  });
});

describe('run bounds on a debate step', () => {
  const runners = lookup(new Participant('first'), new Participant('second'));

  it('lowers the written level with a bound for every step or for that step', () => {
    for (const bound of [{ level: PermissionLevel.Read }, { step: 'talk', level: PermissionLevel.Read }]) {
      const bounded = applyRunBounds(parseWorkflow(debate(FULL)), [bound], runners);
      expect(bounded.errors).toEqual([]);
      expect(bounded.workflow.steps[0]?.permissions?.level).toBe('read');
    }
  });

  it('refuses a lowered level a participant cannot hold', () => {
    const bounded = applyRunBounds(
      parseWorkflow(debate(FULL)),
      [{ level: PermissionLevel.Read }],
      lookup(new Participant('first'), new Participant('second', noRead)),
    );
    expect(bounded.errors).toEqual([
      '--permissions: runner "second" of step "talk" cannot hold the level "read"',
    ]);
  });

  it('still refuses a bound that names a debate with no level, and leaves it alone otherwise', () => {
    const named = applyRunBounds(
      parseWorkflow(debate('')),
      [{ step: 'talk', level: PermissionLevel.Read }],
      runners,
    );
    expect(named.errors).toEqual([
      '--permissions: step "talk" is not an agent step, so it has no permissions to bound',
    ]);
    const everywhere = applyRunBounds(parseWorkflow(debate('')), [{ level: PermissionLevel.Read }], runners);
    expect(everywhere.errors).toEqual([]);
    expect(everywhere.findings).toEqual([]);
    expect(everywhere.workflow.steps[0]?.permissions).toBeUndefined();
  });
});

describe('the isolation warning', () => {
  it('is not given for a step at read, which is judged by what it changed', () => {
    const warnings = (block: string): readonly string[] =>
      new WorkflowValidator().warnings(parseWorkflow(debate(block)));
    expect(warnings(READ).join('\n')).not.toContain('has no isolation');
    expect(warnings('    permissions: { level: edit, fs: { write: ["a/**"] } }\n').join('\n')).toContain(
      'has no isolation',
    );
  });
});

// specs/quick-run, AC-17: a participant refused a permission, which gave no answer, has not taken part.
describe('a participant that was refused a permission', () => {
  /** Runs the debate and returns what the second participant was shown of the first, and the transcript. */
  async function heard(said: { output: string; errorOutput?: string }, block: string) {
    const first = new Participant('first', all, said);
    const second = new Participant('second');
    const repo = await makeGitRepo();
    const { engine } = harness(repo, [first, second]);
    const result = await engine.run(parseWorkflow(debate(block)), { fullAccessAcknowledged: 'run_option' });
    const transcript = await readFile(join(repo, '.indaba', 'artifacts', 'talk.transcript.md'), 'utf8');
    return { status: result.status, prompt: second.requests[0]?.prompt ?? '', transcript };
  }

  it.each([
    ['its output', { output: REFUSAL }],
    ['its error output, with no reply', { output: '', errorOutput: REFUSAL }],
  ])('fails with a fixed reason when the refusal is all in %s', async (_name, said) => {
    const { status, transcript } = await heard(said, READ);

    expect(status).not.toBe(WorkflowStatus.Completed);
    expect(transcript).toContain('a (CRITIQUE)');
    expect(transcript).toContain(
      'The runner failed and could not take part: The agent was refused a permission it needed and gave no reply. ' +
        'It ran at the level "read".',
    );
    // The agent's own words are not taken over, neither as an answer nor into the reason.
    expect(transcript).not.toContain('SECRET-WORDS');
  });

  it('says that it ran under the runner’s own default where the step writes no level', async () => {
    const { transcript } = await heard({ output: REFUSAL }, '');

    expect(transcript).toContain('It ran under the built-in default of the first runner.');
  });

  it('keeps a reply that begins with a keyword, though it quotes the message', async () => {
    const { status, prompt } = await heard({ output: `AGREEMENT: the code prints "${REFUSAL}"` }, READ);

    expect(status).toBe(WorkflowStatus.Completed);
    expect(prompt).toContain('a (AGREEMENT)');
  });

  it('is not looked for at full access', async () => {
    const { prompt } = await heard({ output: REFUSAL }, FULL);

    expect(prompt).toContain('a (PROPOSAL)');
  });

  it('is not made out of an ordinary reply without a keyword', async () => {
    const { prompt } = await heard({ output: 'I would change nothing.' }, READ);

    expect(prompt).toContain('a (PROPOSAL)');
  });

  it('keeps a reply without a keyword when only the error output holds the refusal', async () => {
    const { prompt } = await heard({ output: 'I would change nothing.', errorOutput: REFUSAL }, READ);

    expect(prompt).toContain('a (PROPOSAL)');
    expect(prompt).toContain('I would change nothing.');
    expect(prompt).not.toContain('refused a permission');
  });
});
