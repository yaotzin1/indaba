import { TokenUsage } from '@indaba/core';

/**
 * What `agy --output-format stream-json` printed, reduced to what a runner reports (observed 2026-12-11).
 * The last line is `{"event":"result","result":{"status","response","error","usage"}}`; the lines before it are step
 * updates, which carry nothing the runner needs.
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

  for (const raw of stdout.split('\n')) {
    const event = parseLine(raw);
    if (event === undefined) {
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
      const delta = isFields(update) ? field(update, 'text_delta') : undefined;
      if (isFields(update) && field(update, 'step_type') === 'agent_response' && typeof delta === 'string') {
        const step = field(update, 'step_index');
        deltas = step === deltaStep ? deltas + delta : delta;
        deltaStep = step;
      }
    }
  }

  if (final === undefined) {
    return { text: deltas, complete: false, recognised, succeeded: false };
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
    ...(denied.length > 0 ? { denied } : {}),
    ...(usage !== undefined ? { usage } : {}),
  };
}
