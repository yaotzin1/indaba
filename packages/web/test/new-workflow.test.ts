// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EditorResponse, JsonObject } from '@indaba/core';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { AssistantApi } from '../src/assistant-api.js';
import { type Client, createClient } from '../src/client.js';
import { App, type AppProps } from '../src/ui/App.js';
import { NewWorkflow } from '../src/ui/NewWorkflow.js';
import { hrefOf, parseRoute } from '../src/ui/router.js';

/** specs/assistant-goal-first: from a name to a file. */

afterEach(cleanup);

const INFO: EditorResponse = {
  schema: JSON.parse(
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'workflow-schema.json'), 'utf8'),
  ) as JsonObject,
  catalog: {
    catalog: 1,
    runners: [],
    guards: [],
    arbiters: [],
    voters: [],
    prompts: [],
    values: { decisionTypes: [], isolation: [], failureActions: [], mcpPolicies: [], promptAdditions: [] },
  },
};

const WORKFLOW = {
  id: 'w9',
  name: 'site',
  path: 'site.workflow.ai.yml',
  project: 'shop',
  valid: true,
  problems: [],
};

function open(options: { taken?: boolean; assistant?: boolean } = {}) {
  const calls: string[] = [];
  const created: string[] = [];
  const assistant = {
    profiles: async () => ({ profiles: [], problems: [] }),
    pack: async () => ({ text: '', chars: 0, parts: [], omitted: [] }),
  } as unknown as AssistantApi;
  const client = {
    ...(options.assistant === false ? {} : { assistant }),
    editor: async () => INFO,
    checkWorkflow: async () => [],
    editWorkflow: async (text: string) => ({
      kind: 'edited',
      text,
      value: { version: '1.0', name: 'site', steps: [] },
      problems: [],
    }),
    workflowSource: async () => {
      calls.push('read');
      throw new Error('a draft is not read');
    },
    createWorkflow: async (name: string) => {
      calls.push(`create:${name}`);
      return options.taken === true && name === 'site'
        ? { kind: 'refused', code: 'exists' }
        : { kind: 'created', workflow: WORKFLOW, contentHash: 'a'.repeat(64), problems: [] };
    },
  } as unknown as Client;
  render(
    h(NewWorkflow, {
      client,
      navigate: () => undefined,
      onFatal: () => undefined,
      leaveGuard: { current: undefined },
      confirm: () => true,
      canRun: false,
      noticeSeen: true,
      onNoticeSeen: () => undefined,
      onCreated: (id: string) => created.push(id),
    }),
  );
  return { calls, created };
}

