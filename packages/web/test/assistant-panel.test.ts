// @vitest-environment happy-dom
import type { AssistantTurnResponse, WorkflowEdit } from '@indaba/core';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantApi, Outcome } from '../src/assistant-api.js';
import { AssistantPanel, describeEdit, givesFullAccess } from '../src/ui/AssistantPanel.js';

/** specs/workflow-assistant, T-10 to T-13: the panel over a fake of the assistant resources. */

afterEach(cleanup);

const DISCLOSURE = {
  profile: 'local',
  where: 'the agent claude on this computer',
  packChars: 10,
  documents: [],
};
const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
const USAGE = { tokens: 5, costUsd: 0.002 };

interface Fake {
  readonly api: AssistantApi;
  readonly calls: string[];
  readonly bodies: unknown[];
  turn: AssistantTurnResponse | undefined;
  profiles: Awaited<ReturnType<AssistantApi['profiles']>>;
  acceptAnswer: Outcome<{
    edits: readonly WorkflowEdit[];
    counts: { proposed: number; accepted: number; highImpactAccepted: number };
  }>;
}

function fake(): Fake {
  const state: Fake = {
    calls: [],
    bodies: [],
    turn: undefined,
    profiles: {
      profiles: [{ name: 'local', kind: 'agent', runner: 'claude', where: DISCLOSURE.where }],
      problems: [],
    },
    acceptAnswer: ok({
      edits: [{ op: 'removeStep', id: 'b' }],
      counts: { proposed: 1, accepted: 1, highImpactAccepted: 0 },
    }),
    api: undefined as unknown as AssistantApi,
  };
  const turn = (): Outcome<AssistantTurnResponse> =>
    state.turn === undefined ? { ok: false, code: 'server', message: 'No answer.' } : ok(state.turn);
  const api: AssistantApi = {
    profiles: async () => state.profiles,
    pack: async () => ({ text: 'PACK TEXT', chars: 9, parts: ['format'], omitted: [] }),
    start: async (r) => {
      state.calls.push('start');
      state.bodies.push(r);
      return ok({ sessionId: 's1', disclosure: DISCLOSURE });
    },
    setContext: async (_id, r) => {
      state.calls.push('context');
      state.bodies.push(r);
      return ok({ disclosure: DISCLOSURE });
    },
    message: async (_id, r) => {
      state.calls.push('message');
      state.bodies.push(r);
      return turn();
    },
    answer: async (_id, r) => {
      state.calls.push('answer');
      state.bodies.push(r);
      return turn();
    },
    accept: async (_id, r) => {
      state.calls.push('accept');
      state.bodies.push(r);
      return state.acceptAnswer;
    },
    cancel: async () => {
      state.calls.push('cancel');
    },
    forget: async () => {
      state.calls.push('forget');
    },
  };
  return Object.assign(state, { api });
}

const DRAFT = 'steps:\n  - id: a\n  - id: b\n';

function mount(f: Fake, text = DRAFT) {
  const applied: (readonly WorkflowEdit[])[] = [];
  const closed = vi.fn();
  const client = {
    editWorkflow: async (t: string, edits: readonly WorkflowEdit[]) =>
      edits.some((e) => e.op === 'removeStep')
        ? ({ kind: 'edited', text: t.replace('  - id: b\n', ''), value: {}, problems: [] } as const)
        : ({ kind: 'refused', message: 'no', index: 0 } as const),
  };
  const view = render(
    h(AssistantPanel, {
      api: f.api,
      client,
      text,
      onApply: async (e) => {
        applied.push(e);
        return true;
      },
      onClose: closed,
    }),
  );
  return { applied, closed, view };
}

async function choose(profile = 'local'): Promise<void> {
  fireEvent.change(await screen.findByLabelText('Model'), { target: { value: profile } });
}

async function start(f: Fake): Promise<void> {
  await choose();
  expect(screen.getByRole('button', { name: 'Start the conversation' })).toHaveProperty('disabled', true);
  fireEvent.click(screen.getByLabelText(/I understand where this content goes/));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Start the conversation' }));
  });
  await screen.findByLabelText('What should the workflow do differently?');
  expect(f.calls).toContain('start');
}

