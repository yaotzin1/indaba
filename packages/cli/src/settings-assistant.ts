import { randomBytes } from 'node:crypto';
import { mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import type { Logger } from '@indaba/core';
import {
  type AssistantProfile,
  addProfiles,
  agentNotice,
  type DetectedChoice,
  type Detection,
  isModelName,
} from '@indaba/engine';
import type { Io } from './main.js';
import { printableText } from './printable.js';
import { searchNote } from './run-control/assistant.js';

export const SETTINGS_ASSISTANT_USAGE = `Usage: indaba settings assistant [options]

Show the models found on this machine that the workflow assistant can use. On a terminal it asks which to turn on,
asks for a model where one is needed, says where your content would go and, once you confirm, writes them to your
own assistant.yml. Without a terminal, or with --plain, it only prints.

Options:
      --plain   Print what was found and change nothing
`;

export interface SettingsAssistantOptions {
  readonly logger: Logger;
  readonly profilesFile: string;
  readonly detect: () => Detection;
  /** The full path of a program the person names, or `undefined` when it cannot be started. */
  readonly findProgram: (program: string) => string | undefined;
}

const whereTo = (choice: DetectedChoice, model: string | undefined): string => {
  const named = model === undefined ? 'its default model' : `model "${printableText(model)}"`;
  return choice.kind === 'agent'
    ? `the agent started by the "${choice.runner}" runner, ${named},${searchNote(choice.runner)} and whatever service that agent talks to`
    : `the service behind the "${choice.runner}" runner, ${named}`;
};

function listing(detection: Detection): string {
  const lines = ['Models found on this machine:'];
  if (detection.choices.length === 0) {
    lines.push('  none that the assistant can use');
  }
  for (const [index, choice] of detection.choices.entries()) {
    const model = choice.needsModel
      ? 'you name the model'
      : choice.model === undefined
        ? 'default model'
        : `model ${printableText(choice.model)}`;
    lines.push(`  ${index + 1}) ${printableText(choice.label)}  (${model})`);
  }
  for (const { label, reason } of detection.unavailable) {
    lines.push(`  -  ${printableText(label)}: ${reason}`);
  }
  return `${lines.join('\n')}\n`;
}

/** The numbers a person typed, or `undefined` when one of them is not in the list. */
function numbersOf(answer: string, count: number): readonly number[] | undefined {
  const numbers = answer
    .split(/[\s,]+/)
    .filter((part) => part !== '')
    .map(Number);
  return numbers.every((n) => Number.isInteger(n) && n >= 1 && n <= count)
    ? [...new Set(numbers)]
    : undefined;
}

async function readIfThere(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    // Only a missing file is an empty one: a file that cannot be read must not be written over.
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

/** Writes beside the file and moves into place. A file that is a link stays one: what it points to is written. */
async function writeInPlace(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const target = await realpath(path).catch(() => path);
  const temporary = `${target}.${randomBytes(6).toString('hex')}.new`;
  // `wx`: never through a file or a link that is already there.
  await writeFile(temporary, text, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  await rename(temporary, target);
}

/** A question answered on the terminal; `undefined` when the input has ended. */
function asker(terminal: NonNullable<Io['terminal']>) {
  const rl = createInterface({ input: terminal.stdin, output: terminal.stdout, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  return {
    async ask(question: string): Promise<string | undefined> {
      terminal.stdout.write(question);
      const next = await lines.next();
      return next.done === true ? undefined : next.value.trim();
    },
    close: (): void => rl.close(),
  };
}

const warningOf = (command: readonly string[] | undefined): string => {
  const notice = agentNotice(command);
  return notice === undefined ? '' : `  ${notice}.\n`;
};

/**
 * An agent the person names themselves, one that speaks the Agent Client Protocol: for a program the scan does not know,
 * such as GitHub Copilot CLI (`copilot` with `--acp`). `undefined` when nothing was added.
 */
async function ownAgent(
  ask: (question: string) => Promise<string | undefined>,
  terminal: NonNullable<Io['terminal']>,
  findProgram: (program: string) => string | undefined,
): Promise<AssistantProfile | undefined> {
  terminal.stdout.write('An agent of your own must speak the Agent Client Protocol (ACP).\n');
  const typed = await ask('Its program (a name on PATH or a full path, Enter to skip): ');
  if (typed === undefined || typed === '') {
    return undefined;
  }
  // A path is often pasted with the quotes a shell would need around it.
  const named = typed.replace(/^"(.*)"$/, '$1');
  const program = findProgram(named);
  if (program === undefined) {
    terminal.stdout.write(
      'That program cannot be started. On Windows it must be an .exe or .com file, not a .cmd or .bat file.\n',
    );
    return undefined;
  }
  const rest = await ask('Its arguments, separated by spaces (for GitHub Copilot CLI: --acp): ');
  if (rest === undefined) {
    return undefined;
  }
  const file = program.split(/[\\/]/).pop() ?? 'agent';
  const stem = file.replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9_-]/g, '-');
  return {
    name: `own-${stem || 'agent'}`.slice(0, 60),
    kind: 'agent',
    runner: 'acp',
    agent: { command: [program, ...rest.split(/\s+/).filter((part) => part !== '')] },
  };
}

/** What the person chose and confirmed, or `undefined` when they turned nothing on. */
async function chooseProfiles(
  terminal: NonNullable<Io['terminal']>,
  choices: readonly DetectedChoice[],
  findProgram: (program: string) => string | undefined,
): Promise<readonly AssistantProfile[] | undefined> {
  const { ask, close } = asker(terminal);
  try {
    const picked = await ask(
      'Which should be turned on? (numbers, a to add your own agent, Enter for none): ',
    );
    const words = (picked ?? '').split(/[\s,]+/).filter((word) => word !== '');
    const own = words.some((word) => word.toLowerCase() === 'a');
    const numbers = numbersOf(words.filter((word) => word.toLowerCase() !== 'a').join(' '), choices.length);
    if (numbers === undefined || (numbers.length === 0 && !own)) {
      return undefined;
    }
    const profiles: AssistantProfile[] = [];
    const places: string[] = [];
    for (const choice of numbers.flatMap((n) => choices.slice(n - 1, n))) {
      let model = choice.model;
      if (choice.needsModel) {
        const typed = await ask(`Model for ${printableText(choice.label)}: `);
        if (typed === undefined) {
          return undefined;
        }
        if (!isModelName(typed)) {
          terminal.stdout.write(`${printableText(choice.label)} is left out: that is not a model name.\n`);
          continue;
        }
        model = typed;
      }
      profiles.push({
        // A profile name has no ':'.
        name: choice.id.replaceAll(':', '-').slice(0, 60),
        kind: choice.kind,
        runner: choice.runner,
        ...(model === undefined ? {} : { model }),
      });
      places.push(`  ${printableText(choice.label)}: ${whereTo(choice, model)}\n`);
    }
    const added = own ? await ownAgent(ask, terminal, findProgram) : undefined;
    if (added !== undefined) {
      profiles.push(added);
      // The whole command is shown before the question: it is what will be started.
      places.push(
        `  ${printableText(added.name)}: the program "${printableText(added.agent?.command?.join(' ') ?? '')}", and whatever service it talks to. Indaba refuses what it asks permission for; what it does without asking is not held back.\n${warningOf(added.agent?.command)}`,
      );
    }
    if (profiles.length === 0) {
      return undefined;
    }
    terminal.stdout.write(
      `When you use one in the assistant, your messages and the workflow you work on go to:\n${places.join('')}`,
    );
    const answer = await ask('Turn these on? (y/N): ');
    return answer?.toLowerCase() === 'y' || answer?.toLowerCase() === 'yes' ? profiles : undefined;
  } finally {
    close();
  }
}

/** `indaba settings assistant`: see the usage text. Returns the exit status. */
export async function settingsAssistantCommand(
  args: readonly string[],
  io: Io,
  options: SettingsAssistantOptions,
): Promise<number> {
  let values: { readonly help?: boolean | undefined; readonly plain?: boolean | undefined };
  try {
    values = parseArgs({
      args: [...args],
      strict: true,
      options: { help: { type: 'boolean', short: 'h' }, plain: { type: 'boolean' } },
    }).values;
  } catch (error) {
    io.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n\n${SETTINGS_ASSISTANT_USAGE}`,
    );
    return 2;
  }
  if (values.help === true) {
    io.stdout.write(SETTINGS_ASSISTANT_USAGE);
    return 0;
  }
  const detection = options.detect();
  io.stdout.write(listing(detection));
  if (values.plain === true || io.terminal === undefined) {
    return 0;
  }
  const profiles = await chooseProfiles(io.terminal, detection.choices, options.findProgram);
  if (profiles === undefined) {
    io.stdout.write('Nothing was turned on.\n');
    return 0;
  }
  const result = addProfiles(await readIfThere(options.profilesFile), profiles);
  if ('problems' in result) {
    io.stderr.write(
      `${printableText(options.profilesFile)} has problems, so it was not changed:\n${result.problems.map((p) => ` - ${printableText(p)}`).join('\n')}\n`,
    );
    return 1;
  }
  if (result.added.length === 0) {
    io.stdout.write('They are already turned on. Nothing was changed.\n');
    return 0;
  }
  await writeInPlace(options.profilesFile, result.text);
  options.logger.info('cli.settings', 'assistant profiles were turned on', { count: result.added.length });
  io.stdout.write(`Saved to ${printableText(options.profilesFile)}: ${result.added.join(', ')}\n`);
  return 0;
}
