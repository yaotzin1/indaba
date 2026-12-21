import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type Clock,
  createLogger,
  EnforcementMode,
  EnforcementScope,
  type LogRecord,
  type PermissionCapable,
  PermissionLevel,
  type Runner,
  RunResult,
  SimpleEventDispatcher,
  type Span,
  SpanEnded,
  type ToolFreeCapable,
  Tracer,
} from '@indaba/core';
import { type Catalog, type Detection, RandomIdGenerator, WorkflowParser } from '@indaba/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AssistantControlError,
  createAssistantControl,
  MAX_DOCUMENT_FILE_BYTES,
  MAX_SESSIONS,
  SESSION_IDLE_MILLIS,
} from '../src/run-control/assistant.js';
import { loadPackSources, NOT_SHIPPED } from '../src/run-control/assistant-docs.js';

/** specs/workflow-assistant, T-08 and T-09: the control of `indaba ui` over a fake runner, in a temporary project. */

const DRAFT = `version: "1.0"
name: demo
roles:
  dev:
    runner: claude-code
steps:
  - id: build
    role: dev
    goal: Build it
`;
const PROFILES = `profiles:
  - {name: svc, kind: service, runner: fake, model: m/1}
  - {name: ag, kind: agent, runner: fake, agent: claude}
`;
const catalog: Catalog = {
  catalog: 1,
  runners: [],
  guards: [],
  arbiters: [],
  voters: [],
  prompts: [],
  values: { decisionTypes: [], isolation: [], failureActions: [], mcpPolicies: [], promptAdditions: [] },
};

const clock: Clock = { now: () => new Date('2026-12-20T12:00:00.000Z') };
const parser = new WorkflowParser();

let root: string;
let outputs: string[];
let prompts: string[];
let spans: Span[];
let logs: LogRecord[];
let profilesText: string | undefined;

const fake: Runner & PermissionCapable & ToolFreeCapable = {
  name: 'fake',
  canRunWithoutTools: true,
  run: async (request) => {
    prompts.push(request.prompt);
    return new RunResult({ exitCode: 0, output: outputs.shift() ?? '{"kind":"explanation","text":"ok"}' });
  },
  permissionCapabilities: () => [
    { level: PermissionLevel.Read, mode: EnforcementMode.Acp, scope: EnforcementScope.Acp, note: 'gate' },
  ],
  permissionDenied: () => false,
  canRecogniseDenial: false,
};

function control(
  overrides: {
    packSources?: () => ReturnType<typeof loadPackSources>;
    runner?: (name: string) => Runner;
    roots?: readonly string[];
    clock?: Clock;
    removeFolder?: (path: string) => Promise<void>;
    detect?: () => Detection;
    modelEnv?: () => Readonly<Record<string, string>>;
  } = {},
) {
  const events = new SimpleEventDispatcher();
  events.addListener(SpanEnded, (e) => {
    spans.push(e.span);
  });
  return createAssistantControl({
    profilesFile: '/profiles/assistant.yml',
    readProfiles: async () => profilesText,
    runners: { get: overrides.runner ?? (() => fake) },
    packSources:
      overrides.packSources ?? (async () => ({ format: 'FORMAT', schema: {}, catalog, examples: [] })),
    check: (text) => parser.diagnose(text).filter((p) => p.severity === 'error'),
    roots: overrides.roots ?? [root],
    clock: overrides.clock ?? clock,
    ...(overrides.removeFolder === undefined ? {} : { removeFolder: overrides.removeFolder }),
    ...(overrides.detect === undefined ? {} : { detect: overrides.detect }),
    ...(overrides.modelEnv === undefined ? {} : { modelEnv: overrides.modelEnv }),
    tracer: new Tracer(clock, events, new RandomIdGenerator()),
    logger: createLogger({
      sinks: [{ write: (r) => logs.push(r) }],
      clock: () => clock.now(),
      level: 'debug',
    }),
    ids: (() => {
      let n = 0;
      return () => {
        n += 1;
        return `session-${n.toString().padStart(4, '0')}`;
      };
    })(),
  });
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'indaba-assistant-control-'));
  outputs = [];
  prompts = [];
  spans = [];
  logs = [];
  profilesText = PROFILES;
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const never = new AbortController().signal;
const start = (c: ReturnType<typeof control>, extra: Record<string, unknown> = {}) =>
  c.start({ profile: 'svc', includePack: true, confirmed: true, documents: [], ...extra });
