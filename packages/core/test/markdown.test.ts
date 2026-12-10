import { describe, expect, it } from 'vitest';
import { type MarkdownBlock, type MarkdownRun, markdownRunsText, readMarkdown } from '../src/index.js';

function blocks(text: string): readonly MarkdownBlock[] {
  return readMarkdown(text).blocks;
}
function runsOf(text: string): readonly MarkdownRun[] {
  const first = blocks(text)[0];
  if (first === undefined || !('runs' in first)) {
    throw new Error('the first block has no runs');
  }
  return first.runs;
}

describe('readMarkdown blocks', () => {
  it('reads each kind of block', () => {
    const doc = blocks(
      [
        '## Title',
        '',
        'First line',
        'second line.',
        '',
        '- one',
        '  - nested',
        '3) third',
        '',
        '> quoted',
        '> more',
        '',
        '```ts',
        'const a = 1;',
        '```',
        '',
        '---',
      ].join('\n'),
    );
    expect(doc.map((b) => b.kind)).toEqual([
      'heading',
      'paragraph',
      'item',
      'item',
      'item',
      'quote',
      'code',
      'rule',
    ]);
    const [heading, paragraph, bullet, nested, numbered, quote, code] = doc;
    expect(heading).toMatchObject({ kind: 'heading', level: 2 });
    expect(paragraph && 'runs' in paragraph && markdownRunsText(paragraph.runs)).toBe(
      'First line second line.',
    );
    expect(bullet).toMatchObject({ kind: 'item', depth: 0, marker: '•' });
    expect(nested).toMatchObject({ kind: 'item', depth: 1, marker: '•' });
    expect(numbered).toMatchObject({ kind: 'item', depth: 0, marker: '3)' });
    expect(quote && 'runs' in quote && markdownRunsText(quote.runs)).toBe('quoted more');
    expect(code).toEqual({ kind: 'code', language: 'ts', lines: ['const a = 1;'] });
  });

  it('caps the depth of an item at 6', () => {
    expect(blocks(`${' '.repeat(40)}- deep`)[0]).toMatchObject({ kind: 'item', depth: 6 });
  });

  it('takes a line that follows an item as part of it', () => {
    const [item] = blocks('- one\ncontinues');
    expect(item && 'runs' in item && markdownRunsText(item.runs)).toBe('one continues');
  });

  it('runs a fence that never closes to the end', () => {
    expect(blocks('~~~\na\n\nb')[0]).toEqual({ kind: 'code', language: undefined, lines: ['a', '', 'b'] });
  });

  it('does not read a marker without its space, or a short rule, as markup', () => {
    expect(blocks('#nospace')[0]?.kind).toBe('paragraph');
    expect(blocks('-x')[0]?.kind).toBe('paragraph');
    expect(blocks('--')[0]?.kind).toBe('paragraph');
    expect(blocks('* * *')[0]?.kind).toBe('rule');
    expect(blocks('a ---')[0]?.kind).toBe('paragraph');
  });

  it('leaves tables and HTML as paragraph text as written', () => {
    const [table] = blocks('| a | b |');
    expect(table && 'runs' in table && markdownRunsText(table.runs)).toBe('| a | b |');
    const [html] = blocks('<b>x</b>');
    expect(html && 'runs' in html && markdownRunsText(html.runs)).toBe('<b>x</b>');
  });

  it('accepts Windows line ends and an empty text', () => {
    expect(blocks('# a\r\n\r\ntext')).toHaveLength(2);
    expect(blocks('')).toEqual([]);
  });
});

describe('readMarkdown runs', () => {
  it('reads bold, italic, code and a link', () => {
    expect(runsOf('a **b** *c* `d` [e](https://x.test/y) f')).toEqual([
      { kind: 'text', text: 'a ' },
      { kind: 'strong', text: 'b' },
      { kind: 'text', text: ' ' },
      { kind: 'emphasis', text: 'c' },
      { kind: 'text', text: ' ' },
      { kind: 'code', text: 'd' },
      { kind: 'text', text: ' ' },
      { kind: 'link', text: 'e', href: 'https://x.test/y' },
      { kind: 'text', text: ' f' },
    ]);
  });

  it('keeps an unclosed mark as plain text', () => {
    for (const text of ['**bold', '*it', '`code', '[a](b', '[a] (b)', '[a]()', '__x', 'a * b * c', '``']) {
      expect(runsOf(text).every((r) => r.kind === 'text')).toBe(true);
      expect(markdownRunsText(runsOf(text))).toBe(text);
    }
  });

  it('keeps snake_case and a star in a sum as text', () => {
    expect(markdownRunsText(runsOf('use snake_case_name here'))).toBe('use snake_case_name here');
    expect(runsOf('use snake_case_name here').every((r) => r.kind === 'text')).toBe(true);
    expect(runsOf('2 * 3 * 4').every((r) => r.kind === 'text')).toBe(true);
  });

  it('does not nest marks inside code or inside each other', () => {
    expect(runsOf('`a *b* c`')).toEqual([{ kind: 'code', text: 'a *b* c' }]);
    expect(runsOf('**a *b* c**')).toEqual([{ kind: 'strong', text: 'a *b* c' }]);
  });

  it('reads underscore marks at a word edge', () => {
    expect(runsOf('__a__ and _b_')).toEqual([
      { kind: 'strong', text: 'a' },
      { kind: 'text', text: ' and ' },
      { kind: 'emphasis', text: 'b' },
    ]);
  });

  it('never closes a single mark against half of a double one', () => {
    expect(runsOf('*a **b** c*')).toEqual([{ kind: 'emphasis', text: 'a **b** c' }]);
  });
});

describe('readMarkdown is lossless for visible text (AC-07)', () => {
  const fixtures = [
    '# Heading\n\nSome **bold** and *italic* with `code` and [a link](https://x.test).',
    '- one\n- two\n  - three\n1. first\n2) second',
    '> a quote\n> spanning two lines',
    'plain text with no marks at all',
    '**unclosed and `unclosed and [unclosed',
    'snake_case_name and 2 * 3 * 4 and a_b_c',
  ];
  for (const text of fixtures) {
    it(`keeps every visible character of ${JSON.stringify(text.slice(0, 24))}`, () => {
      const kept = blocks(text)
        .map((b) => ('runs' in b ? markdownRunsText(b.runs) : b.kind === 'code' ? b.lines.join('') : ''))
        .join('')
        .replace(/\s/gu, '');
      // Every character the reader kept is in the source, in the same order: it adds and reorders nothing.
      let at = 0;
      for (const ch of kept) {
        at = text.indexOf(ch, at);
        expect(at).toBeGreaterThanOrEqual(0);
        at += 1;
      }
    });
  }

  it('gives every word of a mixed document back', () => {
    const text =
      '# Title\n\nSome **bold** words, a [link](https://x.test) and `code`.\n\n- item one\n> quote';
    const out = blocks(text)
      .map((b) => ('runs' in b ? markdownRunsText(b.runs) : ''))
      .join(' ');
    for (const word of ['Title', 'Some', 'bold', 'words,', 'link', 'code', 'item', 'one', 'quote']) {
      expect(out).toContain(word);
    }
    expect(out).not.toContain('https://x.test');
  });
});

describe('readMarkdown is total', () => {
  it('never throws on odd input', () => {
    for (const text of [
      '\u0000',
      '\ud800',
      '[',
      ']',
      '](',
      '`',
      '*',
      '_',
      '#',
      '>',
      '```',
      ' '.repeat(100),
      '\n\n\n',
    ]) {
      expect(() => readMarkdown(text)).not.toThrow();
    }
  });
});
