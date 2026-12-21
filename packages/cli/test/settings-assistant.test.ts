import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { createLogger } from '@indaba/core';
import type { Detection } from '@indaba/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Io } from '../src/main.js';
import { settingsAssistantCommand } from '../src/settings-assistant.js';

/** specs/assistant-model-picker, AC-09: the person chooses and confirms before anything is written. */

const detection: Detection = {
  choices: [
    { id: 'found:claude', label: 'Claude Code', kind: 'agent', runner: 'claude-code', needsModel: false },
    { id: 'found:openrouter', label: 'OpenRouter', kind: 'service', runner: 'openrouter', needsModel: true },
  ],
  unavailable: [{ label: 'gemini', reason: 'not proven' }],
};

let base: string;
let file: string;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'indaba-settings-assistant-'));
  file = join(base, 'indaba', 'assistant.yml');
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const COPILOT = join(tmpdir(), 'copilot.exe');

async function run(
  answers: string | undefined,
  args: readonly string[] = [],
  found = detection,
  findProgram: (program: string) => string | undefined = (p) => (p === 'copilot' ? COPILOT : undefined),
) {
  let out = '';
  let err = '';
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  stdout.on('data', (chunk) => {
    out += String(chunk);
  });
  if (answers !== undefined) stdin.end(answers);
  const io: Io = {
    stdout: {
      write: (text) => {
        out += text;
      },
    },
    stderr: {
      write: (text) => {
        err += text;
      },
    },
    env: {},
    cwd: base,
    ...(answers === undefined ? {} : { terminal: { stdin, stdout } }),
  };
  const status = await settingsAssistantCommand(args, io, {
    logger: createLogger({ sinks: [], clock: () => new Date(0), level: 'info' }),
    profilesFile: file,
    detect: () => found,
    findProgram,
  });
  return { status, out, err };
}

const written = (): Promise<string> => readFile(file, 'utf8');

describe('indaba settings assistant', () => {
  it('only prints without a terminal or with --plain', async () => {
    const plain = await run(undefined);
    expect(plain.status).toBe(0);
    expect(plain.out).toContain('1) Claude Code  (default model)');
    expect(plain.out).toContain('gemini: not proven');
    expect((await run('1\ny\n', ['--plain'])).out).not.toContain('Which');
    await expect(written()).rejects.toThrow();
  });

  it('writes what was chosen and confirmed, after saying where content goes', async () => {
    const result = await run('1, 2\na/model\ny\n');
    expect(result.out).toContain('model "a/model"');
    expect(result.out).toContain('whatever service that agent talks to');
    expect(await written()).toContain('found-openrouter');
    expect((await run('1\ny\n')).out).toContain('already turned on');
  });

  it('writes nothing without a confirmation, a valid number or a valid model', async () => {
    for (const answers of ['\n', '7\n', 'x\n', '2\n-bad\n', '1\nn\n', '1\n', '']) {
      const result = await run(answers);
      expect(result.out).toContain('Nothing was turned on.');
    }
    await expect(written()).rejects.toThrow();
  });

  it('says before the question that agy can still search the web', async () => {
    const agy: Detection = {
      choices: [
        { id: 'found:antigravity', label: 'A', kind: 'agent', runner: 'antigravity', needsModel: false },
      ],
      unavailable: [],
    };
    const result = await run('1\n\nn\n', [], agy);
    expect(result.out).toContain('can still search the web');
  });

  it('leaves out only the choice whose model name is wrong', async () => {
    const result = await run('1,2\n-bad\ny\n');
    expect(result.out).toContain('OpenRouter is left out');
    expect(await written()).toContain('found-claude');
    expect(await written()).not.toContain('openrouter');
  });

  it('leaves a file with problems unchanged', async () => {
    await run('1\ny\n');
    await writeFile(file, 'profiles: 3\n');
    const result = await run('1\ny\n');
    expect(result.status).toBe(1);
    expect(result.err).toContain('was not changed');
    expect(await written()).toBe('profiles: 3\n');
  });

  it('asks nothing when nothing can be used, and reports bad options and help', async () => {
    expect((await run('', [], { choices: [], unavailable: [] })).out).toContain('none that the assistant');
    expect((await run(undefined, ['--nope'])).status).toBe(2);
    expect((await run(undefined, ['--help'])).out).toContain('Usage: indaba settings assistant');
  });
});

describe('an agent of your own (specs/assistant-own-agent)', () => {
  it('asks for it, shows the whole command and writes its full path', async () => {
    const result = await run('a\ncopilot\n--acp\ny\n');
    expect(result.out).toContain('Agent Client Protocol');
    expect(result.out).toContain('copilot.exe --acp');
    const text = await written();
    expect(text).toContain('name: own-copilot');
    expect(text).toContain('runner: acp');
    expect(text).toContain('--acp');
    expect((await run('a\ncopilot\n--acp\ny\n')).out).toContain('already turned on');
  });

  it('takes a quoted path, and can be added beside a found model or with nothing found', async () => {
    const seen: string[] = [];
    await run('1 a\n"/opt/my agent"\n\ny\n', [], detection, (program) => {
      seen.push(program);
      return COPILOT;
    });
    expect(seen).toEqual(['/opt/my agent']);
    expect(await written()).toContain('found-claude');
    await rm(file);
    const nothing = await run('a\ncopilot\n--acp\ny\n', [], { choices: [], unavailable: [] });
    expect(nothing.status).toBe(0);
    expect(await written()).toContain('own-copilot');
  });

  it('adds nothing for a program that cannot be started, no program, or an ended input', async () => {
    expect((await run('a\nnope\n')).out).toContain('cannot be started');
    for (const answers of ['a\n\n', 'a\n', 'a\ncopilot\n']) {
      expect((await run(answers)).out).toContain('Nothing was turned on.');
    }
    await expect(written()).rejects.toThrow();
  });
});

describe('the warning about an agent of your own (specs/assistant-own-agent, AC-05)', () => {
  it('is shown before the yes for every one, with a note for copilot and for opencode', async () => {
    const copilot = await run('a\ncopilot\n--acp\nn\n');
    expect(copilot.out).toContain('read a file outside the project folder');
    expect(copilot.out).toContain('counts against your Copilot plan');
    expect(copilot.out).toContain('recommended are a model service');
    const opencode = await run('a\nx\n\nn\n', [], detection, () => '/opt/opencode');
    expect(opencode.out).toContain('OpenCode: not tried');
    const other = await run('a\nmine\n\nn\n', [], detection, () => '/opt/mine');
    expect(other.out).toContain('may act without asking');
    expect(other.out).not.toContain('GitHub Copilot CLI: in one test');
  });
});
