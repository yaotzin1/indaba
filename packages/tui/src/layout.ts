/** How the screen is divided. Pure: it depends on the size of the terminal and on the screen's proportions. */
export interface Layout {
  /** `split`: the steps beside the detail; `stacked`: one above the other; `too-small`: only a notice. */
  readonly mode: 'split' | 'stacked' | 'too-small';
  readonly columns: number;
  readonly rows: number;
  /** Inner width of the list and of the detail pane: borders and padding are not counted. */
  readonly listWidth: number;
  readonly detailWidth: number;
  /** Rows of each pane's body (header, footer, strip and borders are already taken off). */
  readonly listRows: number;
  readonly detailRows: number;
  /** Inner width and rows of the board docked beside the detail pane; 0 when the board is not docked. */
  readonly dockWidth: number;
  readonly dockRows: number;
  /**
   * Rows of the block of panes of the running steps, drawn above the detail pane (specs/tui-agent-panes). They are already
   * taken off `detailRows`, with one row for the line under them. 0 when no step runs or there is no room.
   */
  readonly paneRows: number;
  /** How many panes of four rows fit in `paneRows`. */
  readonly paneCap: number;
  /** 1 when the panes are framed and so have titles (from {@link TITLE_MIN_ROWS} rows), else 0. */
  readonly titleRows: number;
  /** The panes have borders. */
  readonly framed: boolean;
  /** Rows of a summary strip above the panes; 0 when there is none. */
  readonly stripRows: number;
  /** Inner width and rows of a dialog, which takes the whole screen. */
  readonly dialogWidth: number;
  readonly dialogRows: number;
}

export interface LayoutOptions {
  readonly dock?: boolean;
  readonly panes?: number;
  /** `false` keeps the panes unframed at any height. */
  readonly titles?: boolean;
  /** The list's share of the inner width in a split screen, and the most it takes. */
  readonly listRatio?: number;
  readonly maxListWidth?: number;
  /** Rows wanted above the panes; given from {@link STRIP_MIN_ROWS} rows up. */
  readonly stripRows?: number;
}

export const MIN_COLUMNS = 40;
export const MIN_ROWS = 8;
/** From this many rows up every area is framed and titled; below it the footer alone names where the arrow keys are. */
export const TITLE_MIN_ROWS = 12;
/** From this many rows up a summary strip is drawn. */
export const STRIP_MIN_ROWS = 14;
/** At least this wide, the list and the detail sit side by side. */
export const SPLIT_COLUMNS = 80;
/** At least this wide, and with a board to show, the board is docked on the right (specs/run-blackboard C-13). */
export const DOCK_COLUMNS = 160;

/** Proportions of Home's runs table, of the workflow lists and of the dashboard's step list. */
export const HOME_PROPORTIONS = { listRatio: 0.58, maxListWidth: 96, stripRows: 1 } as const;
export const WORKFLOW_PROPORTIONS = { listRatio: 0.47, maxListWidth: 68 } as const;
export const DASHBOARD_PROPORTIONS = { listRatio: 0.34, maxListWidth: 44 } as const;

/** Border and one space of padding on each side. */
export const FRAME_COLUMNS = 4;
/** Top and bottom border. */
export const FRAME_ROWS = 2;
const SEPARATOR = 1;

/** One pane is a title row and three rows of the tail of the step's output. */
export const PANE_ROWS = 4;

/**
 * Rows the block of panes takes out of a detail pane of `detailRows`: at most a third of it and at most what the running steps
 * fill, in whole panes of {@link PANE_ROWS}; 0 when that is not one pane. So a small terminal has none, and the list and the
 * detail are what they were.
 */
export function paneRowsFor(detailRows: number, running: number): number {
  const wanted = Math.min(Math.floor(Math.max(0, detailRows) / 3), Math.max(0, running) * PANE_ROWS);
  return Math.floor(wanted / PANE_ROWS) * PANE_ROWS;
}

/** The layout of the screen, and of the panes of `panes` running steps inside the detail pane. */
export function computeLayout(columns: number, rows: number, options: LayoutOptions = {}): Layout {
  const base = baseLayout(columns, rows, options);
  const paneRows = base.mode === 'too-small' ? 0 : paneRowsFor(base.detailRows, options.panes ?? 0);
  return paneRows === 0
    ? { ...base, paneRows: 0, paneCap: 0 }
    : { ...base, detailRows: base.detailRows - paneRows - 1, paneRows, paneCap: paneRows / PANE_ROWS };
}

