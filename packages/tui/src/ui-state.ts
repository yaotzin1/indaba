/**
 * The screen's own state: which step is selected, how far the output is scrolled, which pane has the arrow keys,
 * and whether a question about quitting is open. Pure: a key press and the sizes in, the next state out.
 */
export interface UiState {
  readonly selected: number;
  /** Lines scrolled back from the newest output; 0 is the bottom. */
  readonly scroll: number;
  /** Stay at the newest output as it arrives. */
  readonly follow: boolean;
  readonly focus: 'list' | 'detail' | 'board';
  /** The board pane takes the place of the detail pane (`b`). */
  readonly board: boolean;
  readonly help: boolean;
  /** The "detach or cancel?" question is open (only for a run the screen started). */
  readonly confirmQuit: boolean;
  /** What the person chose to do with the screen. `none` means keep going. */
  readonly quit: 'none' | 'close' | 'detach' | 'cancel';
  /** What the detail pane shows: the step's output, its reasoning (`r`), or the run's cost (`c`); `o` goes back. */
  readonly panel: 'output' | 'reasoning' | 'cost';
  /** Lines of reasoning scrolled back; each view keeps its own place. */
  readonly reasoningScroll: number;
  /** The id of the step of the focused pane (a pane is drawn for each running step). A step's id, never an index. */
  readonly pane: string | undefined;
  /** The first running step drawn, when more are running than the panes have room for. */
  readonly paneOffset: number;
  /** The focused pane takes the whole detail pane (`Enter` or `z`), until `Esc`. */
  readonly enlarged: boolean;
  /** One fixed line of news (the enlarged step is no longer running); it goes with the next key. */
  readonly notice: string | undefined;
  /** Replies are shown as the agent wrote them, not drawn from their Markdown (`m`). Off by default. */
  readonly source: boolean;
  /** A key was pressed, so the selection no longer follows the step to show by default. */
  readonly chosen: boolean;
  /** The attempt of the selected step that is shown; undefined is the default one. */
  readonly attempt: number | undefined;
  /** Long output lines are wrapped (`w`); otherwise they are cut at the edge. */
  readonly wrap: boolean;
  /** What is searched for in the output (`/`), and whether keys are typed into it. */
  readonly search: string;
  readonly searching: boolean;
  /** Which matching line `n` and `N` are on, from 0. */
  readonly match: number;
  /** Rows of the cost panel scrolled down. */
  readonly costScroll: number;
}

/** The longest search of the output. */
export const MAX_OUTPUT_SEARCH = 60;

/** A key press, named so that nothing here depends on Ink. */
export type KeyName =
  | 'up'
  | 'down'
  | 'pageup'
  | 'pagedown'
  | 'home'
  | 'end'
  | 'tab'
  | 'shift-tab'
  | 'escape'
  | 'enter'
  | 'backspace'
  | 'ctrl-c'
  | { readonly char: string };

export interface UiContext {
  readonly steps: number;
  /** Lines of output the selected step has. */
  readonly outputLines: number;
  /** Rows of the detail pane's body, for paging. */
  readonly pageSize: number;
  /** The screen started the run, so quitting must ask what to do with it. */
  readonly attached: boolean;
  /** The board is docked beside the other panes, so it is always showing and `b` only moves the arrow keys to it. */
  readonly docked?: boolean;
  /** Lines of reasoning the shown step has, as drawn (wrapped). */
  readonly reasoningLines?: number;
  /** The run has a board, so the board is a stop of Tab. Absent counts as true. */
  readonly hasBoard?: boolean;
  /** The ids of the running steps, in the order of the run: the steps that have a pane. */
  readonly panes?: readonly string[];
  /** How many panes fit in the block at this size. */
  readonly paneCap?: number;
  /** The step to select while the person has chosen none. */
  readonly defaultSelected?: number;
  /** The attempt numbers of the selected step, oldest first, and the one shown when none was chosen. */
  readonly attempts?: readonly number[];
  readonly shownAttempt?: number | undefined;
  /** The rows of the output, as drawn, where a matching line starts. */
  readonly matchRows?: readonly number[];
  /** Rows the cost panel takes. */
  readonly costLines?: number;
}

export function initialUi(): UiState {
  return {
    selected: 0,
    scroll: 0,
    follow: true,
    focus: 'list',
    board: false,
    help: false,
    confirmQuit: false,
    quit: 'none',
    panel: 'output',
    reasoningScroll: 0,
    pane: undefined,
    paneOffset: 0,
    enlarged: false,
    notice: undefined,
    source: false,
    chosen: false,
    attempt: undefined,
    wrap: true,
    search: '',
    searching: false,
    match: 0,
    costScroll: 0,
  };
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), Math.max(low, high));
}

