import { lstat, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  type AssistantAcceptRequest,
  type AssistantAcceptResponse,
  type AssistantAnswerRequest,
  type AssistantContextRequest,
  type AssistantContextResponse,
  type AssistantDisclosure,
  type AssistantMessageRequest,
  type AssistantPackResponse,
  type AssistantProfilesResponse,
  type AssistantReply,
  type AssistantTurnResponse,
  type Clock,
  canRunWithoutTools,
  type DetectedModel,
  EnforcementMode,
  isPermissionCapable,
  type Logger,
  PermissionLevel,
  SpanStatus,
  type StartAssistantRequest,
  type StartAssistantResponse,
  type Tracer,
  type WorkflowProblem,
} from '@indaba/core';
import {
  type AssistantCheck,
  type AssistantDocument,
  type AssistantProfile,
  type AssistantRunners,
  AssistantSession,
  type AssistantTurn,
  agentNotice,
  buildContextPack,
  type DetectedChoice,
  type Detection,
  isModelName,
  type PackSources,
  type Problem,
  type Proposal,
  parseAssistantProfiles,
  sanitize,
  selectAccepted,
} from '@indaba/engine';

/** A refusal of the assistant control; the server recognises it by `name` and `code` (the package is optional). */
export class AssistantControlError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AssistantControlError';
  }
}

export const MAX_SESSIONS = 8;
/** The largest document the person may add by path: it counts against `MAX_CONTEXT_CHARS` anyway. */
export const MAX_DOCUMENT_FILE_BYTES = 512 * 1024;
/** A session nobody has used for this long is disposed of: a closed tab never says it is gone. A design choice. */
export const SESSION_IDLE_MILLIS = 30 * 60 * 1000;

export interface AssistantControlOptions {
  /** The per-user file of profiles (`<user configuration folder>/indaba/assistant.yml`), never a file of a project. */
  readonly profilesFile: string;
  /** Reads the profiles file; a missing file is `undefined`. */
  readonly readProfiles: (path: string) => Promise<string | undefined>;
  readonly runners: AssistantRunners;
  /**
   * The models found on this machine (specs/assistant-model-picker). Asked at every listing and start, so that a choice
   * is only ever one that is there now. Absent: only the profiles of the file are offered.
   */
  readonly detect?: () => Detection;
  /** Added to the environment of the model's process: a `PATH` without the served projects. */
  readonly modelEnv?: () => Readonly<Record<string, string>>;
  /** The documentation of this installation, read when the pack is first needed. */
  readonly packSources: () => Promise<PackSources>;
  readonly check: AssistantCheck;
  /** The served roots: a path of an added document is relative to one of them, and may not leave it. */
  readonly roots: readonly string[];
  readonly clock: Clock;
  /** Removes the folder of a disposed session; a test replaces it to make the removal fail. */
  readonly removeFolder?: (path: string) => Promise<void>;
  readonly tracer: Tracer;
  readonly logger: Logger;
  readonly ids: () => string;
}

interface Held {
  readonly session: AssistantSession;
  readonly profile: AssistantProfile;
  readonly workdir: string;
  proposal: { readonly id: string; readonly proposal: Proposal } | undefined;
  /** How many proposals this session has had; the next id comes from it. */
  proposals: number;
  /** The turn in flight and what stops it; a session has at most one. */
  running: { readonly stop: AbortController; readonly done: Promise<unknown> } | undefined;
  usedAt: number;
}

const removeWithRetries = (path: string): Promise<void> =>
  // On Windows a process that is still ending holds its working folder for a moment (EBUSY, EPERM).
  rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });

const problemOf = (problem: Problem): WorkflowProblem =>
  problem.line === undefined || problem.column === undefined
    ? { message: sanitize(problem.message), path: sanitize(problem.path) }
    : {
        message: sanitize(problem.message),
        path: sanitize(problem.path),
        line: problem.line,
        column: problem.column,
      };

