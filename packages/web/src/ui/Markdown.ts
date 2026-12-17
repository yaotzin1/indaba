import { type MarkdownBlock, type MarkdownRun, readMarkdown } from '@indaba/core';
import { Fragment, createElement as h, type ReactElement, type ReactNode } from 'react';
import { messages } from '../messages.js';

/**
 * The address a link may open, or undefined. Only `http:` and `https:` addresses become a link (specs/message-rendering,
 * AC-11); the address is read by the URL parser first, so a scheme hidden in whitespace or control characters
 * (`java<TAB>script:`) is the scheme it really is, and is refused.
 */
export function safeAddress(href: string): string | undefined {
  try {
    const url = new URL(href);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function runOf(run: MarkdownRun, key: number): ReactNode {
  switch (run.kind) {
    case 'strong':
      return h('strong', { key }, run.text);
    case 'emphasis':
      return h('em', { key }, run.text);
    case 'code':
      return h('code', { key }, run.text);
    case 'link': {
      const address = safeAddress(run.href);
      // The address is shown either way: a link a person cannot read the target of is not offered as one.
      return address === undefined
        ? h(Fragment, { key }, `${run.text} (${run.href})`)
        : h(
            Fragment,
            { key },
            h(
              'a',
              { href: address, target: '_blank', rel: 'noopener noreferrer', referrerPolicy: 'no-referrer' },
              run.text,
            ),
            ` (${address})`,
          );
    }
    default:
      return run.text;
  }
}

const runsOf = (runs: readonly MarkdownRun[]): ReactNode[] => runs.map(runOf);

type Item = Extract<MarkdownBlock, { kind: 'item' }>;

const isNumbered = (item: Item): boolean => /^\d/u.test(item.marker);

/** A list from `items[start]`, with the items that are deeper than it nested inside; returns where it stopped. */
function listFrom(items: readonly Item[], start: number, key: number): { node: ReactElement; end: number } {
  const first = items[start];
  const depth = first?.depth ?? 0;
  const ordered = first !== undefined && isNumbered(first);
  const children: ReactElement[] = [];
  let at = start;
  while (at < items.length) {
    const item = items[at];
    // a list ends where the items get shallower, or where bullets turn into numbers (or back) at its own level
    if (item === undefined || item.depth < depth || (item.depth === depth && isNumbered(item) !== ordered)) {
      break;
    }
    if (item.depth > depth) {
      // a deeper item without a parent item of its own is a list of its own, still inside this one
      const nested = listFrom(items, at, at);
      children.push(h('li', { key: `n${at}` }, nested.node));
      at = nested.end;
      continue;
    }
    const sub = items[at + 1];
    let end = at + 1;
    let nested: ReactElement | undefined;
    if (sub !== undefined && sub.depth > depth) {
      const found = listFrom(items, at + 1, at + 1);
      nested = found.node;
      end = found.end;
    }
    children.push(h('li', { key: at }, ...runsOf(item.runs), nested));
    at = end;
  }
  const attributes = ordered ? { key, start: Number.parseInt(first?.marker ?? '1', 10) } : { key };
  return { node: h(ordered ? 'ol' : 'ul', attributes, ...children), end: at };
}

function blocksOf(blocks: readonly MarkdownBlock[]): ReactElement[] {
  const out: ReactElement[] = [];
  let at = 0;
  while (at < blocks.length) {
    const block = blocks[at];
    if (block === undefined) {
      break;
    }
    if (block.kind === 'item') {
      const items: Item[] = [];
      for (let next = at; blocks[next]?.kind === 'item'; next += 1) {
        items.push(blocks[next] as Item);
      }
      for (let taken = 0; taken < items.length; ) {
        const found = listFrom(items, taken, at + taken);
        out.push(found.node);
        taken = found.end;
      }
      at += items.length;
      continue;
    }
    switch (block.kind) {
      case 'heading':
        // the page owns `h1`, so a heading in a reply starts at `h2` and stops at `h6`
        out.push(h(`h${Math.min(6, block.level + 1)}`, { key: at }, ...runsOf(block.runs)));
        break;
      case 'quote':
        out.push(h('blockquote', { key: at }, ...runsOf(block.runs)));
        break;
      case 'code':
        out.push(h('pre', { key: at, tabIndex: 0 }, h('code', null, block.lines.join('\n'))));
        break;
      case 'rule':
        out.push(h('hr', { key: at }));
        break;
      default:
        out.push(h('p', { key: at }, ...runsOf(block.runs)));
    }
    at += 1;
  }
  return out;
}

/**
 * An agent's reply drawn from its Markdown. Text from an agent is only ever a React child: nothing here inserts markup
 * (AC-11), so a `<script>` or an `<img onerror>` in a reply is shown as the characters it is.
 */
export function Markdown(props: { readonly text: string }): ReactElement {
  return h('div', { className: 'markdown', tabIndex: 0 }, ...blocksOf(readMarkdown(props.text).blocks));
}

/** The switch of a section between the drawn reply and the text as the agent wrote it (AC-13). */
export function SourceToggle(props: {
  readonly source: boolean;
  readonly onChange: (source: boolean) => void;
}): ReactElement {
  return h(
    'label',
    { className: 'source-toggle' },
    h('input', {
      type: 'checkbox',
      checked: props.source,
      onChange: (event: { readonly target: { readonly checked: boolean } }) =>
        props.onChange(event.target.checked),
    }),
    ` ${messages.markdown.showSource}`,
  );
}
