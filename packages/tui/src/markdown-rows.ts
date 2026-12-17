import type { MarkdownBlock, MarkdownDocument, MarkdownRun } from '@indaba/engine';
import { wrap } from './layout.js';
import type { Row, RowSegment, SegmentStyle } from './screen.js';

/** The label above a `mermaid` block: a diagram cannot be drawn in a terminal (specs/message-rendering, AC-19). */
export const MERMAID_NOTICE = 'Mermaid diagram, drawn in the web view (indaba ui)';

/** A word of a run, with the style it came from and whether a space stood before it. */
interface Atom {
  readonly text: string;
  readonly style: SegmentStyle;
  readonly spaceBefore: boolean;
}

const WORD = /(\s*)(\S+)/gu;

function styleOf(run: MarkdownRun, base: SegmentStyle): SegmentStyle {
  switch (run.kind) {
    case 'strong':
      return 'strong';
    case 'emphasis':
      return 'emphasis';
    case 'code':
      return 'code';
    case 'link':
      return 'link';
    default:
      return base;
  }
}

/** Splits runs into words that remember their style. A link is its text and then its address, as plain text. */
function atomsOf(runs: readonly MarkdownRun[], base: SegmentStyle): Atom[] {
  const atoms: Atom[] = [];
  let pendingSpace = false;
  const push = (text: string, style: SegmentStyle): void => {
    let first = true;
    for (const match of text.matchAll(WORD)) {
      const lead = match[1] ?? '';
      atoms.push({ text: match[2] ?? '', style, spaceBefore: lead !== '' || (first && pendingSpace) });
      first = false;
      pendingSpace = false;
    }
    // a space at the end of a run belongs before the first word of the next one
    if (/\s$/u.test(text)) {
      pendingSpace = true;
    }
  };
  for (const run of runs) {
    push(run.text, styleOf(run, base));
    if (run.kind === 'link' && run.href !== '') {
      pendingSpace = true;
      push(`(${run.href})`, base);
    }
  }
  return atoms;
}

const textOf = (segments: readonly RowSegment[]): string => segments.map((segment) => segment.text).join('');

function rowOf(segments: readonly RowSegment[], tone: Row['tone'] = 'normal'): Row {
  return { text: textOf(segments), tone, selected: false, segments };
}

/** Joins neighbouring segments of one style, so a row has as few as it needs. */
function merged(segments: readonly RowSegment[]): RowSegment[] {
  const out: RowSegment[] = [];
  for (const segment of segments) {
    const last = out[out.length - 1];
    if (last !== undefined && last.style === segment.style) {
      out[out.length - 1] = { text: last.text + segment.text, style: segment.style };
    } else if (segment.text !== '') {
      out.push(segment);
    }
  }
  return out;
}

/**
 * Lays words out in rows of at most `width` characters. The first row starts with `first`, the others with `rest` (a
 * hanging indent); a word wider than a row is cut at the width, as the plain rows are.
 */
function flow(
  atoms: readonly Atom[],
  width: number,
  first: string,
  rest: string,
  tone: Row['tone'],
  leadStyle: SegmentStyle = 'plain',
): Row[] {
  const rows: Row[] = [];
  let lead = first;
  let line: RowSegment[] = [];
  let used = 0;
  // a lead as wide as the pane (a long number in a narrow pane) is left off, so no row is wider than the pane
  const leadNow = (): string => (Array.from(lead).length >= width ? '' : lead);
  const room = (): number => Math.max(1, width - Array.from(leadNow()).length);
  const flush = (): void => {
    rows.push(rowOf(merged([{ text: leadNow(), style: leadStyle }, ...line]), tone));
    lead = rest;
    line = [];
    used = 0;
  };
  for (const atom of atoms) {
    const chars = Array.from(atom.text);
    let at = 0;
    while (at < chars.length) {
      const space = used > 0 && atom.spaceBefore && at === 0 ? 1 : 0;
      const remaining = chars.length - at;
      if (used > 0 && used + space + remaining > room()) {
        flush();
        continue;
      }
      const take = Math.min(remaining, room() - used - space);
      if (space === 1) {
        // the space is not underlined or bold: it has the style of the whole block, or none
        line.push({
          text: ' ',
          style: atom.style === 'heading' || atom.style === 'quote' ? atom.style : 'plain',
        });
      }
      line.push({ text: chars.slice(at, at + take).join(''), style: atom.style });
      used += space + take;
      at += take;
      if (at < chars.length) {
        flush();
      }
    }
  }
  if (line.length > 0 || rows.length === 0) {
    flush();
  }
  return rows;
}

