import { realpath } from 'node:fs/promises';
import {
  FailureAction,
  type InputDefinition,
  isShellStep,
  type ResolvedInputs,
  type ResumePlan,
  type ResumeRefusal,
  type ResumeRefusalCode,
  type StepDefinition,
  type WorkflowDefinition,
  WorkflowValidationError,
} from '@indaba/core';
import {
  decideResume,
  isRunId,
  type ResumeSource,
  type RunSealer,
  readResumeSource,
  resolveInputs,
  sanitize,
  type WorkflowParser,
} from '@indaba/engine';
import { redact } from '../redact.js';
import { withRecordedInputs } from '../resume.js';
import { type FoundWorkflow, readWorkflow, scanRoots, UnreadableWorkflow } from './scan.js';

/**
 * What the page may be told about resuming a run, and what a resume is started from (specs/resume-run, release R2).
 * Nothing here writes: the assessment reads the run's records, the workflow file and git.
 */

type Environment = Readonly<Record<string, string | undefined>>;

/** A step id as the parser accepts one. A request's step is checked against it before any path is built (AC-22). */
const STEP_NAME = /^[A-Za-z0-9_-]{1,256}$/;

export const isStepName = (step: unknown): step is string => typeof step === 'string' && STEP_NAME.test(step);

/** How many problems of a workflow file an answer lists, and how long each may be: as the command line's refusal. */
const MAX_PROBLEMS = 20;
const MAX_PROBLEM_CHARS = 300;
/** How many restored files an answer names, so a large change cannot make a large answer. */
const MAX_RESTORED_FILES = 200;

/** Text that leaves for HTTP: without control characters and without anything shaped like a credential. */
export const safeText = (text: string, environment: Environment): string =>
  redact(sanitize(text), environment);

/** The first line of each problem; what follows it quotes the file, which an answer never does. */
export function safeProblems(problems: readonly string[], environment: Environment): readonly string[] {
  return problems.slice(0, MAX_PROBLEMS).map((problem) => {
    const [first = ''] = problem.split(/[\r\n\u2028\u2029]/);
    return safeText(first, environment).slice(0, MAX_PROBLEM_CHARS);
  });
}

function safeRefusal(refused: ResumeRefusal, environment: Environment): ResumeRefusal {
  return {
    code: refused.code,
    message: safeText(refused.message, environment),
    ...(refused.stepId === undefined ? {} : { stepId: safeText(refused.stepId, environment) }),
  };
}

/** The reused steps come from a trace file, so every name of a plan is cleaned like the rest of a run. */
export function safePlan(plan: ResumePlan, environment: Environment): ResumePlan {
  const safe = (ids: readonly string[]): readonly string[] => ids.map((id) => safeText(id, environment));
  return {
    ...plan,
    stoppingStep: safeText(plan.stoppingStep, environment),
    reused: safe(plan.reused),
    willRun: safe(plan.willRun),
    changedSteps: safe(plan.changedSteps),
    reusedShellSteps: safe(plan.reusedShellSteps),
    ...(plan.restoredFiles === undefined
      ? {}
      : { restoredFiles: safe(plan.restoredFiles.slice(0, MAX_RESTORED_FILES)) }),
    ...(plan.resumedBefore === undefined ? {} : { resumedBefore: safe(plan.resumedBefore) }),
    ...(plan.retryReruns === undefined
      ? {}
      : {
          retryReruns: plan.retryReruns.map((rerun) => ({
            failing: safeText(rerun.failing, environment),
            target: safeText(rerun.target, environment),
            steps: safe(rerun.steps),
          })),
        }),
  };
}

export interface ResumeAssessOptions {
  readonly roots: readonly string[];
  readonly environment: Environment;
  readonly parse: (source: string) => WorkflowDefinition;
  /** The parser of the composition root, so its guard types are known to the digests. */
  readonly parser?: WorkflowParser;
  /** What verifies the records of a run in a project; without it they are not checked. */
  readonly sealer?: (projectDir: string) => Promise<RunSealer>;
}

/** Everything a resume is started from. The bytes are the ones assessed, confirmed and handed to the child. */
export interface Resumable {
  readonly ok: true;
  readonly root: string;
  readonly rootKey: string;
  readonly found: FoundWorkflow;
  readonly buffer: Buffer;
  readonly workflow: WorkflowDefinition;
  readonly plan: ResumePlan;
}

