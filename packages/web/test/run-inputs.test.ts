// @vitest-environment happy-dom
import type { WorkflowInputView, WorkflowSummary } from '@indaba/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Client, createClient, type StartAnswer } from '../src/client.js';
import { messages } from '../src/messages.js';
import { inputValues } from '../src/ui/InputsForm.js';
import { RunPanel } from '../src/ui/RunPanel.js';

/** specs/tui-run-inputs, AC-03, AC-05, AC-11, AC-12: the fields of a start made on the page. */

afterEach(cleanup);

const input = (over: Partial<WorkflowInputView> & Pick<WorkflowInputView, 'name'>): WorkflowInputView => ({
  type: 'text',
  description: `About ${over.name}.`,
  list: false,
  limits: {},
  hasDefault: false,
  ...over,
});

const INPUTS = [
  input({ name: 'topic' }),
  input({ name: 'size', type: 'choice', choices: ['small', 'large'], default: 'small', hasDefault: true }),
  input({ name: 'deep', type: 'boolean' }),
  input({ name: 'tags', type: 'choice', choices: ['a', 'b'], list: true }),
  input({ name: 'notes', list: true, default: ['none'], hasDefault: true }),
  input({ name: 'count', type: 'number' }),
];

const workflow = (inputs: readonly WorkflowInputView[]): WorkflowSummary => ({
  id: 'w1',
  name: 'ask',
  path: 'ask.workflow.ai.yml',
  project: 'app',
  valid: true,
  problems: [],
  ...(inputs.length === 0 ? {} : { inputs }),
});

function setup(
  answers: StartAnswer[],
  lists: WorkflowSummary[][] = [[workflow(INPUTS)]],
  startWith?: WorkflowSummary,
  status: unknown = { state: 'starting' },
  readiness: (id: string, confirmed: readonly string[]) => Promise<unknown> = async () => undefined,
) {
  const startRun = vi.fn(async (..._args: unknown[]) => answers.shift() ?? { kind: 'started', startId: 's' });
  let asked = 0;
  const client = {
    workflows: async () => ({
      workflows: lists[Math.min(asked++, lists.length - 1)] ?? [],
      truncated: false,
    }),
    readiness,
    startRun,
    startStatus: async () => status,
  } as unknown as Client;
  render(
    h(RunPanel, {
      client,
      onClose: () => undefined,
      onOpenRun: () => undefined,
      onFatal: () => undefined,
      noticeSeen: true,
      onNoticeSeen: () => undefined,
      ...(startWith === undefined ? {} : { startWith }),
    }),
  );
  return startRun;
}

