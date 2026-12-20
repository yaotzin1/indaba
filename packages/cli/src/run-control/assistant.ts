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
  buildContextPack,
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

export interface AssistantControlOptions {
  /** The per-user file of profiles (`<user configuration folder>/indaba/assistant.yml`), never a file of a project. */
  readonly profilesFile: string;
  /** Reads the profiles file; a missing file is `undefined`. */
  readonly readProfiles: (path: string) => Promise<string | undefined>;
  readonly runners: AssistantRunners;
  /** The documentation of this installation, read when the pack is first needed. */
  readonly packSources: () => Promise<PackSources>;
  readonly check: AssistantCheck;
  /** The folder a path of an added document is relative to, and may not leave. */
  readonly root: string;
  readonly tracer: Tracer;
  readonly logger: Logger;
  readonly ids: () => string;
}

interface Held {
  readonly session: AssistantSession;
  readonly profile: AssistantProfile;
  readonly workdir: string;
  proposal: Proposal | undefined;
}

const problemOf = (problem: Problem): WorkflowProblem =>
  problem.line === undefined || problem.column === undefined
    ? { message: sanitize(problem.message), path: sanitize(problem.path) }
    : {
        message: sanitize(problem.message),
        path: sanitize(problem.path),
        line: problem.line,
        column: problem.column,
      };

/** Where the content goes, in plain words (AC-14); it names the runner and the model, never a key or a path. */
function whereOf(profile: AssistantProfile): string {
  if (profile.kind === 'agent') {
    const agent = profile.agent?.preset ?? profile.agent?.command?.[0];
    return `the agent ${agent === undefined ? '' : `"${agent}" `}started by the "${profile.runner}" runner, and whatever service that agent talks to`;
  }
  return `the service behind the "${profile.runner}" runner, model "${profile.model ?? 'unknown'}"`;
}

/**
 * The logic of `indaba ui` for the workflow assistant, over the engine's session (specs/workflow-assistant, AC-19,
 * AC-20). It keeps the sessions in memory, resolves the person's chosen profile from the per-user file, reads an added
 * file only inside the served root, and holds the last proposal of a session so that accepting names positions in it.
 * No draft, no conversation and no key is kept anywhere else.
 */
/** Whether the runner of this name is known and declares a way to hold the level `read` (AC-21). */
function declaresRead(runners: AssistantRunners, name: string): boolean {
  try {
    const runner = runners.get(name);
    return (
      isPermissionCapable(runner) &&
      runner
        .permissionCapabilities()
        .some((c) => c.level === PermissionLevel.Read && c.mode !== EnforcementMode.Unsupported)
    );
  } catch {
    return false;
  }
}

