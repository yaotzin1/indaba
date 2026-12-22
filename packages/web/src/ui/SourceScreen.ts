import type {
  EditorResponse,
  JsonObject,
  WorkflowEdit,
  WorkflowPath,
  WorkflowProblem,
  WorkflowSummary,
} from '@indaba/core';
import { newWorkflowText } from '@indaba/core';
import {
  createElement as h,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { ApiFailure, type Client, type Failure } from '../client.js';
import { lineOfPath } from '../form-model.js';
import { messages } from '../messages.js';
import {
  effectiveDirection,
  type GraphDirection,
  readViewSettings,
  type ViewSettings,
  writeViewSettings,
} from '../view-settings.js';
import { AssistantPanel } from './AssistantPanel.js';
import { FormView } from './FormView.js';
import { GraphView, type QueuedEdit } from './GraphView.js';
import { NARROW, useMediaQuery } from './media.js';
import { RunPanel } from './RunPanel.js';
import { hrefOf, isPlainClick, type Navigate, type Route } from './router.js';
import type { Store } from './theme.js';

/** How long the person pauses before a draft is checked; the Settings screen's value. */
export const CHECK_DELAY_MS = 250;

/** The offset in `text` of a 1-based line and column, clamped to the text; for putting the caret at a problem. */
export function offsetOf(text: string, line: number, column: number): number {
  let offset = 0;
  for (let current = 1; current < line; current += 1) {
    const next = text.indexOf('\n', offset);
    if (next < 0) {
      return text.length;
    }
    offset = next + 1;
  }
  const end = text.indexOf('\n', offset);
  const lineEnd = end < 0 ? text.length : end;
  return Math.min(offset + Math.max(column - 1, 0), lineEnd);
}

/** How many lines a text shows in an editor: one more than its newlines. */
export const lineCount = (text: string): number => text.split('\n').length;

/** Whether the text holds unsaved changes, for whoever is about to leave the screen. */
export type LeaveGuard = { current: (() => boolean) | undefined };

export interface SourceScreenProps {
  readonly client: Client;
  readonly workflowId: string;
  /**
   * A new workflow that is not a file yet (specs/assistant-goal-first): its name. `workflowId` is then not read, and the
   * first Save makes the file.
   */
  readonly draft?: { readonly name: string };
  /** Told the id once the first Save of a draft has made the file. */
  readonly onCreated?: (workflowId: string) => void;
  readonly navigate: Navigate;
  readonly onFatal: (failure: Failure) => void;
  /** Set to a check of unsaved changes while this screen is open; the page asks before it navigates away. */
  readonly leaveGuard: LeaveGuard;
  /** Asks the person before they lose their changes. */
  readonly confirm: (message: string) => boolean;
  /** Where the person opened this screen from, for the link back; the Workflows screen when it is not known. */
  readonly from?: 'runs' | 'workflows';
  /** Where the page keeps what a person chose to see, such as the direction of the graph. */
  readonly store?: Store | undefined;
  readonly canRun: boolean;
  /** The tab to open first, when the form can be read; the Workflows screen's Edit and View source choose it. */
  readonly initialView?: 'graph' | 'source';
  readonly noticeSeen: boolean;
  readonly onNoticeSeen: () => void;
  readonly checkDelayMs?: number;
  readonly pollMs?: number;
}

interface Loaded {
  readonly workflow: WorkflowSummary;
  /** What is on disk as far as the page knows: the text and the hash a save starts from. */
  readonly savedText: string;
  readonly savedHash: string;
  readonly savedProblems: readonly WorkflowProblem[];
}

type Status = 'idle' | 'checking' | 'saving';

type View = 'form' | 'graph' | 'source';

/** What the form shows: the document of one text, or why the form cannot read it. */
type Model =
  | { readonly kind: 'value'; readonly text: string; readonly value: JsonObject }
  | { readonly kind: 'unreadable'; readonly text: string; readonly reason: string };

function Problems(props: {
  readonly problems: readonly WorkflowProblem[];
  readonly onGo: (problem: WorkflowProblem) => void;
}): ReactElement {
  const { problems, onGo } = props;
  if (problems.length === 0) {
    return h('p', { className: 'source-ok' }, messages.editor.noProblems);
  }
  return h(
    'section',
    { className: 'source-problems', 'aria-labelledby': 'source-problems-title' },
    h('h3', { id: 'source-problems-title' }, messages.editor.problemsTitle(problems.length)),
    h(
      'ul',
      null,
      ...problems.map((problem, i) =>
        h(
          'li',
          { key: i },
          problem.line === undefined || problem.column === undefined
            ? problem.message
            : h(
                'button',
                {
                  type: 'button',
                  className: 'link',
                  'aria-label': `${messages.editor.goTo(problem.line)}: ${problem.message}`,
                  onClick: () => onGo(problem),
                },
                h('span', { className: 'source-at' }, messages.editor.atLine(problem.line, problem.column)),
                ` ${problem.message}`,
              ),
        ),
      ),
    ),
  );
}

/**
 * The text of one workflow file, to read, change and save (specs/web-app-editing-core): a monospace editor with line
 * numbers, the problems `indaba validate` would report as the person types, Save against the version read, and Run once
 * the saved file is valid.
 */
export function SourceScreen(props: SourceScreenProps): ReactElement {
  const { client, navigate, onFatal, leaveGuard, confirm, onCreated } = props;
  const initialView = props.initialView;
  const draftName = props.draft?.name;
  const isDraft = draftName !== undefined;
  // The id of the file a draft became; from then on the screen is that file's editor.
  const [createdId, setCreatedId] = useState<string | undefined>(undefined);
  const workflowId = createdId ?? props.workflowId;
  // A name the person can change when the one asked for is taken.
  const [fileName, setFileName] = useState(draftName ?? '');
  // An answer that comes after the person left the screen moves them nowhere.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const checkDelayMs = props.checkDelayMs ?? CHECK_DELAY_MS;
  const [loaded, setLoaded] = useState<Loaded | undefined>(undefined);
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const [text, setText] = useState('');
  const [problems, setProblems] = useState<readonly WorkflowProblem[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [saveRefusal, setSaveRefusal] = useState<string | undefined>(undefined);
  const [conflict, setConflict] = useState<
    { readonly text: string; readonly contentHash: string } | undefined
  >(undefined);
  const [running, setRunning] = useState(false);
  // The form (specs/web-app-editing-forms): what it is built from, which view is shown, and what it last read.
  const [info, setInfo] = useState<EditorResponse | undefined | 'none'>(undefined);
  const [view, setView] = useState<View>('form');
  const [model, setModel] = useState<Model | undefined>(undefined);
  const [editRefusal, setEditRefusal] = useState<string | undefined>(undefined);
  const [revision, setRevision] = useState(0);
  // The text as typed, at once, for an edit's answer to know whether the draft changed under it.
  const textRef = useRef('');
  // The latest parsed document value from the edit queue, so queued graph edits resolve step indices up to date (AC-10).
  const valueRef = useRef<JsonObject | undefined>(undefined);
  // The text whose problems are shown; the check of a draft is skipped for it (an edit already answered them).
  const problemsFor = useRef<string | undefined>(undefined);
  const edits = useRef<Promise<void>>(Promise.resolve());
  const reading = useRef<string | undefined>(undefined);
  // The view is chosen once, when the first read of the text answers: the form when it can read it (spec C-03).
  const chosen = useRef(false);
  const pendingLine = useRef<{ readonly line: number; readonly column: number } | undefined>(undefined);
  const editor = useRef<HTMLTextAreaElement | null>(null);
  const gutter = useRef<HTMLDivElement | null>(null);
  const escaped = useRef(false);
  const checks = useRef(0);
  // The pending check of a draft; Save cancels it, so a check never lands after the save's own answer.
  const checkTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const dirty = loaded !== undefined && text !== loaded.savedText;
  const notAFileYet = isDraft && createdId === undefined;
  const hasForm = info !== undefined && info !== 'none';
  // The view on the screen: the source whenever this server has no form.
  const shown: View = hasForm ? view : 'source';
  // Stable, because the Run panel asks about a start again whenever this changes.
  const openRun = useCallback(
    (runId: string) => navigate({ name: 'run', runId, step: undefined }),
    [navigate],
  );
  const closeRun = useCallback(() => setRunning(false), []);
  const [assistantOpen, setAssistantOpen] = useState(isDraft);
  // What the person chose to see of the graph; kept for this browser only, never in the file (specs/graph-view-controls).
  const [viewSettings, setViewSettings] = useState<ViewSettings>(() => readViewSettings(props.store));
  const changeViewSettings = useCallback(
    (next: ViewSettings): void => {
      setViewSettings(next);
      writeViewSettings(props.store, next);
    },
    [props.store],
  );
  const direction = effectiveDirection(viewSettings, useMediaQuery(NARROW));
  // The edits of the assistant's proposal that waits for an answer: the graph marks the steps they would add.
  const [proposed, setProposed] = useState<readonly WorkflowEdit[]>([]);
  const closeAssistant = useCallback(() => setAssistantOpen(false), []);
  const changeText = useCallback((next: string) => {
    textRef.current = next;
    setText(next);
  }, []);

  // Edits go one at a time, each on the text the one before returned; an answer for a draft that has changed since is
  // dropped (spec section 5).
  const applyEdits = useCallback(
    (queued: QueuedEdit, expected?: string): Promise<boolean> => {
      const applied = edits.current.then(async (): Promise<boolean> => {
        const sent = textRef.current;
        // Edits that were checked against one draft are not applied to another.
        if (expected !== undefined && sent !== expected) {
          return false;
        }
        let list: readonly WorkflowEdit[];
        if (typeof queued === 'function') {
          if (valueRef.current === undefined) {
            return false;
          }
          list = queued(valueRef.current);
          if (list.length === 0) {
            return false;
          }
        } else {
          list = queued;
        }
        setStatus((s) => (s === 'saving' ? s : 'checking'));
        try {
          const answer = await client.editWorkflow(sent, list);
          if (textRef.current !== sent) {
            return false;
          }
          setRevision((r) => r + 1);
          if (answer.kind === 'edited') {
            problemsFor.current = answer.text;
            valueRef.current = answer.value;
            changeText(answer.text);
            setModel({ kind: 'value', text: answer.text, value: answer.value });
            setProblems(answer.problems);
            setEditRefusal(undefined);
          } else if (answer.kind === 'not_editable') {
            valueRef.current = undefined;
            setModel({ kind: 'unreadable', text: sent, reason: answer.message });
          } else {
            setEditRefusal(answer.message);
          }
          if (!chosen.current) {
            chosen.current = true;
            setView(answer.kind === 'not_editable' ? 'source' : (initialView ?? 'form'));
          }
          return answer.kind === 'edited';
        } catch (error) {
          if (error instanceof ApiFailure) {
            onFatal(error.failure);
          }
        } finally {
          setStatus((s) => (s === 'checking' ? 'idle' : s));
        }
        return false;
      });
      edits.current = applied.then(() => undefined);
      return applied;
    },
    [client, onFatal, changeText, initialView],
  );

  // What is read from the server: the file, or for a draft only what the form is built from.
  const sourceId = props.workflowId;
  useEffect(() => {
    let current = true;
    const fromDisk = (): Promise<void> =>
      client.workflowSource(sourceId).then(
        (source) => {
          if (!current) {
            return;
          }
          setLoaded({
            workflow: source.workflow,
            savedText: source.text,
            savedHash: source.contentHash,
            savedProblems: source.problems,
          });
          changeText(source.text);
          problemsFor.current = source.text;
          setProblems(source.problems);
        },
        (error: unknown) => {
          if (!current || !(error instanceof ApiFailure)) {
            return;
          }
          if (error.failure.kind === 'not_found' || error.failure.kind === 'server') {
            setRefusal(error.failure.message);
          } else {
            onFatal(error.failure);
          }
        },
      );
    if (draftName === undefined) {
      void fromDisk();
    } else {
      const first = newWorkflowText(draftName);
      setLoaded({
        workflow: {
          id: '',
          name: draftName,
          path: `${draftName}.workflow.ai.yml`,
          project: '',
          valid: true,
          problems: [],
        },
        savedText: '',
        savedHash: '',
        savedProblems: [],
      });
      changeText(first);
    }
    client.editor().then(
      (found) => {
        if (current) {
          setInfo(found ?? 'none');
        }
      },
      () => {
        // A server that cannot describe its form still edits the source.
        if (current) {
          setInfo('none');
        }
      },
    );
    return () => {
      current = false;
    };
  }, [client, sourceId, draftName, onFatal, changeText]);

  // The form or graph reads the draft whenever it is shown on a text it has not read: at the start, and after the source view.
  useEffect(() => {
    if (loaded === undefined || info === undefined || info === 'none') {
      return;
    }
    if ((view === 'source' && chosen.current) || model?.text === text || reading.current === text) {
      return;
    }
    reading.current = text;
    applyEdits([]);
  }, [loaded, info, view, model, text, applyEdits]);

  // After "show in the source view", the caret goes to the line once the editor is on the screen.
  useEffect(() => {
    const place = pendingLine.current;
    const area = editor.current;
    if (place === undefined || area === null) {
      return;
    }
    pendingLine.current = undefined;
    const at = offsetOf(area.value, place.line, place.column);
    area.focus();
    area.setSelectionRange(at, at);
  });

  // The page asks before leaving while there are unsaved changes; the browser asks before the tab closes.
  useEffect(() => {
    leaveGuard.current = () => dirty;
    return () => {
      leaveGuard.current = undefined;
    };
  }, [leaveGuard, dirty]);
  useEffect(() => {
    if (!dirty) {
      return;
    }
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // A draft is checked after a pause; only the latest answer is shown, so a slow early one never wins.
  useEffect(() => {
    if (loaded === undefined || text === loaded.savedText || problemsFor.current === text) {
      return;
    }
    const timer = setTimeout(() => {
      checkTimer.current = undefined;
      checks.current += 1;
      const mine = checks.current;
      setStatus((s) => (s === 'saving' ? s : 'checking'));
      client.checkWorkflow(text).then(
        (found) => {
          if (mine !== checks.current) {
            return;
          }
          problemsFor.current = text;
          setProblems(found ?? []);
          setStatus((s) => (s === 'checking' ? 'idle' : s));
        },
        (error: unknown) => {
          setStatus((s) => (s === 'checking' ? 'idle' : s));
          if (error instanceof ApiFailure) {
            onFatal(error.failure);
          }
        },
      );
    }, checkDelayMs);
    checkTimer.current = timer;
    return () => clearTimeout(timer);
  }, [client, text, loaded, checkDelayMs, onFatal]);

  const save = useCallback(
    (baseHash: string, toSave: string) => {
      if (loaded === undefined) {
        return;
      }
      // The save answers with the problems of what it saved: no check of an older draft may come after it.
      if (checkTimer.current !== undefined) {
        clearTimeout(checkTimer.current);
        checkTimer.current = undefined;
      }
      checks.current += 1;
      setStatus('saving');
      setSaveRefusal(undefined);
      if (notAFileYet) {
        client.createWorkflow(fileName, toSave).then(
          (answer) => {
            if (!here.current) {
              return;
            }
            setStatus('idle');
            if (answer.kind === 'refused') {
              setSaveRefusal(
                messages.newWorkflow.refusals[answer.code] ?? messages.newWorkflow.refusals.other,
              );
              return;
            }
            checks.current += 1;
            problemsFor.current = toSave;
            setCreatedId(answer.workflow.id);
            setLoaded({
              workflow: answer.workflow,
              savedText: toSave,
              savedHash: answer.contentHash,
              savedProblems: answer.problems,
            });
            setProblems(answer.problems);
            onCreated?.(answer.workflow.id);
          },
          (error: unknown) => {
            setStatus('idle');
            if (error instanceof ApiFailure) {
              onFatal(error.failure);
            }
          },
        );
        return;
      }
      client.saveWorkflowSource(workflowId, toSave, baseHash).then(
        (answer) => {
          setStatus('idle');
          if (answer.kind === 'saved') {
            checks.current += 1;
            problemsFor.current = toSave;
            setConflict(undefined);
            setLoaded({
              ...loaded,
              savedText: toSave,
              savedHash: answer.contentHash,
              savedProblems: answer.problems,
            });
            setProblems(answer.problems);
          } else if (answer.kind === 'changed') {
            setConflict(answer.current);
          } else {
            setSaveRefusal(messages.editor.refusals[answer.code] ?? messages.editor.refusals.other);
          }
        },
        (error: unknown) => {
          setStatus('idle');
          if (error instanceof ApiFailure) {
            onFatal(error.failure);
          }
        },
      );
    },
    [client, workflowId, loaded, onFatal, notAFileYet, fileName, onCreated],
  );

  const backRoute: Route =
    props.from === 'runs' ? { name: 'runs' } : { name: 'workflows', showHidden: false };
  const leave = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (!isPlainClick(event)) {
      return;
    }
    event.preventDefault();
    if (!dirty || confirm(messages.editor.leave)) {
      leaveGuard.current = undefined;
      navigate(backRoute);
    }
  };

  const showSource = (line: number | undefined, column = 1): void => {
    pendingLine.current = { line: line ?? 1, column };
    setView('source');
  };
  const showPath = (path: WorkflowPath): void => {
    const ids =
      model?.kind === 'value' && Array.isArray(model.value.steps)
        ? model.value.steps.map((step) =>
            typeof step === 'object' && step !== null && !Array.isArray(step) && typeof step.id === 'string'
              ? step.id
              : undefined,
          )
        : [];
    showSource(lineOfPath(text, path, ids));
  };

  const goTo = (problem: WorkflowProblem): void => {
    if (shown !== 'source') {
      showSource(problem.line, problem.column);
      return;
    }
    const area = editor.current;
    if (area === null || problem.line === undefined || problem.column === undefined) {
      return;
    }
    const at = offsetOf(text, problem.line, problem.column);
    area.focus();
    area.setSelectionRange(at, at);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Escape') {
      // The next Tab leaves the editor, so the keyboard is never trapped in it.
      escaped.current = true;
      return;
    }
    if (event.key === 'Tab' && !event.shiftKey && !escaped.current) {
      event.preventDefault();
      const area = event.currentTarget;
      const start = area.selectionStart;
      const end = area.selectionEnd;
      const next = `${text.slice(0, start)}  ${text.slice(end)}`;
      changeText(next);
      // After React has written the new value.
      requestAnimationFrame(() => area.setSelectionRange(start + 2, start + 2));
      return;
    }
    escaped.current = false;
  };

  const backLink = h(
    'p',
    { className: 'back' },
    h(
      'a',
      { href: hrefOf(backRoute), onClick: leave },
      `← ${props.from === 'runs' ? messages.editor.back : messages.editor.backWorkflows}`,
    ),
  );

  if (refusal !== undefined) {
    return h(
      'div',
      null,
      backLink,
      h('section', { className: 'panel', role: 'alert' }, h('p', null, refusal)),
    );
  }
  if (loaded === undefined) {
    return h('div', null, backLink, h('p', { role: 'status' }, messages.editor.loading));
  }

  const canRunNow = props.canRun && !dirty && loaded.savedProblems.length === 0 && status === 'idle';
  const assistant =
    client.assistant === undefined
      ? null
      : assistantOpen
        ? h(AssistantPanel, {
            onPending: setProposed,
            api: client.assistant,
            client,
            text,
            onApply: applyEdits,
            onClose: closeAssistant,
            goal: isDraft,
          })
        : h(
            'div',
            { className: 'dialog-actions' },
            h('button', { type: 'button', onClick: () => setAssistantOpen(true) }, messages.assistant.open),
          );
  const statusText =
    status === 'saving'
      ? messages.editor.saving
      : status === 'checking'
        ? messages.editor.status.checking
        : dirty
          ? messages.editor.status.unsaved
          : loaded.savedProblems.length === 0
            ? messages.editor.status.saved
            : messages.editor.status.savedWithProblems;
  const lines = lineCount(text);
  const structuredArea = (which: 'form' | 'graph'): ReturnType<typeof h> => {
    if (info === undefined || info === 'none' || model === undefined || model.text !== text) {
      return h('p', { role: 'status', className: 'muted' }, messages.form.reading);
    }
    if (model.kind === 'unreadable') {
      return h(
        'section',
        { className: 'panel', role: 'alert' },
        h(
          'p',
          null,
          which === 'graph'
            ? messages.graph.unavailable(model.reason)
            : messages.form.unavailable(model.reason),
        ),
        h('button', { type: 'button', onClick: () => showSource(undefined) }, messages.form.viewSource),
      );
    }
    const common = {
      value: model.value,
      info,
      problems,
      refusal: editRefusal,
      revision,
      onEdit: applyEdits,
      onShowSource: showPath,
      confirm,
    };
    return which === 'graph'
      ? h(GraphView, {
          ...common,
          direction,
          settings: viewSettings,
          onSettings: changeViewSettings,
          proposed,
        })
      : h(FormView, common);
  };

  return h(
    'div',
    { className: assistantOpen && client.assistant !== undefined ? 'source with-assistant' : 'source' },
    backLink,
    h('h2', { id: 'page-title' }, messages.editor.title(loaded.workflow.name)),
    h(
      'p',
      { className: 'muted source-file' },
      notAFileYet
        ? messages.newWorkflow.notSavedYet
        : messages.editor.file(loaded.workflow.path, loaded.workflow.project),
    ),
    assistant,
    conflict === undefined
      ? null
      : h(
          'section',
          { className: 'panel conflict', role: 'alert', 'aria-labelledby': 'conflict-title' },
          h('h3', { id: 'conflict-title' }, messages.editor.conflictTitle),
          h('p', null, messages.editor.conflictBody),
          h('label', { htmlFor: 'disk-version', className: 'source-label' }, messages.editor.diskLabel),
          h('textarea', {
            id: 'disk-version',
            className: 'source-text disk',
            readOnly: true,
            value: conflict.text,
            rows: Math.min(lineCount(conflict.text), 16),
            spellCheck: false,
          }),
          h(
            'div',
            { className: 'dialog-actions' },
            h(
              'button',
              {
                type: 'button',
                onClick: () => {
                  checks.current += 1;
                  setLoaded({ ...loaded, savedText: conflict.text, savedHash: conflict.contentHash });
                  changeText(conflict.text);
                  setConflict(undefined);
                  void client.checkWorkflow(conflict.text).then(
                    (found) => {
                      problemsFor.current = conflict.text;
                      setProblems(found ?? []);
                    },
                    () => undefined,
                  );
                },
              },
              messages.editor.useDisk,
            ),
            h(
              'button',
              { type: 'button', className: 'primary', onClick: () => save(conflict.contentHash, text) },
              messages.editor.keepMine,
            ),
          ),
        ),
    hasForm
      ? h(
          'div',
          { className: 'view-bar' },
          h(
            'div',
            { className: 'view-switch', role: 'group', 'aria-label': messages.form.viewLabel },
            ...(['form', 'graph', 'source'] as const).map((which) =>
              h(
                'button',
                {
                  key: which,
                  type: 'button',
                  'aria-pressed': shown === which,
                  className: shown === which ? 'selected' : undefined,
                  onClick: () => setView(which),
                },
                which === 'form'
                  ? messages.form.viewForm
                  : which === 'graph'
                    ? messages.form.viewGraph
                    : messages.form.viewSource,
              ),
            ),
          ),
          shown === 'graph'
            ? h(
                'div',
                { className: 'layout-switch' },
                h('span', { className: 'view-divider', 'aria-hidden': true }),
                h('span', { id: 'layout-label', className: 'layout-label' }, messages.graph.layout.label),
                h(
                  'div',
                  { className: 'view-switch', role: 'group', 'aria-labelledby': 'layout-label' },
                  ...(['horizontal', 'vertical'] as const).map((which: GraphDirection) =>
                    h(
                      'button',
                      {
                        key: which,
                        type: 'button',
                        'aria-pressed': direction === which,
                        className: direction === which ? 'selected' : undefined,
                        onClick: () => changeViewSettings({ ...viewSettings, direction: which }),
                      },
                      messages.graph.layout[which],
                    ),
                  ),
                ),
              )
            : null,
        )
      : null,
    shown === 'form' || shown === 'graph' ? structuredArea(shown) : null,
    shown !== 'source'
      ? null
      : h('label', { htmlFor: 'source-text', className: 'source-label' }, messages.editor.textLabel),
    shown !== 'source'
      ? null
      : h('p', { id: 'source-keys', className: 'muted small' }, messages.editor.keysHelp),
    shown !== 'source'
      ? null
      : h(
          'div',
          { className: 'source-editor' },
          h(
            'div',
            { ref: gutter, className: 'source-gutter', 'aria-hidden': true },
            ...Array.from({ length: lines }, (_, i) => h('span', { key: i }, String(i + 1))),
          ),
          h('textarea', {
            id: 'source-text',
            ref: editor,
            className: 'source-text',
            value: text,
            spellCheck: false,
            autoCapitalize: 'off',
            autoComplete: 'off',
            wrap: 'off',
            rows: Math.max(12, Math.min(lines + 1, 40)),
            'aria-describedby': 'source-keys source-status',
            onChange: (event: { readonly target: { readonly value: string } }) =>
              changeText(event.target.value),
            onKeyDown,
            onScroll: () => {
              if (gutter.current !== null && editor.current !== null) {
                gutter.current.scrollTop = editor.current.scrollTop;
              }
            },
          }),
        ),
    h(Problems, { problems, onGo: goTo }),
    h(
      'div',
      { className: 'save-bar' },
      h(
        'button',
        {
          type: 'button',
          className: 'primary',
          disabled: !dirty || status === 'saving' || conflict !== undefined,
          onClick: () => save(loaded.savedHash, text),
        },
        status === 'saving' ? messages.editor.saving : messages.editor.save,
      ),
      props.canRun
        ? h(
            'button',
            {
              type: 'button',
              disabled: !canRunNow,
              'aria-describedby': canRunNow ? undefined : 'source-run-help',
              onClick: () => setRunning(true),
            },
            messages.editor.run,
          )
        : null,
      h('p', { id: 'source-status', className: 'save-status info', role: 'status' }, statusText),
      props.canRun && !canRunNow
        ? h('p', { id: 'source-run-help', className: 'muted small' }, messages.editor.runNeedsSave)
        : null,
    ),
    saveRefusal === undefined ? null : h('p', { className: 'save-status fail', role: 'alert' }, saveRefusal),
    // The name can be changed until the file exists; the workflow's own `name` is edited in the form.
    notAFileYet && saveRefusal !== undefined
      ? h(
          'label',
          { className: 'source-label' },
          messages.newWorkflow.chooseOther,
          h('input', {
            type: 'text',
            value: fileName,
            spellCheck: false,
            onChange: (event: { readonly target: { readonly value: string } }) =>
              setFileName(event.target.value.trim()),
          }),
        )
      : null,
    running
      ? h(RunPanel, {
          client,
          onClose: closeRun,
          onOpenRun: openRun,
          onFatal,
          noticeSeen: props.noticeSeen,
          onNoticeSeen: props.onNoticeSeen,
          startWith: { ...loaded.workflow, valid: true, problems: [] },
          ...(props.pollMs === undefined ? {} : { pollMs: props.pollMs }),
        })
      : null,
  );
}
