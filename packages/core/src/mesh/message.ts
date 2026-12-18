export const MessageType = {
  Proposal: 'PROPOSAL',
  Critique: 'CRITIQUE',
  Agreement: 'AGREEMENT',
  Question: 'QUESTION',
  ToolIntent: 'TOOL_INTENT',
} as const;
export type MessageType = (typeof MessageType)[keyof typeof MessageType];

const REPLY_TAG = /^\s*[[(*#]*\s*(PROPOSAL|CRITIQUE|AGREEMENT|QUESTION|TOOL_INTENT)\b[\])*]*\s*[:\-–—]?\s*/i;

function isMessageType(value: string): value is MessageType {
  return Object.values<string>(MessageType).includes(value);
}

/** The type keyword a reply begins with, and how many characters of the text it and its punctuation take. */
export interface ReplyTag {
  readonly type: MessageType;
  readonly length: number;
}

/**
 * The type keyword at the start of a reply ("AGREEMENT: ...", "[CRITIQUE] ..."), or undefined when there is none. The
 * rule `AgentMessage.fromReply` reads a reply by; it adds no default, so a reply with no keyword has no tag.
 */
export function readReplyTag(text: string): ReplyTag | undefined {
  const match = REPLY_TAG.exec(text);
  const keyword = match?.[1]?.toUpperCase();
  return match !== null && keyword !== undefined && isMessageType(keyword)
    ? { type: keyword, length: match[0].length }
    : undefined;
}

/** Immutable envelope exchanged between agents on the blackboard. */
export class AgentMessage {
  constructor(
    readonly sender: string,
    readonly type: MessageType,
    readonly content: string,
    readonly round: number,
    /** True when the participant could not run: `content` then says why, and is not the participant's position. */
    readonly failed?: boolean,
  ) {}

  /**
   * Parses an agent reply. A reply starting with a type keyword ("AGREEMENT: ...",
   * "[CRITIQUE] ...") carries that type; anything else is treated as a PROPOSAL, which
   * can never count as approval.
   */
  static fromReply(sender: string, reply: string, round: number): AgentMessage {
    const text = reply.trim();
    const tag = readReplyTag(text);
    if (tag !== undefined) {
      return new AgentMessage(sender, tag.type, text.slice(tag.length).trim(), round);
    }
    return new AgentMessage(sender, MessageType.Proposal, text, round);
  }

  /**
   * Whitespace- and case-insensitive identity of the content, for repetition detection.
   * Compared only for equality, so the normalised text stands in for a hash (core has no crypto).
   */
  fingerprint(): string {
    return `${this.type}:${this.content.trim().replace(/\s+/g, ' ').toLowerCase()}`;
  }
}
