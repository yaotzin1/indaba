/**
 * Redaction of text that arrives in chunks (specs/logging, AC-24, AC-25). A redaction function sees one string, so a
 * credential split across two chunks would pass it. This releases whole lines only: a line is never cut, because no
 * place inside one is known to be outside every credential. A private key block is held to its end, and so is a line
 * that ends by naming a credential (`Bearer`, `Authorization:`). What outgrows the limit is left out, never released
 * in parts. Pure and reads no clock.
 */
import { REDACTED } from './redaction.js';

export interface StreamRedactorOptions {
  /** The longest text held while waiting for its line to end; more than this is left out, not released unchecked. */
  readonly maxHeld?: number;
}

export interface StreamRedactor {
  /** Takes the next chunk and returns the lines that can be released now, redacted; often the empty string. */
  write(chunk: string): string;
  /** Returns what is still held, redacted, and starts over. */
  end(): string;
}

// A chosen value, not a measurement (specs/logging, C-03).
const MAX_HELD = 64 * 1024;
/** What is remembered of text left out, so that a key header or a naming word at its end is still found. */
const KEPT = 256;

const LEFT_OUT = `${REDACTED} (a line too long to check was left out)\n`;

/** The first line of a private key block, built from parts so that no file holds one. */
const KEY_BEGIN = new RegExp(`-{5}BEGIN [A-Z ]*${'PRIVATE'} KEY-{5}`, 'g');
const KEY_END = new RegExp(`-{5}END [A-Z ]*${'PRIVATE'} KEY-{5}`);

/** Text that ends by naming a credential whose value is still to come. */
const LEAD_IN =
  /\b(?:bearer|(?:proxy-)?authorization["']?(?:\s*[:=](?:\s*["'])?(?:\s*(?:bearer|basic|token|digest))?)?)\s*$/i;

/** Where a private key block that has not ended yet starts, or -1. */
function openKeyAt(text: string): number {
  const last = [...text.matchAll(KEY_BEGIN)].at(-1);
  return last === undefined || KEY_END.test(text.slice(last.index)) ? -1 : last.index;
}

/** Where the naming word at the end of `text` starts, or -1. */
function leadInAt(text: string): number {
  // The blank space after the word can be any length, so it is not counted in how far back to look.
  const body = text.trimEnd();
  const from = Math.max(0, body.length - KEPT);
  const found = LEAD_IN.exec(body.slice(from));
  return found === null ? -1 : from + found.index;
}

/** How much of `text` can be released: whole lines, none of which has something still to come after it. */
function releasable(text: string): number {
  let end = text.lastIndexOf('\n') + 1;
  while (end > 0) {
    const head = text.slice(0, end);
    const key = openKeyAt(head);
    const open = key >= 0 ? key : leadInAt(head);
    if (open < 0) {
      break;
    }
    end = text.lastIndexOf('\n', open) + 1;
  }
  return end;
}

export function createStreamRedactor(
  redact: (text: string) => string,
  options: StreamRedactorOptions = {},
): StreamRedactor {
  const maxHeld = options.maxHeld ?? MAX_HELD;
  /** Text not yet released; while something is being left out, only the end of what was. */
  let held = '';
  let leftOut: 'nothing' | 'line' | 'key' = 'nothing';

  /** Takes a chunk while a line is being left out; returns what of the chunk follows it. */
  const skipLine = (chunk: string): string => {
    const newline = chunk.indexOf('\n');
    const upTo = newline < 0 ? chunk.length : newline + 1;
    const dropped = held + chunk.slice(0, upTo);
    held = dropped.slice(-KEPT);
    if (openKeyAt(dropped) >= 0) {
      leftOut = 'key';
    } else if (newline >= 0 && leadInAt(dropped) < 0) {
      leftOut = 'nothing';
      held = '';
    }
    return chunk.slice(upTo);
  };

  /** Takes a chunk while a key block is being left out; returns what of the chunk follows it. */
  const skipKey = (chunk: string): string => {
    const window = held + chunk;
    const end = KEY_END.exec(window);
    if (end === null) {
      held = window.slice(-KEPT);
      return '';
    }
    leftOut = 'nothing';
    held = '';
    return window.slice(end.index + end[0].length);
  };

  /** Takes a chunk when nothing is being left out. */
  const take = (chunk: string): string => {
    let text = held + chunk;
    // Without a new line there is nothing new to release.
    if (!chunk.includes('\n') && text.length <= maxHeld) {
      held = text;
      return '';
    }
    const end = releasable(text);
    let out = end > 0 ? redact(text.slice(0, end)) : '';
    text = text.slice(end);
    if (text.length <= maxHeld) {
      held = text;
    } else if (openKeyAt(text) >= 0) {
      // The key shape matches to the end, so this much can be said; the rest is dropped until the block ends.
      out += redact(text);
      leftOut = 'key';
      held = text.slice(-KEPT);
    } else {
      out += LEFT_OUT;
      leftOut = 'line';
      held = text.slice(-KEPT);
    }
    return out;
  };

  return {
    write(chunk) {
      let rest = chunk;
      while (leftOut !== 'nothing' && rest !== '') {
        rest = leftOut === 'line' ? skipLine(rest) : skipKey(rest);
      }
      return rest === '' ? '' : take(rest);
    },
    end() {
      const rest = leftOut === 'nothing' && held !== '' ? redact(held) : '';
      held = '';
      leftOut = 'nothing';
      return rest;
    },
  };
}
