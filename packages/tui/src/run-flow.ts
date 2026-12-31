import type {
  FullAccessStep,
  ReadinessItemView,
  ReadinessRequest,
  ReadinessResponse,
  RunSummaryOfUse,
  StartRunRequest,
  StartRunResponse,
  StartStatusResponse,
  StopRunResponse,
  WorkflowInputView,
  WorkflowListResponse,
  WorkflowSummary,
} from '@indaba/engine';
import { type FormKey, type FormState, initialForm, reduceForm } from './inputs-form.js';
import { cycle } from './text.js';
import type { KeyName } from './ui-state.js';
import { passes, valuesOf, WORKFLOW_STATES, type WorkflowStateFilter } from './workflow-filter.js';

/**
 * What the terminal application needs of the control that starts and stops runs (specs/tui-run-control). Declared here,
 * from wire types the engine re-exports, because `@indaba/tui` imports no CLI module; the command line satisfies it.
 */
export interface RunControlPort {
  list(): Promise<WorkflowListResponse>;
  start(request: StartRunRequest): Promise<StartRunResponse>;
  /** What a start would find missing on this machine (specs/run-readiness). Optional: without it a start has no report. */
  readiness?(request: ReadinessRequest): Promise<ReadinessResponse>;
  startStatus(startId: string): StartStatusResponse | undefined;
  stop(runId: string): StopRunResponse | undefined;
  isAlive(runId: string): boolean;
  /** Lets every live run carry on without this screen; stops none. Idempotent. */
  detach(): void;
  /** Stops every live run and waits for them. May reject. */
  stopAll(): Promise<void>;
}

export interface RunControlRefusal extends Error {
  readonly code: string;
  readonly detail?: Readonly<Record<string, unknown>>;
}

/**
 * A refusal of the control is an `Error` named `RunControlError` with a string `code`. It is recognised by its name and
 * shape, as the server does, because two copies of a package would defeat `instanceof` and the CLI is not imported here.
 */
export function isRunControlError(error: unknown): error is RunControlRefusal {
  return (
    error instanceof Error &&
    error.name === 'RunControlError' &&
    typeof (error as { code?: unknown }).code === 'string'
  );
}

/** The longest filter a person can type. */
export const MAX_FILTER = 40;
/** Polls of a start before it is called lost: 60 seconds at the component's 500 ms. */
export const MAX_START_POLLS = 120;
/** Polls of a stop before the screen stops waiting for it: 20 seconds at 500 ms. */
export const MAX_STOP_POLLS = 40;

/** One list of lines for each input a person answered; an input left out keeps its default. */
type Values = Readonly<Record<string, readonly string[]>>;

/**
 * What a start was asked for and what the person answered. It travels with the states of one start and goes with them
 * (specs/tui-run-inputs, AC-06).
 */
export interface Given {
  readonly fields: readonly WorkflowInputView[];
  readonly values: Values;
}

/** What the component must do once for a state: the state is pure, the doing is not. */
export type FlowEffect =
  | { readonly type: 'list' }
  | { readonly type: 'readiness'; readonly request: ReadinessRequest }
  | { readonly type: 'start'; readonly request: StartRunRequest }
  | { readonly type: 'poll'; readonly startId: string }
  | { readonly type: 'stop'; readonly runId: string }
  | { readonly type: 'pollStop'; readonly runId: string };

interface Base {
  /** Rises each time a new effect is asked for, so the component runs each exactly once. */
  readonly seq: number;
  readonly effect: FlowEffect | undefined;
}

