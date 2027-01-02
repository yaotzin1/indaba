import { access, mkdir, readdir, readFile, rename, rm, truncate, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_LANDING_BYTES } from '@indaba/core';
import { parseWorkflow, TraceReader } from '@indaba/engine';
import { describe, expect, it, vi } from 'vitest';
import { userConfigFolder } from '../src/config-folder.js';
import { main } from '../src/index.js';
import type { RunChild, RunStarter } from '../src/run-child.js';
import { createRunControl, RUN_INPUTS, RunControlError } from '../src/run-control/index.js';
import { mayRun } from '../src/run-control/resume.js';
import { userSealer } from '../src/seal-key.js';
import { captureIo, makeGitRepo, makeTempDir, writeWorkflow } from './support.js';

/** specs/resume-run, T-18 (AC-30 to AC-32): resume through the run control, mirroring the tests of a start. */

const FILE = 'flow.workflow.ai.yml';
/** A value the landing of step `one` holds and nothing else does: it must never leave in an answer. */
const IN_A_LANDING = 'only-in-the-patch-7c1d';

/** Three isolated shell steps; the third fails until the file `ok` exists in the project. */
const workflow = (project: string): string => `version: "1.0"
name: resume-demo
steps:
  - id: one
    runner: shell
    isolation: git_worktree
    commands:
      - node -e "require('fs').writeFileSync('one.txt','${IN_A_LANDING}')"
  - id: two
    runner: shell
    isolation: git_worktree
    depends_on: [one]
    commands:
      - node -e "require('fs').appendFileSync('one.txt','2')"
  - id: last
    runner: shell
    isolation: git_worktree
    depends_on: [two]
    touches: [one.txt]
    commands:
      - node -e "process.exit(require('fs').existsSync('${project.replaceAll('\\', '/')}/ok')?0:1)"
`;

const environment = { PATH: process.env.PATH, HOME: '/home/someone' };

async function runIds(dir: string): Promise<readonly string[]> {
  const names = await readdir(join(dir, '.indaba', 'traces'));
  return names.flatMap((name) => /^([0-9a-f]+)\.events\.jsonl$/.exec(name)?.slice(1) ?? []);
}

async function failedRun(text?: (dir: string) => string, extra: readonly string[] = []) {
  const dir = await makeGitRepo();
  await writeWorkflow(dir, FILE, (text ?? workflow)(dir));
  const captured = captureIo(dir, environment);
  const code = await main(['run', FILE, ...extra], captured.io);
  expect(code, captured.stdout() + captured.stderr()).toBe(1);
  const [runId = ''] = await runIds(dir);
  return { dir, runId };
}

interface Launched {
  readonly args: readonly string[];
  readonly cwd: string;
  /** What the copy held when the child was started. */
  readonly copy: Promise<string>;
  readonly done: Promise<number>;
}

/** A child that is the command line itself, run in this process on the arguments the control built. */
function inProcess(): { starter: RunStarter; launched: Launched[]; output: () => string } {
  const launched: Launched[] = [];
  let output = '';
  const starter: RunStarter = (args, options): RunChild => {
    const copy = readFile(join(options.cwd, args.at(-1) ?? ''), 'utf8');
    const captured = captureIo(options.cwd, options.environment);
    const done = copy.then(async () => {
      const code = await main(args, captured.io);
      output += captured.stdout() + captured.stderr();
      return code;
    });
    launched.push({ args, cwd: options.cwd, copy, done });
    return {
      exited: done,
      stderr: () => captured.stderr(),
      cancel: () => undefined,
      kill: () => undefined,
      release: () => undefined,
    };
  };
  return { starter, launched, output: () => output };
}

/** A child that stays alive until the test ends it. */
function held() {
  const runs: { args: readonly string[]; finish: (code: number) => void }[] = [];
  const starter: RunStarter = (args): RunChild => {
    let finish: (code: number) => void = () => undefined;
    const exited = new Promise<number>((resolve) => {
      finish = resolve;
    });
    runs.push({ args, finish });
    return {
      exited,
      stderr: () => '',
      cancel: () => finish(130),
      kill: () => finish(137),
      release: () => undefined,
    };
  };
  return { starter, runs };
}

/** Where the command line that sealed the records looked for the key: macOS ignores the variables `captureIo` sets. */
const cliConfigFolder = (): string => {
  const variable = join(tmpdir(), 'indaba-cli-test-config');
  return userConfigFolder(process.platform, { appData: variable, xdgConfigHome: variable }, homedir());
};

