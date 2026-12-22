// @vitest-environment happy-dom
import type {
  RegistryAddRootResponse,
  RegistryAnnotateRequest,
  RegistryCopyRequest,
  RegistryEntryView,
  RegistryListResponse,
  RegistryResolveRootResponse,
  RegistryRootView,
} from '@indaba/core';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiFailure, type Client, type RegistryAnswer } from '../src/client.js';
import { App } from '../src/ui/App.js';
import { WorkflowsScreen } from '../src/ui/WorkflowsScreen.js';
import { T } from './fixtures.js';

afterEach(cleanup);

/** specs/web-app-registry, T-09 to T-11: the Workflows screen and its dialogs, over a fake client. */

const NOW = Date.parse(T(30));
const clock = { now: () => NOW, timeZone: 'UTC' };

const BLOG = 'a1b2c3d4e5f60718';
const SHOP = 'b2c3d4e5f6071829';
const roots: RegistryRootView[] = [
  { id: BLOG, name: 'blog', folder: '/work/blog', readable: true },
  { id: SHOP, name: 'shop', folder: '/work/shop', readable: true },
];

const entry = (over: Partial<RegistryEntryView> = {}): RegistryEntryView => ({
  id: '1'.repeat(16),
  name: 'site',
  project: 'blog',
  tags: [],
  hidden: false,
  path: 'site.workflow.ai.yml',
  rootId: BLOG,
  origin: 'scanned',
  validation: { state: 'valid' },
  removable: false,
  ...over,
});

const SITE = entry();
const DOCS = entry({
  id: '2'.repeat(16),
  name: 'docs',
  project: 'shop',
  path: 'docs.workflow.ai.yml',
  rootId: SHOP,
  tags: ['weekly'],
  lastRun: {
    runId: 'r1',
    startedAt: T(20),
    status: 'completed',
    workflow: 'docs',
    cost: { usd: 0.5, unknown: 0, calls: 2 },
  },
});
const SECRET = entry({ id: '3'.repeat(16), name: 'secret', path: 'secret.workflow.ai.yml', hidden: true });
const GONE = entry({
  id: '4'.repeat(16),
  name: 'gone',
  path: 'gone.workflow.ai.yml',
  validation: { state: 'missing', reason: 'the file is gone' },
  removable: true,
});
const ODD = entry({ id: '5'.repeat(16), name: 'odd', path: 'odd.yml', origin: 'added', removable: true });

interface Calls {
  annotate: { id: string; request: RegistryAnnotateRequest }[];
  copy: { id: string; request: RegistryCopyRequest }[];
  remove: string[];
  resolve: string[];
  add: string[];
  scans: number;
  lists: number;
}

interface Fake extends Client {
  readonly calls: Calls;
  /** What the next call of that name answers instead of its normal result. */
  readonly next: Partial<
    Record<'annotate' | 'copy' | 'remove' | 'resolve' | 'add' | 'scan', RegistryAnswer<never>>
  >;
  entries: RegistryEntryView[];
  failList?: ApiFailure;
}

function fake(initial: readonly RegistryEntryView[], options: { unavailable?: boolean } = {}): Fake {
  const never = (): never => {
    throw new Error('not in this test');
  };
  const calls: Calls = { annotate: [], copy: [], remove: [], resolve: [], add: [], scans: 0, lists: 0 };
  const client: Fake = {
    calls,
    next: {},
    entries: [...initial],
    contract: async () => ({ contractVersion: '1.6.0' }),
    runs: async () => [],
    run: never,
    followRun: never,
    followServer: (handlers, signal) => {
      handlers.onState('live');
      return new Promise((resolve) => signal.addEventListener('abort', () => resolve()));
    },
    stepLog: never,
    workGraph: never,
    saveWorkSettings: never,
    discussion: never,
    workflows: async () => undefined,
    startRun: never,
    readiness: never,
    startStatus: never,
    stopRun: never,
    workflowSource: never,
    saveWorkflowSource: never,
    createWorkflow: async () => ({ kind: 'refused', code: 'other' }) as const,
    checkWorkflow: async () => undefined,
    editor: never,
    editWorkflow: never,
    loggingSettings: never,
    checkLoggingSettings: never,
    saveLoggingSettings: never,
    testLogSink: never,
    async registry(): Promise<RegistryListResponse | undefined> {
      calls.lists += 1;
      if (client.failList !== undefined) {
        throw client.failList;
      }
      return options.unavailable === true ? undefined : { entries: client.entries, roots, truncated: false };
    },
    async scanRegistry() {
      calls.scans += 1;
      return (
        client.next.scan ?? {
          kind: 'ok',
          value: {
            reports: [
              {
                rootId: BLOG,
                found: 4,
                added: 1,
                changed: 0,
                moved: 0,
                missing: 0,
                invalid: 0,
                truncated: false,
                recovered: false,
              },
            ],
          },
        }
      );
    },
    async annotateEntry(id, request) {
      calls.annotate.push({ id, request });
      if (client.next.annotate !== undefined) {
        return client.next.annotate;
      }
      const found = client.entries.find((e) => e.id === id);
      if (found === undefined) {
        return { kind: 'refused', code: 'not_found' };
      }
      const changed: RegistryEntryView = {
        ...found,
        ...(typeof request.name === 'string' ? { name: request.name } : {}),
        ...(request.tags === undefined ? {} : { tags: request.tags }),
        ...(request.hidden === undefined ? {} : { hidden: request.hidden }),
      };
      client.entries = client.entries.map((e) => (e.id === id ? changed : e));
      return { kind: 'ok', value: changed };
    },
    async copyEntry(id, request) {
      calls.copy.push({ id, request });
      if (client.next.copy !== undefined) {
        return client.next.copy;
      }
      const copy = entry({
        id: '9'.repeat(16),
        name: 'site',
        path: `${request.name ?? 'site'}.workflow.ai.yml`,
        rootId: request.rootId,
        origin: 'copied',
        copiedFrom: id,
      });
      client.entries = [...client.entries, copy];
      return { kind: 'ok', value: { entry: copy, toReview: ['name: site', 'steps[0].commands: make'] } };
    },
    async removeEntry(id) {
      calls.remove.push(id);
      if (client.next.remove !== undefined) {
        return client.next.remove;
      }
      client.entries = client.entries.filter((e) => e.id !== id);
      return { kind: 'ok', value: null };
    },
    async resolveFolder(path) {
      calls.resolve.push(path);
      if (client.next.resolve !== undefined) {
        return client.next.resolve;
      }
      const value: RegistryResolveRootResponse = {
        folder: '/work/other',
        name: 'other',
        alreadyCovered: false,
        found: 3,
        atLeast: false,
      };
      return { kind: 'ok', value };
    },
    async addFolder(folder) {
      calls.add.push(folder);
      if (client.next.add !== undefined) {
        return client.next.add;
      }
      const value: RegistryAddRootResponse = {
        root: { id: 'c'.repeat(16), name: 'other', folder, readable: true },
        alreadyCovered: false,
        report: {
          rootId: 'c'.repeat(16),
          found: 3,
          added: 3,
          changed: 0,
          moved: 0,
          missing: 0,
          invalid: 0,
          truncated: false,
          recovered: false,
        },
      };
      return { kind: 'ok', value };
    },
  };
  return client;
}

