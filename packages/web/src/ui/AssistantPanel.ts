import type {
  AssistantAcceptResponse,
  AssistantDisclosure,
  AssistantDocumentInput,
  AssistantPackResponse,
  AssistantProfileView,
  AssistantQuestion,
  AssistantTurnResponse,
  DetectedModel,
  ImpactReason,
  ProposedEdit,
  UnavailableModel,
  WorkflowEdit,
} from '@indaba/core';
import { createElement as h, type ReactElement, useCallback, useEffect, useRef, useState } from 'react';
import type { AssistantApi, Outcome } from '../assistant-api.js';
import { ApiFailure, type Client } from '../client.js';
import { diffLines } from '../line-diff.js';
import { messages } from '../messages.js';

const m = messages.assistant;

export interface AssistantPanelProps {
  readonly api: AssistantApi;
  /** Dry-run of the editing resource, for the preview of a proposal; it changes nothing. */
  readonly client: Pick<Client, 'editWorkflow'>;
  /** The draft as it is now; sent with every request, because the server keeps none. */
  readonly text: string;
  /**
   * Applies accepted edits to the draft, through the same path as an edit of the form, and only if the draft is still
   * the one they were checked against. Resolves to whether they were applied.
   */
  readonly onApply: (edits: readonly WorkflowEdit[], draft: string) => Promise<boolean>;
  readonly onClose: () => void;
  /**
   * Told the edits of the proposal that is waiting to be applied or rejected, and an empty list when there is none, so the
   * canvas can mark the steps it would add (specs/graph-view-controls, AC-14).
   */
  readonly onPending?: (edits: readonly WorkflowEdit[]) => void;
  /** A workflow that is new: the message box asks for the goal (specs/assistant-goal-first). */
  readonly goal?: boolean;
}

type Phase =
  | { readonly kind: 'loading' }
  | { readonly kind: 'unreachable' }
  | {
      readonly kind: 'off';
      readonly problems: readonly string[];
      readonly unavailable: readonly UnavailableModel[];
    }
  | {
      readonly kind: 'ready';
      readonly profiles: readonly AssistantProfileView[];
      readonly detected: readonly DetectedModel[];
      readonly unavailable: readonly UnavailableModel[];
      readonly problems: readonly string[];
    };

type Entry =
  | { readonly kind: 'you'; readonly text: string }
  | { readonly kind: 'note'; readonly text: string }
  | { readonly kind: 'turn'; readonly turn: AssistantTurnResponse; readonly draft: string };

const NO_EDITS: readonly WorkflowEdit[] = [];

const pathText = (path: readonly (string | number)[]): string => path.join('.');

/** A change in plain words; the content of a value is left to the diff. */
export function describeEdit(edit: WorkflowEdit): string {
  switch (edit.op) {
    case 'set':
      return m.editWords.set(pathText(edit.path));
    case 'remove':
      return m.editWords.remove(pathText(edit.path));
    case 'addStep': {
      const id = edit.step['id'];
      return m.editWords.addStep(typeof id === 'string' ? id : '?', edit.after);
    }
    case 'removeStep':
      return m.editWords.removeStep(edit.id);
    case 'moveStep':
      return m.editWords.moveStep(edit.id, edit.after);
  }
}

/** Whether a change makes a step's agent run with full access (the sentence of agent-permissions AC-04). */
export function givesFullAccess(edit: WorkflowEdit): boolean {
  return edit.op === 'set' || edit.op === 'addStep' ? JSON.stringify(edit).includes('"full"') : false;
}

const failureText = (error: unknown): string =>
  error instanceof ApiFailure && error.failure.kind === 'server' ? error.failure.message : m.unreachable;

function Diff(props: { readonly before: string; readonly after: string }): ReactElement {
  const lines = diffLines(props.before, props.after);
  if (lines.every((l) => l.kind === 'same')) {
    return h('p', { className: 'muted small' }, m.diffSame);
  }
  return h(
    'pre',
    { className: 'assistant-diff', tabIndex: 0, 'aria-label': m.diffTitle },
    ...lines.map((line, i) =>
      h(
        'span',
        { key: i, className: `diff-${line.kind}` },
        h(
          'span',
          { 'aria-hidden': true },
          line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  ',
        ),
        line.kind === 'added' ? h('span', { className: 'visually-hidden' }, 'added: ') : null,
        line.kind === 'removed' ? h('span', { className: 'visually-hidden' }, 'removed: ') : null,
        `${line.text}\n`,
      ),
    ),
  );
}

