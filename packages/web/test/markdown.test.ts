// @vitest-environment happy-dom
import type { DiscussionView } from '@indaba/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { buildGraph } from '../src/graph-model.js';
import { Markdown, safeAddress } from '../src/ui/Markdown.js';
import { StepPanel, tailForMarkdown } from '../src/ui/StepPanel.js';
import { liveRun, runner, step, T } from './fixtures.js';

afterEach(cleanup);

const NOW = Date.parse(T(30));
const draw = (text: string): HTMLElement => render(h(Markdown, { text })).container;
/** Pieces of hostile text are built from fragments, so this file holds no working payload. */
const IMG = `<img src=x on${'error'}=alert(1)>`;
const SCRIPT = `<${'script'}>alert(2)</${'script'}>`;
const JS = ['java', 'script', ':alert(3)'].join('');

describe('Markdown in the web view (specs/message-rendering, AC-11)', () => {
  it('draws headings, paragraphs, bold, italic, code, quotes, rules and fenced code as elements', () => {
    const c = draw(
      '# Title\n\nsome **bold** and *slanted* and `code`\n\n> quoted\n\n---\n\n```ts\nconst a = 1;\n```',
    );
    expect(c.querySelector('h2')?.textContent).toBe('Title');
    expect(c.querySelector('p strong')?.textContent).toBe('bold');
    expect(c.querySelector('p em')?.textContent).toBe('slanted');
    expect(c.querySelector('p code')?.textContent).toBe('code');
    expect(c.querySelector('blockquote')?.textContent).toBe('quoted');
    expect(c.querySelector('hr')).not.toBeNull();
    expect(c.querySelector('pre code')?.textContent).toBe('const a = 1;');
  });

  it('starts headings at h2, because the page owns h1, and stops at h6', () => {
    const c = draw('# one\n\n###### six');
    expect(c.querySelector('h1')).toBeNull();
    expect(c.querySelector('h2')?.textContent).toBe('one');
    expect(c.querySelector('h6')?.textContent).toBe('six');
  });

  it('draws bullet and numbered lists, nested', () => {
    const c = draw('- a\n  - b\n- c\n\n1. one\n2. two');
    const lists = c.querySelectorAll('ul, ol');
    expect(lists).toHaveLength(3);
    expect(c.querySelector('ul > li > ul > li')?.textContent).toBe('b');
    expect(c.querySelector('ol')?.querySelectorAll('li')).toHaveLength(2);
    expect(c.querySelector('ol')?.getAttribute('start')).toBe('1');
  });

  it('shows what an agent wrote as text and never as markup', () => {
    const c = draw(`${IMG}\n\n${SCRIPT}\n\n**${IMG}**`);
    expect(c.querySelector('img, script')).toBeNull();
    expect(c.textContent).toContain(IMG);
    expect(c.textContent).toContain(SCRIPT);
    expect(c.querySelector('strong')?.textContent).toBe(IMG);
  });

  it('opens only http and https links, in a new tab, with no referrer', () => {
    const c = draw('see [docs](https://example.com/a?b=1) now');
    const link = c.querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://example.com/a?b=1');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(c.textContent).toContain('docs (https://example.com/a?b=1)');
  });

  it('does not make a link of any other address, and still shows the address', () => {
    const c = draw(`[click](${JS}) and [mail](mailto:a@b.test) and [rel](/a/b)`);
    expect(c.querySelector('a')).toBeNull();
    expect(c.textContent).toContain(`click (${JS})`);
    expect(c.textContent).toContain('mail (mailto:a@b.test)');
  });

  it('reads the scheme as a browser does, so a hidden scheme is refused', () => {
    expect(safeAddress('https://example.com')).toBe('https://example.com/');
    expect(safeAddress('java\tscript:alert(1)')).toBeUndefined();
    expect(safeAddress(' javascript:alert(1)')).toBeUndefined();
    expect(safeAddress('data:text/html,x')).toBeUndefined();
    expect(safeAddress('not an address')).toBeUndefined();
  });

  it('draws nothing for an empty reply', () => {
    expect(draw('').textContent).toBe('');
  });
});

describe('the newest lines of a reply', () => {
  it('gives a cut that starts inside a code fence its fence back, so the rest is not one block of code', () => {
    const lines = ['```', 'a', 'b', '```', 'after', '```', 'c', '```'];
    expect(tailForMarkdown(lines, 8)).toEqual(lines);
    expect(tailForMarkdown(lines, 6)).toEqual(['```', ...lines.slice(2)]);
    expect(tailForMarkdown(lines, 4)).toEqual(lines.slice(4));
    expect(tailForMarkdown(lines, 2)).toEqual(['```', ...lines.slice(6)]);
  });
});

describe('Show source (AC-13)', () => {
  const graph = buildGraph(liveRun());
  const base = graph.nodes.find((n) => n.id === 'code');
  if (base === undefined) throw new Error('fixture');

  const agentStep = (output: string[], operation = 'invoke_agent') => ({
    ...base,
    step: step('code', {
      status: 'COMPLETED',
      output,
      runners: [runner({ spanId: 'c1', operation })],
      blocks: [{ spanId: 'c1', lines: output, partialLine: '' }],
    }),
  });
  const panel = (node: typeof base, load?: () => Promise<DiscussionView | undefined>) =>
    render(
      h(StepPanel, {
        node,
        structureKnown: true,
        retriedBy: [],
        now: NOW,
        ...(load === undefined ? {} : { loadDiscussion: load }),
      }),
    );

  it('draws an agent reply and switches to the text as written and back', () => {
    const { container } = panel(agentStep(['# Title', '- **one**']));
    expect(container.querySelector('.markdown h2')?.textContent).toBe('Title');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show source' }));
    expect(container.querySelector('.markdown')).toBeNull();
    expect(container.querySelector('pre')?.textContent).toBe('# Title\n- **one**');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show source' }));
    expect(container.querySelector('.markdown h2')).not.toBeNull();
  });

  it('shows the output of a command as written and offers no switch', () => {
    const { container } = panel(agentStep(['# not markdown'], 'execute_tool'));
    expect(container.querySelector('.markdown')).toBeNull();
    expect(container.querySelector('pre')?.textContent).toBe('# not markdown');
    expect(screen.queryByRole('checkbox', { name: 'Show source' })).toBeNull();
  });

  it('draws the messages of a discussion too, with a switch of their own', async () => {
    const view: DiscussionView = {
      stepId: 'code',
      outcome: 'reached',
      rounds: 1,
      messages: [{ round: 1, sender: 'claude', type: 'CRITIQUE', content: '- **fix** the loop' }],
    };
    const debating = {
      ...base,
      step: step('code', { status: 'COMPLETED', consensus: { outcome: 'reached', rounds: 1 } }),
    };
    const { container } = panel(debating, async () => view);
    fireEvent.click(screen.getByRole('button', { name: 'Show the discussion' }));
    expect((await screen.findByText('fix')).tagName).toBe('STRONG');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show source' }));
    expect(container.querySelector('.message pre')?.textContent).toBe('- **fix** the loop');
  });
});
