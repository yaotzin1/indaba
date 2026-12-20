import { type PromptByteBreakdown, utf8Bytes } from '../observability/prompt-bytes.js';
import type { Runner, RunRequest, RunResult } from '../runner/index.js';
import type { AgentSpec, McpServerDefinition } from '../workflow/model.js';
import type { Blackboard } from './blackboard.js';
import type { Participant } from './consensus.js';
import { AgentMessage, MessageType } from './message.js';

/** What the `invoke` hook is told about the call it wraps (specs/message-rendering, AC-03). */
export interface ParticipantCall {
  readonly round: number;
  readonly role: string;
  /** Where the bytes of this call's prompt went (specs/context-selection, AC-10). */
  readonly bytes: PromptByteBreakdown;
}

/** The bytes of the topic's parts, when the caller built the topic from parts and knows them. */
export interface TopicBytes {
  readonly goalBytes: number;
  readonly inputsBytes: number;
  readonly contextBytes: number;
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
  /** What the topic is made of; absent, the whole topic counts as the goal. */
  readonly topicBytes?: TopicBytes;
}

/** The most characters of an error that a failed turn keeps. */
const MAX_FAILURE_CHARS = 300;

/** The last line of an error that is not empty, cut short, without splitting a character. */
function failureLine(text: string): string {
  const lines = text.split(/[\r\n\u2028\u2029]+/).filter((line) => line.trim() !== '');
  const last = lines.at(-1)?.trim() ?? '';
  // Twice the limit in UTF-16 units always holds the limit in characters.
  return Array.from(last.slice(0, 2 * MAX_FAILURE_CHARS))
    .slice(0, MAX_FAILURE_CHARS)
    .join('');
}

/**
 * Adapts a runner into a debate participant by wrapping the topic and the transcript
 * so far in the message protocol. A call that fails is made once more, at once, unless the debate
 * was cancelled; a turn that fails twice is a message marked `failed`.
 */
export class RunnerParticipant implements Participant {
  readonly role: string;

  constructor(private readonly options: RunnerParticipantOptions) {
    this.role = options.role;
  }

  async respond(topic: string, board: Blackboard, round: number): Promise<AgentMessage> {
    const { runner, workdir, model, agent, invoke, mcpServers, signal, timeoutSeconds } = this.options;
    const { prompt, bytes } = this.prompt(topic, board, round);
    const request: RunRequest = {
      prompt,
      workdir,
      ...(model !== undefined ? { model } : {}),
      ...(agent !== undefined ? { agent } : {}),
      ...(mcpServers !== undefined ? { mcpServers } : {}),
      ...(timeoutSeconds !== undefined ? { timeoutSeconds } : {}),
    };
    const call = (): Promise<RunResult> =>
      invoke === undefined
        ? runner.run(request, signal)
        : invoke(runner, request, { round, role: this.role, bytes });
    let result = await call();
    if (!result.succeeded() && signal?.aborted !== true) {
      result = await call();
    }

    if (!result.succeeded()) {
      return new AgentMessage(
        this.role,
        MessageType.Critique,
        `The runner failed and could not take part: ${failureLine(result.failureText())}`,
        round,
        // A call that a cancel stopped says nothing about whether the participant can run.
        signal?.aborted === true ? undefined : true,
      );
    }
    return AgentMessage.fromReply(this.role, result.output, round);
  }

  /**
   * From the part that never changes to the part that does: the role, the reply protocol, the topic, and last the
   * discussion with the round it enters. Every round of one participant therefore starts with the same bytes, so a
   * provider's prefix cache can match (specs/context-selection, AC-07). Round 1 has no discussion and no round line.
   */
  private prompt(
    topic: string,
    board: Blackboard,
    round: number,
  ): { readonly prompt: string; readonly bytes: PromptByteBreakdown } {
    const transcript = board.transcript();
    const prompt = [
      `You are the "${this.role}" in a structured review. Decide on the topic below.`,
      '## Reply protocol\nBegin your reply with exactly one keyword followed by a colon: ' +
        'AGREEMENT (you approve as it stands), CRITIQUE (you require changes; list them), ' +
        'PROPOSAL (you suggest an alternative) or QUESTION. Only AGREEMENT counts as approval.',
      `## Topic\n${topic}`,
      transcript === '' ? null : `## Discussion so far (entering round ${round})\n${transcript}`,
    ]
      .filter((part): part is string => part !== null)
      .join('\n\n');
    const parts = this.options.topicBytes;
    return {
      prompt,
      bytes: {
        totalBytes: utf8Bytes(prompt),
        goalBytes: parts?.goalBytes ?? utf8Bytes(topic),
        inputsBytes: parts?.inputsBytes ?? 0,
        contextBytes: parts?.contextBytes ?? 0,
        boardBytes: 0,
        transcriptBytes: utf8Bytes(transcript),
        feedbackBytes: 0,
      },
    };
  }
}