const refusal = async (promise: Promise<unknown>): Promise<AssistantControlError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AssistantControlError) return error;
    throw error;
  }
  throw new Error('expected a refusal');
};

describe('the profiles (AC-01, AC-03)', () => {
  it('lists the profiles without anything secret, and is empty when there is no file', async () => {
    expect(await control().profiles()).toEqual({
      profiles: [
        {
          name: 'svc',
          kind: 'service',
          runner: 'fake',
          model: 'm/1',
          where: 'the service behind the "fake" runner, model "m/1"',
        },
        {
          name: 'ag',
          kind: 'agent',
          runner: 'fake',
          where: 'the agent "claude" started by the "fake" runner, and whatever service that agent talks to',
        },
      ],
      problems: [],
    });
    profilesText = undefined;
    expect(await control().profiles()).toEqual({ profiles: [], problems: [] });
  });

  it('is off, with the problems, when the file has problems', async () => {
    profilesText = 'profiles:\n  - {name: a, kind: robot, runner: r}\n';
    const answer = await control().profiles();
    expect(answer.profiles).toEqual([]);
    expect(answer.problems[0]).toContain('kind must be');
    expect((await refusal(start(control()))).code).toBe('unknown_profile');
  });

  it('builds the pack once and gives its size', async () => {
    let built = 0;
    const c = control({
      packSources: async () => {
        built += 1;
        return { format: 'FORMAT-ONLY', schema: {}, catalog, examples: [] };
      },
    });
    const first = await c.pack();
    await c.pack();
    expect(built).toBe(1);
    expect(first.text).toContain('FORMAT-ONLY');
    expect(first.chars).toBe(first.text.length);
  });
});

describe('detected models (assistant-model-picker, AC-01, AC-06, AC-07)', () => {
  const detect = (): Detection => ({
    choices: [
      { id: 'found-a', label: 'A', kind: 'agent', runner: 'fake', needsModel: false },
      { id: 'found-s', label: 'S', kind: 'service', runner: 'other', needsModel: true },
    ],
    unavailable: [{ label: 'gemini', reason: 'why' }],
  });
  const startDetected = (c: ReturnType<typeof control>, profile: string, model?: string) =>
    c.start({
      profile,
      includePack: false,
      confirmed: true,
      documents: [],
      ...(model === undefined ? {} : { model }),
    });

  it('lists them without a profiles file, with where the content goes', async () => {
    profilesText = undefined;
    const answer = await control({ detect }).profiles();
    expect(answer.profiles).toEqual([]);
    expect(answer.detected?.map((d) => d.id)).toEqual(['found-a', 'found-s']);
    expect(answer.detected?.[0]?.where).toContain('"fake" runner');
    expect(answer.detected?.[1]?.where).toBe('the service behind the "other" runner');
    expect(answer.unavailable).toEqual([{ label: 'gemini', reason: 'why' }]);
  });

  it('leaves out what the file already describes and what may not assist', async () => {
    profilesText = 'profiles:\n  - {name: mine, kind: agent, runner: fake}\n';
    expect((await control({ detect }).profiles()).detected?.map((d) => d.id)).toEqual(['found-s']);
    const none = await control({
      detect,
      runner: () => ({ name: 'x', run: fake.run }) as Runner,
    }).profiles();
    expect(none.detected).toBeUndefined();
  });

  it('starts the model with the environment it is given', async () => {
    let seen: Readonly<Record<string, string>> | undefined;
    const spy: Runner = {
      ...fake,
      run: async (request) => {
        seen = request.env;
        return fake.run(request);
      },
    };
    const c = control({ detect, runner: () => spy, modelEnv: () => ({ PATH: '/safe' }) });
    const { sessionId } = await c.start({
      profile: 'svc',
      includePack: false,
      confirmed: true,
      documents: [],
    });
    await c.message(sessionId, { message: 'hi', text: DRAFT }, never);
    expect(seen).toEqual({ PATH: '/safe' });
    await c.close();
  });

  it('says that antigravity can still search the web, as an agent or a service', async () => {
    for (const kind of ['agent', 'service']) {
      const extra = kind === 'agent' ? 'agent: agy' : 'model: m/1';
      profilesText = `profiles:\n  - {name: g, kind: ${kind}, runner: antigravity, ${extra}}\n`;
      const c = control({ runner: () => fake });
      const { disclosure } = await c.start({
        profile: 'g',
        includePack: false,
        confirmed: true,
        documents: [],
      });
      expect(disclosure.where).toContain('can still search the web');
      await c.close();
    }
  });

  it('starts one with the named model', async () => {
    profilesText = undefined;
    const c = control({ detect });
    expect((await startDetected(c, 'found-s', 'a/b')).disclosure.where).toContain('model "a/b"');
    expect((await startDetected(c, 'found-a')).disclosure.profile).toBe('found-a');
    await c.close();
  });

  it('refuses a model it cannot take and an id that is not offered', async () => {
    profilesText = 'profiles:\n  - {name: svc, kind: service, runner: fake, model: m/1}\n';
    const c = control({ detect });
    expect((await refusal(startDetected(c, 'found-s'))).code).toBe('bad_model');
    expect((await refusal(startDetected(c, 'found-a', '--tools'))).code).toBe('bad_model');
    expect((await refusal(startDetected(c, 'svc', 'opus'))).code).toBe('bad_model');
    expect((await refusal(startDetected(c, 'found-gone'))).code).toBe('unknown_profile');
  });
});