async function controlFor(dir: string, starter: RunStarter, maxConcurrent?: number, sealed = false) {
  const config = await makeTempDir();
  let counter = 0;
  return createRunControl({
    roots: [dir],
    starter,
    environment,
    confirmationFile: join(config, 'indaba', 'confirmed-workflows.json'),
    pid: 1,
    ids: () => {
      counter += 1;
      return counter.toString(16).padStart(24, '0');
    },
    parse: (source) => parseWorkflow(source),
    ...(maxConcurrent === undefined ? {} : { maxConcurrent }),
    ...(sealed ? { sealer: (root: string) => userSealer(cliConfigFolder(), root) } : {}),
  });
}

type Control = Awaited<ReturnType<typeof controlFor>>;

const refusalOf = async (promise: Promise<unknown>): Promise<RunControlError> => {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof RunControlError)) {
    throw new Error(`expected a refusal, got ${String(error)}`);
  }
  return error;
};

/** The hash a confirmation answers with. */
async function hashFor(control: Control, runId: string): Promise<string> {
  const asked = await refusalOf(control.resume(runId, { step: 'last' }));
  expect(asked.code).toBe('confirmation_required');
  return String(asked.detail?.contentHash);
}

describe('the seal of a run over the page (specs/resume-safety)', () => {
  it('offers a run as it was sealed and refuses one whose records were edited, naming no content', async () => {
    const { dir, runId } = await failedRun();
    const control = await controlFor(dir, held().starter, undefined, true);
    expect(await control.resumeOffer(runId)).toMatchObject({
      available: true,
      plan: { restoredFiles: ['one.txt'] },
    });

    await rm(join(dir, '.indaba', 'runs', runId, 'seal.json'));
    const offer = await control.resumeOffer(runId);
    expect(offer).toMatchObject({ available: false, refusal: { code: 'records_unverified' } });
    expect(JSON.stringify(offer)).not.toContain(IN_A_LANDING);
    expect((await refusalOf(control.resume(runId, { step: 'last' }))).code).toBe('not_resumable');
  });
});

describe('the resume offer (AC-30)', () => {
  it('says which steps are reused and run, without any content of a landing, and writes nothing', async () => {
    const { dir, runId } = await failedRun();
    const control = await controlFor(dir, held().starter);
    const offer = await control.resumeOffer(runId);
    expect(offer).toMatchObject({
      available: true,
      plan: {
        stoppingStep: 'last',
        reused: ['one', 'two'],
        willRun: ['last'],
        rerunNeedsAcknowledgement: true,
      },
    });
    expect(JSON.stringify(offer)).not.toContain(IN_A_LANDING);
    await expect(access(join(dir, RUN_INPUTS))).rejects.toThrow();
  });

  it('is a refusal, never a rejection, for a run that cannot be resumed', async () => {
    const { dir, runId } = await failedRun();
    const control = await controlFor(dir, held().starter);
    for (const id of ['0'.repeat(32), '../../etc', 'ABC']) {
      expect(await control.resumeOffer(id)).toMatchObject({
        available: false,
        refusal: { code: 'run_not_found' },
      });
    }
    await rename(join(dir, FILE), join(dir, 'moved.workflow.ai.yml'));
    expect(await control.resumeOffer(runId)).toMatchObject({
      available: false,
      refusal: { code: 'workflow_not_found' },
    });
  });
});

