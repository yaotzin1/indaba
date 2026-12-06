import { type MessageType, readReplyTag } from '../mesh/message.js';
import type { OutputBlockView, StepView } from '../web-contract/index.js';

/** What the header of one block of output says (specs/message-rendering, AC-03). */
export interface OutputBlockHeader {
  /** The debate participant (its role), when the call was part of a debate. */
  readonly participant: string | undefined;
  /** The runner's name; `?` when the block's call is not among the step's runners. */
  readonly runner: string;
  readonly model: string | undefined;
  readonly round: number | undefined;
  /** The message type the reply begins with, only when it begins with one. */
  readonly kind: MessageType | undefined;
}

/** The first line of a block that is not blank, or '' when there is none. */
function firstLine(block: OutputBlockView): string {
  for (const line of block.lines) {
    if (line.trim() !== '') {
      return line;
    }
  }
  return block.partialLine;
}

function hasText(block: OutputBlockView): boolean {
  return block.lines.some((line) => line.trim() !== '') || block.partialLine.trim() !== '';
}

/**
 * The header of each block of a step's output, in the order of `step.blocks`; every one is undefined when fewer than two
 * blocks have text, so a step of one call looks as it always did (AC-04). Pure: the same view gives the same headers.
 */
export function outputBlockHeaders(step: StepView): readonly (OutputBlockHeader | undefined)[] {
  const blocks = step.blocks ?? [];
  if (blocks.filter(hasText).length < 2) {
    return blocks.map(() => undefined);
  }
  return blocks.map((block) => {
    const runner = step.runners.find((r) => r.spanId === block.spanId);
    return {
      participant: runner?.participant,
      runner: runner?.name ?? '?',
      model: runner?.model,
      round: runner?.round,
      kind: readReplyTag(firstLine(block))?.type,
    };
  });
}

/** One line for a header, such as `agent1 · claude-code (sonnet) · round 2 · AGREEMENT`; `ascii` separates with ` - `. */
export function formatOutputBlockHeader(header: OutputBlockHeader, ascii: boolean): string {
  const runner = header.model === undefined ? header.runner : `${header.runner} (${header.model})`;
  const parts = [
    ...(header.participant === undefined ? [] : [header.participant]),
    runner,
    ...(header.round === undefined ? [] : [`round ${header.round}`]),
    ...(header.kind === undefined ? [] : [header.kind]),
  ];
  return parts.join(ascii ? ' - ' : ' · ');
}

/**
 * The text of a block, its lines and the open one joined with newlines, with the message type it begins with removed:
 * the header shows it. The source view keeps the text as it was sent.
 */
export function outputBlockBody(block: OutputBlockView): string {
  const text = [...block.lines, ...(block.partialLine === '' ? [] : [block.partialLine])].join('\n');
  const start = text.length - text.trimStart().length;
  const tag = readReplyTag(text.slice(start));
  return tag === undefined ? text : text.slice(start + tag.length);
}
