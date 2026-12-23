import {
  createElement as h,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { messages } from '../messages.js';
import { findMatches, lineKind, MAX_OUTPUT_LINES, type Match, visibleOutput } from '../run-model.js';
import { Markdown, SourceToggle } from './Markdown.js';
import { Modal } from './Modal.js';

/** How long "Could not copy" stays on the button. */
export const COPY_NOTICE_MS = 3000;

export interface OutputViewerProps {
  /** Every line of the output, as the server sent it. The box holds the first `MAX_OUTPUT_LINES`; Copy copies all. */
  readonly lines: readonly string[];
  /** What the output is, for the name of the box and of the dialog. */
  readonly title: string;
  /**
   * The line to scroll to, such as where a command's output begins. A new object asks again, so the box scrolls even to
   * the line it is already on.
   */
  readonly focus?: { readonly line: number; readonly token: number } | undefined;
  /** An agent's reply is Markdown: drawn as such unless the person asks for the text as written, or searches. */
  readonly markdown?: boolean;
  /** Said above the box, such as a notice of Indaba's own. */
  readonly above?: ReactNode;
  /** Set inside the dialog, which has no Expand of its own. */
  readonly inDialog?: boolean;
}

type CopyState = 'idle' | 'copied' | 'failed';

/** The text of a line with its matches marked; `current` is the match the search is on. */
function marked(line: string, matches: readonly Match[], current: Match | undefined): ReactNode {
  if (matches.length === 0) {
    return line === '' ? ' ' : line;
  }
  const parts: ReactNode[] = [];
  let at = 0;
  matches.forEach((match, index) => {
    parts.push(line.slice(at, match.from));
    parts.push(
      h(
        'mark',
        { key: index, className: match === current ? 'current' : undefined },
        line.slice(match.from, match.to),
      ),
    );
    at = match.to;
  });
  parts.push(line.slice(at));
  return parts;
}

/** The sign a line carries besides its style, for a screen reader: the marker character is in the text already. */
function kindLabel(kind: ReturnType<typeof lineKind>): string | undefined {
  if (kind === 'added') {
    return messages.viewer.added;
  }
  return kind === 'removed' ? messages.viewer.removed : undefined;
}

/** Scrolls the box, not the page: the line sits near the top of the box. */
function scrollBoxTo(box: HTMLElement | null, line: number): void {
  const element = box?.querySelector<HTMLElement>(`[data-line="${line}"]`);
  if (box !== null && element !== null && element !== undefined) {
    box.scrollTop = Math.max(0, element.offsetTop - 8);
  }
}

/**
 * The output of a try in a box of bounded height that scrolls inside itself (AC-12, AC-13). Search, wrap, copy and expand
 * work on text in the page. Output is only ever drawn as text: React escapes every line, and a line that looks like a diff
 * or an error gets a style on top of its own characters, never instead of them.
 */
export function OutputViewer(props: OutputViewerProps): ReactElement {
  const { lines, title, focus, markdown, above, inDialog } = props;
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const [wrap, setWrap] = useState(true);
  const [source, setSource] = useState(false);
  const [copy, setCopy] = useState<CopyState>('idle');
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const shown = useMemo(() => visibleOutput(lines, MAX_OUTPUT_LINES), [lines]);
  const matches = useMemo(() => findMatches(shown.lines, query), [shown, query]);
  const current = matches.length === 0 ? undefined : matches[Math.min(at, matches.length - 1)];
  const drawn = markdown === true && !source && query === '';

  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    if (focus !== undefined && !drawn) {
      scrollBoxTo(box.current, focus.line);
    }
  }, [focus, drawn]);
  useEffect(() => {
    if (current !== undefined) {
      scrollBoxTo(box.current, current.line);
    }
  }, [current]);

  const doCopy = (): void => {
    clearTimeout(timer.current);
    const done = (state: CopyState): void => {
      setCopy(state);
      timer.current = setTimeout(() => setCopy('idle'), COPY_NOTICE_MS);
    };
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (clipboard === undefined) {
      done('failed');
      return;
    }
    clipboard.writeText(lines.join('\n')).then(
      () => done('copied'),
      () => done('failed'),
    );
  };

  const step = (by: number): void => {
    if (matches.length > 0) {
      setAt((now) => (Math.min(now, matches.length - 1) + by + matches.length) % matches.length);
    }
  };
  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    }
  };

  const byLine = new Map<number, Match[]>();
  for (const match of matches) {
    byLine.set(match.line, [...(byLine.get(match.line) ?? []), match]);
  }

  const body = drawn
    ? h(Markdown, { text: shown.lines.join('\n') })
    : h(
        'div',
        { className: `lines${wrap ? ' wrap' : ''}` },
        ...shown.lines.map((line, index) => {
          const kind = lineKind(line);
          const label = kindLabel(kind);
          return h(
            'div',
            {
              key: index,
              'data-line': index,
              className: `ln ${kind}${index === focus?.line ? ' focused' : ''}`,
              ...(label === undefined ? {} : { title: label }),
            },
            marked(line, byLine.get(index) ?? [], current),
          );
        }),
      );

  const button = (label: string, onClick: () => void, extra: Record<string, unknown> = {}): ReactElement =>
    h('button', { type: 'button', className: 'viewer-button', onClick, ...extra }, label);

  const viewer = h(
    'div',
    { className: `output-viewer${inDialog === true ? ' in-dialog' : ''}` },
    above,
    h(
      'div',
      { className: 'viewer-toolbar', role: 'toolbar', 'aria-label': title },
      h('input', {
        type: 'search',
        className: 'viewer-search',
        'aria-label': messages.viewer.search,
        placeholder: messages.viewer.searchPlaceholder,
        value: query,
        spellCheck: false,
        onChange: (event: { readonly target: { readonly value: string } }) => {
          setQuery(event.target.value);
          setAt(0);
        },
        onKeyDown: onSearchKey,
      }),
      query === ''
        ? null
        : h(
            'span',
            { className: 'viewer-count muted', role: 'status' },
            matches.length === 0
              ? messages.viewer.none
              : messages.viewer.matches(Math.min(at, matches.length - 1) + 1, matches.length),
          ),
      query === '' || matches.length === 0
        ? null
        : [
            button(messages.viewer.previous, () => step(-1), {
              key: 'previous',
              'aria-label': messages.viewer.previous,
            }),
            button(messages.viewer.next, () => step(1), { key: 'next', 'aria-label': messages.viewer.next }),
          ],
      h(
        'label',
        { className: 'viewer-wrap' },
        h('input', {
          type: 'checkbox',
          checked: wrap,
          onChange: (event: { readonly target: { readonly checked: boolean } }) =>
            setWrap(event.target.checked),
        }),
        ` ${messages.viewer.wrap}`,
      ),
      markdown === true ? h(SourceToggle, { source, onChange: setSource }) : null,
      button(
        copy === 'copied'
          ? messages.viewer.copied
          : copy === 'failed'
            ? messages.viewer.copyFailed
            : messages.viewer.copy,
        doCopy,
        { 'aria-live': 'polite' },
      ),
      inDialog === true
        ? null
        : button(messages.viewer.expand, () => setOpen(true), { 'aria-haspopup': 'dialog' }),
    ),
    h(
      'div',
      {
        ref: box,
        className: 'output-box',
        role: 'region',
        tabIndex: 0,
        'aria-label': title,
      },
      body,
    ),
    shown.hidden > 0 ? h('p', { className: 'muted viewer-cut' }, messages.viewer.cut(shown.hidden)) : null,
  );

  return h(
    'div',
    null,
    viewer,
    open
      ? h(
          Modal,
          { title: messages.viewer.expandedTitle(title), onClose: () => setOpen(false) },
          h(OutputViewer, {
            lines,
            title,
            ...(markdown === undefined ? {} : { markdown }),
            inDialog: true,
          }),
        )
      : null,
  );
}
