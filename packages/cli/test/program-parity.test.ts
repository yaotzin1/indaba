import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import * as engine from '../../engine/src/workspace/program.js';
import * as runners from '../../runners/src/program.js';

// The engine and the runners may not import each other, so each holds the lookup. They must answer alike.
const base = mkdtempSync(join(tmpdir(), 'indaba-parity-'));
afterAll(() => rmSync(base, { recursive: true, force: true }));

function made(...parts: string[]): string {
  const dir = join(base, ...parts);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function tool(dir: string): string {
  writeFileSync(join(dir, process.platform === 'win32' ? 'tool.exe' : 'tool'), '', { mode: 0o755 });
  return dir;
}

const home = made('home');
const personal = tool(made('home', '.local', 'bin'));
const project = made('work', 'project');
made('work', 'project', '.git');
const inside = tool(made('work', 'project', 'node_modules', '.bin'));
const nested = made('work', 'project', 'vendor', 'library');
made('work', 'project', 'vendor', 'library', '.git');
const worktree = made('work', 'project', '.indaba', 'worktrees', 'task');
const installed = tool(made('opt', 'bin'));
const plain = made('work', 'plain');
const link = join(base, 'linked');
symlinkSync(project, link, 'junction');

describe('the two lookups', () => {
  const starts = [project, nested, worktree, plain, home, base, link];

  it.each(starts)('find the same project for %s', (start) => {
    expect(engine.projectFolder(start, home)).toBe(runners.projectFolder(start, home));
  });

  it.each(starts)('find the same program from %s', (start) => {
    for (const path of [[inside, installed], [join(link, 'node_modules', '.bin')], [personal], ['.', '']]) {
      const env = { PATH: path.join(delimiter) };
      const find = (lookup: typeof engine.resolveProgram) =>
        lookup('tool', env, {}, process.platform, start, home);

      expect(find(engine.resolveProgram)).toBe(find(runners.resolveProgram));
    }
  });
});
