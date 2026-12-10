import type { RunSummary } from '@indaba/engine';
import { createLogger, type LogRecord } from '@indaba/engine';
import { describe, expect, it, vi } from 'vitest';

// as home-run-control.test.ts: a fake terminal cannot show colour, and Ink reads CI as "draw only the last frame"
vi.hoisted(() => {
  process.env.FORCE_COLOR = '1';
  process.env.CI = 'true';
});

import { type HomeOptions, run } from '../src/home.js';
import { FakeStdin, FakeStdout, KEY, sleep, until } from './terminal.js';
import { entry, type FakeRegistry, fakeRegistry } from './workflows-fixtures.js';

function start(registry: FakeRegistry | undefined, extra: Partial<HomeOptions> = {}) {
  const stdout = new FakeStdout(110, 28);
  const stdin = new FakeStdin();
  const listRuns = async (): Promise<RunSummary[]> => [];
  const typeKey = stdin.type.bind(stdin);
  stdin.type = (data: string): void => {
    typedAt = stdout.frames.length;
    typeKey(data);
  };
  const done = run({
    listRuns,
    ...(registry === undefined ? {} : { workflows: registry }),
    ascii: false,
    color: false,
    stdout: stdout as unknown as NodeJS.WritableStream,
    stdin: stdin as unknown as NodeJS.ReadableStream,
    ...extra,
  });
  return { stdout, stdin, done };
}

let typedAt = 0;
/** What was drawn after the last key: only that can answer it. */
const seen = (stdout: FakeStdout, text: string): boolean =>
  stdout.frames.slice(typedAt).join('').includes(text);

