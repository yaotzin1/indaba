import type { BoardFileRecord, Logger, RunRecord, RunSummary } from '@indaba/engine';
import { buildHomeScreen, showsRunning } from '../home-screen.js';
import { type HomeContext, type HomeEvent, type HomeState, initialHome, reduceHome } from '../home-state.js';
import { computeLayout, HOME_PROPORTIONS, WORKFLOW_PROPORTIONS, wholeList } from '../layout.js';
import { type FlowEvent, isRunControlError, type RunControlPort } from '../run-flow.js';
import { buildFlowScreen, isDialog } from '../run-flow-screen.js';
import { isRegistryControlError, type ManageEvent, type RegistryControlPort } from '../workflows-flow.js';
import { buildManageScreen } from '../workflows-screen.js';
import {
  h,
  type ReactElement,
  useApp,
  useEffect,
  useInput,
  useReducer,
  useRef,
  useState,
  useWindowSize,
} from './adapter.js';
import { App, keyName } from './app.js';
import { ScreenView } from './view.js';

/** The records a run's dashboard follows. */
export interface RunFeed {
  readonly source: AsyncIterable<RunRecord>;
  readonly board?: AsyncIterable<BoardFileRecord>;
}

/** How often a start or a stop is looked at while it is waited for. */
export const DEFAULT_POLL_MS = 500;

export interface HomeAppProps {
  readonly listRuns: () => Promise<readonly RunSummary[]>;
  readonly openRun?: (runId: string, signal: AbortSignal) => RunFeed;
  /** Starts and stops runs; without it Home only lists and opens them. */
  readonly runs?: RunControlPort;
  /** Lists and changes the workflow registry; without it Home has no `w`. */
  readonly workflows?: RegistryControlPort;
  readonly pollMs?: number;
  readonly attached: boolean;
  readonly ascii: boolean;
  readonly color: boolean;
  readonly logger?: Logger;
  /** The time, for durations and the seven-day figures; without it neither is shown. */
  readonly clock?: (() => Date) | undefined;
  /** Called once, when the person quits. */
  readonly onFinish: (quit: Exclude<HomeState['quit'], 'none'>) => void;
}

type Action = { readonly event: HomeEvent; readonly context: HomeContext };

const reducer = (state: HomeState, action: Action): HomeState =>
  reduceHome(state, action.event, action.context);

