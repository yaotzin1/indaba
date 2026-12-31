import { TokenUsage, type ToolCallReport } from '@indaba/core';
import { lineRange, named, type PendingCall, positive, ToolCallCollector } from './tool-calls.js';

/**
 * What Claude Code printed with `--output-format stream-json --verbose`, reduced to what a runner reports.
 * `usage`, `costUsd` and `model` are present only when the CLI gave them in a well-formed way.
 */
export interface ClaudeStreamResult {
  /** The `result` of the final event, else the text of the last assistant message that has text, else ''. */
  readonly text: string;
  /** A `result` event was found. */
  readonly complete: boolean;
  /** Some line was a JSON object, so the output is the CLI's stream and not a plain message. */
  readonly recognised: boolean;
  readonly usage?: TokenUsage;
  readonly costUsd?: number;
  readonly model?: string;
  /** The files read and searched and the shell commands run; present when the output is the CLI's stream. */
  readonly toolCalls?: ToolCallReport;
}

type Fields = Readonly<Record<string, unknown>>;

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function field(source: Fields, key: string): unknown {
  return Object.hasOwn(source, key) ? source[key] : undefined;
}

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** A token count: a whole number small enough to add to others without losing precision. */
function tokens(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;

function parseLine(raw: string): Fields | undefined {
  const text = raw.trim();
  if (text === '') {
    return undefined;
  }
  try {
    const value: unknown = JSON.parse(text);
    return isFields(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Prompt tokens are the fresh ones plus those written to and read from the cache; absent cache fields are 0. */
function usageOf(value: unknown): TokenUsage | undefined {
  if (!isFields(value)) {
    return undefined;
  }
  const input = tokens(field(value, 'input_tokens'));
  const output = tokens(field(value, 'output_tokens'));
  if (input === undefined || output === undefined) {
    return undefined;
  }
  let cached = 0;
  for (const key of ['cache_creation_input_tokens', 'cache_read_input_tokens']) {
    const present = field(value, key);
    if (present === undefined) {
      continue;
    }
    const extra = tokens(present);
    if (extra === undefined) {
      return undefined;
    }
    cached += extra;
  }
  const prompt = input + cached;
  return Number.isSafeInteger(prompt) ? new TokenUsage(prompt, output) : undefined;
}

function modelOf(value: unknown): string | undefined {
  if (!isFields(value)) {
    return undefined;
  }
  const names = Object.keys(value);
  const only = names.length === 1 ? names[0] : undefined;
  return only !== undefined && MODEL_NAME.test(only) ? only : undefined;
}

function assistantText(event: Fields): string | undefined {
  const message = field(event, 'message');
  const content = isFields(message) ? field(message, 'content') : undefined;
  if (!Array.isArray(content)) {
    return undefined;
  }
  let text: string | undefined;
  for (const block of content as readonly unknown[]) {
    if (isFields(block) && field(block, 'type') === 'text') {
      const part = field(block, 'text');
      if (typeof part === 'string') {
        text = (text ?? '') + part;
      }
    }
  }
  return text;
}

/** The tools that read a file, search, or run a command in a shell (specs/agent-call-records). */
function callOf(tool: string, input: Fields): PendingCall | undefined {
  const path = named(field(input, 'file_path')) ?? named(field(input, 'path'));
  const paths = path === undefined ? {} : { paths: [path] };
  switch (tool) {
    case 'Read': {
      const range = lineRange(field(input, 'offset'), { count: field(input, 'limit') });
      return { tool, kind: 'read', ...paths, ...(range === undefined ? {} : { requestedRange: range }) };
    }
    case 'Grep':
    case 'Glob': {
      const pattern = named(field(input, 'pattern'));
      return { tool, kind: 'search', ...paths, ...(pattern === undefined ? {} : { pattern }) };
    }
    case 'Bash':
    case 'PowerShell':
    case 'Monitor': {
      const command = named(field(input, 'command'));
      return { tool, kind: 'shell', ...(command === undefined ? {} : { command }) };
    }
    default:
      return undefined;
  }
}

function blocksOf(event: Fields): readonly Fields[] {
  const message = field(event, 'message');
  const content = isFields(message) ? field(message, 'content') : undefined;
  return Array.isArray(content) ? (content as readonly unknown[]).filter(isFields) : [];
}

function openCalls(event: Fields, calls: ToolCallCollector): void {
  for (const block of blocksOf(event)) {
    const id = named(field(block, 'id'));
    const tool = named(field(block, 'name'));
    const input = field(block, 'input');
    if (field(block, 'type') !== 'tool_use' || id === undefined || tool === undefined) {
      continue;
    }
    const call = callOf(tool, isFields(input) ? input : {});
    if (call !== undefined) {
      calls.put(id, call);
    }
  }
}

/** A `user` event carries the results. Only whether one failed and which lines were returned are read, never content. */
function settleCalls(event: Fields, calls: ToolCallCollector): void {
  const detail = field(event, 'tool_use_result');
  const file = isFields(detail) ? field(detail, 'file') : undefined;
  const lines = isFields(file) ? positive(field(file, 'numLines')) : undefined;
  const returned =
    isFields(file) && lines !== undefined ? lineRange(field(file, 'startLine'), { count: lines }) : undefined;
  for (const block of blocksOf(event)) {
    const id = named(field(block, 'tool_use_id'));
    if (field(block, 'type') === 'tool_result' && id !== undefined) {
      const failed = field(block, 'is_error') === true;
      calls.settle(
        id,
        failed ? 'error' : 'ok',
        !failed && calls.kindOf(id) === 'read' ? returned : undefined,
      );
    }
  }
}

function refuseCalls(final: Fields, calls: ToolCallCollector): void {
  const denials = field(final, 'permission_denials');
  if (!Array.isArray(denials)) {
    return;
  }
  for (const denial of (denials as readonly unknown[]).filter(isFields)) {
    const id = named(field(denial, 'tool_use_id'));
    if (id !== undefined) {
      calls.settle(id, 'refused');
    }
  }
}

/**
 * Reads the output of `claude -p --output-format stream-json --verbose`: one JSON object per line. The output
 * is untrusted: a line that is not an object is skipped, only named fields are read and each is checked.
 */
export function parseClaudeStream(stdout: string): ClaudeStreamResult {
  let lastAssistant = '';
  let final: Fields | undefined;
  let recognised = false;
  let skipped = false;
  const calls = new ToolCallCollector();

  for (const raw of stdout.split('\n')) {
    const event = parseLine(raw);
    if (event === undefined) {
      skipped ||= raw.trim() !== '';
      continue;
    }
    recognised = true;
    const type = field(event, 'type');
    if (type === 'result') {
      final = event;
    } else if (type === 'user') {
      settleCalls(event, calls);
    } else if (type === 'assistant') {
      openCalls(event, calls);
      const text = assistantText(event);
      if (text !== undefined) {
        lastAssistant = text;
      }
    }
  }

  if (final === undefined) {
    return {
      text: lastAssistant,
      complete: false,
      recognised,
      ...(recognised ? { toolCalls: calls.report(false) } : {}),
    };
  }
  refuseCalls(final, calls);

  // An error result (error_max_turns, error_during_execution) has no result string: its usage still counts.
  const answer = field(final, 'result');
  const usage = usageOf(field(final, 'usage'));
  const costUsd = count(field(final, 'total_cost_usd'));
  const model = modelOf(field(final, 'modelUsage'));
  return {
    text: typeof answer === 'string' ? answer : lastAssistant,
    complete: true,
    recognised,
    toolCalls: calls.report(!skipped),
    ...(usage !== undefined ? { usage } : {}),
    ...(costUsd !== undefined ? { costUsd } : {}),
    ...(model !== undefined ? { model } : {}),
  };
}
