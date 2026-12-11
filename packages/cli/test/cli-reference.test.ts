import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { main } from '../src/index.js';
import { captureIo, makeTempDir } from './support.js';

// docs/cli.md lists every command and option. The help text is the source, so a command or an option added to the
// help without a line on that page fails here (rule cli-reference-current).
const root = fileURLToPath(new URL('../../..', import.meta.url));
const page = readFileSync(join(root, 'docs', 'cli.md'), 'utf8');

async function help(args: string[]): Promise<string> {
  const captured = captureIo(await makeTempDir(), {});
  const code = await main(args, captured.io);
  expect(code).toBe(0);
  return captured.stdout();
}

/** The section of the page that starts at "## <name>" and ends at the next "## ". */
function section(name: string): string {
  const start = page.indexOf(`\n## ${name}\n`);
  if (start === -1) return '';
  const next = page.indexOf('\n## ', start + 1);
  return page.slice(start, next === -1 ? undefined : next);
}

function options(text: string): string[] {
  return [...new Set([...text.matchAll(/(?<![\w-])--[a-z][a-z-]*/g)].map((match) => match[0]))];
}

describe('docs/cli.md', () => {
  it('has a section for every command in the help, and each lists every option the command prints', async () => {
    const overview = await help(['--help']);
    const commands = [...overview.matchAll(/^ {2}([a-z]+)(?: |$)/gm)].map((match) => match[1] ?? '');
    const names = commands.filter((name) => name !== 'h');
    // what every command accepts is in the overview, and the page's common table lists it once
    const common = new Set(options(overview));
    expect(names.length).toBeGreaterThan(5);

    const missing: string[] = [];
    for (const name of names) {
      const body = section(name);
      if (body === '') {
        missing.push(`${name}: no section`);
        continue;
      }
      const text = await help([name, '--help']);
      const own = text.split('\nLogging (every command')[0] ?? text;
      for (const option of options(own).filter((candidate) => !common.has(candidate))) {
        if (!body.includes(option)) missing.push(`${name}: ${option}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('lists the options every command accepts', async () => {
    const overview = await help(['--help']);
    for (const option of options(overview)) expect(page).toContain(option);
  });
});
