import type { Store } from './ui/theme.js';

/** Which way the steps of the graph run: left to right in wrapped rows, or top to bottom. */
export type GraphDirection = 'horizontal' | 'vertical';

/** What a person chose for the graph. The direction is absent until they choose one. */
export interface ViewSettings {
  readonly direction?: GraphDirection;
  readonly grid: boolean;
}

const KEY = 'indaba.graph-view';

export const DEFAULT_VIEW_SETTINGS: ViewSettings = { grid: true };

/**
 * The stored choices, read defensively: a missing, unreadable or refused store, a value that is not JSON and any part
 * that is not a known word reads as the default (specs/graph-view-controls, AC-02, AC-03).
 */
export function readViewSettings(store: Store | undefined): ViewSettings {
  try {
    const raw = store?.getItem(KEY);
    if (raw === null || raw === undefined) {
      return DEFAULT_VIEW_SETTINGS;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return DEFAULT_VIEW_SETTINGS;
    }
    const direction: unknown = Reflect.get(parsed, 'direction');
    const grid: unknown = Reflect.get(parsed, 'grid');
    return {
      ...(direction === 'horizontal' || direction === 'vertical' ? { direction } : {}),
      grid: grid !== false,
    };
  } catch {
    return DEFAULT_VIEW_SETTINGS;
  }
}

/** Keeps the choices for this browser; a store that refuses them means they last until the page is closed. */
export function writeViewSettings(store: Store | undefined, settings: ViewSettings): void {
  try {
    store?.setItem(
      KEY,
      JSON.stringify({
        ...(settings.direction === undefined ? {} : { direction: settings.direction }),
        grid: settings.grid,
      }),
    );
  } catch {
    // Storage is blocked: the choice lasts until the page is closed.
  }
}

/** The direction in force: the person's choice, else vertical on a narrow screen and horizontal on a wide one. */
export function effectiveDirection(settings: ViewSettings, narrow: boolean): GraphDirection {
  return settings.direction ?? (narrow ? 'vertical' : 'horizontal');
}
