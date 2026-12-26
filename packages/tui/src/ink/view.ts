import { clip, type Layout } from '../layout.js';
import type { Row, RowSegment, Screen, Tone } from '../screen.js';
import { windowStart } from '../text.js';
import { Box, h, type ReactElement, Text } from './adapter.js';

/** Colour is an addition, never the only sign of a state: every row already says its state in words. */
const COLOR: Readonly<Record<Tone, string | undefined>> = {
  normal: undefined,
  dim: undefined,
  good: 'green',
  bad: 'red',
  warn: 'yellow',
  info: 'cyan',
  accent: 'magenta',
};

/** What Ink needs to draw one styled piece; a style is an addition and never the only sign of anything. */
function segmentProps(style: RowSegment['style'], color: boolean): Record<string, unknown> {
  switch (style) {
    case 'strong':
    case 'heading':
      return { bold: true };
    case 'emphasis':
      return { italic: true };
    case 'code':
      return color ? { color: 'cyan' } : {};
    case 'link':
      return { underline: true };
    case 'quote':
      return { dimColor: true };
    default:
      return {};
  }
}

function RowView(props: { readonly row: Row; readonly color: boolean }): ReactElement {
  const { row } = props;
  const tone = props.color ? COLOR[row.tone] : undefined;
  return h(
    Text,
    {
      wrap: 'truncate',
      ...(tone === undefined ? {} : { color: tone }),
      ...(row.tone === 'dim' ? { dimColor: true } : {}),
      ...(row.selected ? { inverse: true } : {}),
    },
    // an empty row still takes a line
    ...(row.segments === undefined || row.text === ''
      ? [row.text === '' ? ' ' : row.text]
      : row.segments.map((segment, index) =>
          h(Text, { key: index, ...segmentProps(segment.style, props.color) }, segment.text),
        )),
  );
}

const BLANK: Row = { text: '', tone: 'normal', selected: false };

/** Exactly `height` rows: what is over is left out, and what is missing is blank. */
function padded(rows: readonly Row[], height: number): readonly Row[] {
  return Array.from({ length: Math.max(0, height) }, (_, index) => rows[index] ?? BLANK);
}

interface Glyphs {
  readonly topLeft: string;
  readonly topRight: string;
  readonly bottomLeft: string;
  readonly bottomRight: string;
  readonly across: string;
  readonly down: string;
}

const BOX: Glyphs = {
  topLeft: '╭',
  topRight: '╮',
  bottomLeft: '╰',
  bottomRight: '╯',
  across: '─',
  down: '│',
};
const ASCII_BOX: Glyphs = {
  topLeft: '+',
  topRight: '+',
  bottomLeft: '+',
  bottomRight: '+',
  across: '-',
  down: '|',
};

/**
 * One framed pane of a fixed size: the title in the top border, the rows with a space either side, the bottom border. The
 * title says which pane has the keys with a marker, so it does not depend on colour or on the border's brightness.
 */
function Panel(props: {
  readonly title: Row | undefined;
  readonly rows: readonly Row[];
  readonly width: number;
  readonly height: number;
  readonly color: boolean;
  readonly ascii: boolean;
}): ReactElement {
  const { width, color, title } = props;
  const box = props.ascii ? ASCII_BOX : BOX;
  const focused = title?.selected === true;
  const border = focused ? { bold: true, ...(color ? { color: 'magenta' } : {}) } : { dimColor: true };
  const name = clip((title?.text ?? '').trimEnd(), width - 1, props.ascii);
  // corner, one line, a space, the name, a space, the rest of the line, corner: width + 4 in all
  const top =
    name === ''
      ? [h(Text, { key: 'line', ...border }, box.across.repeat(width + 2))]
      : [
          h(Text, { key: 'lead', ...border }, `${box.across} `),
          h(Text, { key: 'name', ...(focused ? border : {}) }, name),
          h(
            Text,
            { key: 'rest', ...border },
            ` ${box.across.repeat(Math.max(0, width - 1 - Array.from(name).length))}`.slice(
              0,
              Math.max(0, width + 2 - 2 - Array.from(name).length),
            ),
          ),
        ];
  return h(
    Box,
    { flexDirection: 'column', width: width + 4, flexShrink: 0 },
    h(Text, null, h(Text, border, box.topLeft), ...top, h(Text, border, box.topRight)),
    ...padded(props.rows, props.height).map((row, index) =>
      h(
        Box,
        { key: index, flexDirection: 'row' },
        h(Text, border, `${box.down} `),
        h(Box, { width, flexShrink: 0 }, h(RowView, { row, color })),
        h(Text, border, ` ${box.down}`),
      ),
    ),
    h(Text, border, `${box.bottomLeft}${box.across.repeat(width + 2)}${box.bottomRight}`),
  );
}

