/**
 * A reader for the small subset of Markdown that agents write (specs/message-rendering, section 4, slice 2).
 *
 * The dashboard and the web view both draw what this returns; neither parses Markdown itself (AC-06). It is pure,
 * total (it never throws) and linear in the length of its input: every search for a closing mark is remembered, so a
 * mark that has no closer is searched for once, never again (AC-08). Anything it does not recognise stays plain text
 * exactly as written, and nothing visible is dropped but the marks it consumed (AC-07).
 *
 * It does not make text safe. Callers pass text that was already sanitised for where it is shown (AC-14).
 */

/** One piece of a line of text with one style. */
export type MarkdownRun =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'strong'; readonly text: string }
  | { readonly kind: 'emphasis'; readonly text: string }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'link'; readonly text: string; readonly href: string };

export type MarkdownBlock =
  | { readonly kind: 'heading'; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly runs: readonly MarkdownRun[] }
  | { readonly kind: 'paragraph'; readonly runs: readonly MarkdownRun[] }
  | {
      readonly kind: 'item';
      /** 0 for a top-level item; one more for each level of nesting, at most 6. */
      readonly depth: number;
      /** `•` for a bullet, or the number with its `.` or `)` as written. */
      readonly marker: string;
      readonly runs: readonly MarkdownRun[];
    }
  | { readonly kind: 'quote'; readonly runs: readonly MarkdownRun[] }
  | { readonly kind: 'code'; readonly language: string | undefined; readonly lines: readonly string[] }
  | { readonly kind: 'rule' };

export interface MarkdownDocument {
  readonly blocks: readonly MarkdownBlock[];
}

const MAX_DEPTH = 6;
const HEADING = /^ {0,3}(#{1,6}) +(.*)$/;
const QUOTE = /^ {0,3}> ?(.*)$/;
const BULLET = /^( *)[-*+] +(.*)$/;
const NUMBERED = /^( *)(\d{1,9}[.)]) +(.*)$/;

/** True for a word character, which keeps `snake_case` from becoming emphasis. */
function isWord(ch: string): boolean {
  return /^[\p{L}\p{N}]$/u.test(ch);
}

/**
 * Finds the next closing mark. A position that fails `ok` is skipped. A search that finds nothing is remembered in
 * `exhausted`: a later opener starts further right, so it cannot find what this one did not.
 */
class Closers {
  private readonly exhausted = new Set<string>();

  constructor(private readonly text: string) {}

  find(mark: string, from: number, ok: (at: number) => boolean): number {
    if (this.exhausted.has(mark)) {
      return -1;
    }
    let at = this.text.indexOf(mark, from);
    while (at !== -1 && !ok(at)) {
      at = this.text.indexOf(mark, at + 1);
    }
    if (at === -1) {
      this.exhausted.add(mark);
    }
    return at;
  }
}

