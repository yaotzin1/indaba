import type { SpanAttributes } from './index.js';

/**
 * Where the bytes of a constructed prompt went, as exact UTF-8 counts (specs/context-selection, AC-10). Nothing here
 * is a token count and none is estimated from bytes (`no-invented-numbers`).
 */
export interface PromptByteBreakdown {
  readonly totalBytes: number;
  readonly goalBytes: number;
  readonly inputsBytes: number;
  readonly contextBytes: number;
  readonly boardBytes: number;
  readonly transcriptBytes: number;
  readonly feedbackBytes: number;
}

const encoder = new TextEncoder();

/** The length of a text in UTF-8 bytes; `undefined` and the empty text are 0. */
export function utf8Bytes(text: string | undefined): number {
  return text === undefined || text === '' ? 0 : encoder.encode(text).length;
}

/** The span attributes of a breakdown, under the names the spec fixes. */
export function promptByteAttributes(bytes: PromptByteBreakdown): SpanAttributes {
  return {
    'indaba.prompt.total_bytes': bytes.totalBytes,
    'indaba.prompt.goal_bytes': bytes.goalBytes,
    'indaba.prompt.inputs_bytes': bytes.inputsBytes,
    'indaba.prompt.context_bytes': bytes.contextBytes,
    'indaba.prompt.board_bytes': bytes.boardBytes,
    'indaba.prompt.transcript_bytes': bytes.transcriptBytes,
    'indaba.prompt.feedback_bytes': bytes.feedbackBytes,
  };
}
