import {
  type BoardFileRecord,
  emptyRun,
  type Logger,
  type RunRecord,
  type RunState,
  reduceRun,
} from '@indaba/engine';
import { type BoardKeyContext, type BoardPane, boardKey } from '../board-screen.js';
import { type BoardState, emptyBoard, reduceBoard } from '../board-state.js';
import { computeLayout } from '../layout.js';
import { runningIds } from '../panes.js';
import { attemptOf, defaultStep, shownAttempt } from '../run-model.js';
import {
  buildScreen,
  costLinesOf,
  matchRowsOf,
  outputLinesOf,
  reasoningLinesOf,
  shownStep,
} from '../screen.js';
import { clampUi, initialUi, type KeyName, reduceUi, type UiContext, type UiState } from '../ui-state.js';
import {
  h,
  type Key,
  type ReactElement,
  useApp,
  useEffect,
  useInput,
  useReducer,
  useRef,
  useState,
  useWindowSize,
} from './adapter.js';
import { ScreenView } from './view.js';

export interface AppResult {
  readonly quit: UiState['quit'];
  readonly run: RunState;
}

export interface AppProps {
  /** Records of the run, from a live follow or a replay. The screen ends cleanly when it ends. */
  readonly source: AsyncIterable<RunRecord>;
  /** Records of the run's board, from a live follow. Without one the board pane says there is no board. */
  readonly board?: AsyncIterable<BoardFileRecord>;
  /** The screen started the run, so quitting asks what to do with it. */
  readonly attached: boolean;
  readonly ascii: boolean;
  readonly color: boolean;
  /** How often incoming records are folded into the screen. Under 250 ms keeps a new event on screen in time. */
  readonly flushMs?: number;
  /**
   * Shown inside Home (specs/tui-home): quitting reports the result and leaves the Ink instance running, because it
   * belongs to the caller. Alone, the dashboard ends the instance, as before.
   */
  readonly embedded?: boolean;
  /** Called once, when the person quits. */
  readonly onFinish: (result: AppResult) => void;
  /** Told when the source of records fails. */
  readonly logger?: Logger;
  /** The time, for the durations of what is running; without it they run to the last record (a replay). */
  readonly clock?: (() => Date) | undefined;
}

const DEFAULT_FLUSH_MS = 50;

/** Ink's key event as the name the screen's own state machine knows. */
export function keyName(input: string, key: Key): KeyName | undefined {
  if (key.ctrl && input === 'c') {
    return 'ctrl-c';
  }
  if (key.upArrow) return 'up';
  if (key.downArrow) return 'down';
  if (key.pageUp) return 'pageup';
  if (key.pageDown) return 'pagedown';
  if (key.home) return 'home';
  if (key.end) return 'end';
  if (key.tab) return key.shift ? 'shift-tab' : 'tab';
  if (key.escape) return 'escape';
  if (key.return) return 'enter';
  if (key.backspace || key.delete) return 'backspace';
  if (key.ctrl || key.meta || input === '') {
    return undefined;
  }
  return { char: input };
}

/** The run says its board could not be written: the root span carries the event (specs/run-blackboard, C-09). */
function saysBoardDegraded(record: RunRecord): boolean {
  return record.type === 'span_ended' && record.events.some((e) => e.name === 'indaba.board.degraded');
}

type UiAction = { readonly press: KeyName; readonly context: UiContext } | { readonly clamp: UiContext };

function uiReducer(ui: UiState, action: UiAction): UiState {
  return 'clamp' in action ? clampUi(ui, action.clamp) : reduceUi(ui, action.press, action.context);
}

