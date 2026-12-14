import { DEFAULT_TIMEOUT_SECONDS, type RunRequest, RunResult, type RunResultInit } from '@indaba/core';
import { buildRunnerEnvironment, type EnvironmentPolicy, withConfinedTemp } from './env.js';
import type { ProcessMode, ProcessSpawner } from './process.js';
import { withoutProjectBins } from './program.js';

/**
 * A RunResult that also says how the process ran. The engine records `mode` as a span attribute:
 * 'pty' means stdout and stderr arrived merged, 'piped' means they were captured separately.
 */
export class ProcessRunResult extends RunResult {
  readonly mode: ProcessMode;

  constructor(init: RunResultInit, mode: ProcessMode) {
    super(init);
    this.mode = mode;
  }
}

const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
const ANSI = new RegExp(`${ESC}\\[[0-9;?]*[ -/]*[@-~]|${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)`, 'g');

/** Removes CSI and OSC escape sequences and normalises CRLF. */
export function stripAnsi(text: string): string {
  return text.replace(ANSI, '').replaceAll('\r\n', '\n');
}

export interface ExecuteOptions {
  readonly spawner: ProcessSpawner;
  readonly command: readonly string[];
  readonly request: RunRequest;
  readonly usePty: boolean;
  readonly verbatimArguments?: boolean;
  /** Written to the child's standard input (specs/prompt-on-stdin); the call then runs on pipes. */
  readonly input?: string;
  readonly clean?: (text: string) => string;
  readonly signal?: AbortSignal | undefined;
  /** Which host variables the child receives. Absent: only the baseline. */
  readonly environment?: Partial<EnvironmentPolicy>;
  /**
   * `true` for command lines the workflow author wrote: they use the project's tools, so `PATH` is left as it is. An
   * agent's `PATH` is narrowed.
   */
  readonly keepPath?: boolean;
}

/** Runs one process and folds its stream, exit and timing into a result. */
export function executeProcess(options: ExecuteOptions): Promise<ProcessRunResult> {
  // The child's TEMP, TMP and TMPDIR are a directory inside its working directory, removed when the call ends.
  return withConfinedTemp(options.request.workdir, (tempDir) => runProcess(options, tempDir));
}

/** Error output held for a line of standard output to end is delivered anyway above this many characters. */
const MAX_WAITING_CHARS = 64 * 1024;
const ERROR_LEFT_OUT = '(error output too long to hold was left out here)\n';

async function runProcess(options: ExecuteOptions, tempDir: string): Promise<ProcessRunResult> {
  const { request } = options;
  const started = performance.now();
  const timeoutSeconds = request.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS;
  let stdout = '';
  let stderr = '';
  let callbackError: unknown;
  let callbackFailed = false;

  const env = buildRunnerEnvironment({
    ...(options.environment ?? {}),
    additions: request.env ?? {},
    tempDir,
  });

  // The two streams share one consumer. Error output waits for standard output to be between lines, so that it never
  // lands inside one and splits a credential apart before the engine redacts it (specs/logging, AC-25).
  let betweenLines = true;
  let waiting = '';
  let droppingLine = false;
  const deliver = (text: string): void => {
    if (text !== '' && request.onOutput !== undefined && !callbackFailed) {
      try {
        request.onOutput(text);
      } catch (error) {
        // A throwing consumer must not take down the child's event loop; surface it afterwards.
        callbackFailed = true;
        callbackError = error;
      }
    }
  };
  const releaseErrorLines = (): void => {
    if (!betweenLines) {
      return;
    }
    const upTo = waiting.lastIndexOf('\n') + 1;
    deliver(waiting.slice(0, upTo));
    waiting = waiting.slice(upTo);
  };
  /** Takes error output. Too much to hold is left out whole, never delivered in parts or into another line. */
  const holdError = (chunk: string): void => {
    let rest = chunk;
    if (droppingLine) {
      const newline = rest.indexOf('\n');
      droppingLine = newline < 0;
      rest = droppingLine ? '' : rest.slice(newline + 1);
    }
    waiting += rest;
    releaseErrorLines();
    if (waiting.length > MAX_WAITING_CHARS) {
      droppingLine = !waiting.endsWith('\n');
      waiting = ERROR_LEFT_OUT;
    }
  };

  const outcome = await options.spawner.run(
    {
      command: options.command,
      cwd: request.workdir,
      env: options.keepPath === true ? env : withoutProjectBins(env, request.workdir, process.env),
      inheritEnv: false,
      usePty: options.usePty,
      timeoutSeconds,
      ...(request.stallSeconds !== undefined ? { stallSeconds: request.stallSeconds } : {}),
      ...(options.verbatimArguments === true ? { verbatimArguments: true } : {}),
      ...(options.input === undefined ? {} : { input: options.input }),
      onData: (stream, chunk) => {
        if (stream === 'stderr') {
          stderr += chunk;
          holdError(chunk);
        } else {
          stdout += chunk;
          betweenLines = chunk.endsWith('\n');
          deliver(chunk);
          releaseErrorLines();
        }
      },
    },
    options.signal,
  );
  if (waiting !== '') {
    deliver(betweenLines ? waiting : `\n${waiting}`);
  }
  if (callbackFailed) {
    throw callbackError;
  }

  if (outcome.timedOut) {
    stderr += `\nTimed out after ${timeoutSeconds} seconds.`;
  } else if (outcome.stalled === true) {
    // Fixed text and a number from the workflow: never anything the agent printed (specs/step-stalls, AC-19).
    stderr += `\nStalled: no activity for ${request.stallSeconds ?? 0} seconds.`;
  } else if (outcome.aborted) {
    stderr += '\nAborted.';
  }
  const clean = options.clean ?? ((text: string) => text);
  return new ProcessRunResult(
    {
      exitCode: outcome.exitCode,
      output: clean(stdout),
      errorOutput: clean(stderr),
      durationMs: performance.now() - started,
      ...(request.model !== undefined ? { model: request.model } : {}),
      ...(outcome.stalled === true ? { stalled: true as const } : {}),
    },
    outcome.mode,
  );
}
