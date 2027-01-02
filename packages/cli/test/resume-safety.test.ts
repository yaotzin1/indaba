import { access, cp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Git } from '@indaba/engine';
import { describe, expect, it } from 'vitest';
import { main } from '../src/index.js';
import { SEAL_KEY_FILE, userSealer } from '../src/seal-key.js';
import { captureIo, makeGitRepo, makeTempDir, writeWorkflow } from './support.js';

/** specs/resume-safety: what a retry runs again, and whether the records of a run can be trusted. */

const at = (project: string, name: string): string => `${project.replaceAll('\\', '/')}/${name}`;
const count = (project: string, name: string): string =>
  `node -e "require('fs').appendFileSync('${at(project, name)}','x')"`;

/** `deploy` depends on `build`, as `test` does, and has no part in a failure of `test`. */
const branching = (project: string): string => `version: "1.0"
name: safety
steps:
  - id: build
    runner: shell
    isolation: git_worktree
    commands:
      - ${count(project, 'built')}
      - node -e "require('fs').writeFileSync('made.txt','1')"
  - id: deploy
    runner: shell
    depends_on: [build]
    commands:
      - ${count(project, 'deployed')}
  - id: test
    runner: shell
    isolation: git_worktree
    depends_on: [deploy]
    commands:
      - node -e "process.exit(require('fs').existsSync('${at(project, 'ok')}')?0:1)"
`;
const sideBranch = (project: string): string =>
  `${branching(project).replace('depends_on: [deploy]', 'depends_on: [build]')}    on_failure: { action: retry_step, target: build, max_retries: 1 }
`;

const invoke = async (dir: string, args: readonly string[]) => {
  const captured = captureIo(dir, { PATH: process.env.PATH });
  const code = await main(args, captured.io);
  return { code, out: captured.stdout(), err: captured.stderr() };
};

const runs = async (dir: string): Promise<readonly string[]> =>
  (await readdir(join(dir, '.indaba', 'traces'))).flatMap(
    (name) => /^([0-9a-f]+)\.events\.jsonl$/.exec(name)?.slice(1) ?? [],
  );

async function failedRun(text: (dir: string) => string) {
  const dir = await makeGitRepo();
  await writeWorkflow(dir, 'flow.yml', text(dir));
  const first = await invoke(dir, ['run', 'flow.yml']);
  // 1 for a failed run, 2 for one that escalated after its retries.
  expect([1, 2], first.out + first.err).toContain(first.code);
  const [runId = ''] = await runs(dir);
  return { dir, runId, out: first.out };
}

const times = async (dir: string, name: string): Promise<number> =>
  (await readFile(join(dir, name), 'utf8')).length;

describe('a retry (AC-01 to AC-04)', () => {
  it('runs the path to the failed step again, keeps a side branch, and says why', async () => {
    const { dir, runId, out } = await failedRun(sideBranch);
    expect(await times(dir, 'built')).toBe(2);
    expect(await times(dir, 'deployed')).toBe(1);
    expect(out).toContain('retry of test: it failed and sends the work back to build');

    const check = await invoke(dir, ['resume', runId, '--check', '--yes']);
    expect(check.err).toBe('');
    expect(check.out).toContain(
      'If "test" fails, it sends the work back to "build", which runs these reused steps again: build',
    );
    expect(check.out).toContain('Restores the changes of the run to: made.txt');
    const events = await readFile(join(dir, '.indaba', 'traces', `${runId}.jsonl`), 'utf8');
    expect(events).toContain('indaba.step.kept');
  });

  it('keeps a side branch that ran beside the failing one', async () => {
    const dir = await makeGitRepo();
    // The failure waits for the side branch to finish; one still running then is stopped and run again.
    const late = sideBranch(dir).replace(
      'node -e "process.exit(',
      'node -e "setTimeout(()=>{},3000)"\n      - node -e "process.exit(',
    );
    await writeWorkflow(dir, 'flow.yml', late);
    await invoke(dir, ['run', 'flow.yml', '--parallel', '2']);
    expect(await times(dir, 'built')).toBe(2);
    expect(await times(dir, 'deployed')).toBe(1);
  });

  it('still runs a step between the target and the failed step again', async () => {
    const chain = (dir: string): string =>
      `${branching(dir)}    on_failure: { action: retry_step, target: build, max_retries: 1 }\n`;
    const { dir } = await failedRun(chain);
    expect(await times(dir, 'deployed')).toBe(2);
  });
});