/** The terminal dashboard of one run. State of the run comes from records; state of the screen is its own. */
export function App(props: AppProps): ReactElement {
  const { exit } = useApp();
  const size = useWindowSize();
  const [run, setRun] = useState<RunState>(emptyRun);
  const [ui, dispatch] = useReducer(uiReducer, undefined, initialUi);
  const [boardState, setBoardState] = useState<BoardState>(emptyBoard);
  const [degraded, setDegraded] = useState(false);
  const inbox = useRef<RunRecord[]>([]);
  const boardInbox = useRef<BoardFileRecord[]>([]);
  const reported = useRef(false);

  // Fold what arrived into the run, a few times a second at most, so a chatty agent cannot flood the screen.
  useEffect(() => {
    let alive = true;
    const flush = (): void => {
      if (inbox.current.length > 0) {
        const batch = inbox.current.splice(0);
        setRun((previous) => batch.reduce(reduceRun, previous));
        if (batch.some(saysBoardDegraded)) {
          setDegraded(true);
        }
      }
      if (boardInbox.current.length > 0) {
        const batch = boardInbox.current.splice(0);
        setBoardState((previous) => batch.reduce(reduceBoard, previous));
      }
    };
    const timer = setInterval(flush, props.flushMs ?? DEFAULT_FLUSH_MS);
    void (async () => {
      try {
        for await (const record of props.source) {
          if (!alive) {
            break;
          }
          inbox.current.push(record);
        }
      } catch (error) {
        // a source that fails ends like one that finished: the screen shows what it has, and the log says why
        props.logger?.info('tui.dashboard', 'the run source failed; the screen shows what it has', {
          reason: error instanceof Error ? error.message : String(error),
        });
      } finally {
        flush();
      }
    })();
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [props.source, props.flushMs]);

  // the board is followed beside the run: its own source, its own failure
  useEffect(() => {
    const source = props.board;
    if (source === undefined) {
      return undefined;
    }
    let alive = true;
    void (async () => {
      try {
        for await (const record of source) {
          if (!alive) {
            break;
          }
          boardInbox.current.push(record);
        }
      } catch (error) {
        props.logger?.info('tui.dashboard', 'the board source failed; the pane shows what it has', {
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    })();
    return () => {
      alive = false;
    };
  }, [props.board]);

  // once a second, and only while something is running, so an ended run is never redrawn for nothing
  const [, setTick] = useState(0);
  const live = run.status === 'running' && props.clock !== undefined;
  useEffect(() => {
    if (!live) {
      return undefined;
    }
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [live]);
  const now = props.clock?.();

  const running = runningIds(run);
  // an enlarged pane, the help and a board in place of the detail pane have the whole of it: the panes give their rows back
  const overlay = ui.enlarged || ui.help || ui.board;
  const layout = computeLayout(size.columns, size.rows, {
    dock: props.board !== undefined,
    panes: overlay ? 0 : running.length,
  });
  // what is drawn follows the default step until a key is pressed
  const defaultSelected = run.steps.length === 0 ? undefined : defaultStep(run.steps);
  const viewed = ui.chosen || defaultSelected === undefined ? ui : { ...ui, selected: defaultSelected };
  const selectedStep = shownStep(run, viewed);
  const attempt = selectedStep === undefined ? undefined : attemptOf(selectedStep, viewed.attempt);
  const context: UiContext = {
    ...(defaultSelected === undefined ? {} : { defaultSelected }),
    attempts: selectedStep?.history.map((a) => a.attempt) ?? [],
    shownAttempt: selectedStep === undefined ? undefined : (attempt?.attempt ?? shownAttempt(selectedStep)),
    matchRows: matchRowsOf(run, viewed, layout.detailWidth, props.ascii),
    costLines: costLinesOf(run, layout.detailWidth, props.ascii),
    steps: run.steps.length,
    // rows as drawn (wrapped), the same count the screen scrolls by
    outputLines: outputLinesOf(run, viewed, layout.detailWidth, props.ascii),
    pageSize: Math.max(1, layout.detailRows - 3),
    attached: props.attached,
    docked: layout.dockWidth > 0,
    hasBoard: props.board !== undefined,
    reasoningLines: reasoningLinesOf(run, viewed, layout.detailWidth),
    panes: running,
    paneCap: layout.paneCap,
  };

  useInput((input, key) => {
    const press = keyName(input, key);
    if (press === undefined) {
      return;
    }
    if (ui.focus === 'board' && !ui.help && !ui.confirmQuit && !ui.searching) {
      const keyContext: BoardKeyContext = {
        pageSize: context.pageSize,
        ...(selectedStep === undefined ? {} : { stepId: selectedStep.id }),
      };
      if (boardKey(boardState, press, keyContext) !== undefined) {
        // from the latest state, not the one drawn: records folded in since then must not be lost
        setBoardState((latest) => boardKey(latest, press, keyContext) ?? latest);
        return;
      }
    }
    dispatch({ press, context });
  });

  // after the run changed, keep the selection and the scroll inside what exists
  useEffect(() => {
    dispatch({ clamp: context });
  }, [
    context.steps,
    context.outputLines,
    context.docked,
    context.reasoningLines,
    running.join(','),
    layout.paneCap,
    context.defaultSelected,
    context.costLines,
  ]);

  useEffect(() => {
    if (ui.quit !== 'none' && !reported.current) {
      reported.current = true;
      props.onFinish({ quit: ui.quit, run });
      if (props.embedded !== true) {
        exit();
      }
    }
  }, [ui.quit]);

  const pane: BoardPane | undefined = props.board === undefined ? undefined : { state: boardState, degraded };
  const screen = buildScreen(
    run,
    clampUi(ui, context),
    layout,
    { ascii: props.ascii, attached: props.attached, now },
    pane,
  );
  return h(ScreenView, { screen, layout, color: props.color, ascii: props.ascii });
}