/** Breaks a line of code at its spaces; only a word wider than the pane is cut inside (AC-09). */
function wrapCode(line: string, room: number): string[] {
  if (Array.from(line).length <= room) {
    return [line];
  }
  const rows: string[] = [];
  let current = '';
  for (const token of line.match(/\S+|\s+/gu) ?? []) {
    const length = Array.from(token).length;
    if (Array.from(current).length + length <= room) {
      current += token;
    } else if (token.trim() === '') {
      // a run of spaces that does not fit ends the row and is not carried to the next
      rows.push(current);
      current = '';
    } else {
      // a line that is only indentation so far gives no row of its own
      if (current.trim() !== '') {
        rows.push(current.trimEnd());
      }
      const pieces = wrap(token, room);
      current = pieces.pop() ?? '';
      rows.push(...pieces);
    }
  }
  if (current !== '') {
    rows.push(current);
  }
  return rows;
}

const blank = (): Row => ({ text: '', tone: 'normal', selected: false });

function blockRows(block: MarkdownBlock, width: number, ascii: boolean): Row[] {
  const mark = ascii ? '-' : '─';
  switch (block.kind) {
    case 'heading': {
      const rows = flow(atomsOf(block.runs, 'heading'), width, '', '', 'normal', 'heading');
      // the row under a heading keeps it visible with no colour or style at all (AC-10)
      const longest = Math.max(1, ...rows.map((row) => Array.from(row.text).length));
      return [...rows, rowOf([{ text: mark.repeat(Math.min(width, longest)), style: 'plain' }], 'dim')];
    }
    case 'paragraph':
      return flow(atomsOf(block.runs, 'plain'), width, '', '', 'normal');
    case 'item': {
      const indent = ' '.repeat(Math.min(block.depth * 2, Math.max(0, width - 4)));
      const marker = `${indent}${block.marker} `;
      return flow(
        atomsOf(block.runs, 'plain'),
        width,
        marker,
        ' '.repeat(Array.from(marker).length),
        'normal',
      );
    }
    case 'quote': {
      const bar = ascii ? '| ' : '│ ';
      return flow(atomsOf(block.runs, 'quote'), width, bar, bar, 'dim', 'quote');
    }
    case 'code': {
      const indent = width < 4 ? '' : '  ';
      const label =
        block.language === 'mermaid' ? [rowOf([{ text: MERMAID_NOTICE, style: 'plain' }], 'dim')] : [];
      // a tab is two spaces, as in the plain rows, so a row is never wider than the pane
      const lines = block.lines.flatMap((line) =>
        wrapCode(line.split(String.fromCharCode(9)).join('  '), Math.max(1, width - indent.length)),
      );
      return [
        ...label,
        ...lines.map((line) =>
          rowOf(
            merged([
              { text: indent, style: 'plain' },
              { text: line, style: 'code' },
            ]),
          ),
        ),
      ];
    }
    default:
      return [rowOf([{ text: mark.repeat(Math.max(1, width)), style: 'plain' }], 'dim')];
  }
}

/**
 * A document as rows of at most `width` characters (specs/message-rendering, AC-09 and AC-10). A wrapped list item
 * continues under its text, code is indented and only cut where one word is wider than the pane, a link shows its text
 * and then its address, and a heading has a row under it, so nothing depends on a style being drawn. A blank row
 * separates blocks, except between two items of one list. Pure.
 */
export function markdownRows(document: MarkdownDocument, width: number, ascii: boolean): Row[] {
  const rows: Row[] = [];
  let previous: MarkdownBlock | undefined;
  for (const block of document.blocks) {
    if (previous !== undefined && !(previous.kind === 'item' && block.kind === 'item')) {
      rows.push(blank());
    }
    rows.push(...blockRows(block, width, ascii));
    previous = block;
  }
  return rows;
}
