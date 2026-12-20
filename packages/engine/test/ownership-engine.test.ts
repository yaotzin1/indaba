import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  type Adjudicator,
  AdjudicatorRegistry,
  BoardKind,
  BoardRecorded,
  createLogger,
  type LogRecord,
  Ruling,
  RulingSource,
  RunResult,
  SimpleEventDispatcher,
  SpanEnded,
  SpanStarted,
  SpanStatus,
  StepStatus,
  type Timer,
  Tracer,
  Verdict,
} from '@indaba/core';
import { describe, expect, it } from 'vitest';
import {
  type ForkableWorkspace,
  formatPlain,
  GitWorktreeManager,
  GuardRegistry,
  type LandResult,
  parseWorkflow,
  type RunRecord,
  reduceAll,
  StepExecutor,
  WorkflowEngine,
  WorkflowStatus,
  type Workspace,
  type WorkspaceManager,
} from '../src/index.js';
import { FakeRegistry, FakeRunner, FixedClock, makeGitRepo, makeTempDir, SequenceIds } from './support.js';

const ok = (output = 'done'): RunResult => new RunResult({ exitCode: 0, output });

async function put(workdir: string, relative: string, content: string): Promise<void> {
  const full = join(workdir, relative);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, content);
}

/** Recursively reads all non-`.indaba` files in `dir` as relative POSIX paths -> UTF-8 contents. */
async function snapshotFiles(dir: string, prefix = ''): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  let entries: { name: string; isDirectory(): boolean; isFile(): boolean }[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name === '.indaba' || entry.name === '.git') {
      continue;
    }
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const [k, v] of await snapshotFiles(full, rel)) {
        out.set(k, v);
      }
    } else if (entry.isFile()) {
      out.set(rel, await readFile(full, 'utf8'));
    }
  }
  return out;
}

/** Lightweight temp-dir `ForkableWorkspace` with zero `git.exe` spawns for fast deterministic ownership tests. */
class MemoryForkWorkspace implements ForkableWorkspace {
  private destroyed = false;

  constructor(
    private readonly dir: string,
    private readonly baseRoot: string,
    private readonly baseFiles: ReadonlyMap<string, string>,
  ) {}

  path(): string {
    return this.dir;
  }

  async diff(): Promise<string> {
    const current = await snapshotFiles(this.dir);
    const allPaths = [...new Set([...this.baseFiles.keys(), ...current.keys()])].sort();
    const sections: string[] = [];
    for (const rel of allPaths) {
      const before = this.baseFiles.get(rel);
      const after = current.get(rel);
      if (before === after) {
        continue;
      }
      const header = `diff --git a/${rel} b/${rel}\n`;
      const body =
        before === undefined
          ? `new file mode 100644\n--- /dev/null\n+++ b/${rel}\n@@ -0,0 +1 @@\n+${(after ?? '').trimEnd()}\n`
          : after === undefined
            ? `deleted file mode 100644\n--- a/${rel}\n+++ /dev/null\n@@ -1 +0,0 @@\n-${before.trimEnd()}\n`
            : `--- a/${rel}\n+++ b/${rel}\n@@ -1 +1 @@\n-${before.trimEnd()}\n+${after.trimEnd()}\n`;
      sections.push(header + body);
    }
    return sections.join('');
  }

  async fork(name: string): Promise<Workspace> {
    const childDir = join(this.baseRoot, `fork-${name}-${Math.random().toString(16).slice(2, 8)}`);
    await mkdir(childDir, { recursive: true });
    const current = await snapshotFiles(this.dir);
    for (const [rel, content] of current) {
      await put(childDir, rel, content);
    }
    return new MemoryForkWorkspace(childDir, this.baseRoot, current);
  }

  async land(child: Workspace): Promise<LandResult> {
    const childBase = child instanceof MemoryForkWorkspace ? child.baseFiles : new Map<string, string>();
    const childNow = await snapshotFiles(child.path());
    for (const [rel, content] of childNow) {
      if (childBase.get(rel) !== content) {
        await put(this.dir, rel, content);
      }
    }
    for (const rel of childBase.keys()) {
      if (!childNow.has(rel)) {
        await rm(join(this.dir, rel), { force: true });
      }
    }
    return { ok: true };
  }

