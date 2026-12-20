import { join } from 'node:path';
import { type Logger, SimpleEventDispatcher, SpanEnded, Tracer } from '@indaba/core';
import { RandomIdGenerator } from '@indaba/engine';

/** The per-user file of assistant profiles, relative to the user's configuration folder (specs/workflow-assistant, AC-03). */
export const ASSISTANT_PROFILES_FILE = join('indaba', 'assistant.yml');

/**
 * A tracer for the assistant whose spans are not exported as a run: a trace file would appear in the list of runs. Each
 * ended span is written to the logger at debug level with its name, status and attributes, which are counts and the
 * kind of the profile only (AC-17, AC-18).
 */
export function assistantTracer(logger: Logger, clock: () => Date): Tracer {
  const events = new SimpleEventDispatcher();
  events.addListener(SpanEnded, (event) => {
    logger.debug('cli.assistant', 'an assistant span ended', {
      span: event.span.name,
      status: event.span.status,
      ...event.span.attributes,
    });
  });
  return new Tracer({ now: clock }, events, new RandomIdGenerator());
}