/** Reads one line of text into runs. */
function readRuns(text: string): MarkdownRun[] {
  const runs: MarkdownRun[] = [];
  const closers = new Closers(text);
  let plain = '';
  let nextBracket = -2;
  let nextBracketFrom = 0;
  let nextParen = -2;
  let nextParenFrom = 0;

  const flush = (): void => {
    if (plain !== '') {
      runs.push({ kind: 'text', text: plain });
      plain = '';
    }
  };
  /** `indexOf` that reuses its last answer while that answer still lies ahead (keeps link scans linear). */
  const closeBracket = (from: number): number => {
    if (nextBracket === -1 && from >= nextBracketFrom) {
      return -1;
    }
    if (nextBracket >= from && from >= nextBracketFrom) {
      return nextBracket;
    }
    nextBracket = text.indexOf(']', from);
    nextBracketFrom = from;
    return nextBracket;
  };
  const closeParen = (from: number): number => {
    if (nextParen === -1 && from >= nextParenFrom) {
      return -1;
    }
    if (nextParen >= from && from >= nextParenFrom) {
      return nextParen;
    }
    nextParen = text.indexOf(')', from);
    nextParenFrom = from;
    return nextParen;
  };

  let i = 0;
  while (i < text.length) {
    const ch = text.charAt(i);

    if (ch === '`') {
      const end = closers.find('`', i + 1, () => true);
      if (end > i + 1) {
        flush();
        runs.push({ kind: 'code', text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    } else if (ch === '*' || ch === '_') {
      const double = text.charAt(i + 1) === ch;
      const mark = double ? ch + ch : ch;
      const start = i + mark.length;
      const before = i === 0 ? ' ' : text.charAt(i - 1);
      const opens =
        start < text.length &&
        text.charAt(start) !== ' ' &&
        text.charAt(start) !== ch &&
        (ch === '*' || !isWord(before));
      if (opens) {
        const end = closers.find(mark, start, (at) => {
          const prev = text.charAt(at - 1);
          if (prev === ' ' || at === start) {
            return false;
          }
          const after = text.charAt(at + mark.length);
          if (ch === '_' && after !== '' && isWord(after)) {
            return false;
          }
          // A single mark never closes against half of a double one.
          return double || (prev !== ch && after !== ch);
        });
        if (end > start) {
          flush();
          runs.push({ kind: double ? 'strong' : 'emphasis', text: text.slice(start, end) });
          i = end + mark.length;
          continue;
        }
      }
      plain += mark;
      i += mark.length;
      continue;
    } else if (ch === '[') {
      const close = closeBracket(i + 1);
      if (close > i + 1 && text.charAt(close + 1) === '(') {
        const paren = closeParen(close + 2);
        const href = paren === -1 ? '' : text.slice(close + 2, paren).trim();
        if (paren !== -1 && href !== '') {
          flush();
          runs.push({ kind: 'link', text: text.slice(i + 1, close), href });
          i = paren + 1;
          continue;
        }
      }
    }
    plain += ch;
    i += 1;
  }
  flush();
  return runs;
}

type Pending =
  | { readonly kind: 'paragraph'; readonly parts: string[] }
  | { readonly kind: 'quote'; readonly parts: string[] }
  | { readonly kind: 'item'; readonly depth: number; readonly marker: string; readonly parts: string[] };

function fenceOf(line: string): { readonly mark: string; readonly language: string | undefined } | undefined {
  const t = line.trimStart();
  const mark = t.startsWith('```') ? '```' : t.startsWith('~~~') ? '~~~' : '';
  if (mark === '' || line.length - t.length > 3) {
    return undefined;
  }
  const word = t.slice(mark.length).trim().split(/\s/u)[0] ?? '';
  return { mark, language: word === '' ? undefined : word };
}

/** Three or more of one of `-`, `*`, `_`, with nothing else but spaces. */
function isRule(line: string): boolean {
  const t = line.trim();
  const mark = t.charAt(0);
  if (mark !== '-' && mark !== '*' && mark !== '_') {
    return false;
  }
  let count = 0;
  for (let k = 0; k < t.length; k += 1) {
    const ch = t.charAt(k);
    if (ch === mark) {
      count += 1;
    } else if (ch !== ' ') {
      return false;
    }
  }
  return count >= 3;
}

function depthOf(spaces: string): number {
  return Math.min(MAX_DEPTH, Math.floor(spaces.length / 2));
}

/**
 * Reads the subset of spec section 4: headings, paragraphs, bullet and numbered items, quotes, fenced code, rules;
 * bold, italic, code and links inside a line. Total (never throws), linear in `text.length`, and lossless for visible
 * text (AC-07). Tables, HTML and images stay paragraph text as written.
 */
export function readMarkdown(text: string): MarkdownDocument {
  const blocks: MarkdownBlock[] = [];
  let pending: Pending | undefined;

  const flush = (): void => {
    if (pending === undefined) {
      return;
    }
    const runs = readRuns(pending.parts.join(' '));
    if (pending.kind === 'item') {
      blocks.push({ kind: 'item', depth: pending.depth, marker: pending.marker, runs });
    } else {
      blocks.push({ kind: pending.kind, runs });
    }
    pending = undefined;
  };

  const lines = text.split('\n');
  let k = 0;
  while (k < lines.length) {
    const line = (lines[k] ?? '').replace(/\r$/u, '');
    k += 1;

    const fence = fenceOf(line);
    if (fence !== undefined) {
      flush();
      const body: string[] = [];
      while (k < lines.length) {
        const next = (lines[k] ?? '').replace(/\r$/u, '');
        k += 1;
        if (next.trimStart().startsWith(fence.mark)) {
          break;
        }
        body.push(next);
      }
      blocks.push({ kind: 'code', language: fence.language, lines: body });
      continue;
    }
    if (line.trim() === '') {
      flush();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading !== null) {
      flush();
      const level = Math.min(6, (heading[1] ?? '#').length) as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ kind: 'heading', level, runs: readRuns((heading[2] ?? '').trim()) });
      continue;
    }
    if (isRule(line)) {
      flush();
      blocks.push({ kind: 'rule' });
      continue;
    }
    const quote = QUOTE.exec(line);
    if (quote !== null) {
      if (pending?.kind !== 'quote') {
        flush();
        pending = { kind: 'quote', parts: [] };
      }
      pending.parts.push((quote[1] ?? '').trim());
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet === null ? NUMBERED.exec(line) : null;
    if (bullet !== null || numbered !== null) {
      flush();
      const spaces = bullet?.[1] ?? numbered?.[1] ?? '';
      const marker = bullet !== null ? '•' : (numbered?.[2] ?? '');
      const body = bullet !== null ? (bullet[2] ?? '') : (numbered?.[3] ?? '');
      pending = { kind: 'item', depth: depthOf(spaces), marker, parts: [body.trim()] };
      continue;
    }
    if (pending === undefined) {
      pending = { kind: 'paragraph', parts: [] };
    }
    pending.parts.push(line.trim());
  }
  flush();
  return { blocks };
}

/** The text of a list of runs as plain text, without the marks, for tests and for widths. */
export function markdownRunsText(runs: readonly MarkdownRun[]): string {
  let out = '';
  for (const run of runs) {
    out += run.text;
  }
  return out;
}
