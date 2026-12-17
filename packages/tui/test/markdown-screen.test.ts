import type { RunRecord } from '@indaba/engine';
import { describe, expect, it } from 'vitest';
import { buildScreen, computeLayout, initialUi, type Row, reduceUi } from '../src/index.js';
import { helpRows, outputLinesOf } from '../src/screen.js';
import { root, run, stepStart, T, TRACE } from './fixtures.js';

const text = (rows: readonly Row[]): string => rows.map((r) => r.text).join('\n');
const options = { ascii: false, attached: false };
const context = { steps: 1, outputLines: 10, pageSize: 5, attached: false };

const REPLY =
  '# Findings\n\n- **first** item that is long enough to wrap onto a second row\n- second\n\n`code` here';

/** A step with one call of the given kind, whose output is `words`. */
function stepWith(operation: 'invoke_agent' | 'execute_tool', words: string): RunRecord[] {
  return [
    root(),
    stepStart('only'),
    {
      type: 'span_started',
      at: T(2),
      traceId: TRACE,
      spanId: 'c-1',
      parentSpanId: 's-only',
      name: `${operation} claude-code`,
      attributes: { 'indaba.runner': 'claude-code' },
    },
    { type: 'output', at: T(2), traceId: TRACE, spanId: 'c-1', seq: 0, text: `${words}\n`, cut: false },
  ];
}

const shown = (records: RunRecord[], ui = initialUi()): readonly Row[] =>
  buildScreen(run(...records), ui, computeLayout(90, 40), options).detail;

describe('Markdown in the output pane (specs/message-rendering, AC-09, AC-13)', () => {
  it('draws an agent reply from its Markdown, with a hanging indent and no marks', () => {
    const rows = shown(stepWith('invoke_agent', REPLY));
    const body = text(rows);
    expect(body).toContain('Findings');
    expect(body).not.toContain('# Findings');
    expect(body).not.toContain('**first**');
    expect(body).toContain('• first item');
    expect(rows.some((row) => row.segments?.some((segment) => segment.style === 'strong') === true)).toBe(
      true,
    );
  });

  it('shows the source exactly as it was written when `m` is pressed, and draws it again on the next press', () => {
    const records = stepWith('invoke_agent', REPLY);
    const source = reduceUi(initialUi(), { char: 'm' }, context);
    expect(source.source).toBe(true);
    const rows = shown(records, source);
    expect(text(rows)).toContain('# Findings');
    expect(text(rows)).toContain('- **first** item');
    expect(rows.every((row) => row.segments === undefined)).toBe(true);
    expect(reduceUi(source, { char: 'm' }, context).source).toBe(false);
  });

  it('does not draw the output of a shell command, which is not Markdown', () => {
    const rows = shown(stepWith('execute_tool', '# not a heading\n- not a list'));
    expect(text(rows)).toContain('# not a heading');
    expect(rows.every((row) => row.segments === undefined)).toBe(true);
  });

  it('counts the rows as drawn, so scrolling and the pane agree', () => {
    const state = run(...stepWith('invoke_agent', REPLY));
    const layout = computeLayout(90, 40);
    for (const source of [false, true]) {
      for (const ascii of [false, true]) {
        const ui = { ...initialUi(), source };
        const screen = buildScreen(state, ui, layout, { ascii, attached: false });
        expect(screen.outputLines).toBe(outputLinesOf(state, ui, layout.detailWidth, ascii));
      }
    }
    const drawn = outputLinesOf(state, initialUi(), 30);
    const raw = outputLinesOf(state, { ...initialUi(), source: true }, 30);
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).not.toBe(raw);
  });

  it('says in the footer which view the key would give, and lists the key in the help', () => {
    const state = run(...stepWith('invoke_agent', REPLY));
    const footer = (ui = initialUi()): string =>
      buildScreen(state, ui, computeLayout(140, 40), options).footer.text;
    expect(footer()).toContain('m source');
    expect(footer({ ...initialUi(), source: true })).toContain('m drawn');
    expect(text(helpRows(80, false))).toContain('m            the replies as written / drawn');
  });

  it('removes terminal control sequences before it reads the Markdown', () => {
    const esc = String.fromCharCode(27);
    const hostile = `**bold${esc}[31m** and \`co${esc}[2Jde\` and [l${esc}[1mink](https://x.test/a${esc}[0m)`;
    const rows = shown(stepWith('invoke_agent', hostile));
    expect(text(rows)).not.toContain(esc);
    expect(rows.flatMap((row) => row.segments ?? []).some((segment) => segment.text.includes(esc))).toBe(
      false,
    );
  });

  it('leaves `m` alone while the help is open', () => {
    const help = { ...initialUi(), help: true };
    expect(reduceUi(help, { char: 'm' }, context).source).toBe(false);
  });
});

describe('drawing the segments with Ink', () => {
  it('draws the words of a styled row on one line, without the Markdown marks', async () => {
    const { renderToString, h } = await import('../src/ink/adapter.js');
    const { ScreenView } = await import('../src/ink/view.js');
    const layout = computeLayout(100, 30);
    const screen = buildScreen(
      run(...stepWith('invoke_agent', 'a **bold** word and `code`')),
      initialUi(),
      layout,
      options,
    );
    const drawn = renderToString(h(ScreenView, { screen, layout, color: true, ascii: false }), {
      columns: 100,
    });
    const stripped = drawn.replaceAll(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'gu'), '');
    expect(stripped).toContain('a bold word and code');
    expect(stripped).not.toContain('**');
  });
});
