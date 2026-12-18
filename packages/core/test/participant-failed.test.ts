import { describe, expect, it } from 'vitest';
import {
  AgentMessage,
  Blackboard,
  ConsensusArbiter,
  ConsensusOutcome,
  ConsensusResult,
  DecisionType,
  MessageType,
  type Participant,
  PingPongDetector,
  type Runner,
  RunnerParticipant,
  RunResult,
} from '../src/index.js';

// specs/debate-participant-failed

const good = new RunResult({ exitCode: 0, output: 'AGREEMENT: fine' });
const bad = (errorOutput: string): RunResult => new RunResult({ exitCode: 1, output: '', errorOutput });

function scripted(results: readonly RunResult[], onCall: (n: number) => void = () => undefined) {
  let calls = 0;
  const runner: Runner = {
    name: 'scripted',
    run: async () => {
      calls += 1;
      onCall(calls);
      return results[Math.min(calls, results.length) - 1] ?? good;
    },
  };
  return { runner, calls: () => calls };
}

const respond = (runner: Runner, signal?: AbortSignal) =>
  new RunnerParticipant({
    role: 'r',
    runner,
    workdir: '/w',
    ...(signal === undefined ? {} : { signal }),
  }).respond('t', new Blackboard(), 1);

const failure = (round: number, sender: string) =>
  new AgentMessage(sender, MessageType.Critique, 'could not run', round, true);

/** A participant whose turn is a failure where the script says `fail`. */
function member(role: string, script: readonly string[]) {
  const rounds: number[] = [];
  const participant: Participant = {
    role,
    respond: async (_topic, _board, round) => {
      rounds.push(round);
      const reply = script[Math.min(round, script.length) - 1] ?? '';
      return reply === 'fail' ? failure(round, role) : AgentMessage.fromReply(role, reply, round);
    },
  };
  return { participant, rounds };
}

describe('a participant turn that fails', () => {
  it('is tried once more, and a second try that succeeds is the message (AC-01)', async () => {
    const { runner, calls } = scripted([bad('boom'), good]);
    const message = await respond(runner);
    expect(calls()).toBe(2);
    expect(message).toEqual(new AgentMessage('r', MessageType.Agreement, 'fine', 1));
  });

  it('after two failures keeps the last line that is not empty (AC-02, AC-07)', async () => {
    const { runner, calls } = scripted([bad('first'), bad('at /home/x/stack.js\nquota exceeded\n\n  \n')]);
    const message = await respond(runner);
    expect(calls()).toBe(2);
    expect(message.failed).toBe(true);
    expect(message.type).toBe(MessageType.Critique);
    expect(message.content).toBe('The runner failed and could not take part: quota exceeded');
  });

  it('cuts the line to 300 characters without splitting one (AC-02)', async () => {
    const message = await respond(scripted([bad('\u{1F600}'.repeat(400))]).runner);
    expect(message.content).toBe(`The runner failed and could not take part: ${'\u{1F600}'.repeat(300)}`);
  });

  it('is not tried again, nor marked, when the debate was cancelled (AC-05)', async () => {
    const controller = new AbortController();
    const { runner, calls } = scripted([bad('Aborted.')], () => controller.abort());
    const message = await respond(runner, controller.signal);
    expect(calls()).toBe(1);
    expect(message.failed).toBeUndefined();
  });
});

describe('a debate with a failed participant', () => {
  it('stops at once under consensus and calls nobody after (AC-03)', async () => {
    const a = member('a', ['fail']);
    const b = member('b', ['AGREEMENT: ok']);
    const result = await new ConsensusArbiter().deliberate('t', [a.participant, b.participant]);
    expect(result.outcome).toBe(ConsensusOutcome.ParticipantFailed);
    expect(result.rounds).toBe(1);
    expect(result.transcript).toHaveLength(1);
    expect(b.rounds).toEqual([]);
  });

  it('goes on under majority while more than half can still agree (AC-03)', async () => {
    const members = [
      member('a', ['fail']),
      member('b', ['AGREEMENT: ok']),
      member('c', ['AGREEMENT: ok']),
    ].map((m) => m.participant);
    const result = await new ConsensusArbiter().deliberate('t', members, DecisionType.Majority);
    expect(result.outcome).toBe(ConsensusOutcome.Reached);
  });

  it('stops under majority when half or more have failed in the round (AC-03)', async () => {
    const c = member('c', ['AGREEMENT: ok']);
    const result = await new ConsensusArbiter().deliberate(
      't',
      [member('a', ['fail']).participant, member('b', ['fail']).participant, c.participant],
      DecisionType.Majority,
    );
    expect(result.outcome).toBe(ConsensusOutcome.ParticipantFailed);
    expect(c.rounds).toEqual([]);
  });

  it('never counts a failed message as agreement (AC-04)', async () => {
    const lying: Participant = {
      role: 'a',
      respond: async (_t, _b, round) => new AgentMessage('a', MessageType.Agreement, 'x', round, true),
    };
    const result = await new ConsensusArbiter().deliberate('t', [lying]);
    expect(result.outcome).toBe(ConsensusOutcome.ParticipantFailed);
    expect(result.openObjections()).toBe('a (AGREEMENT): x');
    expect(new ConsensusResult(ConsensusOutcome.Stalled, 1, [failure(1, 'a')]).openObjections()).toContain(
      'could not run',
    );
  });

  it('does not count failed messages for repetition (AC-04)', () => {
    const detector = new PingPongDetector();
    const no = (round: number) => AgentMessage.fromReply('b', 'CRITIQUE: no', round);
    expect(detector.isStalled([failure(1, 'a'), failure(2, 'a')], 1)).toBe(false);
    expect(detector.isStalled([failure(1, 'a'), no(1), failure(2, 'a'), no(2)], 2)).toBe(true);
    expect(detector.isStalled([no(1), failure(2, 'a')], 1)).toBe(false);
  });
});
