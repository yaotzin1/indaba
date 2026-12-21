/**
 * The models that can be offered from what was found on the machine (specs/assistant-model-picker, AC-04 to AC-06). Pure:
 * the facts come in, choices and reasons come out. Looking on `PATH` and at the environment is the composition root's.
 */

export interface MachineFacts {
  /** Names of the known programs `PATH` holds in a form Indaba can start. */
  readonly programs: readonly string[];
  /** Names of known programs that exist only as a batch file, which Indaba cannot start. */
  readonly scriptOnly: readonly string[];
  /** Whether `OPENROUTER_API_KEY` is set; its value is never passed in. */
  readonly openRouterKey: boolean;
  /** The configured OpenAI-compatible endpoints, by runner name, with their default model if one is set. */
  readonly endpoints: readonly { readonly name: string; readonly model?: string }[];
}

export interface DetectedChoice {
  readonly id: string;
  readonly label: string;
  readonly kind: 'agent' | 'service';
  readonly runner: string;
  readonly model?: string;
  readonly needsModel: boolean;
}

export interface Detection {
  readonly choices: readonly DetectedChoice[];
  readonly unavailable: readonly { readonly label: string; readonly reason: string }[];
}

/** The known programs a composition root looks for. */
export const ASSISTANT_PROGRAMS = ['claude', 'gemini', 'opencode', 'codex', 'agy', 'copilot'] as const;

const NOT_PROVEN = 'Indaba cannot show that it runs without its own tools, so it is not offered.';
const COPILOT = 'You can add it as your own agent with `indaba settings assistant` (`copilot`, `--acp`).';
const SCRIPT = 'It is installed only as a .cmd or .bat file, which Indaba cannot start.';
const MODEL_NAME = /^[A-Za-z0-9._:/@][A-Za-z0-9._:/@-]{0,127}$/;

/** AC-06: a name that reaches a process as one argument and cannot be read as an option. */
export function isModelName(value: string): boolean {
  return MODEL_NAME.test(value);
}

export function detectModels(facts: MachineFacts): Detection {
  const choices: DetectedChoice[] = [];
  const unavailable: { label: string; reason: string }[] = [];
  if (facts.programs.includes('claude')) {
    choices.push({
      // A ':' is in no profile name, so an id here can never be taken for one of the file or for an endpoint's.
      id: 'found:claude',
      label: 'Claude Code on this computer',
      kind: 'agent',
      runner: 'claude-code',
      needsModel: false,
    });
  } else if (facts.scriptOnly.includes('claude')) {
    unavailable.push({ label: 'claude', reason: SCRIPT });
  }
  if (facts.programs.includes('agy')) {
    choices.push({
      id: 'found:antigravity',
      label: 'Antigravity (agy) on this computer',
      kind: 'agent',
      runner: 'antigravity',
      needsModel: false,
    });
  } else if (facts.scriptOnly.includes('agy')) {
    unavailable.push({ label: 'agy', reason: SCRIPT });
  }
  if (facts.openRouterKey) {
    choices.push({
      id: 'found:openrouter',
      label: 'OpenRouter',
      kind: 'service',
      runner: 'openrouter',
      needsModel: true,
    });
  }
  for (const { name, model } of facts.endpoints) {
    const usable = model !== undefined && isModelName(model);
    choices.push({
      id: `found:endpoint:${name}`,
      label: name,
      kind: 'service',
      runner: name,
      ...(usable ? { model } : {}),
      needsModel: !usable,
    });
  }
  for (const program of ASSISTANT_PROGRAMS) {
    if (
      program !== 'claude' &&
      program !== 'agy' &&
      (facts.programs.includes(program) || facts.scriptOnly.includes(program))
    ) {
      const reason = facts.programs.includes(program) ? NOT_PROVEN : SCRIPT;
      unavailable.push({
        label: program,
        reason:
          program === 'copilot' && facts.programs.includes(program) ? `${NOT_PROVEN} ${COPILOT}` : reason,
      });
    }
  }
  return { choices, unavailable };
}