describe('start and the context (AC-09, AC-14)', () => {
  it('refuses an unknown profile, no confirmation and too many sessions', async () => {
    const c = control();
    expect(
      (await refusal(c.start({ profile: 'nope', includePack: true, confirmed: true, documents: [] }))).code,
    ).toBe('unknown_profile');
    expect((await refusal(start(c, { confirmed: false }))).code).toBe('not_confirmed');
    for (let i = 0; i < MAX_SESSIONS; i += 1) await start(c);
    expect((await refusal(start(c))).code).toBe('too_many_sessions');
  });

  it('says in words where the content goes and what is sent', async () => {
    const c = control();
    const service = await start(c, { documents: [{ name: 'notes.md', text: 'hello' }] });
    expect(service.disclosure.where).toBe('the service behind the "fake" runner, model "m/1"');
    expect(service.disclosure.documents).toEqual([{ name: 'notes.md', chars: 5 }]);
    expect(service.disclosure.packChars).toBeGreaterThan(0);
    const agent = await c.start({ profile: 'ag', includePack: false, confirmed: true, documents: [] });
    expect(agent.disclosure.where).toContain('the agent "claude" started by the "fake" runner');
    expect(agent.disclosure.packChars).toBe(0);
  });

  it('reads a document of the project by its path, and only inside it', async () => {
    await mkdir(join(root, 'docs'), { recursive: true });
    await writeFile(join(root, 'docs', 'a.md'), 'FILE-BODY');
    const c = control();
    const started = await start(c, { documents: [{ path: 'docs/a.md' }] });
    expect(started.disclosure.documents).toEqual([{ name: 'docs/a.md', chars: 9 }]);
    const outside = await mkdtemp(join(tmpdir(), 'indaba-outside-'));
    await writeFile(join(outside, 'secret.md'), 'OUTSIDE');
    await symlink(join(outside, 'secret.md'), join(root, 'link.md'));
    await mkdir(join(root, 'dir'));
    await writeFile(join(root, 'big.md'), 'x'.repeat(MAX_DOCUMENT_FILE_BYTES + 1));
    await writeFile(join(root, 'bin.dat'), Buffer.from([65, 0, 66]));
    const bad = [
      '../x.md',
      '/etc/passwd',
      'docs/../../x',
      'nothing.md',
      'link.md',
      'dir',
      'big.md',
      'bin.dat',
      '.',
      '',
    ];
    for (const path of bad) {
      expect((await refusal(start(c, { documents: [{ path }] }))).code, path).toBe('bad_document');
    }
    await rm(outside, { recursive: true, force: true });
  });

  it('changes the documents and the pack only with a new confirmation', async () => {
    outputs.push('{"kind":"explanation","text":"ok"}');
    const c = control();
    const { sessionId } = await start(c);
    expect(
      (await refusal(c.setContext(sessionId, { includePack: false, documents: [], confirmed: false }))).code,
    ).toBe('not_confirmed');
    const changed = await c.setContext(sessionId, {
      includePack: false,
      documents: [{ name: 'n.md', text: 'ADDED-DOC' }],
      confirmed: true,
    });
    expect(changed.disclosure.packChars).toBe(0);
    await c.message(sessionId, { message: 'hi', text: DRAFT }, never);
    expect(prompts[0]).toContain('ADDED-DOC');
    expect(prompts[0]).not.toContain('Documentation (');
    expect(
      (await refusal(c.setContext('missing-id-1', { includePack: true, documents: [], confirmed: true })))
        .code,
    ).toBe('unknown_session');
  });
});