async function say(text: string): Promise<void> {
  fireEvent.change(screen.getByLabelText('What should the workflow do differently?'), {
    target: { value: text },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  });
}

describe('the assistant panel', () => {
  it('says it is off, and how to turn it on, when there is no profile', async () => {
    const f = fake();
    f.profiles = { profiles: [], problems: ['profile "x" has no runner'] };
    mount(f);
    expect(await screen.findByText('The assistant is off')).toBeTruthy();
    expect(screen.getByText(/assistant\.yml/)).toBeTruthy();
    expect(screen.getByText('profile "x" has no runner')).toBeTruthy();
  });

  it('is off when the server has no assistant at all', async () => {
    const f = fake();
    f.profiles = undefined;
    mount(f);
    expect(await screen.findByText('The assistant is off')).toBeTruthy();
  });

  it('says so when the profiles cannot be read', async () => {
    const f = fake();
    f.api.profiles = async () => {
      throw new Error('down');
    };
    mount(f);
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('closes from every state', async () => {
    const f = fake();
    const { closed } = mount(f);
    await screen.findByLabelText('Model');
    fireEvent.click(screen.getByRole('button', { name: 'Close the assistant' }));
    expect(closed).toHaveBeenCalled();
  });

  it('states where the content goes and starts only after the confirmation', async () => {
    const f = fake();
    mount(f);
    await choose();
    expect(screen.getByText(/go to the agent claude on this computer \(local\)/)).toBeTruthy();
    await start(f);
    expect(f.bodies[0]).toEqual({ profile: 'local', includePack: true, documents: [], confirmed: true });
  });

  it('shows the pack and lists the documents that are added and removed', async () => {
    const f = fake();
    mount(f);
    await choose();
    fireEvent.click(screen.getByRole('button', { name: 'Show what the documentation pack holds' }));
    expect(await screen.findByText('PACK TEXT')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Name of the pasted document'), { target: { value: 'notes' } });
    fireEvent.change(screen.getByLabelText('Pasted text'), { target: { value: 'hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add the pasted text' }));
    fireEvent.change(screen.getByLabelText('Or a file of this project, by its path'), {
      target: { value: 'docs/a.md' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add the file' }));
    expect(screen.getByText(/Added documents: notes, docs\/a\.md/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove notes' }));
    expect(screen.queryByText('notes')).toBeNull();
    fireEvent.click(screen.getByLabelText(/Send the Indaba documentation/));
    expect(screen.getByText(/Added documents: docs\/a\.md/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hide the documentation pack' }));
  });

  it('asks for the confirmation again after the context changes', async () => {
    const f = fake();
    mount(f);
    await start(f);
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('What should the workflow do differently?'), {
      target: { value: 'x' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Change the documents or the pack' }));
    fireEvent.change(screen.getByLabelText('Name of the pasted document'), { target: { value: 'n' } });
    fireEvent.change(screen.getByLabelText('Pasted text'), { target: { value: 't' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add the pasted text' }));
    expect(screen.getByText(/The documents or the pack changed/)).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Apply the change and confirm' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByLabelText(/I understand where this content goes/));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apply the change and confirm' }));
    });
    expect(f.calls).toContain('context');
    expect(f.bodies.at(-1)).toMatchObject({ confirmed: true, documents: [{ name: 'n', text: 't' }] });
    expect(screen.queryByText(/The documents or the pack changed/)).toBeNull();
  });

  it('can keep the context as it was after looking at a change', async () => {
    const f = fake();
    mount(f);
    await start(f);
    fireEvent.click(screen.getByRole('button', { name: 'Change the documents or the pack' }));
    fireEvent.click(screen.getByLabelText(/Send the Indaba documentation/));
    expect(screen.getByText(/The documents or the pack changed/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep them as they are' }));
    expect(screen.queryByText(/The documents or the pack changed/)).toBeNull();
    expect(
      (screen.getByRole('button', { name: 'Change the documents or the pack' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(f.calls).not.toContain('context');
  });

  it('sends the current draft with each message and shows an explanation with its cost', async () => {
    const f = fake();
    f.turn = { reply: { kind: 'explanation', text: 'It builds first.' }, usage: USAGE };
    mount(f);
    await start(f);
    await say('what does it do?');
    expect(await screen.findByText('It builds first.')).toBeTruthy();
    expect(f.bodies.at(-1)).toEqual({ message: 'what does it do?', text: DRAFT });
    expect(screen.getByText('Tokens: 5. Cost: $0.0020.')).toBeTruthy();
  });

  it('says unknown when the call reports no usage', async () => {
    const f = fake();
    f.turn = { reply: { kind: 'refusal', reason: 'Out of scope.' }, usage: {} };
    mount(f);
    await start(f);
    await say('hi');
    expect(await screen.findByText('The assistant declined: Out of scope.')).toBeTruthy();
    expect(screen.getByText('Tokens: unknown. Cost: unknown.')).toBeTruthy();
  });

  it('shows a failed call and leaves the draft alone', async () => {
    const f = fake();
    mount(f);
    await start(f);
    await say('x');
    expect(await screen.findByText(/The call failed: No answer\. The draft is unchanged\./)).toBeTruthy();
  });

  it('answers a question with an option and recommends one', async () => {
    const f = fake();
    f.turn = {
      reply: {
        kind: 'question',
        question: {
          id: 'q1',
          title: 'Which runner',
          question: {
            context: 'Pick one',
            options: [
              { id: 'a', text: 'Shell', consequence: 'Runs commands' },
              { id: 'b', text: 'Agent', consequence: 'Edits files' },
            ],
            recommend: 'b',
            otherwise: 'Shell is used',
            repeated: [],
          },
        },
      },
      usage: USAGE,
    };
    mount(f);
    await start(f);
    await say('add a step');
    expect(await screen.findByText('Agent (recommended)')).toBeTruthy();
    expect(screen.getByText('Runs commands')).toBeTruthy();
    f.turn = { reply: { kind: 'explanation', text: 'Done.' }, usage: USAGE };
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Shell' }));
    });
    expect(f.bodies.at(-1)).toEqual({ questionId: 'q1', answer: 'Shell', text: DRAFT });
    expect(await screen.findByText('Done.')).toBeTruthy();
  });

  it('answers a question in the own words of the person', async () => {
    const f = fake();
    f.turn = {
      reply: {
        kind: 'question',
        question: {
          id: 'q2',
          title: 'T',
          question: {
            context: undefined,
            options: [{ id: 'a', text: 'A', consequence: 'x' }],
            recommend: undefined,
            otherwise: undefined,
            repeated: [],
          },
        },
      },
      usage: USAGE,
    };
    mount(f);
    await start(f);
    await say('go');
    await screen.findByText('The assistant asks: T');
    f.turn = { reply: { kind: 'explanation', text: 'ok' }, usage: USAGE };
    fireEvent.change(screen.getByLabelText('Or answer in your own words'), { target: { value: ' mine ' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
    });
    expect(f.bodies.at(-1)).toMatchObject({ questionId: 'q2', answer: 'mine' });
  });

  const proposal = (extra: Partial<AssistantTurnResponse> = {}): AssistantTurnResponse => ({
    reply: {
      kind: 'proposal',
      summary: 'Drop the second step.',
      edits: [
        { op: 'removeStep', id: 'b', reason: 'It is unused.' },
        {
          op: 'set',
          path: ['steps', 0, 'permissions'],
          value: { level: 'full' },
          reason: 'It needs to write.',
        },
      ],
    },
    impact: [{ index: 1, reasons: ['permissions'] }],
    proposalId: 'p1',
    usage: USAGE,
    ...extra,
  });

  it('shows a proposal with a diff and accepts all but the high-impact change', async () => {
    const f = fake();
    f.turn = proposal();
    const { applied } = mount(f);
    await start(f);
    await say('clean up');
    expect(await screen.findByText('Drop the second step.')).toBeTruthy();
    expect(screen.getByText(/Remove the step b/)).toBeTruthy();
    expect(screen.getByText('Why: It is unused.')).toBeTruthy();
    expect(screen.getByText(/High impact: Set steps\.0\.permissions/)).toBeTruthy();
    expect(
      screen.getByText(
        "With this change this step's agent can change anything and run anything and nobody approves it.",
      ),
    ).toBeTruthy();
    await waitFor(() => expect(document.querySelector('.diff-removed')).not.toBeNull());
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Accept all except high-impact changes' }));
    });
    expect(f.bodies.at(-1)).toEqual({ proposalId: 'p1', text: DRAFT, indexes: [0], acceptedHighImpact: [] });
    expect(applied).toEqual([[{ op: 'removeStep', id: 'b' }]]);
    expect(await screen.findByText('One change was applied to the draft.')).toBeTruthy();
  });

  const highBox = (n: number): HTMLInputElement =>
    screen.getByLabelText(`Include high-impact change ${n}`) as HTMLInputElement;
  const refusing = { editWorkflow: async () => ({ kind: 'refused', message: 'no', index: 0 }) as const };
  const acceptAll = async (): Promise<void> => {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Accept all except high-impact changes' }));
    });
  };
  async function proposed(f: Fake): Promise<void> {
    await start(f);
    await say('go');
    await screen.findByText('Drop the second step.');
  }

  it('shows that it is working until the answer comes, then marks a tab the person left', async () => {
    const f = fake();
    let answer: (value: Outcome<AssistantTurnResponse>) => void = () => undefined;
    Object.assign(f.api, { message: () => new Promise((resolve) => (answer = resolve)) });
    mount(f);
    await start(f);
    await say('go');
    expect(screen.getByText('The assistant is working on your request.')).toBeTruthy();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.title = 'Indaba';
    await act(async () => answer({ ok: true, value: proposal() }));
    expect(screen.queryByText('The assistant is working on your request.')).toBeNull();
    expect(document.title).toBe('\u25cf Indaba');
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    expect(document.title).toBe('Indaba');
    hidden.mockRestore();
  });

  it('says so, and does not offer it, when the plain changes need a high-impact one', async () => {
    const f = fake();
    f.turn = proposal();
    // The whole proposal previews; the changes without the high-impact ones are refused.
    const count = f.turn?.reply.kind === 'proposal' ? f.turn.reply.edits.length : 0;
    const client = {
      editWorkflow: async (t: string, edits: readonly WorkflowEdit[]) =>
        edits.length === count
          ? ({ kind: 'edited', text: t, value: {}, problems: [] } as const)
          : ({ kind: 'refused', message: 'no step has the id', index: 0 } as const),
    };
    render(
      h(AssistantPanel, { api: f.api, client, text: DRAFT, onApply: async () => true, onClose: vi.fn() }),
    );
    await proposed(f);
    await screen.findByText(/do not work without the high-impact ones/);
    expect(screen.getByRole('button', { name: 'Accept all except high-impact changes' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('accepts a ticked high-impact change together with the plain ones (AC-05, AC-13)', async () => {
    const f = fake();
    f.turn = proposal();
    f.acceptAnswer = ok({
      edits: [{ op: 'remove', path: ['x'] }],
      counts: { proposed: 2, accepted: 2, highImpactAccepted: 1 },
    });
    const { applied } = mount(f);
    await proposed(f);
    expect(highBox(2).checked).toBe(false);
    await waitFor(() => expect(highBox(2).disabled).toBe(false));
    fireEvent.click(highBox(2));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Accept the chosen changes' }));
    });
    expect(f.bodies.at(-1)).toEqual({
      proposalId: 'p1',
      text: DRAFT,
      indexes: [0, 1],
      acceptedHighImpact: [1],
    });
    expect(applied).toHaveLength(1);
    expect(screen.queryByText('The proposal was discarded.')).toBeNull();
  });

  it('says that part of a proposal was left out, and not that it was discarded', async () => {
    const f = fake();
    f.turn = proposal();
    f.acceptAnswer = ok({
      edits: [{ op: 'removeStep', id: 'b' }],
      counts: { proposed: 2, accepted: 1, highImpactAccepted: 0 },
    });
    mount(f);
    await proposed(f);
    await acceptAll();
    expect(
      screen.getByText('One change of the proposal was not applied. Ask again if you still want it.'),
    ).toBeTruthy();
    expect(screen.queryByText('The proposal was discarded.')).toBeNull();
  });

  it('lists the high-impact changes first and apart, with their value (AC-13, US-06)', async () => {
    const f = fake();
    f.turn = proposal();
    mount(f);
    await proposed(f);
    const lists = [...document.querySelectorAll('ol.assistant-edits')];
    expect(lists.map((l) => l.getAttribute('aria-label'))).toEqual(['High-impact changes', 'Other changes']);
    expect(lists[0]?.querySelector('li')?.getAttribute('value')).toBe('2');
    expect(screen.getByLabelText('The value of change 2').textContent).toContain('"level": "full"');
  });

  it('does not let a high-impact change be ticked without its preview', async () => {
    const f = fake();
    f.turn = proposal();
    render(
      h(AssistantPanel, {
        api: f.api,
        client: refusing,
        text: DRAFT,
        onApply: async () => true,
        onClose: () => undefined,
      }),
    );
    await proposed(f);
    await screen.findByText('The changes cannot be previewed on this draft.');
    expect(highBox(2).disabled).toBe(true);
  });

  it('does not report changes as applied when the draft could not take them', async () => {
    const f = fake();
    f.turn = proposal();
    const given: string[] = [];
    render(
      h(AssistantPanel, {
        api: f.api,
        client: refusing,
        text: DRAFT,
        onApply: async (_edits, draft) => {
          given.push(draft);
          return false;
        },
        onClose: () => undefined,
      }),
    );
    await proposed(f);
    await acceptAll();
    expect(given).toEqual([DRAFT]);
    expect(screen.getByText(/The changes were not applied: the draft changed/)).toBeTruthy();
    expect(screen.queryByText('One change was applied to the draft.')).toBeNull();
    expect(screen.getByText('Drop the second step.')).toBeTruthy();
  });

  it('chooses no profile for the person (AC-01)', async () => {
    const f = fake();
    mount(f);
    expect(((await screen.findByLabelText('Model')) as HTMLSelectElement).value).toBe('');
    const confirm = screen.getByLabelText(/I understand where this content goes/) as HTMLInputElement;
    expect(confirm.disabled).toBe(true);
    expect(screen.getByText('Choose a model to see where your content would go.')).toBeTruthy();
  });

  it("states the server's destination, and the pack even when its size cannot be read (AC-14)", async () => {
    const f = fake();
    const where = 'the service behind the "openrouter" runner, model "m/x"';
    f.profiles = {
      profiles: [{ name: 'cheap', kind: 'service', runner: 'openrouter', where }],
      problems: [],
    };
    Object.assign(f.api, {
      pack: async () => {
        throw new Error('down');
      },
    });
    mount(f);
    await choose('cheap');
    expect(screen.getByText(/go to the service behind .* model "m\/x"/)).toBeTruthy();
    expect(
      screen.getByText(/The documentation pack is sent too, and its size is not known yet/),
    ).toBeTruthy();
  });

  it('does not let the context change while a start is in flight (AC-14)', async () => {
    const f = fake();
    Object.assign(f.api, { start: () => new Promise(() => undefined) });
    mount(f);
    await choose();
    const pack = screen.getByLabelText(/Send the Indaba documentation/);
    expect(pack.closest('fieldset')?.disabled).toBe(false);
    fireEvent.click(screen.getByLabelText(/I understand where this content goes/));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Start the conversation' }));
    });
    expect(pack.closest('fieldset')?.disabled).toBe(true);
  });

  it('does not answer a question while a change of the context waits (AC-09)', async () => {
    const f = fake();
    f.turn = {
      reply: {
        kind: 'question',
        question: {
          id: 'q1',
          title: 'T',
          question: {
            context: undefined,
            options: [{ id: 'a', text: 'Shell', consequence: 'x' }],
            recommend: undefined,
            otherwise: undefined,
            repeated: [],
          },
        },
      },
      usage: USAGE,
    };
    mount(f);
    await start(f);
    await say('go');
    await screen.findByText('The assistant asks: T');
    fireEvent.change(screen.getByLabelText('Or answer in your own words'), { target: { value: 'mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change the documents or the pack' }));
    fireEvent.click(screen.getByLabelText(/Send the Indaba documentation/));
    for (const name of ['Shell', 'Answer']) {
      const button = screen.getByRole('button', { name }) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      await act(async () => {
        fireEvent.click(button);
      });
    }
    expect(f.calls).not.toContain('answer');
  });

  it('accepts the chosen changes only', async () => {
    const f = fake();
    f.turn = proposal();
    mount(f);
    await start(f);
    await say('go');
    await screen.findByText('Drop the second step.');
    fireEvent.click(screen.getByLabelText('Include change 1'));
    expect(
      (screen.getByRole('button', { name: 'Accept the chosen changes' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByLabelText('Include change 1'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Accept the chosen changes' }));
    });
    expect(f.bodies.at(-1)).toMatchObject({ indexes: [0] });
  });

  it('shows why a refused acceptance changed nothing', async () => {
    const f = fake();
    f.turn = proposal();
    f.acceptAnswer = {
      ok: false,
      code: 'refused',
      message: 'The chosen edits do not make a valid workflow.',
    };
    const { applied } = mount(f);
    await start(f);
    await say('go');
    await screen.findByText('Drop the second step.');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Accept all except high-impact changes' }));
    });
    expect(
      await screen.findByText(/The call failed: The chosen edits do not make a valid workflow\./),
    ).toBeTruthy();
    expect(applied).toEqual([]);
  });

  it('blocks accepting an invalid proposal and a stale one', async () => {
    const f = fake();
    f.turn = proposal({ validation: [{ message: 'step b is missing', path: 'steps' }] });
    const { view } = mount(f);
    await start(f);
    await say('go');
    expect(
      await screen.findByText('This proposal does not make a valid workflow: one problem.'),
    ).toBeTruthy();
    expect(screen.getByText('step b is missing')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Accept all except high-impact changes' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    view.rerender(
      h(AssistantPanel, {
        api: f.api,
        client: { editWorkflow: async () => ({ kind: 'refused', message: '', index: 0 }) as const },
        text: 'changed\n',
        onApply: async () => true,
        onClose: () => undefined,
      }),
    );
    expect(screen.getByText(/The draft changed after this proposal/)).toBeTruthy();
  });

  it('explains the guards of a proposal in words', async () => {
    const f = fake();
    f.turn = proposal({
      guards: [
        {
          index: 0,
          type: 'frozen',
          known: true,
          checks: 'that files are untouched.',
          doesNotCheck: 'new files.',
        },
        { index: 1, type: 'odd', known: false, checks: '', doesNotCheck: '' },
      ],
    });
    mount(f);
    await start(f);
    await say('go');
    expect(
      await screen.findByText('frozen checks that files are untouched. It does not check new files.'),
    ).toBeTruthy();
    expect(screen.getByText('odd: Indaba does not know what this guard checks.')).toBeTruthy();
  });

  it('discards a proposal', async () => {
    const f = fake();
    f.turn = proposal();
    mount(f);
    await start(f);
    await say('go');
    await screen.findByText('Drop the second step.');
    fireEvent.click(screen.getByRole('button', { name: 'Discard the proposal' }));
    expect(screen.getByText('The proposal was discarded.')).toBeTruthy();
  });

  it('cancels a call that is waiting, and says the draft is unchanged', async () => {
    const f = fake();
    let release: () => void = () => undefined;
    f.api.message = (_id, _r, signal) =>
      new Promise((_resolve, reject) => {
        release = () => reject(new Error('aborted'));
        signal?.addEventListener('abort', release);
      });
    mount(f);
    await start(f);
    await say('slow');
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel the call' }));
    });
    expect(await screen.findByText('The call was cancelled. The draft is unchanged.')).toBeTruthy();
    expect(f.calls).toContain('cancel');
  });

  it('sends with Ctrl+Enter and forgets the conversation on demand', async () => {
    const f = fake();
    f.turn = { reply: { kind: 'explanation', text: 'yes' }, usage: USAGE };
    mount(f);
    await start(f);
    const box = screen.getByLabelText('What should the workflow do differently?');
    fireEvent.change(box, { target: { value: 'hello' } });
    await act(async () => {
      fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true });
    });
    expect(await screen.findByText('yes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Forget this conversation' }));
    expect(f.calls).toContain('forget');
    expect(await screen.findByLabelText('Model')).toBeTruthy();
  });

  it('forgets the session when the panel goes away', async () => {
    const f = fake();
    const { view } = mount(f);
    await start(f);
    view.unmount();
    expect(f.calls).toContain('forget');
  });
});

describe('describing an edit', () => {
  it('names each operation in words', () => {
    expect(describeEdit({ op: 'set', path: ['a', 0], value: 1 })).toBe('Set a.0');
    expect(describeEdit({ op: 'remove', path: ['a'] })).toBe('Remove a');
    expect(describeEdit({ op: 'addStep', step: { id: 'n' } })).toBe('Add the step n at the start');
    expect(describeEdit({ op: 'addStep', step: { id: 'n' }, after: 'm' })).toBe('Add the step n after m');
    expect(describeEdit({ op: 'addStep', step: {} })).toBe('Add the step ? at the start');
    expect(describeEdit({ op: 'removeStep', id: 'x' })).toBe('Remove the step x');
    expect(describeEdit({ op: 'moveStep', id: 'x' })).toBe('Move the step x to the start');
    expect(describeEdit({ op: 'moveStep', id: 'x', after: 'y' })).toBe('Move the step x after y');
  });

  it('spots full access in a set or a new step only', () => {
    expect(givesFullAccess({ op: 'set', path: ['p'], value: { level: 'full' } })).toBe(true);
    expect(givesFullAccess({ op: 'addStep', step: { permissions: { level: 'full' } } })).toBe(true);
    expect(givesFullAccess({ op: 'set', path: ['p'], value: 'read' })).toBe(false);
    expect(givesFullAccess({ op: 'removeStep', id: 'full' })).toBe(false);
  });
});

describe('the models found on this computer (assistant-model-picker)', () => {
  const found = (): Fake => {
    const state = fake();
    state.profiles = {
      profiles: [],
      problems: [],
      detected: [
        {
          id: 'found-claude',
          label: 'Claude here',
          kind: 'agent',
          runner: 'claude-code',
          where: 'the agent',
          needsModel: false,
        },
        {
          id: 'found-openrouter',
          label: 'OpenRouter',
          kind: 'service',
          runner: 'openrouter',
          where: 'the service',
          needsModel: true,
        },
      ],
      unavailable: [{ label: 'gemini', reason: 'why not' }],
    };
    return state;
  };
  const show = (state: Fake) =>
    render(
      h(AssistantPanel, {
        api: state.api,
        client: { editWorkflow: async () => ({ kind: 'edited', text: DRAFT }) as never },
        text: DRAFT,
        onApply: async () => true,
        onClose: () => undefined,
      }),
    );
  const confirm = () => fireEvent.click(screen.getByLabelText('I understand where this content goes'));
  const start = () => screen.getByRole('button', { name: 'Start the conversation' }) as HTMLButtonElement;

  it('offers them with none chosen, says why others are not, and starts one with its default', async () => {
    const state = found();
    show(state);
    expect(((await screen.findByLabelText('Model')) as HTMLSelectElement).value).toBe('');
    expect(screen.getByText('gemini: why not')).toBeTruthy();
    await choose('found-claude');
    confirm();
    fireEvent.click(start());
    await waitFor(() => expect(state.calls).toContain('start'));
    expect(state.bodies[0]).toEqual({
      profile: 'found-claude',
      includePack: true,
      documents: [],
      confirmed: true,
    });
  });

  it('needs a model for a service, and asks again after the name changes', async () => {
    const state = found();
    show(state);
    await choose('found-openrouter');
    confirm();
    expect(start().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Name of the model'), { target: { value: ' a/b ' } });
    expect((screen.getByLabelText('I understand where this content goes') as HTMLInputElement).checked).toBe(
      false,
    );
    expect(screen.getByText(/the service \(model "a\/b"\)/)).toBeTruthy();
    confirm();
    fireEvent.click(start());
    await waitFor(() => expect(state.calls).toContain('start'));
    expect(state.bodies[0]).toMatchObject({ profile: 'found-openrouter', model: 'a/b' });
  });

  it('says why others are not offered when nothing can be used', async () => {
    const state = fake();
    state.profiles = { profiles: [], problems: [], unavailable: [{ label: 'agy', reason: 'not proven' }] };
    show(state);
    expect(await screen.findByText('The assistant is off')).toBeTruthy();
    expect(screen.getByText('agy: not proven')).toBeTruthy();
  });
});
