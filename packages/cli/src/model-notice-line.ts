import { formatModelNotice, modelsDiffer, SpanEnded, SpanStarted, Tracer } from '@indaba/core';
import { oneLine } from './plan-explain.js';

/** Anything the events of a run can be listened to on. */
interface Events {
  addListener<E extends object>(
    type: abstract new (...args: never[]) => E,
    listener: (event: E) => unknown,
  ): void;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * The terminal line of specs/model-mismatch-notice (AC-04): when an agent call's span ends and the tool reported another
 * model than the one asked for, `    <step>: <notice>` at every verbosity. Indaba changes nothing about the tool; it says
 * what happened. Every value is made one printable line: the step id and role come from the workflow, the model from
 * the tool.
 */
export function listenForModelNotices(events: Events, write: (line: string) => void): void {
  const stepOfSpan = new Map<string, string>();
  events.addListener(SpanStarted, (event) => {
    const stepId = text(event.span.attributes['indaba.step.id']);
    if (stepId !== undefined) {
      stepOfSpan.set(event.span.spanId, stepId);
    }
  });
  events.addListener(SpanEnded, (event) => {
    const attributes = event.span.attributes;
    const requested = text(attributes[Tracer.ATTR_MODEL]);
    const ran = text(attributes[Tracer.ATTR_RESPONSE_MODEL]);
    if (requested === undefined || ran === undefined || !modelsDiffer(requested, ran)) {
      return;
    }
    const parent = event.span.parentSpanId;
    const step = parent === undefined ? undefined : stepOfSpan.get(parent);
    const notice = formatModelNotice({
      participant: text(attributes[Tracer.ATTR_MESH_PARTICIPANT]),
      runner: text(attributes['indaba.runner']) ?? event.span.name,
      requested,
      ran,
      spanId: event.span.spanId,
    });
    write(`    ${step === undefined ? '' : `${oneLine(step)}: `}${oneLine(notice)}\n`);
  });
}
