import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PermissionMode, type StepPermissions } from '@indaba/core';
import { afterEach, describe, expect, it } from 'vitest';
import { AcpRunner } from '../src/index.js';
import { FakeAgent, type Script } from './acp-support.js';

// specs/agent-call-records, T-07: the tool calls of an ACP turn, from a fake agent.

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

async function run(script: (dir: string) => Script, permissions?: StepPermissions) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'indaba-acp-calls-')));
  dirs.push(dir);
  await writeFile(join(dir, 'a.txt'), 'one\ntwo\n');
  const runner = new AcpRunner({ spawner: new FakeAgent(script(dir)) });
  const result = await runner.run({
    prompt: 'go',
    workdir: dir,
    agent: { command: ['fake-agent'] },
    ...(permissions === undefined ? {} : { permissions }),
  });
  return { result, dir };
}

const SCOPE: StepPermissions = { fsRead: [], fsWrite: [], terminal: PermissionMode.Deny };

describe('ACP tool calls (AC-05 to AC-07)', () => {
  it('merges the updates of one call, and records searches and commands', async () => {
    const { result } = await run(() => ({
      prompt: (_m, wire, reply) => {
        wire.update({
          sessionUpdate: 'tool_call',
          toolCallId: '1',
          kind: 'read',
          locations: [{ path: 'a.txt', line: 2 }],
          rawInput: { limit: 3 },
        });
        wire.update({
          sessionUpdate: 'tool_call_update',
          toolCallId: '1',
          status: 'completed',
          content: 'SECRET',
        });
        wire.update({
          sessionUpdate: 'tool_call',
          toolCallId: '2',
          kind: 'search',
          rawInput: { query: 'needle' },
          status: 'failed',
        });
        wire.update({
          sessionUpdate: 'tool_call',
          toolCallId: '3',
          kind: 'execute',
          rawInput: { command: 'ls' },
          status: 'completed',
        });
        wire.update({ sessionUpdate: 'tool_call', toolCallId: '4', kind: 'edit', status: 'completed' });
        reply({ stopReason: 'end_turn' });
      },
    }));
    expect(result.toolCalls).toEqual({
      complete: true,
      calls: [
        { tool: 'read', kind: 'read', paths: ['a.txt'], requestedRange: { start: 2, end: 4 }, outcome: 'ok' },
        { tool: 'search', kind: 'search', pattern: 'needle', outcome: 'error' },
        { tool: 'execute', kind: 'shell', command: 'ls', outcome: 'ok' },
      ],
    });
    expect(result.partial).toBeUndefined();
  });

  it('says nothing for an agent that announces no call, and zero for one that only edits', async () => {
    const silent = await run(() => ({ prompt: (_m, _w, reply) => reply({ stopReason: 'end_turn' }) }));
    expect(silent.result.toolCalls).toBeUndefined();
    const edits = await run(() => ({
      prompt: (_m, wire, reply) => {
        wire.update({ sessionUpdate: 'tool_call', toolCallId: '1', kind: 'edit', status: 'completed' });
        reply({ stopReason: 'end_turn' });
      },
    }));
    expect(edits.result.toolCalls).toEqual({ complete: true, calls: [] });
  });

  it('records a served read once, and a refused call as refused', async () => {
    const { result, dir } = await run(
      (folder) => ({
        prompt: async (_m, wire, reply) => {
          wire.update({
            sessionUpdate: 'tool_call',
            toolCallId: '1',
            kind: 'read',
            locations: [{ path: join(folder, 'a.txt') }],
            status: 'completed',
          });
          await wire.ask('fs/read_text_file', { sessionId: 's1', path: join(folder, 'a.txt') });
          await wire
            .ask('fs/read_text_file', { sessionId: 's1', path: join(folder, 'gone.txt'), line: 1, limit: 2 })
            .catch(() => undefined);
          wire.update({
            sessionUpdate: 'tool_call',
            toolCallId: '2',
            kind: 'execute',
            rawInput: { command: 'rm x' },
          });
          await wire.ask('session/request_permission', {
            toolCall: { toolCallId: '2', kind: 'execute' },
            options: [{ optionId: 'no', kind: 'reject_once', name: 'No' }],
          });
          wire.update({ sessionUpdate: 'tool_call_update', toolCallId: '2', status: 'failed' });
          reply({ stopReason: 'end_turn' });
        },
      }),
      SCOPE,
    );
    expect(result.toolCalls?.calls.map((c) => [c.tool, c.outcome, c.paths])).toEqual([
      ['read', 'ok', [join(dir, 'a.txt')]],
      ['execute', 'refused', undefined],
      ['fs/read_text_file', 'error', [join(dir, 'gone.txt')]],
    ]);
  });

  it('marks a turn that did not end as partial', async () => {
    const { result } = await run(() => ({
      prompt: (_m, wire) => {
        wire.update({ sessionUpdate: 'tool_call', toolCallId: '1', kind: 'read' });
        wire.end();
      },
    }));
    expect(result.partial).toBe(true);
    expect(result.toolCalls).toMatchObject({ complete: false, calls: [{ outcome: 'unknown' }] });
  });
});

