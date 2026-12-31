import type { RunRequest } from '@indaba/core';
import {
  McpCapability,
  type McpCapable,
  type PermissionCapability,
  PermissionLevel,
  type ToolFreeCapable,
} from '@indaba/core';
import { AbstractCliRunner, type CliRunnerOptions, PreparedCommand } from './abstract-cli-runner.js';
import { parseAntigravityStream } from './antigravity-stream.js';
import { denialWindows, fullAccess, nativeWithGuard, withoutPermissionFlags } from './permissions.js';
import { executeProcess, ProcessRunResult, stripAnsi } from './process-runner.js';

/**
 * What a call without tools denies, for that run only (`--settings` is never saved). Observed with agy 1.6.1: these stop
 * reading, writing and commands, in a subagent too; `search_web` runs whatever rule is given, which the person is told.
 */
const NO_TOOLS_SETTINGS = JSON.stringify({
  allowNonWorkspaceAccess: false,
  permissions: {
    allow: [],
    deny: ['read_file(*)', 'write_file(*)', 'command(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)'],
  },
});

/** The message `agy -p` prints, and exits 0, when a tool needed a permission that headless mode cannot ask for (observed 2026-10-23). */
const REFUSED = /required the \S+ permission that headless mode cannot prompt for/;

export interface AntigravityRunnerOptions extends CliRunnerOptions {
  readonly binary?: string;
  readonly extraArgs?: readonly string[];
}

/**
 * Google Antigravity CLI (`agy`) in headless print mode. Headless, it refuses a tool that needs a permission and still exits 0
 * (observed once for `write_file`, 2026-10-23), so a step must write a `permissions.level` for Indaba to pass `--mode`; with no
 * level it adds nothing, as before. Shell commands need a grant in its settings.json.
 * Authenticate once interactively first: headless runs use the cached credentials.
 *
 * The prompt goes on standard input as one stream-json message, never in the arguments: a command line has a length limit
 * and a debate's prompt grows each round (specs/prompt-on-stdin). `agy -p` takes no prompt from standard input, so the
 * documented way is `--input-format stream-json` (which needs `--output-format stream-json`) and a bare `-p=`. The answer and
 * the tokens are read from the stream's last event; the call runs on pipes and hands the answer to `onOutput` once.
 */
export class AntigravityRunner extends AbstractCliRunner implements McpCapable, ToolFreeCapable {
  readonly canRunWithoutTools = true;
  readonly name = 'antigravity';
  readonly description = 'The Antigravity command line, one run per step; reads its terminal output.';
  private readonly binary: string;
  private readonly extraArgs: readonly string[];

  constructor(options: AntigravityRunnerOptions = {}) {
    super(options);
    this.binary = options.binary ?? 'agy';
    this.extraArgs = options.extraArgs ?? [];
  }

  protected override envPrefixes(): readonly string[] {
    return ['GEMINI_', 'GOOGLE_', 'ANTIGRAVITY_'];
  }

  mcpCapability(): McpCapability {
    return McpCapability.AgentManaged;
  }

  override permissionCapabilities(): readonly PermissionCapability[] {
    return [
      nativeWithGuard(PermissionLevel.Read, 'plan_mode'),
      nativeWithGuard(PermissionLevel.Edit, 'accept_edits'),
      fullAccess('skip_permissions'),
    ];
  }

  override permissionDenied(output: string): boolean {
    return denialWindows(output).some((window) => REFUSED.test(window));
  }

  override get canRecogniseDenial(): boolean {
    return true;
  }

  protected override levelArguments(level: PermissionLevel): readonly string[] {
    switch (level) {
      case PermissionLevel.Read:
        return ['--mode', 'plan'];
      case PermissionLevel.Edit:
        return ['--mode', 'accept-edits'];
      case PermissionLevel.Full:
        return ['--dangerously-skip-permissions'];
    }
  }

