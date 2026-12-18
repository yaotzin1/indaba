import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type Adjudicator,
  AdjudicatorRegistry,
  type RulingRequest,
  RunResult,
  SimpleEventDispatcher,
  Tracer,
} from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { GuardRegistry, parseWorkflow, StepExecutor } from '../src/index.js';
import { FakeRegistry, FakeRunner, FixedClock, makeGitRepo, SequenceIds } from './support.js';

// specs/debate-participant-failed

const SECRET = ['sk', 'live', '0123456789'].join('-');
const redact = (text: string): string => text.split(SECRET).join('[redacted]');

const WORKFLOW = `version: "1.0"
name: d
roles:
  a: { runner: first }
  b: { runner: second }
steps:
  - id: talk
    role: a
    consensus_with: [b]
    arbiter: human
    goal: g
`;

describe('a debate step whose participant cannot run', () => {
  it('escalates with one redacted line, asks no arbiter and records no ruling (AC-06, AC-07)', async () => {
    const repo = await makeGitRepo();
    const long = `stack line one\n${'x'.repeat(290)}${SECRET}`;
    const broken = new RunResult({ exitCode: 1, output: '', errorOutput: long });
    const first = new FakeRunner('first', () => broken);
    const second = new FakeRunner('second', () => new RunResult({ exitCode: 0, output: 'AGREEMENT: ok' }));
    const asked: RulingRequest[] = [];
    const human: Adjudicator = {
      rule: async (request) => {
        asked.push(request);
        return null;
      },
    };
    const adjudicators = new AdjudicatorRegistry();
    adjudicators.register('human', human);
    const tracer = new Tracer(new FixedClock(), new SimpleEventDispatcher(), new SequenceIds());
    const executor = new StepExecutor({
      runners: new FakeRegistry([first, second]),
      guards: new GuardRegistry(),
      tracer,
      adjudicators,
      redact,
    });
    const workflow = parseWorkflow(WORKFLOW);
    const [step] = workflow.steps;
    if (step === undefined) {
      throw new Error('no step');
    }
    const span = await tracer.startTrace('root');

    const outcome = await executor.run(step, workflow, repo, span, {});

    expect(outcome.ok).toBe(false);
    expect(outcome.escalate).toBe(true);
    expect(outcome.feedback).toContain('participant_failed after 1 round(s)');
    expect(outcome.feedback).toContain('a: The runner failed and could not take part: xxx');
    expect(outcome.feedback).not.toContain('stack line one');
    expect(outcome.feedback).not.toContain('sk-live');
    expect(first.requests).toHaveLength(2);
    expect(second.requests).toHaveLength(0);
    expect(asked).toHaveLength(0);
    expect(span.attributes['indaba.consensus.outcome']).toBe('participant_failed');
    expect(Object.keys(span.attributes).filter((k) => k.startsWith('indaba.arbiter'))).toEqual([]);
    const artifacts = join(repo, '.indaba', 'artifacts');
    const transcript = await readFile(join(artifacts, 'talk.transcript.md'), 'utf8');
    expect(transcript).toContain('Outcome: participant_failed after 1 round(s).');
    expect(transcript).not.toContain('stack line one');
    expect(transcript).not.toContain('sk-live');
    await expect(readFile(join(artifacts, 'talk.ruling.md'), 'utf8')).rejects.toThrow();
  });
});
