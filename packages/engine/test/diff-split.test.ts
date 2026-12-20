import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { diffPaths, Git, PatchService, splitDiffByPaths } from '../src/index.js';

describe('splitDiffByPaths and diffPaths', () => {
  it('returns empty strings for an empty diff', () => {
    expect(diffPaths('')).toEqual([]);
    expect(splitDiffByPaths('', () => true)).toEqual({ matched: '', rest: '' });
  });

  it('splits a real git diff with add, modify, delete, rename, and spaced filenames into valid patches', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'indaba-diff-split-'));
    const git = new Git();
    try {
      await git.run(['init', '-q'], dir);
      await git.run(['config', 'user.name', 'test'], dir);
      await git.run(['config', 'user.email', 'test@example.com'], dir);

      await mkdir(join(dir, 'src', 'core'), { recursive: true });
      await mkdir(join(dir, 'src', 'plugins'), { recursive: true });
      await writeFile(join(dir, 'src', 'core', 'api.ts'), 'export const v = 1;\n');
      await writeFile(join(dir, 'src', 'core', 'old.ts'), 'export const old = true;\n');
      await writeFile(join(dir, 'src', 'plugins', 'sort.ts'), 'export const sort = 1;\n');
      await writeFile(join(dir, 'src', 'plugins', 'spaced file.ts'), 'export const s = 1;\n');
      await git.run(['add', '-A'], dir);
      await git.run(['commit', '-q', '-m', 'init'], dir);

      // Modify owned file, add new owned file, rename owned file out to plugins, modify plugin file + spaced file.
      await writeFile(join(dir, 'src', 'core', 'api.ts'), 'export const v = 2;\n');
      await writeFile(join(dir, 'src', 'core', 'hook.ts'), 'export const hook = () => {};\n');
      await rm(join(dir, 'src', 'core', 'old.ts'));
      await writeFile(join(dir, 'src', 'plugins', 'moved.ts'), 'export const old = true;\n');
      await writeFile(join(dir, 'src', 'plugins', 'sort.ts'), 'export const sort = 2;\n');
      await writeFile(join(dir, 'src', 'plugins', 'spaced file.ts'), 'export const s = 2;\n');
      await git.run(['add', '-A'], dir);

      const diff = await git.run(['diff', '--cached', '--binary', 'HEAD'], dir);
      const paths = diffPaths(diff);
      expect(paths).toContain('src/core/api.ts');
      expect(paths).toContain('src/core/hook.ts');
      expect(paths).toContain('src/core/old.ts');
      expect(paths).toContain('src/plugins/sort.ts');
      expect(paths).toContain('src/plugins/spaced file.ts');

      const { matched, rest } = splitDiffByPaths(diff, (p) => p.startsWith('src/core/'));
      expect(diffPaths(matched)).toContain('src/core/api.ts');
      expect(diffPaths(matched)).toContain('src/core/hook.ts');
      // Rename touching an owned path goes into matched so owned files cannot be smuggled out.
      expect(diffPaths(matched)).toContain('src/core/old.ts');
      expect(diffPaths(rest)).toEqual(['src/plugins/sort.ts', 'src/plugins/spaced file.ts']);

      // Reset to HEAD and verify both halves are independently valid git patches.
      await git.run(['reset', '--hard', '-q', 'HEAD'], dir);
      const patches = new PatchService(git);
      expect(await patches.canApply(matched, dir)).toBe(true);
      expect(await patches.canApply(rest, dir)).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