/** Keeps the selection and the scroll inside what exists now, after the run changed. */
export function clampUi(ui: UiState, context: UiContext): UiState {
  const followed = followDefault(ui, context);
  return followed === ui ? clampRest(ui, context) : clampRest(followed, context);
}

/** Until a key is pressed the selection is the step to show by default, which moves as the run does. */
function followDefault(ui: UiState, context: UiContext): UiState {
  if (ui.chosen || context.defaultSelected === undefined || context.defaultSelected === ui.selected) {
    return ui;
  }
  return { ...ui, selected: context.defaultSelected, scroll: 0, reasoningScroll: 0, follow: true };
}

function clampRest(ui: UiState, context: UiContext): UiState {
  const selected = clamp(ui.selected, 0, context.steps - 1);
  const scroll = clamp(ui.scroll, 0, context.outputLines - 1);
  // the terminal was made narrower: a board that is neither docked nor open cannot hold the arrow keys
  let focus = ui.focus === 'board' && context.docked !== true && !ui.board ? 'list' : ui.focus;
  const reasoningScroll = clamp(ui.reasoningScroll, 0, (context.reasoningLines ?? 0) - 1);
  let pane = ui.pane;
  let paneOffset = ui.paneOffset;
  let enlarged = ui.enlarged;
  let notice = ui.notice;
  if (context.panes !== undefined) {
    const running = context.panes;
    if (pane !== undefined && !running.includes(pane)) {
      pane = undefined;
    }
    if (enlarged && pane === undefined) {
      // the step it showed is no longer running: say so once, and give the keys back to the list
      enlarged = false;
      // not "finished": a step that retries or waits is no longer running either, and the line must be true of all of them
      notice = 'step is no longer running';
      focus = 'list';
    }
    paneOffset = clamp(paneOffset, 0, running.length - (context.paneCap ?? running.length));
  }
  // the board is shown in place of the detail exactly while it has the keys and is not docked (a resize can leave them apart)
  const board = context.docked === true ? false : focus === 'board';
  const costScroll = clamp(ui.costScroll, 0, (context.costLines ?? 0) - 1);
  const match = clamp(ui.match, 0, (context.matchRows?.length ?? ui.match + 1) - 1);
  return selected === ui.selected &&
    costScroll === ui.costScroll &&
    match === ui.match &&
    scroll === ui.scroll &&
    focus === ui.focus &&
    board === ui.board &&
    reasoningScroll === ui.reasoningScroll &&
    pane === ui.pane &&
    paneOffset === ui.paneOffset &&
    enlarged === ui.enlarged &&
    notice === ui.notice
    ? ui
    : {
        ...ui,
        selected,
        scroll,
        focus,
        board,
        reasoningScroll,
        pane,
        paneOffset,
        enlarged,
        notice,
        costScroll,
        match,
      };
}

function select(ui: UiState, to: number, context: UiContext): UiState {
  const selected = clamp(to, 0, context.steps - 1);
  // a different step starts at its newest output and its newest reasoning
  return selected === ui.selected
    ? ui
    : { ...ui, selected, scroll: 0, reasoningScroll: 0, follow: true, attempt: undefined, match: 0 };
}

function scrollBy(ui: UiState, lines: number, context: UiContext): UiState {
  if (ui.panel === 'cost') {
    // read from the top: "back" is up
    return { ...ui, costScroll: clamp(ui.costScroll - lines, 0, (context.costLines ?? 0) - 1) };
  }
  if (ui.panel === 'reasoning') {
    return {
      ...ui,
      reasoningScroll: clamp(ui.reasoningScroll + lines, 0, (context.reasoningLines ?? 0) - 1),
    };
  }
  const scroll = clamp(ui.scroll + lines, 0, context.outputLines - 1);
  return { ...ui, scroll, follow: scroll === 0 };
}

/** Moves the focus of the panes by `by`, and the window of them to keep it in sight. Nothing to focus: nothing changes. */
function movePane(ui: UiState, by: number, context: UiContext): UiState {
  const running = context.panes ?? [];
  // with no room for panes (a small terminal) nothing is drawn to move between; an enlarged pane has no block of them either
  if (running.length === 0 || (!ui.enlarged && context.paneCap === 0)) {
    return ui;
  }
  const at = ui.pane === undefined ? -1 : running.indexOf(ui.pane);
  const next = clamp(at < 0 ? (by > 0 ? 0 : running.length - 1) : at + by, 0, running.length - 1);
  const cap = Math.max(1, context.paneCap ?? running.length);
  const paneOffset =
    next < ui.paneOffset ? next : next >= ui.paneOffset + cap ? next - cap + 1 : ui.paneOffset;
  const pane = running[next];
  if (pane === ui.pane && paneOffset === ui.paneOffset) {
    return ui;
  }
  // moving between panes is not reading another step: the place in the selected one is kept, unless the pane is enlarged and
  // another step takes its place
  return ui.enlarged ? { ...ui, pane, paneOffset, scroll: 0, follow: true } : { ...ui, pane, paneOffset };
}