describe('resume through the run control (AC-31, AC-32)', () => {
  it('confirms what will run, then hands the confirmed bytes to a child with an argument array', async () => {
    const { dir, runId } = await failedRun();
    const fake = inProcess();
    const control = await controlFor(dir, fake.starter);
    const source = await readFile(join(dir, FILE), 'utf8');

    const asked = await refusalOf(control.resume(runId, { step: 'last' }));
    expect(asked.code).toBe('confirmation_required');
    const use = asked.detail?.use as { commands: readonly string[] };
    expect(use.commands).toHaveLength(1);
    expect(use.commands[0]).toMatch(/^last: /);
    const confirmedHash = String(asked.detail?.contentHash);

    const rerun = await refusalOf(control.resume(runId, { step: 'last', confirmedHash }));
    expect(rerun.code).toBe('rerun_acknowledgement_required');
    expect(rerun.detail?.stepId).toBe('last');
    expect(rerun.detail?.commands).toEqual([expect.stringContaining('process.exit'), 'touches: one.txt']);
    await expect(access(join(dir, RUN_INPUTS))).rejects.toThrow();
    expect(fake.launched).toHaveLength(0);

    await writeFile(join(dir, 'ok'), '');
    const { startId } = await control.resume(runId, {
      step: 'last',
      confirmedHash,
      rerunAcknowledged: true,
      confirmed: ['account:-:x', '--evil'],
    });
    const [child] = fake.launched;
    expect(child?.cwd).toBe(dir);
    expect(child?.args).toEqual([
      'resume',
      '--workdir',
      dir,
      '--task-id',
      startId,
      '--from=last',
      `--source-path=${FILE}`,
      '--yes',
      '--confirm',
      'account:-:x',
      '--',
      runId,
      `.indaba/run-inputs/${startId}.yml`,
    ]);
    expect(await child?.copy).toBe(source);
    expect(await child?.done, fake.output()).toBe(0);

    const runs = await new TraceReader(join(dir, '.indaba', 'traces')).listRuns();
    const later = runs.find((run) => run.runId !== runId);
    // Followed like a start (AC-31): each question starts a lookup of the traces, so ask until it has answered.
    await vi.waitFor(() => expect(control.startStatus(startId)).toMatchObject({ runId: later?.runId }));
    expect(later).toMatchObject({ status: 'completed', resumedFrom: runId });
    expect(runs.find((run) => run.runId === runId)?.resumedBy).toEqual([later?.runId]);
    // The new run names the file, not the copy, so it could be resumed again.
    const trace = await readFile(join(dir, '.indaba', 'traces', `${later?.runId}.events.jsonl`), 'utf8');
    expect(trace).toContain(`"indaba.workflow.source":"${FILE}"`);
    expect(trace).not.toContain('run-inputs');

    // A resume lists only part of the file, so a start of the whole file still asks.
    const listed = (await control.list()).workflows[0];
    expect((await refusalOf(control.start({ workflowId: listed?.id ?? '' }))).code).toBe(
      'confirmation_required',
    );
  });

  it('resumes a run that the page itself started, which recorded the file and not the copy', async () => {
    const dir = await makeGitRepo();
    await writeWorkflow(dir, FILE, workflow(dir));
    const fake = inProcess();
    const control = await controlFor(dir, fake.starter);
    const id = (await control.list()).workflows[0]?.id ?? '';
    const asked = await refusalOf(control.start({ workflowId: id }));
    await control.start({ workflowId: id, confirmedHash: String(asked.detail?.contentHash) });
    expect(await fake.launched[0]?.done, fake.output()).toBe(1);
    const [runId = ''] = await runIds(dir);
    expect(await control.resumeOffer(runId)).toMatchObject({ available: true });
  });

  it('checks the shape of the id and of the step before anything else', async () => {
    const { dir, runId } = await failedRun();
    const fake = held();
    const control = await controlFor(dir, fake.starter);
    expect((await refusalOf(control.resume('../x', { step: 'last' }))).code).toBe('run_not_found');
    for (const step of ['../last', 'la st', '', 'a/b', 'a.b', 'x'.repeat(257)]) {
      expect((await refusalOf(control.resume(runId, { step }))).code).toBe('bad_request');
    }
    expect((await refusalOf(control.resume('0'.repeat(32), { step: 'last' }))).code).toBe('run_not_found');
    expect(fake.runs).toHaveLength(0);
  });

  it('names the stopping step when the request names another', async () => {
    const { dir, runId } = await failedRun();
    const control = await controlFor(dir, held().starter);
    const refused = await refusalOf(control.resume(runId, { step: 'one' }));
    expect(refused).toMatchObject({ code: 'step_mismatch', detail: { stoppingStep: 'last' } });
  });

  it('says what changed when a reused step changed', async () => {
    const { dir, runId } = await failedRun();
    await writeFile(join(dir, FILE), workflow(dir).replace("appendFileSync('one.txt','2')", 'x'));
    const control = await controlFor(dir, held().starter);
    const refused = await refusalOf(control.resume(runId, { step: 'last' }));
    expect(refused.code).toBe('workflow_changed');
    expect(refused.detail?.changes).toEqual([expect.stringContaining('"two"')]);
  });

  it('lists the problems of a file that no longer parses, one line each', async () => {
    const { dir, runId } = await failedRun();
    await writeFile(join(dir, FILE), 'version: "1.0"\nsteps: []\n');
    const control = await controlFor(dir, held().starter);
    const refused = await refusalOf(control.resume(runId, { step: 'last' }));
    expect(refused.code).toBe('workflow_invalid');
    const problems = refused.detail?.problems as readonly string[];
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.every((problem) => !problem.includes('\n'))).toBe(true);
  });

  it('refuses a damaged landing without sending what it holds', async () => {
    const { dir, runId } = await failedRun();
    const folder = join(dir, '.indaba', 'runs', runId, 'landings');
    const [patch = ''] = (await readdir(folder)).filter((name) => name.startsWith('1-'));
    await writeFile(join(folder, patch), `damaged ${IN_A_LANDING}`);
    const control = await controlFor(dir, held().starter);
    const refused = await refusalOf(control.resume(runId, { step: 'last' }));
    expect(refused).toMatchObject({
      code: 'not_resumable',
      detail: { refusal: { code: 'landing_damaged' } },
    });
    const answered = JSON.stringify([refused.message, refused.detail, await control.resumeOffer(runId)]);
    expect(answered).not.toContain(IN_A_LANDING);
  });

  it('answers inputs_required for a run with a text input, and uses the recorded value of another', async () => {
    const withInputs = (type: string, extra: string) => (dir: string) =>
      workflow(dir).replace(
        'steps:',
        `inputs:\n  flavour:\n    type: ${type}\n    description: which\n${extra}steps:`,
      );
    const text = await failedRun(withInputs('text', ''), ['--input', 'flavour=plain']);
    const refused = await refusalOf(
      (await controlFor(text.dir, held().starter)).resume(text.runId, { step: 'last' }),
    );
    expect(refused.code).toBe('inputs_required');
    expect(JSON.stringify(refused.detail)).not.toContain('plain');

    const choice = await failedRun(withInputs('choice', '    choices: [red, blue]\n'), [
      '--input',
      'flavour=blue',
    ]);
    const control = await controlFor(choice.dir, held().starter);
    expect(await control.resumeOffer(choice.runId)).toMatchObject({ available: true });
    expect((await refusalOf(control.resume(choice.runId, { step: 'last' }))).code).toBe(
      'confirmation_required',
    );
  });

  it('asks for the full-access steps as a start does, and passes the flag only then', async () => {
    const { dir, runId } = await failedRun();
    // Added after the run, so the step is one that will run; no agent CLI is needed to assess it.
    await writeFile(
      join(dir, FILE),
      `${workflow(dir)}  - id: agent
    runner: claude-code
    depends_on: [last]
    goal: write it
    permissions: {level: full}
`,
    );
    const fake = held();
    const control = await controlFor(dir, fake.starter);
    const asked = await refusalOf(control.resume(runId, { step: 'last' }));
    expect(asked, JSON.stringify(asked.detail)).toMatchObject({ code: 'confirmation_required' });
    const confirmedHash = String(asked.detail?.contentHash);
    const refused = await refusalOf(
      control.resume(runId, { step: 'last', confirmedHash, rerunAcknowledged: true }),
    );
    expect(refused).toMatchObject({
      code: 'full_access_required',
      detail: { contentHash: confirmedHash, steps: [{ stepId: 'agent' }] },
    });
    await control.resume(runId, {
      step: 'last',
      confirmedHash,
      fullAccessConfirmedHash: confirmedHash,
      rerunAcknowledged: true,
    });
    expect(fake.runs[0]?.args).toContain('--allow-full-access=page');
    fake.runs[0]?.finish(0);
  });

  it('counts a resume against the limit of runs alive at once', async () => {
    const { dir, runId } = await failedRun();
    const fake = held();
    const control = await controlFor(dir, fake.starter, 1);
    const confirmedHash = await hashFor(control, runId);
    const request = { step: 'last', confirmedHash, rerunAcknowledged: true };
    await control.resume(runId, request);
    expect((await refusalOf(control.resume(runId, request))).code).toBe('too_many_runs');
    fake.runs[0]?.finish(0);
  });

  it('does not run two resumes of one run beside each other', async () => {
    const { dir, runId } = await failedRun();
    const fake = held();
    const control = await controlFor(dir, fake.starter);
    const confirmedHash = await hashFor(control, runId);
    const request = { step: 'last', confirmedHash, rerunAcknowledged: true };
    await control.resume(runId, request);
    expect((await refusalOf(control.resume(runId, request))).code).toBe('resume_in_progress');
    fake.runs[0]?.finish(0);
    await vi.waitFor(() => control.resume(runId, request));
    fake.runs[1]?.finish(0);
  });

  it('lists a step whose id looks like a credential, and hides the id only in what it answers', async () => {
    // Built from fragments, so the security audit does not read it as a secret.
    const id = ['gh', 'p_', 'a'.repeat(24)].join('');
    const { dir, runId } = await failedRun();
    await writeFile(
      join(dir, FILE),
      `${workflow(dir)}  - id: ${id}
    runner: shell
    depends_on: [last]
    commands: [node -e "0"]
`,
    );
    const control = await controlFor(dir, held().starter);
    const asked = await refusalOf(control.resume(runId, { step: 'last' }));
    const use = asked.detail?.use as { commands: readonly string[] };
    expect(use.commands).toHaveLength(2);
    // The use shows the file as it is, as for a start; the offer, which names ids from the records, is redacted.
    expect(JSON.stringify(await control.resumeOffer(runId))).not.toContain(id);
  });

  it('refuses a landing that is larger than a landing may be without loading it', async () => {
    const { dir, runId } = await failedRun();
    const folder = join(dir, '.indaba', 'runs', runId, 'landings');
    const [patch = ''] = (await readdir(folder)).filter((name) => name.startsWith('1-'));
    await truncate(join(folder, patch), MAX_LANDING_BYTES + 1);
    const control = await controlFor(dir, held().starter);
    expect(await control.resumeOffer(runId)).toMatchObject({
      available: false,
      refusal: { code: 'landing_damaged' },
    });
  });

  it('says start_failed and removes the copy when the child cannot be started', async () => {
    const { dir, runId } = await failedRun();
    const control = await controlFor(dir, () => {
      throw new Error('spawn EAGAIN');
    });
    const confirmedHash = await hashFor(control, runId);
    const refused = await refusalOf(
      control.resume(runId, { step: 'last', confirmedHash, rerunAcknowledged: true }),
    );
    expect(refused.code).toBe('start_failed');
    expect(await readdir(join(dir, RUN_INPUTS))).toEqual([]);
  });

  it('does not overwrite a file that already holds the copy’s name', async () => {
    const { dir, runId } = await failedRun();
    const fake = held();
    const control = await controlFor(dir, fake.starter);
    const confirmedHash = await hashFor(control, runId);
    // The sweep of old copies has run by now, so this file is one that appeared since.
    await mkdir(join(dir, RUN_INPUTS), { recursive: true });
    const taken = join(dir, RUN_INPUTS, `web-${'1'.padStart(24, '0')}.yml`);
    await writeFile(taken, 'someone else');
    const refused = await refusalOf(
      control.resume(runId, { step: 'last', confirmedHash, rerunAcknowledged: true }),
    );
    expect(refused.code).toBe('start_failed');
    expect(await readFile(taken, 'utf8')).toBe('someone else');
    expect(fake.runs).toHaveLength(0);
  });
});

