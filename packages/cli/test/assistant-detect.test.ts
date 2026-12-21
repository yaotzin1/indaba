import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { detectAssistantModels, pathOutsideRoots } from '../src/run-control/detect-models.js';

/** specs/assistant-model-picker, AC-02 to AC-05: what is found on `PATH` and in the environment. */

const windows = process.platform === 'win32';
let base: string;
let tools: string;
let project: string;

const program = async (folder: string, name: string, script = false): Promise<void> => {
  await mkdir(folder, { recursive: true });
  const file = join(folder, windows ? `${name}${script ? '.cmd' : '.exe'}` : name);
  await writeFile(file, '');
  await chmod(file, 0o755);
};

const detect = (path: readonly string[], extra: Record<string, string> = {}) =>
  detectAssistantModels({
    env: { PATH: path.join(delimiter), ...extra },
    roots: [project],
    home: join(base, 'home'),
  });

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'indaba-detect-'));
  tools = join(base, 'tools');
  project = join(base, 'project');
  await mkdir(join(project, '.git'), { recursive: true });
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

describe('detectAssistantModels', () => {
  it('finds nothing with an empty PATH', () => {
    expect(detect([])).toEqual({ choices: [], unavailable: [] });
  });

  it('finds the programs of PATH and the services of the environment', async () => {
    await program(tools, 'claude');
    await program(tools, 'opencode');
    const { choices, unavailable } = detect([tools], {
      OPENROUTER_API_KEY: 'k',
      INDABA_OPENAI_COMPAT_LM_STUDIO_BASE_URL: 'http://localhost:1234/v1',
      INDABA_OPENAI_COMPAT_LM_STUDIO_MODEL: 'qwen',
    });
    expect(choices.map((c) => c.id)).toEqual([
      'found:claude',
      'found:openrouter',
      'found:endpoint:lm-studio',
    ]);
    expect(choices[2]?.model).toBe('qwen');
    expect(unavailable.map((u) => u.label)).toEqual(['opencode']);
    expect(JSON.stringify({ choices, unavailable })).not.toContain('"k"');
  });

  it('passes over a program inside a served root', async () => {
    await program(join(project, 'bin'), 'claude');
    expect(detect([join(project, 'bin')]).choices).toEqual([]);
  });

  it('starts the model with a PATH that holds no folder of a served project', () => {
    const inside = join(project, 'node_modules', '.bin');
    const env = pathOutsideRoots({
      env: { PATH: [inside, tools].join(delimiter) },
      roots: [project],
      home: join(base, 'home'),
    });
    expect(env.PATH).toBe(tools);
    expect(pathOutsideRoots({ env: {}, roots: [project] })).toEqual({});
  });

  it.runIf(windows)('says why a batch file is not offered', async () => {
    await program(tools, 'claude', true);
    const { choices, unavailable } = detect([tools]);
    expect(choices).toEqual([]);
    expect(unavailable[0]?.reason).toContain('.cmd');
  });
});
