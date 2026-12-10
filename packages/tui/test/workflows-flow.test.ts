import { describe, expect, it } from 'vitest';
import type { KeyName } from '../src/ui-state.js';
import {
  type ManageEvent,
  type ManageState,
  openManage,
  reduceManage,
  visibleRegistryEntries,
} from '../src/workflows-flow.js';
import { entry, listing, OTHER_ROOT, ROOT, refusal, scanReport } from './workflows-fixtures.js';

const ch = (char: string): KeyName => ({ char });

/** Feeds events in order and returns the last state (a closed screen is `undefined`). */
function drive(start: ManageState, ...events: ManageEvent[]): ManageState | undefined {
  let state: ManageState | undefined = start;
  for (const event of events) {
    if (state === undefined) {
      throw new Error('the screen closed early');
    }
    state = reduceManage(state, event).state;
  }
  return state;
}
const keys = (...presses: KeyName[]): ManageEvent[] => presses.map((press) => ({ press }));
const typeText = (text: string): ManageEvent[] => keys(...Array.from(text).map(ch));

function loaded(...entries: ReturnType<typeof entry>[]): ManageState {
  const state = drive(openManage(), { listed: listing(entries) });
  if (state === undefined) {
    throw new Error('closed');
  }
  return state;
}

describe('the workflow list (tui-workflows)', () => {
  it('opens by asking for the list and shows it once it comes', () => {
    const open = openManage();
    expect(open.effect).toEqual({ type: 'list' });
    const state = loaded(entry());
    expect(state.kind === 'list' && state.loading).toBe(false);
    expect(state.effect).toBeUndefined();
  });

  it('shows no hidden entry until h is pressed, and h is a key, not a hidden state (AC-03)', () => {
    const state = loaded(
      entry({ id: 'a1'.repeat(8) }),
      entry({ id: 'b2'.repeat(8), name: 'secret', hidden: true }),
    );
    if (state.kind !== 'list') {
      throw new Error('not a list');
    }
    expect(visibleRegistryEntries(state).map((e) => e.name)).toEqual(['review']);
    const shown = drive(state, ...keys(ch('h')));
    expect(shown?.kind === 'list' && visibleRegistryEntries(shown).map((e) => e.name)).toEqual([
      'review',
      'secret',
    ]);
  });

  it('filters by name, project, path and tags', () => {
    const state = loaded(
      entry({ name: 'review', tags: ['weekly'] }),
      entry({ id: '3'.repeat(16), name: 'deploy' }),
    );
    const filtered = drive(state, ...keys(ch('/')), ...typeText('week'), ...keys('enter'));
    expect(filtered?.kind === 'list' && visibleRegistryEntries(filtered).map((e) => e.name)).toEqual([
      'review',
    ]);
  });

  it('closes on Escape and moves with j and k within the list', () => {
    const state = loaded(entry(), entry({ id: '3'.repeat(16), name: 'two' }));
    const moved = drive(state, ...keys(ch('j'), ch('j'), ch('j')));
    expect(moved?.kind === 'list' && moved.selected).toBe(1);
    expect(reduceManage(state, { press: 'escape' }).state).toBeUndefined();
  });

  it('shows a failed read and lets r read again', () => {
    const failed = drive(openManage(), { refused: refusal('store_failed') });
    expect(failed?.kind === 'list' && failed.error).toContain('could not be saved');
    const again = drive(failed as ManageState, ...keys(ch('r')));
    expect(again?.effect).toEqual({ type: 'list' });
  });
});