/** The areas Tab visits, in order, the same at every width (specs/tui-pane-focus, AC-02). */
export function areaOrder(context: Pick<UiContext, 'hasBoard'>): ReadonlyArray<UiState['focus']> {
  return context.hasBoard === false ? ['list', 'detail'] : ['list', 'detail', 'board'];
}

/**
 * Gives the arrow keys to an area. Where the board is not docked it has no place of its own, so it is shown in place of the
 * detail while it has the keys and the detail comes back when they leave.
 */
function focusOn(ui: UiState, focus: UiState['focus'], docked: boolean): UiState {
  return docked ? { ...ui, focus } : { ...ui, focus, board: focus === 'board' };
}

/** Tab (`step` 1) and Shift-Tab (`step` -1) move the arrow keys to the next area, wrapping round. */
function nextFocus(ui: UiState, context: UiContext, step: 1 | -1): UiState {
  const order = areaOrder(context);
  // the message of a run without a board (`b`) holds the keys on the board, which is not a stop: it counts as the last one
  const found = order.indexOf(ui.focus);
  const at = found === -1 ? order.length - 1 : found;
  const next = order[(at + step + order.length) % order.length] ?? 'list';
  return focusOn(ui, next, context.docked === true);
}

/** A key press and the sizes in, the next state out. A line of news lasts until the next key. */
export function reduceUi(ui: UiState, press: KeyName, context: UiContext): UiState {
  const heard = followDefault(ui.notice === undefined ? ui : { ...ui, notice: undefined }, context);
  const next = reduceKey(heard, press, context);
  // only a screen that has a default to follow needs to remember that the person took over
  return next.chosen || context.defaultSelected === undefined ? next : { ...next, chosen: true };
}

/** Scrolls so that the current match is in the middle of the output. */
function toMatch(ui: UiState, match: number, context: UiContext): UiState {
  const at = context.matchRows?.[match];
  if (at === undefined) {
    return { ...ui, match: 0 };
  }
  const half = Math.floor(context.pageSize / 2);
  const scroll = clamp(context.outputLines - 1 - at - half, 0, context.outputLines - context.pageSize);
  return { ...ui, match, scroll, follow: scroll === 0 };
}

/** A key while the output search is being typed. */
function typedSearch(ui: UiState, press: KeyName, context: UiContext): UiState {
  if (press === 'enter') {
    return toMatch({ ...ui, searching: false }, 0, context);
  }
  if (press === 'escape') {
    return { ...ui, searching: false, search: '', match: 0 };
  }
  if (press === 'backspace') {
    return { ...ui, search: Array.from(ui.search).slice(0, -1).join(''), match: 0 };
  }
  if (typeof press !== 'object') {
    return ui;
  }
  const added = Array.from(press.char)
    .filter((c) => {
      const code = c.codePointAt(0) ?? 0;
      return code >= 0x20 && !(code >= 0x7f && code <= 0x9f);
    })
    .join('');
  const search = Array.from(ui.search + added)
    .slice(0, MAX_OUTPUT_SEARCH)
    .join('');
  return added === '' ? ui : { ...ui, search, match: 0 };
}

/** Shows the attempt before or after the one shown. */
function moveAttempt(ui: UiState, by: number, context: UiContext): UiState {
  const attempts = context.attempts ?? [];
  const at = attempts.indexOf(ui.attempt ?? context.shownAttempt ?? -1);
  const next = attempts[clamp(at + by, 0, attempts.length - 1)];
  return at < 0 || next === undefined || next === attempts[at]
    ? ui
    : { ...ui, attempt: next, scroll: 0, follow: true, match: 0 };
}

