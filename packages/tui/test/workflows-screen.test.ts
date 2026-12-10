import { describe, expect, it } from 'vitest';
import { computeLayout } from '../src/layout.js';
import type { Screen } from '../src/screen.js';
import { type ManageEvent, type ManageState, openManage, reduceManage } from '../src/workflows-flow.js';
import { buildManageScreen } from '../src/workflows-screen.js';
import { entry, listing } from './workflows-fixtures.js';

const text = (screen: Screen): string =>
  [screen.header, ...screen.list, ...screen.detail, screen.footer].map((r) => r.text).join('\n');

function at(columns: number, rows: number, ascii = false) {
  const layout = computeLayout(columns, rows);
  return (state: ManageState): Screen => buildManageScreen(state, layout, { ascii });
}

function drive(start: ManageState, ...events: ManageEvent[]): ManageState {
  let state: ManageState = start;
  for (const event of events) {
    const next = reduceManage(state, event).state;
    if (next === undefined) {
      throw new Error('closed');
    }
    state = next;
  }
  return state;
}
const key = (char: string): ManageEvent => ({ press: { char } });

const SAMPLE = listing([
  entry({ name: 'review', tags: ['weekly'] }),
  entry({ id: '2'.repeat(16), name: 'stale-one', hidden: true }),
  entry({
    id: '3'.repeat(16),
    name: 'gone',
    validation: { state: 'missing', reason: 'the file is gone' },
    removable: true,
  }),
  entry({ id: '4'.repeat(16), name: 'broken', validation: { state: 'invalid', message: 'no steps' } }),
]);

describe('the workflow list screen', () => {
  it('names hidden, missing and invalid in words, not by colour alone', () => {
    const state = drive(openManage(), { listed: SAMPLE }, key('h'));
    const screen = at(120, 30)(state);
    const shown = text(screen);
    expect(shown).toContain('(hidden)');
    expect(shown).toContain('(missing)');
    expect(shown).toContain('(invalid)');
    expect(shown).toContain('Workflows (4)');
  });

  it('lists no hidden entry at first, and says how many are hidden in the key line', () => {
    const screen = at(120, 30)(drive(openManage(), { listed: SAMPLE }));
    expect(text(screen)).not.toContain('stale-one');
    expect(screen.footer.text).toContain('h show hidden (1)');
  });

  it('shows the selected entry beside the list, with the reason it is missing and how to remove it', () => {
    const state = drive(openManage(), { listed: SAMPLE }, key('j'));
    const shown = text(at(140, 30)(state));
    expect(shown).toContain('the file is gone');
    expect(shown).toContain('d takes it off the list');
  });

  it('says what an empty list and a loading list are', () => {
    expect(text(at(100, 24)(openManage()))).toContain('looking at the workflows');
    expect(text(at(100, 24)(drive(openManage(), { listed: listing([]) })))).toContain(
      'no workflows in the list',
    );
  });

  it('draws a news line and a refusal without a control character in them', () => {
    const state = drive(openManage(), { listed: SAMPLE }, key('s'), { threw: 'bad\u001b[2J\u0007 news' });
    const shown = text(at(100, 24)(state));
    expect(shown).toContain('The change failed');
    for (const char of shown) {
      expect(['\u001b', '\u0007']).not.toContain(char);
    }
  });

  it('keeps every row inside the width, and in ASCII uses no character above 7-bit', () => {
    const long = entry({ name: 'ñ'.repeat(200), project: 'é'.repeat(100), path: 'ü'.repeat(300) });
    const state = drive(openManage(), { listed: listing([long]) });
    const screen = at(80, 24, true)(state);
    for (const line of text(screen).split('\n')) {
      expect(line.length).toBeLessThanOrEqual(80);
      expect(line).toMatch(/^[\x20-\x7e]*$/);
    }
  });

  it('says the terminal is too small instead of drawing', () => {
    const shown = text(at(30, 6)(openManage()));
    expect(shown).toContain('Terminal too small');
  });
});

describe('the dialogs', () => {
  const list = drive(openManage(), { listed: SAMPLE });

  it('edit: shows the three fields with the focus, the hint about clearing and a problem', () => {
    const edit = drive(list, key('e'), { press: 'tab' }, ...Array.from('x'.repeat(0)).map(key));
    const shown = text(at(100, 24)(edit));
    expect(shown).toContain('Edit review');
    expect(shown).toContain('> project');
    expect(shown).toContain('Empty a name or a project to use the default again');
    const tooLong = drive(edit, { press: 'tab' }, ...Array.from('t'.repeat(41)).map(key), { press: 'enter' });
    expect(text(at(100, 24)(tooLong))).toContain('longer than 40');
  });

  it('copy: lists the folders, then asks for the name', () => {
    const copy = drive(list, key('c'));
    expect(text(at(100, 24)(copy))).toContain('lib');
    const naming = drive(copy, { press: 'enter' });
    expect(text(at(100, 24)(naming))).toContain('file name (empty keeps the name)');
  });

  it('copied: lists the places to review', () => {
    const copying = drive(list, key('c'), { press: 'enter' }, { press: 'enter' });
    const done = drive(copying, {
      copied: { entry: entry({ name: 'review-2' }), toReview: ['the project name'] },
    });
    const shown = text(at(100, 24)(done));
    expect(shown).toContain('Copied as review-2');
    expect(shown).toContain('- the project name');
    expect(text(at(100, 24)(drive(copying, { copied: { entry: entry(), toReview: [] } })))).toContain(
      'nothing to review',
    );
  });

  it('add: shows the resolved folder back and what is in it', () => {
    const typing = drive(list, key('a'), key('x'));
    expect(text(at(100, 24)(typing))).toContain('folder  x_');
    const asking = drive(
      typing,
      { press: 'enter' },
      {
        resolved: { folder: '/work/lib', name: 'lib', alreadyCovered: true, found: 3, atLeast: true },
      },
    );
    const shown = text(at(100, 24)(asking));
    expect(shown).toContain('/work/lib');
    expect(shown).toContain('at least 3 workflows found');
    expect(shown).toContain('already covered');
    expect(shown).toContain('y add   n cancel');
  });

  it('remove: says the file is never deleted; busy says please wait', () => {
    const removing = drive(list, key('j'), key('d'));
    expect(text(at(100, 24)(removing))).toContain('The file is never deleted');
    const busy = drive(removing, key('y'));
    expect(text(at(100, 24)(busy))).toContain('please wait');
  });
});