function Rows(props: {
  readonly rows: readonly Row[];
  readonly color: boolean;
  readonly width: number;
  readonly height: number;
}): ReactElement {
  return h(
    Box,
    { flexDirection: 'column', width: props.width, flexShrink: 0 },
    ...padded(props.rows, props.height).map((row, index) =>
      h(RowView, { key: index, row, color: props.color }),
    ),
  );
}

/** A line between two panes, as tall as they are. */
function Divider(props: { readonly height: number; readonly ascii: boolean }): ReactElement {
  return h(
    Box,
    { flexDirection: 'column', width: 1, flexShrink: 0 },
    ...Array.from({ length: Math.max(0, props.height) }, (_, index) =>
      h(Text, { key: index, dimColor: true }, props.ascii ? '|' : '│'),
    ),
  );
}

/** The rows of a dialog that fit: the last row names the keys and stays, and the selected or anchor row stays in view. */
function dialogRows(rows: readonly Row[], height: number, anchor = 0): readonly Row[] {
  if (rows.length <= height || height < 2) {
    return rows;
  }
  const keys = rows[rows.length - 1] ?? BLANK;
  const body = rows.slice(0, -1);
  const room = height - 1;
  const selected = body.findIndex((row) => row.selected);
  const start = windowStart(body.length, selected < 0 ? anchor : selected, room);
  return [...body.slice(start, start + room), keys];
}

export interface ScreenViewProps {
  readonly screen: Screen;
  readonly layout: Layout;
  readonly color: boolean;
  readonly ascii: boolean;
  /** A dialog: the header, then the detail rows in one pane over the whole screen (specs/tui-run-control). */
  readonly dialog?: boolean;
  /** The row of a dialog to keep in view when none is selected. */
  readonly anchor?: number;
}

/** Draws a screen model, filling the terminal. No decisions here: what to show was decided in the screen builder. */
export function ScreenView(props: ScreenViewProps): ReactElement {
  const { screen, layout, color, ascii } = props;
  const header = h(Box, { width: layout.columns }, h(RowView, { row: screen.header, color }));
  if (layout.mode === 'too-small') {
    const room = Math.max(0, layout.rows - 1);
    const shown = props.dialog === true ? dialogRows(screen.detail, room, props.anchor) : screen.detail;
    return h(
      Box,
      { flexDirection: 'column' },
      header,
      h(Rows, { rows: shown, color, width: layout.columns, height: Math.min(shown.length, room) }),
    );
  }
  if (props.dialog === true) {
    const rows = dialogRows(screen.detail, layout.dialogRows, props.anchor);
    return h(
      Box,
      { flexDirection: 'column' },
      header,
      layout.framed
        ? h(Panel, {
            title: undefined,
            rows,
            width: layout.dialogWidth,
            height: layout.dialogRows,
            color,
            ascii,
          })
        : h(Rows, { rows, color, width: layout.columns, height: layout.dialogRows }),
    );
  }
  // one column short of the width: writing the bottom-right cell scrolls some Windows terminals
  const footer = h(Box, { width: layout.columns - 1 }, h(RowView, { row: screen.footer, color }));
  const strip =
    layout.stripRows > 0
      ? [h(Box, { key: 'strip', width: layout.columns }, h(RowView, { row: screen.strip ?? BLANK, color }))]
      : [];
  const middle = [...(screen.panes ?? []), ...screen.detail];
  const middleRows = layout.detailRows + (layout.paneRows > 0 ? layout.paneRows + 1 : 0);
  const titles = screen.titles;
  const pane = (
    key: string,
    title: Row | undefined,
    rows: readonly Row[],
    width: number,
    height: number,
  ): ReactElement =>
    layout.framed
      ? h(Panel, { key, title, rows, width, height, color, ascii })
      : h(Rows, { key, rows, color, width, height });

  if (layout.mode === 'split') {
    const gap = (key: string): ReactElement[] =>
      layout.framed ? [] : [h(Divider, { key, height: layout.listRows, ascii })];
    return h(
      Box,
      { flexDirection: 'column' },
      header,
      ...strip,
      h(
        Box,
        { flexDirection: 'row' },
        pane('list', titles?.list, screen.list, layout.listWidth, layout.listRows),
        ...gap('list-gap'),
        pane('detail', titles?.detail, middle, layout.detailWidth, middleRows),
        ...(layout.dockWidth > 0
          ? [...gap('dock-gap'), pane('dock', titles?.dock, screen.dock, layout.dockWidth, layout.dockRows)]
          : []),
      ),
      footer,
    );
  }

  return h(
    Box,
    { flexDirection: 'column' },
    header,
    ...strip,
    pane('list', titles?.list, screen.list, layout.listWidth, layout.listRows),
    ...(layout.framed || layout.detailRows === 0
      ? []
      : [h(Text, { key: 'line', dimColor: true }, (ascii ? '-' : '─').repeat(layout.columns))]),
    ...(layout.detailRows === 0
      ? []
      : [pane('detail', titles?.detail, middle, layout.detailWidth, middleRows)]),
    footer,
  );
}