function reduceKey(ui: UiState, press: KeyName, context: UiContext): UiState {
  if (ui.confirmQuit) {
    if (typeof press === 'object') {
      if (press.char === 'd') {
        return { ...ui, quit: 'detach' };
      }
      if (press.char === 'c') {
        return { ...ui, quit: 'cancel' };
      }
      if (press.char === 'n') {
        return { ...ui, confirmQuit: false };
      }
      return ui;
    }
    return press === 'escape' ? { ...ui, confirmQuit: false } : ui;
  }

  if (ui.searching && press !== 'ctrl-c') {
    return typedSearch(ui, press, context);
  }

  if (press === 'ctrl-c' || (typeof press === 'object' && press.char === 'q')) {
    return context.attached ? { ...ui, confirmQuit: true } : { ...ui, quit: 'close' };
  }
  if (press === 'escape') {
    if (ui.help) {
      return { ...ui, help: false };
    }
    if (ui.search !== '') {
      return { ...ui, search: '', match: 0 };
    }
    if (ui.panel === 'cost') {
      return { ...ui, panel: 'output' };
    }
    if (ui.enlarged) {
      return { ...ui, enlarged: false, focus: 'list', scroll: 0, follow: true };
    }
    if (context.docked === true) {
      return ui.focus === 'board' ? { ...ui, focus: 'list' } : ui;
    }
    return ui.board ? { ...ui, board: false, focus: 'detail' } : ui;
  }
  const char = typeof press === 'object' ? press.char : undefined;
  if (
    ui.enlarged &&
    (char === 'b' || char === '?' || char === 'h' || char === 'r' || char === 'o' || char === 'c')
  ) {
    // the enlarged pane has the screen: no board, help or other view until it is put back
    return ui;
  }
  if (char === '[' || char === ']') {
    return ui.help ? ui : movePane(ui, char === ']' ? 1 : -1, context);
  }
  if ((press === 'enter' || char === 'z') && !ui.help) {
    const running = context.panes ?? [];
    const pane = ui.pane !== undefined && running.includes(ui.pane) ? ui.pane : running[0];
    if (pane === undefined || ui.enlarged) {
      return ui;
    }
    return { ...ui, pane, enlarged: true, focus: 'detail', scroll: 0, follow: true, board: false };
  }
  if (char === 'm' && !ui.help) {
    return { ...ui, source: !ui.source };
  }
  if (char === 'r' && !ui.help) {
    return { ...ui, panel: 'reasoning' };
  }
  if (char === 'o' && !ui.help) {
    return { ...ui, panel: 'output' };
  }
  if (char === 'c' && !ui.help) {
    return ui.panel === 'cost'
      ? { ...ui, panel: 'output' }
      : { ...focusOn(ui, 'detail', context.docked === true), panel: 'cost', costScroll: 0 };
  }
  if ((char === ',' || char === '.') && !ui.help) {
    return moveAttempt(ui, char === '.' ? 1 : -1, context);
  }
  if (char === 'w' && !ui.help) {
    return { ...ui, wrap: !ui.wrap, scroll: 0, follow: true, match: 0 };
  }
  if (char === '/' && !ui.help) {
    const focused = ui.enlarged ? ui : focusOn(ui, 'detail', context.docked === true);
    return { ...focused, panel: 'output', searching: true, search: '', match: 0 };
  }
  if ((char === 'n' || char === 'N') && ui.search !== '' && !ui.help) {
    const count = context.matchRows?.length ?? 0;
    return count === 0 ? ui : toMatch(ui, (ui.match + (char === 'n' ? 1 : count - 1)) % count, context);
  }
  if (press === 'tab' || press === 'shift-tab') {
    return ui.enlarged ? ui : nextFocus(ui, context, press === 'tab' ? 1 : -1);
  }
  if (typeof press === 'object' && press.char === 'b' && !ui.help) {
    if (context.docked === true) {
      return { ...ui, focus: ui.focus === 'board' ? 'list' : 'board' };
    }
    return ui.board ? { ...ui, board: false, focus: 'detail' } : { ...ui, board: true, focus: 'board' };
  }
  if (press === 'up' || (typeof press === 'object' && press.char === 'k')) {
    return ui.focus === 'list'
      ? select(ui, ui.selected - 1, context)
      : ui.focus === 'board'
        ? ui
        : scrollBy(ui, 1, context);
  }
  if (press === 'down' || (typeof press === 'object' && press.char === 'j')) {
    return ui.focus === 'list'
      ? select(ui, ui.selected + 1, context)
      : ui.focus === 'board'
        ? ui
        : scrollBy(ui, -1, context);
  }
  // an enlarged pane has the screen: the step list behind it, and its follow mode, are not changed from here
  if (
    ui.enlarged &&
    (press === 'home' ||
      press === 'end' ||
      (typeof press === 'object' && (press.char === 'g' || press.char === 'G' || press.char === 'f')))
  ) {
    return ui;
  }
  if (press === 'home' || (typeof press === 'object' && press.char === 'g')) {
    return select(ui, 0, context);
  }
  if (press === 'end' || (typeof press === 'object' && press.char === 'G')) {
    return select(ui, context.steps - 1, context);
  }
  if (press === 'pageup' || (typeof press === 'object' && press.char === 'u')) {
    return scrollBy(ui, Math.max(1, context.pageSize), context);
  }
  if (press === 'pagedown' || (typeof press === 'object' && press.char === 'd')) {
    return scrollBy(ui, -Math.max(1, context.pageSize), context);
  }
  if (typeof press === 'object' && press.char === 'f') {
    return ui.follow ? { ...ui, follow: false } : { ...ui, follow: true, scroll: 0 };
  }
  if (typeof press === 'object' && (press.char === '?' || press.char === 'h')) {
    return { ...ui, help: !ui.help };
  }
  return ui;
}
