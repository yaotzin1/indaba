import { appendFile, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  AdjudicatorRegistry,
  EnforcementMode,
  EnforcementScope,
  type PermissionCapability,
  type PermissionCapable,
  Ruling,
  RunResult,
  SimpleEventDispatcher,
  Tracer,
  WorkspaceError,
} from '@indaba/core';
import { describe, expect, it } from 'vitest';
import {
  DecisionLedger,
  Git,
  GitWorktreeManager,
  GuardRegistry,
  parseWorkflow,
  StepExecutor,
  uncheckedReadSteps,
  WorkflowEngine,
  WorkflowStatus,
} from '../src/index.js';
import { ReadBaseline } from '../src/workspace/read-baseline.js';
import {
  FakeRegistry,
  FakeRunner,
  FixedClock,
  type Handler,
  harness,
  makeGitRepo,
  makeTempDir,
  SequenceIds,
} from './support.js';

// specs/quick-run, AC-15: a step at `read` fails only for what changed during it.

const IDENTITY = [
  '-c',
  'user.name=Indaba Test',
  '-c',
  'user.email=test@example.invalid',
  '-c',
  'commit.gpgsign=false',
];

const git = new Git();

/** A repository with a person's work in progress: a changed tracked file, a staged one and an untracked one. */
async function dirtyRepo(): Promise<string> {
  const dir = await makeGitRepo();
  await writeFile(join(dir, '.gitignore'), 'ignored/\n.indaba/\n');
  await writeFile(join(dir, 'staged.txt'), 'one\n');
  await git.run(['add', '.gitignore', 'staged.txt'], dir);
  await git.run([...IDENTITY, 'commit', '-q', '-m', 'files'], dir);
  await writeFile(join(dir, 'src', 'app.txt'), 'work in progress\n');
  await writeFile(join(dir, 'staged.txt'), 'two\n');
  await git.run(['add', 'staged.txt'], dir);
  await writeFile(join(dir, 'notes.txt'), 'mine\n');
  return dir;
}

async function changesAfter(repo: string, act: () => Promise<unknown>): Promise<readonly string[]> {
  const baseline = await ReadBaseline.capture(git, repo);
  if (baseline === undefined) {
    throw new Error('no baseline');
  }
  await act();
  return await baseline.changes();
}

