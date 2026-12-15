import type { Layout } from '../layout.js';
import type { Row, RowSegment, Screen, Tone } from '../screen.js';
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

function Rows(props: {
  readonly rows: readonly Row[];
  readonly color: boolean;
  readonly width: number;
}): ReactElement {
  return h(
    Box,
    { flexDirection: 'column', width: props.width },
    ...props.rows.map((row, index) => h(RowView, { key: index, row, color: props.color })),
  );
}

export interface ScreenViewProps {
  readonly screen: Screen;
  readonly layout: Layout;
  readonly color: boolean;
  readonly ascii: boolean;
  /** A dialog: the header, then the detail rows over the whole width, with no panes (specs/tui-run-control). */
  readonly dialog?: boolean;
}

/** Draws a screen model. No decisions here: what to show was decided in `buildScreen`. */
export function ScreenView(props: ScreenViewProps): ReactElement {
  const { screen, layout, color } = props;
  const header = h(RowView, { row: screen.header, color });
  if (props.dialog === true) {
    return h(
      Box,
      { flexDirection: 'column' },
      header,
      h(Rows, { rows: screen.detail, color, width: layout.columns }),
    );
  }
  if (layout.mode === 'too-small') {
    return h(
      Box,
      { flexDirection: 'column' },
      header,
      h(Rows, { rows: screen.detail, color, width: layout.columns }),
    );
  }
  const footer = h(RowView, { row: screen.footer, color });
  const separator = props.ascii ? '|' : '│';
  const titles = screen.titles;
  const listRows = titles === undefined ? screen.list : [titles.list, ...screen.list];
  const middle = [...(screen.panes ?? []), ...screen.detail];
  const detailRows = titles === undefined ? middle : [titles.detail, ...middle];
  const dockRows = titles === undefined ? screen.dock : [titles.dock, ...screen.dock];

  if (layout.mode === 'split') {
    return h(
      Box,
      { flexDirection: 'column' },
      header,
      h(
        Box,
        { flexDirection: 'row' },
        h(Rows, { rows: listRows, color, width: layout.listWidth }),
        h(Text, { dimColor: true }, separator),
        h(Rows, { rows: detailRows, color, width: layout.detailWidth }),
        ...(layout.dockWidth > 0
          ? [
              h(Text, { key: 'dock-separator', dimColor: true }, separator),
              h(Rows, { key: 'dock', rows: dockRows, color, width: layout.dockWidth }),
            ]
          : []),
      ),
      footer,
    );
  }

  return h(
    Box,
    { flexDirection: 'column' },
    header,
    h(Rows, { rows: listRows, color, width: layout.columns }),
    // the title of the detail takes the place of the line between the two
    titles === undefined
      ? h(Text, { dimColor: true }, separator.repeat(layout.columns))
      : h(Rows, { rows: [titles.detail], color, width: layout.columns }),
    h(Rows, { rows: middle, color, width: layout.columns }),
    footer,
  );
}
