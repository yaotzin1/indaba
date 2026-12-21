import { readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isWorkflowName, newWorkflowText } from '@indaba/core';
import { parseWorkflow, WorkflowParser } from '@indaba/engine';
import { describe, expect, it } from 'vitest';
import { createWorkflowFinder } from '../src/run-control/finder.js';
import { MAX_WORKFLOW_BYTES } from '../src/run-control/scan.js';
import { createWorkflowStore } from '../src/run-control/source.js';
import { makeTempDir } from './support.js';

/** specs/assistant-goal-first, AC-02, AC-03 and AC-05: a new workflow becomes a file and writes over none. */

const PARTS = { parse: parseWorkflow, diagnose: (t: string) => new WorkflowParser().diagnose(t), pid: 7 };

async function project(roots?: readonly string[]) {
  const root = await makeTempDir();
  return { root, store: createWorkflowStore({ ...PARTS, roots: roots ?? [root] }) };
}

describe('the first draft', () => {
  it('is a valid workflow with the name asked for', () => {
    expect(new WorkflowParser().diagnose(newWorkflowText('my-flow'))).toEqual([]);
    expect(parseWorkflow(newWorkflowText('my-flow')).name).toBe('my-flow');
  });

  it('takes a name that is a file name on every system, and no other', () => {
    for (const good of ['a', 'My_flow-2', 'x'.repeat(64)]) expect(isWorkflowName(good)).toBe(true);
    for (const bad of ['', '-a', 'a b', 'a.b', '../a', 'a/b', 'x'.repeat(65), 'CON', 'nul', 'com1', 'LPT9']) {
      expect(isWorkflowName(bad)).toBe(false);
    }
  });
});

describe('creating a workflow', () => {
  it('writes the file in the first folder and answers the id it is listed under', async () => {
    const { root, store } = await project();
    const text = newWorkflowText('fresh');
    const made = await store.create?.({ name: 'fresh', text });
    expect(made?.workflow).toMatchObject({ name: 'fresh', path: 'fresh.workflow.ai.yml', valid: true });
    expect(made?.problems).toEqual([]);
    expect(await readFile(join(root, 'fresh.workflow.ai.yml'), 'utf8')).toBe(text);
    expect((await store.read(made?.workflow.id ?? '')).contentHash).toBe(made?.contentHash);
  });

  it('keeps a draft with problems and says them', async () => {
    const { store } = await project();
    const made = await store.create?.({ name: 'half', text: 'version: "1.0"\nname: half\nsteps: []\n' });
    expect(made?.workflow.valid).toBe(false);
    expect(made?.problems.length).toBeGreaterThan(0);
  });

  it('never writes over a file', async () => {
    const { root, store } = await project();
    await writeFile(join(root, 'kept.workflow.ai.yml'), 'mine');
    await expect(store.create?.({ name: 'kept', text: 'other' })).rejects.toMatchObject({ code: 'exists' });
    expect(await readFile(join(root, 'kept.workflow.ai.yml'), 'utf8')).toBe('mine');
  });

  it('refuses a bad name, a text over the limit, and no folder', async () => {
    const { store } = await project();
    await expect(store.create?.({ name: '../up', text: 'x' })).rejects.toMatchObject({ code: 'bad_name' });
    await expect(
      store.create?.({ name: 'big', text: 'x'.repeat(MAX_WORKFLOW_BYTES + 1) }),
    ).rejects.toMatchObject({ code: 'too_large' });
    const none = await project([]);
    await expect(none.store.create?.({ name: 'a', text: 'x' })).rejects.toMatchObject({ code: 'not_saved' });
  });

  it('says so when the folder cannot be written', async () => {
    const root = await makeTempDir();
    const gone = await project([join(root, 'missing')]);
    await expect(gone.store.create?.({ name: 'a', text: 'x' })).rejects.toMatchObject({ code: 'not_saved' });
  });

  it('looks again before it lists, so a scan of a moment ago does not hide the file', async () => {
    let scans = 0;
    const entries: never[] = [];
    const finder = createWorkflowFinder({
      registry: {
        roots: () => [],
        scan: async () => {
          scans += 1;
          return [];
        },
        list: async () => entries,
      } as unknown as Parameters<typeof createWorkflowFinder>[0]['registry'],
      clock: () => new Date(0),
    });
    await finder.list();
    await finder.refresh?.();
    expect(scans).toBe(2);
  });
});

describe('creating beside links and a list that fails', () => {
  it('writes through no link that leads nowhere', async () => {
    const { root, store } = await project();
    const outside = join(await makeTempDir(), 'outside.yml');
    try {
      await symlink(outside, join(root, 'linked.workflow.ai.yml'), 'file');
    } catch {
      return; // A machine that lets this user make no link has no such risk to test.
    }
    await expect(store.create?.({ name: 'linked', text: 'x' })).rejects.toMatchObject({ code: 'exists' });
    await expect(readFile(outside, 'utf8')).rejects.toThrow();
  });

  it('takes the file back when it cannot be listed, so the name stays free', async () => {
    const root = await makeTempDir();
    const store = createWorkflowStore({
      ...PARTS,
      roots: [root],
      finder: { list: async () => ({ found: [], truncated: true }), find: async () => undefined },
    });
    await expect(store.create?.({ name: 'gone', text: 'x' })).rejects.toMatchObject({ code: 'not_saved' });
    await expect(readFile(join(root, 'gone.workflow.ai.yml'), 'utf8')).rejects.toThrow();
  });
});