/** Where the content goes, in plain words (AC-14); it names the runner, the agent and the model, never a key or a path. */
/** What `antigravity` cannot switch off, said before the person confirms (assistant-model-picker, C-04). */
export const searchNote = (runner: string): string =>
  runner === 'antigravity' ? ' which can still search the web,' : '';

const warned = (profile: AssistantProfile): string => {
  const notice = agentNotice(profile.agent?.command);
  return notice === undefined ? '' : `. ${notice}`;
};

function whereOf(profile: AssistantProfile): string {
  const model = profile.model === undefined ? undefined : `model "${sanitize(profile.model)}"`;
  if (profile.kind === 'agent') {
    // A command may be a path of this machine: only the name of the program is said.
    const agent = profile.agent?.preset ?? profile.agent?.command?.[0]?.split(/[\\/]/).pop();
    const named = agent === undefined ? '' : `"${sanitize(agent)}" `;
    const using = model === undefined ? '' : `, ${model}`;
    return `the agent ${named}started by the "${profile.runner}" runner${using},${searchNote(profile.runner)} and whatever service that agent talks to${warned(profile)}`;
  }
  const note = searchNote(profile.runner);
  return `the service behind the "${profile.runner}" runner, ${model ?? 'model "unknown"'}${note === '' ? '' : `,${note}`}`;
}

/**
 * Whether the runner of this name is known, declares a way to hold the level `read` (AC-21) and can make a call without
 * tools (AC-10).
 */
function mayAssist(runners: AssistantRunners, name: string): boolean {
  try {
    const runner = runners.get(name);
    return (
      canRunWithoutTools(runner) &&
      isPermissionCapable(runner) &&
      runner
        .permissionCapabilities()
        .some((c) => c.level === PermissionLevel.Read && c.mode !== EnforcementMode.Unsupported)
    );
  } catch {
    return false;
  }
}

/**
 * The logic of `indaba ui` for the workflow assistant, over the engine's session (specs/workflow-assistant, AC-19,
 * AC-20). It keeps the sessions in memory, resolves the person's chosen profile from the per-user file, reads an added
 * file only inside the served roots, and holds the last proposal of a session so that accepting names positions in it.
 * No draft, no conversation and no key is kept anywhere else.
 */