describe('messages, answers and accepting (AC-05, AC-13, AC-18, AC-19)', () => {
  const proposal = (edits: unknown[]) => JSON.stringify({ kind: 'proposal', summary: 's', edits });
  const goal = { op: 'set', path: ['steps', 0, 'goal'], value: 'Better', reason: 'r' };
  const level = { op: 'set', path: ['steps', 0, 'permissions'], value: { level: 'full' }, reason: 'r' };

  it('returns the turn with its validation and impact, then the chosen edits and a span of counts', async () => {
    outputs.push(proposal([goal, level]));
    const c = control();
    const { sessionId } = await start(c);
    const turn = await c.message(sessionId, { message: 'improve', text: DRAFT }, never);
    expect(turn.reply.kind).toBe('proposal');
    expect(turn.validation).toEqual([]);
    expect(turn.impact).toEqual([{ index: 1, reasons: ['permissions'] }]);
    const refused = await refusal(
      c.accept(sessionId, { proposalId: 'p1', text: DRAFT, indexes: [0, 1], acceptedHighImpact: [] }),
    );
    expect(refused).toMatchObject({ code: 'refused' });
    expect(refused.message).toContain('a high-impact edit must be accepted by itself');
    const accepted = await c.accept(sessionId, {
      proposalId: 'p1',
      text: DRAFT,
      indexes: [0, 1],
      acceptedHighImpact: [1],
    });
    expect(accepted.counts).toEqual({ proposed: 2, accepted: 2, highImpactAccepted: 1 });
    expect(accepted.edits).toHaveLength(2);
    const span = spans.find((s) => 'indaba.assistant.edits_proposed' in s.attributes);
    expect(span?.attributes).toMatchObject({
      'indaba.assistant.edits_proposed': 2,
      'indaba.assistant.edits_accepted': 2,
      'indaba.assistant.high_impact_accepted': 1,
    });
  });

  it('has nothing to accept before a proposal, or after a reply that is not one', async () => {
    outputs.push('{"kind":"explanation","text":"words"}');
    const c = control();
    const { sessionId } = await start(c);
    const nothing = { proposalId: 'p1', text: DRAFT, indexes: [], acceptedHighImpact: [] };
    expect((await refusal(c.accept(sessionId, nothing))).code).toBe('no_proposal');
    await c.message(sessionId, { message: 'what?', text: DRAFT }, never);
    expect((await refusal(c.accept(sessionId, nothing))).code).toBe('no_proposal');
  });

  it('shows an invalid proposal with its problems placed in the text, and refuses to accept it', async () => {
    const broken = { op: 'set', path: ['steps', 0, 'timeout_seconds'], value: -1, reason: 'r' };
    outputs.push(proposal([broken]), proposal([broken]));
    const c = control();
    const { sessionId } = await start(c);
    const turn = await c.message(sessionId, { message: 'x', text: DRAFT }, never);
    expect(turn.validation?.[0]).toMatchObject({ path: expect.stringContaining('$.steps[0]') });
    const refused = await refusal(
      c.accept(sessionId, { proposalId: 'p1', text: DRAFT, indexes: [0], acceptedHighImpact: [] }),
    );
    expect(refused.message).toContain('do not make a valid workflow');
  });

  it('takes an answer by the id of the question', async () => {
    outputs.push(
      JSON.stringify({
        kind: 'question',
        question: {
          title: 't',
          question: {
            context: 'c',
            options: [
              { id: 'a', text: 'A', consequence: 'ca' },
              { id: 'b', text: 'B', consequence: 'cb' },
            ],
            recommend: 'a',
            otherwise: 'A',
          },
        },
      }),
      proposal([goal]),
    );
    const c = control();
    const { sessionId } = await start(c);
    const asked = await c.message(sessionId, { message: 'x', text: DRAFT }, never);
    expect(asked.reply.kind === 'question' && asked.reply.question.id).toBe('q1');
    const done = await c.answer(sessionId, { questionId: 'q1', answer: 'a', text: DRAFT }, never);
    expect(done.reply.kind).toBe('proposal');
  });

  it('keeps no conversation or text in the logs', async () => {
    outputs.push('{"kind":"explanation","text":"ANSWER-SENTINEL"}');
    const c = control();
    const { sessionId } = await start(c, { documents: [{ name: 'DOC-SENTINEL', text: 'body' }] });
    await c.message(sessionId, { message: 'MESSAGE-SENTINEL', text: `${DRAFT}# DRAFT-SENTINEL\n` }, never);
    const seen = JSON.stringify({
      logs,
      spans: spans.map((s) => ({ a: s.attributes, m: s.statusMessage })),
    });
    for (const sentinel of ['ANSWER-SENTINEL', 'DOC-SENTINEL', 'MESSAGE-SENTINEL', 'DRAFT-SENTINEL']) {
      expect(seen).not.toContain(sentinel);
    }
  });
});

