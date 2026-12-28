import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../src/index.js';
import { captureIo, makeGitRepo } from './support.js';

/** Every `indaba quick` command that a first-time reader can copy is accepted as a dry run. */

const ROOT = resolve(import.meta.dirname, '../../..');
const PAGES = ['README.md', 'docs/getting-started.md', 'site/index.html'];

async function documentedCommands(page: string): Promise<string[][]> {
  const text = (await readFile(join(ROOT, page), 'utf8')).replace(/\\\r?\n\s*/g, '');
  return [...text.matchAll(/npx indaba@next quick ([^\n`<]+)/g)].map((match) =>
    [...(match[1] ?? '').matchAll(/"([^"]*)"|(\S+)/g)].map((word) => word[1] ?? word[2] ?? ''),
  );
}

describe('the documented quick commands', () => {
  it.each(PAGES)('%s shows only commands that pass --plan', async (page) => {
    const commands = await documentedCommands(page);
    expect(commands.length).toBeGreaterThan(0);
    const project = await makeGitRepo();
    await mkdir(join(project, 'src'), { recursive: true });
    await writeFile(join(project, 'plan.md'), '# Plan\n');
    for (const args of commands) {
      const captured = captureIo(project, {});
      const code = await main(
        ['quick', ...args, ...(args.includes('--plan') ? [] : ['--plan'])],
        captured.io,
      );
      expect({ args, code, error: captured.stderr() }).toMatchObject({ code: 0 });
    }
  });
});
