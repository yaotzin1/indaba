/** How an entry of the workflow lists is drawn, for Home's picker and the Workflows screen alike. Pure. */
import { clip, fit } from './layout.js';
import type { Row, Tone } from './screen.js';
import { clipStart, windowStart } from './text.js';
import { tagBadges } from './workflow-filter.js';

/** An entry with every string already made safe for a terminal. */
export interface EntryView {
  readonly project: string;
  readonly name: string;
  readonly path: string;
  readonly tags: readonly string[];
  /** A word, so colour is never the only sign; empty for a valid entry. */
  readonly state: string;
  readonly tone: Tone;
  /** `true` and `false` draw a check box; undefined draws none. */
  readonly checked?: boolean | undefined;
}

/** From this many list rows up, each entry has its path on a row of its own. */
const TWO_LINE_ROWS = 6;

function firstLine(entry: EntryView, selected: boolean, width: number, ascii: boolean): string {
  const marker = selected ? (ascii ? '>' : '▸') : ' ';
  const box = entry.checked === undefined ? '' : entry.checked ? '[x] ' : '[ ] ';
  const state = entry.state === '' ? '' : ` (${entry.state})`;
  const tags = tagBadges(entry.tags, (tag) => tag);
  const head = `${marker} ${box}`;
  const room = width - head.length - Array.from(state).length;
  // the state is never cut off: the name gives way to it, and tags are drawn only when the name is whole
  const title = `${entry.project} / ${entry.name}`;
  const base = `${head}${clip(title, Math.max(1, room), ascii)}${state}`;
  const withTags = `${base}  ${tags}`;
  return tags !== '' && Array.from(withTags).length <= width ? withTags : base;
}

/** The rows of the window of entries that keeps the selected one in view. */
export function entryRows(
  entries: readonly EntryView[],
  selected: number,
  width: number,
  height: number,
  ascii: boolean,
): Row[] {
  const lines = height >= TWO_LINE_ROWS ? 2 : 1;
  const room = Math.max(1, Math.floor(height / lines));
  const start = windowStart(entries.length, selected, room);
  return entries.slice(start, start + room).flatMap((entry, index): Row[] => {
    const here = start + index === selected;
    const first: Row = {
      text: clip(firstLine(entry, here, width, ascii), width, ascii),
      tone: entry.tone,
      selected: here,
    };
    const path = `    ${clipStart(entry.path, Math.max(1, width - 4), ascii)}`;
    return lines === 1
      ? [first]
      : [
          first,
          { text: fit(path, Math.min(width, Array.from(path).length), ascii), tone: 'dim', selected: false },
        ];
  });
}
