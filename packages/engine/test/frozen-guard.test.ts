import { mkdir, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { GuardType } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { FrozenGuard, GuardRegistry } from '../src/index.js';
import { makeTempDir } from './support.js';

describe('FrozenGuard', () => {
  it('fails closed when check() is called without a pre-step baseline', async () => {
    const dir = await makeTempDir();
    const guard = new FrozenGuard();
    const verdict = await guard.check({ type: GuardType.Frozen, paths: ['tests/**'] }, dir);
    expect(verdict.passed).toBe(false);
    expect(verdict.message).toContain('Guard "frozen" requires a pre-step baseline.');
  });

  it('works without git, allowing new files while refusing edits, deletions and directory replacements', async () => {
    const dir = await makeTempDir();
    await mkdir(join(dir, 'tests', 'specs'), { recursive: true });
    await writeFile(join(dir, 'tests', 'specs', 'keep.test.ts'), 'expect(1).toBe(1);\n');
    await writeFile(join(dir, 'tests', 'specs', 'edit.test.ts'), 'expect(2).toBe(2);\n');
    await writeFile(join(dir, 'tests', 'specs', 'drop.test.ts'), 'expect(3).toBe(3);\n');
    await writeFile(join(dir, 'tests', 'specs', 'replace.test.ts'), 'expect(4).toBe(4);\n');

    const guard = new FrozenGuard();
    const def = { type: GuardType.Frozen, paths: ['tests/specs/**'] };
    const baseline = await guard.prepare(def, dir);

    // Adding a brand-new test file passes
    await writeFile(join(dir, 'tests', 'specs', 'added.test.ts'), 'expect(5).toBe(5);\n');
    const clean = await guard.checkWithBaseline(def, dir, baseline);
    expect(clean.passed).toBe(true);

    // Mutating, deleting, and replacing baseline entries all report exact violations
    await writeFile(join(dir, 'tests', 'specs', 'edit.test.ts'), 'expect(2).toBe(999);\n');
    await unlink(join(dir, 'tests', 'specs', 'drop.test.ts'));
    await unlink(join(dir, 'tests', 'specs', 'replace.test.ts'));
    await mkdir(join(dir, 'tests', 'specs', 'replace.test.ts'));

    const failed = await guard.checkWithBaseline(def, dir, baseline);
    expect(failed.passed).toBe(false);
    expect(failed.message).toContain('- tests/specs/drop.test.ts (deleted)');
    expect(failed.message).toContain('- tests/specs/edit.test.ts (modified)');
    expect(failed.message).toContain('- tests/specs/replace.test.ts (replaced)');

    // Waiving two of the three leaves only the unwaived violation
    const partial = await guard.checkWithBaseline(def, dir, baseline, {
      waivers: [
        { path: 'tests/specs/drop.test.ts', reason: 'removed obsolete feature' },
        { path: 'tests/specs/edit.test.ts', reason: 'updated signature' },
      ],
    });
    expect(partial.passed).toBe(false);
    expect(partial.message).not.toContain('drop.test.ts');
    expect(partial.message).not.toContain('edit.test.ts');
    expect(partial.message).toContain('- tests/specs/replace.test.ts (replaced)');
  });

  it('ignores .git and .indaba directories even under broad globs', async () => {
    const dir = await makeTempDir();
    await mkdir(join(dir, '.indaba', 'traces'), { recursive: true });
    await mkdir(join(dir, '.git'), { recursive: true });
    await writeFile(join(dir, '.indaba', 'traces', 'run.jsonl'), '1\n');
    await writeFile(join(dir, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    await writeFile(join(dir, 'locked.txt'), 'v1\n');

    const guard = new FrozenGuard();
    const def = { type: GuardType.Frozen, paths: ['**'] };
    const baseline = await guard.prepare(def, dir);
    expect(Object.keys(baseline.entries)).toEqual(['locked.txt']);

    await writeFile(join(dir, '.indaba', 'traces', 'run.jsonl'), '2\n');
    const verdict = await guard.checkWithBaseline(def, dir, baseline);
    expect(verdict.passed).toBe(true);
  });

  it('fails closed on globs escaping the workspace, missing workspace, or escaping symlinks', async () => {
    const dir = await makeTempDir();
    const outside = await makeTempDir();
    await writeFile(join(outside, 'secret.txt'), 'top-secret');

    const guard = new FrozenGuard();
    await expect(guard.prepare({ type: GuardType.Frozen, paths: ['../outside/**'] }, dir)).rejects.toThrow(
      /escapes|invalid/i,
    );

    const missing = join(dir, 'does-not-exist');
    await expect(guard.prepare({ type: GuardType.Frozen, paths: ['**'] }, missing)).rejects.toThrow();

    // Symlink test when host OS allows creating file symlinks (skipped gracefully on Windows without Developer Mode)
    let linked = false;
    try {
      await symlink(join(outside, 'secret.txt'), join(dir, 'escape.txt'));
      linked = true;
    } catch {
      linked = false;
    }
    if (linked) {
      await expect(guard.prepare({ type: GuardType.Frozen, paths: ['**'] }, dir)).rejects.toThrow(/escapes/i);
      await rm(join(dir, 'escape.txt'), { force: true });
    }
  });

  it('integrates with GuardRegistry.withDefaults(), prepare() and check()', async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, 'a.test.ts'), 'ok\n');

    const registry = GuardRegistry.withDefaults();
    expect(registry.has('frozen')).toBe(true);

    const def = { type: GuardType.Frozen, paths: ['*.test.ts'] };
    const baseline = await registry.prepare(def, dir);
    expect(baseline).toBeDefined();

    const pass = await registry.check(def, dir, baseline === undefined ? undefined : { baseline });
    expect(pass.passed).toBe(true);

    await writeFile(join(dir, 'a.test.ts'), 'tampered\n');
    const fail = await registry.check(def, dir, baseline === undefined ? undefined : { baseline });
    expect(fail.passed).toBe(false);
  });
});
