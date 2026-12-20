/**
 * The default documentation the assistant is given (specs/workflow-assistant, AC-08): the format, the catalog of this
 * installation, the JSON Schema and two examples, in this order. Pure given its inputs, so the pack is the same for the
 * same installed version. It holds no path of the person and no environment value: its sources are shipped files and the
 * catalog.
 */

import { MAX_PACK_CHARS } from '@indaba/core';
import type { Catalog } from '../editor/catalog.js';

export interface PackSources {
  /** `docs/workflow-format.md` as shipped. */
  readonly format: string;
  readonly schema: Readonly<Record<string, unknown>>;
  readonly catalog: Catalog;
  readonly examples: readonly { readonly name: string; readonly text: string }[];
}

export interface ContextPack {
  readonly text: string;
  readonly chars: number;
  /** The parts that are in the text, in order. */
  readonly parts: readonly string[];
  /** The parts left out to keep the pack within its bound, in the order they were dropped. */
  readonly omitted: readonly string[];
}

const section = (title: string, body: string): string => `# ${title}\n\n${body.trim()}\n`;

/**
 * `limit` defaults to {@link MAX_PACK_CHARS}. Over it, the examples go first, then the schema; the format and the
 * catalog stay, and when they alone exceed the limit the pack says so by keeping them and listing nothing more to drop.
 */
export function buildContextPack(sources: PackSources, limit: number = MAX_PACK_CHARS): ContextPack {
  const blocks = {
    format: section('The workflow format', sources.format),
    catalog: section('The catalog of this installation (JSON)', JSON.stringify(sources.catalog, null, 2)),
    schema: section('The JSON Schema of a workflow (JSON)', JSON.stringify(sources.schema)),
    examples: sources.examples.map((example) => section(`Example: ${example.name}`, example.text)).join('\n'),
  };
  const order = ['format', 'catalog', 'schema', 'examples'] as const;
  const kept: string[] = order.filter((name) => name !== 'examples' || sources.examples.length > 0);
  const omitted: string[] = [];
  const render = (): string => kept.map((name) => blocks[name as keyof typeof blocks]).join('\n');
  for (const drop of ['examples', 'schema']) {
    if (render().length <= limit) {
      break;
    }
    const at = kept.indexOf(drop);
    if (at >= 0) {
      kept.splice(at, 1);
      omitted.push(drop);
    }
  }
  const text = render();
  return { text, chars: text.length, parts: kept, omitted };
}