describe('editing details (TUI-5.1)', () => {
  it('sends only what changed, and says nothing was changed when nothing was', () => {
    const state = loaded(entry({ tags: ['a'] }));
    const untouched = drive(state, ...keys(ch('e'), 'enter'));
    expect(untouched?.kind === 'list' && untouched.notice).toBe('Nothing was changed');
    expect(untouched?.effect).toBeUndefined();
    const renamed = drive(state, ...keys(ch('e')), ...typeText('2'), ...keys('enter'));
    expect(renamed?.effect).toEqual({
      type: 'annotate',
      id: '1'.repeat(16),
      request: { name: 'review2' },
    });
  });

  it('clears a name or a project with null and sets tags from a comma list', () => {
    const state = loaded(entry({ name: 'ab', project: 'p' }));
    const cleared = drive(
      state,
      ...keys(ch('e'), 'backspace', 'backspace', 'tab', 'backspace', 'tab'),
      ...typeText('x, y ,x'),
      ...keys('enter'),
    );
    expect(cleared?.effect).toEqual({
      type: 'annotate',
      id: '1'.repeat(16),
      request: { name: null, project: null, tags: ['x', 'y'] },
    });
  });

  it('refuses a tag that is too long, too many tags, and shows why without calling', () => {
    const state = loaded(entry());
    const long = drive(state, ...keys(ch('e'), 'tab', 'tab'), ...typeText('t'.repeat(41)), ...keys('enter'));
    expect(long?.kind === 'edit' && long.problem).toContain('longer than 40');
    expect(long?.effect).toBeUndefined();
    const many = drive(
      state,
      ...keys(ch('e'), 'tab', 'tab'),
      ...typeText(Array.from({ length: 21 }, (_, i) => `t${i}`).join(',')),
      ...keys('enter'),
    );
    expect(many?.kind === 'edit' && many.problem).toContain('At most 20');
  });

  it('refuses a name over the limit, and Escape cancels without a call', () => {
    const state = loaded(entry({ name: '' }));
    const edit = drive(state, ...keys(ch('e')));
    expect(edit?.kind).toBe('edit');
    const over = drive(edit as ManageState, ...typeText('n'.repeat(130)), ...keys('enter'));
    expect(over?.kind === 'edit' && over.problem).toContain('longer than 120');
    const cancelled = drive(edit as ManageState, ...keys('escape'));
    expect(cancelled?.kind).toBe('list');
    expect(cancelled?.effect).toBeUndefined();
  });

  it('hides and shows with x, one call each', () => {
    const hide = drive(loaded(entry()), ...keys(ch('x')));
    expect(hide?.effect).toEqual({ type: 'annotate', id: '1'.repeat(16), request: { hidden: true } });
    const show = drive(loaded(entry({ hidden: true })), ...keys(ch('h'), ch('x')));
    expect(show?.effect).toEqual({ type: 'annotate', id: '1'.repeat(16), request: { hidden: false } });
  });

  it('reloads with a line of news after a save, and keeps the list on a refusal', () => {
    const state = loaded(entry());
    const saving = drive(state, ...keys(ch('x')));
    const saved = drive(saving as ManageState, { annotated: entry({ name: 'review' }) });
    expect(saved?.kind === 'list' && saved.notice).toBe('Saved review');
    expect(saved?.effect).toEqual({ type: 'list' });
    const refused = drive(saving as ManageState, { refused: refusal('store_failed') });
    expect(refused?.kind === 'list' && refused.notice).toContain('nothing was changed');
    expect(refused?.effect).toBeUndefined();
    const gone = drive(saving as ManageState, { refused: refusal('not_found') });
    expect(gone?.effect).toEqual({ type: 'list' });
  });

  it('names an unknown refusal by its message, sanitised', () => {
    const saving = drive(loaded(entry()), ...keys(ch('x')));
    const refused = drive(saving as ManageState, { refused: refusal('odd', 'bad\u001b[31m thing') });
    expect(refused?.kind === 'list' && refused.notice).toBe('The change was refused: bad [31m thing');
  });

  it('turns a thrown error into a line and goes back to the list', () => {
    const saving = drive(loaded(entry()), ...keys(ch('x')));
    const thrown = drive(saving as ManageState, { threw: 'boom' });
    expect(thrown?.kind === 'list' && thrown.notice).toBe('The change failed: boom');
  });
});

describe('copying (TUI-5.2)', () => {
  it('picks a folder, takes an optional name and copies by the folder id', () => {
    const state = loaded(entry());
    const copying = drive(state, ...keys(ch('c'), 'down', 'enter'), ...typeText('copy-1'), ...keys('enter'));
    expect(copying?.effect).toEqual({
      type: 'copy',
      id: '1'.repeat(16),
      request: { rootId: OTHER_ROOT.id, name: 'copy-1' },
    });
    const unnamed = drive(state, ...keys(ch('c'), 'enter', 'enter'));
    expect(unnamed?.effect).toEqual({ type: 'copy', id: '1'.repeat(16), request: { rootId: ROOT.id } });
  });

  it('refuses a name with a folder in it before calling', () => {
    const state = loaded(entry());
    const bad = drive(state, ...keys(ch('c'), 'enter'), ...typeText('../x'), ...keys('enter'));
    expect(bad?.kind === 'copyTo' && bad.problem).toContain('letters, digits');
    expect(bad?.effect).toBeUndefined();
  });

  it('shows what to review after a copy, then reloads', () => {
    const copying = drive(loaded(entry()), ...keys(ch('c'), 'enter', 'enter'));
    const done = drive(copying as ManageState, {
      copied: { entry: entry({ name: 'copy' }), toReview: ['the project'] },
    });
    expect(done?.kind === 'copied' && done.toReview).toEqual(['the project']);
    const back = drive(done as ManageState, ...keys('enter'));
    expect(back?.kind).toBe('list');
    expect(back?.effect).toEqual({ type: 'list' });
  });

  it('keeps Escape stepwise: from the name to the folders, from the folders to the list', () => {
    const naming = drive(loaded(entry()), ...keys(ch('c'), 'enter'));
    expect(drive(naming as ManageState, ...keys('escape'))?.kind).toBe('copyTo');
    expect(drive(naming as ManageState, ...keys('escape', 'escape'))?.kind).toBe('list');
  });
});

