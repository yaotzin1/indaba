import { inspect } from 'node:util';
import { RunnerUnavailableError } from '@indaba/core';
import { afterEach, describe, expect, it } from 'vitest';
import { NodeProcessSpawner, type ProcessSpec, type PtyModule } from '../src/index.js';
import { TMP } from './support.js';

// A pid that no process owns, so a tree kill would hit nothing.
const NO_SUCH_PID = 2147483646;
const NUL = String.fromCharCode(0);

const platform = Object.getOwnPropertyDescriptor(process, 'platform');

function pretendToBe(value: string): void {
  Object.defineProperty(process, 'platform', { ...platform, value });
}

afterEach(() => {
  if (platform !== undefined) {
    Object.defineProperty(process, 'platform', platform);
  }
});

/** A pseudo-terminal that only notes the arguments it was given, and ends at once. */
function recordingPty(): { readonly module: PtyModule; readonly started: string[][] } {
  const started: string[][] = [];
  const module: PtyModule = {
    spawn: (_file, args) => {
      started.push(args);
      return {
        pid: NO_SUCH_PID,
        onData: () => undefined,
        onExit: (listener) => queueMicrotask(() => listener({ exitCode: 0 })),
        kill: () => undefined,
      };
    },
  };
  return { module, started };
}

/** A real child that prints the one argument it received. */
function echo(argument: string, onData: ProcessSpec['onData'] = () => undefined): ProcessSpec {
  return {
    command: [
      process.execPath,
      '-e',
      'process.stdout.write(JSON.stringify(process.argv.slice(1)))',
      argument,
    ],
    cwd: TMP,
    env: {},
    usePty: true,
    timeoutSeconds: 60,
    onData,
  };
}

// node-pty leaves these unquoted, so Windows splits them at every space or tab: an argument that starts and ends with a
// quote, and one that is a single space or tab, which then disappears.
const SPLIT = ['"fix the --bug"', '"a\tb"', '" "', '"one" and "two"', ' ', '\t'];
const CARRIED = [
  'say "hi" now',
  '"open only',
  'close only"',
  '""',
  '"',
  '"no-space"',
  'plain words',
  '',
  '  ',
  'a ',
];

describe('an argument a pseudo-terminal would not carry as written', () => {
  it.each(SPLIT)('goes over pipes on Windows, whole: %j', async (argument) => {
    pretendToBe('win32');
    const pty = recordingPty();
    let output = '';
    const spawner = new NodeProcessSpawner({ loadPty: async () => pty.module });

    const outcome = await spawner.run(
      echo(argument, (_stream, chunk) => {
        output += chunk;
      }),
    );

    expect(pty.started).toEqual([]);
    expect(outcome).toMatchObject({ mode: 'piped', exitCode: 0 });
    expect(JSON.parse(output)).toEqual([argument]);
  });

  it.each(CARRIED)('stays in the pseudo-terminal on Windows: %j', async (argument) => {
    pretendToBe('win32');
    const pty = recordingPty();
    const spawner = new NodeProcessSpawner({ loadPty: async () => pty.module });

    const outcome = await spawner.run(echo(argument));

    expect(outcome.mode).toBe('pty');
    expect(pty.started[0]?.at(-1)).toBe(argument);
  });

  it.each(SPLIT)(
    'stays in the pseudo-terminal elsewhere, which passes arguments one by one: %j',
    async (argument) => {
      pretendToBe('linux');
      const pty = recordingPty();
      const spawner = new NodeProcessSpawner({ loadPty: async () => pty.module });

      const outcome = await spawner.run(echo(argument));

      expect(outcome.mode).toBe('pty');
      expect(pty.started[0]?.at(-1)).toBe(argument);
    },
  );

  it.each(['win32', 'linux', 'darwin'])('refuses an argument holding a NUL on %s', async (system) => {
    pretendToBe(system);
    const pty = recordingPty();
    const spawner = new NodeProcessSpawner({ loadPty: async () => pty.module });

    const run = spawner.run(echo(`secret words${NUL}and the rest`));

    const error: unknown = await run.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(RunnerUnavailableError);
    // Nothing of the arguments travels on the error, its cause included.
    expect(inspect(error, { depth: 5 })).not.toContain('secret words');
    expect(pty.started).toEqual([]);
  });

  it.each(['win32', 'linux'])(
    'gives the pseudo-terminal no empty program name on %s: it starts a shell',
    async (system) => {
      pretendToBe(system);
      const pty = recordingPty();
      const spawner = new NodeProcessSpawner({ loadPty: async () => pty.module });

      const run = spawner.run({ ...echo('words'), command: ['', 'words'] });

      await expect(run).rejects.toThrow(RunnerUnavailableError);
      expect(pty.started).toEqual([]);
    },
  );
});
