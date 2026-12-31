import { mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type Logger, noopLogger, RunResult, type RunResultInit, type ToolCallRecord } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { CallRecordWriter, type CallRecordWriterOptions, DEFAULT_MAX_REPLY_BYTES } from '../src/index.js';
import { makeTempDir } from './support.js';

// specs/agent-call-records: what is written for one agent call.

const TRACE = 'a'.repeat(32);
const SPAN = 'b'.repeat(16);
const HIDE = ['hide', 'me'].join('-');

async function setup(options: Partial<CallRecordWriterOptions> = {}) {
  const directory = await makeTempDir();
  const workdir = await makeTempDir();
  const warnings: string[] = [];
  const logger: Logger = { ...noopLogger, warn: (_c, message) => warnings.push(message) };
  const writer = new CallRecordWriter({
    directory,
    redact: (text) => text.replaceAll(HIDE, '***'),
    logger,
    ...options,
  });
  const record = (init: Partial<RunResultInit>, ids: { trace?: string; span?: string } = {}) =>
    writer.record({
      traceId: ids.trace ?? TRACE,
      spanId: ids.span ?? SPAN,
      workdir,
      result: new RunResult({ exitCode: 0, output: '', ...init }),
    });
  const read = (name: string) => readFile(join(directory, `${TRACE}.calls`, name), 'utf8');
  const files = () => readdir(join(directory, `${TRACE}.calls`)).catch(() => [] as string[]);
  return { directory, workdir, warnings, record, read, files };
}

const call = (over: Partial<ToolCallRecord> = {}): ToolCallRecord => ({
  tool: 'Read',
  kind: 'read',
  outcome: 'ok',
  ...over,
});

const report = (calls: ToolCallRecord[], over: { complete?: boolean; omitted?: number } = {}) => ({
  complete: true,
  calls,
  ...over,
});

describe('the reply file (AC-01 to AC-04, AC-12)', () => {
  it('holds the whole reply, past the 4096 characters of the event stream', async () => {
    const { record, read } = await setup();
    const output = 'x'.repeat(20_000);
    const attributes = await record({ output, exitCode: 1 });
    expect(attributes['indaba.reply.file']).toBe(`${TRACE}.calls/${SPAN}.reply.txt`);
    expect(attributes['indaba.reply.bytes']).toBe(20_000);
    expect(attributes['indaba.reply.cut']).toBeUndefined();
    expect(await read(`${SPAN}.reply.txt`)).toBe(output);
    expect(DEFAULT_MAX_REPLY_BYTES).toBe(1024 * 1024);
  });

  it('strips control sequences before redacting, so one inside a secret does not hide it', async () => {
    const { record, read } = await setup();
    const esc = String.fromCharCode(27);
    await record({ output: `a ${HIDE.slice(0, 4)}${esc}[31m${HIDE.slice(4)} b` });
    expect(await read(`${SPAN}.reply.txt`)).toBe('a *** b');
  });

  it('cuts at a whole character, with the notice inside the limit', async () => {
    const { record, read } = await setup({ maxReplyBytes: 80 });
    const attributes = await record({ output: 'é'.repeat(100) });
    const text = await read(`${SPAN}.reply.txt`);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(80);
    expect(text).toMatch(/^é+\n\[indaba: cut; 200 bytes after redaction\]\n$/);
    expect(attributes).toMatchObject({ 'indaba.reply.cut': true, 'indaba.reply.bytes': 200 });
  });

  it('marks a reply the provider cut or whose stream did not finish', async () => {
    const { record } = await setup();
    expect((await record({ truncated: true }))['indaba.reply.partial']).toBe(true);
    const other = await record({ partial: true }, { span: 'c'.repeat(16) });
    expect(other['indaba.reply.partial']).toBe(true);
  });

  it('writes no reply for raw stream lines', async () => {
    const { record, files } = await setup();
    const attributes = await record({ output: '{"raw":1}', outputUnreadable: true });
    expect(attributes['indaba.reply.omitted']).toBe('unreadable');
    expect(await files()).toEqual([]);
  });
});

describe('the tool records (AC-05 to AC-09)', () => {
  it('says unknown without a report, and zero without a file for a report of no calls', async () => {
    const { record, files } = await setup();
    const unknown = await record({});
    expect(unknown['indaba.tools.report']).toBe('unknown');
    expect(unknown['indaba.tools.count']).toBeUndefined();
    const none = await record({ toolCalls: report([]) }, { span: 'c'.repeat(16) });
    expect(none).toMatchObject({ 'indaba.tools.report': 'reported', 'indaba.tools.count': 0 });
    expect((await files()).filter((f) => f.endsWith('.jsonl'))).toEqual([]);
  });

  it('writes paths relative to the working directory and marks one that leaves it', async () => {
    const { record, read, workdir } = await setup();
    const attributes = await record({
      toolCalls: report(
        [
          call({ paths: [join(workdir, 'src', 'a.ts')], requestedRange: { start: 2, end: 3 } }),
          call({ paths: ['src\\b.ts', '.'] }),
          call({ paths: [`${workdir}/../elsewhere.txt`] }),
          call({ tool: 'Bash', kind: 'shell', command: `echo ${HIDE}` }),
        ],
        { complete: false },
      ),
    });
    expect(attributes).toMatchObject({ 'indaba.tools.report': 'partial', 'indaba.tools.count': 4 });
    const lines = (await read(`${SPAN}.tools.jsonl`))
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(lines[0]).toMatchObject({ paths: ['src/a.ts'], requestedRange: { start: 2, end: 3 } });
    expect(lines[0].outside).toBeUndefined();
    expect(lines[1].paths).toEqual(['src/b.ts', '.']);
    expect(lines[2].outside).toBe(true);
    expect(lines[3].command).toBe('echo ***');
  });

  it('bounds each field and the number of records, and stays valid JSONL', async () => {
    const { record, read } = await setup({ maxFieldChars: 5 });
    const calls = Array.from({ length: 1001 }, () => call({ pattern: `1234${'\u{1F600}'}tail` }));
    const attributes = await record({ toolCalls: report(calls, { omitted: 2 }) });
    expect(attributes).toMatchObject({ 'indaba.tools.count': 1003, 'indaba.tools.cut': true });
    const lines = (await read(`${SPAN}.tools.jsonl`))
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(lines).toHaveLength(1001);
    expect(lines[0]).toMatchObject({ pattern: '1234', cut: true });
    expect(lines.at(-1)).toEqual({ type: 'cut', recorded: 1000, omitted: 3 });
  });

  it('writes nothing for ids that are not plain hexadecimal', async () => {
    const { record, directory } = await setup();
    expect(await record({ output: 'x' }, { span: '../up' })).toEqual({});
    expect(await record({ output: 'x' }, { trace: '..' })).toEqual({});
    expect(await readdir(directory)).toEqual([]);
  });
});

