import { access, mkdir, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Git } from '@indaba/engine';
import { describe, expect, it } from 'vitest';
import { main } from '../src/index.js';
import { captureIo, makeGitRepo, makeTempDir, writeWorkflow } from './support.js';

const slash = (path: string): string => path.replaceAll('\\', '/');

/** The first line of the `frozen` guard's failure. */
const ALTERED = 'Frozen files were altered';

/** Two isolated steps that each write, then one that fails until the file `ok` exists in the project. */
const workflow = (project: string): string => `
version: "1.0"
name: resume-gaps
agents: {}
steps:
  - id: one
    runner: shell
    isolation: git_worktree
    commands:
      - node -e "require('fs').writeFileSync('one.txt','1')"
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
    commands:
      - node -e "process.exit(require('fs').existsSync('${slash(project)}/ok')?0:1)"
`;

/** A step that is not isolated and changes a frozen file, unless `ok` exists; optionally behind a step that needs `ok`. */
const guarded = (paths: readonly string[], prep = false): string => {
  const first = prep
    ? `  - id: prep
    runner: shell
    commands:
      - node -e "process.exit(require('fs').existsSync('ok')?0:1)"
`
    : '';
  const after = prep ? '    depends_on: [prep]\n' : '';
  const guards = paths.map((path) => `      - type: frozen\n        paths: ["${path}"]\n`).join('');
  return `
version: "1.0"
name: guarded
agents: {}
steps:
${first}  - id: edit
    runner: shell
${after}    commands:
      - node -e "const fs=require('fs');if(!fs.existsSync('ok'))fs.appendFileSync('src/app.txt','x')"
    guards:
${guards}`;
};

const runIds = async (dir: string): Promise<readonly string[]> =>
  (await readdir(join(dir, '.indaba', 'traces')))
    .filter((name) => /^[0-9a-f]+\.jsonl$/.test(name))
    .map((name) => name.slice(0, -'.jsonl'.length));

const invoke = async (dir: string, args: readonly string[], env: Record<string, string> = {}) => {
  const captured = captureIo(dir, { PATH: process.env.PATH, ...env });
  const code = await main(args, captured.io);
  return { code, out: captured.stdout(), err: captured.stderr() };
};

/** Runs the command and says which run it made. */
const newRun = async (dir: string, args: readonly string[], env: Record<string, string> = {}) => {
  const before = new Set(await runIds(dir).catch(() => []));
  const result = await invoke(dir, args, env);
  const id = (await runIds(dir)).find((entry) => !before.has(entry)) ?? '';
  expect(id, result.out + result.err).not.toBe('');
  return { ...result, id };
};

async function startedRun(flow: (dir: string) => string, args: readonly string[] = []) {
  const dir = await makeGitRepo();
  await writeWorkflow(dir, 'flow.yml', flow(dir));
  const first = await newRun(dir, ['run', 'flow.yml', ...args]);
  return { dir, runId: first.id, first };
}

const failedRun = () => startedRun(workflow);

const runFolderOf = (dir: string, id: string): string => join(dir, '.indaba', 'runs', id);

async function commitEmpty(dir: string): Promise<void> {
  await new Git().run(
    [
      '-c',
      'user.name=Indaba Test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'moved',
    ],
    dir,
  );
}

async function filesUnder(dir: string): Promise<readonly string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const found = await Promise.all(
    entries.map(async (entry) => {
      const path = join(dir, entry.name);
      return entry.isDirectory() ? await filesUnder(path) : [path];
    }),
  );
  return found.flat();
}