describe('what counts as a change since the baseline', () => {
  it('is nothing in a dirty tree that stays as it was', async () => {
    const repo = await dirtyRepo();
    expect(await changesAfter(repo, async () => undefined)).toEqual([]);
  });

  it.each([
    ['a clean file written', (r: string) => writeFile(join(r, '.gitignore'), 'x\n'), '.gitignore'],
    [
      'an already changed file written again',
      (r: string) => appendFile(join(r, 'src', 'app.txt'), 'x'),
      'src/app.txt',
    ],
    [
      'an already untracked file written again',
      (r: string) => appendFile(join(r, 'notes.txt'), 'x'),
      'notes.txt',
    ],
    ['a new file', (r: string) => writeFile(join(r, 'new.txt'), 'x'), 'new.txt'],
    ['an untracked file removed', (r: string) => rm(join(r, 'notes.txt')), 'notes.txt'],
    ['a change thrown away', (r: string) => git.run(['checkout', '--', 'src/app.txt'], r), 'src/app.txt'],
    ['a file staged', (r: string) => git.run(['add', 'notes.txt'], r), 'notes.txt'],
    [
      'a staged file staged anew with the same state',
      async (r: string) => {
        await writeFile(join(r, 'staged.txt'), 'three\n');
        await git.run(['add', 'staged.txt'], r);
        await writeFile(join(r, 'staged.txt'), 'two\n');
      },
      'staged.txt',
    ],
  ])('is %s', async (_name, act, path) => {
    const repo = await dirtyRepo();
    expect(await changesAfter(repo, () => act(repo))).toEqual([path]);
  });

  it('is a commit and a switch of branch', async () => {
    const committed = await dirtyRepo();
    expect(
      await changesAfter(committed, () => git.run([...IDENTITY, 'commit', '-q', '-m', 'agent'], committed)),
    ).toContain('(the commit or branch checked out)');

    const switched = await dirtyRepo();
    expect(await changesAfter(switched, () => git.run(['checkout', '-q', '-b', 'other'], switched))).toEqual([
      '(the commit or branch checked out)',
    ]);
  });

  it('leaves ignored files and the runtime directory unseen', async () => {
    const repo = await dirtyRepo();
    expect(
      await changesAfter(repo, async () => {
        await mkdir(join(repo, 'ignored'));
        await writeFile(join(repo, 'ignored', 'a'), 'x');
        await mkdir(join(repo, '.indaba'));
        await writeFile(join(repo, '.indaba', 'b'), 'x');
      }),
    ).toEqual([]);
  });

  it('works in a repository with no commit', async () => {
    const dir = await makeTempDir();
    await git.run(['init', '-q', '-b', 'main'], dir);
    await writeFile(join(dir, 'a.txt'), 'a');
    expect(await changesAfter(dir, () => appendFile(join(dir, 'a.txt'), 'x'))).toEqual(['a.txt']);
  });

  it('sees a change inside a nested repository that was already there', async () => {
    const repo = await dirtyRepo();
    const nested = join(repo, 'nested');
    await mkdir(nested);
    await git.run(['init', '-q', '-b', 'main'], nested);
    await writeFile(join(nested, 'inner.txt'), 'a');

    expect(await changesAfter(repo, async () => undefined)).toEqual([]);
    expect(await changesAfter(repo, () => appendFile(join(nested, 'inner.txt'), 'x'))).toEqual([
      'nested/inner.txt',
    ]);
    expect(
      await changesAfter(repo, async () => {
        await git.run(['add', '-A'], nested);
        await git.run([...IDENTITY, 'commit', '-q', '-m', 'inner'], nested);
      }),
    ).toEqual(['nested']);
  });

  async function nestedRepo(): Promise<{ readonly repo: string; readonly nested: string }> {
    const repo = await dirtyRepo();
    const nested = join(repo, 'nested');
    await mkdir(nested);
    await git.run(['init', '-q', '-b', 'main'], nested);
    await writeFile(join(nested, '.gitignore'), 'cache/\n');
    await writeFile(join(nested, 'inner.txt'), 'a');
    await git.run(['add', '-A'], nested);
    await git.run([...IDENTITY, 'commit', '-q', '-m', 'inner'], nested);
    return { repo, nested };
  }

  it('leaves a file a nested repository ignores unseen', async () => {
    const { repo, nested } = await nestedRepo();
    expect(
      await changesAfter(repo, async () => {
        await mkdir(join(nested, 'cache'));
        await writeFile(join(nested, 'cache', 'log'), 'x');
      }),
    ).toEqual([]);
  });

  it.each([
    [
      'a file staged inside it',
      async (n: string) => {
        await writeFile(join(n, 'inner.txt'), 'b');
        await git.run(['add', '-A'], n);
        await writeFile(join(n, 'inner.txt'), 'a');
      },
    ],
    ['its branch switched', (n: string) => git.run(['checkout', '-q', '-b', 'other'], n)],
  ])('sees %s in a nested repository', async (_name, act) => {
    const { repo, nested } = await nestedRepo();
    expect(await changesAfter(repo, () => act(nested))).toEqual(['nested']);
  });

  it('starts git in the working directory only, whatever repository it reads', async () => {
    const { repo } = await nestedRepo();
    const started = new Set<string>();
    class Recording extends Git {
      override async run(args: readonly string[], cwd: string): Promise<string> {
        started.add(cwd);
        return await super.run(args, cwd);
      }
    }
    const inside = join(repo, 'src');
    const baseline = await ReadBaseline.capture(new Recording(), inside);
    await baseline?.changes();
    expect([...started]).toEqual([inside]);
  });

  it('does not read a file reached through a link that leads out of the project', async (context) => {
    const repo = await dirtyRepo();
    const outside = await makeTempDir();
    await writeFile(join(outside, 'app.txt'), 'a');
    await rm(join(repo, 'src'), { recursive: true });
    try {
      await symlink(outside, join(repo, 'src'), 'junction');
    } catch {
      context.skip();
    }
    expect(await changesAfter(repo, () => appendFile(join(outside, 'app.txt'), 'x'))).toEqual([]);
  });

  it('refuses a file name it cannot read back, so that a change to it cannot pass unseen', async () => {
    const repo = await dirtyRepo();
    class Mangled extends Git {
      override async run(args: readonly string[], cwd: string): Promise<string> {
        const answer = await super.run(args, cwd);
        const unreadable = `?? bad${String.fromCharCode(0xfffd)}name${String.fromCharCode(0)}`;
        return args.includes('status') ? answer + unreadable : answer;
      }
    }
    await expect(ReadBaseline.capture(new Mangled(), repo)).rejects.toThrow('not valid UTF-8');
  });

  it('stops holding a change once someone else has changed that path or what is checked out', async () => {
    const repo = await dirtyRepo();
    const first = await ReadBaseline.capture(git, repo);
    await writeFile(join(repo, 'sneaked.txt'), 'x');
    await git.run([...IDENTITY, 'commit', '-q', '--only', '--allow-empty', '-m', 'during'], repo);
    expect(await first?.changes()).toContain('sneaked.txt');

    // another step or a person rewrites the file and commits
    await writeFile(join(repo, 'sneaked.txt'), 'rewritten');
    await git.run(['add', 'sneaked.txt'], repo);
    await git.run([...IDENTITY, 'commit', '-q', '-m', 'later'], repo);

    const second = await ReadBaseline.capture(git, repo, first);
    expect(await second?.changes()).toEqual([]);
  });

  it('keeps holding a change that is as the step left it, also on a third attempt', async () => {
    const repo = await dirtyRepo();
    const first = await ReadBaseline.capture(git, repo);
    await writeFile(join(repo, 'sneaked.txt'), 'x');
    await first?.changes();

    const second = await ReadBaseline.capture(git, repo, first);
    expect(await second?.changes()).toEqual(['sneaked.txt']);
    const third = await ReadBaseline.capture(git, repo, second);
    expect(await third?.changes()).toEqual(['sneaked.txt']);
  });

  it('compares a file beyond the hashing bound by its size and times', async () => {
    const repo = await dirtyRepo();
    const baseline = await ReadBaseline.capture(git, repo, undefined, { maxHashedBytes: 0 });
    expect(await baseline?.changes()).toEqual([]);
    await appendFile(join(repo, 'notes.txt'), 'x');
    expect(await baseline?.changes()).toEqual(['notes.txt']);
  });

  it('does not follow a symbolic link', async (context) => {
    const repo = await dirtyRepo();
    const outside = await makeTempDir();
    await writeFile(join(outside, 'secret'), 'a');
    try {
      await symlink(join(outside, 'secret'), join(repo, 'link'));
    } catch {
      context.skip();
    }
    expect(await changesAfter(repo, () => appendFile(join(outside, 'secret'), 'x'))).toEqual([]);
    expect(
      await changesAfter(repo, async () => {
        await rm(join(repo, 'link'));
        await symlink(join(outside, 'other'), join(repo, 'link'));
      }),
    ).toEqual(['link']);
  });

  it('names paths from the working directory, and hides those outside it', async () => {
    const repo = await dirtyRepo();
    const inside = join(repo, 'src');
    expect(
      await changesAfter(inside, async () => {
        await mkdir(join(inside, '.indaba'));
        await writeFile(join(inside, '.indaba', 'x'), 'x');
        await writeFile(join(inside, 'b.txt'), 'x');
        await writeFile(join(repo, 'above.txt'), 'x');
      }),
    ).toEqual(['(outside the working directory)', 'b.txt']);
  });

  it('is undefined outside a git repository and an error when the repository cannot be read', async () => {
    expect(await ReadBaseline.capture(git, await makeTempDir())).toBeUndefined();
    const broken = await makeTempDir();
    await mkdir(join(broken, '.git'));
    await expect(ReadBaseline.capture(git, broken)).rejects.toThrow(WorkspaceError);
  });
});