  override async run(request: RunRequest, signal?: AbortSignal): Promise<ProcessRunResult> {
    const prepared = await this.prepare(request);
    try {
      // The JSON lines are not the answer: hold the stream back and give the consumer the answer once.
      const { onOutput: consumer, ...quiet } = request;
      const raw = await executeProcess({
        spawner: this.spawner,
        command: prepared.command,
        request: quiet,
        usePty: false,
        ...(prepared.input === undefined ? {} : { input: prepared.input }),
        clean: stripAnsi,
        signal,
        environment: this.environmentPolicy(),
      });
      const parsed = parseAntigravityStream(raw.output);
      // Output that is no stream at all (a usage message, an older CLI) is shown as it came, never swallowed.
      // The stream's strings are decoded JSON, so an escape sequence the CLI printed is a real one again: strip it here too.
      // A stream with nothing readable in it (cut by a timeout, say) shows the raw lines rather than nothing. A successful
      // result with an empty answer is different: the stream was read, and the answer is empty.
      const readable = parsed.recognised && (parsed.text !== '' || parsed.succeeded);
      const text = readable ? stripAnsi(parsed.text) : raw.output;
      if (consumer !== undefined && text !== '') {
        consumer(text);
      }
      // `agy` can exit 0 with status ERROR in its result event (an input it could not decode): that is a failure.
      // A stream that ends with no result event is no answer either: exit 0 does not make it one. Nor does SUCCESS with
      // an empty answer after `agy` denied an action (observed 2026-12-19).
      const unanswered = parsed.succeeded && parsed.text === '' && parsed.denied !== undefined;
      const failed = parsed.recognised && (!parsed.complete || !parsed.succeeded || unanswered);
      const exitCode = raw.exitCode === 0 && failed ? 1 : raw.exitCode;
      const incomplete = raw.exitCode === 0 && parsed.recognised && !parsed.complete;
      const reason = incomplete
        ? "The agent's stream ended without a result event."
        : unanswered
          ? `The agent gave no answer after an action was denied: ${parsed.denied?.join(', ')}.`
          : '';
      return new ProcessRunResult(
        {
          exitCode,
          output: text,
          errorOutput: reason === '' ? raw.errorOutput : `${raw.errorOutput}${reason}`.trim(),
          durationMs: raw.durationMs,
          ...(parsed.usage !== undefined ? { usage: parsed.usage } : {}),
          ...(request.model !== undefined ? { model: request.model } : {}),
          ...(raw.stalled === true ? { stalled: true as const } : {}),
          ...(parsed.toolCalls !== undefined ? { toolCalls: parsed.toolCalls } : {}),
          ...(parsed.recognised && !parsed.complete ? { partial: true as const } : {}),
          // The raw lines hold tool parameters and output: shown to whoever watches, never kept as the reply.
          ...(parsed.recognised && !readable ? { outputUnreadable: true as const } : {}),
        },
        raw.mode,
      );
    } finally {
      await prepared.cleanup();
    }
  }

  protected override prepare(request: RunRequest): Promise<PreparedCommand> {
    const message = JSON.stringify({ event: 'user', message: { content: request.prompt } });
    return Promise.resolve(new PreparedCommand(this.command(request), [], [], `${message}\n`));
  }

  protected command(request: RunRequest): readonly string[] {
    const stream = ['--input-format', 'stream-json', '--output-format', 'stream-json', '-p='];
    if (request.withoutTools === true) {
      // No `--mode`: plan mode writes a plan in place of an answer. `extraArgs` is left out whole.
      const model = request.model === undefined ? [] : ['--model', request.model];
      return [this.binary, '--settings', NO_TOOLS_SETTINGS, ...model, ...stream];
    }
    const command = [
      this.binary,
      ...(request.permissionLevel === undefined
        ? this.extraArgs
        : [
            ...withoutPermissionFlags(this.extraArgs, {
              valued: ['--mode'],
              bare: ['--dangerously-skip-permissions'],
            }),
            ...this.levelArguments(request.permissionLevel),
          ]),
    ];
    if (request.model !== undefined) {
      command.push('--model', request.model);
    }
    // `-p=` with no value: a bare `-p` takes the next flag as its prompt. The prompt is on standard input (see the class).
    command.push(...stream);
    return command;
  }
}
