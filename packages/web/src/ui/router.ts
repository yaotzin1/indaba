import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Where the person is: the only state the page keeps of its own, and it lives in the address so a reload or a shared
 * link opens the same thing (C-05). Two screens in delivery step 1, and the Settings screen of logging.
 */
export type Route =
  | { readonly name: 'runs' }
  | { readonly name: 'run'; readonly runId: string; readonly step: string | undefined }
  | { readonly name: 'settings' }
  /** The work graph (specs/work-graph-web); `root` is which of the server's folders, kept in the address. */
  | { readonly name: 'graph'; readonly root: number }
  /** A workflow file; `view` opens it on that tab instead of the form (the Workflows screen's Edit and View source). */
  | { readonly name: 'workflow'; readonly workflowId: string; readonly view?: 'graph' | 'source' }
  /** A new workflow that is not a file yet (specs/assistant-goal-first). No workflow id is `new`. */
  | { readonly name: 'new' }
  /** The Workflows screen (specs/web-app-registry); `showHidden` is its Show hidden choice, kept in the address. */
  | { readonly name: 'workflows'; readonly showHidden: boolean }
  | { readonly name: 'missing' };

const SEGMENT = /^[A-Za-z0-9._-]{1,200}$/;

function decode(part: string): string | undefined {
  try {
    const text = decodeURIComponent(part);
    return SEGMENT.test(text) ? text : undefined;
  } catch {
    return undefined;
  }
}

export function parseRoute(pathname: string, search: string): Route {
  const parts = pathname.split('/').filter((part) => part !== '');
  if (parts.length === 0 || (parts.length === 1 && parts[0] === 'runs')) {
    return { name: 'runs' };
  }
  if (parts.length === 1 && parts[0] === 'settings') {
    return { name: 'settings' };
  }
  if (parts.length === 1 && parts[0] === 'graph') {
    const wanted = new URLSearchParams(search).get('root') ?? '';
    return { name: 'graph', root: /^\d{1,4}$/.test(wanted) ? Number(wanted) : 0 };
  }
  if (parts.length === 1 && parts[0] === 'workflows') {
    return { name: 'workflows', showHidden: new URLSearchParams(search).get('hidden') === '1' };
  }
  if (parts.length === 2 && parts[0] === 'workflows' && parts[1] === 'new') {
    return { name: 'new' };
  }
  if (parts.length === 2 && parts[0] === 'workflows') {
    const workflowId = decode(parts[1] ?? '');
    if (workflowId === undefined) {
      return { name: 'missing' };
    }
    const view = new URLSearchParams(search).get('view');
    return view === 'graph' || view === 'source'
      ? { name: 'workflow', workflowId, view }
      : { name: 'workflow', workflowId };
  }
  if (parts.length === 2 && parts[0] === 'runs') {
    const runId = decode(parts[1] ?? '');
    if (runId === undefined) {
      return { name: 'missing' };
    }
    const wanted = new URLSearchParams(search).get('step');
    const step = wanted === null ? undefined : decode(wanted);
    return { name: 'run', runId, step };
  }
  return { name: 'missing' };
}

export function hrefOf(route: Route): string {
  switch (route.name) {
    case 'runs':
    case 'missing':
      return '/';
    case 'settings':
      return '/settings';
    case 'graph':
      return route.root === 0 ? '/graph' : `/graph?root=${route.root}`;
    case 'workflows':
      return route.showHidden ? '/workflows?hidden=1' : '/workflows';
    case 'new':
      return '/workflows/new';
    case 'workflow':
      return `/workflows/${encodeURIComponent(route.workflowId)}${route.view === undefined ? '' : `?view=${route.view}`}`;
    case 'run':
      return `/runs/${encodeURIComponent(route.runId)}${
        route.step === undefined ? '' : `?step=${encodeURIComponent(route.step)}`
      }`;
  }
}

export type Navigate = (route: Route, options?: { readonly replace?: boolean }) => void;

export interface Place {
  readonly pathname: string;
  readonly search: string;
}

export interface Navigator {
  readonly location: Place;
  /** Asks the person a yes-or-no question; a browser's `window.confirm`. */
  confirm?(message: string): boolean;
  readonly history: Pick<History, 'pushState' | 'replaceState'>;
  addEventListener(type: 'popstate', listener: () => void): void;
  removeEventListener(type: 'popstate', listener: () => void): void;
}

/** The route of the address bar, and a way to change it that Back and Forward follow. */
export function useRoute(win: Navigator, mayLeave?: () => boolean): readonly [Route, Navigate] {
  const read = useCallback(() => parseRoute(win.location.pathname, win.location.search), [win]);
  const [route, setRoute] = useState<Route>(read);

  // The address of the screen that is shown, to put back when the person decides to stay.
  const shown = useRef(hrefOf(route));
  shown.current = hrefOf(route);
  useEffect(() => {
    const onPop = (): void => {
      const next = read();
      if (hrefOf(next) !== shown.current && mayLeave?.() === false) {
        win.history.pushState(null, '', shown.current);
        return;
      }
      setRoute(next);
    };
    win.addEventListener('popstate', onPop);
    return () => win.removeEventListener('popstate', onPop);
  }, [win, read, mayLeave]);

  const navigate = useCallback<Navigate>(
    (next, options) => {
      const href = hrefOf(next);
      // Going where the page already is adds no history entry: a link inside a clickable row fires both, and Back
      // would otherwise need two presses to leave a run.
      if (options?.replace === true || href === `${win.location.pathname}${win.location.search}`) {
        win.history.replaceState(null, '', href);
      } else {
        win.history.pushState(null, '', href);
      }
      setRoute(next);
    },
    [win],
  );
  return [route, navigate];
}

/** A click that should stay in the page: a plain left click, with no key held that asks for a new tab or window. */
export function isPlainClick(event: {
  readonly button: number;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}