export interface NotResumed {
  readonly ok: false;
  readonly refusal: ResumeRefusal;
  readonly problems?: readonly string[];
  readonly changes?: readonly string[];
  /** For `step_mismatch`. */
  readonly stoppingStep?: string;
}

const no = (code: ResumeRefusalCode, message: string): NotResumed => ({
  ok: false,
  refusal: { code, message },
});

const NOT_FOUND = no('run_not_found', 'No run with that id was found in this project.');
const NO_WORKFLOW = no(
  'workflow_not_found',
  'The workflow file of the run is not among the workflows of its project.',
);

/** The first served root that holds the run's records. */
async function rootOfRun(
  { roots, sealer }: ResumeAssessOptions,
  runId: string,
): Promise<{ readonly root: string; readonly rootKey: string; readonly source: ResumeSource } | NotResumed> {
  for (const root of roots) {
    let rootKey: string;
    try {
      rootKey = await realpath(root);
    } catch {
      continue;
    }
    const read = await readResumeSource(rootKey, runId, await sealer?.(rootKey));
    if (read.ok) {
      return { root, rootKey, source: read.source };
    }
    if (read.refusal.code !== 'run_not_found') {
      return { ok: false, refusal: read.refusal };
    }
  }
  return NOT_FOUND;
}

/**
 * The values of the original run, checked as the child will check them. The page supplies none, and a `text` value is
 * never recorded, so a workflow that declares one cannot be resumed from the page (AC-13).
 */
async function recordedInputs(
  declarations: Readonly<Record<string, InputDefinition>>,
  source: ResumeSource,
  workDir: string,
): Promise<{ readonly ok: true; readonly inputs: ResolvedInputs | undefined } | NotResumed> {
  const text = Object.values(declarations).find((input) => input.type === 'text');
  if (text !== undefined) {
    return no(
      'inputs_required',
      `The input "${text.name}" is text, which a run does not record. Resume this run with indaba resume.`,
    );
  }
  if (Object.keys(declarations).length === 0) {
    return { ok: true, inputs: undefined };
  }
  const supplied = withRecordedInputs({ values: {} }, declarations, source.inputValues);
  const checked = await resolveInputs(declarations, supplied, { workDir });
  if (checked.ok) {
    return { ok: true, inputs: checked.inputs };
  }
  return checked.missing.length > 0
    ? no('inputs_required', 'An input of the run has no recorded value. Resume this run with indaba resume.')
    : no('inputs_changed', 'A recorded input value is no longer accepted by the workflow.');
}

async function assess(
  options: ResumeAssessOptions,
  runId: string,
  step: string | undefined,
): Promise<Resumable | NotResumed> {
  if (!isRunId(runId)) {
    return NOT_FOUND;
  }
  const located = await rootOfRun(options, runId);
  if ('ok' in located) {
    return located;
  }
  const { root, rootKey, source } = located;
  // The recorded path is only compared with what a fresh scan of that root finds; it is never opened (AC-32).
  const found = (await scanRoots([root])).found.find((file) => file.path === source.workflowPath);
  if (found === undefined) {
    return NO_WORKFLOW;
  }
  let buffer: Buffer;
  try {
    buffer = await readWorkflow(found);
  } catch (error) {
    return error instanceof UnreadableWorkflow && error.reason === 'too_large'
      ? { ...no('workflow_invalid', error.message), problems: [error.message] }
      : NO_WORKFLOW;
  }
  let workflow: WorkflowDefinition;
  try {
    workflow = options.parse(buffer.toString('utf8'));
  } catch (error) {
    if (!(error instanceof WorkflowValidationError)) {
      throw error;
    }
    return { ...no('workflow_invalid', 'The workflow file is not valid.'), problems: error.problems };
  }
  const inputs = await recordedInputs(workflow.inputs ?? {}, source, rootKey);
  if (!inputs.ok) {
    return inputs;
  }
  const sealer = await options.sealer?.(rootKey);
  const decision = await decideResume({
    projectDir: rootKey,
    runId,
    source,
    workflowSource: { bytes: buffer, relativePath: found.path },
    inputs: inputs.inputs,
    ...(step === undefined ? {} : { step }),
    ...(options.parser === undefined ? {} : { parser: options.parser }),
    ...(sealer === undefined ? {} : { sealer }),
  });
  if (!decision.resumable) {
    const { refusal, changes } = decision;
    return {
      ok: false,
      refusal,
      ...(changes === undefined ? {} : { changes }),
      ...(refusal.code === 'step_mismatch' && refusal.stepId !== undefined
        ? { stoppingStep: refusal.stepId }
        : {}),
    };
  }
  return { ok: true, root, rootKey, found, buffer, workflow, plan: decision.plan };
}

