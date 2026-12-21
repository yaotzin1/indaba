import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { canRunWithoutTools, PermissionLevel, PermissionMode, type RunRequest } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import {
  AcpRunner,
  AntigravityRunner,
  ClaudeRunner,
  CodexRunner,
  OpenClawRunner,
  OpenRouterRunner,
  ShellRunner,
} from '../src/index.js';
import { FakeAgent } from './acp-support.js';
import { FakeSpawner, TMP } from './support.js';

/** specs/workflow-assistant, AC-10: a call without tools, and which runners say they can make one. */

const OPTIONS = [
  { optionId: 'yes', kind: 'allow_once', name: 'Allow' },
  { optionId: 'no', kind: 'reject_once', name: 'Reject' },
];

describe('which runners declare a call without tools', () => {
  it('is declared by claude-code, openrouter and acp, and by no other built-in', () => {
    expect(canRunWithoutTools(new ClaudeRunner())).toBe(true);
    expect(canRunWithoutTools(new OpenRouterRunner({ apiKey: 'k' }))).toBe(true);
    expect(canRunWithoutTools(new AcpRunner())).toBe(true);
    expect(canRunWithoutTools(new OpenClawRunner())).toBe(false);
    expect(canRunWithoutTools(new CodexRunner())).toBe(false);
    expect(canRunWithoutTools(new ShellRunner())).toBe(false);
  });
});

describe('claude-code without tools', () => {
  const commandOf = async (extraArgs?: readonly string[]): Promise<readonly string[]> => {
    const spawner = new FakeSpawner();
    const runner = new ClaudeRunner({
      spawner,
      usePty: false,
      ...(extraArgs === undefined ? {} : { extraArgs }),
    });
    await runner.run({
      prompt: 'p',
      workdir: TMP,
      withoutTools: true,
      permissionLevel: 'read',
      mcpServers: [{ name: 's', command: 'x', args: [], env: {} }],
    });
    return spawner.last.command;
  };
  const EXPECTED = [
    'claude',
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--tools',
    '',
    '--strict-mcp-config',
    '--no-chrome',
    '--permission-mode',
    'dontAsk',
  ];

  it('offers no built-in tool and no MCP server', async () => {
    expect(await commandOf()).toEqual(EXPECTED);
  });

  // The assistant asks at `read`, which for an ordinary run is plan mode: a model in plan mode writes a plan instead of
  // the answer it was asked for, so a call without tools never uses it.
  it('is never put in plan mode, whatever level the call asks for', async () => {
    const spawner = new FakeSpawner();
    const runner = new ClaudeRunner({ spawner, usePty: false });
    for (const permissionLevel of [undefined, 'read', 'edit', 'full'] as const) {
      await runner.run({
        prompt: 'p',
        workdir: TMP,
        withoutTools: true,
        ...(permissionLevel === undefined ? {} : { permissionLevel }),
      });
      expect(spawner.last.command).toEqual(EXPECTED);
    }
  });

  it('leaves out every extra argument of the embedder', async () => {
    expect(await commandOf(['--allowedTools', 'Read', '--add-dir', '/x', '--verbose'])).toEqual(EXPECTED);
  });
});

describe('acp without tools', () => {
  it('refuses every permission and file request, and passes no MCP server', async () => {
    await mkdir(join(TMP, 'src'), { recursive: true });
    await writeFile(join(TMP, 'src', 'a.txt'), 'content');
    const answers: unknown[] = [];
    const errors: string[] = [];
    const agent = new FakeAgent({
      prompt: async (_message, wire, reply) => {
        for (const kind of ['read', 'search', 'fetch', 'think', 'switch_mode', 'other', 'edit', 'execute']) {
          answers.push(
            await wire.ask('session/request_permission', {
              sessionId: 's1',
              toolCall: { kind, locations: [{ path: join(TMP, 'src', 'a.txt') }] },
              options: OPTIONS,
            }),
          );
        }
        for (const method of ['fs/read_text_file', 'fs/write_text_file']) {
          await wire
            .ask(method, { sessionId: 's1', path: join(TMP, 'src', 'a.txt'), content: 'x' })
            .catch((error: Error) => errors.push(error.message));
        }
        reply({ stopReason: 'end_turn' });
      },
    });
    const request: RunRequest = {
      prompt: 'p',
      workdir: TMP,
      agent: { command: ['agent'] },
      withoutTools: true,
      permissionLevel: 'read',
      // Even a block that would allow it opens nothing.
      permissions: { fsRead: ['**'], fsWrite: ['**'], terminal: PermissionMode.Allow },
      mcpServers: [{ name: 's', command: 'x', args: [], env: {} }],
    };
    const result = await new AcpRunner({ spawner: agent }).run(request);

    expect(result.exitCode).toBe(0);
    expect(answers).toHaveLength(8);
    for (const answer of answers) {
      expect(answer).toEqual({ outcome: { outcome: 'selected', optionId: 'no' } });
    }
    expect(errors).toEqual(['File access was not offered.', 'File access was not offered.']);
    expect(agent.received[0]?.params).toMatchObject({
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    });
    expect(agent.received[1]?.params).toMatchObject({ mcpServers: [] });
  });
});

describe('antigravity without tools', () => {
  class Seen extends AntigravityRunner {
    args(extra: Partial<RunRequest>): readonly string[] {
      return this.command({ prompt: 'p', workdir: '.', ...extra });
    }
  }

  it('denies reading, writing, commands, pages and MCP for that run only, and keeps no extra argument', () => {
    const runner = new Seen({ extraArgs: ['--dangerously-skip-permissions'] });
    const args = runner.args({ withoutTools: true, permissionLevel: PermissionLevel.Read, model: 'm' });
    expect(canRunWithoutTools(runner)).toBe(true);
    expect(args).not.toContain('--dangerously-skip-permissions');
    expect(args).not.toContain('--mode');
    expect(args).toEqual(expect.arrayContaining(['--model', 'm', '-p=']));
    const settings = JSON.parse(args[args.indexOf('--settings') + 1] ?? '{}');
    expect(settings.allowNonWorkspaceAccess).toBe(false);
    expect(settings.permissions.allow).toEqual([]);
    for (const tool of ['read_file', 'write_file', 'command', 'read_url', 'execute_url', 'mcp']) {
      expect(settings.permissions.deny).toContain(`${tool}(*)`);
    }
  });

  it('leaves a run with tools as it was', () => {
    expect(new Seen().args({})).not.toContain('--settings');
  });
});
