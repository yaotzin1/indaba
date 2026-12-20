import { describe, expect, it } from 'vitest';
import {
  Blackboard,
  formatOutputBlockHeader,
  MessageType,
  type OutputBlockView,
  outputBlockBody,
  outputBlockHeaders,
  type ParticipantCall,
  type Runner,
  RunnerParticipant,
  type RunnerView,
  type RunRequest,
  RunResult,
  readReplyTag,
  type StepView,
} from '../src/index.js';

const block = (spanId: string, lines: readonly string[], partialLine = ''): OutputBlockView => ({
  spanId,
  lines,
  partialLine,
});

const runner = (spanId: string, extra: Partial<RunnerView> = {}): RunnerView => ({
  spanId,
  name: 'claude-code',
  operation: 'invoke_agent',
  status: 'ok',
  startedAt: '2026-12-06T10:00:00.000Z',
  endedAt: undefined,
  exitCode: undefined,
  model: undefined,
  costUsd: undefined,
  inputTokens: undefined,
  outputTokens: undefined,
  ...extra,
});

function stepWith(blocks: readonly OutputBlockView[] | undefined, runners: readonly RunnerView[]): StepView {
  return {
    id: 's',
    status: 'COMPLETED',
    attempts: 1,
    history: [],
    reason: undefined,
    startedAt: undefined,
    endedAt: undefined,
    runners,
    skipped: [],
    toolCalls: {},
    permissions: { allowed: 0, rejected: 0 },
    consensus: undefined,
    output: [],
    partialLine: '',
    outputTruncated: false,
    thoughts: [],
    partialThought: '',
    ...(blocks === undefined ? {} : { blocks }),
  };
}

describe('readReplyTag', () => {
  it('reads each message type a reply can begin with, in any case and dress', () => {
    expect(readReplyTag('AGREEMENT: fine')).toEqual({ type: MessageType.Agreement, length: 11 });
    expect(readReplyTag('**critique** - no')?.type).toBe(MessageType.Critique);
    expect(readReplyTag('[PROPOSAL] x')?.type).toBe(MessageType.Proposal);
    expect(readReplyTag('question: why')?.type).toBe(MessageType.Question);
  });

  it('adds no default: a reply with no keyword has no tag', () => {
    expect(readReplyTag('Looks good to me')).toBeUndefined();
    expect(readReplyTag('AGREEMENTS are hard')).toBeUndefined();
    expect(readReplyTag('')).toBeUndefined();
  });
});

describe('outputBlockHeaders (specs/message-rendering, AC-03, AC-04)', () => {
  it('gives no header when fewer than two blocks have text, so one call looks as before', () => {
    expect(outputBlockHeaders(stepWith([block('1', ['only'])], [runner('1')]))).toEqual([undefined]);
    expect(outputBlockHeaders(stepWith([block('1', ['x']), block('2', ['  '])], []))).toEqual([
      undefined,
      undefined,
    ]);
    expect(outputBlockHeaders(stepWith(undefined, []))).toEqual([]);
  });

  it('names the participant, runner, model, round and message type of each call', () => {
    const step = stepWith(
      [block('1', ['', 'PROPOSAL: use a map']), block('2', [], 'AGREEMENT: fine')],
      [
        runner('1', { participant: 'agent1', model: 'sonnet', round: 1 }),
        runner('2', { participant: 'agent2', round: 1 }),
      ],
    );
    expect(outputBlockHeaders(step)).toEqual([
      { participant: 'agent1', runner: 'claude-code', model: 'sonnet', round: 1, kind: MessageType.Proposal },
      {
        participant: 'agent2',
        runner: 'claude-code',
        model: undefined,
        round: 1,
        kind: MessageType.Agreement,
      },
    ]);
  });

  it('says ? for a call that is not among the step’s runners, and no type for a reply with none', () => {
    const headers = outputBlockHeaders(stepWith([block('1', ['a']), block('ghost', ['b'])], [runner('1')]));
    expect(headers[1]).toEqual({
      participant: undefined,
      runner: '?',
      model: undefined,
      round: undefined,
      kind: undefined,
    });
  });
});

describe('formatOutputBlockHeader', () => {
  const full = {
    participant: 'agent1',
    runner: 'claude-code',
    model: 'sonnet',
    round: 2,
    kind: MessageType.Agreement,
  };

  it('joins what is known with a middle dot, or a dash in ASCII', () => {
    expect(formatOutputBlockHeader(full, false)).toBe('agent1 · claude-code (sonnet) · round 2 · AGREEMENT');
    expect(formatOutputBlockHeader(full, true)).toBe('agent1 - claude-code (sonnet) - round 2 - AGREEMENT');
  });

  it('leaves out what is not known', () => {
    expect(
      formatOutputBlockHeader(
        { participant: undefined, runner: 'shell', model: undefined, round: undefined, kind: undefined },
        false,
      ),
    ).toBe('shell');
  });
});

describe('outputBlockBody', () => {
  it('joins the lines and drops the message type the header shows', () => {
    expect(outputBlockBody(block('1', ['  AGREEMENT: fine', 'second'], 'third'))).toBe('fine\nsecond\nthird');
  });

  it('keeps a reply with no type as it was', () => {
    expect(outputBlockBody(block('1', ['plain'], ''))).toBe('plain');
    expect(outputBlockBody(block('1', [], ''))).toBe('');
  });
});

describe('RunnerParticipant tells its hook the round and role of each call (AC-03)', () => {
  it('passes { round, role } as the third argument', async () => {
    const calls: ParticipantCall[] = [];
    const fake: Runner = {
      name: 'fake',
      run: async () => new RunResult({ exitCode: 0, output: 'AGREEMENT: ok' }),
    };
    const participant = new RunnerParticipant({
      role: 'reviewer',
      runner: fake,
      workdir: '.',
      invoke: (r: Runner, request: RunRequest, call: ParticipantCall) => {
        calls.push(call);
        return r.run(request);
      },
    });
    await participant.respond('topic', new Blackboard(), 1);
    await participant.respond('topic', new Blackboard(), 2);
    expect(calls.map(({ round, role }) => ({ round, role }))).toEqual([
      { round: 1, role: 'reviewer' },
      { round: 2, role: 'reviewer' },
    ]);
    // and, with them, where the bytes of the prompt went (specs/context-selection, AC-10)
    expect(calls.every((call) => call.bytes.totalBytes > 0)).toBe(true);
  });
});
