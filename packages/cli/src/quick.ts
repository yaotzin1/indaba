import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  type IdGenerator,
  type PathInput,
  PermissionLevel,
  type QuickAgent,
  type QuickProblem,
  quoteValue,
} from '@indaba/core';
import { Git, MAX_WORKFLOW_BYTES, nodeInputFileSystem, resolveInputs } from '@indaba/engine';
import { oneLine } from './plan-explain.js';
import { printableText } from './printable.js';

/**
 * `indaba quick` (specs/quick-run, slice 3): the options, the project paths they name, and the preview. The workflow
 * itself is built by `quickWorkflow` (`@indaba/core`) and written by `quickWorkflowText` (`@indaba/engine`); the run goes
 * through the same functions as `indaba run` (main.ts).
 */

export const QUICK_USAGE = `Usage: indaba quick <goal> --agent <runner>[:<model>]... [options]

Run one goal without writing a workflow file. One agent runs it once; two or more debate it, and you rule when they do
not agree. Indaba never chooses an agent or a model for you. The workflow is built from these options and checked like a
file; --plan shows it and --save keeps it.

Options:
      --agent <runner>[:<model>]
                          An agent (repeatable, required): the runner, and the model after the first ":"
      --goal-file <path>  Read the goal from a file inside the project, instead of the argument
      --file <path>       A file inside the project every agent is told to read first (repeatable)
      --permissions <level>
                          What the agents may do: read (default), edit or full. edit and full are for one agent only
      --write <glob>      What an agent at edit may change (repeatable; required by edit, refused otherwise)
      --plan              Show what would run, and start nothing
      --save <file>       Write the workflow to a new file inside the project (never over an existing one); with
                          --plan, only save and show
  -w, --workdir <dir>     Project directory the agents work in (default: .)
      --timeout <secs>    The limit of each call to an agent, in a debate too (a whole number from 1 to 86400)
      --tui               Run it as a dashboard (needs a terminal and @indaba/tui)
  -v, --verbose           Print the cost of each span; -vv also streams agent output
      --plugin <spec>     Load a plugin; repeatable
      --allow-full-access Acknowledge --permissions full when there is no terminal to ask at
      --confirm <id>      Confirm an item of the readiness report that only you can judge (repeatable)
      --discussion-dir <dir>
                          Where the messages of a debate are kept for the web view (default: .indaba/discussions)

Put -- before a goal that starts with "-". The goal is sent as written; for a debate, Indaba adds how to take part,
and the preview shows the full text.
`;

export class QuickUsageError extends Error {}

export interface QuickOptions {
  readonly goal: string | undefined;
  readonly goalFile: string | undefined;
  readonly agents: readonly string[];
  readonly files: readonly string[];
  readonly level: PermissionLevel;
  readonly write: readonly string[];
  readonly plan: boolean;
  readonly save: string | undefined;
  readonly workdir: string;
  /** As written: the builder checks it, and a problem quotes it. */
  readonly timeout: string | undefined;
  readonly tui: boolean;
  readonly verbosity: number;
  readonly plugins: readonly string[];
  readonly allowFullAccess: boolean;
  readonly confirm: readonly string[];
  readonly discussionDir: string | undefined;
  readonly help: boolean;
}

const LEVELS: readonly string[] = [PermissionLevel.Read, PermissionLevel.Edit, PermissionLevel.Full];

function isLevel(text: string): text is PermissionLevel {
  return LEVELS.includes(text);
}

/** The options of `indaba quick`. An option of `run` that a quick run does not have is unknown here (strict). */
export function parseQuickOptions(args: readonly string[]): QuickOptions {
  let parsed: ReturnType<typeof parseWith>;
  try {
    parsed = parseWith(args);
  } catch (error) {
    throw new QuickUsageError(error instanceof Error ? error.message : String(error));
  }
  const { values, positionals } = parsed;
  if (positionals.length > 1) {
    throw new QuickUsageError(
      `Give the goal as one argument, in quotes: ${positionals.length} were given. Put -- before a goal that starts with "-".`,
    );
  }
  const goal = positionals[0];
  const goalFile = values['goal-file'];
  if (goal !== undefined && goalFile !== undefined) {
    throw new QuickUsageError('Give the goal either as the argument or with --goal-file, not both.');
  }
  const level = values.permissions ?? PermissionLevel.Read;
  if (!isLevel(level)) {
    throw new QuickUsageError(`--permissions is read, edit or full; got "${quoteValue(level)}".`);
  }
  return {
    goal,
    goalFile,
    agents: values.agent ?? [],
    files: values.file ?? [],
    level,
    write: values.write ?? [],
    plan: values.plan === true,
    save: values.save,
    workdir: values.workdir ?? '.',
    timeout: values.timeout,
    tui: values.tui === true,
    verbosity: values.verbose?.length ?? 0,
    plugins: values.plugin ?? [],
    allowFullAccess: values['allow-full-access'] === true,
    confirm: values.confirm ?? [],
    discussionDir: values['discussion-dir'],
    help: values.help === true,
  };
}