const table: PermissionCapability[] = (['read', 'edit', 'full'] as const).map((level) => ({
  level,
  mode: EnforcementMode.Native,
  scope: EnforcementScope.Guard,
  note: level,
}));

class Agent extends FakeRunner implements PermissionCapable {
  readonly canRecogniseDenial = true;

  constructor(
    handler: Handler = () => new RunResult({ exitCode: 0, output: 'ok' }),
    private readonly denied = false,
    name = 'agent',
  ) {
    super(name, handler);
  }

  permissionCapabilities(): readonly PermissionCapability[] {
    return table;
  }

  permissionDenied(): boolean {
    return this.denied;
  }
}

function readStep(extra = ''): string {
  return `version: "1.0"
name: r
roles:
  w: { runner: agent }
steps:
  - id: look
    role: w
    goal: g
    permissions: { level: read }
${extra}`;
}

describe('a step at read in a run', () => {
  it('completes in a dirty tree when it changes nothing', async () => {
    const repo = await dirtyRepo();
    const { engine } = harness(repo, [new Agent()]);
    expect((await engine.run(parseWorkflow(readStep()))).status).toBe(WorkflowStatus.Completed);
  });

  it('fails and names what it changed', async () => {
    const repo = await dirtyRepo();
    const agent = new Agent(async () => {
      await appendFile(join(repo, 'notes.txt'), 'x');
      return new RunResult({ exitCode: 0, output: 'ok' });
    });
    const result = await harness(repo, [agent]).engine.run(parseWorkflow(readStep()));
    expect(result.status).toBe(WorkflowStatus.Failed);
    expect(result.failureReason).toContain('Guard diff_within_scope failed');
    expect(result.failureReason).toContain('notes.txt');
    expect(result.failureReason).not.toContain('app.txt');
  });

  it('leaves a guard the author declared as it was: the whole tree is judged', async () => {
    const repo = await dirtyRepo();
    const result = await harness(repo, [new Agent()]).engine.run(
      parseWorkflow(readStep('    guards: [{ type: git_diff_empty, paths: ["src"] }]\n')),
    );
    expect(result.status).toBe(WorkflowStatus.Failed);
    expect(result.failureReason).toContain('Guard git_diff_empty failed');
  });

  it('leaves a step at edit as it was: the whole tree is judged', async () => {
    const repo = await dirtyRepo();
    const source = readStep().replace('level: read', 'level: edit, fs: { write: ["src/**"] }');
    const result = await harness(repo, [new Agent()]).engine.run(parseWorkflow(source));
    expect(result.status).toBe(WorkflowStatus.Failed);
    expect(result.failureReason).toContain('notes.txt');
  });

  const RETRIED = `version: "1.0"
name: r
roles:
  w: { runner: agent }
  p: { runner: planner }
steps:
  - id: plan
    role: p
    goal: g
  - id: look
    role: w
    goal: g
    depends_on: [plan]
    permissions: { level: read }
    on_failure: { action: retry_step, target: plan, max_retries: 1 }
`;
  const planner = (): Agent => new Agent(undefined, false, 'planner');

  it.each([
    ['the agent finished', 0],
    ['the agent failed', 1],
  ])('holds a change against the step after a retry (%s)', async (_name, exitCode) => {
    const repo = await dirtyRepo();
    const agent = new Agent(async (_request, call) => {
      if (call === 1) {
        await writeFile(join(repo, 'sneaked.txt'), 'x');
        return new RunResult({ exitCode, output: 'ok' });
      }
      return new RunResult({ exitCode: 0, output: 'ok' });
    });
    const result = await harness(repo, [agent, planner()]).engine.run(parseWorkflow(RETRIED));
    expect(agent.requests).toHaveLength(2);
    expect(result.status).toBe(WorkflowStatus.Escalated);
    expect(result.failureReason).toContain('sneaked.txt');
  });

  it('passes the retry when the change was taken back, whatever an earlier step did meanwhile', async () => {
    const repo = await dirtyRepo();
    const agent = new Agent(async (_request, call) => {
      if (call === 1) {
        await writeFile(join(repo, 'sneaked.txt'), 'x');
      } else {
        await rm(join(repo, 'sneaked.txt'));
      }
      return new RunResult({ exitCode: 0, output: 'ok' });
    });
    const earlier = new Agent(
      async (_request, call) => {
        await writeFile(join(repo, 'plan.txt'), `${call}`);
        return new RunResult({ exitCode: 0, output: 'ok' });
      },
      false,
      'planner',
    );
    const result = await harness(repo, [agent, earlier]).engine.run(parseWorkflow(RETRIED));
    expect(result.status).toBe(WorkflowStatus.Completed);
  });

  it('fails a refused agent that did nothing, also in a dirty tree', async () => {
    const repo = await dirtyRepo();
    const result = await harness(repo, [new Agent(undefined, true)]).engine.run(parseWorkflow(readStep()));
    expect(result.failureReason).toContain('refused a permission');
  });

  it('calls no agent when the repository cannot be read', async () => {
    const broken = await makeTempDir();
    await mkdir(join(broken, '.git'));
    const agent = new Agent();
    const result = await harness(broken, [agent]).engine.run(parseWorkflow(readStep()));
    expect(result.status).toBe(WorkflowStatus.Failed);
    expect(result.failureReason).toContain('Cannot inspect git state');
    expect(agent.requests).toHaveLength(0);
  });

  it('fails when the repository cannot be read afterwards', async () => {
    const repo = await dirtyRepo();
    const agent = new Agent(async () => {
      await rm(join(repo, '.git'), { recursive: true, force: true, maxRetries: 5 });
      return new RunResult({ exitCode: 0, output: 'ok' });
    });
    const result = await harness(repo, [agent]).engine.run(parseWorkflow(readStep()));
    expect(result.status).toBe(WorkflowStatus.Failed);
    expect(result.failureReason).toContain('Cannot inspect git state');
  });

  it('passes a retried step when the step run again before it rewrote what had changed', async () => {
    const repo = await dirtyRepo();
    const agent = new Agent(async (_request, call) => {
      if (call === 1) {
        await writeFile(join(repo, 'shared.txt'), 'changed during the review');
      }
      return new RunResult({ exitCode: 0, output: 'ok' });
    });
    const earlier = new Agent(
      async (_request, call) => {
        await writeFile(join(repo, 'shared.txt'), `version ${call}`);
        return new RunResult({ exitCode: 0, output: 'ok' });
      },
      false,
      'planner',
    );
    const result = await harness(repo, [agent, earlier]).engine.run(parseWorkflow(RETRIED));
    expect(result.status).toBe(WorkflowStatus.Completed);
  });

  it('fails a refused agent that did nothing outside a git repository too', async () => {
    const result = await harness(await makeTempDir(), [new Agent(undefined, true)]).engine.run(
      parseWorkflow(readStep()),
    );
    expect(result.failureReason).toContain('refused a permission');
  });

  it('runs outside a git repository, where nothing checks it', async () => {
    const dir = await makeTempDir();
    const result = await harness(dir, [new Agent()]).engine.run(parseWorkflow(readStep()));
    expect(result.status).toBe(WorkflowStatus.Completed);
  });
});

