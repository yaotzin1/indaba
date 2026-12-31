import { TokenUsage, type ToolCallReport } from '@indaba/core';
import { lineRange, named, type PendingCall, ToolCallCollector } from './tool-calls.js';

/**
 * What `agy --output-format stream-json` printed, reduced to what a runner reports (observed 2026-12-11).
 * The last line is `{"event":"result","result":{"status","response","error","usage"}}`; the lines before it are step
 * updates, of which the text deltas and the tool steps are read (tool steps observed with agy 1.6.5, 2026-12-30).
 */
export interface AntigravityStreamResult {
  /** The `response` of the result event; its `error` when the call failed; else the text deltas of the last agent response; else ''. */
  readonly text: string;
  /** A `result` event was found. */
  readonly complete: boolean;
  /** Some line was a JSON object with an `event`, so the output is the CLI's stream and not a plain message. */
  readonly recognised: boolean;
  /** The result event's status was SUCCESS. Unknown (false) when there was no result event. */
  readonly succeeded: boolean;
  /** What the result event says `agy` denied, as short names; absent when it names nothing. */
  readonly denied?: readonly string[];
  readonly usage?: TokenUsage;
  /** The files read and searched and the shell commands run; present when the output is the CLI's stream. */
  readonly toolCalls?: ToolCallReport;
}

/**
 * The tools that read a file, search, or run a command. `read_file` and `run_command` were observed. The others are in
 * the list `agy` prints when it starts but were not offered to a headless run, so their parameter names are not
 * confirmed: an unrecognised one leaves the call recorded by its name alone (specs/agent-call-records).
 */
const TOOL_KINDS: Readonly<Record<string, PendingCall['kind']>> = {
  read_file: 'read',
  view_file: 'read',
  grep_search: 'search',
  find_by_name: 'search',
  list_dir: 'search',
  run_command: 'shell',
};

function callOf(tool: string, parameters: Fields): PendingCall | undefined {
  const kind = Object.hasOwn(TOOL_KINDS, tool) ? TOOL_KINDS[tool] : undefined;
  if (kind === undefined) {
    return undefined;
  }
  const first = (...keys: readonly string[]): string | undefined =>
    keys.map((key) => named(field(parameters, key))).find((value) => value !== undefined);
  const path = first('Path', 'AbsolutePath', 'SearchPath', 'SearchDirectory', 'DirectoryPath');
  const pattern = kind === 'search' ? first('Query', 'Pattern') : undefined;
  const command = kind === 'shell' ? first('CommandLine') : undefined;
  const range =
    kind === 'read'
      ? lineRange(field(parameters, 'StartLine'), { end: field(parameters, 'EndLine') })
      : undefined;
  return {
    tool,
    kind,
    ...(path === undefined ? {} : { paths: [path] }),
    ...(pattern === undefined ? {} : { pattern }),
    ...(command === undefined ? {} : { command }),
    ...(range === undefined ? {} : { requestedRange: range }),
  };
}

/** One `step_update` of a tool step: `ACTIVE` opens the call, `DONE` and `ERROR` settle it. Its output is never read. */
function toolStep(update: Fields, calls: ToolCallCollector): void {
  const info = field(update, 'tool_info');
  const tool = named(field(update, 'tool_name'));
  const index = field(update, 'step_index');
  if (tool === undefined || typeof index !== 'number') {
    return;
  }
  const parameters = isFields(info) ? field(info, 'parameters') : undefined;
  const call = callOf(tool, isFields(parameters) ? parameters : {});
  if (call === undefined) {
    return;
  }
  const id = String(index);
  calls.put(id, call);
  const state = field(update, 'state');
  if (state === 'DONE' || state === 'ERROR') {
    calls.settle(id, state === 'DONE' ? 'ok' : 'error');
  }
}

/** The names come from the CLI's output and go into an error message, so they are few and short. */
const MAX_DENIED = 5;
const MAX_DENIED_NAME = 40;

function deniedOf(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const names: string[] = [];
  for (const entry of value) {
    if (!isFields(entry)) {
      continue;
    }
    const name = field(entry, 'display_name') ?? field(entry, 'action');
    if (typeof name === 'string' && name !== '') {
      names.push(name.slice(0, MAX_DENIED_NAME));
    }
  }
  return names.slice(0, MAX_DENIED);
}

type Fields = Readonly<Record<string, unknown>>;

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function field(source: Fields, key: string): unknown {
  return Object.hasOwn(source, key) ? source[key] : undefined;
}

function tokens(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function parseLine(raw: string): Fields | undefined {
  const text = raw.trim();
  if (text === '') {
    return undefined;
  }
  try {
    const value: unknown = JSON.parse(text);
    return isFields(value) && typeof field(value, 'event') === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * `input_tokens` excludes the cache (its `total_tokens` is input plus output), so the prompt is the fresh tokens plus
 * `cache_read_tokens`, as for Claude Code. A missing or malformed count means no usage: unknown is not zero.
 */
function usageOf(value: unknown): TokenUsage | undefined {
  if (!isFields(value)) {
    return undefined;
  }
  const input = tokens(field(value, 'input_tokens'));
  const output = tokens(field(value, 'output_tokens'));
  if (input === undefined || output === undefined) {
    return undefined;
  }
  const cacheField = field(value, 'cache_read_tokens');
  const cached = cacheField === undefined ? 0 : tokens(cacheField);
  if (cached === undefined || !Number.isSafeInteger(input + cached)) {
    return undefined;
  }
  return new TokenUsage(input + cached, output);
}

/** The output is untrusted: a line that is not a JSON object with an `event` is skipped and only named fields are read. */
export function parseAntigravityStream(stdout: string): AntigravityStreamResult {
  let final: Fields | undefined;
  let recognised = false;
  let deltas = '';
  let deltaStep: unknown;
  let skipped = false;
  const calls = new ToolCallCollector();

  for (const raw of stdout.split('\n')) {
    const event = parseLine(raw);
    if (event === undefined) {
      skipped ||= raw.trim() !== '';
      continue;
    }
    recognised = true;
    const name = field(event, 'event');
    if (name === 'result') {
      const body = field(event, 'result');
      if (isFields(body)) {
        final = body;
      }
    } else if (name === 'step_update') {
      const update = field(event, 'step_update');
      if (isFields(update) && field(update, 'step_type') === 'tool') {
        toolStep(update, calls);
      }
      const delta = isFields(update) ? field(update, 'text_delta') : undefined;
      if (isFields(update) && field(update, 'step_type') === 'agent_response' && typeof delta === 'string') {
        const step = field(update, 'step_index');
        deltas = step === deltaStep ? deltas + delta : delta;
        deltaStep = step;
      }
    }
  }

  if (final === undefined) {
    return {
      text: deltas,
      complete: false,
      recognised,
      succeeded: false,
      ...(recognised ? { toolCalls: calls.report(false) } : {}),
    };
  }
  const response = field(final, 'response');
  const error = field(final, 'error');
  const succeeded = field(final, 'status') === 'SUCCESS';
  const errorText = typeof error === 'string' && error !== '' ? error : undefined;
  const text =
    !succeeded && errorText !== undefined
      ? errorText
      : typeof response === 'string' && response !== ''
        ? response
        : (errorText ?? deltas);
  const usage = usageOf(field(final, 'usage'));
  const denied = deniedOf(field(final, 'denied_actions'));
  return {
    text,
    complete: true,
    recognised,
    succeeded,
    toolCalls: calls.report(!skipped),
    ...(denied.length > 0 ? { denied } : {}),
    ...(usage !== undefined ? { usage } : {}),
  };
}
