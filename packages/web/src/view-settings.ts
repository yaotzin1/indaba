/**
 * What a person chose to see on the Graph screen, kept in the browser as fixed words (specs/work-graph-screen-redesign,
 * AC-07). Storage that is blocked only means the choice lasts until the page is closed.
 */
import { COLOUR_MODES, type ColourMode } from './work-model.js';

export type { ColourMode } from './work-model.js';

const COLOUR_KEY = 'indaba.graph.colour';
const LINES_KEY = 'indaba.graph.allLines';

/** The stored colour mode; anything that is not one of the three is ignored and the package colour is used. */
export function readColourMode(): ColourMode {
  try {
    const stored = localStorage.getItem(COLOUR_KEY);
    return COLOUR_MODES.find((mode) => mode === stored) ?? 'package';
  } catch {
    return 'package';
  }
}

export function saveColourMode(mode: ColourMode): void {
  try {
    localStorage.setItem(COLOUR_KEY, mode);
  } catch {
    // Storage is blocked: the choice lasts until the page is closed.
  }
}

export function readAllLines(): boolean {
  try {
    return localStorage.getItem(LINES_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveAllLines(on: boolean): void {
  try {
    localStorage.setItem(LINES_KEY, on ? 'true' : 'false');
  } catch {
    // Storage is blocked: the choice lasts until the page is closed.
  }
}