describe('cancel and forget (AC-16)', () => {
  it('cancels a session that exists, refuses one that does not, and forgets quietly', async () => {
    const c = control();
    const { sessionId } = await start(c);
    expect(() => c.cancel(sessionId)).not.toThrow();
    expect(() => c.cancel('missing-id-1')).toThrow(AssistantControlError);
    c.forget(sessionId);
    c.forget(sessionId);
    expect((await refusal(c.message(sessionId, { message: 'x', text: DRAFT }, never))).code).toBe(
      'unknown_session',
    );
  });
});

/** A runner whose call stays open until the test ends it; it records its folder and signal. */
function gated() {
  const calls: { workdir: string; signal: AbortSignal | undefined; end: () => void }[] = [];
  const runner: Runner & PermissionCapable & ToolFreeCapable = {
    ...fake,
    run: (request, signal) =>
      new Promise((done) => {
        calls.push({
          workdir: request.workdir,
          signal,
          end: () => done(new RunResult({ exitCode: 0, output: '{"kind":"explanation","text":"ok"}' })),
        });
      }),
  };
  return { calls, runner: () => runner };
}
const until = async (met: () => boolean): Promise<void> => {
  while (!met()) await new Promise((done) => setTimeout(done, 5));
};
/** A removal that records the folders it was asked for. */
function recording() {
  const removed: string[] = [];
  return {
    removed,
    removeFolder: async (path: string): Promise<void> => {
      removed.push(path);
      await rm(path, { recursive: true, force: true });
    },
  };
}

describe('documents and the served roots (AC-19)', () => {
  it('reads only from the served roots, whichever of them has the file', async () => {
    const first = await mkdtemp(join(tmpdir(), 'indaba-first-'));
    const second = await mkdtemp(join(tmpdir(), 'indaba-second-'));
    await writeFile(join(root, 'only-here.md'), 'UNSERVED');
    await writeFile(join(second, 'served.md'), 'SERVED');
    const c = control({ roots: [first, second] });
    const started = await start(c, { documents: [{ path: 'served.md' }] });
    expect(started.disclosure.documents).toEqual([{ name: 'served.md', chars: 6 }]);
    expect((await refusal(start(c, { documents: [{ path: 'only-here.md' }] }))).code).toBe('bad_document');
    await c.close();
    await rm(first, { recursive: true, force: true });
    await rm(second, { recursive: true, force: true });
  });
});