describe('indaba resume: refusals name what is wrong', () => {
  it.each([
    [
      'a changed patch',
      'landing_damaged',
      'one',
      (file: string) => writeFile(file, 'damaged'),
      '1-one.patch',
    ],
    ['a deleted patch', 'landing_missing', 'two', (file: string) => rm(file), '2-two.patch'],
  ])('names the step of %s', async (_name, code, step, damage, patch) => {
    const { dir, runId } = await failedRun();
    await damage(join(runFolderOf(dir, runId), 'landings', patch));
    const result = await invoke(dir, ['resume', runId, '--yes']);
    expect(result.code).toBe(1);
    expect(result.err).toContain(`(${code})`);
    expect(result.err).toContain(`Step: "${step}".`);
    expect(await runIds(dir)).toHaveLength(1);
  });

  it('refuses a landing name that leaves the folder', async () => {
    const { dir, runId } = await failedRun();
    const index = join(runFolderOf(dir, runId), 'landings.json');
    const text = await readFile(index, 'utf8');
    await writeFile(index, text.replace('landings/1-one.patch', 'landings/../../1-one.patch'));
    const result = await invoke(dir, ['resume', runId, '--yes']);
    expect(result.code).toBe(1);
    expect(result.err).toContain('(landing_damaged)');
  });

  it('refuses a landings folder that is a link out of the project', async () => {
    const { dir, runId } = await failedRun();
    const outside = join(await makeTempDir(), 'landings');
    const folder = join(runFolderOf(dir, runId), 'landings');
    await rename(folder, outside);
    await symlink(outside, folder, 'junction');
    const result = await invoke(dir, ['resume', runId, '--yes']);
    expect(result.code).toBe(1);
    expect(result.err).toContain('(landing_damaged)');
    expect(await runIds(dir)).toHaveLength(1);
  });

  // A link to a file needs a privilege on Windows that a developer machine usually does not grant.
  const onLinkableFiles = it.skipIf(process.platform === 'win32');
  onLinkableFiles.each(['landings.json', 'landings/1-one.patch'])(
    'refuses %s when it is a link out of the project',
    async (name) => {
      const { dir, runId } = await failedRun();
      const outside = join(await makeTempDir(), 'moved');
      const file = join(runFolderOf(dir, runId), name);
      await rename(file, outside);
      await symlink(outside, file);
      const result = await invoke(dir, ['resume', runId, '--yes']);
      expect(result.code).toBe(1);
      expect(result.err).toContain('(landing_damaged)');
    },
  );

  it('writes no landing through a runs folder that leads out of the project', async () => {
    const dir = await makeGitRepo();
    const outside = await makeTempDir();
    await mkdir(join(dir, '.indaba'));
    await symlink(outside, join(dir, '.indaba', 'runs'), 'junction');
    await writeWorkflow(dir, 'flow.yml', workflow(dir));
    const first = await newRun(dir, ['run', 'flow.yml']);
    expect(first.code).toBe(1);
    expect(await readdir(outside)).toEqual([]);
    expect((await invoke(dir, ['resume', first.id, '--yes'])).code).toBe(1);
  });

  it('prints the problems of a workflow that is no longer valid, without control characters', async () => {
    const { dir, runId } = await failedRun();
    await writeFile(
      join(dir, 'flow.yml'),
      'version: "1.0"\nname: broken\nagents: {}\nsteps:\n  - id: last\n    runner: shell\n    depends_on: ["gone\\u001b[2J"]\n    commands: [x]\n',
    );
    const validated = await invoke(dir, ['validate', 'flow.yml']);
    expect(validated.code).toBe(1);
    const result = await invoke(dir, ['resume', runId, '--yes']);
    expect(result.code).toBe(1);
    expect(result.err).toContain('(workflow_invalid)');
    expect(result.err).toContain('gone');
    expect(result.err).not.toContain('\u001b');
  });

  it('names the part of the workflow that changed', async () => {
    const { dir, runId } = await failedRun();
    const file = join(dir, 'flow.yml');
    const original = await readFile(file, 'utf8');
    await writeFile(file, original.replace('name: resume-gaps', 'name: renamed'));
    const header = await invoke(dir, ['resume', runId, '--yes']);
    expect(header.err).toContain('(workflow_changed)');
    expect(header.err).toContain('the header');
    await writeFile(file, original.replace("'one.txt','2'", "'one.txt','3'"));
    const step = await invoke(dir, ['resume', runId, '--yes']);
    expect(step.err).toContain('step "two"');
  });

  it('gives the code for an id that is a path and for a run that completed', async () => {
    const { dir, runId } = await failedRun();
    const path = await invoke(dir, ['resume', '../../etc', '--yes']);
    expect(path.code).toBe(1);
    expect(path.err).toContain('(run_not_found)');
    await writeFile(join(dir, 'ok'), '');
    const done = await newRun(dir, ['resume', runId, '--yes']);
    expect(done.code, done.out + done.err).toBe(0);
    const again = await invoke(dir, ['resume', done.id, '--yes']);
    expect(again.code).toBe(1);
    expect(again.err).toContain('(run_completed)');
  });
});

/** One step that escalates until the file `ok` exists in the project. */
const escalating = (project: string): string => `
version: "1.0"
name: escalates
agents: {}
steps:
  - id: stop
    runner: shell
    commands:
      - node -e "process.exit(require('fs').existsSync('${slash(project)}/ok')?0:1)"
    on_failure: {action: escalate}
`;

/** Two independent steps that both fail; the first declared one is not the first by name. */
const twoFailing = `
version: "1.0"
name: two-fail
agents: {}
steps:
  - id: zed
    runner: shell
    isolation: git_worktree
    commands:
      - node -e "process.exit(1)"
  - id: abc
    runner: shell
    isolation: git_worktree
    commands:
      - node -e "process.exit(1)"
`;