export interface Picking extends Base {
  readonly kind: 'picking';
  readonly loading: boolean;
  readonly workflows: readonly WorkflowSummary[];
  readonly truncated: boolean;
  readonly error: string | undefined;
  readonly filter: string;
  /** Keys are typed into the filter. */
  readonly editing: boolean;
  readonly showHidden: boolean;
  readonly selected: number;
  readonly stateFilter: WorkflowStateFilter;
  readonly project: string | undefined;
  readonly tag: string | undefined;
  /** The name of a workflow to start as soon as the list is here (run again); the person has already said yes. */
  readonly want?: string | undefined;
  /** With `want`: the workflow of exactly this id, chosen in the list of workflows. */
  readonly wantId?: string | undefined;
  /** Why the person is here again, shown when the list arrives. */
  readonly note?: string | undefined;
}
/** The questions for the inputs a workflow declares, before anything else is asked (specs/tui-run-inputs, C-02). */
export interface Asking extends Base {
  readonly kind: 'inputs';
  readonly workflowId: string;
  readonly name: string;
  readonly confirmed: readonly string[];
  /** Every declared input, and the answers already accepted. */
  readonly given: Given;
  /** The questions being asked now: all of them, or only the ones a start refused. */
  readonly form: FormState;
}
/** The question before a finished run's workflow is started again. */
export interface Again extends Base {
  readonly kind: 'again';
  readonly name: string;
}
/** Asking what the run needs, before the person is shown anything (specs/run-readiness, AC-13). */
export interface Checking extends Base {
  readonly given?: Given | undefined;
  readonly kind: 'checking';
  readonly workflowId: string;
  readonly name: string;
  /** Ids the person confirmed for this run; they travel on the start and are never remembered. */
  readonly confirmed: readonly string[];
  /** Which open item the list had selected, restored after a confirmation asks again. */
  readonly selected: number;
}
/** What the run needs, with a start that is always available (AC-15). */
export interface Readiness extends Base {
  readonly given?: Given | undefined;
  readonly kind: 'readiness';
  readonly workflowId: string;
  readonly name: string;
  readonly report: ReadinessResponse;
  readonly confirmed: readonly string[];
  /** Index into the open items of the report. */
  readonly selected: number;
  /** The report could not be had; the start is still offered. */
  readonly error: string | undefined;
}
export interface Requesting extends Base {
  readonly given?: Given | undefined;
  readonly kind: 'requesting';
  readonly workflowId: string;
  readonly name: string;
  /** What was sent, to tell a changed file from a first answer. */
  readonly sent: StartRunRequest;
}
export interface Confirming extends Base {
  readonly given?: Given | undefined;
  readonly kind: 'confirming';
  readonly workflowId: string;
  readonly name: string;
  readonly hash: string;
  readonly use: RunSummaryOfUse;
  readonly confirmed: readonly string[];
  /** The file changed after an earlier confirmation, so this one is asked again. */
  readonly changed: boolean;
}
export interface FullAccess extends Base {
  readonly given?: Given | undefined;
  readonly kind: 'fullAccess';
  readonly workflowId: string;
  readonly name: string;
  readonly hash: string;
  readonly steps: readonly FullAccessStep[];
  readonly confirmed: readonly string[];
  readonly changed: boolean;
}
export interface Starting extends Base {
  readonly kind: 'starting';
  readonly startId: string;
  readonly name: string;
  readonly polls: number;
}
export interface Failed extends Base {
  readonly kind: 'failed';
  readonly message: string;
}
export interface StopConfirm extends Base {
  readonly kind: 'stopConfirm';
  readonly runId: string;
}
export interface Stopping extends Base {
  readonly kind: 'stopping';
  readonly runId: string;
  readonly polls: number;
}

export type FlowState =
  | Picking
  | Again
  | Asking
  | Checking
  | Readiness
  | Requesting
  | Confirming
  | FullAccess
  | Starting
  | Failed
  | StopConfirm
  | Stopping;

export type FlowEvent =
  | { readonly press: KeyName }
  | { readonly listed: WorkflowListResponse }
  | { readonly listFailed: string }
  | { readonly readiness: ReadinessResponse }
  | { readonly readinessFailed: string }
  | { readonly started: StartRunResponse }
  | { readonly refused: RunControlRefusal }
  | { readonly threw: string }
  | { readonly status: StartStatusResponse | undefined }
  | { readonly stopped: StopRunResponse | undefined }
  | { readonly stopThrew: string }
  | { readonly alive: boolean };

