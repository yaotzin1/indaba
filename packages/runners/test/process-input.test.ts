import { describe, expect, it } from 'vitest';
import { NodeProcessSpawner, type ProcessSpec } from '../src/index.js';
import { nodeScript, TMP } from './support.js';

/** Standard input on a real child (specs/prompt-on-stdin). */
const READ_ALL =
  'let s = ""; process.stdin.setEncoding("utf8"); process.stdin.on("data", (c) => { s += c; }); ' +
  'process.stdin.on("end", () => { process.stdout.write(`${s.length}:${s.slice(0, 5)}:${s.slice(-5)}`); });';

function spec(code: string, extra: Partial<ProcessSpec>, out: string[]): ProcessSpec {
  return {
    command: nodeScript(code),
    cwd: TMP,
    env: {},
    inheritEnv: true,
    usePty: false,
    timeoutSeconds: 60,
    onData: (_stream, chunk) => out.push(chunk),
    ...extra,
  };
}

describe('a process given input (specs/prompt-on-stdin)', () => {
  it('hands the child the whole text on standard input, far past any command-line limit', async () => {
    const out: string[] = [];
    // 200,000 characters: about six times what Windows allows on one command line.
    const input = `start${'x'.repeat(199_990)}fini.`;
    const outcome = await new NodeProcessSpawner({ loadPty: async () => undefined }).run(
      spec(READ_ALL, { input }, out),
    );
    expect(outcome.exitCode).toBe(0);
    expect(out.join('')).toBe(`${input.length}:start:fini.`);
  });

  it('keeps the text exact, line breaks and other scripts included', async () => {
    const out: string[] = [];
    const input = 'line one\nzażółć 漢字\r\nend';
    const code =
      'let s = ""; process.stdin.setEncoding("utf8"); process.stdin.on("data", (c) => { s += c; }); ' +
      'process.stdin.on("end", () => process.stdout.write(JSON.stringify(s)));';
    await new NodeProcessSpawner({ loadPty: async () => undefined }).run(spec(code, { input }, out));
    expect(JSON.parse(out.join(''))).toBe(input);
  });

  it('runs on pipes, never a pseudo-terminal, even when one is allowed', async () => {
    let loaded = false;
    const spawner = new NodeProcessSpawner({
      loadPty: async () => {
        loaded = true;
        return undefined;
      },
    });
    const outcome = await spawner.run(spec(READ_ALL, { input: 'hi', usePty: true }, []));
    expect(loaded).toBe(false);
    expect(outcome.mode).toBe('piped');
  });

  it('is not a failure when the child exits without reading it', async () => {
    const out: string[] = [];
    const outcome = await new NodeProcessSpawner({ loadPty: async () => undefined }).run(
      spec('process.stdout.write("done")', { input: 'y'.repeat(1_000_000) }, out),
    );
    expect(outcome.exitCode).toBe(0);
    expect(out.join('')).toBe('done');
  });
});