/** A failing step behind inputs that are not text. */
const typedInputs = `
version: "1.0"
name: recorded-inputs
agents: {}
inputs:
  tone:
    type: choice
    choices: [formal, short]
    default: formal
    description: the tone
  count:
    type: number
    description: how many
steps:
  - id: stop
    runner: shell
    commands:
      - node -e "process.exit(1)"
`;

describe('indaba resume: which runs and steps', () => {
  it('resumes a run that escalated', async () => {
    const { dir, runId, first } = await startedRun(escalating);
    expect(first.code, first.out + first.err).toBe(2);
    await writeFile(join(dir, 'ok'), '');
    const resumed = await invoke(dir, ['resume', runId, '--yes']);
    expect(resumed.code, resumed.out + resumed.err).toBe(0);
  });

  it('stops at the first declared of two failed steps and accepts --from only for it', async () => {
    const { dir, runId, first } = await startedRun(() => twoFailing, ['--parallel', '2']);
    expect(first.out).toMatch(/zed\s+\S+ -> FAILED/);
    expect(first.out).toMatch(/abc\s+\S+ -> FAILED/);
    const other = await invoke(dir, ['resume', runId, '--from', 'abc', '--yes']);
    expect(other.code).toBe(1);
    expect(other.err).toContain('(step_mismatch)');
    expect(other.err).toContain('"zed"');
    const named = await invoke(dir, ['resume', runId, '--from', 'zed', '--check']);
    expect(named.code, named.err).toBe(0);
    expect(named.out).toContain('from step "zed"');
  });

  it('uses the recorded value of an input that is not text when it is not given again', async () => {
    const given = ['--input', 'tone=short', '--input', 'count=3'];
    const { dir, runId } = await startedRun(() => typedInputs, given);
    const resumed = await newRun(dir, ['resume', runId, '--yes']);
    expect(resumed.err).toBe('');
    expect(resumed.code).toBe(1);
  });

  it('says how many commits the project has moved', async () => {
    const { dir, runId } = await failedRun();
    await commitEmpty(dir);
    await commitEmpty(dir);
    const check = await invoke(dir, ['resume', runId, '--check']);
    expect(check.code, check.err).toBe(0);
    expect(check.out).toContain('2 commit(s) ahead');
  });

  it('resumes a resumed run after the folder of the first run is deleted', async () => {
    const { dir, runId } = await failedRun();
    const second = await newRun(dir, ['resume', runId, '--yes']);
    expect(second.code).toBe(1);
    await rm(runFolderOf(dir, runId), { recursive: true });
    await writeFile(join(dir, 'ok'), '');
    const third = await invoke(dir, ['resume', second.id, '--yes']);
    expect(third.err).toBe('');
    expect(third.code, third.out).toBe(0);
  });
});

describe('indaba resume: guard baselines', () => {
  const baselineOf = async (dir: string): Promise<string> => {
    const tasks = await readdir(join(dir, '.indaba', 'baselines'));
    expect(tasks).toHaveLength(1);
    return join(dir, '.indaba', 'baselines', tasks[0] ?? '', 'edit.json');
  };

  it('judges a tree that is still changed against the files from before the first attempt', async () => {
    const { dir, runId } = await startedRun(() => guarded(['src/**']));
    await writeFile(join(dir, 'ok'), '');
    const resumed = await invoke(dir, ['resume', runId, '--yes']);
    expect(resumed.code).toBe(1);
    // The plan prints the step's command, which names the file, so the guard is recognised by its own words.
    expect(resumed.out).toContain(ALTERED);
  });

  it('fails closed on a corrupt baseline of the original run', async () => {
    const { dir, runId } = await startedRun(() => guarded(['src/**']));
    await writeFile(await baselineOf(dir), 'not json');
    await writeFile(join(dir, 'ok'), '');
    expect((await invoke(dir, ['resume', runId, '--yes'])).err).toContain('records_unverified');
    const resumed = await invoke(dir, ['resume', runId, '--yes', '--trust-records']);
    expect(resumed.code).toBe(1);
    expect(resumed.out).toContain('corrupt');
  });

  it('matches a baseline to its guard after a reorder, and takes a new one for an edited guard', async () => {
    const { dir, runId } = await startedRun(() => guarded(['src/**', 'docs/**']));
    await writeFile(join(dir, 'ok'), '');
    await writeWorkflow(dir, 'flow.yml', guarded(['docs/**', 'src/**']));
    const reordered = await invoke(dir, ['resume', runId, '--yes']);
    expect(reordered.code).toBe(1);
    expect(reordered.out).toContain(ALTERED);
    await writeWorkflow(dir, 'flow.yml', guarded(['src/*.txt', 'docs/**']));
    const edited = await invoke(dir, ['resume', runId, '--yes']);
    expect(edited.code, edited.out + edited.err).toBe(0);
  });

  it('keeps the first baseline of a step through a resume in which it never started', async () => {
    const { dir, runId } = await startedRun(() => guarded(['src/**']));
    await writeWorkflow(dir, 'flow.yml', guarded(['src/**'], true));
    const second = await newRun(dir, ['resume', runId, '--yes']);
    expect(second.code).toBe(1);
    expect(second.out).not.toMatch(/edit\s+\S+ -> RUNNING/);
    await writeFile(join(dir, 'ok'), '');
    const third = await newRun(dir, ['resume', second.id, '--yes']);
    expect(third.code, third.out + third.err).toBe(1);
    expect(third.out).toContain(ALTERED);
    const fourth = await invoke(dir, ['resume', third.id, '--yes']);
    expect(fourth.code).toBe(1);
    expect(fourth.out).toContain(ALTERED);
  });
});

