import { createRedactor, type GuardResult } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { GuardRegistry, StepExecutor } from '../src/index.js';
import { FakeRegistry, makeTempDir } from './support.js';

// specs/reply-check, AC-07: the saved file is redacted and a program can still read it.

const PEM = ['-----BEGIN RSA', 'PRIVATE KEY-----'].join(' ');
const SECRET = ['hunter', '"two"'].join('');

async function kept(reply: string, guards = GuardRegistry.withDefaults(), type = 'reply_is_json') {
  const files: [string, string][] = [];
  const executor = new StepExecutor({
    runners: new FakeRegistry([]),
    guards,
    tracer: undefined as never,
    redact: createRedactor({ values: [SECRET] }),
  });
  const step = { id: 's', outputs: [], guards: [{ type, paths: [] }] } as never;
  const run = executor.validate(step, await makeTempDir(), undefined, undefined, undefined, {
    text: reply,
    keep: async (form, content) => {
      files.push([form, content]);
    },
  });
  return { run, files };
}

describe('the saved reply', () => {
  it.each([
    ['a key block opener in a sentence', { body: `looks for ${PEM} only`, rest: 'kept' }],
    ['a token in a quoted address', { body: 'shows "https://h/x?token=abc" in clear', rest: 'kept' }],
    ['a key named authorization', { authorization: null, rest: 'kept' }],
    ['a secret that JSON escapes', { body: `uses ${SECRET} here`, rest: 'kept' }],
    ['a header value', { authorization: 'abcdef123456', rest: 'kept' }],
  ])('stays readable JSON with %s', async (_name, value) => {
    const { run, files } = await kept(JSON.stringify(value));
    expect((await run).ok).toBe(true);

    const [form, content] = files[0] ?? ['', ''];
    expect(form).toBe('json');
    expect(JSON.parse(content).rest).toBe('kept');
    expect(content).not.toContain('hunter');
    expect(content).not.toContain('abcdef123456');
  });

  it('keeps the text of an unchanged reply as it was', async () => {
    const { run, files } = await kept('{ "a" : 1 }');
    await run;

    expect(files).toEqual([['json', '{ "a" : 1 }']]);
  });

  it('drops the earlier value of a repeated key, which parsing would leave unread', async () => {
    const { run, files } = await kept(`{"k":${JSON.stringify(SECRET)},"k":"safe"}`);
    await run;

    expect(files).toEqual([['json', '{"k":"safe"}']]);
  });

  it('saves a reply nested too deep to rewrite as text', async () => {
    const { run, files } = await kept(`{"a":${'['.repeat(200000)}${']'.repeat(200000)}}`);
    await run;

    expect(files[0]?.[0]).toBe('txt');
  });

  it('is kept when a guard that reads it throws', async () => {
    const guards = new GuardRegistry().register({
      type: 'throws',
      readsReply: true,
      check: async (): Promise<GuardResult> => {
        throw new Error('boom');
      },
    });
    const { run, files } = await kept('not json', guards, 'throws');

    await expect(run).rejects.toThrow('boom');
    expect(files).toEqual([['txt', 'not json']]);
  });
});