describe('adding a folder and scanning (TUI-5.3)', () => {
  it('resolves the typed path, shows it back, and adds only after y', () => {
    const typing = drive(loaded(entry()), ...keys(ch('a')), ...typeText('../lib'));
    const resolving = drive(typing as ManageState, ...keys('enter'));
    expect(resolving?.effect).toEqual({ type: 'resolveRoot', request: { path: '../lib' } });
    const asking = drive(resolving as ManageState, {
      resolved: { folder: '/work/lib', name: 'lib', alreadyCovered: false, found: 4, atLeast: false },
    });
    expect(asking?.kind).toBe('addAsk');
    expect(asking?.effect).toBeUndefined();
    const adding = drive(asking as ManageState, ...keys(ch('y')));
    expect(adding?.effect).toEqual({ type: 'addRoot', request: { folder: '/work/lib' } });
    const done = drive(adding as ManageState, {
      rootAdded: {
        root: { ...OTHER_ROOT, name: 'lib' },
        alreadyCovered: false,
        report: scanReport({ found: 4, added: 4 }),
      },
    });
    expect(done?.kind === 'list' && done.notice).toBe('Added lib: 4 found, 4 new');
    expect(drive(asking as ManageState, ...keys(ch('n')))?.kind).toBe('list');
  });

  it('will not look at an empty path, and shows a refusal of a path that is no folder', () => {
    const empty = drive(loaded(entry()), ...keys(ch('a'), 'enter'));
    expect(empty?.kind === 'addPath' && empty.problem).toContain('Type the folder');
    const resolving = drive(loaded(entry()), ...keys(ch('a')), ...typeText('x'), ...keys('enter'));
    const refused = drive(resolving as ManageState, { refused: refusal('not_a_folder') });
    expect(refused?.kind === 'list' && refused.notice).toBe('That is not a folder');
  });

  it('says a folder already covered changes nothing', () => {
    const adding = drive(loaded(entry()), ...keys(ch('a')), ...typeText('x'), ...keys('enter'));
    const asking = drive(adding as ManageState, {
      resolved: { folder: '/work/app', name: 'app', alreadyCovered: true, found: 1, atLeast: true },
    });
    const done = drive(asking as ManageState, ...keys(ch('y')), {
      rootAdded: { root: ROOT, alreadyCovered: true, report: scanReport() },
    });
    expect(done?.kind === 'list' && done.notice).toBe('app was already covered');
  });

  it('scans and sums what changed in one line, then reads the list again', () => {
    const scanning = drive(loaded(entry()), ...keys(ch('s')));
    expect(scanning?.effect).toEqual({ type: 'scan' });
    const done = drive(scanning as ManageState, {
      scanned: {
        reports: [scanReport({ found: 3, added: 1 }), scanReport({ found: 2, missing: 1, truncated: true })],
      },
    });
    expect(done?.kind === 'list' && done.notice).toContain(
      'Looked at 2 folders: 5 found, 2 new, 0 changed, 0 moved, 1 missing, 0 invalid',
    );
    expect(done?.kind === 'list' && done.notice).toContain('list may be incomplete');
    expect(done?.effect).toEqual({ type: 'list' });
  });
});

describe('removing (TUI-5.4)', () => {
  it('asks first, calls only after y, and only for a removable entry', () => {
    const missing = entry({
      validation: { state: 'missing', reason: 'the file is gone' },
      removable: true,
    });
    const asking = drive(loaded(missing), ...keys(ch('d')));
    expect(asking?.kind).toBe('removeAsk');
    expect(asking?.effect).toBeUndefined();
    expect(drive(asking as ManageState, ...keys(ch('y')))?.effect).toEqual({
      type: 'remove',
      id: '1'.repeat(16),
    });
    expect(drive(asking as ManageState, ...keys(ch('n')))?.kind).toBe('list');
    const refused = drive(loaded(entry()), ...keys(ch('d')));
    expect(refused?.kind === 'list' && refused.notice).toContain('Only a missing entry');
  });

  it('lets a missing entry be removed and nothing else', () => {
    const missing = entry({ validation: { state: 'missing', reason: 'gone' }, removable: true });
    for (const key of ['e', 'c', 'x']) {
      const state = drive(loaded(missing), ...keys(ch(key)));
      expect(state?.kind === 'list' && state.notice).toBe('A missing entry can only be taken off the list');
      expect(state?.effect).toBeUndefined();
    }
  });

  it('says the file is untouched after a removal', () => {
    const removing = drive(loaded(entry({ removable: true })), ...keys(ch('d'), ch('y')));
    const done = drive(removing as ManageState, { removed: true });
    expect(done?.kind === 'list' && done.notice).toContain('the file is untouched');
  });
});

describe('a call in flight', () => {
  it('ignores keys and an answer of another kind, and Escape does not leave', () => {
    const saving = drive(loaded(entry()), ...keys(ch('x'))) as ManageState;
    expect(saving.kind).toBe('busy');
    expect(reduceManage(saving, { press: 'escape' }).state).toBe(saving);
    expect(reduceManage(saving, { removed: true }).state).toBe(saving);
    expect(reduceManage(saving, { listed: listing([]) }).state).toBe(saving);
  });

  it('ignores an answer that arrives for a screen that moved on', () => {
    const list = loaded(entry());
    expect(reduceManage(list, { annotated: entry() }).state).toBe(list);
    const edit = drive(list, ...keys(ch('e'))) as ManageState;
    expect(reduceManage(edit, { listed: listing([]) }).state).toBe(edit);
  });
});