function parseWith(args: readonly string[]) {
  return parseArgs({
    args: [...args],
    allowPositionals: true,
    strict: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      agent: { type: 'string', multiple: true },
      'goal-file': { type: 'string' },
      file: { type: 'string', multiple: true },
      permissions: { type: 'string' },
      write: { type: 'string', multiple: true },
      plan: { type: 'boolean' },
      save: { type: 'string' },
      workdir: { type: 'string', short: 'w' },
      timeout: { type: 'string' },
      tui: { type: 'boolean' },
      verbose: { type: 'boolean', short: 'v', multiple: true },
      plugin: { type: 'string', multiple: true },
      'allow-full-access': { type: 'boolean' },
      confirm: { type: 'string', multiple: true },
      'discussion-dir': { type: 'string' },
    },
  });
}

/** The timeout as the builder takes it: anything that is not a number reaches it as `NaN`, which it refuses. */
export function timeoutOf(text: string | undefined): number | undefined {
  if (text === undefined) {
    return undefined;
  }
  return text.trim() === '' ? Number.NaN : Number(text);
}

/** What a problem of the builder means, for the person who typed the options (specs/quick-run, AC-09). */
export function describeQuickProblem(problem: QuickProblem, timeout: string | undefined): string {
  switch (problem.code) {
    case 'no_goal':
      return 'A goal is needed: indaba quick "<goal>" --agent <runner>[:<model>], or --goal-file <path>.';
    case 'no_agent':
      return 'Name at least one --agent <runner>[:<model>]: Indaba does not choose an agent or a model for you.';
    case 'bad_agent':
      return `--agent "${quoteValue(problem.value)}" is not <runner> or <runner>:<model>: neither part may be empty, hold a space or a control character, or start with "-".`;
    case 'shell_agent':
      return 'The shell runner runs commands, not a goal: it cannot be an agent of a quick run.';
    case 'acp_agent':
      return 'The acp runner also needs the command of an agent, which --agent cannot say: write a workflow file for it.';
    case 'bad_timeout':
      return `--timeout is a whole number of seconds from 1 to 86400; got "${quoteValue(timeout ?? String(problem.value))}".`;
    case 'reference':
      return problem.field === 'goal'
        ? 'The goal holds "${{", which a workflow reads as the start of a reference, and the format has no escape for it.'
        : `--file "${quoteValue(problem.value)}" holds "\${{", which a workflow reads as the start of a reference.`;
    case 'debate_must_read':
      return 'Several agents debate, and a debate only reads: --permissions edit and full are for one agent.';
    case 'write_needed':
      return '--permissions edit needs --write <glob> (repeatable): what the agent may change.';
    case 'write_refused':
      return '--write names what an agent at --permissions edit may change; it is refused at any other level.';
  }
}

/** The step of a quick run, unique for each run so that a debate's transcript is never overwritten (AC-13). */
export function quickStepId(ids: IdGenerator): string {
  return `quick_${ids.next(8)}`;
}

function probe(name: string, mustExist: boolean): PathInput {
  return {
    type: 'path',
    name,
    description: 'the file',
    list: false,
    minItems: 1,
    maxItems: 1,
    kind: 'file',
    mustExist,
    extensions: [],
  };
}

/**
 * A path an option names, confined to the project as every path input is (inside it, through links, a file). The result
 * is the path relative to the project, as a workflow writes it, or the message of a usage error.
 */
export async function projectPath(
  projectDir: string,
  path: string,
  option: '--file' | '--goal-file' | '--save',
  mustExist: boolean,
): Promise<{ readonly path: string } | { readonly message: string }> {
  const name = option.slice(2).replace('-', '_');
  const checked = await resolveInputs(
    { [name]: probe(name, mustExist) },
    { values: { [name]: [path] } },
    { workDir: projectDir, fileSystem: nodeInputFileSystem },
  );
  if (!checked.ok) {
    return {
      message: `${option} ${checked.problems[0]?.message ?? `"${quoteValue(path)}" cannot be used.`}`,
    };
  }
  const stored = checked.inputs.values[name];
  return { path: typeof stored === 'string' ? stored : path };
}

/** The goal from a file in the project (AC-08), bounded like a workflow file. */
export async function readGoalFile(
  projectDir: string,
  path: string,
): Promise<{ readonly goal: string } | { readonly message: string }> {
  const found = await projectPath(projectDir, path, '--goal-file', true);
  if ('message' in found) {
    return found;
  }
  const full = join(projectDir, found.path);
  try {
    if ((await stat(full)).size > MAX_WORKFLOW_BYTES) {
      return {
        message: `--goal-file "${quoteValue(path)}" is larger than ${MAX_WORKFLOW_BYTES / (1024 * 1024)} MiB.`,
      };
    }
    return { goal: await readFile(full, 'utf8') };
  } catch {
    return { message: `--goal-file "${quoteValue(path)}" could not be read.` };
  }
}

