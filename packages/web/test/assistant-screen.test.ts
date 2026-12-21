// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EditorResponse, JsonObject, WorkflowEdit } from '@indaba/core';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { AssistantApi } from '../src/assistant-api.js';
import type { Client } from '../src/client.js';
import { SourceScreen } from '../src/ui/SourceScreen.js';

/** specs/workflow-assistant, T-10: the panel in the edit view, and an accepted edit reaching the draft. */

afterEach(cleanup);

const INFO: EditorResponse = {
  schema: JSON.parse(
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'workflow-schema.json'), 'utf8'),
  ) as JsonObject,
  catalog: {
    catalog: 1,
    runners: [{ name: 'shell', description: 'Runs command lines.' }],
    guards: [],
    arbiters: [],
    voters: [],
    prompts: [],
    values: { decisionTypes: [], isolation: [], failureActions: [], mcpPolicies: [], promptAdditions: [] },
  },
};

const DOC: JsonObject = {
  version: '1.0',
  name: 'site',
  steps: [
    { id: 'a', runner: 'shell', commands: ['x'] },
    { id: 'b', runner: 'shell', commands: ['y'] },
  ],
};
const TEXT = `${JSON.stringify(DOC, null, 2)}\n`;

function client(assistant: AssistantApi | undefined, seen: string[]): Client {
  const edit = async (text: string, edits: readonly WorkflowEdit[]) => {
    seen.push(text);
    const doc = JSON.parse(text) as { steps: { id: string }[] };
    for (const e of edits) {
      if (e.op === 'removeStep') doc.steps = doc.steps.filter((s) => s.id !== e.id);
    }
    return {
      kind: 'edited',
      text: `${JSON.stringify(doc, null, 2)}\n`,
      value: doc as unknown as JsonObject,
      problems: [],
    } as const;
  };
  const partial = {
    ...(assistant === undefined ? {} : { assistant }),
    contract: async () => ({ contractVersion: '1.4.0' }),
    workflowSource: async () => ({
      workflow: {
        id: 'w1',
        name: 'site',
        path: 'site.workflow.ai.yml',
        project: 'shop',
        valid: true,
        problems: [],
      },
      text: TEXT,
      contentHash: 'a'.repeat(64),
      problems: [],
    }),
    editor: async () => INFO,
    checkWorkflow: async () => [],
    editWorkflow: edit,
  };
  return partial as unknown as Client;
}

const openScreen = (c: Client) =>
  render(
    h(SourceScreen, {
      client: c,
      workflowId: 'w1',
      navigate: () => undefined,
      onFatal: () => undefined,
      leaveGuard: { current: undefined },
      confirm: () => true,
      canRun: false,
      noticeSeen: true,
      onNoticeSeen: () => undefined,
      checkDelayMs: 5,
    }),
  );

describe('the assistant in the edit view', () => {
  it('offers no assistant when the client has none', async () => {
    openScreen(client(undefined, []));
    await screen.findByLabelText(/^Name/);
    expect(screen.queryByRole('button', { name: 'Open the assistant' })).toBeNull();
  });

  it('applies an accepted edit to the draft through the editing resource', async () => {
    const seen: string[] = [];
    const api: AssistantApi = {
      profiles: async () => ({
        profiles: [{ name: 'local', kind: 'agent', runner: 'claude', where: 'w' }],
        problems: [],
      }),
      pack: async () => ({ text: 'p', chars: 1, parts: ['format'], omitted: [] }),
      start: async () => ({
        ok: true,
        value: { sessionId: 's', disclosure: { profile: 'local', where: 'w', packChars: 1, documents: [] } },
      }),
      setContext: async () => ({
        ok: true,
        value: { disclosure: { profile: 'local', where: 'w', packChars: 1, documents: [] } },
      }),
      message: async () => ({
        ok: true,
        value: {
          reply: {
            kind: 'proposal',
            summary: 'Drop b.',
            edits: [{ op: 'removeStep', id: 'b', reason: 'unused' }],
          },
          usage: {},
        },
      }),
      answer: async () => ({ ok: false, code: 'x', message: 'x' }),
      accept: async () => ({
        ok: true,
        value: {
          edits: [{ op: 'removeStep', id: 'b' }],
          counts: { proposed: 1, accepted: 1, highImpactAccepted: 0 },
        },
      }),
      cancel: async () => undefined,
      forget: async () => undefined,
    };
    openScreen(client(api, seen));
    await screen.findByLabelText(/^Name/);
    fireEvent.click(screen.getByRole('button', { name: 'Open the assistant' }));
    fireEvent.change(await screen.findByLabelText('Profile'), { target: { value: 'local' } });
    fireEvent.click(screen.getByLabelText(/I understand where this content goes/));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Start the conversation' }));
    });
    fireEvent.change(await screen.findByLabelText('What should the workflow do differently?'), {
      target: { value: 'drop b' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    });
    await screen.findByText('Drop b.');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Accept all except high-impact changes' }));
    });
    // The edit went through `editWorkflow` on the draft text, and the source view shows the result.
    await waitFor(() => expect(seen.length).toBeGreaterThan(2));
    fireEvent.click(screen.getByRole('button', { name: 'Source' }));
    const area = (await screen.findByLabelText('The workflow file')) as HTMLTextAreaElement;
    await waitFor(() => expect(area.value).not.toContain('"id": "b"'));
    expect(area.value).toContain('"id": "a"');
    fireEvent.click(screen.getByRole('button', { name: 'Close the assistant' }));
    expect(screen.getByRole('button', { name: 'Open the assistant' })).toBeTruthy();
  });

  it('drops an accepted edit, and says so, when the draft changed during the accept', async () => {
    const proposal = {
      reply: {
        kind: 'proposal',
        summary: 'Drop b.',
        edits: [{ op: 'removeStep', id: 'b', reason: 'unused' }],
      },
      usage: {},
    } as const;
    const partial: Partial<AssistantApi> = {
      profiles: async () => ({
        profiles: [{ name: 'local', kind: 'agent', runner: 'claude', where: 'w' }],
        problems: [],
      }),
      pack: async () => ({ text: 'p', chars: 1, parts: ['format'], omitted: [] }),
      start: async () => ({
        ok: true,
        value: { sessionId: 's', disclosure: { profile: 'local', where: 'w', packChars: 1, documents: [] } },
      }),
      message: async () => ({ ok: true, value: proposal }),
      accept: async () => {
        // The person types while the accept is in flight.
        fireEvent.change(screen.getByLabelText('The workflow file'), { target: { value: `${TEXT}\n` } });
        return {
          ok: true,
          value: {
            edits: [{ op: 'removeStep', id: 'b' }],
            counts: { proposed: 1, accepted: 1, highImpactAccepted: 0 },
          },
        };
      },
      forget: async () => undefined,
    };
    openScreen(client(partial as AssistantApi, []));
    await screen.findByLabelText(/^Name/);
    fireEvent.click(screen.getByRole('button', { name: 'Source' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open the assistant' }));
    fireEvent.change(await screen.findByLabelText('Profile'), { target: { value: 'local' } });
    fireEvent.click(screen.getByLabelText(/I understand where this content goes/));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Start the conversation' }));
    });
    fireEvent.change(await screen.findByLabelText('What should the workflow do differently?'), {
      target: { value: 'drop b' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    });
    await screen.findByText('Drop b.');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Accept all except high-impact changes' }));
    });
    expect(await screen.findByText(/The changes were not applied: the draft changed/)).toBeTruthy();
    expect((screen.getByLabelText('The workflow file') as HTMLTextAreaElement).value).toBe(`${TEXT}\n`);
  });
});
