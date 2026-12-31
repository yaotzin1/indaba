import type {
  FullAccessStep,
  InputProblemView,
  ReadinessItemView,
  ReadinessResponse,
  RunSummaryOfUse,
  WorkflowListResponse,
  WorkflowSummary,
} from '@indaba/core';
import {
  createElement as h,
  type KeyboardEvent,
  type ReactElement,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { ApiFailure, type Client, type Failure } from '../client.js';
import { type Clock, formatRunCost, formatWhen } from '../format.js';
import { messages } from '../messages.js';
import { runLook } from '../status.js';
import { InputsForm, inputValues, type RawInputs } from './InputsForm.js';

/** How often a start is asked about while it has no trace yet. The page's stream retry, not a measurement. */
export const START_POLL_MS = 500;

export interface RunPanelProps {
  readonly client: Client;
  /** Closes the panel; focus goes back to the button that opened it. */
  readonly onClose: () => void;
  /** A run has its trace: open its Run screen. */
  readonly onOpenRun: (runId: string) => void;
  readonly onFatal: (failure: Failure) => void;
  /** Whether the person was already told, this session, that closing indaba ui stops the runs (AC-11). */
  readonly noticeSeen: boolean;
  readonly onNoticeSeen: () => void;
  readonly pollMs?: number;
  /** Opens a workflow's source view; without it the list offers no Edit (the server does not open files). */
  readonly onEdit?: (workflowId: string) => void;
  /**
   * Starts this workflow as soon as the panel opens, as if its Run were pressed: for the Run button of the source view,
   * which is that press.
   */
  readonly startWith?: WorkflowSummary;
  /** How times are shown: the page's clock. Without it a last run shows its date. */
  readonly clock?: Clock;
}

type View =
  | { readonly name: 'list' }
  | {
      readonly name: 'inputs';
      readonly workflow: WorkflowSummary;
      readonly values: RawInputs;
      readonly problems: readonly InputProblemView[];
    }
  | { readonly name: 'checking'; readonly workflow: WorkflowSummary; readonly confirmed: readonly string[] }
  | {
      readonly name: 'readiness';
      readonly workflow: WorkflowSummary;
      readonly report: ReadinessResponse;
      readonly confirmed: readonly string[];
    }
  | {
      readonly name: 'confirm';
      readonly workflow: WorkflowSummary;
      readonly contentHash: string;
      readonly use: RunSummaryOfUse;
      readonly confirmed: readonly string[];
    }
  | {
      readonly name: 'full_access';
      readonly workflow: WorkflowSummary;
      readonly contentHash: string;
      readonly steps: readonly FullAccessStep[];
      readonly confirmed: readonly string[];
    }
  | {
      readonly name: 'starting';
      readonly workflow: WorkflowSummary;
      readonly startId: string;
      readonly confirmed: readonly string[];
    }
  | {
      readonly name: 'failed';
      readonly workflow: WorkflowSummary;
      readonly reason: string;
      readonly confirmed: readonly string[];
    }
  | {
      readonly name: 'refused';
      readonly workflow: WorkflowSummary;
      readonly code: string;
      readonly problems: readonly string[];
    };

/** An item the person could still look at: everything but ready and confirmed (the same rule as the terminal). */
const isOpen = (item: ReadinessItemView): boolean => item.state !== 'ready' && item.state !== 'confirmed';

function readinessWord(item: ReadinessItemView): string {
  if (item.state === 'missing') {
    return item.critical ? messages.actions.readinessCritical : messages.actions.readinessMissing;
  }
  return item.state === 'needs-confirmation'
    ? messages.actions.readinessNeedsYou
    : messages.actions.readinessUnsure;
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function refusalOf(code: string): { readonly message: string; readonly next: string } {
  return messages.actions.refusals[code] ?? messages.actions.refusals.other ?? { message: '', next: '' };
}

/** The steps whose agent has full access, in the plain words of AC-04; nothing when there are none. */
function fullAccessSection(steps: readonly FullAccessStep[]): ReactElement | null {
  if (steps.length === 0) {
    return null;
  }
  return h(
    'section',
    { className: 'use warn', role: 'alert' },
    h('h4', null, messages.actions.fullHeading),
    h('p', null, messages.actions.fullLead),
    h(
      'ul',
      null,
      ...steps.map((step, i) =>
        h(
          'li',
          { key: i },
          h('code', null, messages.actions.fullStep(step.stepId, step.runners)),
          `: ${messages.actions.fullSentence}`,
        ),
      ),
    ),
  );
}

function List(props: {
  readonly title: string;
  readonly items: readonly string[];
  readonly empty?: string;
  readonly code?: boolean;
}): ReactElement | null {
  if (props.items.length === 0 && props.empty === undefined) {
    return null;
  }
  return h(
    'section',
    { className: 'use' },
    h('h4', null, props.title),
    props.items.length === 0
      ? h('p', { className: 'muted' }, props.empty)
      : h(
          'ul',
          null,
          ...props.items.map((item, i) =>
            // Commands are shown as text only, never as markup or a link (parent AC-16).
            h('li', { key: i }, props.code === true ? h('code', null, item) : item),
          ),
        ),
  );
}

/** The last run of a workflow as one line: its state, when it started and its cost (specs/workflow-registry, AC-15). */
function lastRunText(workflow: WorkflowSummary, clock: Clock | undefined): string {
  const run = workflow.lastRun;
  if (run === undefined) {
    return messages.actions.noRunYet;
  }
  const when = clock === undefined ? (run.startedAt?.slice(0, 10) ?? '–') : formatWhen(run.startedAt, clock);
  return messages.actions.lastRun(runLook(run.status).word, when, formatRunCost(run.cost));
}

function WorkflowItem(props: {
  readonly workflow: WorkflowSummary;
  readonly clock: Clock | undefined;
  readonly busy: boolean;
  readonly onRun: (workflow: WorkflowSummary) => void;
  readonly onEdit: ((workflowId: string) => void) | undefined;
}): ReactElement {
  const { workflow, busy, onRun, onEdit } = props;
  const problemsId = `problems-${workflow.id}`;
  return h(
    'li',
    { className: workflow.valid ? 'workflow' : 'workflow invalid' },
    h(
      'div',
      { className: 'workflow-text' },
      h('b', null, workflow.name),
      h('span', { className: 'muted' }, messages.actions.inProject(workflow.path, workflow.project)),
      (workflow.tags ?? []).length === 0 && workflow.hidden !== true
        ? null
        : h(
            'ul',
            { className: 'tags', 'aria-label': messages.actions.tagsLabel },
            ...(workflow.tags ?? []).map((tag) => h('li', { key: tag, className: 'tag' }, tag)),
            workflow.hidden === true
              ? h('li', { key: '\u0000hidden', className: 'tag hidden-mark' }, messages.actions.hiddenMark)
              : null,
          ),
      workflow.lastRun === undefined && workflow.tags === undefined
        ? null
        : h('span', { className: 'muted small' }, lastRunText(workflow, props.clock)),
      workflow.valid
        ? null
        : h(
            'div',
            { id: problemsId, className: 'workflow-problems' },
            h('span', null, messages.actions.invalid),
            h('ul', null, ...workflow.problems.map((problem, i) => h('li', { key: i }, problem))),
          ),
    ),
    h(
      'button',
      {
        type: 'button',
        className: workflow.valid ? 'primary' : undefined,
        disabled: !workflow.valid || busy,
        'aria-label': messages.actions.runLabel(workflow.name),
        'aria-describedby': workflow.valid ? undefined : problemsId,
        onClick: () => onRun(workflow),
      },
      messages.actions.run,
    ),
    // An invalid workflow can be edited too: that is where it gets fixed.
    onEdit === undefined
      ? null
      : h(
          'button',
          {
            type: 'button',
            'aria-label': messages.actions.editLabel(workflow.name),
            onClick: () => onEdit(workflow.id),
          },
          messages.actions.edit,
        ),
  );
}

/**
 * The Run a workflow panel (AC-13): a dialog with the workflows found, the confirmation of what a first run will use,
 * and the start until its run has a trace. Nothing starts until the person presses a button that names the workflow,
 * and a second press while a request is out sends nothing (AC-07).
 */
export function RunPanel(props: RunPanelProps): ReactElement {
  const { client, onClose, onOpenRun, onFatal, noticeSeen, onNoticeSeen } = props;
  const pollMs = props.pollMs ?? START_POLL_MS;
  const [listing, setListing] = useState<WorkflowListResponse | undefined>(undefined);
  const [view, setView] = useState<View>({ name: 'list' });
  const [busy, setBusy] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const dialog = useRef<HTMLDivElement | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const fail = useCallback(
    (error: unknown) => {
      if (mounted.current && error instanceof ApiFailure) {
        onFatal(error.failure);
      }
    },
    [onFatal],
  );

  const load = useCallback(() => {
    setListing(undefined);
    client.workflows().then((list) => {
      if (mounted.current) {
        setListing(list ?? { workflows: [], truncated: false });
      }
    }, fail);
  }, [client, fail]);

  useEffect(load, [load]);

  // The list is asked for again when the window gains focus, so a file written meanwhile shows; the server scans at most
  // once every 30 seconds (specs/workflow-registry, AC-14). The old list stays until the new one arrives.
  useEffect(() => {
    if (view.name !== 'list') {
      return;
    }
    const refresh = (): void => {
      client.workflows().then((list) => {
        if (mounted.current && list !== undefined) {
          setListing(list);
        }
      }, fail);
    };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [client, fail, view.name]);

  // Focus moves into the dialog when it opens and whenever its view changes, to the view's heading.
  useEffect(() => {
    const heading = dialog.current?.querySelector<HTMLElement>(`[data-autofocus="${view.name}"]`);
    heading?.focus();
  }, [view.name]);

  // A start is asked about until its run has a trace or it has failed (AC-08, AC-15).
  useEffect(() => {
    if (view.name !== 'starting') {
      return;
    }
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = (): void => {
      client.startStatus(view.startId).then(
        (status) => {
          if (!current || !mounted.current) {
            return;
          }
          if (status.state === 'running' && status.runId !== undefined) {
            onOpenRun(status.runId);
            return;
          }
          if (status.state === 'failed') {
            setView({
              name: 'failed',
              workflow: view.workflow,
              reason: status.failure ?? '',
              confirmed: view.confirmed,
            });
            return;
          }
          timer = setTimeout(ask, pollMs);
        },
        (error: unknown) => {
          if (current) {
            fail(error);
          }
        },
      );
    };
    ask();
    return () => {
      current = false;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    };
  }, [view, client, pollMs, onOpenRun, fail]);

  /** Which look at the report is the one the person is waiting for; a late answer to an older one is dropped. */
  const lookToken = useRef(0);

  /** The answers of the start under way; they go with it and are dropped with it (specs/tui-run-inputs, AC-06). */
  const answers = useRef<RawInputs>({});
  /** What the person has confirmed for this start, so that a form shown again does not ask for it twice. */
  const agreed = useRef<readonly string[]>([]);

  /**
   * Shows a refused value beside its field. The list is read again first, so the fields are those of the file as it is
   * now: its choices or types may have changed since the form was drawn. A reply that comes after the person has moved
   * on is dropped.
   */
  const askAgain = (workflow: WorkflowSummary, problems: readonly InputProblemView[]): void => {
    const token = lookToken.current;
    setBusy(true);
    client.workflows().then((list) => {
      if (!mounted.current) {
        return;
      }
      setBusy(false);
      if (lookToken.current !== token) {
        return;
      }
      if (list !== undefined) {
        setListing(list);
      }
      const now = list?.workflows.find((w) => w.id === workflow.id) ?? workflow;
      setView(
        (now.inputs ?? []).length > 0
          ? { name: 'inputs', workflow: now, values: answers.current, problems }
          : {
              name: 'refused',
              workflow: now,
              code: 'inputs_invalid',
              problems: problems.map((p) => p.message),
            },
      );
    }, fail);
  };

  const start = (
    workflow: WorkflowSummary,
    confirmedHash?: string,
    fullAccessConfirmedHash?: string,
    confirmed: readonly string[] = [],
  ): void => {
    if (busy) {
      return;
    }
    lookToken.current += 1;
    setBusy(true);
    const inputs = inputValues(workflow.inputs ?? [], answers.current);
    client.startRun(workflow.id, confirmedHash, fullAccessConfirmedHash, confirmed, inputs).then(
      (answer) => {
        if (!mounted.current) {
          return;
        }
        setBusy(false);
        if (answer.kind === 'confirm') {
          setView({
            name: 'confirm',
            workflow,
            contentHash: answer.contentHash,
            use: answer.use,
            confirmed,
          });
          return;
        }
        if (answer.kind === 'full_access') {
          setView({
            name: 'full_access',
            workflow,
            contentHash: answer.contentHash,
            steps: answer.steps,
            confirmed,
          });
          return;
        }
        if (answer.kind === 'inputs_invalid') {
          askAgain(workflow, answer.problems);
          return;
        }
        if (answer.kind === 'refused') {
          setView({ name: 'refused', workflow, code: answer.code, problems: answer.problems });
          return;
        }
        onNoticeSeen();
        setView({ name: 'starting', workflow, startId: answer.startId, confirmed });
      },
      (error: unknown) => {
        if (mounted.current) {
          setBusy(false);
        }
        fail(error);
      },
    );
  };

  /**
   * Looks at what the workflow needs, then starts when nothing is open (the first look only) or shows the report. The
   * report never blocks: Start is there while the look is out, and again beside the report (AC-15).
   */
  const check = (workflow: WorkflowSummary, confirmed: readonly string[] = []): void => {
    if (busy) {
      return;
    }
    lookToken.current += 1;
    const mine = lookToken.current;
    agreed.current = confirmed;
    setView({ name: 'checking', workflow, confirmed });
    client.readiness(workflow.id, confirmed).then(
      (report) => {
        if (!mounted.current || lookToken.current !== mine) {
          return;
        }
        if (report === undefined || (confirmed.length === 0 && !report.items.some(isOpen))) {
          start(workflow, undefined, undefined, confirmed);
          return;
        }
        setView({ name: 'readiness', workflow, report, confirmed });
      },
      (error: unknown) => {
        if (mounted.current && lookToken.current === mine) {
          fail(error);
        }
      },
    );
  };

  /** The first step of a start: the inputs when the workflow declares some, then what it needs (C-02). */
  const begin = (workflow: WorkflowSummary): void => {
    answers.current = {};
    agreed.current = [];
    if ((workflow.inputs ?? []).length === 0) {
      check(workflow);
      return;
    }
    lookToken.current += 1;
    setView({ name: 'inputs', workflow, values: {}, problems: [] });
  };

  // The source view's Run is the press that names the workflow; it happens once, when the panel opens.
  const started = useRef(false);
  const startWith = props.startWith;
  // No dependency list: `start` is a new function each render, and the ref makes this happen once.
  useEffect(() => {
    if (startWith !== undefined && !started.current) {
      started.current = true;
      // The other screens know a workflow without what it asks for, so the list of runs is read for that first.
      const token = lookToken.current;
      client.workflows().then((list) => {
        if (mounted.current && lookToken.current === token) {
          begin(list?.workflows.find((w) => w.id === startWith.id) ?? startWith);
        }
      }, fail);
    }
  });

  const backToList = (): void => {
    lookToken.current += 1;
    answers.current = {};
    agreed.current = [];
    setView({ name: 'list' });
    load();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || dialog.current === null) {
      return;
    }
    // Focus stays in the dialog: Tab from the last control goes to the first, Shift+Tab from the first to the last.
    const items = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items[items.length - 1];
    if (first === undefined || last === undefined) {
      return;
    }
    const active = dialog.current.ownerDocument.activeElement;
    if (event.shiftKey && (active === first || !dialog.current.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const changeAnswers = (workflow: WorkflowSummary): ReactElement | null =>
    (workflow.inputs ?? []).length === 0
      ? null
      : h(
          'button',
          {
            type: 'button',
            disabled: busy,
            onClick: () => setView({ name: 'inputs', workflow, values: answers.current, problems: [] }),
          },
          messages.actions.inputsChange,
        );

  let body: ReactElement;
  if (view.name === 'inputs') {
    const { workflow } = view;
    body = h(InputsForm, {
      title: messages.actions.inputsTitle(workflow.name),
      inputs: workflow.inputs ?? [],
      values: view.values,
      problems: view.problems,
      onChange: (name, value) => {
        answers.current = { ...answers.current, [name]: value };
        setView({ ...view, values: answers.current });
      },
      onSubmit: () => check(workflow, agreed.current),
      onBack: backToList,
    });
  } else if (view.name === 'confirm') {
    const { workflow, use, contentHash } = view;
    body = h(
      'div',
      null,
      h('h3', { tabIndex: -1, 'data-autofocus': 'confirm' }, messages.actions.confirmTitle(workflow.name)),
      h('p', null, messages.actions.confirmLead),
      h(List, { title: messages.actions.runners, items: use.runners }),
      h(List, {
        title: messages.actions.commands,
        items: use.commands,
        empty: messages.actions.noCommands,
        code: true,
      }),
      h(List, { title: messages.actions.permissions, items: use.permissions }),
      use.needsPerson.length === 0
        ? null
        : h(
            'section',
            { className: 'use warn' },
            h('h4', null, messages.actions.needsPerson),
            h(
              'ul',
              null,
              ...use.needsPerson.map((stepId, i) => h('li', { key: i }, h('code', null, stepId))),
            ),
            h('p', null, messages.actions.needsPersonNote),
          ),
      fullAccessSection(use.fullAccessSteps),
      h('p', { className: 'note' }, messages.actions.limit),
      h(
        'div',
        { className: 'dialog-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'primary',
            disabled: busy,
            // What was listed above, full access included, is what the person confirms (AC-05).
            onClick: () =>
              start(
                workflow,
                contentHash,
                use.fullAccessSteps.length > 0 ? contentHash : undefined,
                view.confirmed,
              ),
          },
          messages.actions.confirmRun,
        ),
        h('button', { type: 'button', onClick: backToList, disabled: busy }, messages.actions.back),
      ),
    );
  } else if (view.name === 'full_access') {
    const { workflow, steps, contentHash } = view;
    body = h(
      'div',
      null,
      h('h3', { tabIndex: -1, 'data-autofocus': 'full_access' }, messages.actions.fullTitle(workflow.name)),
      fullAccessSection(steps),
      h(
        'div',
        { className: 'dialog-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'primary',
            disabled: busy,
            onClick: () => start(workflow, undefined, contentHash, view.confirmed),
          },
          messages.actions.fullRun,
        ),
        h('button', { type: 'button', onClick: backToList, disabled: busy }, messages.actions.back),
      ),
    );
  } else if (view.name === 'checking') {
    const { workflow, confirmed } = view;
    body = h(
      'div',
      { role: 'status' },
      h('h3', { tabIndex: -1, 'data-autofocus': 'checking' }, messages.actions.checkingTitle(workflow.name)),
      h('p', { className: 'muted' }, messages.actions.checkingNote),
      h(
        'div',
        { className: 'dialog-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'primary',
            disabled: busy,
            onClick: () => start(workflow, undefined, undefined, confirmed),
          },
          messages.actions.readinessStart,
        ),
        h('button', { type: 'button', onClick: backToList, disabled: busy }, messages.actions.back),
      ),
    );
  } else if (view.name === 'readiness') {
    const { workflow, report, confirmed } = view;
    const items = report.items.filter(isOpen);
    const ready = report.items.length - items.length;
    body = h(
      'div',
      null,
      h(
        'h3',
        { tabIndex: -1, 'data-autofocus': 'readiness' },
        messages.actions.readinessTitle(workflow.name),
      ),
      h('p', null, messages.actions.readinessLead),
      h('p', { className: 'muted' }, messages.actions.readinessCount(ready, items.length)),
      items.length === 0
        ? h('p', { role: 'status' }, messages.actions.readinessNothing)
        : h(
            'ul',
            { className: 'needs', 'aria-label': messages.actions.readinessListLabel },
            ...items.map((item) =>
              h(
                'li',
                {
                  key: item.id,
                  className: `need ${item.state === 'missing' && item.critical ? 'bad' : 'warn'}`,
                },
                h('b', null, readinessWord(item)),
                `: ${item.message}`,
                item.how === undefined || item.how === ''
                  ? null
                  : h('div', { className: 'how' }, `${messages.actions.readinessHow}${item.how}`),
                item.state === 'needs-confirmation'
                  ? h(
                      'button',
                      {
                        type: 'button',
                        disabled: busy,
                        'aria-label': messages.actions.readinessConfirmLabel(item.message),
                        onClick: () =>
                          check(workflow, confirmed.includes(item.id) ? confirmed : [...confirmed, item.id]),
                      },
                      messages.actions.readinessConfirm,
                    )
                  : null,
              ),
            ),
          ),
      items.some((item) => item.state === 'needs-confirmation')
        ? h('p', { className: 'note' }, messages.actions.readinessConfirmNote)
        : null,
      h(
        'div',
        { className: 'dialog-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'primary',
            disabled: busy,
            onClick: () => start(workflow, undefined, undefined, confirmed),
          },
          items.length === 0 ? messages.actions.readinessStart : messages.actions.readinessStartAnyway,
        ),
        h('button', { type: 'button', onClick: backToList, disabled: busy }, messages.actions.back),
      ),
    );
  } else if (view.name === 'starting') {
    body = h(
      'div',
      { role: 'status' },
      h('h3', { tabIndex: -1, 'data-autofocus': 'starting' }, messages.actions.starting(view.workflow.name)),
      h('p', { className: 'muted' }, messages.actions.startingNote),
    );
  } else if (view.name === 'failed') {
    const { workflow, reason } = view;
    body = h(
      'div',
      { role: 'alert' },
      h('h3', { tabIndex: -1, 'data-autofocus': 'failed' }, messages.actions.failedTitle),
      reason === ''
        ? null
        : h('p', { className: 'start-reason' }, h('code', null, messages.actions.failedReason(reason))),
      h(
        'div',
        { className: 'dialog-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'primary',
            onClick: () => start(workflow, undefined, undefined, view.confirmed),
          },
          messages.actions.tryAgain,
        ),
        changeAnswers(workflow),
        // a late reply to the next try would take the person back from wherever they went
        h('button', { type: 'button', onClick: backToList, disabled: busy }, messages.actions.back),
      ),
    );
  } else if (view.name === 'refused') {
    const refusal = refusalOf(view.code);
    body = h(
      'div',
      { role: 'alert' },
      h('h3', { tabIndex: -1, 'data-autofocus': 'refused' }, refusal.message),
      view.problems.length === 0
        ? null
        : h(
            'section',
            { className: 'use' },
            h('h4', null, messages.actions.problemsTitle),
            h('ul', null, ...view.problems.map((problem, i) => h('li', { key: i }, problem))),
          ),
      h('p', null, h('b', null, refusal.next)),
      h(
        'div',
        { className: 'dialog-actions' },
        // what was typed is not lost to a refusal that had nothing to do with it
        changeAnswers(view.workflow),
        h('button', { type: 'button', onClick: backToList }, messages.actions.back),
      ),
    );
  } else {
    const hiddenCount = listing?.workflows.filter((w) => w.hidden === true).length ?? 0;
    body = h(
      'div',
      null,
      h('p', { tabIndex: -1, 'data-autofocus': 'list', className: 'muted' }, messages.actions.lead),
      noticeSeen ? null : h('p', { className: 'note' }, messages.actions.notice),
      listing === undefined
        ? h('p', { role: 'status' }, messages.actions.loading)
        : listing.workflows.length === 0
          ? h('p', null, messages.actions.none)
          : h(
              'ul',
              { className: 'workflows', 'aria-label': messages.actions.listLabel },
              ...listing.workflows
                .filter((workflow) => showHidden || workflow.hidden !== true)
                .map((workflow) =>
                  h(WorkflowItem, {
                    key: workflow.id,
                    workflow,
                    clock: props.clock,
                    busy,
                    onRun: begin,
                    onEdit: props.onEdit,
                  }),
                ),
            ),
      hiddenCount === 0
        ? null
        : h(
            'button',
            {
              type: 'button',
              className: 'quiet',
              'aria-pressed': showHidden,
              onClick: () => setShowHidden((shown) => !shown),
            },
            messages.actions.showHidden(hiddenCount),
          ),
      listing?.truncated === true ? h('p', { className: 'note' }, messages.actions.truncated) : null,
    );
  }

  return h(
    'div',
    { className: 'dialog-backdrop' },
    h(
      'div',
      {
        ref: dialog,
        className: 'dialog',
        role: 'dialog',
        'aria-modal': true,
        'aria-labelledby': 'run-panel-title',
        onKeyDown,
      },
      h(
        'div',
        { className: 'dialog-head' },
        h('h2', { id: 'run-panel-title' }, messages.actions.panelTitle),
        h('button', { type: 'button', className: 'link', onClick: onClose }, messages.actions.close),
      ),
      body,
    ),
  );
}