const nameIt = (name: string): void => {
  fireEvent.change(screen.getByLabelText('Name of the workflow'), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Start' }));
};
const save = () => screen.findByRole('button', { name: 'Save' });

describe('a new workflow', () => {
  it('refuses a name that cannot be a file name', () => {
    open();
    nameIt('a b');
    expect(screen.getByRole('alert').textContent).toContain('letters, digits');
  });

  it('writes nothing until Save, then makes the file once', async () => {
    const { calls, created } = open();
    nameIt(' site ');
    const button = await save();
    expect(screen.getByText('Not a file yet: Save makes it.')).toBeTruthy();
    expect(calls).toEqual([]);
    fireEvent.click(button);
    await waitFor(() => expect(created).toEqual(['w9']));
    expect(calls).toEqual(['create:site']);
    expect(screen.queryByText('Not a file yet: Save makes it.')).toBeNull();
  });

  it('lets the person choose another name when the file is taken', async () => {
    const { calls, created } = open({ taken: true });
    nameIt('site');
    fireEvent.click(await save());
    await screen.findByText(/Nothing was written over it/);
    expect(created).toEqual([]);
    fireEvent.change(screen.getByLabelText('Name of the file'), { target: { value: 'site-2' } });
    fireEvent.click(await save());
    await waitFor(() => expect(created).toEqual(['w9']));
    expect(calls).toEqual(['create:site', 'create:site-2']);
  });

  it('has the assistant open above the form, and works without one', async () => {
    open();
    nameIt('site');
    await save();
    expect(screen.queryByRole('button', { name: 'Open the assistant' })).toBeNull();
    await screen.findByText(/The assistant is off|Workflow assistant/);
    cleanup();
    open({ assistant: false });
    nameIt('site');
    await save();
    expect(screen.queryByText(/The assistant is off/)).toBeNull();
  });
});

describe('the address', () => {
  it('has its own, which no workflow id takes', () => {
    expect(parseRoute('/workflows/new', '')).toEqual({ name: 'new' });
    expect(hrefOf({ name: 'new' })).toBe('/workflows/new');
  });
});

describe('the client', () => {
  const client = (status: number, body: unknown) =>
    createClient({
      token: 't',
      fetch: (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch,
    });

  it('reads a creation and a refusal', async () => {
    const made = { workflow: WORKFLOW, contentHash: 'a'.repeat(64), problems: [{ message: 'p' }] };
    expect(await client(201, made).createWorkflow('site', 't')).toMatchObject({
      kind: 'created',
      workflow: { id: 'w9', valid: false, problems: ['p'] },
    });
    expect(await client(409, { code: 'exists', message: 'm' }).createWorkflow('site', 't')).toEqual({
      kind: 'refused',
      code: 'exists',
    });
    expect(await client(500, 'x').createWorkflow('site', 't')).toEqual({ kind: 'refused', code: 'other' });
  });
});

describe('leaving and coming back (AC-03, AC-06)', () => {
  const asked: string[] = [];
  let stay = true;

  function app() {
    window.history.replaceState(null, '', '/workflows/new');
    const client = {
      contract: async () => '1.11.0',
      runs: async () => [],
      workflows: async () => ({ workflows: [], truncated: false }),
      registry: async () => undefined,
      followServer: async () => undefined,
      editor: async () => INFO,
      checkWorkflow: async () => [],
      editWorkflow: async (text: string) => ({
        kind: 'edited',
        text,
        value: { version: '1.0', name: 'site', steps: [] },
        problems: [],
      }),
      workflowSource: async () => ({
        workflow: WORKFLOW,
        text: 'saved on disk',
        contentHash: 'a'.repeat(64),
        problems: [],
      }),
      createWorkflow: async () => ({
        kind: 'created',
        workflow: WORKFLOW,
        contentHash: 'a'.repeat(64),
        problems: [],
      }),
    } as unknown as Client;
    render(
      h(App, {
        client,
        clock: { now: () => 0, timeZone: 'UTC' },
        win: Object.assign(Object.create(window), {
          confirm: (message: string) => {
            asked.push(message);
            return !stay;
          },
          location: window.location,
          history: window.history,
          addEventListener: window.addEventListener.bind(window),
          removeEventListener: window.removeEventListener.bind(window),
        }) as AppProps['win'],
        origin: 'http://127.0.0.1:4173',
        root: { dataset: {} as DOMStringMap },
        store: undefined,
        tickMs: 60_000,
      }),
    );
  }

  const back = () =>
    act(async () => {
      window.history.replaceState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

  it('asks on Back, saves without asking, and opens the file again as any other', async () => {
    asked.length = 0;
    stay = true;
    app();
    nameIt('site');
    await save();
    await back();
    expect(asked).toHaveLength(1);
    expect(window.location.pathname).toBe('/workflows/new');
    fireEvent.click(await save());
    await waitFor(() => expect(window.location.pathname).toBe('/workflows/w9'));
    expect(asked).toHaveLength(1);
    await back();
    await act(async () => {
      window.history.replaceState(null, '', '/workflows/w9');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByText(/site\.workflow\.ai\.yml in shop/)).toBeTruthy();
    expect(screen.queryByLabelText('Name of the workflow')).toBeNull();
  });
});