describe('the seal of a run (AC-05 to AC-07)', () => {
  const patchOf = async (dir: string, runId: string): Promise<string> => {
    const folder = join(dir, '.indaba', 'runs', runId, 'landings');
    const [name = ''] = await readdir(folder);
    return join(folder, name);
  };

  it('accepts the records it sealed, through a second resume too', async () => {
    const { dir, runId } = await failedRun(branching);
    await access(join(dir, '.indaba', 'runs', runId, 'seal.json'));
    expect((await invoke(dir, ['resume', runId, '--yes'])).code).toBe(1);
    const second = (await runs(dir)).find((id) => id !== runId) ?? '';
    await writeFile(join(dir, 'ok'), '');
    const third = await invoke(dir, ['resume', second, '--yes']);
    expect(third.err).toBe('');
    expect(third.code).toBe(0);
  });

  it('refuses a changed patch whose digest was changed with it, until the person says to trust it', async () => {
    const { dir, runId } = await failedRun(branching);
    const patch = await patchOf(dir, runId);
    const changed = (await readFile(patch, 'utf8')).replace('+1', '+2');
    await writeFile(patch, changed);
    const indexFile = join(dir, '.indaba', 'runs', runId, 'landings.json');
    const index = JSON.parse(await readFile(indexFile, 'utf8')) as { landings: { sha256: string }[] };
    const { createHash } = await import('node:crypto');
    const [first] = index.landings;
    if (first !== undefined) {
      first.sha256 = createHash('sha256').update(changed).digest('hex');
    }
    await writeFile(indexFile, JSON.stringify(index));

    const refused = await invoke(dir, ['resume', runId, '--yes']);
    expect(refused.err).toContain('records_unverified');
    expect(await runs(dir)).toHaveLength(1);
    await writeFile(join(dir, 'ok'), '');
    const trusted = await invoke(dir, ['resume', runId, '--yes', '--trust-records']);
    expect(trusted.code, trusted.err).toBe(0);
    expect(trusted.err).toContain('not verified');
  });

  it('does not seal a patch that a later step of the same run changed', async () => {
    const tamper = (dir: string): string =>
      branching(dir).replace(
        `- node -e "process.exit(require('fs').existsSync`,
        `- node -e "const fs=require('fs'),d='${at(dir, '.indaba/runs')}';for(const r of fs.readdirSync(d))for(const f of fs.readdirSync(d+'/'+r+'/landings'))fs.appendFileSync(d+'/'+r+'/landings/'+f,' ')"
      - node -e "process.exit(require('fs').existsSync`,
      );
    const { dir, runId } = await failedRun(tamper);
    const refused = await invoke(dir, ['resume', runId, '--yes']);
    expect(refused.code).toBe(1);
    expect(refused.err).toMatch(/records_unverified|landing_damaged/);
  });

  const recordFiles = (dir: string, runId: string) => ({
    events: join(dir, '.indaba', 'traces', `${runId}.events.jsonl`),
    index: join(dir, '.indaba', 'runs', runId, 'landings.json'),
  });

  it('does not let a partial record of the changes be edited into a whole one', async () => {
    const big = (dir: string): string =>
      branching(dir).replace(
        "require('fs').writeFileSync('made.txt','1')",
        "require('fs').writeFileSync('made.txt',require('crypto').randomBytes(34*1024*1024))",
      );
    const { dir, runId } = await failedRun(big);
    const { events, index } = recordFiles(dir, runId);
    expect((await invoke(dir, ['resume', runId, '--check'])).err).toContain('landing_too_large');

    const flag = '"indaba.run.landings_complete":';
    await writeFile(events, (await readFile(events, 'utf8')).replaceAll(`${flag}false`, `${flag}true`));
    const edited = JSON.parse(await readFile(index, 'utf8')) as Record<string, unknown>;
    delete edited.incomplete;
    await writeFile(index, JSON.stringify(edited));
    expect((await invoke(dir, ['resume', runId, '--yes'])).err).toContain('records_unverified');
  }, 60_000);

  it('does not match in a copy of the project', async () => {
    const { dir, runId } = await failedRun(branching);
    const copy = `${await makeTempDir()}/copy`;
    await cp(dir, copy, { recursive: true });
    expect((await invoke(copy, ['resume', runId, '--yes'])).err).toContain('records_unverified');
  });

  it('refuses a guard baseline that was rewritten while the resumed run was going', async () => {
    const guarded = (dir: string): string => {
      const script = (name: string, body: string): string => `node ${at(dir, name)}.cjs ${body}`.trim();
      return `version: "1.0"
name: guarded
steps:
  - id: a
    runner: shell
    commands:
      - node -e "process.exit(0)"
    guards:
      - { type: frozen, paths: ["spec.txt"] }
  - id: c
    runner: shell
    depends_on: [a]
    on_failure: { action: retry_step, target: a, max_retries: 1 }
    commands:
      - ${script('tamper', '')}
`;
    };
    const dir = await makeGitRepo();
    await writeFile(join(dir, 'spec.txt'), 'agreed');
    // Fails every time; once told to, it first changes the frozen file and the saved baseline that protects it.
    await writeFile(
      join(dir, 'tamper.cjs'),
      `const fs = require('fs'), crypto = require('crypto');
if (fs.existsSync('go')) {
  const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');
  fs.writeFileSync('spec.txt', 'rewritten');
  for (const task of fs.readdirSync('.indaba/baselines')) {
    const file = '.indaba/baselines/' + task + '/a.json';
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split(hash('agreed')).join(hash('rewritten')));
  }
}
process.exit(1);
`,
    );
    await writeWorkflow(dir, 'flow.yml', guarded(dir));
    expect((await invoke(dir, ['run', 'flow.yml'])).code).toBe(2);
    const [runId = ''] = await runs(dir);
    await writeFile(join(dir, 'go'), '');
    const resumed = await invoke(dir, ['resume', runId, '--yes']);
    expect(resumed.code).not.toBe(0);
    expect(resumed.out).toContain('changed after the records of the run were checked');
  });

  it('lists every file a change touches, whatever its name or the git settings', async () => {
    const odd = (dir: string): string =>
      branching(dir).replace(
        "require('fs').writeFileSync('made.txt','1')",
        "const fs=require('fs');fs.renameSync('old.txt','new.txt');fs.mkdirSync('x b');fs.writeFileSync('x b/caf\u00e9.txt','1')",
      );
    const dir = await makeGitRepo();
    await writeFile(join(dir, 'old.txt'), 'kept\n');
    const git = new Git();
    await git.run(['add', 'old.txt'], dir);
    await git.run(['commit', '-q', '-m', 'old'], dir);
    await git.run(['config', 'diff.noprefix', 'true'], dir);
    await writeWorkflow(dir, 'flow.yml', odd(dir));
    await invoke(dir, ['run', 'flow.yml']);
    const [runId = ''] = await runs(dir);
    const check = await invoke(dir, ['resume', runId, '--check', '--yes']);
    expect(check.err).toBe('');
    expect(check.out).toContain('Restores the changes of the run to: new.txt, old.txt, x b/café.txt');
  });

  it("names an output of a completed step that changed, and goes on only on the person's word", async () => {
    // Neither step is isolated or follows an isolated one, so the output lies in the project.
    const writing = (project: string): string => `version: "1.0"
name: writing
steps:
  - id: plan
    runner: shell
    commands:
      - node -e "require('fs').writeFileSync('plan.md','agreed')"
    outputs: [plan.md]
  - id: test
    runner: shell
    depends_on: [plan]
    commands:
      - node -e "process.exit(require('fs').existsSync('${at(project, 'ok')}')?0:1)"
`;
    const { dir, runId } = await failedRun(writing);
    await writeFile(join(dir, 'plan.md'), 'edited');
    const refused = await invoke(dir, ['resume', runId, '--yes']);
    expect(refused.err).toContain('Outputs of completed steps changed since the run ended: plan.md.');

    // Editing the recorded digest to match does not help: the seal covers the list.
    const sealFile = join(dir, '.indaba', 'runs', runId, 'seal.json');
    const sealed = await readFile(sealFile, 'utf8');
    const { createHash } = await import('node:crypto');
    const digest = (text: string): string => createHash('sha256').update(text).digest('hex');
    await writeFile(sealFile, sealed.replace(digest('agreed'), digest('edited')));
    expect((await invoke(dir, ['resume', runId, '--yes'])).err).toContain('carry no seal that matches');

    await writeFile(sealFile, sealed);
    await writeFile(join(dir, 'ok'), '');
    const trusted = await invoke(dir, ['resume', runId, '--yes', '--trust-records']);
    expect(trusted.code, trusted.err).toBe(0);
  });

  it('says that a run was already resumed', async () => {
    const { dir, runId } = await failedRun(branching);
    expect((await invoke(dir, ['resume', runId, '--check', '--yes'])).out).not.toContain('already resumed');
    await invoke(dir, ['resume', runId, '--yes']);
    const next = (await runs(dir)).find((id) => id !== runId) ?? '';
    const again = await invoke(dir, ['resume', runId, '--check', '--yes']);
    expect(again.out).toContain(`This run was already resumed as ${next};`);
  });

  it('refuses a run without a seal', async () => {
    const { dir, runId } = await failedRun(branching);
    await rm(join(dir, '.indaba', 'runs', runId, 'seal.json'));
    expect((await invoke(dir, ['resume', runId, '--yes'])).err).toContain('records_unverified');
  });
});