interface Opened {
  readonly runId: string;
  readonly feed: RunFeed;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Home: the runs of the project, the picker that starts one, and the dashboard of the one the person opens. */
export function HomeApp(props: HomeAppProps): ReactElement {
  const { exit } = useApp();
  const size = useWindowSize();
  const [state, dispatch] = useReducer(reducer, undefined, initialHome);
  const [opened, setOpened] = useState<Opened | undefined>(undefined);
  const reported = useRef(false);
  const control = props.runs;
  const registry = props.workflows;
  const pollMs = props.pollMs ?? DEFAULT_POLL_MS;

  const listsWorkflows = state.manage !== undefined || state.flow !== undefined;
  const layout = listsWorkflows
    ? wholeList(computeLayout(size.columns, size.rows, WORKFLOW_PROPORTIONS))
    : computeLayout(size.columns, size.rows, HOME_PROPORTIONS);
  const isOwnedAndAlive = (runId: string): boolean =>
    control !== undefined &&
    state.owned.includes(runId) &&
    !state.stopping.includes(runId) &&
    control.isAlive(runId);
  // Read afresh at each key: a run that ended since the last drawing must not make quitting ask about it.
  const contextNow = (): HomeContext => ({
    attached: props.attached || state.unsure || state.owned.some(isOwnedAndAlive),
    canOpen: props.openRun !== undefined,
    pageSize: Math.max(1, layout.listRows - 1),
    canControl: control !== undefined,
    canManage: registry !== undefined,
    canStop: isOwnedAndAlive,
  });
  const context = contextNow();

  // once a second while a run on the screen is running, so its duration moves; never otherwise
  const [, setTick] = useState(0);
  const ticking =
    props.clock !== undefined &&
    state.open === undefined &&
    !listsWorkflows &&
    showsRunning(state, layout.listRows);
  useEffect(() => {
    if (!ticking) {
      return undefined;
    }
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [ticking]);

  // Fetch the list for each generation. An answer that arrives after the person left, or after a newer fetch began,
  // is dropped here and, as a second guard, by the reducer.
  useEffect(() => {
    let current = true;
    const generation = state.generation;
    void Promise.resolve()
      .then(() => props.listRuns())
      .then(
        (runs) => {
          if (current) {
            dispatch({ event: { runs, generation }, context });
          }
        },
        (error: unknown) => {
          if (current) {
            props.logger?.info('tui.home', 'the list of runs could not be read', { generation });
            dispatch({ event: { failed: messageOf(error), generation }, context });
          }
        },
      );
    return () => {
      current = false;
    };
  }, [state.generation]);

  // Does what the dialog in front of Home asked for, once per ask. Leaving the screen, or the dialog asking for the next
  // thing, disposes the timer and drops an answer that is late, so nothing runs after the screen is gone.
  useEffect(() => {
    const flow = state.flow;
    if (flow === undefined || flow.effect === undefined || control === undefined) {
      return undefined;
    }
    const effect = flow.effect;
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const send = (event: FlowEvent): void => {
      if (current) {
        dispatch({ event: { flow: event }, context });
      }
    };
    const later = (action: () => FlowEvent, failed: (message: string) => FlowEvent): void => {
      timer = setTimeout(() => {
        try {
          send(action());
        } catch (error) {
          send(failed(messageOf(error)));
        }
      }, pollMs);
    };
    switch (effect.type) {
      case 'list':
        void Promise.resolve()
          .then(() => control.list())
          .then(
            (listed) => send({ listed }),
            (error: unknown) => send({ listFailed: messageOf(error) }),
          );
        break;
      case 'readiness': {
        // A control with no readiness has nothing to report; the start goes ahead as it always did (C-04).
        const ask = control.readiness;
        if (ask === undefined) {
          send({ readiness: { items: [], criticalMissing: 0, needsConfirmation: 0 } });
          break;
        }
        void Promise.resolve()
          .then(() => ask.call(control, effect.request))
          .then(
            (report) => send({ readiness: report }),
            (error: unknown) => send({ readinessFailed: messageOf(error) }),
          );
        break;
      }
      case 'start':
        props.logger?.info('tui.home', 'a run is being started', { workflowId: effect.request.workflowId });
        void Promise.resolve()
          .then(() => control.start(effect.request))
          .then(
            (started) => send({ started }),
            (error: unknown) =>
              send(isRunControlError(error) ? { refused: error } : { threw: messageOf(error) }),
          );
        break;
      case 'poll':
        later(
          () => ({ status: control.startStatus(effect.startId) }),
          (threw) => ({ threw }),
        );
        break;
      case 'stop':
        props.logger?.info('tui.home', 'a run is being stopped', { runId: effect.runId });
        try {
          send({ stopped: control.stop(effect.runId) });
        } catch (error) {
          send({ stopThrew: messageOf(error) });
        }
        break;
      case 'pollStop':
        later(
          () => ({ alive: control.isAlive(effect.runId) }),
          (stopThrew) => ({ stopThrew }),
        );
        break;
    }
    return () => {
      current = false;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    };
  }, [state.flow?.seq]);

  // Does what the workflow list's screen asked for, once per ask; a late answer is dropped.
  useEffect(() => {
    const manage = state.manage;
    if (manage === undefined || manage.effect === undefined || registry === undefined) {
      return undefined;
    }
    const effect = manage.effect;
    let current = true;
    const send = (event: ManageEvent): void => {
      if (current) {
        dispatch({ event: { manage: event }, context });
      }
    };
    const answer = <T>(call: () => Promise<T>, done: (value: T) => ManageEvent): void => {
      void Promise.resolve()
        .then(call)
        .then(
          (value) => send(done(value)),
          (error: unknown) =>
            send(isRegistryControlError(error) ? { refused: error } : { threw: messageOf(error) }),
        );
    };
    // One record for each change, with ids and no free text: a name, a tag or a path typed by the person is not logged.
    switch (effect.type) {
      case 'list':
        answer(
          () => registry.list(),
          (listed) => ({ listed }),
        );
        break;
      case 'scan':
        props.logger?.info('tui.workflows', 'the folders are being looked at again', { action: 'scan' });
        answer(
          () => registry.scan(),
          (scanned) => ({ scanned }),
        );
        break;
      case 'annotate':
        props.logger?.info('tui.workflows', 'an entry is being changed', {
          action: 'annotate',
          id: effect.id,
        });
        answer(
          () => registry.annotate(effect.id, effect.request),
          (annotated) => ({ annotated }),
        );
        break;
      case 'bulk':
        props.logger?.info('tui.workflows', 'entries are being changed', {
          action: 'bulk',
          count: effect.items.length,
        });
        answer(
          async () => {
            // one at a time, so the registry's own file is never written by two calls at once
            let done = 0;
            let failed = 0;
            let why: string | undefined;
            for (const item of effect.items) {
              try {
                await registry.annotate(item.id, item.request);
                done += 1;
              } catch (error) {
                failed += 1;
                why ??= messageOf(error);
              }
            }
            return { done, failed, why };
          },
          (bulked) => ({ bulked }),
        );
        break;
      case 'copy':
        props.logger?.info('tui.workflows', 'an entry is being copied', {
          action: 'copy',
          id: effect.id,
          rootId: effect.request.rootId,
        });
        answer(
          () => registry.copy(effect.id, effect.request),
          (copied) => ({ copied }),
        );
        break;
      case 'remove':
        props.logger?.info('tui.workflows', 'an entry is being taken off the list', {
          action: 'remove',
          id: effect.id,
        });
        answer(
          () => registry.remove(effect.id),
          () => ({ removed: true }),
        );
        break;
      case 'resolveRoot':
        answer(
          () => registry.resolveRoot(effect.request),
          (resolved) => ({ resolved }),
        );
        break;
      case 'addRoot':
        props.logger?.info('tui.workflows', 'a folder is being added', { action: 'addRoot' });
        answer(
          () => registry.addRoot(effect.request),
          (rootAdded) => ({ rootAdded }),
        );
        break;
    }
    return () => {
      current = false;
    };
  }, [state.manage?.seq]);

  // Open the run the person chose; leaving it stops following it.
  useEffect(() => {
    const runId = state.open;
    if (runId === undefined || props.openRun === undefined) {
      return undefined;
    }
    const controller = new AbortController();
    try {
      setOpened({ runId, feed: props.openRun(runId, controller.signal) });
    } catch {
      // no text of the failure: it may carry a path or a credential, and the screen does not need it
      props.logger?.info('tui.home', 'a run could not be opened');
      dispatch({ event: { left: true }, context });
    }
    return () => {
      controller.abort();
      setOpened(undefined);
    };
  }, [state.open]);

  useInput(
    (input, key) => {
      const press = keyName(input, key);
      if (press !== undefined) {
        dispatch({ event: { press }, context: contextNow() });
      }
    },
    { isActive: state.open === undefined },
  );

  // Leaving: `detach` lets the runs started here go on, `cancel` stops them and waits (and stays if that fails).
  useEffect(() => {
    if (state.quit === 'none' || reported.current) {
      return;
    }
    const quit = state.quit;
    const finish = (): void => {
      if (!reported.current) {
        reported.current = true;
        props.onFinish(quit);
        exit();
      }
    };
    if (quit === 'cancel' && control !== undefined) {
      props.logger?.info('tui.home', 'the runs started here are being stopped');
      void control.stopAll().then(finish, (error: unknown) => {
        props.logger?.info('tui.home', 'the runs could not be stopped');
        dispatch({ event: { quitFailed: `The runs could not be stopped: ${messageOf(error)}` }, context });
      });
      return;
    }
    if (control !== undefined) {
      try {
        control.detach();
      } catch {
        props.logger?.info('tui.home', 'the runs could not be released');
      }
    }
    finish();
  }, [state.quit]);

  if (state.open !== undefined && opened !== undefined && opened.runId === state.open) {
    const runId = opened.runId;
    return h(App, {
      key: runId,
      source: opened.feed.source,
      ...(opened.feed.board === undefined ? {} : { board: opened.feed.board }),
      // a run started here asks what to do with it when the dashboard is left; one started elsewhere never does
      attached: isOwnedAndAlive(runId),
      ascii: props.ascii,
      color: props.color,
      embedded: true,
      ...(props.clock === undefined ? {} : { clock: props.clock }),
      ...(props.logger === undefined ? {} : { logger: props.logger }),
      onFinish: (result) => {
        if (result.quit === 'cancel' && control !== undefined) {
          // asked to stop: leaving Home right after must not ask about a run that is already ending
          dispatch({ event: { stopRequested: runId }, context });
          try {
            control.stop(runId);
          } catch {
            props.logger?.info('tui.home', 'a run could not be stopped');
          }
        }
        dispatch({ event: { left: true }, context });
      },
    });
  }
  if (state.manage !== undefined) {
    return h(ScreenView, {
      screen: buildManageScreen(state.manage, layout, { ascii: props.ascii }),
      layout,
      color: props.color,
      ascii: props.ascii,
      ...(state.manage.kind !== 'list' && layout.mode !== 'too-small' ? { dialog: true } : {}),
    });
  }
  if (state.flow !== undefined) {
    const screen = buildFlowScreen(state.flow, layout, { ascii: props.ascii });
    return h(ScreenView, {
      screen,
      layout,
      color: props.color,
      ascii: props.ascii,
      ...(isDialog(state.flow) && layout.mode !== 'too-small' ? { dialog: true } : {}),
    });
  }
  const screen = buildHomeScreen(state, layout, {
    ascii: props.ascii,
    canOpen: context.canOpen,
    canControl: context.canControl === true,
    canManage: registry !== undefined,
    canStop: isOwnedAndAlive,
    ...(props.clock === undefined ? {} : { now: props.clock() }),
  });
  return h(ScreenView, { screen, layout, color: props.color, ascii: props.ascii });
}