const run = async (): Promise<void> => {
  fireEvent.click(await screen.findByRole('button', { name: messages.actions.runLabel('ask') }));
};
const set = (label: string, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const go = (): void => {
  fireEvent.click(screen.getByRole('button', { name: messages.actions.inputsContinue }));
};

describe('the inputs of a start on the page', () => {
  it('shows one field per input and sends only what was filled', async () => {
    const startRun = setup([]);
    await run();
    for (const each of INPUTS) {
      expect(screen.getByLabelText(each.name)).toBeTruthy();
    }
    set('topic', 'cats');
    set('deep', 'true');
    const tags = screen.getByLabelText('tags') as HTMLSelectElement;
    for (const option of tags.options) {
      option.selected = true;
    }
    fireEvent.change(tags);
    set('notes', 'one\n\ntwo');
    set('count', '3');
    set('size', '');
    go();
    await waitFor(() => expect(startRun).toHaveBeenCalled());
    expect(startRun.mock.calls[0]?.[4]).toEqual({
      topic: ['cats'],
      deep: ['true'],
      tags: ['a', 'b'],
      notes: ['one', 'two'],
      count: ['3'],
    });
  });

  it('keeps the answers and shows a refused value under its field', async () => {
    setup([{ kind: 'inputs_invalid', problems: [{ input: 'topic', message: 'Too short.' }] }]);
    await run();
    set('topic', 'c');
    go();
    expect(await screen.findByText('Too short.')).toBeTruthy();
    expect((screen.getByLabelText('topic') as HTMLInputElement).value).toBe('c');
  });

  it('asks for the list again when a refused input is not in the form', async () => {
    setup(
      [{ kind: 'inputs_invalid', problems: [{ input: 'topic', message: 'topic is missing.' }] }],
      [[workflow([])], [workflow(INPUTS)]],
    );
    await run();
    expect(await screen.findByLabelText('topic')).toBeTruthy();
    expect(screen.getByText('topic is missing.')).toBeTruthy();
  });

  it('shows a problem that belongs to no field, and says so when no input is left', async () => {
    setup([{ kind: 'inputs_invalid', problems: [{ input: 'gone', message: 'gone is unknown.' }] }]);
    await run();
    go();
    expect(await screen.findByText('gone is unknown.')).toBeTruthy();
    cleanup();
    setup(
      [{ kind: 'inputs_invalid', problems: [{ input: 'topic', message: 'topic is unknown.' }] }],
      [[workflow(INPUTS)], [workflow([])]],
    );
    await run();
    go();
    expect(await screen.findByText(messages.actions.refusals.inputs_invalid?.message ?? '')).toBeTruthy();
  });

  it('keeps the answers after a refusal that is not about them', async () => {
    setup([{ kind: 'refused', code: 'too_many_runs', problems: [] }]);
    await run();
    set('topic', 'a long text');
    go();
    fireEvent.click(await screen.findByRole('button', { name: messages.actions.inputsChange }));
    expect((screen.getByLabelText('topic') as HTMLInputElement).value).toBe('a long text');
  });

  it('shows the fields for a workflow another screen starts', async () => {
    const startRun = setup([], [[workflow(INPUTS)]], workflow([]));
    expect(await screen.findByLabelText('topic')).toBeTruthy();
    expect(startRun).not.toHaveBeenCalled();
  });

  it('does not send a choice that the file no longer offers', () => {
    expect(inputValues(INPUTS, { size: 'huge', tags: 'a\nz' })).toEqual({ tags: ['a'] });
    expect(inputValues(INPUTS, { tags: 'z' })).toEqual({});
  });

  it('offers to change the answers when a start fails before its run', async () => {
    setup([], [[workflow(INPUTS)]], undefined, { state: 'failed', reason: 'nope' });
    await run();
    set('topic', 'cats');
    go();
    fireEvent.click(
      await screen.findByRole('button', { name: messages.actions.inputsChange }, { timeout: 5000 }),
    );
    expect((screen.getByLabelText('topic') as HTMLInputElement).value).toBe('cats');
  });

  it('leaves a failed start no way out while the next try is pending', async () => {
    const pending = new Promise<StartAnswer>(() => undefined) as unknown as StartAnswer;
    setup([{ kind: 'started', startId: 's' }, pending], [[workflow(INPUTS)]], undefined, {
      state: 'failed',
      reason: 'nope',
    });
    await run();
    go();
    const again = await screen.findByRole('button', { name: messages.actions.tryAgain }, { timeout: 5000 });
    fireEvent.click(again);
    for (const name of [messages.actions.back, messages.actions.inputsChange]) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('keeps the confirmations when the answers are changed', async () => {
    const item = { id: 'key', state: 'needs-confirmation', message: 'A key' };
    const seen: (readonly string[])[] = [];
    setup(
      [{ kind: 'refused', code: 'too_many_runs', problems: [] }],
      [[workflow(INPUTS)]],
      undefined,
      undefined,
      async (_id: string, confirmed: readonly string[]) => {
        seen.push(confirmed);
        return { items: [{ ...item, state: confirmed.includes('key') ? 'confirmed' : item.state }] };
      },
    );
    await run();
    go();
    fireEvent.click(
      await screen.findByRole('button', { name: messages.actions.readinessConfirmLabel('A key') }),
    );
    // the screen shown while checking has a Start of its own: wait for the report
    await screen.findByText(messages.actions.readinessNothing);
    fireEvent.click(screen.getByRole('button', { name: messages.actions.readinessStart }));
    fireEvent.click(await screen.findByRole('button', { name: messages.actions.inputsChange }));
    go();
    await waitFor(() => expect(seen).toHaveLength(3));
    expect(seen[2]).toEqual(['key']);
  });

  it('leaves out a field emptied again', () => {
    expect(inputValues(INPUTS, { topic: '  ', notes: '' })).toEqual({});
  });
});

describe('the client', () => {
  const answering = (status: number, body: unknown) => {
    const sent: unknown[] = [];
    const client = createClient({
      token: 't',
      fetch: async (_url: unknown, init?: { body?: unknown }) => {
        sent.push(init?.body);
        return new Response(JSON.stringify(body), { status });
      },
    } as never);
    return { client, sent };
  };

  it('sends the values and reads the refusal', async () => {
    const problem = { input: 'a', message: 'no' };
    const { client, sent } = answering(422, { code: 'inputs_invalid', inputProblems: [problem, 5] });
    expect(await client.startRun('w1', undefined, undefined, [], { a: ['1'] })).toEqual({
      kind: 'inputs_invalid',
      problems: [problem],
    });
    expect(JSON.parse(String(sent[0]))).toEqual({ workflowId: 'w1', inputs: { a: ['1'] } });
  });

  it('keeps only declarations it can draw', async () => {
    const { client } = answering(200, {
      workflows: [{ ...workflow([]), inputs: [input({ name: 'ok' }), { name: 'bad' }] }],
    });
    expect((await client.workflows())?.workflows[0]?.inputs?.map((i) => i.name)).toEqual(['ok']);
  });
});