export function createAssistantControl(options: AssistantControlOptions) {
  const sessions = new Map<string, Held>();
  /** Slots taken by starts that have not made their session yet. */
  let starting = 0;
  let closed = false;
  const removals = new Set<Promise<void>>();
  const removeFolder = options.removeFolder ?? removeWithRetries;
  const now = (): number => options.clock.now().getTime();
  let pack: ReturnType<typeof buildContextPack> | undefined;

  const packOf = async (): Promise<ReturnType<typeof buildContextPack>> => {
    pack ??= buildContextPack(await options.packSources());
    return pack;
  };

  const profilesOf = async (): Promise<{
    readonly profiles: readonly AssistantProfile[];
    readonly problems: readonly string[];
  }> => {
    const text = await options.readProfiles(options.profilesFile);
    if (text === undefined) {
      return { profiles: [], problems: [] };
    }
    const parsed = parseAssistantProfiles(text);
    if ('problems' in parsed) {
      return { profiles: [], problems: parsed.problems };
    }
    // AC-10, AC-21: a runner is offered only if it declares the level `read` through `PermissionCapable` and a call
    // without tools through `ToolFreeCapable`, so a plugin has no way a built-in lacks and a runner whose read-only
    // mode still has tools cannot be used for a model that must not act.
    const offered: AssistantProfile[] = [];
    const problems: string[] = [];
    for (const profile of parsed.profiles) {
      if (mayAssist(options.runners, profile.runner)) {
        offered.push(profile);
      } else {
        problems.push(
          `profile "${profile.name}" uses a runner that does not declare the level read and a call without tools`,
        );
      }
    }
    return { profiles: offered, problems };
  };

  /** AC-01: the detected choices a runner may serve, without those the file already describes. */
  const detectedOf = (
    profiles: readonly AssistantProfile[],
  ): { readonly choices: readonly DetectedChoice[]; readonly unavailable: Detection['unavailable'] } => {
    const found = options.detect?.() ?? { choices: [], unavailable: [] };
    const choices = found.choices.filter(
      (choice) =>
        mayAssist(options.runners, choice.runner) &&
        !profiles.some((p) => p.runner === choice.runner && p.model === choice.model),
    );
    return { choices, unavailable: found.unavailable };
  };

  const profileFrom = (choice: DetectedChoice, model: string | undefined): AssistantProfile => ({
    name: choice.id,
    kind: choice.kind,
    runner: choice.runner,
    ...(model === undefined ? {} : { model }),
  });

  /** The model is left out of the sentence: the page adds the one that will be used, typed or default. */
  const viewOf = (choice: DetectedChoice): DetectedModel => ({
    ...choice,
    where:
      choice.kind === 'agent'
        ? whereOf(profileFrom(choice, undefined))
        : `the service behind the "${choice.runner}" runner`,
  });

  /** The profile to start with: one of the file, or a detected choice with the model the person named (AC-06, AC-07). */
  const chosenProfile = async (name: string, model: string | undefined): Promise<AssistantProfile> => {
    const { profiles } = await profilesOf();
    const written = profiles.find((p) => p.name === name);
    if (written !== undefined) {
      if (model !== undefined) {
        throw new AssistantControlError('bad_model', 'A profile of your file names its own model.');
      }
      return written;
    }
    const choice = detectedOf(profiles).choices.find((c) => c.id === name);
    if (choice === undefined) {
      throw new AssistantControlError('unknown_profile', 'That model is not offered any more.');
    }
    if (model !== undefined && !isModelName(model)) {
      throw new AssistantControlError('bad_model', 'That is not a model name.');
    }
    const named = model ?? choice.model;
    if (named === undefined && choice.needsModel) {
      throw new AssistantControlError('bad_model', 'Name a model for this service.');
    }
    return profileFrom(choice, named);
  };

  const wrong = (why: string): AssistantControlError => new AssistantControlError('bad_document', why);

  /** The file of the first served root that has it, after links are followed, and only if it stays in that root. */
  const within = async (path: string): Promise<{ readonly root: string; readonly real: string }> => {
    let escaped = false;
    for (const served of options.roots) {
      let root: string;
      let real: string;
      try {
        root = await realpath(served);
        real = await realpath(resolve(root, path));
      } catch {
        continue;
      }
      const inside = relative(root, real);
      if (inside !== '' && !isAbsolute(inside) && inside.split(sep)[0] !== '..') {
        return { root, real };
      }
      escaped = true;
    }
    throw wrong(
      escaped ? 'A document must be a file inside the project.' : 'That document could not be found.',
    );
  };

  const documentOf = async (
    input: StartAssistantRequest['documents'][number],
  ): Promise<AssistantDocument> => {
    if ('text' in input) {
      return { name: input.name, text: input.text };
    }
    if (isAbsolute(input.path) || input.path.split(/[\\/]/).includes('..')) {
      throw wrong('A document must be a file inside the project.');
    }
    const { root, real } = await within(input.path);
    const info = await lstat(real);
    if (!info.isFile() || info.size > MAX_DOCUMENT_FILE_BYTES) {
      throw wrong('A document must be a text file of at most 512 KiB.');
    }
    const text = (await readFile(real)).toString('utf8');
    if (text.includes('\u0000')) {
      throw wrong('A document must be a text file.');
    }
    return { name: relative(root, real).split(sep).join('/'), text };
  };

  const documentsOf = async (
    inputs: StartAssistantRequest['documents'],
  ): Promise<readonly AssistantDocument[]> => {
    const documents: AssistantDocument[] = [];
    for (const input of inputs) {
      documents.push(await documentOf(input));
    }
    return documents;
  };

  const disclosure = (
    profile: AssistantProfile,
    packText: string | undefined,
    documents: readonly AssistantDocument[],
  ): AssistantDisclosure => ({
    profile: profile.name,
    where: whereOf(profile),
    packChars: packText?.length ?? 0,
    documents: documents.map((d) => ({ name: d.name, chars: d.text.length })),
  });

  /** Removes a folder and never rejects: an unhandled rejection would end `indaba ui`. */
  const discard = (folder: string, after: Promise<unknown> = Promise.resolve()): Promise<void> => {
    const removal = (async () => {
      // The model's process works in the folder, so its call has to have ended.
      await after.catch(() => undefined);
      try {
        await removeFolder(folder);
      } catch {
        options.logger.warn('cli.assistant', 'the folder of an assistant session could not be removed');
      }
    })();
    removals.add(removal);
    void removal.finally(() => removals.delete(removal));
    return removal;
  };

  const dispose = (id: string, current: Held): void => {
    sessions.delete(id);
    current.running?.stop.abort();
    current.session.cancel();
    void discard(current.workdir, current.running?.done);
  };

  const expire = (): void => {
    for (const [id, current] of sessions) {
      if (current.running === undefined && now() - current.usedAt >= SESSION_IDLE_MILLIS) {
        dispose(id, current);
      }
    }
  };

  const held = (id: string): Held => {
    expire();
    const found = sessions.get(id);
    if (found === undefined) {
      throw new AssistantControlError('unknown_session', 'That assistant session is not open any more.');
    }
    found.usedAt = now();
    return found;
  };

  const view = (turn: AssistantTurn, into: Held): AssistantTurnResponse => {
    if (turn.reply.kind === 'proposal') {
      into.proposals += 1;
      into.proposal = { id: `p${into.proposals}`, proposal: turn.reply };
    } else {
      into.proposal = undefined;
    }
    return {
      reply: turn.reply satisfies AssistantReply,
      ...(into.proposal === undefined ? {} : { proposalId: into.proposal.id }),
      ...(turn.validation === undefined ? {} : { validation: turn.validation.map(problemOf) }),
      ...(turn.impact === undefined ? {} : { impact: turn.impact }),
      ...(turn.guards === undefined ? {} : { guards: turn.guards }),
      usage: turn.usage,
    };
  };

  /** One turn at a time: a second one would take over the cancel and the proposal of the first. */
  const run = async (
    current: Held,
    signal: AbortSignal,
    call: (signal: AbortSignal) => Promise<AssistantTurn>,
  ): Promise<AssistantTurnResponse> => {
    if (current.running !== undefined) {
      throw new AssistantControlError('busy', 'The assistant is still working on the last request.');
    }
    const stop = new AbortController();
    const done = call(AbortSignal.any([signal, stop.signal]));
    current.running = { stop, done };
    try {
      return view(await done, current);
    } finally {
      current.running = undefined;
      current.usedAt = now();
    }
  };

  return {
    async profiles(): Promise<AssistantProfilesResponse> {
      const { profiles, problems } = await profilesOf();
      const { choices, unavailable } = detectedOf(profiles);
      return {
        profiles: profiles.map((p) => ({
          name: p.name,
          kind: p.kind,
          runner: p.runner,
          where: whereOf(p),
          ...(p.model === undefined ? {} : { model: p.model }),
        })),
        problems,
        ...(choices.length === 0 ? {} : { detected: choices.map(viewOf) }),
        ...(unavailable.length === 0 ? {} : { unavailable }),
      };
    },

    async pack(): Promise<AssistantPackResponse> {
      const { text, chars, parts, omitted } = await packOf();
      return { text, chars, parts, omitted };
    },

    async start(request: StartAssistantRequest): Promise<StartAssistantResponse> {
      const profile = await chosenProfile(request.profile, request.model);
      if (!request.confirmed) {
        throw new AssistantControlError('not_confirmed', 'Confirm where the content goes before you start.');
      }
      expire();
      if (closed) {
        throw new AssistantControlError('closing', 'The server is stopping.');
      }
      if (sessions.size + starting >= MAX_SESSIONS) {
        throw new AssistantControlError(
          'too_many_sessions',
          'Too many assistant sessions are open. Close one first.',
        );
      }
      // Taken before the next await, so starts that run side by side cannot all pass the check above.
      starting += 1;
      try {
        const documents = await documentsOf(request.documents);
        const packText = request.includePack ? (await packOf()).text : undefined;
        const workdir = await mkdtemp(join(tmpdir(), 'indaba-assistant-'));
        if (closed) {
          await discard(workdir);
          throw new AssistantControlError('closing', 'The server is stopping.');
        }
        const id = options.ids();
        sessions.set(id, {
          profile,
          workdir,
          proposal: undefined,
          proposals: 0,
          running: undefined,
          usedAt: now(),
          session: new AssistantSession({
            profile,
            ...(options.modelEnv === undefined ? {} : { env: options.modelEnv() }),
            runners: options.runners,
            pack: packText,
            documents,
            check: options.check,
            workdir,
            tracer: options.tracer,
            logger: options.logger,
            confirmed: true,
          }),
        });
        options.logger.info('cli.assistant', 'an assistant session started', { kind: profile.kind });
        return { sessionId: id, disclosure: disclosure(profile, packText, documents) };
      } finally {
        starting -= 1;
      }
    },

    async setContext(id: string, request: AssistantContextRequest): Promise<AssistantContextResponse> {
      const current = held(id);
      if (!request.confirmed) {
        throw new AssistantControlError(
          'not_confirmed',
          'Confirm where the content goes before you change it.',
        );
      }
      const documents = await documentsOf(request.documents);
      const packText = request.includePack ? (await packOf()).text : undefined;
      current.session.setContext({ documents, pack: packText }, true);
      return { disclosure: disclosure(current.profile, packText, documents) };
    },

    async message(
      id: string,
      request: AssistantMessageRequest,
      signal: AbortSignal,
    ): Promise<AssistantTurnResponse> {
      const current = held(id);
      return run(current, signal, (stopped) => current.session.send(request.message, request.text, stopped));
    },

    async answer(
      id: string,
      request: AssistantAnswerRequest,
      signal: AbortSignal,
    ): Promise<AssistantTurnResponse> {
      const current = held(id);
      return run(current, signal, (stopped) =>
        current.session.answer(request.questionId, request.answer, request.text, stopped),
      );
    },

    async accept(id: string, request: AssistantAcceptRequest): Promise<AssistantAcceptResponse> {
      const current = held(id);
      if (current.proposal === undefined) {
        throw new AssistantControlError('no_proposal', 'There is no proposal to accept.');
      }
      if (current.proposal.id !== request.proposalId) {
        throw new AssistantControlError('no_proposal', 'That proposal is not the latest one any more.');
      }
      const chosen = selectAccepted(
        request.text,
        current.proposal.proposal,
        { indexes: request.indexes, acceptedHighImpact: request.acceptedHighImpact },
        options.check,
      );
      if ('error' in chosen) {
        const why = chosen.problems?.[0]?.message;
        throw new AssistantControlError(
          'refused',
          why === undefined ? `${chosen.error}.` : `${chosen.error}: ${sanitize(why)}.`,
        );
      }
      const span = await options.tracer.startTrace('indaba.assistant.accept', {
        'indaba.assistant.edits_proposed': chosen.counts.proposed,
        'indaba.assistant.edits_accepted': chosen.counts.accepted,
        'indaba.assistant.high_impact_accepted': chosen.counts.highImpactAccepted,
      });
      await options.tracer.endSpan(span, SpanStatus.Ok);
      return { edits: chosen.edits, counts: chosen.counts };
    },

    cancel(id: string): void {
      const current = held(id);
      current.running?.stop.abort();
      current.session.cancel();
    },

    forget(id: string): void {
      const current = sessions.get(id);
      if (current !== undefined) {
        dispose(id, current);
      }
    },

    /** Disposes of every session and resolves once their folders are gone; no session starts after it. */
    async close(): Promise<void> {
      closed = true;
      for (const [id, current] of sessions) {
        dispose(id, current);
      }
      await Promise.all(removals);
    },
  };
}

export type CliAssistantControl = ReturnType<typeof createAssistantControl>;
