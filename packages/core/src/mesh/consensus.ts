import { IndabaError } from '../errors/index.js';
import { DecisionType } from '../workflow/model.js';
import { Blackboard } from './blackboard.js';
import { type AgentMessage, MessageType } from './message.js';

export const ConsensusOutcome = {
  Reached: 'reached',
  /** The same positions were repeated: more rounds would not help. */
  Stalled: 'stalled',
  MaxRoundsExceeded: 'max_rounds_exceeded',
  /** Participants could not run, so those left could not meet the quorum. */
  ParticipantFailed: 'participant_failed',
} as const;
export type ConsensusOutcome = (typeof ConsensusOutcome)[keyof typeof ConsensusOutcome];

export interface Participant {
  /** The role name this participant speaks for, e.g. "architect". */
  readonly role: string;
  respond(topic: string, board: Blackboard, round: number): Promise<AgentMessage>;
}

export class ConsensusResult {
  constructor(
    readonly outcome: ConsensusOutcome,
    readonly rounds: number,
    readonly transcript: readonly AgentMessage[],
  ) {}

  reached(): boolean {
    return this.outcome === ConsensusOutcome.Reached;
  }

  /** The most recent non-agreement message of each participant: what is still unresolved. */
  openObjections(): string {
    const latest = new Map<string, AgentMessage>();
    for (const m of this.transcript) {
      latest.set(m.sender, m);
    }
    return [...latest.values()]
      .filter((m) => m.type !== MessageType.Agreement || m.failed === true)
      .map((m) => `${m.sender} (${m.type}): ${m.content}`)
      .join('\n');
  }
}

/**
 * Detects a debate that has stopped making progress: with N participants, the last N
 * messages repeat the N before them verbatim (modulo whitespace and case). A failure is not a
 * repeated position: a pair of failed messages is left out, and a failed message never matches another.
 */
export class PingPongDetector {
  isStalled(messages: readonly AgentMessage[], participants: number): boolean {
    if (participants < 1 || messages.length < 2 * participants) {
      return false;
    }
    const recent = messages.slice(-2 * participants);
    let compared = 0;
    for (let i = 0; i < participants; i += 1) {
      const before = recent[i];
      const after = recent[i + participants];
      if (before?.failed === true && after?.failed === true) {
        continue;
      }
      if (before?.failed === true || after?.failed === true) {
        return false;
      }
      if (before?.fingerprint() !== after?.fingerprint()) {
        return false;
      }
      compared += 1;
    }
    return compared > 0;
  }
}

/** The rounds a debate is given when no `maxRounds` is passed. The explanation of a plan reads this same constant. */
export const DEFAULT_MAX_ROUNDS = 4;

export interface ConsensusArbiterOptions {
  readonly maxRounds?: number;
  readonly pingPong?: PingPongDetector;
}

/**
 * Runs rounds of structured debate until the quorum is met, the debate stalls, the
 * round budget is spent or too many participants have failed for the quorum to be met.
 * Participants take turns in the order given; quorum is evaluated
 * once per full round over each participant's latest message.
 */
export class ConsensusArbiter {
  private readonly maxRounds: number;
  private readonly pingPong: PingPongDetector;

  constructor(options: ConsensusArbiterOptions = {}) {
    this.maxRounds = options.maxRounds ?? DEFAULT_MAX_ROUNDS;
    this.pingPong = options.pingPong ?? new PingPongDetector();
  }

  async deliberate(
    topic: string,
    participants: readonly Participant[],
    decision: DecisionType = DecisionType.Consensus,
    observer?: (message: AgentMessage) => void,
  ): Promise<ConsensusResult> {
    if (participants.length === 0) {
      throw new IndabaError('A consensus needs at least one participant.');
    }

    const board = new Blackboard();
    for (let round = 1; round <= this.maxRounds; round += 1) {
      for (const participant of participants) {
        const message = await participant.respond(topic, board, round);
        board.post(message);
        observer?.(message);
        if (message.failed === true && !this.quorumReachable(board, participants, round, decision)) {
          return new ConsensusResult(ConsensusOutcome.ParticipantFailed, round, [...board.messages()]);
        }
      }
      if (this.quorumMet(board, participants, decision)) {
        return new ConsensusResult(ConsensusOutcome.Reached, round, [...board.messages()]);
      }
      if (this.pingPong.isStalled(board.messages(), participants.length)) {
        return new ConsensusResult(ConsensusOutcome.Stalled, round, [...board.messages()]);
      }
    }

    return new ConsensusResult(ConsensusOutcome.MaxRoundsExceeded, this.maxRounds, [...board.messages()]);
  }

  private quorumMet(
    board: Blackboard,
    participants: readonly Participant[],
    decision: DecisionType,
  ): boolean {
    const agreeing = participants.filter((p) => {
      const latest = board.latestBy(p.role);
      return latest?.type === MessageType.Agreement && latest.failed !== true;
    }).length;
    return this.isQuorum(agreeing, participants.length, decision);
  }

  /** Whether those who have not failed in this round, spoken or still to speak, are enough to meet the quorum. */
  private quorumReachable(
    board: Blackboard,
    participants: readonly Participant[],
    round: number,
    decision: DecisionType,
  ): boolean {
    const failed = participants.filter((p) => {
      const latest = board.latestBy(p.role);
      return latest?.round === round && latest.failed === true;
    }).length;
    return this.isQuorum(participants.length - failed, participants.length, decision);
  }

  private isQuorum(count: number, total: number, decision: DecisionType): boolean {
    return decision === DecisionType.Consensus ? count === total : count * 2 > total;
  }
}