export interface FlowStep {
  /** The next state; undefined closes the flow and gives the screen back to Home. */
  readonly state: FlowState | undefined;
  /** A run the flow started and that is ready to be shown. */
  readonly opened?: string;
  /** One line for Home to show. */
  readonly notice?: string;
  /**
   * A start ended without the screen knowing whether a run exists (it was lost, or it did not appear in time). A child may
   * still be going, so leaving must ask about it as it asks about a run it knows.
   */
  readonly unsure?: true;
}

/** Text that came from the control or a file, safe for one line: no control character, and bounded. */
/** Characters that move or hide what is drawn: C0 and C1 controls (0x9b is a terminal's own CSI), and the bidi controls. */
function isControl(code: number): boolean {
  return (
    code < 0x20 ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0x61c ||
    code === 0x200e ||
    code === 0x200f ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

export function plain(text: string, limit = 200): string {
  let out = '';
  for (const char of text) {
    out += isControl(char.codePointAt(0) ?? 0) ? ' ' : char;
  }
  const flat = out.replace(/ {2,}/g, ' ').trim();
  return Array.from(flat).length > limit
    ? `${Array.from(flat)
        .slice(0, limit - 1)
        .join('')}…`
    : flat;
}

export function openPicker(): Picking {
  return {
    kind: 'picking',
    loading: true,
    workflows: [],
    truncated: false,
    error: undefined,
    filter: '',
    editing: false,
    showHidden: false,
    selected: 0,
    stateFilter: 'all',
    project: undefined,
    tag: undefined,
    seq: 1,
    effect: { type: 'list' },
  };
}

export function openAgain(name: string): Again {
  return { kind: 'again', name, seq: 0, effect: undefined };
}

/**
 * The start flow of one workflow already chosen. Its declarations are on the list of the run control, so the list is
 * asked for first, and the flow goes on with the workflow of that id as from the picker.
 */
export function openStart(workflowId: string, name: string): Picking {
  return { ...openPicker(), want: plain(name, 60), wantId: workflowId };
}

export function openStop(runId: string): StopConfirm {
  return { kind: 'stopConfirm', runId, seq: 0, effect: undefined };
}

/** The workflows the picker shows: hidden ones only when asked, and those that pass every filter and the search. */
export function visibleWorkflows(state: Picking): readonly WorkflowSummary[] {
  return state.workflows.filter((w) =>
    passes(
      {
        name: w.name,
        project: w.project,
        path: w.path,
        tags: w.tags ?? [],
        hidden: w.hidden === true,
        broken: !w.valid,
      },
      {
        state: state.stateFilter,
        project: state.project,
        tag: state.tag,
        search: state.filter,
        showHidden: state.showHidden,
      },
    ),
  );
}

const clampIndex = (value: number, count: number): number =>
  Math.min(Math.max(value, 0), Math.max(0, count - 1));

/** A state with a new effect to run. */
function doing<T extends FlowState>(
  previous: FlowState,
  next: Omit<T, 'seq' | 'effect'>,
  effect: FlowEffect,
): T {
  return { ...next, seq: previous.seq + 1, effect } as T;
}
/** A state with nothing to run. */
function resting<T extends FlowState>(previous: FlowState, next: Omit<T, 'seq' | 'effect'>): T {
  return { ...next, seq: previous.seq, effect: undefined } as T;
}

const REFUSALS: Readonly<Record<string, string>> = {
  too_many_runs: 'Too many runs are going already; wait for one to end',
  workflow_not_found: 'That workflow is no longer there',
  workflow_invalid: 'That workflow is not valid',
  not_saved: 'The confirmation could not be saved',
  start_failed: 'The run could not be started',
};

function refusalText(refusal: RunControlRefusal): string {
  const known = REFUSALS[refusal.code];
  const head = known ?? 'The run could not be started';
  const problems = refusal.detail?.problems;
  const list = Array.isArray(problems)
    ? problems
        .filter((p): p is string => typeof p === 'string')
        .slice(0, 3)
        .map((p) => plain(p, 120))
        .join('; ')
    : '';
  const why = known === undefined || refusal.code === 'too_many_runs' ? plain(refusal.message) : '';
  return [head, list, why].filter((part) => part !== '').join(': ');
}

function asUse(value: unknown): RunSummaryOfUse | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const v = value as Record<string, unknown>;
  const strings = (x: unknown): readonly string[] =>
    Array.isArray(x) ? x.filter((i): i is string => typeof i === 'string') : [];
  return {
    runners: strings(v.runners),
    commands: strings(v.commands),
    permissions: strings(v.permissions),
    needsPerson: strings(v.needsPerson),
    fullAccessSteps: asSteps(v.fullAccessSteps),
  };
}

function asSteps(value: unknown): readonly FullAccessStep[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((item): FullAccessStep[] => {
    if (typeof item !== 'object' || item === null) {
      return [];
    }
    const { stepId, runners } = item as { stepId?: unknown; runners?: unknown };
    return typeof stepId === 'string'
      ? [
          {
            stepId,
            runners: Array.isArray(runners) ? runners.filter((r): r is string => typeof r === 'string') : [],
          },
        ]
      : [];
  });
}

/** A start request carrying the confirmations and the answers, and no empty list or object. */
function startRequest(
  base: StartRunRequest,
  confirmed: readonly string[],
  given: Given | undefined,
): StartRunRequest {
  return {
    ...base,
    ...(confirmed.length === 0 ? {} : { confirmed }),
    ...(given === undefined || Object.keys(given.values).length === 0 ? {} : { inputs: given.values }),
  };
}

/** Whether an item needs the person to look: everything but what is ready or already confirmed. */
export function isOpen(item: ReadinessItemView): boolean {
  return item.state !== 'ready' && item.state !== 'confirmed';
}

/** The items to look at, in the report's order (critical first). */
export function openItems(report: ReadinessResponse): readonly ReadinessItemView[] {
  return report.items.filter(isOpen);
}

function check(
  previous: FlowState,
  workflowId: string,
  name: string,
  confirmed: readonly string[],
  selected: number,
  given: Given | undefined,
): Checking {
  return doing<Checking>(
    previous,
    { kind: 'checking', workflowId, name, confirmed, selected, given },
    { type: 'readiness', request: { workflowId, ...(confirmed.length === 0 ? {} : { confirmed }) } },
  );
}

function request(
  previous: FlowState,
  workflowId: string,
  name: string,
  confirmed: readonly string[],
  given: Given | undefined,
  hashes: Pick<StartRunRequest, 'confirmedHash' | 'fullAccessConfirmedHash'> = {},
): Requesting {
  const sent = startRequest({ workflowId, ...hashes }, confirmed, given);
  return doing<Requesting>(
    previous,
    { kind: 'requesting', workflowId, name, sent, given },
    { type: 'start', request: sent },
  );
}

/** The first step for a chosen workflow: its inputs when it declares some, then what it needs (C-02). */
function begin(previous: FlowState, workflow: WorkflowSummary): FlowState {
  const name = plain(workflow.name, 60);
  const fields = workflow.inputs ?? [];
  if (fields.length === 0) {
    return check(previous, workflow.id, name, [], 0, undefined);
  }
  return resting<Asking>(previous, {
    kind: 'inputs',
    workflowId: workflow.id,
    name,
    confirmed: [],
    given: { fields, values: {} },
    form: initialForm(fields),
  });
}

/** The key a press means to the form; a press that means nothing there is `undefined`. */
function formPress(press: KeyName): FormKey | undefined {
  if (typeof press === 'object') {
    return press;
  }
  return press === 'enter' || press === 'backspace' || press === 'escape' || press === 'ctrl-c'
    ? press
    : undefined;
}

function pressInForm(state: Asking, press: KeyName): FlowStep {
  const key = formPress(press);
  if (key === undefined) {
    return { state };
  }
  const form = reduceForm(state.form, key);
  if (form.outcome === 'cancelled') {
    return { state: undefined };
  }
  if (form.outcome === 'asking') {
    return { state: { ...state, form } };
  }
  // an input asked again and left empty keeps its default, so its earlier answer goes
  const asked = new Set(form.fields.map((field) => field.name));
  const values = Object.fromEntries([
    ...Object.entries(state.given.values).filter(([name]) => !asked.has(name)),
    ...Object.entries(form.answers),
  ]);
  const given = { fields: state.given.fields, values };
  return { state: check(state, state.workflowId, state.name, state.confirmed, 0, given) };
}

/**
 * A refused value is asked again with its sentence, and the other answers are kept. A refused input the form does not
 * know means the file changed, so the workflows are listed again (specs/tui-run-inputs, section 5).
 */
function askAgain(state: Requesting, detail: unknown): FlowState {
  const problems: Record<string, string> = {};
  let outOfDate = false;
  for (const item of Array.isArray(detail) ? detail : []) {
    const { input, message, unknown } = (item ?? {}) as {
      input?: unknown;
      message?: unknown;
      unknown?: unknown;
    };
    outOfDate ||= unknown === true;
    if (typeof input === 'string' && typeof message === 'string' && !Object.hasOwn(problems, input)) {
      Object.defineProperty(problems, input, { value: plain(message, 300), enumerable: true });
    }
  }
  const given = state.given;
  const names = Object.keys(problems);
  const refused = (given?.fields ?? []).filter((field) => Object.hasOwn(problems, field.name));
  if (outOfDate || given === undefined || names.length === 0 || refused.length < names.length) {
    const why = names.map((name) => problems[name]).join(' ');
    // With no declarations nothing was asked, so nothing is known to have changed
    const said = given === undefined ? 'needs inputs that were not asked' : 'asks for other inputs now';
    const note = `${state.name} ${said}. Choose it again. ${why}`.trim();
    return doing<Picking>(state, { ...openPicker(), note: plain(note) }, { type: 'list' });
  }
  return resting<Asking>(state, {
    kind: 'inputs',
    workflowId: state.workflowId,
    name: state.name,
    confirmed: state.sent.confirmed ?? [],
    given,
    form: initialForm(refused, { answers: given.values, problems }),
  });
}

function failed(previous: FlowState, message: string): Failed {
  return resting<Failed>(previous, { kind: 'failed', message });
}

function answerToStart(state: Requesting, event: FlowEvent): FlowStep {
  if ('started' in event) {
    return {
      state: doing<Starting>(
        state,
        { kind: 'starting', startId: event.started.startId, name: state.name, polls: 0 },
        { type: 'poll', startId: event.started.startId },
      ),
    };
  }
  if ('threw' in event) {
    return { state: failed(state, plain(event.threw)) };
  }
  if (!('refused' in event)) {
    return { state };
  }
  const refusal = event.refused;
  const hash = refusal.detail?.contentHash;
  if (refusal.code === 'confirmation_required' && typeof hash === 'string') {
    const use = asUse(refusal.detail?.use);
    if (use !== undefined) {
      return {
        state: resting<Confirming>(state, {
          kind: 'confirming',
          workflowId: state.workflowId,
          name: state.name,
          hash,
          use,
          confirmed: state.sent.confirmed ?? [],
          given: state.given,
          // we had sent a confirmation and the control still asks: what was confirmed is not what is there now
          changed: state.sent.confirmedHash !== undefined,
        }),
      };
    }
  }
  if (refusal.code === 'full_access_required' && typeof hash === 'string') {
    return {
      state: resting<FullAccess>(state, {
        kind: 'fullAccess',
        workflowId: state.workflowId,
        name: state.name,
        hash,
        steps: asSteps(refusal.detail?.steps),
        confirmed: state.sent.confirmed ?? [],
        given: state.given,
        changed: state.sent.fullAccessConfirmedHash !== undefined,
      }),
    };
  }
  if (refusal.code === 'inputs_invalid') {
    return { state: askAgain(state, refusal.detail?.problems) };
  }
  return { state: failed(state, refusalText(refusal)) };
}

function pressInPicker(state: Picking, press: KeyName): FlowStep {
  const char = typeof press === 'object' ? press.char : undefined;
  if (state.editing) {
    if (press === 'enter' || press === 'escape') {
      return { state: { ...state, editing: false } };
    }
    if (press === 'backspace') {
      return { state: { ...state, filter: Array.from(state.filter).slice(0, -1).join(''), selected: 0 } };
    }
    if (char !== undefined && char.length > 0) {
      const printable = Array.from(char).every((c) => (c.codePointAt(0) ?? 0) >= 0x20 && c !== '\u007f');
      if (printable && Array.from(state.filter).length < MAX_FILTER) {
        return { state: { ...state, filter: state.filter + char, selected: 0 } };
      }
    }
    return { state };
  }
  const shown = visibleWorkflows(state);
  const move = (to: number): FlowStep => ({ state: { ...state, selected: clampIndex(to, shown.length) } });
  if (press === 'escape') {
    return { state: undefined };
  }
  if (press === 'up' || char === 'k') {
    return move(state.selected - 1);
  }
  if (press === 'down' || char === 'j') {
    return move(state.selected + 1);
  }
  if (press === 'home' || char === 'g') {
    return move(0);
  }
  if (press === 'end' || char === 'G') {
    return move(shown.length - 1);
  }
  if (char === '/') {
    return { state: { ...state, editing: true } };
  }
  if (char === 'h') {
    return { state: { ...state, showHidden: !state.showHidden, selected: 0 } };
  }
  if (char === 'f') {
    return { state: { ...state, stateFilter: cycle(WORKFLOW_STATES, state.stateFilter), selected: 0 } };
  }
  if (char === 'p') {
    const projects = [undefined, ...valuesOf(state.workflows.map((w) => w.project))];
    return { state: { ...state, project: cycle(projects, state.project), selected: 0 } };
  }
  if (char === 't') {
    const tags = [undefined, ...valuesOf(state.workflows.flatMap((w) => w.tags ?? []))];
    return { state: { ...state, tag: cycle(tags, state.tag), selected: 0 } };
  }
  if (char === 'r' && !state.loading) {
    return { state: doing<Picking>(state, { ...state, loading: true, error: undefined }, { type: 'list' }) };
  }
  if (press === 'enter' || char === 'n') {
    const chosen = shown[clampIndex(state.selected, shown.length)];
    if (chosen === undefined || state.loading) {
      return { state };
    }
    if (!chosen.valid) {
      return { state: { ...state, error: `${plain(chosen.name, 60)} is not valid and cannot be started` } };
    }
    return { state: begin(state, chosen) };
  }
  return { state };
}

/** Starts the one valid workflow of that name; with none or several the person chooses in the picker. */
function startWanted(state: Picking, want: string, listed: WorkflowListResponse): FlowStep {
  if (state.wantId !== undefined) {
    const chosen = listed.workflows.find((w) => w.id === state.wantId && w.valid);
    // A workflow the list does not have is still asked for: the control says what is wrong with it.
    return {
      state: chosen === undefined ? check(state, state.wantId, want, [], 0, undefined) : begin(state, chosen),
    };
  }
  const matches = listed.workflows.filter((w) => w.name === want && w.valid && w.hidden !== true);
  const only = matches.length === 1 ? matches[0] : undefined;
  if (only !== undefined) {
    return { state: begin(state, only) };
  }
  return {
    state: resting<Picking>(state, {
      ...state,
      want: undefined,
      loading: false,
      workflows: listed.workflows,
      truncated: listed.truncated,
      filter: Array.from(plain(want, MAX_FILTER)).slice(0, MAX_FILTER).join(''),
      selected: 0,
      error: matches.length === 0 ? `${plain(want, 60)} is not in the list as a valid workflow` : undefined,
    }),
  };
}

/** One step of the flow: the next state, and what Home should know. Pure. */
export function reduceFlow(state: FlowState, event: FlowEvent): FlowStep {
  switch (state.kind) {
    case 'again': {
      if (!('press' in event)) {
        return { state };
      }
      const char = typeof event.press === 'object' ? event.press.char : undefined;
      if (char === 'y') {
        return {
          state: doing<Picking>(state, { ...openPicker(), want: state.name }, { type: 'list' }),
        };
      }
      return event.press === 'escape' || char === 'n' ? { state: undefined } : { state };
    }
    case 'picking': {
      if ('listed' in event && state.want !== undefined) {
        return startWanted(state, state.want, event.listed);
      }
      if ('listed' in event) {
        return {
          state: {
            ...state,
            loading: false,
            workflows: event.listed.workflows,
            truncated: event.listed.truncated,
            error: state.note,
            // said once: a reload of the list must not bring it back
            note: undefined,
            selected: 0,
            effect: undefined,
          },
        };
      }
      if ('listFailed' in event && state.wantId !== undefined) {
        return { state: check(state, state.wantId, state.want ?? '', [], 0, undefined) };
      }
      if ('listFailed' in event) {
        return { state: { ...state, loading: false, error: plain(event.listFailed), effect: undefined } };
      }
      return 'press' in event ? pressInPicker(state, event.press) : { state };
    }
    case 'inputs':
      return 'press' in event ? pressInForm(state, event.press) : { state };
    case 'checking': {
      if ('press' in event) {
        if (event.press === 'escape') {
          return { state: undefined };
        }
        // The start is always available (AC-15), even while the report is still being had: a slow or stuck check never
        // holds a person up. Changing state drops the answer when it arrives.
        if (event.press === 'enter') {
          return {
            state: request(state, state.workflowId, state.name, state.confirmed, state.given),
          };
        }
        return { state };
      }
      if ('readiness' in event || 'readinessFailed' in event) {
        const report: ReadinessResponse =
          'readiness' in event ? event.readiness : { items: [], criticalMissing: 0, needsConfirmation: 0 };
        const error = 'readinessFailed' in event ? plain(event.readinessFailed) : undefined;
        if (error === undefined && openItems(report).length === 0 && state.confirmed.length === 0) {
          // Nothing to look at on the first look: the start goes ahead as it always did. After a confirmation the report
          // is shown again even when nothing is left, because the person pressed confirm, not start.
          return {
            state: request(state, state.workflowId, state.name, state.confirmed, state.given),
          };
        }
        return {
          state: resting<Readiness>(state, {
            kind: 'readiness',
            workflowId: state.workflowId,
            name: state.name,
            report,
            confirmed: state.confirmed,
            selected: clampIndex(state.selected, openItems(report).length),
            error,
            given: state.given,
          }),
        };
      }
      return { state };
    }
    case 'readiness': {
      if (!('press' in event)) {
        return { state };
      }
      const char = typeof event.press === 'object' ? event.press.char : undefined;
      const open = openItems(state.report);
      const move = (to: number): FlowStep => ({
        state: { ...state, selected: clampIndex(to, open.length) },
      });
      if (event.press === 'up' || char === 'k') {
        return move(state.selected - 1);
      }
      if (event.press === 'down' || char === 'j') {
        return move(state.selected + 1);
      }
      if (event.press === 'enter') {
        // never disabled, whatever is missing (C-04, AC-15)
        return {
          state: request(state, state.workflowId, state.name, state.confirmed, state.given),
        };
      }
      if (char === 'c') {
        const item = open[clampIndex(state.selected, open.length)];
        if (item !== undefined && item.state === 'needs-confirmation') {
          const confirmed = state.confirmed.includes(item.id)
            ? state.confirmed
            : [...state.confirmed, item.id];
          return {
            state: check(state, state.workflowId, state.name, confirmed, state.selected, state.given),
          };
        }
        return { state };
      }
      return event.press === 'escape' || char === 'n' ? { state: undefined } : { state };
    }
    case 'requesting':
      // a second Enter while a start is in flight is ignored: the answer decides what happens next
      return answerToStart(state, event);
    case 'confirming': {
      if (!('press' in event)) {
        return { state };
      }
      const char = typeof event.press === 'object' ? event.press.char : undefined;
      if (char === 'y') {
        return {
          state: request(state, state.workflowId, state.name, state.confirmed, state.given, {
            confirmedHash: state.hash,
          }),
        };
      }
      return event.press === 'escape' || char === 'n' ? { state: undefined } : { state };
    }
    case 'fullAccess': {
      if (!('press' in event)) {
        return { state };
      }
      const char = typeof event.press === 'object' ? event.press.char : undefined;
      if (char === 'a') {
        return {
          state: request(state, state.workflowId, state.name, state.confirmed, state.given, {
            confirmedHash: state.hash,
            fullAccessConfirmedHash: state.hash,
          }),
        };
      }
      return event.press === 'escape' || char === 'n' ? { state: undefined } : { state };
    }
    case 'starting': {
      if ('threw' in event) {
        return { state: failed(state, plain(event.threw)), unsure: true };
      }
      if (!('status' in event)) {
        return { state };
      }
      const status = event.status;
      if (status === undefined) {
        return { state: failed(state, 'The start was lost: the control no longer knows it'), unsure: true };
      }
      if (status.state === 'running' && status.runId !== undefined) {
        return { state: undefined, opened: status.runId };
      }
      if (status.state === 'failed') {
        // line by line, so a heading stays apart from the lines that say what is wrong
        const reason =
          status.failure === undefined
            ? 'The run ended before it started'
            : status.failure
                .split('\n')
                .map((line) => plain(line, 400))
                .filter((line) => line !== '')
                .join('\n');
        return { state: failed(state, reason) };
      }
      if (state.polls + 1 >= MAX_START_POLLS) {
        return { state: failed(state, 'The run did not start in time'), unsure: true };
      }
      return {
        state: doing<Starting>(
          state,
          { kind: 'starting', startId: state.startId, name: state.name, polls: state.polls + 1 },
          { type: 'poll', startId: state.startId },
        ),
      };
    }
    case 'failed':
      return 'press' in event ? { state: undefined } : { state };
    case 'stopConfirm': {
      if ('press' in event) {
        const char = typeof event.press === 'object' ? event.press.char : undefined;
        if (char === 'y') {
          return {
            state: doing<Stopping>(
              state,
              { kind: 'stopping', runId: state.runId, polls: 0 },
              { type: 'stop', runId: state.runId },
            ),
          };
        }
        return event.press === 'escape' || char === 'n' ? { state: undefined } : { state };
      }
      return { state };
    }
    case 'stopping': {
      if ('stopThrew' in event) {
        return { state: failed(state, plain(event.stopThrew)) };
      }
      if ('stopped' in event) {
        if (event.stopped === undefined) {
          return {
            state: failed(state, 'That run was not started from this screen, so it cannot be stopped here'),
          };
        }
        if (event.stopped.state === 'ended') {
          return { state: undefined, notice: 'That run had already finished' };
        }
        return {
          state: doing<Stopping>(state, { ...state, polls: 0 }, { type: 'pollStop', runId: state.runId }),
        };
      }
      if ('alive' in event) {
        if (!event.alive) {
          return { state: undefined, notice: 'The run was stopped' };
        }
        if (state.polls + 1 >= MAX_STOP_POLLS) {
          return { state: undefined, notice: 'The run was asked to stop and is still ending' };
        }
        return {
          state: doing<Stopping>(
            state,
            { ...state, polls: state.polls + 1 },
            { type: 'pollStop', runId: state.runId },
          ),
        };
      }
      return { state };
    }
  }
}

/** A flow in which Home must not be left: a start is being made, and a child might appear after the screen is gone. */
export function isBusy(state: FlowState | undefined): boolean {
  return state?.kind === 'requesting' || state?.kind === 'starting';
}
