import { describe, expect, it, vi } from 'vitest';

// as dashboard.test.ts: a fake terminal cannot show colour, and Ink reads CI as "draw only the last frame"
vi.hoisted(() => {
  process.env.FORCE_COLOR = '1';
  process.env.CI = 'true';
});

import { run as openHome } from '../src/home.js';
import { buildHomeScreen } from '../src/home-screen.js';
import { type HomeContext, type HomeState, initialHome, reduceHome, visibleRuns } from '../src/home-state.js';
import { h, renderToString } from '../src/ink/adapter.js';
import { ScreenView } from '../src/ink/view.js';
import { computeLayout, HOME_PROPORTIONS } from '../src/layout.js';
import { openAgain, reduceFlow } from '../src/run-flow.js';
import { buildScreen } from '../src/screen.js';
import { initialUi, type KeyName, reduceUi, type UiContext } from '../src/ui-state.js';
import { run as reduceRun, sampleRecords } from './fixtures.js';
import { makeRun } from './home-fixtures.js';
import { workflow } from './run-flow-fixtures.js';
import { FakeStdin, FakeStdout, until } from './terminal.js';

const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
const HOSTILE = `bad${ESC}]0;title${BEL}${ESC}[2J name`;
const NOW = new Date('2026-11-14T00:00:00.000Z');
const SIZES = [
  [40, 8],
  [60, 11],
  [80, 24],
  [120, 30],
  [160, 40],
  [200, 50],
] as const;

const hostileState = (): HomeState => ({
  ...initialHome(),
  loading: false,
  search: '',
  runs: [
    makeRun({ workflow: HOSTILE, goal: HOSTILE, stoppedAt: HOSTILE, status: 'failed' }),
    makeRun({ runId: 'b2' }),
  ],
});

const context: HomeContext = { attached: false, canOpen: true, pageSize: 5, canControl: true };
const press = (state: HomeState, ...keys: KeyName[]): HomeState =>
  keys.reduce((s, key) => reduceHome(s, { press: key }, context), state);

describe('every size fits the terminal', () => {
  it.each(SIZES)('%ix%i, Home and the dashboard, Unicode and ASCII', (columns, rows) => {
    for (const ascii of [false, true]) {
      const home = computeLayout(columns, rows, HOME_PROPORTIONS);
      const dash = computeLayout(columns, rows, { dock: true });
      const screens = [
        [home, buildHomeScreen(hostileState(), home, { ascii, canOpen: true, canControl: true, now: NOW })],
        [dash, buildScreen(reduceRun(...sampleRecords()), initialUi(), dash, { ascii, attached: false })],
      ] as const;
      for (const [layout, screen] of screens) {
        const frame = renderToString(h(ScreenView, { screen, layout, color: false, ascii }), { columns });
        // dim and bold marks are escapes and take no column
        const lines = frame.replace(new RegExp(`${ESC}\\[[0-9;]*m`, 'g'), '').split('\n');
        expect(lines.length).toBeLessThanOrEqual(rows);
        for (const line of lines) {
          expect(Array.from(line).length).toBeLessThanOrEqual(columns);
        }
        // the bottom line never reaches the bottom-right cell
        expect(Array.from(lines[lines.length - 1] ?? '').length).toBeLessThan(columns);
        expect(frame).not.toContain(`${ESC}]0;`);
        expect(frame).not.toContain(`${ESC}[2J`);
        if (ascii) {
          // Ink's own dim and bold marks are escapes; nothing above 7 bits is drawn
          expect(Array.from(frame).every((c) => (c.codePointAt(0) ?? 0) < 128)).toBe(true);
        }
      }
    }
  });
});

