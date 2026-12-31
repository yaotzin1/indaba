import { access, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { main } from '../src/index.js';
import { captureIo, makeGitRepo, writeWorkflow } from './support.js';

/** Three isolated shell steps; the third fails until the file `ok` exists in the project (read by absolute path). */
const workflow = (project: string, last = 'last'): string => `
version: "1.0"
name: resume-demo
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
  - id: ${last}
    runner: shell
    isolation: git_worktree
    depends_on: [two]
    commands:
      - node -e "const fs=require('fs');if(fs.readFileSync('one.txt','utf8')!=='12')process.exit(2);process.exit(fs.existsSync('${project.replaceAll('\\', '/')}/ok')?0:1)"
`;

const traces = async (dir: string): Promise<readonly string[]> =>
  (await readdir(join(dir, '.indaba', 'traces'))).filter((name) => /^[0-9a-f]+\.jsonl$/.test(name)).sort();

const invoke = async (dir: string, args: readonly string[]) => {
  const captured = captureIo(dir, { PATH: process.env.PATH });
  const code = await main(args, captured.io);
  return { code, out: captured.stdout(), err: captured.stderr() };
};

/** The reader merges the event stream and the ended spans, so a record is changed in both. */
async function editTrace(dir: string, runId: string, from: string, to: string): Promise<void> {
  let found = 0;
  for (const name of [`${runId}.jsonl`, `${runId}.events.jsonl`]) {
    const file = join(dir, '.indaba', 'traces', name);
    const text = await readFile(file, 'utf8');
    found += text.includes(from) ? 1 : 0;
    await writeFile(file, text.replaceAll(from, to));
  }
  expect(found).toBeGreaterThan(0);
}

async function failedRun(): Promise<{ readonly dir: string; readonly runId: string }> {
  const dir = await makeGitRepo();
  await writeWorkflow(dir, 'flow.yml', workflow(dir));
  const first = await invoke(dir, ['run', 'flow.yml']);
  expect(first.code, first.out + first.err).toBe(1);
  expect(await readdir(join(dir, '.indaba')).catch(() => []), first.out + first.err).toContain('traces');
  const [name] = await traces(dir);
  return { dir, runId: (name ?? '').replace('.jsonl', '') };
}

describe('indaba resume', () => {
  it('runs only the step that stopped the run, on the files the earlier steps made', async () => {
    const { dir, runId } = await failedRun();
    const before = await readFile(join(dir, '.indaba', 'traces', `${runId}.jsonl`), 'utf8');

    const check = await invoke(dir, ['resume', runId, '--check', '--yes']);
    expect(check.err).toBe('');
    expect(check.code).toBe(0);
    expect(check.out).toContain('Reused, not run again: one, two');
    expect(await traces(dir)).toHaveLength(1);

    await writeFile(join(dir, 'ok'), '');
    const resumed = await invoke(dir, ['resume', runId, '--yes']);
    expect(resumed.err).toBe('');
    expect(resumed.code).toBe(0);
    expect(await traces(dir)).toHaveLength(2);
    expect(await readFile(join(dir, '.indaba', 'traces', `${runId}.jsonl`), 'utf8')).toBe(before);
    await expect(access(join(dir, 'one.txt'))).rejects.toThrow();
  });

  it('asks for --yes before shell commands run again when there is no terminal', async () => {
    const { dir, runId } = await failedRun();
    const result = await invoke(dir, ['resume', runId]);
    expect(result.code).toBe(2);
    expect(result.err).toContain('--yes');
    expect(await traces(dir)).toHaveLength(1);
  });

  it('can resume a run that was itself resumed and failed again', async () => {
    const { dir, runId } = await failedRun();
    expect((await invoke(dir, ['resume', runId, '--yes'])).code).toBe(1);
    const second = (await traces(dir)).map((name) => name.replace('.jsonl', '')).find((id) => id !== runId);
    await writeFile(join(dir, 'ok'), '');
    const third = await invoke(dir, ['resume', second ?? '', '--yes']);
    expect(third.err).toBe('');
    expect(third.code).toBe(0);
  });

  it('refuses a damaged landing and another step, and starts nothing', async () => {
    const { dir, runId } = await failedRun();
    const other = await invoke(dir, ['resume', runId, '--from', 'one', '--yes']);
    expect(other.code).toBe(1);
    expect(other.err).toContain('cannot be resumed');

    const folder = join(dir, '.indaba', 'runs', runId, 'landings');
    const names = await readdir(folder).catch(() => [] as string[]);
    const patch = names.find((name) => name.endsWith('.patch'));
    expect(patch, `landings in ${folder}: ${names.join(',')}`).toBeDefined();
    await writeFile(join(folder, patch ?? ''), 'damaged');
    const damaged = await invoke(dir, ['resume', runId, '--yes']);
    expect(damaged.code).toBe(1);
    expect(damaged.err).toContain('cannot be resumed');
    expect(await traces(dir)).toHaveLength(1);
  });

  it('accepts a change to the step that stopped and refuses a change to a reused one', async () => {
    const { dir, runId } = await failedRun();
    const file = join(dir, 'flow.yml');
    const original = await readFile(file, 'utf8');
    await writeFile(file, original.replace('process.exit(2)', 'process.exit(3)'));
    const fixed = await invoke(dir, ['resume', runId, '--check']);
    expect(fixed.code, fixed.err).toBe(0);
    expect(fixed.out).toContain('Changed since the run: last');
    await writeFile(file, original.replace("'one.txt','2'", "'one.txt','3'"));
    const reused = await invoke(dir, ['resume', runId, '--yes']);
    expect(reused.code).toBe(1);
    expect(reused.err).toContain('workflow_changed');
    await writeFile(file, 'steps: [');
    expect((await invoke(dir, ['resume', runId, '--yes'])).err).toContain('workflow_invalid');
    await rm(file);
    expect((await invoke(dir, ['resume', runId, '--yes'])).err).toContain('workflow_not_found');
    expect(await traces(dir)).toHaveLength(1);
  });

  it('refuses records that were tampered with, before anything starts', async () => {
    const cases: readonly (readonly [string, (dir: string, runId: string) => Promise<void>])[] = [
      ['landing_missing', (dir, id) => rm(join(dir, '.indaba', 'runs', id), { recursive: true })],
      ['landing_damaged', (dir, id) => writeFile(join(dir, '.indaba', 'runs', id, 'landings.json'), '{}')],
      [
        'workflow_not_found',
        (dir, id) =>
          editTrace(dir, id, '"indaba.workflow.source":"flow.yml"', '"indaba.workflow.source":"../x"'),
      ],
      [
        'recorded_before_resume',
        (dir, id) => editTrace(dir, id, 'indaba.workflow.header_digest', 'indaba.workflow.other'),
      ],
    ];
    for (const [code, damage] of cases) {
      const { dir, runId } = await failedRun();
      await damage(dir, runId);
      const result = await invoke(dir, ['resume', runId, '--yes']);
      expect(result.err).toContain(`(${code})`);
      expect(result.code).toBe(1);
      expect(await traces(dir)).toHaveLength(1);
    }
  });

  it('stops a chain after five resumes', async () => {
    const { dir, runId } = await failedRun();
    const seen = new Set([runId]);
    let latest = runId;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const result = await invoke(dir, ['resume', latest, '--yes']);
      expect(result.code, result.err).toBe(1);
      latest =
        (await traces(dir)).map((name) => name.replace('.jsonl', '')).find((id) => !seen.has(id)) ?? '';
      seen.add(latest);
    }
    const sixth = await invoke(dir, ['resume', latest, '--yes']);
    expect(sixth.err).toContain('resume_depth_exceeded');
    expect(await traces(dir)).toHaveLength(6);
  }, 60_000);

  it('asks at a terminal before shell commands run again', async () => {
    const { dir, runId } = await failedRun();
    await writeFile(join(dir, 'ok'), '');
    for (const [answer, code] of [
      ['n', 2],
      ['y', 0],
    ] as const) {
      const captured = captureIo(dir, { PATH: process.env.PATH });
      const stdin = new PassThrough();
      const stdout = new PassThrough();
      stdout.on('data', () => stdin.write(`${answer}\n`));
      const result = await main(['resume', runId], { ...captured.io, terminal: { stdin, stdout } });
      expect(result, captured.stderr()).toBe(code);
    }
  });

  it('checks a frozen guard against the baseline of the original run, and fails closed without it', async () => {
    const dir = await makeGitRepo();
    await writeWorkflow(
      dir,
      'flow.yml',
      `
version: "1.0"
name: frozen-demo
agents: {}
steps:
  - id: edit
    runner: shell
    isolation: git_worktree
    commands:
      - node -e "require('fs').appendFileSync('src/app.txt','x')"
    guards:
      - type: frozen
        paths: ["src/**"]
`,
    );
    expect((await invoke(dir, ['run', 'flow.yml'])).code).toBe(1);
    const runId = ((await traces(dir))[0] ?? '').replace('.jsonl', '');
    const again = await invoke(dir, ['resume', runId, '--yes']);
    expect(again.code).toBe(1);
    expect(again.out).toContain('src/app.txt');
    await rm(join(dir, '.indaba', 'baselines'), { recursive: true });
    const missing = await invoke(dir, ['resume', runId, '--yes']);
    expect(missing.code).not.toBe(0);
    expect(missing.out + missing.err).toContain('baseline');
  });

  it('never records a text input, and asks for the same value again', async () => {
    const dir = await makeGitRepo();
    const planted = ['planted', 'value', '91ab'].join('-');
    await writeWorkflow(
      dir,
      'flow.yml',
      `
version: "1.0"
name: input-demo
agents: {}
inputs:
  note:
    type: text
    description: a note
steps:
  - id: stop
    runner: shell
    commands:
      - node -e "process.exit(1)"
`,
    );
    const first = await invoke(dir, ['run', 'flow.yml', '--input', `note=${planted}`]);
    expect(first.code, first.out + first.err).toBe(1);
    const all = await readdir(join(dir, '.indaba', 'traces'));
    const runId = (all.find((name) => /^[0-9a-f]+\.jsonl$/.test(name)) ?? '').replace('.jsonl', '');
    expect((await invoke(dir, ['resume', runId, '--yes'])).code).toBe(2);
    const other = await invoke(dir, ['resume', runId, '--yes', '--input', 'note=other']);
    expect(other.err).toContain('inputs_changed');
    expect((await invoke(dir, ['resume', runId, '--yes', '--input', `note=${planted}`])).code).toBe(1);
    for (const name of await readdir(join(dir, '.indaba', 'traces'))) {
      if (name.endsWith('.jsonl')) {
        expect(await readFile(join(dir, '.indaba', 'traces', name), 'utf8')).not.toContain(planted);
      }
    }
  });

  it('refuses a run that does not exist, a completed run and stray options', async () => {
    const { dir, runId } = await failedRun();
    expect((await invoke(dir, ['resume', 'f'.repeat(32)])).code).toBe(1);
    expect((await invoke(dir, ['resume', '../../etc'])).code).toBe(1);
    expect((await invoke(dir, ['resume'])).code).not.toBe(0);
    expect((await invoke(dir, ['run', 'flow.yml', '--from', 'one'])).code).not.toBe(0);
    await writeFile(join(dir, 'ok'), '');
    expect((await invoke(dir, ['resume', runId, '--yes'])).code).toBe(0);
    const done = (await traces(dir)).map((name) => name.replace('.jsonl', '')).find((id) => id !== runId);
    const again = await invoke(dir, ['resume', done ?? '', '--yes']);
    expect(again.code).toBe(1);
    expect(again.err).toContain('cannot be resumed');
  });
});