/**
 * {@link assess} with every text of a refusal made safe to send. A plan keeps the ids of the file, because the use, the
 * commands and the child's arguments are built from them; {@link safePlan} is applied where a plan is answered.
 */
export async function assessForPage(
  options: ResumeAssessOptions,
  runId: string,
  step?: string,
): Promise<Resumable | NotResumed> {
  const result = await assess(options, runId, step);
  const { environment } = options;
  if (result.ok) {
    return result;
  }
  return {
    ok: false,
    refusal: safeRefusal(result.refusal, environment),
    ...(result.problems === undefined ? {} : { problems: safeProblems(result.problems, environment) }),
    ...(result.changes === undefined
      ? {}
      : { changes: result.changes.map((change) => safeText(change, environment)) }),
    ...(result.stoppingStep === undefined
      ? {}
      : { stoppingStep: safeText(result.stoppingStep, environment) }),
  };
}

/** The steps and everything they depend on, or that depends on them, by the links `next` follows. */
function closure(start: string, next: (id: string) => readonly string[]): ReadonlySet<string> {
  const found = new Set([start]);
  // A set is visited in insertion order, including what is added while it is walked.
  for (const id of found) {
    for (const linked of next(id)) {
      found.add(linked);
    }
  }
  return found;
}

/**
 * The workflow reduced to what a resume can execute, from which the summary of use is built (AC-21): the steps that will
 * run, the reused steps that an `on_failure` retry runs again (those from the target to the failed step,
 * specs/resume-safety), and the roles and MCP servers those name. The roles that own paths are kept, because any step may
 * call one.
 */
export function mayRun(workflow: WorkflowDefinition, willRun: readonly string[]): WorkflowDefinition {
  const ids = new Set(willRun);
  const byId = new Map(workflow.steps.map((step) => [step.id, step]));
  const dependencies = (id: string): readonly string[] => byId.get(id)?.dependsOn ?? [];
  const dependents = (id: string): readonly string[] =>
    workflow.steps.filter((step) => step.dependsOn.includes(id)).map((step) => step.id);
  for (const id of ids) {
    const route = byId.get(id)?.onFailure;
    if (route?.action === FailureAction.RetryStep && route.target !== undefined) {
      const after = closure(route.target, dependents);
      for (const reset of closure(id, dependencies)) {
        if (after.has(reset)) {
          ids.add(reset);
        }
      }
    }
  }
  const steps = workflow.steps.filter((step) => ids.has(step.id));
  const rolesOf = (step: StepDefinition): readonly string[] =>
    [step.role, step.arbiter, ...step.consensusWith].filter((name): name is string => name !== undefined);
  const roleNames = new Set([...steps.flatMap(rolesOf), ...Object.keys(workflow.owners ?? {})]);
  const roles = Object.fromEntries(Object.entries(workflow.roles).filter(([name]) => roleNames.has(name)));
  const servers = new Set([
    ...steps.flatMap((step) => step.mcp),
    ...Object.values(roles).flatMap((role) => role.mcp),
  ]);
  const mcpServers = Object.fromEntries(
    Object.entries(workflow.mcpServers).filter(([name]) => servers.has(name)),
  );
  return { ...workflow, steps, roles, mcpServers };
}

/** What runs again when the stopping step is a shell step: its commands, then the paths it touches. */
export function rerunLines(workflow: WorkflowDefinition, stepId: string): readonly string[] {
  const step = workflow.steps.find((entry) => entry.id === stepId);
  if (step === undefined || !isShellStep(step)) {
    return [];
  }
  return [...step.commands, ...(step.touches ?? []).map((path) => `touches: ${path}`)];
}