describe('the workflow list from Home (tui-workflows)', () => {
  it('offers w only when a registry control was supplied', async () => {
    const without = start(undefined);
    await until(() => without.stdout.text.includes('no runs yet'));
    without.stdin.type('?');
    await until(() => seen(without.stdout, 'Keys'));
    expect(without.stdout.frames.slice(typedAt).join('')).not.toContain('manage the workflow list');
    without.stdin.type('w');
    await sleep(30);
    expect(without.stdout.text).not.toContain('Workflows (');
    without.stdin.type('?');
    without.stdin.type('q');
    await without.done;

    const registry = fakeRegistry();
    const withIt = start(registry);
    await until(() => withIt.stdout.text.includes('no runs yet'));
    withIt.stdin.type('?');
    await until(() => seen(withIt.stdout, 'manage the workflow list'));
    withIt.stdin.type('?');
    withIt.stdin.type('q');
    await withIt.done;
  });

  it('lists, hides, edits, copies, adds a folder, rescans and removes through the control (AC-01)', async () => {
    const registry = fakeRegistry([
      entry({ name: 'review', tags: ['a'] }),
      entry({
        id: '3'.repeat(16),
        name: 'gone',
        validation: { state: 'missing', reason: 'gone' },
        removable: true,
      }),
    ]);
    const records: LogRecord[] = [];
    const logger = createLogger({
      sinks: [{ write: (r: LogRecord) => void records.push(r) }],
      clock: () => new Date(0),
    });
    const { stdout, stdin, done } = start(registry, { logger });
    await until(() => stdout.text.includes('no runs yet'));
    stdin.type('w');
    await until(() => seen(stdout, 'app / review'));
    expect(registry.calls).toEqual(['list']);

    stdin.type('x');
    await until(() => registry.calls.some((c) => c.startsWith('annotate')));
    await until(() => seen(stdout, 'Saved review'));
    expect(registry.calls.at(-1)).toBe('list');
    // it is hidden now, and the list does not show it until h asks
    expect(stdout.frames.slice(typedAt).join('')).not.toContain('app / review');
    stdin.type('h');
    await until(() => seen(stdout, 'app / review (hidden)'));
    stdin.type('x');
    await until(() => seen(stdout, 'Saved review'));

    stdin.type('e');
    await until(() => seen(stdout, 'Edit review'));
    stdin.type('2');
    stdin.type('\r');
    await until(() => seen(stdout, 'Saved review2'));
    expect(registry.calls.find((c) => c.includes('"name":"review2"'))).toBeDefined();

    stdin.type('c');
    await until(() => seen(stdout, 'Copy review2'));
    stdin.type('\r');
    stdin.type('\r');
    await until(() => seen(stdout, 'Places you will usually change'));
    stdin.type('z');
    await until(() => seen(stdout, 'app / review2'));

    stdin.type('a');
    stdin.type('l');
    stdin.type('i');
    stdin.type('b');
    stdin.type('\r');
    await until(() => seen(stdout, 'Add this folder?'));
    expect(registry.calls.some((c) => c.startsWith('addRoot'))).toBe(false);
    stdin.type('y');
    await until(() => seen(stdout, 'Added'));

    stdin.type('s');
    await until(() => seen(stdout, 'Looked at 1 folder'));

    stdin.type('j');
    stdin.type('d');
    await until(() => seen(stdout, 'The file is never deleted'));
    stdin.type('y');
    await until(() => seen(stdout, 'the file is untouched'));
    expect(registry.calls.filter((c) => c.startsWith('remove'))).toEqual([`remove ${'3'.repeat(16)}`]);

    // one record per change, ids and no free text (AC-05)
    const changes = records.filter((r) => r.component === 'tui.workflows');
    expect(changes.map((r) => (r.fields as { action?: string } | undefined)?.action)).toEqual(
      expect.arrayContaining(['annotate', 'copy', 'addRoot', 'scan', 'remove']),
    );
    expect(JSON.stringify(changes)).not.toContain('review2');
    expect(JSON.stringify(changes)).not.toContain('lib');

    stdin.type(KEY.escape);
    await until(() => seen(stdout, 'no runs yet'));
    stdin.type('q');
    await done;
  });

  it('shows a refusal in plain words and stays usable (AC-01)', async () => {
    const registry = fakeRegistry();
    const { stdout, stdin, done } = start(registry);
    await until(() => stdout.text.includes('no runs yet'));
    stdin.type('w');
    await until(() => seen(stdout, 'app / review'));
    registry.fail = Object.assign(new Error('x'), { name: 'RegistryControlError', code: 'store_failed' });
    stdin.type('x');
    await until(() => seen(stdout, 'The change could not be saved; nothing was changed'));
    stdin.type(KEY.escape);
    await until(() => seen(stdout, 'no runs yet'));
    stdin.type('q');
    await done;
  });

  it('shows a list that could not be read, and r reads it again', async () => {
    const registry = fakeRegistry();
    let calls = 0;
    registry.list = async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error('disk gone');
      }
      return { entries: [entry()], roots: [], truncated: false };
    };
    const { stdout, stdin, done } = start(registry);
    await until(() => stdout.text.includes('no runs yet'));
    stdin.type('w');
    await until(() => seen(stdout, 'disk gone'));
    stdin.type('r');
    await until(() => seen(stdout, 'app / review'));
    stdin.type(KEY.escape);
    await until(() => seen(stdout, 'no runs yet'));
    stdin.type('q');
    await done;
  });

  it('does not leave while a change is in flight', async () => {
    const registry = fakeRegistry();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const annotate = registry.annotate;
    registry.annotate = async (id, request) => {
      await held;
      return annotate(id, request);
    };
    const { stdout, stdin, done } = start(registry);
    await until(() => stdout.text.includes('no runs yet'));
    stdin.type('w');
    await until(() => seen(stdout, 'app / review'));
    stdin.type('x');
    await until(() => seen(stdout, 'please wait'));
    stdin.type(KEY.ctrlC);
    await sleep(60);
    // Ctrl+C did not leave: the screen still waits for the change
    expect(stdout.frames.slice(typedAt).join('')).not.toContain('no runs yet');
    release();
    await until(() => seen(stdout, 'Saved review'));
    stdin.type(KEY.escape);
    await until(() => seen(stdout, 'no runs yet'));
    stdin.type('q');
    await done;
  });
});