describe('what a resume can execute', () => {
  it('includes what a retry runs again and the roles that own paths, leaving a finished side branch out', () => {
    const parsed = parseWorkflow(`version: "1.0"
name: m
roles:
  a: { runner: acp, agent: { command: [agent-a] } }
  b: { runner: acp, agent: { command: [agent-b] }, mcp: [files] }
  keeper: { runner: acp, agent: { command: [agent-keeper] } }
owners:
  keeper: [secrets/**]
mcp_servers:
  files: { command: files-server }
  other: { command: other-server }
steps:
  - id: build
    role: b
    goal: build
  - id: docs
    role: a
    goal: docs
  - id: check
    runner: shell
    depends_on: [build]
    commands: [npm test]
    on_failure: { action: retry_step, target: build, max_retries: 1 }
  - id: deploy
    runner: shell
    depends_on: [build]
    commands: [npm run deploy]
`);
    const reduced = mayRun(parsed, ['check']);
    // `deploy` is reused and not on the way from `build` to `check`, so a retry keeps it (specs/resume-safety).
    expect(reduced.steps.map((step) => step.id)).toEqual(['build', 'check']);
    expect(Object.keys(reduced.roles)).toEqual(['b', 'keeper']);
    expect(Object.keys(reduced.mcpServers)).toEqual(['files']);
  });
});
