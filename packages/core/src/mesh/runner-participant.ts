import type { Runner, RunRequest, RunResult } from '../runner/index.js';
import type { AgentSpec, McpServerDefinition } from '../workflow/model.js';
import type { Blackboard } from './blackboard.js';
import type { Participant } from './consensus.js';
import { AgentMessage, MessageType } from './message.js';

/** What the `invoke` hook is told about the call it wraps (specs/message-rendering, AC-03). */
export interface ParticipantCall {
  readonly round: number;
  readonly role: string;
}

export interface RunnerParticipantOptions {
  readonly role: string;
  readonly runner: Runner;
  readonly workdir: string;
  readonly model?: string;
  /** Which agent an agent-protocol runner starts; the role's `agent`. */
  readonly agent?: AgentSpec;
  /** Hook around the runner call, for tracing; told the round and role of the call. */
  readonly invoke?: (runner: Runner, request: RunRequest, call: ParticipantCall) => Promise<RunResult>;
  /** Servers to ask the runner to provide. */
  readonly mcpServers?: readonly McpServerDefinition[];
  readonly signal?: AbortSignal;
  /** The step's `timeout_seconds`, for each call; absent leaves the runner's own limit (specs/step-stalls, AC-14). */
  readonly timeoutSeconds?: number;
}

/**
 * Adapts a runner into a debate participant by wrapping the topic and the transcript
 * so far in the message protocol.
 */
export class RunnerParticipant implements Participant {
  readonly role: string;

  constructor(private readonly options: RunnerParticipantOptions) {
    this.role = options.role;
  }

  async respond(topic: string, board: Blackboard, round: number): Promise<AgentMessage> {
    const { runner, workdir, model, agent, invoke, mcpServers, signal, timeoutSeconds } = this.options;
    const request: RunRequest = {
      prompt: this.prompt(topic, board, round),
      workdir,
      ...(model !== undefined ? { model } : {}),
      ...(agent !== undefined ? { agent } : {}),
      ...(mcpServers !== undefined ? { mcpServers } : {}),
      ...(timeoutSeconds !== undefined ? { timeoutSeconds } : {}),
    };
    const result =
      invoke === undefined
        ? await runner.run(request, signal)
        : await invoke(runner, request, { round, role: this.role });

    if (!result.succeeded()) {
      return new AgentMessage(
        this.role,
        MessageType.Critique,
        `The runner failed and could not take part: ${result.failureText()}`,
        round,
      );
    }
    return AgentMessage.fromReply(this.role, result.output, round);
  }

  private prompt(topic: string, board: Blackboard, round: number): string {
    const transcript = board.transcript();
    return [
      `You are the "${this.role}" in a structured review (round ${round}). Decide on the topic below.`,
      `## Topic\n${topic}`,
      transcript === '' ? null : `## Discussion so far\n${transcript}`,
      '## Reply protocol\nBegin your reply with exactly one keyword followed by a colon: ' +
        'AGREEMENT (you approve as it stands), CRITIQUE (you require changes; list them), ' +
        'PROPOSAL (you suggest an alternative) or QUESTION. Only AGREEMENT counts as approval.',
    ]
      .filter((part): part is string => part !== null)
      .join('\n\n');
  }
}
