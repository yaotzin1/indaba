import { lstat, readFile, stat } from 'node:fs/promises';
import {
  type ContextEntry,
  extractMarkdownSection,
  formatContextSection,
  IndabaError,
  type ResolvedContextSpec,
  type StepDefinition,
  slugifyHeading,
  utf8Bytes,
} from '@indaba/core';

/** A selected file that cannot be used: the step fails before any runner is called (specs/context-selection, section 5). */
export class ContextError extends IndabaError {}

/** The largest file the reader will take into memory to cut a section from; a bigger one cannot fit any budget. */
const MAX_FILE_BYTES = 8 * 1024 * 1024;
/** The most heading slugs an unknown-anchor message lists. */
const MAX_LISTED_SLUGS = 20;

export interface ContextReadInput {
  readonly step: StepDefinition;
  readonly context: ResolvedContextSpec;
  readonly workdir: string;
  /** The engine's confined resolver: `undefined` for a path that leaves `workdir` (`StepExecutor.resolvePath`). */
  readonly resolvePath: (workdir: string, relativePath: string) => Promise<string | undefined>;
  /** The run's redactor; the text passes through it before it can enter a prompt. */
  readonly redact: (text: string) => string;
}

export interface ContextRead {
  /** The finished prompt section. */
  readonly section: string;
  /** The UTF-8 bytes of the section as it enters the prompt. */
  readonly sectionBytes: number;
  /** The raw bytes counted against `max_bytes`. */
  readonly rawBytes: number;
  readonly entries: readonly ContextEntry[];
}

/** `path#slug` split at the first `#`; no `#` is no slug. */
function split(target: string): { readonly path: string; readonly slug: string | undefined } {
  const hash = target.indexOf('#');
  return hash < 0
    ? { path: target, slug: undefined }
    : { path: target.slice(0, hash), slug: target.slice(hash + 1) };
}

const decoder = new TextDecoder('utf-8', { fatal: true });

async function readOne(
  input: ContextReadInput,
  target: string,
): Promise<{ readonly label: string; readonly content: string }> {
  const { step, workdir } = input;
  const { path, slug } = split(target);
  const named = `Step "${step.id}": context file "${target}"`;
  const resolved = await input.resolvePath(workdir, path);
  if (resolved === undefined) {
    throw new ContextError(`${named} is outside the working directory. Nothing was sent.`);
  }
  let info: Awaited<ReturnType<typeof stat>>;
  try {
    await lstat(resolved);
    info = await stat(resolved);
  } catch {
    throw new ContextError(`${named} does not exist. Nothing was sent.`);
  }
  if (!info.isFile()) {
    throw new ContextError(`${named} is not a regular file. Nothing was sent.`);
  }
  if (info.size > MAX_FILE_BYTES) {
    throw new ContextError(
      `${named} is ${info.size} bytes, more than the ${MAX_FILE_BYTES} the reader takes. Nothing was sent.`,
    );
  }
  const buffer = await readFile(resolved);
  if (buffer.includes(0)) {
    throw new ContextError(`${named} is binary: context inlines text files only. Nothing was sent.`);
  }
  let text: string;
  try {
    text = decoder.decode(buffer);
  } catch {
    throw new ContextError(`${named} is not valid UTF-8: context inlines text files only. Nothing was sent.`);
  }
  if (slug === undefined) {
    return { label: target, content: text };
  }
  const wanted = slugifyHeading(slug);
  const found = extractMarkdownSection(text, wanted);
  if ('content' in found) {
    return { label: target, content: found.content };
  }
  const listed = found.availableSlugs.slice(0, MAX_LISTED_SLUGS);
  const more =
    found.availableSlugs.length > listed.length
      ? `, and ${found.availableSlugs.length - listed.length} more`
      : '';
  throw new ContextError(
    `${named} has no heading "${wanted}". The headings it has: ${listed.length === 0 ? 'none' : listed.join(', ')}${more}. Nothing was sent.`,
  );
}

/**
 * Reads what a step's `context` selects and builds its prompt section (specs/context-selection, AC-03 to AC-06). The
 * files in `context.files` come first, then, with `inline_artifacts`, the step's `input_artifacts`; a target named twice
 * is read once. Every failure is a `ContextError` raised before any runner is called, and nothing is cut short to fit.
 * `undefined` when nothing is selected.
 */
export async function readContext(input: ContextReadInput): Promise<ContextRead | undefined> {
  const targets = [
    ...new Set([...input.context.files, ...(input.context.inlineArtifacts ? input.step.inputArtifacts : [])]),
  ];
  if (targets.length === 0) {
    return undefined;
  }
  const raw: { readonly label: string; readonly content: string; readonly bytes: number }[] = [];
  for (const target of targets) {
    const { label, content } = await readOne(input, target);
    raw.push({ label, content, bytes: utf8Bytes(content) });
  }
  const total = raw.reduce((sum, entry) => sum + entry.bytes, 0);
  if (total > input.context.maxBytes) {
    const sizes = raw.map((entry) => `${entry.label}: ${entry.bytes}`).join(', ');
    throw new ContextError(
      `Step "${input.step.id}": the selected context is ${total} bytes and context.max_bytes is ${input.context.maxBytes} (${sizes}). Nothing was sent; nothing is cut short to fit.`,
    );
  }
  const entries: ContextEntry[] = raw.map((entry) => ({
    label: input.redact(entry.label),
    content: input.redact(entry.content),
    bytes: entry.bytes,
  }));
  const section = formatContextSection(entries);
  return { section, sectionBytes: utf8Bytes(section), rawBytes: total, entries };
}