  async destroy(): Promise<void> {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    await rm(this.dir, { recursive: true, force: true });
  }
}

class MemoryWorkspaceManager implements WorkspaceManager {
  constructor(private readonly projectDir: string) {}

  async create(taskId: string): Promise<Workspace> {
    const root = await makeTempDir();
    const runDir = join(root, `run-${taskId}`);
    await mkdir(runDir, { recursive: true });
    const base = await snapshotFiles(this.projectDir);
    if (base.size > 0) {
      await cp(this.projectDir, runDir, {
        recursive: true,
        filter: (src) => !src.includes('.indaba') && !src.includes('.git'),
      });
    }
    return new MemoryForkWorkspace(runDir, root, base);
  }
}

class FakeTimer implements Timer {
  private waiters: { readonly signal: AbortSignal; readonly resolve: () => void }[] = [];

  after(_ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const done = (): void => resolve();
      signal.addEventListener('abort', done, { once: true });
      this.waiters.push({ signal, resolve });
    });
  }

  fire(): void {
    const pending = this.waiters;
    this.waiters = [];
    for (const waiter of pending) {
      if (!waiter.signal.aborted) {
        waiter.resolve();
      }
    }
  }
}

interface HarnessOptions {
  readonly realGit?: boolean;
  readonly maxParallelSteps?: number;
  readonly timer?: Timer;
  readonly contestTimeoutSeconds?: number;
  readonly adjudicators?: Readonly<Record<string, Adjudicator>>;
  readonly redact?: (text: string) => string;
}

async function createHarness(
  runnersByName: Readonly<Record<string, FakeRunner>>,
  options: HarnessOptions = {},
) {
  const repoDir = options.realGit === true ? await makeGitRepo() : await makeTempDir();
  const events = new SimpleEventDispatcher();
  const clock = new FixedClock();
  const ids = new SequenceIds();
  const tracer = new Tracer(clock, events, ids);
  const boardPosts: { kind: string; stepId: string; sender: string; text: string; scope: string }[] = [];
  const endedSpans: { name: string; attributes: Readonly<Record<string, unknown>>; status: string }[] = [];
  const runRecords: RunRecord[] = [];
  const logs: LogRecord[] = [];

  events.addListener(BoardRecorded, (event) => {
    if (event.record.type === 'post') {
      boardPosts.push({
        kind: event.record.kind,
        stepId: event.record.stepId,
        sender: event.record.sender,
        text: event.record.text,
        scope: event.record.scope,
      });
    }
  });
  events.addListener(SpanStarted, (event) => {
    const s = event.span;
    runRecords.push({
      type: 'span_started',
      at: s.startedAt.toISOString(),
      traceId: s.traceId,
      spanId: s.spanId,
      parentSpanId: s.parentSpanId,
      name: s.name,
      attributes: { ...s.attributes },
    });
  });
  events.addListener(SpanEnded, (event) => {
    const s = event.span;
    endedSpans.push({ name: s.name, attributes: { ...s.attributes }, status: s.status });
    runRecords.push({
      type: 'span_ended',
      at: (s.endedAt ?? s.startedAt).toISOString(),
      traceId: s.traceId,
      spanId: s.spanId,
      status: s.status === SpanStatus.Ok ? 'ok' : s.status === SpanStatus.Error ? 'error' : 'unset',
      statusMessage: s.statusMessage,
      attributes: { ...s.attributes },
      events: s.events.map((e) => ({ name: e.name, attributes: { ...e.attributes } })),
    });
  });

  const logger = createLogger({
    clock: () => clock.now(),
    sinks: [{ write: (record) => logs.push(record) }],
  });
  const registry = new FakeRegistry(Object.values(runnersByName));
  const adjudicators = new AdjudicatorRegistry();
  for (const [name, adj] of Object.entries(options.adjudicators ?? {})) {
    adjudicators.register(name, adj);
  }
  const executor = new StepExecutor({
    runners: registry,
    guards: GuardRegistry.withDefaults(),
    tracer,
    events,
    adjudicators,
    clock,
    ...(options.redact === undefined ? {} : { redact: options.redact }),
  });
  const workspaces: WorkspaceManager =
    options.realGit === true ? new GitWorktreeManager(repoDir) : new MemoryWorkspaceManager(repoDir);
  const engine = new WorkflowEngine({
    executor,
    tracer,
    events,
    workspaces,
    projectDir: repoDir,
    ids,
    ...(options.maxParallelSteps === undefined ? {} : { maxParallelSteps: options.maxParallelSteps }),
    ...(options.timer === undefined ? {} : { timer: options.timer }),
    ...(options.contestTimeoutSeconds === undefined
      ? {}
      : { contestTimeoutSeconds: options.contestTimeoutSeconds }),
    logger,
    ...(options.redact === undefined ? {} : { board: { redact: options.redact } }),
  });
  return { repoDir, engine, boardPosts, endedSpans, runRecords, logs };
}

