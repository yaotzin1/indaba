import { readMarkdown } from '@indaba/engine';
import { describe, expect, it } from 'vitest';
import { MERMAID_NOTICE, markdownRows } from '../src/markdown-rows.js';
import type { Row } from '../src/screen.js';

const rowsOf = (text: string, width = 40, ascii = false): Row[] =>
  markdownRows(readMarkdown(text), width, ascii);
const texts = (rows: readonly Row[]): string[] => rows.map((row) => row.text);
const styles = (row: Row): string[] =>
  (row.segments ?? []).map((segment) => `${segment.style}:${segment.text}`);

describe('markdownRows (specs/message-rendering, AC-09, AC-10)', () => {
  it('wraps a list item under its text, not under its marker', () => {
    const rows = rowsOf('- one two three four five six seven', 16);
    expect(texts(rows)).toEqual(['• one two three', '  four five six', '  seven']);
    expect(rows.every((row) => Array.from(row.text).length <= 16)).toBe(true);
  });

  it('indents a numbered item under its number and a nested item by two spaces for each level', () => {
    expect(texts(rowsOf('1. alpha beta gamma delta', 12))).toEqual([
      '1. alpha',
      '   beta',
      '   gamma',
      '   delta',
    ]);
    expect(texts(rowsOf('- top\n  - nested item here', 14))).toEqual([
      '• top',
      '  • nested',
      '    item here',
    ]);
  });

  it('keeps the rows of one list together and separates other blocks with a blank row', () => {
    expect(texts(rowsOf('intro\n\n- a\n- b\n\nend'))).toEqual(['intro', '', '• a', '• b', '', 'end']);
  });

  it('styles bold, italic and inline code, and keeps the space around them', () => {
    const [row] = rowsOf('a **bold** and *slanted* and `code`, done');
    expect(row?.text).toBe('a bold and slanted and code, done');
    expect(row && styles(row)).toEqual([
      'plain:a ',
      'strong:bold',
      'plain: and ',
      'emphasis:slanted',
      'plain: and ',
      'code:code',
      'plain:, done',
    ]);
  });

  it('shows a link as its text and then its address', () => {
    const [row] = rowsOf('see [the docs](https://example.com/a) now', 80);
    expect(row?.text).toBe('see the docs (https://example.com/a) now');
    expect(row && styles(row)).toEqual(expect.arrayContaining(['link:the', 'link:docs']));
  });

  it('draws a heading with a row under it, so it stays visible with no style', () => {
    const rows = rowsOf('# Title here\n\ntext', 40);
    expect(texts(rows).slice(0, 2)).toEqual(['Title here', '──────────']);
    expect(rows[0]?.segments?.[0]?.style).toBe('heading');
    expect(texts(rowsOf('# Title here', 40, true))[1]).toBe('----------');
  });

  it('marks every row of a quote and a rule across the width', () => {
    expect(texts(rowsOf('> one two three four', 10))).toEqual(['│ one two', '│ three', '│ four']);
    expect(texts(rowsOf('> quoted', 20, true))).toEqual(['| quoted']);
    expect(texts(rowsOf('---', 5))).toEqual(['─────']);
  });

  it('indents code and cuts it only where a word is wider than the pane', () => {
    const rows = rowsOf('```\nconst answer = 42;\nabcdefghijklmnopqrstuvwxyz\n```', 12);
    expect(texts(rows)).toEqual([
      '  const',
      '  answer =',
      '  42;',
      '  abcdefghij',
      '  klmnopqrst',
      '  uvwxyz',
    ]);
  });

  it('labels a mermaid block as a diagram drawn in the web view', () => {
    const rows = rowsOf('```mermaid\ngraph TD\n```');
    expect(rows[0]?.text).toBe(MERMAID_NOTICE);
    expect(rows[1]?.text).toBe('  graph TD');
  });

  it('cuts a word wider than the pane and still fits a pane of three columns', () => {
    const rows = rowsOf('- abcdefghij\n\n# Zz', 3);
    expect(rows.every((row) => Array.from(row.text).length <= 3)).toBe(true);
    expect(
      texts(rows)
        .join('')
        .replaceAll(/[^a-j]/gu, ''),
    ).toBe('abcdefghij');
  });

  it('gives every row its text as the join of its segments', () => {
    const rows = rowsOf('# T\n\n**b** and [l](https://x.test) `c`\n\n> q\n\n- i\n\n```js\ncode\n```');
    for (const row of rows) {
      expect(row.segments === undefined || row.segments.map((s) => s.text).join('') === row.text).toBe(true);
    }
  });

  it('gives no empty row for indented code that has a word wider than the pane', () => {
    const rows = rowsOf(`\`\`\`\n      ${'x'.repeat(30)}\n\`\`\``, 20);
    expect(texts(rows).every((row) => row.trim() !== '')).toBe(true);
    expect(texts(rows).join('').replaceAll(/[^x]/gu, '')).toBe('x'.repeat(30));
    expect(rows.every((row) => Array.from(row.text).length <= 20)).toBe(true);
  });

  it('draws a tab in code as two spaces, so a row is never wider than the pane', () => {
    const rows = rowsOf('```\n\tif (x) {\n```', 20);
    expect(texts(rows)).toEqual(['    if (x) {']);
  });

  it('leaves off a marker or a bar that is as wide as the pane, so no row is wider', () => {
    for (const [source, width] of [
      ['> quoted words', 2],
      ['10. numbered', 4],
      ['- a', 1],
    ] as const) {
      const rows = rowsOf(source, width);
      expect(rows.every((row) => Array.from(row.text).length <= width)).toBe(true);
      expect(rows.length).toBeGreaterThan(0);
    }
  });

  it('gives nothing for an empty document', () => {
    expect(rowsOf('')).toEqual([]);
  });
});
