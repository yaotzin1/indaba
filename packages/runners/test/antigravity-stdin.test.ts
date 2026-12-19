import { describe, expect, it } from 'vitest';
import { parseAntigravityStream } from '../src/antigravity-stream.js';
import { AntigravityRunner } from '../src/index.js';
import { FakeSpawner, TMP } from './support.js';

const line = (value: unknown): string => `${JSON.stringify(value)}\n`;

const init = line({ event: 'init', init: { cwd: 'x' } });
const delta = (step: number, text: string) =>
  line({
    event: 'step_update',
    step_update: { step_index: step, state: 'ACTIVE', step_type: 'agent_response', text_delta: text },
  });
const result = (body: Record<string, unknown>) => line({ event: 'result', result: body });
const usage = {
  input_tokens: 12516,
  output_tokens: 1504,
  thinking_tokens: 1321,
  cache_read_tokens: 9131,
  total_tokens: 14020,
};

/** A spawner that prints `stdout` in chunks that cut lines in half. */
function printing(stdout: string, outcome: { exitCode?: number } = {}) {
  return new FakeSpawner((spec) => {
    for (let at = 0; at < stdout.length; at += 11) {
      spec.onData('stdout', stdout.slice(at, at + 11));
    }
    return outcome;
  });
}

describe('AntigravityRunner sends the prompt on standard input (specs/prompt-on-stdin AC-05)', () => {
  it('puts a prompt far past the Windows command-line limit in the input, one JSON line, and not in the arguments', async () => {
    const spawner = printing(result({ status: 'SUCCESS', response: 'ok\n', usage }));
    const prompt = `-p start\n${'x'.repeat(100_000)}"quoted" end`;
    await new AntigravityRunner({ spawner, usePty: true }).run({ prompt, workdir: TMP });

    const input = spawner.last.input ?? '';
    expect(input.endsWith('\n')).toBe(true);
    expect(input.indexOf('\n')).toBe(input.length - 1);
    expect(JSON.parse(input)).toEqual({ event: 'user', message: { content: prompt } });
    expect(spawner.last.command.every((argument) => argument.length < 100)).toBe(true);
    expect(spawner.last.usePty).toBe(false);
  });

  it('reports the answer, the tokens (cache included in the prompt) and the model, and gives onOutput the answer once', async () => {
    const spawner = printing(
      `${init}${delta(1, 'o')}${delta(1, 'k')}${result({ status: 'SUCCESS', response: 'ok\n', usage })}`,
    );
    const seen: string[] = [];
    const run = await new AntigravityRunner({ spawner }).run({
      prompt: 'p',
      workdir: TMP,
      model: 'some-model',
      onOutput: (chunk) => seen.push(chunk),
    });

    expect(run.output).toBe('ok\n');
    expect(run.exitCode).toBe(0);
    expect(run.usage?.inputTokens).toBe(12516 + 9131);
    expect(run.usage?.outputTokens).toBe(1504);
    expect(run.model).toBe('some-model');
    expect(seen).toEqual(['ok\n']);
  });

  it('is a failure when agy exits 0 with status ERROR, and shows its error', async () => {
    const error = 'failed to decode stream input: bad';
    const run = await new AntigravityRunner({
      spawner: printing(result({ status: 'ERROR', response: '', error })),
    }).run({
      prompt: 'p',
      workdir: TMP,
    });

    expect(run.exitCode).toBe(1);
    expect(run.output).toBe(error);
    expect(run.usage).toBeUndefined();
  });

  it('is a failure when the stream ends with no result event, even on exit 0, and says so', async () => {
    const run = await new AntigravityRunner({ spawner: printing(`${init}${delta(1, 'half')}`) }).run({
      prompt: 'p',
      workdir: TMP,
    });
    expect(run.exitCode).toBe(1);
    expect(run.output).toBe('half');
    expect(run.errorOutput).toContain('without a result event');
  });

  it('shows the raw lines when a cut stream holds nothing readable', async () => {
    const run = await new AntigravityRunner({ spawner: printing(init, { exitCode: 1 }) }).run({
      prompt: 'p',
      workdir: TMP,
    });
    expect(run.output).toBe(init);
  });

  it('strips terminal escapes that the JSON string decoded back into real ones', async () => {
    const esc = String.fromCharCode(27);
    const run = await new AntigravityRunner({
      spawner: printing(result({ status: 'SUCCESS', response: `${esc}[31mred${esc}[0m` })),
    }).run({ prompt: 'p', workdir: TMP });
    expect(run.output).toBe('red');
  });

  it('shows the error, not the response, when the status is not SUCCESS', async () => {
    const run = await new AntigravityRunner({
      spawner: printing(result({ status: 'ERROR', response: 'partial', error: 'boom' })),
    }).run({ prompt: 'p', workdir: TMP });
    expect(run.output).toBe('boom');
    expect(run.exitCode).toBe(1);
  });

  it('is a failure when agy ends with no answer after denying an action, and never shows the stream as the answer', async () => {
    const denied = [{ action: 'command', display_name: 'Bash' }];
    const seen: string[] = [];
    const run = await new AntigravityRunner({
      spawner: printing(
        `${init}${result({ status: 'SUCCESS', response: '', usage, denied_actions: denied })}`,
      ),
    }).run({ prompt: 'p', workdir: TMP, onOutput: (chunk) => seen.push(chunk) });

    expect(run.exitCode).toBe(1);
    expect(run.output).toBe('');
    expect(seen).toEqual([]);
    expect(run.errorOutput).toContain('an action was denied: Bash.');
    expect(run.usage?.outputTokens).toBe(1504);
  });

  it('keeps an empty answer empty when nothing was denied', async () => {
    const run = await new AntigravityRunner({
      spawner: printing(`${init}${result({ status: 'SUCCESS', response: '', denied_actions: [] })}`),
    }).run({ prompt: 'p', workdir: TMP });

    expect(run.exitCode).toBe(0);
    expect(run.output).toBe('');
  });

  it('names only a few short denied actions and ignores entries that are not named', async () => {
    const denied = [null, 'x', {}, { action: 'a'.repeat(200) }, ...Array(9).fill({ action: 'command' })];
    const run = await new AntigravityRunner({
      spawner: printing(result({ status: 'SUCCESS', response: '', denied_actions: denied })),
    }).run({ prompt: 'p', workdir: TMP });

    expect(run.errorOutput).toContain(`denied: ${'a'.repeat(40)}, command, command, command, command.`);
  });

  it('keeps the answer and succeeds when an action was denied but the agent still answered', async () => {
    const run = await new AntigravityRunner({
      spawner: printing(
        result({ status: 'SUCCESS', response: 'done', denied_actions: [{ action: 'command' }] }),
      ),
    }).run({ prompt: 'p', workdir: TMP });

    expect(run.exitCode).toBe(0);
    expect(run.output).toBe('done');
  });

  it('shows output that is no stream as it came', async () => {
    const run = await new AntigravityRunner({
      spawner: printing('flag needs an argument: -p\n', { exitCode: 2 }),
    }).run({
      prompt: 'p',
      workdir: TMP,
    });

    expect(run.output).toBe('flag needs an argument: -p\n');
    expect(run.exitCode).toBe(2);
  });
});