describe('the key (AC-06)', () => {
  it('is made once, outside the project, and matches only what it sealed', async () => {
    const [config, project] = [await makeTempDir(), await makeTempDir()];
    const first = await userSealer(config, project);
    const again = await userSealer(config, project);
    expect(again.matches('facts', first.seal('facts'))).toBe(true);
    expect(again.matches('other', first.seal('facts'))).toBe(false);
    expect(await readFile(join(config, SEAL_KEY_FILE), 'utf8')).toMatch(/^[0-9a-f]{64}\n$/);
    if (process.platform !== 'win32') {
      expect((await stat(join(config, SEAL_KEY_FILE))).mode & 0o077).toBe(0);
    }
  });

  it('says why when the key cannot verify anything', async () => {
    const [config, project] = [await makeTempDir(), await makeTempDir()];
    await userSealer(config, project);
    await writeFile(join(config, SEAL_KEY_FILE), '');
    const problems: string[] = [];
    await userSealer(config, project, (problem) => problems.push(problem));
    await userSealer(join(project, 'config'), project, (problem) => problems.push(problem));
    expect(problems[0]).toContain('Delete it');
    expect(problems[1]).toContain('inside the project');
  });

  it('verifies nothing when it would lie inside the project or is not a key', async () => {
    const project = await makeTempDir();
    const inside = await userSealer(join(project, 'config'), project);
    expect(inside.matches('facts', inside.seal('facts'))).toBe(false);

    const config = await makeTempDir();
    await userSealer(config, project);
    await writeFile(join(config, SEAL_KEY_FILE), 'short');
    const broken = await userSealer(config, project);
    expect(broken.matches('facts', broken.seal('facts'))).toBe(false);
  });
});