describe('indaba resume: what is recorded', () => {
  it('keeps planted secrets out of attributes, events, logs and the report', async () => {
    const dir = await makeGitRepo();
    // Assembled from fragments, so the workflow file holds none of the values themselves.
    const input = ['planted', 'input', 'c41f'].join('-');
    const content = ['planted', 'landing', '7c1e'].join('-');
    const output = ['planted', 'output', '5d2a'].join('-');
    const key = ['planted', 'key', '08bb'].join('-');
    await writeWorkflow(
      dir,
      'flow.yml',
      `
version: "1.0"
name: planted
agents: {}
inputs:
  note:
    type: text
    description: a note
steps:
  - id: write
    runner: shell
    isolation: git_worktree
    commands:
      - node -e "require('fs').writeFileSync('kept.txt',['planted','landing','7c1e'].join('-'));console.log(['planted','output','5d2a'].join('-'))"
  - id: stop
    runner: shell
    isolation: git_worktree
    depends_on: [write]
    commands:
      - node -e "process.exit(1)"
`,
    );
    const env = { OPENROUTER_API_KEY: key };
    const given = ['--input', `note=${input}`, '--log-level', 'debug'];
    const first = await newRun(dir, ['run', 'flow.yml', ...given], env);
    const resumed = await newRun(dir, ['resume', first.id, '--yes', ...given], env);
    expect(resumed.code).toBe(1);
    // The landing really holds the content, so its absence elsewhere means something.
    const patch = join(runFolderOf(dir, resumed.id), 'landings', '1-write.patch');
    expect(await readFile(patch, 'utf8')).toContain(content);
    const reported = await invoke(dir, ['report', resumed.id], env);
    expect(reported.code, reported.err).toBe(0);

    const report = await filesUnder(join(dir, '.indaba', 'reports'));
    expect(report.length).toBeGreaterThan(0);
    expect(report.filter((file) => file.endsWith('.patch'))).toEqual([]);
    const traces = await filesUnder(join(dir, '.indaba', 'traces'));
    const logs = await filesUnder(join(dir, '.indaba', 'logs'));
    for (const file of [...report, ...traces, ...logs]) {
      const text = await readFile(file, 'utf8');
      for (const secret of [input, content, key]) {
        expect(text, file).not.toContain(secret);
      }
      // A step's output is kept as output records and, at debug level, in the engine.output log, as for any run.
      const others = text
        .split('\n')
        .filter((line) => !line.includes('"type":"output"') && !line.includes('"component":"engine.output"'));
      expect(others.join('\n'), file).not.toContain(output);
    }
  });

  it('leaves a run that is never resumed as it was', async () => {
    const { dir, runId, first } = await failedRun();
    expect(first.code).toBe(1);
    const traces = join(dir, '.indaba', 'traces');
    const text = await readFile(join(traces, `${runId}.events.jsonl`), 'utf8');
    const statuses = text
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as { type: string; step_id?: string; from?: string; to?: string })
      .filter((record) => record.type === 'step_status')
      .map((record) => `${record.step_id} ${record.from} ${record.to}`);
    expect(statuses).toEqual([
      'one PENDING RUNNING',
      'one RUNNING VALIDATING',
      'one VALIDATING COMPLETED',
      'two PENDING RUNNING',
      'two RUNNING VALIDATING',
      'two VALIDATING COMPLETED',
      'last PENDING RUNNING',
      'last RUNNING FAILED',
    ]);
    expect(text).not.toContain('indaba.run.resume');
    await access(join(runFolderOf(dir, runId), 'landings.json'));
  });
});