describe('what the review of the diff found', () => {
  it.each([
    ['max_tokens', { truncated: true }],
    ['refusal', { partial: true }],
  ])('marks a turn that stopped with %s', async (stopReason, mark) => {
    const { result } = await run(() => ({
      prompt: (_m, wire, reply) => {
        wire.update({ sessionUpdate: 'tool_call', toolCallId: '1', kind: 'read', status: 'completed' });
        reply({ stopReason });
      },
    }));
    expect(result).toMatchObject(mark);
    expect(result.toolCalls?.complete).toBe(false);
  });

  it('keeps a second range, a path from the raw input, an asked-only refusal and an id like ours', async () => {
    const { result, dir } = await run(
      (folder) => ({
        prompt: async (_m, wire, reply) => {
          const path = join(folder, 'a.txt');
          wire.update({
            sessionUpdate: 'tool_call',
            toolCallId: 'served:0',
            kind: 'execute',
            rawInput: { command: 'ls', limit: 3 },
            status: 'completed',
          });
          wire.update({ sessionUpdate: 'tool_call_update', toolCallId: 'served:0', rawInput: { limit: 9 } });
          wire.update({
            sessionUpdate: 'tool_call',
            toolCallId: '1',
            kind: 'read',
            rawInput: { path },
            locations: [],
            status: 'completed',
          });
          await wire.ask('fs/read_text_file', { sessionId: 's1', path });
          await wire.ask('fs/read_text_file', { sessionId: 's1', path, line: 2 });
          await wire
            .ask('fs/read_text_file', { sessionId: 's1', path: join(folder, '..', 'x') })
            .catch(() => undefined);
          await wire.ask('session/request_permission', {
            toolCall: { toolCallId: '7', kind: 'execute', rawInput: { command: 'rm x' } },
            options: [{ optionId: 'no', kind: 'reject_once', name: 'No' }],
          });
          reply({ stopReason: 'end_turn' });
        },
      }),
      SCOPE,
    );
    expect(result.toolCalls?.calls.map((c) => [c.tool, c.outcome, c.requestedRange?.start])).toEqual([
      ['execute', 'ok', undefined],
      ['read', 'ok', undefined],
      ['execute', 'refused', undefined],
      ['fs/read_text_file', 'ok', 2],
      ['fs/read_text_file', 'refused', undefined],
    ]);
    expect(result.toolCalls?.calls[1]?.paths).toEqual([join(dir, 'a.txt')]);
  });

  it('counts the served reads it cannot hold', async () => {
    const { result } = await run(
      (folder) => ({
        prompt: async (_m, wire, reply) => {
          for (let i = 0; i < 1002; i += 1) {
            await wire.ask('fs/read_text_file', { sessionId: 's1', path: join(folder, 'a.txt') });
          }
          reply({ stopReason: 'end_turn' });
        },
      }),
      SCOPE,
    );
    expect(result.toolCalls).toMatchObject({ complete: false, omitted: 2 });
  });
});