function screenFor(
  client: Client,
  over: { showHidden?: boolean; canOpen?: boolean; canRun?: boolean; navigate?: () => void } = {},
) {
  const navigate = over.navigate ?? vi.fn();
  const failures: unknown[] = [];
  const view = render(
    h(WorkflowsScreen, {
      client,
      clock,
      navigate,
      onFatal: (failure) => failures.push(failure),
      showHidden: over.showHidden ?? false,
      canOpen: over.canOpen ?? true,
      canRun: over.canRun ?? false,
    }),
  );
  return { navigate, failures, view };
}

const rowOf = (name: string): HTMLElement => {
  const row = screen.getAllByRole('row').find((r) => within(r).queryByText(name) !== null);
  if (row === undefined) {
    throw new Error(`no row for ${name}`);
  }
  return row;
};
const check = (name: string): void => {
  fireEvent.click(within(rowOf(name)).getByRole('checkbox', { name: `Select ${name}` }));
};
const openMenu = (name: string): void => {
  fireEvent.click(within(rowOf(name)).getByRole('button', { name: `More actions for ${name}` }));
};
const menuItem = async (name: string, item: string): Promise<void> => {
  openMenu(name);
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
};
const ready = async (): Promise<void> => {
  await screen.findByRole('grid', { name: 'Workflows in your folders' });
};