describe('a debate at read that a person rules on', () => {
  const DEBATE = `version: "1.0"
name: r
roles:
  a: { runner: agent }
  b: { runner: agent }
steps:
  - id: talk
    role: a
    consensus_with: [b]
    arbiter: human
    goal: g
    permissions: { level: read }
`;

  async function ruledRun(repo: string, handler?: Handler) {
    const events = new SimpleEventDispatcher();
    const ids = new SequenceIds();
    const tracer = new Tracer(new FixedClock(), events, ids);
    const agent = new Agent(handler ?? (() => new RunResult({ exitCode: 0, output: 'CRITIQUE: no' })));
    const adjudicators = new AdjudicatorRegistry();
    adjudicators.register('human', { rule: async () => new Ruling('accept', 'fine') });
    const executor = new StepExecutor({
      runners: new FakeRegistry([agent]),
      guards: GuardRegistry.withDefaults(),
      tracer,
      ledger: new DecisionLedger(repo),
      adjudicators,
    });
    const engine = new WorkflowEngine({
      executor,
      tracer,
      events,
      workspaces: new GitWorktreeManager(repo),
      projectDir: repo,
      ids,
    });
    return await engine.run(parseWorkflow(DEBATE));
  }

  it('is not failed by the ledger line the engine writes', async () => {
    const result = await ruledRun(await dirtyRepo());
    expect(result.status).toBe(WorkflowStatus.Completed);
  });

  it('is failed when a participant changed the ledger itself', async () => {
    const repo = await dirtyRepo();
    const result = await ruledRun(repo, async (_request, call) => {
      if (call === 1) {
        await mkdir(join(repo, '.indaba-decisions'), { recursive: true });
        await writeFile(join(repo, '.indaba-decisions', 'r.jsonl'), '');
      }
      return new RunResult({ exitCode: 0, output: 'CRITIQUE: no' });
    });
    expect(result.status).toBe(WorkflowStatus.Failed);
    expect(result.failureReason).toContain('.indaba-decisions/r.jsonl');
  });
});

describe('uncheckedReadSteps', () => {
  const source = `version: "1.0"
name: r
roles:
  w: { runner: agent }
steps:
  - id: look
    role: w
    goal: g
    permissions: { level: read }
  - id: write
    role: w
    goal: g
    permissions: { level: edit, fs: { write: ["a/**"] } }
  - id: isolated
    role: w
    goal: g
    isolation: git_worktree
    permissions: { level: read }
`;
  const workflow = parseWorkflow(source);

  it('names the steps at read that work in a folder in no git repository', async () => {
    expect(await uncheckedReadSteps(workflow, await makeTempDir())).toEqual(['look']);
  });

  it('is empty in a git repository, also a broken one, which the run reports itself', async () => {
    expect(await uncheckedReadSteps(workflow, await makeGitRepo())).toEqual([]);
    const broken = await makeTempDir();
    await mkdir(join(broken, '.git'));
    expect(await uncheckedReadSteps(workflow, broken)).toEqual([]);
  });
});
