/** Small pure text rules every screen shares: ASCII folding, word wrap, honest money and the key bar. */

/** In ASCII mode nothing above 7 bits is drawn, whatever a trace or a file held. */
export function asciiOnly(text: string): string {
  return text.replace(/[^\x20-\x7e]/g, '?');
}

/** Breaks a line at spaces where it can, and inside a word only when the word is wider than the row. */
export function wrapWords(text: string, width: number): string[] {
  const chars = Array.from(text);
  if (width <= 0 || chars.length <= width) {
    return [text];
  }
  const rows: string[] = [];
  let start = 0;
  while (chars.length - start > width) {
    let cut = start + width;
    // the space may be the first character that does not fit
    let space = cut;
    while (space > start && chars[space] !== ' ') {
      space -= 1;
    }
    // a break far to the left would waste most of the row; an indent is not a place to break
    if (space > start + Math.floor(width / 2)) {
      cut = space;
    }
    rows.push(chars.slice(start, cut).join(''));
    start = chars[cut] === ' ' ? cut + 1 : cut;
  }
  if (start < chars.length) {
    rows.push(chars.slice(start).join(''));
  }
  return rows;
}

/** Keeps the end of a path, which names the file, and marks what was cut from the start. */
export function clipStart(text: string, width: number, ascii = false): string {
  const chars = Array.from(text);
  if (chars.length <= width) {
    return text;
  }
  return width <= 0 ? '' : `${ascii ? '~' : '…'}${chars.slice(chars.length - width + 1).join('')}`;
}

/** Dollars with two decimals; a positive amount under a cent says so instead of showing $0.00. */
export function money(usd: number): string {
  return usd > 0 && usd < 0.005 ? '<$0.01' : `$${usd.toFixed(2)}`;
}

export interface Spend {
  readonly usd: number;
  readonly unknown: number;
  readonly calls: number;
}

/** The web view's sentences for a cost: unknown is never zero and a partial total says "at least". */
export function runCostText(cost: Spend): string {
  if (cost.calls === 0) {
    return '$0.00 (no model calls)';
  }
  if (cost.unknown >= cost.calls) {
    return 'unknown';
  }
  return cost.unknown > 0 ? `at least ${money(cost.usd)} (partial)` : money(cost.usd);
}

/** The same for a narrow column. */
export function shortCostText(cost: Spend): string {
  if (cost.calls === 0) {
    return '-';
  }
  if (cost.unknown >= cost.calls) {
    return 'unknown';
  }
  return cost.unknown > 0 ? `at least ${money(cost.usd)}` : money(cost.usd);
}

/** Why a cost reads as it does; undefined when it is complete. */
export function costReason(cost: Spend): string | undefined {
  if (cost.calls === 0) {
    return 'no model was called';
  }
  return cost.unknown > 0 ? `${cost.unknown} of ${cost.calls} model calls had no price` : undefined;
}

/** The first 8 characters of an id and an ellipsis. */
export function shortId(id: string, ascii = false): string {
  return id.length > 8 ? `${id.slice(0, 8)}${ascii ? '~' : '…'}` : id;
}

/**
 * A key line of whole items: those in `items` are kept in order while they fit, and `pinned` stays at the right. An item
 * is never cut in half.
 */
export function keyBar(items: readonly string[], pinned: string, width: number): string {
  const room = width - Array.from(pinned).length - 2;
  let left = '';
  for (const item of items) {
    const next = left === '' ? item : `${left}  ${item}`;
    if (Array.from(next).length > room) {
      break;
    }
    left = next;
  }
  if (left === '') {
    return Array.from(pinned).slice(0, Math.max(0, width)).join('');
  }
  return `${left}${' '.repeat(Math.max(2, width - Array.from(left).length - Array.from(pinned).length))}${pinned}`;
}

/** The window of `height` rows that keeps row `at` in view, roughly in the middle. */
export function windowStart(count: number, at: number, height: number): number {
  return Math.max(0, Math.min(at - Math.floor(height / 2), count - height));
}

/** The next value of a cycle, starting over after the last; a value that is gone starts at the first. */
export function cycle<T>(values: readonly T[], current: T): T {
  const next = values[(values.indexOf(current) + 1) % values.length];
  return next === undefined ? current : next;
}