function Proposal(props: {
  readonly turn: AssistantTurnResponse;
  readonly reply: { readonly summary: string; readonly edits: readonly ProposedEdit[] };
  readonly draft: string;
  readonly current: string;
  readonly client: Pick<Client, 'editWorkflow'>;
  readonly busy: boolean;
  readonly onAccept: (indexes: readonly number[], highImpact: readonly number[]) => void;
  readonly onDiscard: () => void;
}): ReactElement {
  const { turn, reply, draft, current, client, busy } = props;
  const impact = new Map<number, readonly ImpactReason[]>(
    (turn.impact ?? []).map((i) => [i.index, i.reasons]),
  );
  const high = (i: number): boolean => impact.has(i);
  const [chosen, setChosen] = useState<ReadonlySet<number>>(
    () => new Set(reply.edits.flatMap((_, i) => (impact.has(i) ? [] : [i]))),
  );
  const [preview, setPreview] = useState<string | undefined>(undefined);
  const [previewFailed, setPreviewFailed] = useState(false);
  const stale = draft !== current;
  // Whether the changes without the high-impact ones make a workflow by themselves; unknown until the dry run answers.
  const [plainBroken, setPlainBroken] = useState(false);

  useEffect(() => {
    let live = true;
    const edits: WorkflowEdit[] = reply.edits.map((e) => {
      const { reason: _reason, ...edit } = e;
      return edit;
    });
    const whole = client.editWorkflow(draft, edits);
    whole.then(
      (answer) => {
        if (live) {
          if (answer.kind === 'edited') setPreview(answer.text);
          else setPreviewFailed(true);
        }
      },
      () => {
        if (live) setPreviewFailed(true);
      },
    );
    // A plain change may need a high-impact one, such as an edit of a step that one adds: say so before the click.
    const marked = new Set((turn.impact ?? []).map((i) => i.index));
    // Only where the whole proposal does work: otherwise the high-impact changes are not the reason.
    if (marked.size > 0 && marked.size < edits.length) {
      whole
        .then(async (all) => {
          if (all.kind !== 'edited') return undefined;
          return client.editWorkflow(
            draft,
            edits.filter((_, i) => !marked.has(i)),
          );
        })
        .then(
          (answer) => {
            if (live && answer !== undefined) {
              setPlainBroken(answer.kind !== 'edited' || (answer.problems?.length ?? 0) > 0);
            }
          },
          () => undefined,
        );
    }
    return () => {
      live = false;
    };
  }, [client, draft, reply, turn]);

  const invalid = turn.validation ?? [];
  const everyEdit = reply.edits.map((_, i) => i);
  const plain = everyEdit.filter((i) => !high(i));
  const risky = everyEdit.filter(high);
  const chosenInOrder = [...chosen].sort((a, b) => a - b);
  const blocked = busy || stale || invalid.length > 0;

  const toggle = (i: number): void =>
    setChosen((c) => {
      const next = new Set(c);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  const guardsOf = (i: number, className: string): readonly ReactElement[] =>
    (turn.guards ?? [])
      .filter((g) => g.index === i)
      .map((g) =>
        h(
          'p',
          { key: g.type, className },
          g.known ? m.guardChecks(g.type, g.checks, g.doesNotCheck) : m.guardUnknown(g.type),
        ),
      );

  // The number of an item is its position in the proposal, whichever group it is listed in.
  const item = (i: number): ReactElement | null => {
    const edit = reply.edits[i];
    if (edit === undefined) return null;
    const reasons = impact.get(i);
    const value = edit.op === 'set' ? edit.value : edit.op === 'addStep' ? edit.step : undefined;
    return h(
      'li',
      { key: i, value: i + 1 },
      h(
        'label',
        null,
        h('input', {
          type: 'checkbox',
          checked: chosen.has(i),
          // A high-impact change is ticked only once the person can see what it does to the draft (US-06).
          disabled: reasons !== undefined && preview === undefined,
          'aria-label': reasons === undefined ? m.chooseEdit(i + 1) : m.chooseHighImpact(i + 1),
          onChange: () => toggle(i),
        }),
        reasons === undefined
          ? ` ${describeEdit(edit)}`
          : h('b', null, ` ${m.highImpact}: ${describeEdit(edit)}`),
      ),
      h('div', { className: 'muted small' }, m.reason(edit.reason)),
      reasons === undefined
        ? guardsOf(i, 'small muted')
        : h(
            'div',
            { role: 'note' },
            h(
              'p',
              { className: 'small' },
              `${m.highImpactNote} (${reasons.map((r) => m.impactWords[r]).join('; ')}).`,
            ),
            value === undefined
              ? null
              : h(
                  'pre',
                  { className: 'assistant-value', tabIndex: 0, 'aria-label': m.valueLabel(i + 1) },
                  JSON.stringify(value, null, 2),
                ),
            givesFullAccess(edit) ? h('p', { className: 'small' }, m.fullAccess(m.fullSentence)) : null,
            guardsOf(i, 'small'),
          ),
    );
  };

  const group = (title: string, indexes: readonly number[]): ReactElement | null =>
    indexes.length === 0
      ? null
      : h(
          'div',
          null,
          h('h5', null, title),
          h('ol', { className: 'assistant-edits', 'aria-label': title }, ...indexes.map(item)),
        );

  return h(
    'section',
    { className: 'assistant-proposal', 'aria-labelledby': 'assistant-proposal-title' },
    h('h4', { id: 'assistant-proposal-title' }, m.proposalTitle),
    h('p', null, reply.summary),
    invalid.length === 0
      ? null
      : h(
          'div',
          { role: 'alert' },
          h('p', null, m.invalid(invalid.length)),
          h('ul', null, ...invalid.map((p, i) => h('li', { key: i }, p.message))),
        ),
    stale ? h('p', { role: 'alert', className: 'save-status fail' }, m.stale) : null,
    reply.edits.length === 0 ? h('p', null, m.proposalNone) : null,
    group(m.highImpactTitle, risky),
    group(risky.length === 0 ? m.changesTitle : m.otherChangesTitle, plain),
    h('h5', null, m.diffTitle),
    previewFailed
      ? h('p', { className: 'muted small' }, m.diffUnavailable)
      : preview === undefined
        ? null
        : h(Diff, { before: draft, after: preview }),
    plainBroken ? h('p', { className: 'note', role: 'note' }, m.needsHighImpact) : null,
    h(
      'div',
      { className: 'dialog-actions' },
      h(
        'button',
        {
          type: 'button',
          className: 'primary',
          disabled: blocked || plain.length === 0 || plainBroken,
          onClick: () => props.onAccept(plain, []),
        },
        m.acceptAll,
      ),
      h(
        'button',
        {
          type: 'button',
          disabled: blocked || chosen.size === 0,
          onClick: () => props.onAccept(chosenInOrder, chosenInOrder.filter(high)),
        },
        m.acceptChosen,
      ),
      h('button', { type: 'button', disabled: busy, onClick: props.onDiscard }, m.discard),
    ),
  );
}

/** What the person sees from the moment they send until something comes back. */
function Working(): ReactElement {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return h(
    'p',
    { className: 'assistant-working', role: 'status' },
    h('span', { className: 'assistant-spinner', 'aria-hidden': true }),
    m.working,
    // The count is not read out each second.
    h('span', { 'aria-hidden': true }, ` ${seconds} s`),
  );
}

/** A mark on the browser tab while an answer waits that the person has not come back to see. */
function markTab(mark: string): () => void {
  if (typeof document === 'undefined' || !document.hidden) {
    return () => undefined;
  }
  const before = document.title;
  document.title = `${mark} ${before}`;
  const restore = (): void => {
    document.title = before;
    document.removeEventListener('visibilitychange', seen);
  };
  const seen = (): void => {
    if (!document.hidden) restore();
  };
  document.addEventListener('visibilitychange', seen);
  return restore;
}

function Question(props: {
  readonly question: AssistantQuestion;
  readonly busy: boolean;
  readonly onAnswer: (text: string) => void;
}): ReactElement {
  const { question, busy } = props;
  const s = question.question;
  const [own, setOwn] = useState('');
  return h(
    'section',
    { className: 'assistant-question', 'aria-labelledby': 'assistant-question-title' },
    h('h4', { id: 'assistant-question-title' }, `${m.questionTitle}: ${question.title}`),
    s.context === undefined ? null : h('p', null, s.context),
    h(
      'ul',
      { className: 'assistant-options' },
      ...s.options.map((o) =>
        h(
          'li',
          { key: o.id },
          h(
            'button',
            { type: 'button', disabled: busy, onClick: () => props.onAnswer(o.text) },
            o.text,
            s.recommend === o.id ? m.recommended : '',
          ),
          h('div', { className: 'muted small' }, o.consequence),
        ),
      ),
    ),
    s.otherwise === undefined
      ? null
      : h('p', { className: 'muted small' }, `${m.otherwiseLabel}: ${s.otherwise}`),
    h('label', { htmlFor: 'assistant-own' }, m.answerOwn),
    h('textarea', {
      id: 'assistant-own',
      rows: 2,
      value: own,
      onChange: (event: { readonly target: { readonly value: string } }) => setOwn(event.target.value),
    }),
    h(
      'button',
      { type: 'button', disabled: busy || own.trim() === '', onClick: () => props.onAnswer(own.trim()) },
      m.answer,
    ),
  );
}

/** The agents that were found and are not offered, each with its reason (assistant-model-picker, AC-05). */
function Unavailable(props: { readonly models: readonly UnavailableModel[] }): ReactElement | null {
  return props.models.length === 0
    ? null
    : h(
        'details',
        { className: 'small muted' },
        h('summary', null, m.unavailableTitle(props.models.length)),
        h('ul', null, ...props.models.map((u) => h('li', { key: u.label }, `${u.label}: ${u.reason}`))),
      );
}

export function AssistantPanel(props: AssistantPanelProps): ReactElement {
  const { api, client, text } = props;
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [profile, setProfile] = useState('');
  const [model, setModel] = useState('');
  const [includePack, setIncludePack] = useState(true);
  const [documents, setDocuments] = useState<readonly AssistantDocumentInput[]>([]);
  const [docName, setDocName] = useState('');
  const [docText, setDocText] = useState('');
  const [docPath, setDocPath] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [pack, setPack] = useState<AssistantPackResponse | undefined>(undefined);
  const [showPack, setShowPack] = useState(false);
  const [session, setSession] = useState<
    { readonly id: string; readonly disclosure: AssistantDisclosure } | undefined
  >(undefined);
  const [contextChanged, setContextChanged] = useState(false);
  const [editingContext, setEditingContext] = useState(false);
  const [entries, setEntries] = useState<readonly Entry[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const abort = useRef<AbortController | undefined>(undefined);
  const applied = useRef<{
    readonly includePack: boolean;
    readonly documents: readonly AssistantDocumentInput[];
  }>({
    includePack: true,
    documents: [],
  });
  const newest = useRef<HTMLDivElement | null>(null);
  // An answer is brought into view, and the tab is marked when the person is elsewhere.
  const turns = entries.filter((e) => e.kind === 'turn').length;
  useEffect(() => {
    if (turns === 0) return undefined;
    newest.current?.scrollIntoView?.({ block: 'nearest' });
    return markTab(m.tabMark);
  }, [turns]);
  const sessionId = useRef<string | undefined>(undefined);
  sessionId.current = session?.id;

  useEffect(() => {
    let live = true;
    api.profiles().then(
      (found) => {
        if (!live) return;
        const problems = found?.problems ?? [];
        const unavailable = found?.unavailable ?? [];
        const detected = found?.detected ?? [];
        if (found === undefined || found.profiles.length + detected.length === 0) {
          setPhase({ kind: 'off', problems, unavailable });
          return;
        }
        setPhase({ kind: 'ready', profiles: found.profiles, detected, unavailable, problems });
      },
      () => {
        if (live) setPhase({ kind: 'unreachable' });
      },
    );
    api.pack().then(
      (p) => {
        if (live) setPack(p);
      },
      () => undefined,
    );
    return () => {
      live = false;
      const id = sessionId.current;
      if (id !== undefined) {
        void api.forget(id).catch(() => undefined);
      }
    };
  }, [api]);

  const note = useCallback((entry: Entry) => setEntries((e) => [...e, entry]), []);

  const changed = (): void => {
    setConfirmed(false);
    if (session !== undefined) setContextChanged(true);
  };

  const run = useCallback(
    async <T>(
      call: (signal: AbortSignal) => Promise<Outcome<T>>,
      done: (value: T) => void | Promise<void>,
    ): Promise<void> => {
      const controller = new AbortController();
      abort.current = controller;
      setBusy(true);
      setError(undefined);
      try {
        const answer = await call(controller.signal);
        if (answer.ok) {
          await done(answer.value);
        } else {
          setError(m.failed(answer.message));
        }
      } catch (caught) {
        if (controller.signal.aborted) {
          note({ kind: 'note', text: m.cancelled });
        } else {
          setError(m.failed(failureText(caught)));
        }
      } finally {
        setBusy(false);
        abort.current = undefined;
      }
    },
    [note],
  );

  const onTurn = (turn: AssistantTurnResponse, draft: string): void => {
    note({ kind: 'turn', turn, draft });
  };

  const problemList = (problems: readonly string[]): ReactElement | null =>
    problems.length === 0
      ? null
      : h(
          'div',
          null,
          h('p', null, m.offProblems(problems.length)),
          h('ul', null, ...problems.map((p, i) => h('li', { key: i }, p))),
        );

  // The proposal that waits to be applied or rejected: the canvas draws the steps it adds as New.
  const waiting = [...entries].reverse().find((e) => e.kind === 'turn');
  const pendingEdits =
    waiting?.kind === 'turn' && waiting.turn.reply.kind === 'proposal' ? waiting.turn.reply.edits : NO_EDITS;
  const told = useRef(props.onPending);
  told.current = props.onPending;
  useEffect(() => {
    told.current?.(pendingEdits);
  }, [pendingEdits]);
  useEffect(
    () => () => {
      told.current?.(NO_EDITS);
    },
    [],
  );

  if (phase.kind === 'loading') {
    return h('section', { className: 'panel assistant', role: 'status' }, m.loading);
  }
  const closeButton = h('button', { type: 'button', onClick: props.onClose }, m.close);
  if (phase.kind === 'unreachable') {
    return h(
      'section',
      { className: 'panel assistant', role: 'alert' },
      h('p', null, m.unreachable),
      closeButton,
    );
  }
  if (phase.kind === 'off') {
    return h(
      'section',
      { className: 'panel assistant', 'aria-labelledby': 'assistant-title' },
      h('h3', { id: 'assistant-title' }, m.offTitle),
      h('p', null, m.offBody),
      problemList(phase.problems),
      h(Unavailable, { models: phase.unavailable }),
      closeButton,
    );
  }

  const chosenDetected = phase.detected.find((d) => d.id === profile);
  const written = phase.profiles.find((p) => p.name === profile);
  const named = model.trim();
  // The server's sentence does not know a model that is typed here, so the model is named after it.
  const chosenProfile =
    chosenDetected === undefined
      ? written
      : {
          name: chosenDetected.label,
          where: `${chosenDetected.where} (${m.modelUsed(named || chosenDetected.model, chosenDetected.needsModel)})`,
        };
  const needsModel = chosenDetected?.needsModel === true && named === '';
  // The destination is the server's sentence, and an included pack is named even while its size is unknown (AC-14).
  const disclosureText =
    chosenProfile === undefined
      ? m.chooseProfileFirst
      : m.disclosure(
          chosenProfile.name,
          chosenProfile.where,
          includePack ? (pack?.chars ?? 'unknown') : 'none',
          documents.map((d) => ('name' in d ? d.name : d.path)),
        );
  const contextRequest = { includePack, documents, confirmed };

  const disclosureBlock = h(
    'div',
    { className: 'assistant-disclosure', role: 'group', 'aria-labelledby': 'assistant-disclosure-title' },
    h('h4', { id: 'assistant-disclosure-title' }, m.disclosureTitle),
    h('p', null, disclosureText),
    h(
      'label',
      null,
      h('input', {
        type: 'checkbox',
        checked: confirmed,
        disabled: chosenProfile === undefined,
        onChange: (event: { readonly target: { readonly checked: boolean } }) =>
          setConfirmed(event.target.checked),
      }),
      ` ${m.confirm}`,
    ),
  );

  const contextBlock = h(
    'div',
    { className: 'assistant-context' },
    h(
      'label',
      null,
      h('input', {
        type: 'checkbox',
        checked: includePack,
        onChange: (event: { readonly target: { readonly checked: boolean } }) => {
          setIncludePack(event.target.checked);
          changed();
        },
      }),
      ` ${m.includePack}`,
    ),
    h(
      'button',
      { type: 'button', 'aria-expanded': showPack, onClick: () => setShowPack((v) => !v) },
      showPack ? m.packHide : m.packView,
    ),
    showPack
      ? pack === undefined
        ? h('p', { role: 'status' }, m.packLoading)
        : h(
            'div',
            null,
            h('p', { className: 'small' }, m.packSummary(pack.chars, pack.parts, pack.omitted)),
            h('pre', { className: 'assistant-pack', tabIndex: 0 }, pack.text),
          )
      : null,
    h('h4', null, m.documentsTitle),
    documents.length === 0
      ? h('p', { className: 'muted small' }, m.documentsNone)
      : h(
          'ul',
          null,
          ...documents.map((d, i) => {
            const name = 'name' in d ? d.name : d.path;
            return h(
              'li',
              { key: `${name}:${i}` },
              name,
              ' ',
              h(
                'button',
                {
                  type: 'button',
                  'aria-label': m.documentRemove(name),
                  onClick: () => {
                    setDocuments((all) => all.filter((_, at) => at !== i));
                    changed();
                  },
                },
                m.documentRemove(name),
              ),
            );
          }),
        ),
    h('label', { htmlFor: 'assistant-doc-name' }, m.documentName),
    h('input', {
      id: 'assistant-doc-name',
      type: 'text',
      value: docName,
      onChange: (event: { readonly target: { readonly value: string } }) => setDocName(event.target.value),
    }),
    h('label', { htmlFor: 'assistant-doc-text' }, m.documentText),
    h('textarea', {
      id: 'assistant-doc-text',
      rows: 3,
      value: docText,
      onChange: (event: { readonly target: { readonly value: string } }) => setDocText(event.target.value),
    }),
    h(
      'button',
      {
        type: 'button',
        disabled: docName.trim() === '' || docText.trim() === '',
        onClick: () => {
          setDocuments((all) => [...all, { name: docName.trim(), text: docText }]);
          setDocName('');
          setDocText('');
          changed();
        },
      },
      m.documentAddText,
    ),
    h('label', { htmlFor: 'assistant-doc-path' }, m.documentPath),
    h('input', {
      id: 'assistant-doc-path',
      type: 'text',
      value: docPath,
      onChange: (event: { readonly target: { readonly value: string } }) => setDocPath(event.target.value),
    }),
    h(
      'button',
      {
        type: 'button',
        disabled: docPath.trim() === '',
        onClick: () => {
          setDocuments((all) => [...all, { path: docPath.trim() }]);
          setDocPath('');
          changed();
        },
      },
      m.documentAddPath,
    ),
  );

  const header = h(
    'div',
    { className: 'toolbar' },
    h('h3', { id: 'assistant-title' }, m.title),
    closeButton,
    session === undefined
      ? null
      : h(
          'button',
          {
            type: 'button',
            onClick: () => {
              void api.forget(session.id).catch(() => undefined);
              setSession(undefined);
              setEntries([]);
              setConfirmed(false);
              setContextChanged(false);
            },
          },
          m.forget,
        ),
  );

  if (session === undefined) {
    return h(
      'section',
      { className: 'panel assistant', 'aria-labelledby': 'assistant-title' },
      header,
      h('label', { htmlFor: 'assistant-profile' }, m.profileLabel),
      h(
        'select',
        {
          id: 'assistant-profile',
          value: profile,
          onChange: (event: { readonly target: { readonly value: string } }) => {
            setProfile(event.target.value);
            setModel('');
            setConfirmed(false);
          },
        },
        h('option', { key: '', value: '' }, m.profileChoose),
        phase.profiles.length === 0
          ? null
          : h(
              'optgroup',
              { key: 'file', label: m.fromFile },
              ...phase.profiles.map((p) =>
                h(
                  'option',
                  { key: p.name, value: p.name },
                  `${p.name}: ${m.profileKind(p.kind, p.runner, p.model)}`,
                ),
              ),
            ),
        phase.detected.length === 0
          ? null
          : h(
              'optgroup',
              { key: 'found', label: m.found },
              ...phase.detected.map((d) => h('option', { key: d.id, value: d.id }, d.label)),
            ),
      ),
      chosenDetected === undefined
        ? null
        : h(
            'div',
            { className: 'assistant-fields' },
            h(
              'label',
              { htmlFor: 'assistant-model' },
              chosenDetected.needsModel ? m.modelNeeded : m.modelOptional,
            ),
            h('input', {
              id: 'assistant-model',
              type: 'text',
              maxLength: 128,
              spellCheck: false,
              value: model,
              placeholder: chosenDetected.model ?? '',
              disabled: busy,
              onChange: (event: { readonly target: { readonly value: string } }) => {
                setModel(event.target.value);
                setConfirmed(false);
              },
            }),
          ),
      problemList(phase.problems),
      h(Unavailable, { models: phase.unavailable }),
      h('fieldset', { className: 'assistant-fields', disabled: busy }, contextBlock, disclosureBlock),
      error === undefined ? null : h('p', { role: 'alert', className: 'save-status fail' }, error),
      h(
        'button',
        {
          type: 'button',
          className: 'primary',
          disabled: busy || !confirmed || profile === '' || needsModel,
          onClick: () => {
            void run(
              () =>
                api.start({
                  profile,
                  includePack,
                  documents,
                  confirmed: true,
                  ...(chosenDetected === undefined || named === '' ? {} : { model: named }),
                }),
              (started) => {
                applied.current = { includePack, documents };
                setSession({ id: started.sessionId, disclosure: started.disclosure });
              },
            );
          },
        },
        busy ? m.starting : m.start,
      ),
      confirmed ? null : h('p', { className: 'muted small' }, m.needsConfirm),
    );
  }

  const lastProposal = [...entries].reverse().find((e) => e.kind === 'turn');
  const send = (): void => {
    const sent = message.trim();
    if (sent === '' || session === undefined || contextChanged) return;
    note({ kind: 'you', text: sent });
    setMessage('');
    void run(
      (signal) => api.message(session.id, { message: sent, text }, signal),
      (turn) => onTurn(turn, text),
    );
  };
  const answer = (value: string): void => {
    const q = lastProposal?.turn.reply.kind === 'question' ? lastProposal.turn.reply.question : undefined;
    // The session still holds the old context until the change is applied, so nothing may be sent to it (AC-09).
    if (q === undefined || session === undefined || contextChanged) return;
    note({ kind: 'you', text: value });
    void run(
      (signal) => api.answer(session.id, { questionId: q.id, answer: value, text }, signal),
      (turn) => onTurn(turn, text),
    );
  };
  const accept = (indexes: readonly number[], highImpact: readonly number[]): void => {
    if (session === undefined) return;
    void run(
      () =>
        api.accept(session.id, {
          proposalId: lastProposal?.turn.proposalId ?? '',
          text,
          indexes,
          acceptedHighImpact: highImpact,
        }),
      async (accepted: AssistantAcceptResponse) => {
        if (!(await props.onApply(accepted.edits, text))) {
          setError(m.notApplied);
          return;
        }
        setEntries((all) =>
          all.map((e) =>
            e === lastProposal ? { kind: 'note', text: m.accepted(accepted.counts.accepted) } : e,
          ),
        );
        const left = accepted.counts.proposed - accepted.counts.accepted;
        if (left > 0) note({ kind: 'note', text: m.leftOut(left) });
      },
    );
  };

  const renderTurn = (entry: Entry & { readonly kind: 'turn' }, latest: boolean): ReactElement => {
    const { reply } = entry.turn;
    const usage = h(
      'p',
      { className: 'muted small' },
      m.usage(entry.turn.usage.tokens, entry.turn.usage.costUsd),
    );
    if (reply.kind === 'explanation') {
      return h(
        'div',
        null,
        h('b', null, `${m.explanation}:`),
        h('p', { className: 'assistant-text' }, reply.text),
        usage,
      );
    }
    if (reply.kind === 'refusal') {
      return h('div', null, h('p', { role: 'status' }, m.refusal(reply.reason)), usage);
    }
    if (!latest) {
      return h(
        'div',
        { className: 'muted small' },
        reply.kind === 'question' ? reply.question.title : reply.summary,
        usage,
      );
    }
    if (reply.kind === 'question') {
      const waiting = busy || contextChanged;
      return h(
        'div',
        null,
        h(Question, { question: reply.question, busy: waiting, onAnswer: answer }),
        usage,
      );
    }
    return h(
      'div',
      null,
      h(Proposal, {
        turn: entry.turn,
        reply,
        draft: entry.draft,
        current: text,
        client,
        busy,
        onAccept: accept,
        onDiscard: () => {
          setEntries((all) => all.map((e) => (e === entry ? { kind: 'note', text: m.discarded } : e)));
        },
      }),
      usage,
    );
  };

  return h(
    'section',
    { className: 'panel assistant', 'aria-labelledby': 'assistant-title' },
    header,
    contextChanged || editingContext
      ? h(
          'div',
          contextChanged ? { role: 'alert' } : null,
          contextChanged ? h('p', null, m.changedContext) : null,
          h('fieldset', { className: 'assistant-fields', disabled: busy }, contextBlock, disclosureBlock),
          h(
            'button',
            {
              type: 'button',
              disabled: busy || !confirmed,
              onClick: () => {
                void run(
                  () => api.setContext(session.id, contextRequest),
                  (updated) => {
                    setSession({ id: session.id, disclosure: updated.disclosure });
                    applied.current = { includePack, documents };
                    setContextChanged(false);
                    setEditingContext(false);
                  },
                );
              },
            },
            m.applyContext,
          ),
          h(
            'button',
            {
              type: 'button',
              onClick: () => {
                setIncludePack(applied.current.includePack);
                setDocuments(applied.current.documents);
                setEditingContext(false);
                setContextChanged(false);
              },
            },
            m.keepContext,
          ),
        )
      : h('button', { type: 'button', onClick: () => setEditingContext(true) }, m.changeContext),
    h(
      'div',
      { className: 'assistant-log', role: 'log', 'aria-live': 'polite' },
      ...entries.map((entry, i) =>
        h(
          'div',
          {
            key: i,
            className: `assistant-entry ${entry.kind}`,
            ...(i === entries.length - 1 ? { ref: newest } : {}),
          },
          entry.kind === 'you'
            ? h('p', null, h('b', null, `${m.you}: `), entry.text)
            : entry.kind === 'note'
              ? h('p', { className: 'muted' }, entry.text)
              : renderTurn(entry, entry === lastProposal),
        ),
      ),
    ),
    busy ? h(Working) : null,
    error === undefined ? null : h('p', { role: 'alert', className: 'save-status fail' }, error),
    h('label', { htmlFor: 'assistant-message' }, props.goal === true ? m.goalLabel : m.messageLabel),
    h('textarea', {
      id: 'assistant-message',
      rows: 3,
      value: message,
      disabled: contextChanged,
      onChange: (event: { readonly target: { readonly value: string } }) => setMessage(event.target.value),
      onKeyDown: (event: {
        readonly key: string;
        readonly ctrlKey: boolean;
        readonly metaKey: boolean;
        preventDefault(): void;
      }) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          if (!busy) send();
        }
      },
    }),
    h(
      'div',
      { className: 'dialog-actions' },
      h(
        'button',
        {
          type: 'button',
          className: 'primary',
          disabled: busy || contextChanged || message.trim() === '',
          onClick: send,
        },
        busy ? m.sending : m.send,
      ),
      busy
        ? h(
            'button',
            {
              type: 'button',
              onClick: () => void (abort.current?.abort(), api.cancel(session.id).catch(() => undefined)),
            },
            m.cancel,
          )
        : null,
    ),
  );
}