describe('Home filters, search and run again', () => {
  it('cycles the state and workflow filters, and x clears them', () => {
    const state = hostileState();
    const failed = press(state, { char: 'f' }, { char: 'f' }, { char: 'f' });
    expect(failed.stateFilter).toBe('failed');
    expect(visibleRuns(failed)).toHaveLength(1);
    const one = press(failed, { char: 'v' });
    expect(one.workflowFilter).toBeDefined();
    expect(press(one, { char: 'x' })).toMatchObject({ stateFilter: 'all', workflowFilter: undefined });
  });

  it('takes every key while searching, drops control characters, and Esc clears', () => {
    const searching = press(hostileState(), { char: '/' }, { char: 'q' }, { char: ESC }, { char: 'z' });
    expect(searching.search).toBe('qz');
    expect(searching.quit).toBe('none');
    expect(press(searching, 'backspace').search).toBe('q');
    expect(press(searching, 'enter')).toMatchObject({ searching: false, search: 'qz' });
    expect(press(searching, 'escape')).toMatchObject({ searching: false, search: '' });
  });

  it('asks before running again, and not for a run that is still going', () => {
    const state = press(hostileState(), { char: 'j' }, { char: 'R' });
    expect(state.flow?.kind).toBe('again');
    const running = { ...hostileState(), runs: [makeRun({ status: 'running' })] };
    expect(press(running, { char: 'R' })).toMatchObject({
      flow: undefined,
      notice: 'That run is still going',
    });
  });

  it('starts the only workflow of that name after y, and lets the person choose between several', () => {
    const asked = reduceFlow(openAgain('review'), { press: { char: 'y' } }).state;
    expect(asked?.kind).toBe('picking');
    const listed = (ids: string[]) =>
      reduceFlow(asked as never, {
        listed: { workflows: ids.map((id) => workflow({ id, name: 'review' })), truncated: false },
      }).state;
    expect(listed(['a'])?.kind).toBe('checking');
    expect(listed(['a', 'b'])).toMatchObject({ kind: 'picking', filter: 'review' });
    expect(listed([])).toMatchObject({
      kind: 'picking',
      error: 'review is not in the list as a valid workflow',
    });
    expect(reduceFlow(openAgain('review'), { press: { char: 'n' } }).state).toBeUndefined();
  });
});

describe('dashboard keys', () => {
  const ui = initialUi();
  const ctx: UiContext = {
    steps: 2,
    pageSize: 4,
    outputLines: 30,
    attempts: [1, 2],
    shownAttempt: 2,
    matchRows: [2, 20],
    costLines: 10,
    attached: false,
    defaultSelected: 1,
  };
  const keys = (...all: KeyName[]) => all.reduce((s, k) => reduceUi(s, k, ctx), ui);
  const chars = (text: string) => Array.from(text).map((char) => ({ char }));

  it('moves between attempts, toggles wrapping and the cost panel', () => {
    expect(keys({ char: ',' }).attempt).toBe(1);
    expect(keys({ char: ',' }, { char: '.' }).attempt).toBe(2);
    expect(keys({ char: 'w' }).wrap).toBe(false);
    expect(keys({ char: 'c' }).panel).toBe('cost');
    expect(keys({ char: 'c' }, { char: 'c' }).panel).toBe('output');
  });

  it('searches the output, and n and N walk the matches', () => {
    const found = keys({ char: '/' }, ...chars('ab'), 'enter');
    expect(found).toMatchObject({ search: 'ab', searching: false, match: 0 });
    expect(reduceUi(found, { char: 'n' }, ctx).match).toBe(1);
    expect(reduceUi(found, { char: 'N' }, ctx).match).toBe(1);
    expect(reduceUi(found, 'escape', ctx).search).toBe('');
  });
});

describe('the alternate screen (AC-01)', () => {
  const ENTER = `${ESC}[?1049h`;
  const LEAVE = `${ESC}[?1049l`;

  async function open(alternateScreen: boolean | undefined): Promise<string> {
    const stdout = new FakeStdout(80, 24);
    const stdin = new FakeStdin();
    const controller = new AbortController();
    const done = openHome({
      listRuns: async () => [],
      ascii: false,
      color: false,
      stdout: stdout as never,
      stdin: stdin as never,
      signal: controller.signal,
      ...(alternateScreen === undefined ? {} : { alternateScreen }),
    });
    await until(() => stdout.text.includes('no runs yet'));
    controller.abort();
    await done;
    expect(stdin.rawMode).toBe(false);
    return stdout.text;
  }

  it('is entered by default and left when the screen closes, even on an abort', async () => {
    const written = await open(undefined);
    expect(written).toContain(ENTER);
    expect(written.lastIndexOf(LEAVE)).toBeGreaterThan(written.indexOf(ENTER));
  });

  it('is not entered when the caller says no', async () => {
    expect(await open(false)).not.toContain(ENTER);
  });
});