/** Writes the workflow to a new file of the project; an existing file is refused, never overwritten (AC-07). */
export async function saveWorkflow(
  projectDir: string,
  path: string,
  text: string,
): Promise<{ readonly path: string } | { readonly message: string }> {
  const found = await projectPath(projectDir, path, '--save', false);
  if ('message' in found) {
    return found;
  }
  try {
    // `wx`: the file is created by this call or not at all, so nothing that appeared meanwhile is overwritten either.
    await writeFile(join(projectDir, found.path), text, { encoding: 'utf8', flag: 'wx' });
    return found;
  } catch (error) {
    const exists = typeof error === 'object' && error !== null && 'code' in error && error.code === 'EEXIST';
    return {
      message: exists
        ? `--save "${quoteValue(path)}" exists already; a quick run never overwrites a file. Name a new one.`
        : `--save "${quoteValue(path)}" could not be written.`,
    };
  }
}

/** What the agents will read (AC-12): the commit, and whether the tree differs from it. `undefined` outside git. */
export interface ProjectState {
  readonly commit: string | undefined;
  readonly uncommitted: boolean;
}

/** Git only lists here, and a program the repository names for that is not run. */
const QUIET = ['-c', 'core.fsmonitor=false'];

export async function projectState(
  projectDir: string,
  git: Git = new Git(),
): Promise<ProjectState | undefined> {
  let status: string;
  try {
    // Indaba's own folder is not the person's change: its logs and traces appear there while the command runs.
    status = await git.run(
      [...QUIET, 'status', '--porcelain=v1', '-z', '--', '.', ':(exclude).indaba'],
      projectDir,
    );
  } catch {
    return undefined;
  }
  let commit: string | undefined;
  try {
    commit = (await git.run([...QUIET, 'rev-parse', '--short=12', '--verify', 'HEAD'], projectDir)).trim();
  } catch {
    commit = undefined;
  }
  return { commit: commit === '' ? undefined : commit, uncommitted: status !== '' };
}

export interface PreviewFacts {
  readonly stepId: string;
  readonly projectDir: string;
  readonly state: ProjectState | undefined;
  readonly agents: readonly QuickAgent[];
  readonly level: PermissionLevel;
  readonly write: readonly string[];
  readonly files: readonly string[];
  readonly timeoutSeconds: number | undefined;
  /** The goal as it is sent: for a debate, with the instruction Indaba adds (AC-10). */
  readonly sentGoal: string;
}

function stateLine(state: ProjectState | undefined): string {
  if (state === undefined) {
    return 'not a git repository: the agents read the folder as it is, and nothing checks what changes';
  }
  const commit = state.commit === undefined ? 'no commit yet' : `commit ${state.commit}`;
  return state.uncommitted
    ? `${commit}, with uncommitted changes: the agents read the files as they are now, not as committed`
    : `${commit}, with no uncommitted changes`;
}

/**
 * The preview (AC-06, AC-10, AC-12): where, with what, at what level, and the full text that will be sent. What the
 * person typed is shown as printable text only.
 */
export function previewLines(facts: PreviewFacts): readonly string[] {
  const agents = facts.agents.map(
    (agent, index) =>
      `agent${index + 1} = ${oneLine(agent.runner)} (${agent.model === undefined ? "the runner's own model" : `model ${oneLine(agent.model)}`})`,
  );
  const lines = [
    `Quick run ${facts.stepId}${facts.agents.length > 1 ? `: a debate of ${facts.agents.length} agents` : ''}`,
    `  folder: ${oneLine(facts.projectDir)}`,
    `  reads:  ${stateLine(facts.state)}`,
    `  agents: ${agents.join('; ')}`,
    `  level:  ${facts.level}${facts.level === PermissionLevel.Edit ? `, may change ${facts.write.map(oneLine).join(', ')}` : ''}`,
  ];
  if (facts.files.length > 0) {
    lines.push(`  read first: ${facts.files.map(oneLine).join(', ')}`);
  }
  if (facts.timeoutSeconds !== undefined) {
    lines.push(`  timeout: ${facts.timeoutSeconds} s for each call`);
  }
  lines.push(
    facts.files.length > 0
      ? 'The goal, as it is sent (Indaba lists the files to read first after it):'
      : 'The goal, as it is sent:',
  );
  for (const line of printableText(facts.sentGoal).split('\n')) {
    lines.push(`  | ${line}`);
  }
  return lines;
}