describe('parseAntigravityStream', () => {
  it('reads the response and the usage of the result event', () => {
    const parsed = parseAntigravityStream(
      `${init}${result({ status: 'SUCCESS', response: 'hello', usage })}`,
    );
    expect(parsed).toMatchObject({ text: 'hello', complete: true, recognised: true, succeeded: true });
    expect(parsed.usage?.inputTokens).toBe(21647);
  });

  it('falls back to the last agent response when the stream has no result event', () => {
    const parsed = parseAntigravityStream(`${delta(1, 'old')}${delta(3, 'new ')}${delta(3, 'text')}`);
    expect(parsed).toMatchObject({ text: 'new text', complete: false, recognised: true, succeeded: false });
    expect(parsed.usage).toBeUndefined();
  });

  it('reports no usage rather than zero when a count is missing or malformed, and skips junk lines', () => {
    for (const bad of [
      {},
      { input_tokens: 1 },
      { input_tokens: -1, output_tokens: 1 },
      { input_tokens: 1, output_tokens: 1, cache_read_tokens: 'x' },
    ]) {
      const parsed = parseAntigravityStream(
        `not json\n[1]\n{"a":1}\n${result({ status: 'SUCCESS', response: 'r', usage: bad })}`,
      );
      expect(parsed.text).toBe('r');
      expect(parsed.usage).toBeUndefined();
    }
  });

  it('counts a missing cache field as none', () => {
    const parsed = parseAntigravityStream(
      result({ status: 'SUCCESS', response: 'r', usage: { input_tokens: 3, output_tokens: 4 } }),
    );
    expect(parsed.usage?.inputTokens).toBe(3);
  });

  it('treats plain text as no stream', () => {
    expect(parseAntigravityStream('hello\n')).toMatchObject({ recognised: false, complete: false, text: '' });
  });
});
