import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type {
  AgentSpec,
  McpCapable,
  McpServerDefinition,
  PermissionCapability,
  PermissionCapable,
  Runner,
  SpanAttributes,
  ToolFreeCapable,
} from '@indaba/core';
import {
  DEFAULT_TIMEOUT_SECONDS,
  EnforcementMode,
  EnforcementScope,
  McpCapability,
  PermissionLevel,
  RunnerUnavailableError,
  type RunRequest,
  RunResult,
} from '@indaba/core';
import {
  AcpConnection,
  type AcpHandlers,
  AcpRpcError,
  INVALID_PARAMS,
  METHOD_NOT_FOUND,
} from './acp-connection.js';
import { AcpFileServer, decidePermission, parseOptions, selectOption } from './acp-policy.js';
import { AcpToolCalls } from './acp-tool-calls.js';
import { buildRunnerEnvironment, withConfinedTemp } from './env.js';
import { withoutProjectBins, withoutProjectPath } from './program.js';
import {
  NodeStreamingProcessSpawner,
  type ProcessSession,
  type StreamingProcessSpawner,
} from './streaming-process.js';

/** The ACP protocol version this runner speaks. Any other agreed version is a runner that cannot run. */
export const ACP_PROTOCOL_VERSION = 1;

export interface AcpAgentPreset {
  /** The program and its arguments. Never run through a shell. */
  readonly command: readonly string[];
  /** Environment variables with these prefixes are passed on, besides the baseline. */
  readonly envPrefixes?: readonly string[];
}

/**
 * Agents whose own repository documents how to start them in ACP mode. `npx` downloads code when it
 * runs and, on Windows, is a `.cmd` shim that Indaba does not start: use `agent: { command: [...] }`
 * with a native executable there, or when a pinned or locally installed copy is wanted.
 */
export const ACP_AGENT_PRESETS: Readonly<Record<'claude' | 'codex' | 'gemini' | 'opencode', AcpAgentPreset>> =
  {
    claude: {
      command: ['npx', '--yes', '@agentclientprotocol/claude-agent-acp'],
      envPrefixes: ['ANTHROPIC_', 'CLAUDE_'],
    },
    codex: {
      command: ['npx', '--yes', '@agentclientprotocol/codex-acp'],
      envPrefixes: ['OPENAI_', 'CODEX_'],
    },
    gemini: { command: ['gemini', '--acp'], envPrefixes: ['GEMINI_', 'GOOGLE_'] },
    opencode: {
      command: ['opencode', 'acp'],
      envPrefixes: ['OPENCODE_', 'ANTHROPIC_', 'OPENAI_', 'GOOGLE_', 'GEMINI_', 'OPENROUTER_'],
    },
  };

/** One way an agent offers to log in, as it lists them in its `initialize` answer. */
export interface AuthMethodInfo {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
}

/**
 * Asked when an agent offers ways to log in and the workflow named none. Returns the id to
 * authenticate with, or undefined to go on without (the agent may already be logged in). A terminal
 * front end asks the person; with none, the runner never asks.
 */
export type AuthChooser = (agent: string, methods: readonly AuthMethodInfo[]) => Promise<string | undefined>;

export interface AcpRunnerOptions {
  readonly spawner?: StreamingProcessSpawner;
  /** Lets a person pick how to log in when the workflow does not say. */
  readonly chooseAuthMethod?: AuthChooser;
  /** Replaces the built-in presets (a composition root can add its own). */
  readonly presets?: Readonly<Record<string, AcpAgentPreset>>;
  /** The environment the agent's own is taken from; only an allowlist of it is passed on. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Extra variables to pass on: exact names, or a prefix ending in `*`. */
  readonly passEnv?: readonly string[];
  /** How long a cancelled agent gets to answer before it is stopped. */
  readonly cancelGraceMs?: number;
}

const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTH/i;
const MIN_SECRET_LENGTH = 8;
const STDERR_IN_MESSAGE = 300;