describe('the list', () => {
  it('shows every workflow with its project, last result, cost and state, and the folders it looks in', async () => {
    screenFor(fake([SITE, DOCS, GONE]));
    await ready();
    expect(screen.getByText('Looking in: blog, shop.')).toBeDefined();
    const docs = rowOf('docs');
    expect(within(docs).getByText('shop')).toBeDefined();
    expect(within(docs).getByText('weekly')).toBeDefined();
    expect(within(docs).getByText(/completed/)).toBeDefined();
    expect(within(docs).getByText('$0.50')).toBeDefined();
    expect(within(docs).getByText(/valid/)).toBeDefined();
    const site = rowOf('site');
    expect(within(site).getByText('never run')).toBeDefined();
    expect(within(rowOf('gone')).getByText(/missing/)).toBeDefined();
  });

  it('opens a workflow from its name, but not one whose file is gone', async () => {
    const { navigate } = screenFor(fake([SITE, GONE]));
    await ready();
    fireEvent.click(within(rowOf('site')).getByRole('link', { name: 'site' }));
    expect(navigate).toHaveBeenCalledWith({ name: 'workflow', workflowId: SITE.id });
    expect(within(rowOf('gone')).queryByRole('link')).toBeNull();
  });

  it('offers no link when the server does not open workflow files', async () => {
    screenFor(fake([SITE]), { canOpen: false });
    await ready();
    expect(within(rowOf('site')).queryByRole('link')).toBeNull();
  });

  it('leaves hidden entries out of All; the Hidden pill shows them and changes the address', async () => {
    const { navigate } = screenFor(fake([SITE, SECRET]));
    await ready();
    expect(screen.queryByText('secret')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hidden' }));
    expect(navigate).toHaveBeenCalledWith({ name: 'workflows', showHidden: true }, { replace: true });
    expect(await screen.findByText('secret')).toBeDefined();
    expect(screen.queryByText('site')).toBeNull();
  });

  it('shows hidden entries, marked, when the address asks for them', async () => {
    screenFor(fake([SITE, SECRET]), { showHidden: true });
    await ready();
    expect(within(rowOf('secret')).getByText('(hidden)')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Hidden' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('says so when there is nothing, and when the server has no list', async () => {
    screenFor(fake([]));
    expect(await screen.findByText('No workflow found yet.')).toBeDefined();
    cleanup();
    screenFor(fake([], { unavailable: true }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'This server does not offer the list of workflows.',
    );
  });

  it('asks for the list again when the window gains focus', async () => {
    const client = fake([SITE]);
    screenFor(client);
    await ready();
    const before = client.calls.lists;
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(client.calls.lists).toBeGreaterThan(before));
  });

  it('passes a failure that retrying cannot fix on', async () => {
    const client = fake([SITE]);
    client.failList = new ApiFailure({ kind: 'unauthorized' });
    const { failures } = screenFor(client);
    await waitFor(() => expect(failures).toEqual([{ kind: 'unauthorized' }]));
  });
});

describe('acting on one workflow', () => {
  it('offers every action on the row itself, with no selection first', async () => {
    screenFor(fake([SITE, DOCS]));
    await ready();
    expect(screen.queryByText('Select a workflow to act on it.')).toBeNull();
    openMenu('docs');
    const menu = await screen.findByRole('menu', { name: 'More actions for docs' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['View source', 'Duplicate', 'Edit metadata', 'Hide from list', 'Remove from the list']);
  });

  it('hides and shows with one press, announcing it', async () => {
    const client = fake([SITE]);
    screenFor(client);
    await ready();
    await menuItem('site', 'Hide from list');
    await waitFor(() => expect(client.calls.annotate).toEqual([{ id: SITE.id, request: { hidden: true } }]));
    await waitFor(() =>
      expect(screen.getByRole('status', { name: '' }).textContent).toContain('site is hidden'),
    );
    // Gone from the list, and so from the selection.
    await waitFor(() => expect(screen.queryByText('Selected: site')).toBeNull());
  });

  it('shows a hidden one again', async () => {
    const client = fake([SECRET]);
    screenFor(client, { showHidden: true });
    await ready();
    await menuItem('secret', 'Show in list');
    await waitFor(() =>
      expect(client.calls.annotate).toEqual([{ id: SECRET.id, request: { hidden: false } }]),
    );
  });

  it('says in words, with the next step, why an action was refused', async () => {
    const client = fake([SITE]);
    client.next.annotate = { kind: 'refused', code: 'store_failed' };
    screenFor(client);
    await ready();
    await menuItem('site', 'Hide from list');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The list could not be saved.');
    expect(alert.textContent).toContain('Check that the folder can be written to');
    expect(alert.textContent).not.toMatch(/\b[45]\d\d\b/);
  });

  it('reads the list again when the workflow is no longer there', async () => {
    const client = fake([SITE]);
    screenFor(client);
    await ready();
    client.entries = [];
    const before = client.calls.lists;
    await menuItem('site', 'Hide from list');
    await waitFor(() => expect(client.calls.lists).toBeGreaterThan(before));
    expect((await screen.findByRole('alert')).textContent).toContain('no longer in the list');
  });
});

describe('Edit details', () => {
  it('sends only what changed and announces it', async () => {
    const client = fake([DOCS]);
    screenFor(client);
    await ready();
    await menuItem('docs', 'Edit metadata');
    const dialog = await screen.findByRole('dialog', { name: 'Details of docs' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Weekly docs' } });
    fireEvent.change(within(dialog).getByLabelText('Tags'), { target: { value: 'weekly, team' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(client.calls.annotate).toEqual([
        { id: DOCS.id, request: { name: 'Weekly docs', tags: ['weekly', 'team'] } },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Weekly docs')).toBeDefined();
    expect(screen.getByText(/Saved the details of Weekly docs/)).toBeDefined();
  });

  it('asks for the default again when a name is emptied', async () => {
    const client = fake([DOCS]);
    screenFor(client);
    await ready();
    await menuItem('docs', 'Edit metadata');
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: '  ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(client.calls.annotate[0]?.request).toEqual({ name: null }));
  });

  it('sends nothing when nothing changed, and refuses a name that is too long before sending', async () => {
    const client = fake([DOCS]);
    screenFor(client);
    await ready();
    await menuItem('docs', 'Edit metadata');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('Nothing changed.')).toBeDefined();
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'n'.repeat(121) } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByRole('alert').textContent).toContain('longer than 120 characters');
    expect(client.calls.annotate).toEqual([]);
  });

  it('shows a refusal inside the dialog and keeps it open', async () => {
    const client = fake([DOCS]);
    client.next.annotate = { kind: 'refused', code: 'invalid_request' };
    screenFor(client);
    await ready();
    await menuItem('docs', 'Edit metadata');
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain('cannot be saved');
    expect(screen.getByRole('dialog')).toBeDefined();
  });

  it('closes on Escape and gives focus back to the button that opened it', async () => {
    screenFor(fake([DOCS]));
    await ready();
    const opener = within(rowOf('docs')).getByRole('button', { name: 'More actions for docs' });
    await menuItem('docs', 'Edit metadata');
    const dialog = await screen.findByRole('dialog');
    expect(document.activeElement?.textContent).toBe('Details of docs');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener);
  });
});

describe('a dialog keeps focus inside', () => {
  it('moves from the last control to the first on Tab, and back on Shift+Tab', async () => {
    screenFor(fake([DOCS]));
    await ready();
    await menuItem('docs', 'Edit metadata');
    const dialog = await screen.findByRole('dialog');
    const buttons = within(dialog).getAllByRole('button');
    const first = within(dialog).getByRole('button', { name: 'Close' });
    const last = within(dialog).getByRole('button', { name: 'Cancel' });
    expect(buttons[0]).toBe(first);
    last.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
    // Any other key does nothing.
    fireEvent.keyDown(dialog, { key: 'a' });
    expect(screen.getByRole('dialog')).toBeDefined();
  });
});

describe('Copy to another project', () => {
  it('copies into another folder, shows what to review and opens the copy', async () => {
    const client = fake([SITE]);
    const { navigate } = screenFor(client);
    await ready();
    await menuItem('site', 'Duplicate');
    const dialog = await screen.findByRole('dialog', { name: 'Copy site to another project' });
    // The folder the original is not in comes first.
    expect((within(dialog).getByLabelText('Copy into') as HTMLSelectElement).value).toBe(SHOP);
    fireEvent.change(within(dialog).getByLabelText('File name (optional)'), {
      target: { value: 'site-shop' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy' }));
    await waitFor(() =>
      expect(client.calls.copy).toEqual([{ id: SITE.id, request: { rootId: SHOP, name: 'site-shop' } }]),
    );
    const done = await screen.findByRole('dialog', { name: 'Copied' });
    expect(within(done).getByText(/site-shop.workflow.ai.yml/)).toBeDefined();
    expect(within(done).getByText('steps[0].commands: make')).toBeDefined();
    fireEvent.click(within(done).getByRole('button', { name: 'Open the copy' }));
    expect(navigate).toHaveBeenCalledWith({ name: 'workflow', workflowId: '9'.repeat(16) });
  });

  it('sends no name when none was typed, and never a path', async () => {
    const client = fake([SITE]);
    screenFor(client);
    await ready();
    await menuItem('site', 'Duplicate');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(client.calls.copy).toEqual([{ id: SITE.id, request: { rootId: SHOP } }]));
    expect(JSON.stringify(client.calls.copy)).not.toContain('/work');
  });

  it('refuses a file name with a folder in it before sending', async () => {
    const client = fake([SITE]);
    screenFor(client);
    await ready();
    await menuItem('site', 'Duplicate');
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('File name (optional)'), { target: { value: '../x' } });
    expect(within(dialog).getByRole('alert').textContent).toContain('cannot be used');
    expect((within(dialog).getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true);
    expect(client.calls.copy).toEqual([]);
  });

  it('says that a taken name copied nothing, and asks for another', async () => {
    const client = fake([SITE]);
    client.next.copy = { kind: 'refused', code: 'exists' };
    screenFor(client);
    await ready();
    await menuItem('site', 'Duplicate');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toContain('nothing was copied');
    expect(alert.textContent).toContain('another name');
  });
});

describe('Import a folder', () => {
  const open = async (client: Fake) => {
    screenFor(client);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Import a folder' }));
    return screen.findByRole('dialog', { name: 'Import a folder' });
  };

  it('shows the folder the path leads to, and adds that folder, not the text typed', async () => {
    const client = fake([SITE]);
    const dialog = await open(client);
    fireEvent.change(within(dialog).getByLabelText('Folder path'), { target: { value: '../other' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Look at this folder' }));
    expect((await within(dialog).findByTestId('resolved-folder')).textContent).toBe('/work/other');
    expect(within(dialog).getByText('Indaba found 3 workflow files in it.')).toBeDefined();
    expect(within(dialog).getByText(/be able to run, the workflow files in this folder/)).toBeDefined();
    // Nothing is added until the person says so.
    expect(client.calls.add).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add this folder' }));
    await waitFor(() => expect(client.calls.add).toEqual(['/work/other']));
    expect(client.calls.resolve).toEqual(['../other']);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Now looking in /work/other: 3 workflow files.')).toBeDefined();
  });

  it('says "at least" when a limit stopped the count, and that a covered folder is covered', async () => {
    const client = fake([SITE]);
    client.next.resolve = {
      kind: 'ok',
      value: { folder: '/work/blog', name: 'blog', alreadyCovered: true, found: 200, atLeast: true },
    } as RegistryAnswer<never>;
    const dialog = await open(client);
    fireEvent.change(within(dialog).getByLabelText('Folder path'), { target: { value: '/work/blog' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Look at this folder' }));
    expect(await within(dialog).findByText('Indaba found at least 200 workflow files in it.')).toBeDefined();
    expect(within(dialog).getByText('Indaba already looks in this folder.')).toBeDefined();
    expect(within(dialog).queryByText(/be able to run/)).toBeNull();
  });

  it('refuses a path that is not a folder, and lets the person try another', async () => {
    const client = fake([SITE]);
    client.next.resolve = { kind: 'refused', code: 'not_a_folder' };
    const dialog = await open(client);
    fireEvent.change(within(dialog).getByLabelText('Folder path'), { target: { value: '/nope' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Look at this folder' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain('not a folder Indaba can read');
    expect(client.calls.add).toEqual([]);
    expect((within(dialog).getByLabelText('Folder path') as HTMLInputElement).value).toBe('/nope');
  });

  it('goes back from the shown folder to choose another, adding nothing', async () => {
    const client = fake([SITE]);
    const dialog = await open(client);
    fireEvent.change(within(dialog).getByLabelText('Folder path'), { target: { value: '/x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Look at this folder' }));
    await within(dialog).findByTestId('resolved-folder');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Choose another folder' }));
    expect(within(dialog).getByLabelText('Folder path')).toBeDefined();
    expect(client.calls.add).toEqual([]);
  });

  it('says when the folder cannot be added after all', async () => {
    const client = fake([SITE]);
    client.next.add = { kind: 'refused', code: 'store_failed' };
    const dialog = await open(client);
    fireEvent.change(within(dialog).getByLabelText('Folder path'), { target: { value: '/x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Look at this folder' }));
    await within(dialog).findByTestId('resolved-folder');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add this folder' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain('could not be saved');
    expect(screen.getByRole('dialog')).toBeDefined();
  });

  it('does not look at an empty path', async () => {
    const client = fake([SITE]);
    const dialog = await open(client);
    expect(
      (within(dialog).getByRole('button', { name: 'Look at this folder' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(client.calls.resolve).toEqual([]);
  });
});

describe('Remove from the list', () => {
  it('names what will happen and asks; the file is never deleted', async () => {
    const client = fake([GONE]);
    screenFor(client);
    await ready();
    await menuItem('gone', 'Remove from the list');
    const dialog = await screen.findByRole('dialog', { name: 'Remove gone from the list?' });
    expect(within(dialog).getByText(/The file is not deleted/)).toBeDefined();
    expect(client.calls.remove).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove from the list' }));
    await waitFor(() => expect(client.calls.remove).toEqual([GONE.id]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText(/gone is no longer on the list. The file is untouched./)).toBeDefined();
    expect(screen.queryByText('Selected: gone')).toBeNull();
  });

  it('can be cancelled, and then nothing is sent', async () => {
    const client = fake([ODD]);
    screenFor(client);
    await ready();
    await menuItem('odd', 'Remove from the list');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(client.calls.remove).toEqual([]);
  });

  it('offers Hide instead for a file a scan would list again, and removes nothing', async () => {
    const client = fake([SITE]);
    screenFor(client);
    await ready();
    await menuItem('site', 'Remove from the list');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/cannot be removed/)).toBeDefined();
    expect(within(dialog).queryByRole('button', { name: 'Remove from the list' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hide it' }));
    await waitFor(() => expect(client.calls.annotate).toEqual([{ id: SITE.id, request: { hidden: true } }]));
    expect(client.calls.remove).toEqual([]);
  });

  it('explains a race: the server says the file would return', async () => {
    const client = fake([ODD]);
    client.next.remove = { kind: 'refused', code: 'would_return' };
    screenFor(client);
    await ready();
    await menuItem('odd', 'Remove from the list');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove from the list' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain('Hide it instead.');
  });
});

describe('Scan again', () => {
  it('scans and reports what it found in words', async () => {
    const client = fake([SITE]);
    screenFor(client);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Scan again' }));
    await waitFor(() => expect(client.calls.scans).toBe(1));
    expect(await screen.findByText('Found 4 workflow files, 1 new.')).toBeDefined();
  });

  it('sends one scan for two quick presses', async () => {
    const client = fake([SITE]);
    screenFor(client);
    await ready();
    const button = screen.getByRole('button', { name: 'Scan again' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(client.calls.scans).toBe(1));
  });
});

describe('in the page', () => {
  const inPage = (client: Client, path: string) => {
    window.history.replaceState(null, '', path);
    return render(
      h(App, {
        client,
        clock,
        win: window,
        origin: 'http://127.0.0.1:4173',
        root: { dataset: {} as DOMStringMap },
        store: undefined,
        tickMs: 60_000,
      }),
    );
  };

  it('offers Workflows in the menu when the server has the list, and opens it', async () => {
    inPage(fake([SITE]), '/');
    const link = await screen.findByRole('link', { name: 'Workflows' });
    fireEvent.click(link);
    await ready();
    expect(screen.getByRole('heading', { level: 2, name: 'Workflows' })).toBeDefined();
    expect(window.location.pathname).toBe('/workflows');
    expect(screen.getByRole('link', { name: 'Workflows' }).getAttribute('aria-current')).toBe('page');
  });

  it('offers no menu item when the server has no list, and says so at the address', async () => {
    inPage(fake([], { unavailable: true }), '/');
    await screen.findByRole('link', { name: 'Runs' });
    expect(screen.queryByRole('link', { name: 'Workflows' })).toBeNull();
    cleanup();
    inPage(fake([], { unavailable: true }), '/workflows');
    expect((await screen.findByRole('alert')).textContent).toContain('does not offer the list of workflows');
  });

  it('keeps Show hidden in the address', async () => {
    inPage(fake([SITE, SECRET]), '/workflows');
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Hidden' }));
    await waitFor(() => expect(window.location.search).toBe('?hidden=1'));
    expect(await screen.findByText('secret')).toBeDefined();
  });
});

describe('the redesigned rows (specs/workflows-screen-redesign, AC-01 to AC-04)', () => {
  it('tells two workflows with one name apart by the path under it, and cuts nothing from its title', async () => {
    const one = entry({ id: 'a'.repeat(16), name: 'api-only', path: 'one/api-only.workflow.ai.yml' });
    const two = entry({ id: 'b'.repeat(16), name: 'api-only', path: 'two/api-only.workflow.ai.yml' });
    screenFor(fake([one, two]));
    await ready();
    const first = screen.getByText('one/api-only.workflow.ai.yml');
    expect(first.getAttribute('title')).toBe('one/api-only.workflow.ai.yml');
    expect(first.className).toBe('row-path');
    expect(screen.getByText('two/api-only.workflow.ai.yml')).toBeDefined();
  });

  it('shows at most three tags as pills, then +N with the rest in its title', async () => {
    const tagged = entry({ id: 'a'.repeat(16), name: 'tagged', tags: ['a', 'b', 'c', 'd', 'e'] });
    screenFor(fake([tagged]));
    await ready();
    const row = rowOf('tagged');
    expect(within(row).getByText('c')).toBeDefined();
    expect(within(row).queryByText('d')).toBeNull();
    expect(within(row).getByText('+2').getAttribute('title')).toBe('d, e');
  });

  it('says valid, invalid or missing in the state badge, with the reason as its title', async () => {
    const bad = entry({
      id: 'a'.repeat(16),
      name: 'bad',
      validation: { state: 'invalid', message: 'step one has no runner' },
    });
    screenFor(fake([SITE, bad, GONE]));
    await ready();
    expect(within(rowOf('site')).getByText(/valid/)).toBeDefined();
    expect(
      within(rowOf('bad'))
        .getByText(/invalid/)
        .closest('[title]')
        ?.getAttribute('title'),
    ).toBe('step one has no runner');
    expect(within(rowOf('gone')).getByText(/missing/)).toBeDefined();
  });
});

describe('filters and search (AC-05 to AC-07)', () => {
  const BAD = entry({
    id: '6'.repeat(16),
    name: 'bad',
    project: 'shop',
    path: 'tools/bad.workflow.ai.yml',
    validation: { state: 'invalid', message: 'broken' },
  });
  const pressed = (name: string): string | null =>
    screen.getByRole('button', { name }).getAttribute('aria-pressed');

  it('has one state pill on at a time, All at the start', async () => {
    screenFor(fake([SITE, BAD, SECRET]));
    await ready();
    expect(pressed('All')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Has errors' }));
    expect(pressed('All')).toBe('false');
    expect(pressed('Has errors')).toBe('true');
    expect(screen.queryByText('site')).toBeNull();
    expect(screen.getByText('bad')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Valid' }));
    expect(screen.getByText('site')).toBeDefined();
    expect(screen.queryByText('bad')).toBeNull();
  });

  it('lists the projects that occur and narrows by one', async () => {
    screenFor(fake([SITE, BAD, DOCS]));
    await ready();
    const select = screen.getByLabelText('Project');
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['All projects', 'blog', 'shop']);
    fireEvent.change(select, { target: { value: 'blog' } });
    expect(screen.getByText('site')).toBeDefined();
    expect(screen.queryByText('docs')).toBeNull();
  });

  it('narrows by tags, all of them, from the list of tags that occur', async () => {
    const both = entry({ id: 'a'.repeat(16), name: 'both', tags: ['weekly', 'blog'] });
    screenFor(fake([SITE, DOCS, both]));
    await ready();
    fireEvent.click(screen.getByText('Tags', { selector: 'summary' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'weekly' }));
    expect(screen.getByText('Tags (1)')).toBeDefined();
    expect(screen.queryByText('site')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'blog' }));
    expect(screen.queryByText('docs')).toBeNull();
    expect(screen.getByText('both')).toBeDefined();
  });

  it('says there are no tags when none exist', async () => {
    screenFor(fake([SITE]));
    await ready();
    expect(screen.getByText('No tags yet.')).toBeDefined();
  });

  it('searches the path, and counts only what is left', async () => {
    screenFor(fake([SITE, BAD, DOCS]));
    await ready();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'TOOLS/' } });
    expect(screen.getByText('bad')).toBeDefined();
    expect(screen.queryByText('site')).toBeNull();
    expect(screen.getAllByText(/1 to 1 of 1/).length).toBeGreaterThan(0);
  });

  it('says so when nothing matches, and Clear filters brings everything back', async () => {
    screenFor(fake([SITE, DOCS]));
    await ready();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'zzz' } });
    expect(screen.getByText('No workflow matches.')).toBeDefined();
    expect(screen.getByText(/2 workflows are on the list/)).toBeDefined();
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0] as HTMLElement);
    expect(screen.getByText('site')).toBeDefined();
    expect(screen.getByText('docs')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
  });
});

describe('the row actions (AC-08 to AC-11)', () => {
  it('opens a workflow on its Graph tab with Edit, and on the source with View source', async () => {
    const { navigate } = screenFor(fake([SITE]));
    await ready();
    fireEvent.click(within(rowOf('site')).getByRole('button', { name: 'Edit site' }));
    expect(navigate).toHaveBeenCalledWith({ name: 'workflow', workflowId: SITE.id, view: 'graph' });
    await menuItem('site', 'View source');
    expect(navigate).toHaveBeenCalledWith({ name: 'workflow', workflowId: SITE.id, view: 'source' });
  });

  it('turns Edit and View source off for a missing file or a server that opens no files, saying why', async () => {
    screenFor(fake([GONE]));
    await ready();
    const edit = within(rowOf('gone')).getByRole('button', { name: 'Edit gone' }) as HTMLButtonElement;
    expect(edit.disabled).toBe(true);
    expect(edit.title).toBe('The file is gone, so it cannot be edited.');
    openMenu('gone');
    expect((await screen.findByRole('menuitem', { name: 'View source' })).hasAttribute('disabled')).toBe(
      true,
    );
    cleanup();
    screenFor(fake([SITE]), { canOpen: false });
    await ready();
    expect(
      (within(rowOf('site')).getByRole('button', { name: 'Edit site' }) as HTMLButtonElement).title,
    ).toBe('This server does not open workflow files.');
  });

  it('turns Run off with its reason in the title and in text, for each case', async () => {
    const bad = entry({
      id: 'a'.repeat(16),
      name: 'bad',
      validation: { state: 'invalid', message: 'broken' },
    });
    screenFor(fake([SITE, bad, GONE, SECRET]), { canRun: true });
    await ready();
    const run = (name: string) =>
      within(rowOf(name)).getByRole('button', { name: `Run ${name}` }) as HTMLButtonElement;
    expect(run('site').disabled).toBe(false);
    expect(run('bad').disabled).toBe(true);
    expect(run('bad').title).toBe('This workflow has errors, so it cannot run. Edit it first.');
    expect(run('gone').title).toBe('The file is gone, so this workflow cannot run.');
    fireEvent.click(screen.getByRole('button', { name: 'Hidden' }));
    expect((await screen.findByRole('button', { name: 'Run secret' })).getAttribute('title')).toBe(
      'This workflow is hidden. Show it in the list to run it.',
    );
  });

  it('says in text a screen reader reads why Run is off when the server starts no runs', async () => {
    screenFor(fake([SITE]), { canRun: false });
    await ready();
    const run = within(rowOf('site')).getByRole('button', { name: 'Run site' });
    expect(run.getAttribute('title')).toBe('This server does not start runs.');
    const described = run.getAttribute('aria-describedby');
    expect(document.getElementById(described ?? '')?.textContent).toBe('This server does not start runs.');
  });

  it('starts a valid workflow through the run panel, with its confirmation first', async () => {
    const client = fake([SITE]);
    const asked: string[] = [];
    const runner: Client = {
      ...client,
      readiness: async (id) => {
        asked.push(id);
        return { items: [] } as never;
      },
      startRun: async () => ({
        kind: 'confirm',
        contentHash: 'h'.repeat(64),
        use: { runners: ['claude'], commands: [], permissions: [], needsPerson: [], fullAccessSteps: [] },
      }),
    };
    screenFor(runner, { canRun: true });
    await ready();
    fireEvent.click(within(rowOf('site')).getByRole('button', { name: 'Run site' }));
    expect(await screen.findByRole('heading', { name: /site/ })).toBeDefined();
    expect(asked).toEqual([SITE.id]);
    expect(screen.getByText('claude')).toBeDefined();
  });

  it('hides from the menu and shows a hidden one again, without a selection', async () => {
    const client = fake([SITE, SECRET]);
    screenFor(client, { showHidden: true });
    await ready();
    await menuItem('secret', 'Show in list');
    await waitFor(() =>
      expect(client.calls.annotate).toEqual([{ id: SECRET.id, request: { hidden: false } }]),
    );
  });

  it('closes the menu with Escape and gives focus back, and moves with the arrow keys', async () => {
    screenFor(fake([SITE]));
    await ready();
    const more = within(rowOf('site')).getByRole('button', { name: 'More actions for site' });
    fireEvent.keyDown(more, { key: 'ArrowDown' });
    const menu = await screen.findByRole('menu');
    const items = within(menu).getAllByRole('menuitem');
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(menu, { key: 'End' });
    expect(document.activeElement).toBe(items[items.length - 1]);
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items[items.length - 1]);
    fireEvent.keyDown(menu, { key: 'Home' });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(more);
  });

  it('closes the menu on a press outside and on Tab, and again on the button', async () => {
    screenFor(fake([SITE]));
    await ready();
    const more = within(rowOf('site')).getByRole('button', { name: 'More actions for site' });
    fireEvent.click(more);
    await screen.findByRole('menu');
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(more);
    const menu = await screen.findByRole('menu');
    fireEvent.keyDown(menu, { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(more);
    await screen.findByRole('menu');
    fireEvent.click(more);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('edits of several rows (AC-12 to AC-14)', () => {
  const many = (n: number): RegistryEntryView[] =>
    Array.from({ length: n }, (_, i) =>
      entry({
        id: String(i + 1).padStart(16, '0'),
        name: `w${String(i).padStart(2, '0')}`,
        path: `w${String(i).padStart(2, '0')}.workflow.ai.yml`,
      }),
    );

  it('shows no bar until a row is checked, then the count and the three actions', async () => {
    screenFor(fake([SITE, DOCS]));
    await ready();
    expect(screen.queryByRole('toolbar', { name: 'Actions on the checked workflows' })).toBeNull();
    check('site');
    check('docs');
    const bar = screen.getByRole('toolbar', { name: 'Actions on the checked workflows' });
    expect(within(bar).getByText('2 workflows checked')).toBeDefined();
    for (const name of ['Assign project', 'Add tags', 'Hide selected']) {
      expect(within(bar).getByRole('button', { name })).toBeDefined();
    }
    fireEvent.click(within(bar).getByRole('button', { name: 'Uncheck all' }));
    expect(screen.queryByRole('toolbar', { name: 'Actions on the checked workflows' })).toBeNull();
  });

  it('assigns a project to every checked row, one request each, and unchecks them', async () => {
    const client = fake([SITE, DOCS]);
    screenFor(client);
    await ready();
    check('site');
    check('docs');
    fireEvent.click(screen.getByRole('button', { name: 'Assign project' }));
    const dialog = await screen.findByRole('dialog', { name: 'Assign a project to 2 workflows' });
    fireEvent.change(within(dialog).getByLabelText('Project'), { target: { value: 'launch' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
    await waitFor(() =>
      expect(client.calls.annotate).toEqual([
        { id: SITE.id, request: { project: 'launch' } },
        { id: DOCS.id, request: { project: 'launch' } },
      ]),
    );
    expect(await screen.findByText('Changed 2 workflows.')).toBeDefined();
    expect(screen.queryByRole('toolbar', { name: 'Actions on the checked workflows' })).toBeNull();
  });

  it('asks for the default project when the field is empty, and skips a row that already has it', async () => {
    const client = fake([SITE, DOCS]);
    screenFor(client);
    await ready();
    check('site');
    check('docs');
    fireEvent.click(screen.getByRole('button', { name: 'Assign project' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Project'), { target: { value: 'blog' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
    await waitFor(() =>
      expect(client.calls.annotate).toEqual([{ id: DOCS.id, request: { project: 'blog' } }]),
    );
    await screen.findByText('Changed 2 workflows.');
    check('site');
    fireEvent.click(screen.getByRole('button', { name: 'Assign project' }));
    const again = await screen.findByRole('dialog');
    fireEvent.click(within(again).getByRole('button', { name: 'Apply' }));
    await waitFor(() =>
      expect(client.calls.annotate.at(-1)).toEqual({ id: SITE.id, request: { project: null } }),
    );
  });

  it('adds tags to the tags each row has, and leaves a row alone that has them all', async () => {
    const client = fake([SITE, DOCS]);
    screenFor(client);
    await ready();
    check('site');
    check('docs');
    fireEvent.click(screen.getByRole('button', { name: 'Add tags' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add tags to 2 workflows' });
    fireEvent.change(within(dialog).getByLabelText('Tags'), { target: { value: 'weekly, new' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
    await waitFor(() =>
      expect(client.calls.annotate).toEqual([
        { id: SITE.id, request: { tags: ['weekly', 'new'] } },
        { id: DOCS.id, request: { tags: ['weekly', 'new'] } },
      ]),
    );
  });

  it('refuses a tag that is too long, and an empty tag list, before sending anything', async () => {
    const client = fake([SITE]);
    screenFor(client);
    await ready();
    check('site');
    fireEvent.click(screen.getByRole('button', { name: 'Add tags' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
    fireEvent.change(within(dialog).getByLabelText('Tags'), { target: { value: 'x'.repeat(41) } });
    expect(within(dialog).getByRole('alert').textContent).toContain('at most 40 characters');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
    expect(client.calls.annotate).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('hides the checked rows at once', async () => {
    const client = fake([SITE, DOCS]);
    screenFor(client);
    await ready();
    check('site');
    check('docs');
    fireEvent.click(screen.getByRole('button', { name: 'Hide selected' }));
    await waitFor(() =>
      expect(client.calls.annotate).toEqual([
        { id: SITE.id, request: { hidden: true } },
        { id: DOCS.id, request: { hidden: true } },
      ]),
    );
    expect(await screen.findByText('Changed 2 workflows.')).toBeDefined();
  });

  it('keeps the rows that failed checked and names how many failed and why', async () => {
    const client = fake([SITE, DOCS]);
    const answer = client.annotateEntry;
    client.annotateEntry = async (id, request) =>
      id === DOCS.id ? { kind: 'refused', code: 'store_failed' } : answer(id, request);
    screenFor(client);
    await ready();
    check('site');
    check('docs');
    fireEvent.click(screen.getByRole('button', { name: 'Hide selected' }));
    const sentence = await screen.findByText(/could not be changed/);
    expect(sentence.textContent).toContain('Changed 1, but 1 could not be changed');
    expect(sentence.textContent).toContain('The list could not be saved.');
    await waitFor(() => expect(screen.getByText('1 workflow checked')).toBeDefined());
    const box = within(rowOf('docs')).getByRole('checkbox') as HTMLInputElement;
    expect(box.checked).toBe(true);
  });

  it('skips a hidden row when hiding, and counts it as done', async () => {
    const client = fake([SITE, SECRET]);
    screenFor(client, { showHidden: true });
    await ready();
    check('secret');
    fireEvent.click(screen.getByRole('button', { name: 'Hide selected' }));
    expect(await screen.findByText('Changed 1 workflow.')).toBeDefined();
    expect(client.calls.annotate).toEqual([]);
  });

  it('passes a failure that retrying cannot fix on, and reads the list again', async () => {
    const client = fake([SITE]);
    client.annotateEntry = async () => {
      throw new ApiFailure({ kind: 'unauthorized' });
    };
    const { failures } = screenFor(client);
    await ready();
    check('site');
    fireEvent.click(screen.getByRole('button', { name: 'Hide selected' }));
    await waitFor(() => expect(failures).toEqual([{ kind: 'unauthorized' }]));
  });

  it('offers nothing above 50 checked rows, and says so', async () => {
    screenFor(fake(many(51)));
    await ready();
    const page = (from: number, to: number): void => {
      for (let i = from; i < to; i += 1) {
        check(`w${String(i).padStart(2, '0')}`);
      }
    };
    page(0, 25);
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await screen.findByText('w25');
    page(25, 50);
    expect(screen.getByText('50 workflows checked')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Hide selected' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await screen.findByText('w50');
    page(50, 51);
    expect(screen.getByText('51 workflows checked')).toBeDefined();
    expect(screen.getByText(/More than 50 workflows are checked/)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Hide selected' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Assign project' })).toBeNull();
    fireEvent.click(within(rowOf('w50')).getByRole('checkbox'));
    expect(screen.getByRole('button', { name: 'Hide selected' })).toBeDefined();
  });

  it('keeps a checked row that stays visible after a filter change, and drops the others', async () => {
    screenFor(fake([SITE, DOCS]));
    await ready();
    check('site');
    check('docs');
    expect(screen.getByText('2 workflows checked')).toBeDefined();
    fireEvent.change(screen.getByLabelText('Project'), { target: { value: 'blog' } });
    expect(screen.getByText('1 workflow checked')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText('1 workflow checked')).toBeDefined();
    expect((within(rowOf('docs')).getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
  });
});

describe('the scan banner (AC-15, AC-16)', () => {
  const truncatedClient = (entries: readonly RegistryEntryView[]): Client => {
    const client = fake(entries);
    return {
      ...client,
      registry: async () => ({ entries: client.entries, roots, truncated: true }),
    };
  };

  it('is a status with the count and the two actions when the scan stopped at its limit', async () => {
    screenFor(truncatedClient([SITE, DOCS]));
    await ready();
    const banner = screen
      .getByText('The scan stopped at its limit, so some files may be missing')
      .closest('[role="status"]');
    expect(banner?.className).toContain('warn');
    expect(within(banner as HTMLElement).getByText(/Found 2 workflows so far/)).toBeDefined();
    expect(within(banner as HTMLElement).getByRole('button', { name: 'Scan again' })).toBeDefined();
    fireEvent.click(within(banner as HTMLElement).getByRole('button', { name: 'Import a folder' }));
    expect(await screen.findByRole('dialog')).toBeDefined();
  });

  it('scans again from the banner', async () => {
    const client = truncatedClient([SITE]);
    screenFor(client);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Scan again' }));
    await screen.findByText(/Found 4 workflow files/);
  });

  it('is not there without a limit, and the folders stay under the title', async () => {
    screenFor(fake([SITE]));
    await ready();
    expect(screen.queryByText(/The scan stopped at its limit/)).toBeNull();
    expect(screen.getByText('Looking in: blog, shop.')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Scan again' })).toBeDefined();
  });
});