function baseLayout(
  columns: number,
  rows: number,
  options: LayoutOptions,
): Omit<Layout, 'paneRows' | 'paneCap'> {
  const safeColumns = Number.isFinite(columns) && columns > 0 ? Math.floor(columns) : 0;
  const safeRows = Number.isFinite(rows) && rows > 0 ? Math.floor(rows) : 0;

  if (safeColumns < MIN_COLUMNS || safeRows < MIN_ROWS) {
    return {
      mode: 'too-small',
      columns: safeColumns,
      rows: safeRows,
      listWidth: 0,
      detailWidth: 0,
      listRows: 0,
      detailRows: 0,
      dockWidth: 0,
      dockRows: 0,
      titleRows: 0,
      framed: false,
      stripRows: 0,
      dialogWidth: safeColumns,
      dialogRows: Math.max(0, safeRows - 1),
    };
  }
  const framed = options.titles !== false && safeRows >= TITLE_MIN_ROWS;
  const stripRows = safeRows >= STRIP_MIN_ROWS ? Math.max(0, options.stripRows ?? 0) : 0;
  // the header, the footer and the strip are not part of any pane
  const body = safeRows - 2 - stripRows;
  const sideBorder = framed ? FRAME_COLUMNS : 0;
  const topBorder = framed ? FRAME_ROWS : 0;
  const common = {
    columns: safeColumns,
    rows: safeRows,
    titleRows: framed ? 1 : 0,
    framed,
    stripRows,
    dialogWidth: safeColumns - sideBorder,
    dialogRows: safeRows - 2 - topBorder,
  };
  const ratio = options.listRatio ?? DASHBOARD_PROPORTIONS.listRatio;
  const cap = options.maxListWidth ?? DASHBOARD_PROPORTIONS.maxListWidth;
  const paneRows = body - topBorder;
  if (options.dock === true && safeColumns >= DOCK_COLUMNS) {
    const gaps = framed ? 3 * FRAME_COLUMNS : 2 * SEPARATOR;
    const listWidth = Math.min(cap, 42, Math.floor(safeColumns * 0.22));
    const dockWidth = Math.floor(safeColumns * 0.38) - sideBorder;
    return {
      ...common,
      mode: 'split',
      listWidth,
      detailWidth: safeColumns - gaps - listWidth - dockWidth,
      listRows: paneRows,
      detailRows: paneRows,
      dockWidth,
      dockRows: paneRows,
    };
  }
  if (safeColumns >= SPLIT_COLUMNS) {
    const inner = safeColumns - (framed ? 2 * FRAME_COLUMNS : SEPARATOR);
    const listWidth = Math.min(cap, Math.floor(inner * ratio));
    return {
      ...common,
      mode: 'split',
      listWidth,
      detailWidth: inner - listWidth,
      listRows: paneRows,
      detailRows: paneRows,
      dockWidth: 0,
      dockRows: 0,
    };
  }
  // stacked: two panes one above the other, each with its own frame, or one line between them
  const listRows = Math.max(2, Math.floor(body / 3) - (framed ? 1 : 0));
  return {
    ...common,
    mode: 'stacked',
    listWidth: safeColumns - sideBorder,
    detailWidth: safeColumns - sideBorder,
    listRows,
    detailRows: Math.max(1, body - listRows - (framed ? 2 * FRAME_ROWS : SEPARATOR)),
    dockWidth: 0,
    dockRows: 0,
  };
}

/** A stacked screen with one list and no second pane gives the list the whole height. */
export function wholeList(layout: Layout): Layout {
  if (layout.mode !== 'stacked') {
    return layout;
  }
  const rows = layout.rows - 2 - layout.stripRows - (layout.framed ? FRAME_ROWS : 0);
  return { ...layout, listRows: rows, detailRows: 0, paneRows: 0, paneCap: 0 };
}

/** Shortens text to `width` characters, ending in an ellipsis (or `~` in ASCII); pads nothing. Counts code points. */
export function clip(text: string, width: number, ascii = false): string {
  if (width <= 0) {
    return '';
  }
  const chars = Array.from(text);
  if (chars.length <= width) {
    return text;
  }
  const mark = ascii ? '~' : '…';
  return `${chars.slice(0, width - 1).join('')}${mark}`;
}

/** Pads with spaces to `width` characters, or clips when longer. */
export function fit(text: string, width: number, ascii = false): string {
  const clipped = clip(text, width, ascii);
  return clipped + ' '.repeat(Math.max(0, width - Array.from(clipped).length));
}

/** Breaks text into rows of at most `width` characters, so a long line is shown whole. An empty line stays one row. */
export function wrap(text: string, width: number): string[] {
  const chars = Array.from(text);
  if (width <= 0 || chars.length <= width) {
    return [text];
  }
  const rows: string[] = [];
  for (let i = 0; i < chars.length; i += width) {
    rows.push(chars.slice(i, i + width).join(''));
  }
  return rows;
}
