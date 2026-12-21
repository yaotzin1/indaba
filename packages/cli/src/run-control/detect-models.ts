import { statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { ASSISTANT_PROGRAMS, type Detection, detectModels } from '@indaba/engine';
import { openAiCompatibleEndpointNames, resolveProgram, withoutProjectPath } from '@indaba/runners';

export interface DetectOptions {
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The served roots: a program that lies in one of them is not looked at (specs/assistant-model-picker, AC-03). */
  readonly roots: readonly string[];
  readonly platform?: NodeJS.Platform;
  readonly home?: string;
}

/** Looks on `PATH` and at the environment for the models the assistant can offer. Runs nothing and calls nothing. */
export function detectAssistantModels(options: DetectOptions): Detection {
  const { env, roots, platform = process.platform, home } = options;
  const found = (name: string): boolean =>
    roots.every((root) => resolveProgram(name, env, env, platform, root, home) !== undefined);
  const programs = ASSISTANT_PROGRAMS.filter(found);
  const scriptOnly =
    platform === 'win32'
      ? ASSISTANT_PROGRAMS.filter(
          (name) => !programs.includes(name) && (found(`${name}.cmd`) || found(`${name}.bat`)),
        )
      : [];
  const endpoints = openAiCompatibleEndpointNames(env).map((name) => {
    const model = env[`INDABA_OPENAI_COMPAT_${name.toUpperCase().replaceAll('-', '_')}_MODEL`];
    return { name, ...(model === undefined || model === '' ? {} : { model }) };
  });
  const key = env.OPENROUTER_API_KEY;
  return detectModels({ programs, scriptOnly, openRouterKey: key !== undefined && key !== '', endpoints });
}

/** The `PATH` the assistant's model is started with: without every folder of a served project (AC-03). */
export function pathOutsideRoots(options: DetectOptions): Readonly<Record<string, string>> {
  const { env, roots, platform = process.platform, home } = options;
  let narrowed: Record<string, string> = Object.fromEntries(
    Object.entries(env).flatMap(([key, value]) =>
      key.toUpperCase() === 'PATH' && value !== undefined ? [[key, value]] : [],
    ),
  );
  if (Object.keys(narrowed).length === 0) {
    return {};
  }
  for (const root of roots) {
    narrowed = withoutProjectPath(narrowed, root, env, platform, home);
  }
  return narrowed;
}

/**
 * The full path of a program a person names for an agent of their own (specs/assistant-own-agent, AC-02): a name on
 * `PATH` outside the served folders, or a path written in full. A batch file is not one, as no shell is used.
 */
export function findOwnProgram(name: string, options: DetectOptions): string | undefined {
  const { env, roots, platform = process.platform, home } = options;
  const windows = platform === 'win32';
  if (/[\\/]/.test(name)) {
    const startable = !windows || /\.(exe|com)$/i.test(name);
    return isAbsolute(name) && startable && statSync(name, { throwIfNoEntry: false })?.isFile() === true
      ? name
      : undefined;
  }
  let found: string | undefined;
  for (const root of roots) {
    found = resolveProgram(name, env, env, platform, root, home);
    if (found === undefined) {
      return undefined;
    }
  }
  return found === undefined || !isAbsolute(found) ? undefined : found;
}