/** What the answer to `session/new` offers for a model (specs/acp-model-choice): the option to set, or why there is none. */
type ModelChoice =
  | { readonly kind: 'set'; readonly configId: string }
  | { readonly kind: 'current' }
  | { readonly kind: 'no_option' }
  | { readonly kind: 'not_offered' };

/**
 * Reads the `configOptions` of a `session/new` answer: every `select` option of the category `model` with a non-empty id,
 * and whether one lists `model` exactly among its values, flat or in groups (C-02, C-03). The first that has it as its
 * current value, or else lists it, is used. Anything else in the answer is ignored (C-04), and none of it is returned:
 * only the option's id, to send back.
 */
function modelChoice(created: unknown, model: string): ModelChoice {
  const entries: readonly unknown[] =
    isRecord(created) && Array.isArray(created.configOptions) ? created.configOptions : [];
  const options = entries.filter(
    (entry): entry is Record<string, unknown> =>
      isRecord(entry) &&
      entry.category === 'model' &&
      entry.type === 'select' &&
      typeof entry.id === 'string' &&
      entry.id !== '',
  );
  if (options.length === 0) {
    return { kind: 'no_option' };
  }
  if (options.some((option) => option.currentValue === model)) {
    return { kind: 'current' };
  }
  for (const option of options) {
    const values = (Array.isArray(option.options) ? option.options : []).flatMap((entry: unknown) =>
      isRecord(entry) && Array.isArray(entry.options) ? entry.options : [entry],
    );
    const configId = str(option.id);
    if (configId !== undefined && values.some((entry: unknown) => isRecord(entry) && entry.value === model)) {
      return { kind: 'set', configId };
    }
  }
  return { kind: 'not_offered' };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

type Trip = 'timeout' | 'abort';

/**
 * Drives any agent that speaks the Agent Client Protocol over stdio. The agent is configuration (a
 * preset, or `command` and `args`), not a class. Indaba is the client: it answers the agent's
 * permission requests and, when the step declares `permissions`, serves its file requests, inside the
 * step's scope and nowhere else.
 *
 * Throws RunnerUnavailableError only before the prompt has been written to the agent (it did not
 * start, speaks another protocol version, or needs a login). From then on every outcome is a result.
 */
export class AcpRunner implements Runner, McpCapable, PermissionCapable, ToolFreeCapable {
  /**
   * In a call without tools the gate refuses every permission and file request and no MCP server is passed
   * (specs/workflow-assistant, AC-10). What an agent does without asking Indaba is outside the gate.
   * Typed `boolean` so a runner built on this one may say it cannot.
   */
  readonly canRunWithoutTools: boolean = true;
  /** Typed `string` so a runner built on this one may name itself (the OpenClaw runner does). */
  readonly name: string = 'acp';
  readonly description: string =
    'An agent over the Agent Client Protocol (claude, codex, gemini, opencode or your own): structured events and a permission gate.';
  private readonly spawner: StreamingProcessSpawner;
  private readonly presets: Readonly<Record<string, AcpAgentPreset>>;
  private readonly env: Readonly<Record<string, string | undefined>>;
  private readonly passEnv: readonly string[];
  private readonly cancelGraceMs: number;
  private readonly chooseAuthMethod: AuthChooser | undefined;

  /** Indaba's gate answers every request, so each level is held while the agent works (specs/agent-permissions, C-03). */
  permissionCapabilities(): readonly PermissionCapability[] {
    return [
      { level: PermissionLevel.Read, mode: EnforcementMode.Acp, scope: EnforcementScope.Acp, note: 'gate' },
      { level: PermissionLevel.Edit, mode: EnforcementMode.Acp, scope: EnforcementScope.Acp, note: 'gate' },
      {
        level: PermissionLevel.Full,
        mode: EnforcementMode.Acp,
        scope: EnforcementScope.None,
        note: 'gate_allows_all',
      },
    ];
  }

  permissionDenied(_output: string): boolean {
    return false;
  }

  readonly canRecogniseDenial = false;

  constructor(options: AcpRunnerOptions = {}) {
    this.chooseAuthMethod = options.chooseAuthMethod;
    this.spawner = options.spawner ?? new NodeStreamingProcessSpawner();
    this.presets = options.presets ?? ACP_AGENT_PRESETS;
    this.env = options.env ?? {};
    this.passEnv = options.passEnv ?? [];
    this.cancelGraceMs = options.cancelGraceMs ?? 3000;
  }

  mcpCapability(): McpCapability {
    return McpCapability.Injected;
  }

  /**
   * Sets the session's model before the prompt (specs/acp-model-choice). When the agent cannot take it, the runner is
   * unavailable with a fixed reason, so the next runner of the chain is tried; the agent's own text is never copied.
   */
  private async chooseModel(
    connection: AcpConnection,
    sessionId: string,
    created: unknown,
    model: string,
  ): Promise<void> {
    const choice = modelChoice(created, model);
    switch (choice.kind) {
      case 'current':
        return;
      case 'no_option':
        throw new RunnerUnavailableError(
          `The agent offers no choice of model, so it cannot run on "${model}".`,
        );
      case 'not_offered':
        throw new RunnerUnavailableError(`The agent does not offer the model "${model}".`);
      case 'set':
        try {
          await connection.request('session/set_config_option', {
            sessionId,
            configId: choice.configId,
            value: model,
          });
        } catch (error) {
          // Only the agent's answer is a refusal; a closed connection or a broken message stays what it is, so the
          // failure before the prompt keeps the redacted error tail every other start failure carries.
          if (error instanceof AcpRpcError) {
            throw new RunnerUnavailableError(`The agent refused to switch to the model "${model}".`);
          }
          throw error;
        }
    }
  }

  run(request: RunRequest, signal?: AbortSignal): Promise<RunResult> {
    // The agent's TEMP, TMP and TMPDIR are a directory inside its working directory, removed when the call ends.
    return withConfinedTemp(request.workdir, async (tempDir) => {
      const agent = this.resolveAgent(request.agent);
      // `npx` takes a package and its own settings from the folder it starts in, so a preset that starts through it
      // starts in an empty one. The agent is told the working directory when its session opens.
      const own = startsThroughNpx(request.agent, agent)
        ? await emptyFolder(join(homedir(), '.indaba'))
        : undefined;
      try {
        return await this.runAgent(agent, own, request, signal, tempDir);
      } finally {
        if (own !== undefined) {
          await removeFolder(own);
        }
      }
    });
  }

  private async runAgent(
    agent: AcpAgentPreset,
    startFolder: string | undefined,
    request: RunRequest,
    signal: AbortSignal | undefined,
    tempDir: string,
  ): Promise<RunResult> {
    const workdir = resolve(request.workdir);
    const withoutTools = request.withoutTools === true;
    // Without a block no file access is offered to the agent, and no file server exists to serve one.
    const permissions = withoutTools ? undefined : request.permissions;
    const emit = (name: string, attributes?: SpanAttributes): void => request.onEvent?.(name, attributes);

    let files: AcpFileServer | undefined;
    if (permissions !== undefined) {
      try {
        files = await AcpFileServer.create(workdir, permissions);
      } catch {
        throw new RunnerUnavailableError('The working directory does not exist.');
      }
    }

    const env = this.environmentFor(agent, request.env, tempDir);
    const redact = redactor(env);
    const started = performance.now();
    const session: ProcessSession = await this.spawner.start(
      {
        command: agent.command,
        cwd: startFolder ?? workdir,
        env:
          startFolder === undefined
            ? withoutProjectBins(env, workdir, process.env)
            : withoutProjectPath(env, workdir, process.env),
      },
      signal,
    );

    let output = '';
    let stopReason: string | undefined;
    let sessionId: string | undefined;
    let promptSent = false;
    let costUsd: number | undefined;
    // Chunks are pieces of one message, so they are joined as they are. A new tool call or message id ends it.
    let messageEnded = false;
    let messageId: string | undefined;
    /** An update repeats only the id of its tool call, so the kind is remembered from the call itself. */
    const toolKinds = new Map<string, string>();
    const calls = new AcpToolCalls(workdir);

    const handlers: AcpHandlers = {
      notification: (method, params) => {
        if (method !== 'session/update' || !isRecord(params) || !isRecord(params.update)) {
          return;
        }
        const update = params.update;
        switch (str(update.sessionUpdate)) {
          case 'agent_message_chunk': {
            const content = update.content;
            const text = isRecord(content) && content.type === 'text' ? str(content.text) : undefined;
            if (text !== undefined && text !== '') {
              const id = str(update.messageId);
              const another = id !== undefined && messageId !== undefined && id !== messageId;
              const broken = (messageEnded || another) && output !== '' && !output.endsWith('\n');
              const piece = broken ? `\n${text}` : text;
              messageEnded = false;
              messageId = id;
              output += piece;
              request.onOutput?.(piece);
            }
            break;
          }
          case 'agent_thought_chunk': {
            // The model's reasoning goes to its own sink: it must never reach `output`, which is parsed for
            // protocol lines.
            const content = update.content;
            const text = isRecord(content) && content.type === 'text' ? str(content.text) : undefined;
            if (text !== undefined && text !== '') {
              request.onThought?.(text);
            }
            break;
          }
          case 'tool_call':
          case 'tool_call_update': {
            // Only a new call ends a message: an update of an earlier one can arrive while text is streaming.
            if (str(update.sessionUpdate) === 'tool_call') {
              messageEnded = true;
            }
            calls.update(update);
            const status = str(update.status);
            const id = str(update.toolCallId);
            const kind = str(update.kind) ?? (id === undefined ? undefined : toolKinds.get(id)) ?? 'other';
            if (id !== undefined && toolKinds.size < 10_000) {
              toolKinds.set(id, kind);
            }
            if (str(update.sessionUpdate) === 'tool_call' || status !== undefined) {
              emit('indaba.acp.tool_call', {
                'acp.tool.kind': kind,
                'acp.tool.status': status ?? 'pending',
              });
            }
            break;
          }
          case 'plan':
            emit('indaba.acp.plan', {
              'acp.plan.entries': Array.isArray(update.entries) ? update.entries.length : 0,
            });
            break;
          case 'usage_update': {
            const used = update.used;
            const size = update.size;
            if (typeof used === 'number' && typeof size === 'number') {
              emit('indaba.acp.usage', { 'acp.context.used': used, 'acp.context.size': size });
            }
            const cost = update.cost;
            // Only what the agent itself reported, and only in a currency we do not have to convert.
            if (isRecord(cost) && cost.currency === 'USD' && typeof cost.amount === 'number') {
              costUsd = cost.amount;
            }
            break;
          }
          default:
            break;
        }
      },
      request: async (method, params) => {
        switch (method) {
          case 'session/request_permission':
            return this.permissionAnswer(
              params,
              permissions,
              request.permissionLevel,
              workdir,
              withoutTools,
              emit,
              calls,
            );
          case 'fs/read_text_file': {
            if (files === undefined) {
              calls.read(params, 'refused');
              throw new AcpRpcError(METHOD_NOT_FOUND, 'File access was not offered.');
            }
            try {
              const read = await files.read(params);
              calls.read(params, 'ok');
              return read;
            } catch (error) {
              // A read the step's scope or the working directory does not allow is a refusal, not a failure to read.
              const refused = error instanceof Error && /outside|not available/.test(error.message);
              calls.read(params, refused ? 'refused' : 'error');
              throw error;
            }
          }
          case 'fs/write_text_file':
            if (files === undefined) {
              throw new AcpRpcError(METHOD_NOT_FOUND, 'File access was not offered.');
            }
            return await files.write(params);
          default:
            throw new AcpRpcError(METHOD_NOT_FOUND, 'Method not found.');
        }
      },
    };
    const connection = new AcpConnection({ session, handlers });
    void connection.start();

    const timeoutSeconds = request.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS;
    let wake: (trip: Trip) => void = () => undefined;
    const tripPromise = new Promise<Trip>((resolveTrip) => {
      wake = resolveTrip;
    });
    const trip = (reason: Trip): void => wake(reason);
    const timer = setTimeout(() => trip('timeout'), Math.max(0, timeoutSeconds * 1000));
    const onAbort = (): void => trip('abort');
    if (signal?.aborted === true) {
      trip('abort');
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    const finish = (exitCode: number, errorOutput = ''): RunResult => {
      // Only a turn the agent ended itself is whole; one cut at the token limit says so as a provider's cut does.
      const whole = stopReason === 'end_turn';
      const truncated = stopReason === 'max_tokens';
      const toolCalls = calls.report(whole);
      return new RunResult({
        exitCode,
        output,
        errorOutput: redact(errorOutput),
        durationMs: performance.now() - started,
        ...(costUsd !== undefined ? { reportedCostUsd: costUsd } : {}),
        ...(toolCalls !== undefined ? { toolCalls } : {}),
        ...(truncated ? { truncated: true as const } : {}),
        ...(promptSent && !whole && !truncated ? { partial: true as const } : {}),
      });
    };

    const conversation = async (): Promise<unknown> => {
      const advertised = permissions !== undefined;
      const init = await connection.request('initialize', {
        protocolVersion: ACP_PROTOCOL_VERSION,
        clientCapabilities: {
          fs: { readTextFile: advertised, writeTextFile: advertised },
          terminal: false,
        },
        clientInfo: { name: 'indaba', version: '0.1.0-alpha.0' },
      });
      if (!isRecord(init) || init.protocolVersion !== ACP_PROTOCOL_VERSION) {
        throw new RunnerUnavailableError(
          `The agent does not speak ACP protocol version ${ACP_PROTOCOL_VERSION}.`,
        );
      }
      emit('indaba.acp.session', { 'acp.protocol_version': ACP_PROTOCOL_VERSION });
      await this.authenticate(connection, init, request.agent?.auth, emit);
      const httpMcp =
        isRecord(init.agentCapabilities) &&
        isRecord(init.agentCapabilities.mcpCapabilities) &&
        init.agentCapabilities.mcpCapabilities.http === true;

      const created = await connection.request('session/new', {
        cwd: workdir,
        mcpServers: mcpServersFor(withoutTools ? [] : (request.mcpServers ?? []), httpMcp),
      });
      sessionId = isRecord(created) ? str(created.sessionId) : undefined;
      if (sessionId === undefined) {
        throw new RunnerUnavailableError('The agent did not open a session.');
      }
      if (request.model !== undefined) {
        await this.chooseModel(connection, sessionId, created, request.model);
      }

      promptSent = true;
      return await connection.request('session/prompt', {
        sessionId,
        prompt: [{ type: 'text', text: request.prompt }],
      });
    };
    const conversing = conversation().then(
      (response) => ({ kind: 'answered' as const, response }),
      (error: unknown) => ({ kind: 'failed' as const, error }),
    );

    try {
      const first = await Promise.race([
        conversing,
        tripPromise.then((reason) => ({ kind: 'tripped' as const, reason })),
      ]);

      if (first.kind === 'tripped') {
        if (promptSent && sessionId !== undefined) {
          await connection.notify('session/cancel', { sessionId });
          await Promise.race([conversing, sleep(this.cancelGraceMs)]);
        }
        return first.reason === 'timeout'
          ? finish(124, `\nTimed out after ${timeoutSeconds} seconds.`)
          : finish(130, '\nAborted.');
      }

      if (first.kind === 'failed') {
        const detail = redact(first.error instanceof Error ? first.error.message : 'unknown error');
        if (!promptSent) {
          if (first.error instanceof RunnerUnavailableError) {
            throw first.error;
          }
          throw new RunnerUnavailableError(
            `The agent could not start a session: ${detail}${tailOf(session, redact)}`,
          );
        }
        return finish(1, `The agent failed: ${detail}${tailOf(session, redact)}`);
      }

      stopReason = isRecord(first.response) ? str(first.response.stopReason) : undefined;
      emit('indaba.acp.completion', { 'acp.stop_reason': stopReason ?? 'missing' });
      switch (stopReason) {
        case 'end_turn':
          return finish(0);
        case 'cancelled':
          return finish(130, '\nThe agent reported the turn as cancelled.');
        case 'max_tokens':
        case 'max_turn_requests':
        case 'refusal':
          return finish(1, `The agent stopped: ${stopReason}.`);
        default:
          return finish(1, 'The agent ended the turn without a valid stop reason.');
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      await session.kill();
    }
  }

  /**
   * Logs in the way the workflow names, or the way the person picks, when the agent offers any. An agent
   * that lists methods may still accept a session without one and then fail at its first model call, so
   * this is done up front. A failed login is a runner that could not run: nothing has been prompted yet.
   */
  private async authenticate(
    connection: AcpConnection,
    init: Record<string, unknown>,
    configured: string | undefined,
    emit: (name: string, attributes?: SpanAttributes) => void,
  ): Promise<void> {
    const methods = parseAuthMethods(init.authMethods);
    if (methods.length === 0) {
      return;
    }
    let methodId = configured;
    if (methodId !== undefined && !methods.some((m) => m.id === methodId)) {
      throw new RunnerUnavailableError(
        `The agent has no login method "${methodId}". It offers: ${methods.map((m) => m.id).join(', ')}.`,
      );
    }
    if (methodId === undefined && this.chooseAuthMethod !== undefined) {
      const info = isRecord(init.agentInfo) ? init.agentInfo : {};
      const label = str(info.title) ?? str(info.name) ?? 'The agent';
      methodId = await this.chooseAuthMethod(label, methods);
      if (methodId !== undefined && !methods.some((m) => m.id === methodId)) {
        throw new RunnerUnavailableError(
          `The chosen login method "${methodId}" is not one the agent offers.`,
        );
      }
    }
    if (methodId === undefined) {
      return;
    }
    emit('indaba.acp.authenticate', { 'acp.auth.method': methodId });
    try {
      await connection.request('authenticate', { methodId });
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'unknown error';
      throw new RunnerUnavailableError(`The agent could not log in with "${methodId}": ${detail}`);
    }
  }

  private permissionAnswer(
    params: unknown,
    permissions: RunRequest['permissions'],
    level: RunRequest['permissionLevel'],
    workdir: string,
    withoutTools: boolean,
    emit: (name: string, attributes?: SpanAttributes) => void,
    calls: AcpToolCalls,
  ): unknown {
    if (!isRecord(params) || !isRecord(params.toolCall)) {
      throw new AcpRpcError(INVALID_PARAMS, 'A tool call is required.');
    }
    const tool = params.toolCall;
    const kind = str(tool.kind) ?? 'other';
    const locations = Array.isArray(tool.locations)
      ? (tool.locations as unknown[]).flatMap((location) =>
          isRecord(location) && typeof location.path === 'string' ? [location.path] : [],
        )
      : undefined;

    const decision = withoutTools
      ? 'rejected'
      : decidePermission(kind, locations, permissions, workdir, level);
    const optionId = selectOption(parseOptions(params.options), decision);
    emit('indaba.acp.permission', {
      'acp.tool.kind': kind,
      'acp.permission.decision': decision === 'allowed' && optionId !== undefined ? 'allowed' : 'rejected',
    });
    if (decision !== 'allowed' || optionId === undefined) {
      calls.reject(tool);
    }
    // An option of the right kind that the agent did not offer is answered as cancelled: never as a guess.
    if (optionId === undefined) {
      return { outcome: { outcome: 'cancelled' } };
    }
    return { outcome: { outcome: 'selected', optionId } };
  }

  private resolveAgent(spec: AgentSpec | undefined): AcpAgentPreset {
    if (spec?.command !== undefined && spec.command.length > 0) {
      return { command: spec.command };
    }
    const name = spec?.preset;
    const preset = name !== undefined && Object.hasOwn(this.presets, name) ? this.presets[name] : undefined;
    if (preset === undefined) {
      const known = Object.keys(this.presets).join(', ');
      throw new RunnerUnavailableError(
        name === undefined
          ? `The acp runner needs an agent: set \`agent\` to a preset (${known}) or to { command: [...] }.`
          : `Unknown ACP agent preset "${name}". Presets: ${known}.`,
      );
    }
    return preset;
  }

  /** Only an allowlist of the host environment reaches the agent, so an unrelated API key does not. */
  private environmentFor(
    agent: AcpAgentPreset,
    extra: Readonly<Record<string, string>> | undefined,
    tempDir: string,
  ): Record<string, string> {
    return buildRunnerEnvironment({
      source: this.env,
      prefixes: agent.envPrefixes ?? [],
      passEnv: this.passEnv,
      additions: extra ?? {},
      tempDir,
    });
  }
}

/** Whether this is a preset, not a command the author wrote, and it starts through `npx`. */
function startsThroughNpx(spec: AgentSpec | undefined, agent: AcpAgentPreset): boolean {
  return (spec?.command?.length ?? 0) === 0 && agent.command[0] === 'npx';
}

/**
 * An empty folder with a manifest of its own, so that `npx` looks no further than it. It is made under the person's own
 * `.indaba`: `npm` also reads the folders above, and others can write above a shared temporary directory.
 */
async function emptyFolder(parent: string): Promise<string> {
  let folder: string | undefined;
  try {
    await mkdir(parent, { recursive: true });
    folder = await mkdtemp(join(parent, 'npx-'));
    await writeFile(join(folder, 'package.json'), '{ "private": true }\n');
    return folder;
  } catch (error) {
    if (folder !== undefined) {
      await removeFolder(folder);
    }
    throw new RunnerUnavailableError('Cannot make the folder the agent starts in.', { cause: error });
  }
}

/** Never masks the outcome of a call: a folder a dying process still holds is left behind. */
async function removeFolder(folder: string): Promise<void> {
  await rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => undefined);
}

/** The agent's list of login methods, read defensively; anything malformed is dropped. */
function parseAuthMethods(value: unknown): AuthMethodInfo[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const methods: AuthMethodInfo[] = [];
  for (const item of value as unknown[]) {
    if (isRecord(item) && typeof item.id === 'string' && item.id !== '') {
      const description = str(item.description);
      methods.push({
        id: item.id,
        name: str(item.name) ?? item.id,
        ...(description !== undefined ? { description } : {}),
      });
    }
  }
  return methods;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => {
    setTimeout(resolveSleep, ms).unref();
  });
}

/** Replaces the value of any secret-looking variable we passed on, wherever it shows up in a message. */
function redactor(env: Readonly<Record<string, string>>): (text: string) => string {
  const secrets = Object.entries(env)
    .filter(([name, value]) => SECRET_NAME.test(name) && value.length >= MIN_SECRET_LENGTH)
    .map(([, value]) => value);
  return (text) => secrets.reduce((acc, secret) => acc.replaceAll(secret, '[redacted]'), text);
}

function tailOf(session: ProcessSession, redact: (text: string) => string): string {
  const tail = redact(session.stderrTail().trim());
  return tail === '' ? '' : ` (agent said: ${tail.slice(-STDERR_IN_MESSAGE)})`;
}

/** Indaba's server definitions in ACP's shape. A server only reachable over http, for an agent that cannot, is a runner that cannot run. */
function mcpServersFor(servers: readonly McpServerDefinition[], httpSupported: boolean): unknown[] {
  return servers.map((server) => {
    if (server.command !== undefined) {
      return {
        name: server.name,
        command: server.command,
        args: [...server.args],
        env: Object.entries(server.env).map(([name, value]) => ({ name, value })),
      };
    }
    if (server.url !== undefined && httpSupported) {
      return { type: 'http', name: server.name, url: server.url, headers: [] };
    }
    throw new RunnerUnavailableError(
      `The agent cannot use the MCP server "${server.name}" (it needs http support).`,
    );
  });
}
