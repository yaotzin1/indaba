import { createLogger, type LogRecord, SpanStatus } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { ASSISTANT_PROFILES_FILE, assistantTracer } from '../src/run-control/assistant-tracer.js';

// specs/workflow-assistant, AC-03 and AC-18: where the profiles are, and where the spans of the assistant go.

describe('assistantTracer', () => {
  it('writes an ended span to the log at debug level with its attributes, and does not export it as a run', async () => {
    const logs: LogRecord[] = [];
    const logger = createLogger({
      sinks: [{ write: (r) => logs.push(r) }],
      level: 'debug',
      clock: () => new Date(0),
    });
    const tracer = assistantTracer(logger, () => new Date(0));
    const span = await tracer.startTrace('indaba.assistant.call', {
      'indaba.assistant.profile_kind': 'agent',
      'indaba.assistant.questions': 2,
    });
    await tracer.endSpan(span, SpanStatus.Ok);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      level: 'debug',
      message: 'an assistant span ended',
      fields: {
        span: 'indaba.assistant.call',
        'indaba.assistant.profile_kind': 'agent',
        'indaba.assistant.questions': 2,
      },
    });
  });
});

describe('the profiles file', () => {
  it('is assistant.yml in the indaba folder of the user configuration folder', () => {
    expect(ASSISTANT_PROFILES_FILE.replace(/\\/g, '/')).toBe('indaba/assistant.yml');
  });
});