export function createAssistantControl(options: AssistantControlOptions) {
  const sessions = new Map<string, Held>();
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
    // AC-21: a runner is offered only if it declares the level `read` through `PermissionCapable`, so a plugin has no
    // way a built-in lacks and no runner without a declared level can be used for a model that must not act.
    const offered: AssistantProfile[] = [];
    const problems: string[] = [];
    for (const profile of parsed.profiles) {
      if (declaresRead(options.runners, profile.runner)) {
        offered.push(profile);
      } else {
        problems.push(`profile "${profile.name}" uses a runner that does not declare the level read`);
      }
    }
    return { profiles: offered, problems };
  };

  const documentOf = async (
    input: StartAssistantRequest['documents'][number],
  ): Promise<AssistantDocument> => {
    if ('text' in input) {
      return { name: input.name, text: input.text };
    }
    const wrong = (why: string): AssistantControlError => new AssistantControlError('bad_document', why);
    if (isAbsolute(input.path) || input.path.split(/[\\/]/).includes('..')) {
      throw wrong('A document must be a file inside the project.');
    }
    const root = await realpath(options.root);
    const candidate = resolve(root, input.path);
    let real: string;
    try {
      real = await realpath(candidate);
    } catch {
      throw wrong('That document could not be found.');
    }
    const inside = relative(root, real);
    if (inside === '' || inside.startsWith('..') || isAbsolute(inside) || inside.split(sep).includes('..')) {
      throw wrong('A document must be a file inside the project.');
    }
    const info = await lstat(real);
    if (!info.isFile() || info.size > MAX_DOCUMENT_FILE_BYTES) {
      throw wrong('A document must be a text file of at most 512 KiB.');
    }
    const text = (await readFile(real)).toString('utf8');
    if (text.includes('\u0000')) {
      throw wrong('A document must be a text file.');
    }
    return { name: inside.split(sep).join('/'), text };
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

  const held = (id: string): Held => {
    const found = sessions.get(id);
    if (found === undefined) {
      throw new AssistantControlError('unknown_session', 'That assistant session is not open any more.');
    }
    return found;
  };

  const view = (turn: AssistantTurn, into: Held): AssistantTurnResponse => {
    into.proposal = turn.reply.kind === 'proposal' ? turn.reply : undefined;
    return {
      reply: turn.reply satisfies AssistantReply,
      ...(turn.validation === undefined ? {} : { validation: turn.validation.map(problemOf) }),
      ...(turn.impact === undefined ? {} : { impact: turn.impact }),
      ...(turn.guards === undefined ? {} : { guards: turn.guards }),
      usage: turn.usage,
    };
  };

  return {
    async profiles(): Promise<AssistantProfilesResponse> {
      const { profiles, problems } = await profilesOf();
      return {
        profiles: profiles.map((p) => ({
          name: p.name,
          kind: p.kind,
          runner: p.runner,
          ...(p.model === undefined ? {} : { model: p.model }),
        })),
        problems,
      };
    },

    async pack(): Promise<AssistantPackResponse> {
      const { text, chars, parts, omitted } = await packOf();
      return { text, chars, parts, omitted };
    },

    async start(request: StartAssistantRequest): Promise<StartAssistantResponse> {
      const { profiles } = await profilesOf();
      const profile = profiles.find((p) => p.name === request.profile);
      if (profile === undefined) {
        throw new AssistantControlError('unknown_profile', 'That profile is not in your assistant file.');
      }
      if (!request.confirmed) {
        throw new AssistantControlError('not_confirmed', 'Confirm where the content goes before you start.');
      }
      if (sessions.size >= MAX_SESSIONS) {
        throw new AssistantControlError(
          'too_many_sessions',
          'Too many assistant sessions are open. Close one first.',
        );
      }
      const documents = await documentsOf(request.documents);
      const packText = request.includePack ? (await packOf()).text : undefined;
      const workdir = await mkdtemp(join(tmpdir(), 'indaba-assistant-'));
      const id = options.ids();
      sessions.set(id, {
        profile,
        workdir,
        proposal: undefined,
        session: new AssistantSession({
          profile,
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
      return view(await current.session.send(request.message, request.text, signal), current);
    },

    async answer(
      id: string,
      request: AssistantAnswerRequest,
      signal: AbortSignal,
    ): Promise<AssistantTurnResponse> {
      const current = held(id);
      return view(
        await current.session.answer(request.questionId, request.answer, request.text, signal),
        current,
      );
    },

    async accept(id: string, request: AssistantAcceptRequest): Promise<AssistantAcceptResponse> {
      const current = held(id);
      if (current.proposal === undefined) {
        throw new AssistantControlError('no_proposal', 'There is no proposal to accept.');
      }
      const chosen = selectAccepted(
        request.text,
        current.proposal,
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
      held(id).session.cancel();
    },

    forget(id: string): void {
      const current = sessions.get(id);
      if (current === undefined) {
        return;
      }
      current.session.cancel();
      sessions.delete(id);
      void rm(current.workdir, { recursive: true, force: true });
    },
  };
}

export type CliAssistantControl = ReturnType<typeof createAssistantControl>;