describe('WorkflowEngine path-ownership (specs/path-ownership)', () => {
  it('AC-07 & AC-08 (limit 1, real git worktree): turns owned-path edits at landing into a request, lands owner change, and continues without consuming retries', async () => {
    let pluginCalls = 0;
    const pluginRunner = new FakeRunner('plugin-r', async (req) => {
      pluginCalls += 1;
      if (pluginCalls === 1) {
        await put(req.workdir, 'src/core/hook.ts', 'export const bad = 1;\n');
        await put(req.workdir, 'src/plugins/sort.ts', 'export const sort = 1;\n');
        return ok('edited core and plugin');
      }
      const coreContent = await readFile(join(req.workdir, 'src/core/hook.ts'), 'utf8');
      expect(coreContent).toContain('officialHook');
      expect(req.prompt).toContain('accepted');
      expect(req.prompt).toContain('src/plugins/sort.ts');
      await put(
        req.workdir,
        'src/plugins/sort.ts',
        'import { officialHook } from "../core/hook.js";\nexport const sort = officialHook;\n',
      );
      return ok('updated plugin using officialHook');
    });
    const coreRunner = new FakeRunner('core-r', async (req) => {
      expect(req.prompt).toContain('src/core/hook.ts');
      await put(req.workdir, 'src/core/hook.ts', 'export const officialHook = () => "ok";\n');
      return ok('Added officialHook export in src/core/hook.ts.');
    });

    const h = await createHarness(
      { 'plugin-r': pluginRunner, 'core-r': coreRunner },
      { realGit: true, maxParallelSteps: 1 },
    );
    const wf = parseWorkflow(`
version: "1.0"
name: "single-step-ownership"
artifacts:
  patch: "out.patch"
roles:
  core:
    runner: "core-r"
  plugin:
    runner: "plugin-r"
owners:
  core:
    - "src/core/**"
steps:
  - id: "build"
    role: "plugin"
    isolation: "git_worktree"
    goal: "Add sort plugin needing a core hook."
`);
    const result = await h.engine.run(wf);
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(result.steps.build).toBe(StepStatus.Completed);
    expect(pluginCalls).toBe(2);

    const patch = await readFile(join(h.repoDir, 'out.patch'), 'utf8');
    expect(patch).toContain('officialHook');
    expect(patch).not.toContain('export const bad = 1;');
    expect(patch).toContain('src/plugins/sort.ts');

    expect(h.boardPosts.some((p) => p.kind === BoardKind.ChangeRequest && p.stepId === 'build')).toBe(true);
    expect(
      h.boardPosts.some(
        (p) => p.kind === BoardKind.RequestAnswer && p.sender === 'core' && p.text.includes('accepted'),
      ),
    ).toBe(true);
    const ownerSpan = h.endedSpans.find((s) => s.name === 'indaba.ownership.call');
    expect(ownerSpan?.attributes['indaba.ownership.owner']).toBe('core');
    expect(ownerSpan?.attributes['indaba.ownership.outcome']).toBe('accepted');
    expect(ownerSpan?.attributes['indaba.ownership.request']).toBeDefined();

    const ownershipLogs = h.logs.filter((l) => l.component === 'engine.ownership');
    expect(ownershipLogs.length).toBeGreaterThanOrEqual(2);
    for (const rec of ownershipLogs) {
      expect(JSON.stringify(rec)).not.toContain('officialHook');
      expect(rec.context?.taskId).toBe(result.taskId);
      expect(rec.context?.stepId).toBe('build');
      expect(rec.fields?.owner).toBe('core');
    }

    const view = reduceAll(h.runRecords);
    expect(view.ownershipRequests).toHaveLength(1);
    expect(view.ownershipRequests?.[0]?.status).toBe('accepted');
    const plain = formatPlain(view);
    expect(plain).toContain('owner core:');
    expect(plain).toContain('accepted');
  }, 60_000);

  it('AC-08: fails when an AC-07 continuation touches an owned path again with the not-granted message', async () => {
    const pluginRunner = new FakeRunner('plugin-r', async (req) => {
      if (req.prompt.includes('Owner "core" rejected')) {
        return ok('ACCEPT');
      }
      await put(req.workdir, 'src/core/api.ts', 'export const hack = true;\n');
      return ok('touched core again');
    });
    const coreRunner = new FakeRunner('core-r', async () =>
      ok('REJECT: Internal API stays private.\nINSTEAD: Use the public event bus.'),
    );

    const h = await createHarness(
      { 'plugin-r': pluginRunner, 'core-r': coreRunner },
      { maxParallelSteps: 1 },
    );
    const wf = parseWorkflow(`
version: "1.0"
name: "repeat-touch-fails"
roles:
  core:
    runner: "core-r"
  plugin:
    runner: "plugin-r"
owners:
  core:
    - "src/core/**"
steps:
  - id: "build"
    role: "plugin"
    isolation: "git_worktree"
    goal: "Add feature."
`);
    const result = await h.engine.run(wf);
    expect(result.status).toBe(WorkflowStatus.Failed);
    expect(result.failureReason).toContain('change request to core not granted');
    expect(result.failureReason).toContain('rejected');
    expect(result.failureReason).toContain('Use the public event bus.');
  });

  it('AC-05, AC-06, AC-10 (parallel): strips owned paths from intents, queues REQUEST lines in topological order, and answers one at a time', async () => {
    const ownerOrder: string[] = [];
    let activeOwnerCalls = 0;
    let maxConcurrentOwnerCalls = 0;
    const intentSeen = new Map<string, number>();

    const pluginRunner = new FakeRunner('plugin-r', async (req) => {
      const id = req.prompt.includes('GOAL-a') ? 'a' : 'b';
      if (req.prompt.includes('Before you start')) {
        const n = (intentSeen.get(id) ?? 0) + 1;
        intentSeen.set(id, n);
        if (n === 1) {
          return ok(
            `INTENT src/core/shared.ts\nINTENT src/plugins/${id}.ts\nREQUEST core: need helper for ${id}`,
          );
        }
        expect(req.prompt).toContain('accepted');
        return ok(`INTENT src/plugins/${id}.ts`);
      }
      await put(req.workdir, `src/plugins/${id}.ts`, `export const ${id} = 1;\n`);
      return ok(`built ${id}`);
    });

    const coreRunner = new FakeRunner('core-r', async (req) => {
      activeOwnerCalls += 1;
      maxConcurrentOwnerCalls = Math.max(maxConcurrentOwnerCalls, activeOwnerCalls);
      const who = req.prompt.includes('need helper for a') ? 'a' : 'b';
      ownerOrder.push(who);
      await put(req.workdir, `src/core/helper-${who}.ts`, `export const help_${who} = 1;\n`);
      activeOwnerCalls -= 1;
      return ok(`Added helper for ${who}.`);
    });

    const h = await createHarness(
      { 'plugin-r': pluginRunner, 'core-r': coreRunner },
      { maxParallelSteps: 2 },
    );
    const wf = parseWorkflow(`
version: "1.0"
name: "parallel-requests"
roles:
  core:
    runner: "core-r"
  plugin:
    runner: "plugin-r"
owners:
  core:
    - "src/core/**"
steps:
  - id: "a"
    role: "plugin"
    isolation: "git_worktree"
    goal: "GOAL-a"
  - id: "b"
    role: "plugin"
    isolation: "git_worktree"
    goal: "GOAL-b"
`);
    const result = await h.engine.run(wf);
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(ownerOrder).toEqual(['a', 'b']);
    expect(maxConcurrentOwnerCalls).toBe(1);
    expect(h.boardPosts.some((p) => p.kind === BoardKind.Contract)).toBe(false);
  }, 60_000);

  it('AC-12: refuses owner call touching unowned paths once with feedback, and fails on second refusal without contest', async () => {
    let ownerTries = 0;
    const pluginRunner = new FakeRunner('plugin-r', async (req) => {
      if (req.prompt.includes('Ownership request outcomes')) {
        expect(req.prompt).toContain('failed');
        await put(req.workdir, 'src/plugins/fallback.ts', 'export const ok = true;\n');
        return ok('worked around failed owner call');
      }
      await put(req.workdir, 'src/core/a.ts', 'export const a = 1;\n');
      return ok('requested core');
    });
    const coreRunner = new FakeRunner('core-r', async (req) => {
      ownerTries += 1;
      if (ownerTries === 2) {
        expect(req.prompt).toContain('src/other/leak.ts');
      }
      await put(req.workdir, 'src/other/leak.ts', `try ${ownerTries}\n`);
      return ok('modified unowned file');
    });

    const h = await createHarness(
      { 'plugin-r': pluginRunner, 'core-r': coreRunner },
      { maxParallelSteps: 1 },
    );
    const wf = parseWorkflow(`
version: "1.0"
name: "owner-scope-refusal"
roles:
  core:
    runner: "core-r"
  plugin:
    runner: "plugin-r"
owners:
  core:
    - "src/core/**"
steps:
  - id: "build"
    role: "plugin"
    isolation: "git_worktree"
    goal: "Need core change."
`);
    const result = await h.engine.run(wf);
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(ownerTries).toBe(2);
    expect(
      h.boardPosts.some(
        (p) => p.kind === BoardKind.RequestAnswer && p.sender === 'core' && p.text.includes('failed'),
      ),
    ).toBe(true);
  });

  it('AC-13: treats unreadable owner reply and empty-diff change reply as failed requests', async () => {
    let calls = 0;
    const pluginRunner = new FakeRunner('plugin-r', async (req) => {
      if (req.prompt.includes('Ownership request outcomes')) {
        expect(req.prompt).toContain('failed');
        await put(req.workdir, 'src/plugins/done.ts', 'export const done = true;\n');
        return ok('continued');
      }
      await put(req.workdir, 'src/core/x.ts', 'export const x = 1;\n');
      return ok('draft');
    });
    const coreRunner = new FakeRunner('core-r', async () => {
      calls += 1;
      return ok(calls === 1 ? 'REJECT: missing instead line' : 'I changed nothing.');
    });

    for (const _ of [1, 2]) {
      const h = await createHarness({ 'plugin-r': pluginRunner, 'core-r': coreRunner });
      const wf = parseWorkflow(`
version: "1.0"
name: "unreadable-owner"
roles:
  core:
    runner: "core-r"
  plugin:
    runner: "plugin-r"
owners:
  core:
    - "src/core/**"
steps:
  - id: "build"
    role: "plugin"
    isolation: "git_worktree"
    goal: "Need core."
`);
      const result = await h.engine.run(wf);
      expect(result.status).toBe(WorkflowStatus.Completed);
      expect(
        h.boardPosts.some(
          (p) => p.kind === BoardKind.RequestAnswer && p.sender === 'core' && p.text.includes('failed'),
        ),
      ).toBe(true);
    }
  });

  it('AC-14: allows one contest with arbiter accept ruling sending the request back to the owner, then final', async () => {
    let coreOwnerCalls = 0;
    const pluginRunner = new FakeRunner('plugin-r', async (req) => {
      if (req.prompt.includes('Owner "core" rejected')) {
        return ok('CONTEST: Public bus lacks typed payload.');
      }
      if (req.prompt.includes('Contest of change request')) {
        return ok('PROPOSAL: Core must add typed payload.\nVERDICT: ACCEPT');
      }
      if (req.prompt.includes('Ownership request outcomes')) {
        expect(req.prompt).toContain('accepted');
        await put(req.workdir, 'src/plugins/p.ts', 'export const p = 1;\n');
        return ok('finished plugin');
      }
      await put(req.workdir, 'src/core/bus.ts', 'export const draft = 1;\n');
      return ok('draft');
    });
    const coreRunner = new FakeRunner('core-r', async (req) => {
      if (req.prompt.includes('Contest of change request')) {
        return ok('CRITIQUE: Still prefer keeping bus small.');
      }
      coreOwnerCalls += 1;
      if (coreOwnerCalls === 1) {
        return ok('REJECT: Bus is already big.\nINSTEAD: Use untyped payload.');
      }
      expect(req.prompt).toContain('Add typed payload per architecture review.');
      await put(req.workdir, 'src/core/bus.ts', 'export interface TypedPayload { id: string }\n');
      return ok('Added TypedPayload after ruling.');
    });

    const arbiter: Adjudicator = {
      async rule() {
        return new Ruling(Verdict.Accept, 'Add typed payload per architecture review.', RulingSource.Asked);
      },
    };
    const h = await createHarness(
      { 'plugin-r': pluginRunner, 'core-r': coreRunner },
      { maxParallelSteps: 1, adjudicators: { human: arbiter } },
    );
    const wf = parseWorkflow(`
version: "1.0"
name: "contest-accept"
roles:
  core:
    runner: "core-r"
  plugin:
    runner: "plugin-r"
owners:
  core:
    - "src/core/**"
steps:
  - id: "build"
    role: "plugin"
    isolation: "git_worktree"
    goal: "Need typed bus."
`);
    const result = await h.engine.run(wf);
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(coreOwnerCalls).toBe(2);
    expect(
      h.boardPosts.some(
        (p) => p.kind === BoardKind.RequestAnswer && p.sender === 'core' && p.text.includes('accepted'),
      ),
    ).toBe(true);
  });

  it('AC-14 (consensus): contest debate reaching consensus with VERDICT: ACCEPT sends the request back to the owner without an arbiter', async () => {
    let coreOwnerCalls = 0;
    let debateTurns = 0;
    const pluginRunner = new FakeRunner('plugin-r', async (req) => {
      if (req.prompt.includes('Owner "core" rejected')) {
        return ok('CONTEST: Need shared helper.');
      }
      if (req.prompt.includes('Contest of change request')) {
        debateTurns += 1;
        return ok(debateTurns === 1 ? 'PROPOSAL: Add helper.\nVERDICT: ACCEPT' : 'AGREEMENT: Agreed.');
      }
      if (req.prompt.includes('Ownership request outcomes')) {
        await put(req.workdir, 'src/plugins/p.ts', 'export const p = 1;\n');
        return ok('done');
      }
      await put(req.workdir, 'src/core/h.ts', 'export const h = 1;\n');
      return ok('draft');
    });
    const coreRunner = new FakeRunner('core-r', async (req) => {
      if (req.prompt.includes('Contest of change request')) {
        return ok('AGREEMENT: Fair point, I will add the helper.');
      }
      coreOwnerCalls += 1;
      if (coreOwnerCalls === 1) {
        return ok('REJECT: Maybe unnecessary.\nINSTEAD: Duplicate it.');
      }
      await put(req.workdir, 'src/core/h.ts', 'export const officialH = 1;\n');
      return ok('Added officialH after consensus.');
    });

    const h = await createHarness({ 'plugin-r': pluginRunner, 'core-r': coreRunner });
    const wf = parseWorkflow(`
version: "1.0"
name: "contest-consensus"
roles:
  core:
    runner: "core-r"
  plugin:
    runner: "plugin-r"
owners:
  core:
    - "src/core/**"
steps:
  - id: "build"
    role: "plugin"
    isolation: "git_worktree"
    goal: "Need helper."
`);
    const result = await h.engine.run(wf);
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(coreOwnerCalls).toBe(2);
  });

  it('AC-09: contest times out via injected Timer and leaves the rejection standing', async () => {
    const fakeTimer = new FakeTimer();
    const pluginRunner = new FakeRunner('plugin-r', async (req) => {
      if (req.prompt.includes('Owner "core" rejected')) {
        return ok('CONTEST: Really need this.');
      }
      if (req.prompt.includes('Contest of change request')) {
        return ok('PROPOSAL: Please accept.');
      }
      if (req.prompt.includes('Ownership request outcomes')) {
        expect(req.prompt).toContain('rejected');
        await put(req.workdir, 'src/plugins/p.ts', 'export const workaround = true;\n');
        return ok('used workaround');
      }
      await put(req.workdir, 'src/core/x.ts', 'export const x = 1;\n');
      return ok('draft');
    });
    const coreRunner = new FakeRunner('core-r', async (req) => {
      if (req.prompt.includes('Contest of change request')) {
        return ok('CRITIQUE: No.');
      }
      return ok('REJECT: Out of scope.\nINSTEAD: Keep helper inside plugin.');
    });

    const slowArbiter: Adjudicator = {
      rule(_request, signal) {
        return new Promise((resolve) => {
          queueMicrotask(() => fakeTimer.fire());
          signal?.addEventListener('abort', () => resolve(null), { once: true });
        });
      },
    };
    const h = await createHarness(
      { 'plugin-r': pluginRunner, 'core-r': coreRunner },
      {
        maxParallelSteps: 1,
        timer: fakeTimer,
        contestTimeoutSeconds: 30,
        adjudicators: { human: slowArbiter },
      },
    );
    const wf = parseWorkflow(`
version: "1.0"
name: "contest-timeout"
roles:
  core:
    runner: "core-r"
  plugin:
    runner: "plugin-r"
owners:
  core:
    - "src/core/**"
steps:
  - id: "build"
    role: "plugin"
    isolation: "git_worktree"
    goal: "Need core x."
`);
    const result = await h.engine.run(wf);
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(
      h.boardPosts.some(
        (p) =>
          p.kind === BoardKind.Decision && p.text.includes('timed out') && p.text.includes('nobody ruled'),
      ),
    ).toBe(true);
    expect(
      h.boardPosts.some(
        (p) => p.kind === BoardKind.RequestAnswer && p.sender === 'core' && p.text.includes('rejected'),
      ),
    ).toBe(true);
  });

  it('AC-03: owner step edits its own paths directly without posting a change request', async () => {
    const coreRunner = new FakeRunner('core-r', async (req) => {
      await put(req.workdir, 'src/core/base.ts', 'export const base = 1;\n');
      return ok('built core directly');
    });
    const h = await createHarness({ 'core-r': coreRunner }, { maxParallelSteps: 1 });
    const wf = parseWorkflow(`
version: "1.0"
name: "owner-direct"
roles:
  core:
    runner: "core-r"
owners:
  core:
    - "src/core/**"
steps:
  - id: "core-init"
    role: "core"
    isolation: "git_worktree"
    goal: "Build core directly."
`);
    const result = await h.engine.run(wf);
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(h.boardPosts.filter((p) => p.kind === BoardKind.ChangeRequest)).toHaveLength(0);
  });

  it('AC-14 (finality): a second rejection after a contest accept ruling is final and cannot be contested again', async () => {
    let contestAsks = 0;
    let ownerCalls = 0;
    const coreRunner = new FakeRunner('core-r', async (req) => {
      if (req.prompt.includes('Contest of change request')) {
        return ok('CRITIQUE: Cannot do this.');
      }
      ownerCalls += 1;
      return ok('REJECT: Still violates core invariant.\nINSTEAD: Keep state in plugin.');
    });
    const pluginRunner = new FakeRunner('plugin-r', async (req) => {
      if (req.prompt.includes('Owner "core" rejected')) {
        contestAsks += 1;
        return ok('CONTEST: Need state in core.');
      }
      if (req.prompt.includes('Contest of change request')) {
        return ok('PROPOSAL: Please add state.');
      }
      if (req.prompt.includes('Ownership request outcomes')) {
        await put(req.workdir, 'src/plugins/state.ts', 'export const local = 1;\n');
        return ok('kept local state');
      }
      await put(req.workdir, 'src/core/state.ts', 'export const bad = 1;\n');
      return ok('draft');
    });
    const arbiter: Adjudicator = {
      async rule() {
        return new Ruling(Verdict.Accept, 'Try again.', RulingSource.Asked);
      },
    };
    const h = await createHarness(
      { 'core-r': coreRunner, 'plugin-r': pluginRunner },
      { maxParallelSteps: 1, adjudicators: { human: arbiter } },
    );
    const wf = parseWorkflow(`
version: "1.0"
name: "one-contest-limit"
roles:
  core:
    runner: "core-r"
  plugin:
    runner: "plugin-r"
owners:
  core:
    - "src/core/**"
steps:
  - id: "plugin-step"
    role: "plugin"
    isolation: "git_worktree"
    goal: "Add plugin."
`);
    const result = await h.engine.run(wf);
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(h.boardPosts.filter((p) => p.kind === BoardKind.ChangeRequest)).toHaveLength(1);
    expect(ownerCalls).toBe(2);
    expect(contestAsks).toBe(1);
  });

  it('redacts secrets in change requests and owner answers before storing on the board or passing to prompts', async () => {
    const secret = ['sk', 'live', 'ownership', '987654321'].join('-');
    const redact = (text: string): string => text.replaceAll(secret, '[REDACTED]');
    const pluginRunner = new FakeRunner('plugin-r', async (req) => {
      if (req.prompt.includes('Ownership request outcomes')) {
        expect(req.prompt).not.toContain(secret);
        await put(req.workdir, 'src/plugins/ok.ts', 'export const ok = 1;\n');
        return ok('done');
      }
      await put(req.workdir, 'src/core/cfg.ts', `export const token = "${secret}";\n`);
      return ok('draft');
    });
    const coreRunner = new FakeRunner('core-r', async (req) => {
      expect(req.prompt).not.toContain(secret);
      await put(req.workdir, 'src/core/cfg.ts', 'export const token = process.env.TOKEN;\n');
      return ok(`Updated cfg without ${secret}`);
    });
    const h = await createHarness(
      { 'plugin-r': pluginRunner, 'core-r': coreRunner },
      { maxParallelSteps: 1, redact },
    );
    const wf = parseWorkflow(`
version: "1.0"
name: "redacted-ownership"
roles:
  core:
    runner: "core-r"
  plugin:
    runner: "plugin-r"
owners:
  core:
    - "src/core/**"
steps:
  - id: "build"
    role: "plugin"
    isolation: "git_worktree"
    goal: "Add config integration."
`);
    const result = await h.engine.run(wf);
    expect(result.status).toBe(WorkflowStatus.Completed);
    expect(JSON.stringify(h.boardPosts)).not.toContain(secret);
    expect(JSON.stringify(h.logs)).not.toContain(secret);
    expect(JSON.stringify(h.endedSpans)).not.toContain(secret);
  });
});