describe('limits and failures (AC-03, AC-10)', () => {
  it('leaves out whole what does not fit in the allowance of the run, also for calls that end together', async () => {
    const { record, files } = await setup({ maxRunBytes: 10 });
    const [first, second] = await Promise.all([
      record({ output: '123456' }),
      record({ output: '123456' }, { span: 'c'.repeat(16) }),
    ]);
    expect(first['indaba.reply.file']).toBeDefined();
    expect(second['indaba.reply.omitted']).toBe('run_limit');
    expect(second['indaba.reply.file']).toBeUndefined();
    expect(await files()).toHaveLength(1);
  });

  it('leaves tool records out whole when the allowance is used up', async () => {
    const { record } = await setup({ maxRunBytes: 1 });
    const attributes = await record({ toolCalls: report([call()]) });
    expect(attributes['indaba.tools.omitted']).toBe('run_limit');
    expect(attributes['indaba.tools.file']).toBeUndefined();
  });

  it('writes nothing when redaction fails, and logs once', async () => {
    const { record, files, warnings } = await setup({
      redact: () => {
        throw new Error('no');
      },
    });
    const attributes = await record({ output: 'x', toolCalls: report([call()]) });
    await record({ output: 'x' });
    expect(attributes).toMatchObject({ 'indaba.reply.omitted': 'failed', 'indaba.tools.omitted': 'failed' });
    expect(await files()).toEqual([]);
    expect(warnings).toEqual(['a call record could not be redacted']);
  });

  it('never overwrites a file and never rejects', async () => {
    const { record, directory, read, warnings } = await setup();
    await mkdir(join(directory, `${TRACE}.calls`), { recursive: true });
    await writeFile(join(directory, `${TRACE}.calls`, `${SPAN}.reply.txt`), 'mine');
    const attributes = await record({ output: 'other', toolCalls: report([call()]) });
    expect(attributes['indaba.reply.omitted']).toBe('failed');
    expect(attributes['indaba.tools.file']).toBeDefined();
    expect(await read(`${SPAN}.reply.txt`)).toBe('mine');
    expect(warnings).toEqual(['a call record could not be written']);
  });
});

describe('what the review of the diff found', () => {
  it('marks every path that leaves the working directory, also past the most that are held', async () => {
    const { record, read, workdir } = await setup();
    const inside = Array.from({ length: 20 }, (_, i) => `f${i}`);
    await record({
      toolCalls: report([
        call({ paths: ['~/.ssh/id'] }),
        call({ paths: ['file:///etc/x'] }),
        call({ paths: ['C:x.txt'] }),
        call({ paths: [...inside, `${workdir}/../late`] }),
      ]),
    });
    const lines = (await read(`${SPAN}.tools.jsonl`))
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(lines.map((l) => l.outside)).toEqual([true, true, true, true]);
  });

  it('compares paths before redaction, and keeps only the redacted form', async () => {
    const { directory } = await setup();
    const writer = new CallRecordWriter({ directory, redact: (t) => t.replaceAll('work', '***') });
    const result = new RunResult({
      exitCode: 0,
      output: '',
      toolCalls: report([call({ paths: ['//server/share/work/a-work.ts'] })]),
    });
    await writer.record({ traceId: TRACE, spanId: SPAN, workdir: '//server/share/work', result });
    const line = JSON.parse(await readFile(join(directory, `${TRACE}.calls`, `${SPAN}.tools.jsonl`), 'utf8'));
    expect(line).toMatchObject({ paths: ['a-***.ts'] });
    expect(line.outside).toBeUndefined();
  });

  it('takes a report with no list of calls as no report, and never rejects', async () => {
    const { record } = await setup();
    const attributes = await record({ toolCalls: { complete: true } as never });
    expect(attributes['indaba.tools.report']).toBe('unknown');
  });

  it('writes nothing through a link in place of the folder', async () => {
    const { record, directory } = await setup();
    const elsewhere = await makeTempDir();
    await symlink(elsewhere, join(directory, `${TRACE}.calls`), 'junction');
    const attributes = await record({ output: 'x' });
    expect(attributes['indaba.reply.omitted']).toBe('failed');
    expect(await readdir(elsewhere)).toEqual([]);
  });
});