describe('the lifetime of a session', () => {
  it('removes the folder only after the cancelled call has ended', async () => {
    const g = gated();
    const c = control({ runner: g.runner });
    const { sessionId } = await start(c);
    const turn = c.message(sessionId, { message: 'x', text: DRAFT }, never);
    await until(() => g.calls.length === 1);
    const folder = g.calls[0]?.workdir ?? '';
    c.forget(sessionId);
    expect(g.calls[0]?.signal?.aborted).toBe(true);
    await new Promise((done) => setTimeout(done, 20));
    expect(existsSync(folder)).toBe(true);
    g.calls[0]?.end();
    await turn;
    await c.close();
    expect(existsSync(folder)).toBe(false);
  });

  it('survives a folder that cannot be removed', async () => {
    const tried: string[] = [];
    const c = control({
      removeFolder: async (path) => {
        tried.push(path);
        await rm(path, { recursive: true, force: true });
        throw new Error('EBUSY');
      },
    });
    const { sessionId } = await start(c);
    c.forget(sessionId);
    await c.close();
    expect(tried).toHaveLength(1);
    expect(logs.map((r) => r.message)).toContain('the folder of an assistant session could not be removed');
  });

  it('disposes of a session nobody used for a while, so its slot is free again', async () => {
    let at = clock.now().getTime();
    const { removed, removeFolder } = recording();
    const c = control({ clock: { now: () => new Date(at) }, removeFolder });
    const first = await start(c);
    for (let i = 1; i < MAX_SESSIONS; i += 1) await start(c);
    at += SESSION_IDLE_MILLIS;
    await start(c);
    expect((await refusal(c.message(first.sessionId, { message: 'x', text: DRAFT }, never))).code).toBe(
      'unknown_session',
    );
    await c.close();
    expect(removed).toHaveLength(MAX_SESSIONS + 1);
  });

  it('disposes of every session on close and starts none after it', async () => {
    const { removed, removeFolder } = recording();
    const c = control({ removeFolder });
    const { sessionId } = await start(c);
    await start(c);
    await c.close();
    expect(removed).toHaveLength(2);
    expect((await refusal(c.message(sessionId, { message: 'x', text: DRAFT }, never))).code).toBe(
      'unknown_session',
    );
    expect((await refusal(start(c))).code).toBe('closing');
  });

  it('holds the limit when starts run side by side', async () => {
    const c = control();
    const results = await Promise.allSettled(Array.from({ length: MAX_SESSIONS + 3 }, () => start(c)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(MAX_SESSIONS);
    await c.close();
  });

  it('allows one turn at a time, and cancel reaches it', async () => {
    const g = gated();
    const c = control({ runner: g.runner });
    const { sessionId } = await start(c);
    const turn = c.message(sessionId, { message: 'x', text: DRAFT }, never);
    await until(() => g.calls.length === 1);
    expect((await refusal(c.message(sessionId, { message: 'y', text: DRAFT }, never))).code).toBe('busy');
    c.cancel(sessionId);
    expect(g.calls[0]?.signal?.aborted).toBe(true);
    g.calls[0]?.end();
    await turn;
    expect(g.calls).toHaveLength(1);
    await c.close();
  });

  it('accepts only the proposal that is named', async () => {
    const edit = { op: 'set', path: ['steps', 0, 'goal'], value: 'Better', reason: 'r' };
    const reply = JSON.stringify({ kind: 'proposal', summary: 's', edits: [edit] });
    outputs.push(reply, reply);
    const c = control();
    const { sessionId } = await start(c);
    const first = await c.message(sessionId, { message: 'one', text: DRAFT }, never);
    const second = await c.message(sessionId, { message: 'two', text: DRAFT }, never);
    expect(second.proposalId).not.toBe(first.proposalId);
    const choice = { text: DRAFT, indexes: [0], acceptedHighImpact: [] };
    const stale = await refusal(c.accept(sessionId, { ...choice, proposalId: first.proposalId ?? '' }));
    expect(stale.code).toBe('no_proposal');
    const accepted = await c.accept(sessionId, { ...choice, proposalId: second.proposalId ?? '' });
    expect(accepted.counts.accepted).toBe(1);
    await c.close();
  });
});

describe('the destination of a profile (AC-14)', () => {
  it('names the agent program without its folder, and the model', async () => {
    profilesText =
      'profiles:\n  - {name: cmd, kind: agent, runner: fake, model: m/2, agent: {command: ["/opt/me/bin/my-agent", "--acp"]}}\n';
    const [only] = (await control().profiles()).profiles;
    expect(only?.where).toBe(
      'the agent "my-agent" started by the "fake" runner, model "m/2", and whatever service that agent talks to',
    );
  });
});

describe('the documentation of the pack (AC-08)', () => {
  it('reads the staged folder first, then a checkout, and says when the documentation is not there', async () => {
    const staged = await mkdtemp(join(tmpdir(), 'indaba-staged-'));
    await writeFile(join(staged, 'workflow-format.md'), 'STAGED-FORMAT');
    await writeFile(join(staged, 'task-pipeline.workflow.ai.yml'), 'STAGED-EXAMPLE');
    const checkout = await mkdtemp(join(tmpdir(), 'indaba-checkout-'));
    await writeFile(join(checkout, 'workflow-format.md'), 'CHECKOUT-FORMAT');
    await writeFile(join(checkout, 'review-debate.workflow.ai.yml'), 'CHECKOUT-EXAMPLE');
    const parts = { schema: {}, catalog };
    const both = await loadPackSources(parts, [
      { format: staged, examples: staged },
      { format: checkout, examples: checkout },
    ]);
    expect(both.format).toBe('STAGED-FORMAT');
    expect(both.examples).toEqual([
      { name: 'task-pipeline', text: 'STAGED-EXAMPLE' },
      { name: 'review-debate', text: 'CHECKOUT-EXAMPLE' },
    ]);
    const none = await loadPackSources(parts, [{ format: join(staged, 'x'), examples: join(staged, 'x') }]);
    expect(none).toEqual({ format: NOT_SHIPPED, schema: {}, catalog, examples: [] });
    await rm(staged, { recursive: true, force: true });
    await rm(checkout, { recursive: true, force: true });
  });

  it('finds the format and both examples in a checkout of this repository', async () => {
    const sources = await loadPackSources({ schema: {}, catalog });
    expect(sources.format).toContain('Top-level fields');
    expect(sources.examples.map((e) => e.name)).toEqual(['task-pipeline', 'review-debate']);
    expect(existsSync(join(root))).toBe(true);
  });

  it('offers a runner only if it declares the level read (AC-21)', async () => {
    profilesText = `profiles:
  - {name: good, kind: agent, runner: fake, agent: claude}
  - {name: plain, kind: agent, runner: plain, agent: claude}
  - {name: weak, kind: agent, runner: weak, agent: claude}
  - {name: gone, kind: agent, runner: gone, agent: claude}
`;
    const plain: Runner = { name: 'plain', run: fake.run };
    const weak: Runner & PermissionCapable = {
      ...fake,
      name: 'weak',
      permissionCapabilities: () => [
        {
          level: PermissionLevel.Read,
          mode: EnforcementMode.Unsupported,
          scope: EnforcementScope.None,
          note: 'no',
        },
      ],
    };
    const c = control({
      runner: (name) => {
        if (name === 'fake') return fake;
        if (name === 'plain') return plain;
        if (name === 'weak') return weak;
        throw new Error('unknown runner');
      },
    });
    const listed = await c.profiles();
    expect(listed.profiles.map((p) => p.name)).toEqual(['good']);
    expect(listed.problems).toEqual([
      'profile "plain" uses a runner that does not declare the level read and a call without tools',
      'profile "weak" uses a runner that does not declare the level read and a call without tools',
      'profile "gone" uses a runner that does not declare the level read and a call without tools',
    ]);
    await expect(
      c.start({ profile: 'plain', includePack: false, documents: [], confirmed: true }),
    ).rejects.toMatchObject({ code: 'unknown_profile' });
  });

  it('does not offer a runner that holds read but still has tools (AC-10)', async () => {
    profilesText = 'profiles:\n  - {name: tools, kind: agent, runner: fake, agent: claude}\n';
    const withTools = { ...fake, canRunWithoutTools: false };
    const listed = await control({ runner: () => withTools }).profiles();
    expect(listed.profiles).toEqual([]);
  });
});
