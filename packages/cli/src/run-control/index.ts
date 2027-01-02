import { mkdir, open, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  describeInputs,
  INPUT_LIMITS,
  type InputProblemView,
  type Logger,
  noopLogger,
  type ReadinessReport,
  type ReadinessRequest,
  type ReadinessResponse,
  type ResumeOffer,
  type ResumeRunRequest,
  type StartRunRequest,
  type StartRunResponse,
  type StartStatusResponse,
  type StopRunResponse,
  type WorkflowDefinition,
  type WorkflowInputView,
  type WorkflowListResponse,
  type WorkflowSummary,
  WorkflowValidationError,
} from '@indaba/core';
import {
  isRunId,
  parseRecord,
  type RunSealer,
  resolveInputs,
  sanitize,
  type WorkflowParser,
} from '@indaba/engine';
import { redact } from '../redact.js';
import type { RunChild, RunStarter } from '../run-child.js';
import type { UiRunControl } from '../server-loader.js';
import { bounded, ConfirmationStore, contentHash, item, summaryOfUse } from './confirm.js';
import { type ListedWorkflow, scanFinder, type WorkflowFinder } from './finder.js';
import {
  assessForPage,
  isStepName,
  mayRun,
  type NotResumed,
  rerunLines,
  safePlan,
  safeText,
} from './resume.js';
import { readWorkflow, tooLarge, UnreadableWorkflow } from './scan.js';

/** How many runs started from the page may be alive at once. The server's `MAX_CONCURRENT_RUNS`, a starting value. */
export const MAX_CONCURRENT_RUNS = 4;
/** How long a cancelled run has to tear down before its tree is killed. A starting value, not a measurement. */
export const STOP_GRACE_MS = 5000;
/**
 * A confirmed copy younger than this is never swept: another process may have written it a moment ago and its child may not
 * have read it yet. Longer than the time a start is waited for (`START_TIMEOUT_MS`), so a copy whose child is still starting
 * is never taken from it. A starting value, not a measurement.
 */
export const RUN_INPUT_MAX_AGE_MS = 15 * 60 * 1000;
/** How long a start is waited for before it is called lost. The terminal application polls for this long at most. */
export const START_TIMEOUT_MS = 60 * 1000;
/** How much of a refusal a failed start shows (specs/web-app-actions, AC-15). A starting value, not a measurement. */
const MAX_FAILURE_CHARS = 2000;
/** How long the `--input` arguments of one start may be together: Windows bounds a command line (spec C-03). */
const MAX_INPUT_ARGUMENT_CHARS = 30_000;
/** Where the confirmed bytes of a run wait for the child, under a root. Swept when a run control starts. */
export const RUN_INPUTS = join('.indaba', 'run-inputs');
const TRACES = join('.indaba', 'traces');
const TRACE_SUFFIX = '.events.jsonl';
/** The first record of a trace is short; reading more than this to find its end means it is not the root's. */
const FIRST_LINE_BYTES = 64 * 1024;
const ROOT_TASK_ATTRIBUTE = 'indaba.task.id';

/**
 * A start the control refused. The server recognises it by `name` and `code`, not by class: `@indaba/server` is optional
 * and its types are not imported here, and two installed copies of a package would defeat `instanceof` anyway.
 */
export class RunControlError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly detail?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = 'RunControlError';
  }
}

export interface RunControlOptions {
  readonly roots: readonly string[];
  /** Where the workflows are found: the registry's finder in `indaba ui`; step 2's scan when absent (spec C-13). */
  readonly finder?: WorkflowFinder;
  readonly starter: RunStarter;
  /** The environment of every child: the one `indaba ui` started with, never anything the page sent (AC-18). */
  readonly environment: Readonly<Record<string, string | undefined>>;
  /** The file of confirmed workflows, in the user's configuration folder; a test passes a temporary one. */
  readonly confirmationFile: string;
  /** This process's id, for the name of the store's temporary file. */
  readonly pid: number;
  /** A fresh random part of a start id, from `[0-9a-f]`; injected so a test can name its starts. */
  readonly ids: () => string;
  /** Parses a workflow as `indaba validate` does; throws {@link WorkflowValidationError} with its problems. */
  readonly parse: (source: string) => WorkflowDefinition;
  /** The parser a resume compares step digests with; a plain one when absent. */
  readonly parser?: WorkflowParser;
  /** What verifies the records of a run before a resume is offered; without it they are not checked. */
  readonly sealer?: (projectDir: string) => Promise<RunSealer>;
  /**
   * The readiness of a parsed workflow in a project folder on this machine (specs/run-readiness); the command line builds it
   * with the probe and the runners. Without it every report is empty.
   */
  readonly readiness?: (
    workflow: WorkflowDefinition,
    root: string,
    confirmed: ReadonlySet<string>,
  ) => ReadinessReport;
  readonly logger?: Logger;
  readonly graceMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly maxConcurrent?: number;
  /** The clock of the sweep, in milliseconds; injected so a test can age a copy. */
  readonly now?: () => number;
  /** Younger copies are kept by the sweep. */
  readonly maxInputAgeMs?: number;
}

interface Started {
  readonly startId: string;
  readonly root: string;
  readonly child: RunChild;
  readonly copy: string;
  runId: string | undefined;
  exited: boolean;
  /** The child was let go (`detach`): it is not stopped by this control any more. */
  released: boolean;
  /** The lookup of the trace after exit is done: a start with no trace by then has failed. */
  settled: boolean;
  lookup: Promise<void> | undefined;
  /** Resolves once the exit has been handled: the copy removed, the trace looked for, the end logged. */
  finished: Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Why a run that never started says it did not: every line it wrote, already redacted, cleaned and bounded. The first line
 * alone is often only a heading, and the lines under it name what is wrong.
 */
function failureText(stderr: string): string {
  const text = sanitize(stderr)
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line !== '')
    .join('\n');
  if (text === '') {
    return 'The run ended before it started.';
  }
  const chars = Array.from(text);
  return chars.length > MAX_FAILURE_CHARS ? `${chars.slice(0, MAX_FAILURE_CHARS - 1).join('')}…` : text;
}

/** The declarations as a form shows them; what a person reads is cleaned, what a person picks is left as declared. */
function declaredInputs(workflow: WorkflowDefinition): readonly WorkflowInputView[] {
  return describeInputs(workflow.inputs ?? {}).map((input) => ({
    ...input,
    description: sanitize(input.description),
    ...(typeof input.default === 'string' ? { default: sanitize(input.default) } : {}),
  }));
}

function refuseInputs(problems: readonly InputProblemView[]): never {
  throw new RunControlError('inputs_invalid', 'some inputs cannot be used', { problems });
}

/**
 * Checks the values of a start against the declarations, as the child will again, and returns them as the child's
 * `--input` arguments, one for each line. Nothing is written and no value is logged (specs/tui-run-inputs, AC-04, AC-08).
 */
async function inputArguments(
  workflow: WorkflowDefinition,
  given: Readonly<Record<string, readonly string[]>>,
  root: string,
  confirmed: readonly string[],
): Promise<readonly string[]> {
  const declarations = workflow.inputs ?? {};
  const entries = Object.entries(given);
  const args = entries.flatMap(([name, lines]) => lines.flatMap((line) => ['--input', `${name}=${line}`]));
  // Windows quotes each argument and escapes quotes and backslashes, and the confirmations share the line.
  const onTheLine = (arg: string): number => arg.length + (arg.match(/["\\]/g)?.length ?? 0) + 3;
  const length = [...args, ...confirmed].reduce((sum, arg) => sum + onTheLine(arg), 0);
  if (args.length / 2 > INPUT_LIMITS.options || length > MAX_INPUT_ARGUMENT_CHARS) {
    const size = (lines: readonly string[]): number => lines.reduce((sum, line) => sum + line.length, 0);
    const longest = sanitize([...entries].sort((a, b) => size(b[1]) - size(a[1]))[0]?.[0] ?? '');
    refuseInputs([
      {
        input: longest,
        message: `The values are too long to hand to the run together. Shorten "${longest}", the longest one.`,
      },
    ]);
  }
  if (Object.keys(declarations).length === 0 && entries.length === 0) {
    return args;
  }
  const checked = await resolveInputs(declarations, { values: given }, { workDir: root });
  if (!checked.ok) {
    // One problem for each input, however many of its values were refused (AC-05).
    const byInput = new Map<string, { messages: string[]; unknown: boolean }>();
    for (const problem of checked.problems) {
      const entry = byInput.get(problem.input) ?? { messages: [], unknown: false };
      // The shared sentence names --input and a terminal; a person at a form has neither.
      entry.messages.push(
        sanitize(problem.code === 'missing' ? `"${problem.input}" needs an answer.` : problem.message),
      );
      entry.unknown ||= problem.code === 'unknown';
      byInput.set(problem.input, entry);
    }
    refuseInputs(
      [...byInput].map(([input, entry]) => ({
        input: sanitize(input),
        message: entry.messages.join(' '),
        ...(entry.unknown ? { unknown: true } : {}),
      })),
    );
  }
  return args;
}

/** The id a start gets: the task id of the run, from the fixed alphabet, never taken from the request (AC-08). */
const START_ID = /^web-[0-9a-f]{8,48}$/;

/** The task id written by the root span, the first record of a trace; undefined for anything else. */
async function taskOfTrace(file: string): Promise<string | undefined> {
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(file, 'r');
    const buffer = Buffer.alloc(FIRST_LINE_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, FIRST_LINE_BYTES, 0);
    const text = buffer.subarray(0, bytesRead).toString('utf8');
    const end = text.indexOf('\n');
    if (end < 0) {
      return undefined;
    }
    const record = parseRecord(text.slice(0, end));
    if (record.type !== 'span_started' || record.parentSpanId !== undefined) {
      return undefined;
    }
    const task = record.attributes[ROOT_TASK_ATTRIBUTE];
    return typeof task === 'string' ? task : undefined;
  } catch {
    return undefined;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/**
 * Runs workflows of the served roots for the page (specs/web-app-actions): one `indaba run` child per run, started
 * from the confirmed bytes, stopped as Ctrl+C stops it, killed with its tree only when it does not stop in time.
 */
export function createRunControl(
  options: RunControlOptions,
): UiRunControl & Required<Pick<UiRunControl, 'readiness' | 'resume' | 'resumeOffer'>> {
  const log = options.logger ?? noopLogger;
  const sleep = options.sleep ?? defaultSleep;
  const graceMs = options.graceMs ?? STOP_GRACE_MS;
  const maxConcurrent = options.maxConcurrent ?? MAX_CONCURRENT_RUNS;
  const now = options.now ?? Date.now;
  const maxAge = options.maxInputAgeMs ?? RUN_INPUT_MAX_AGE_MS;
  const store = new ConfirmationStore(options.confirmationFile, options.pid);
  const starts = new Map<string, Started>();
  /** Trace file name to the task id of its root span; a first line never changes once written. */
  const traceTasks = new Map<string, string | undefined>();
  let reserved = 0;
  /** The runs a resume started here is still working on: a second one would run the same commands beside it. */
  const resuming = new Set<string>();
  /** One offer is made at a time for each run: making it reads and hashes everything the run landed. */
  const offers = new Map<string, Promise<ResumeOffer>>();

  const makeOffer = async (runId: string): Promise<ResumeOffer> => {
    const result = await assessForPage(resumeOptions, runId);
    return result.ok
      ? { available: true, plan: safePlan(result.plan, options.environment) }
      : { available: false, refusal: result.refusal };
  };

  // A crashed `indaba ui` leaves its copies behind; they go before anything new is written (AC-05).
  const swept = Promise.all(
    options.roots.map(async (root) => {
      const folder = join(root, RUN_INPUTS);
      let names: string[];
      try {
        names = await readdir(folder);
      } catch {
        return;
      }
      for (const name of names.filter((n) => n.endsWith('.yml'))) {
        const file = join(folder, name);
        const written = await stat(file).then(
          (s) => s.mtimeMs,
          () => undefined,
        );
        // a copy that is not old enough may be one a child, here or in another process, has yet to read
        if (written !== undefined && now() - written < maxAge) {
          continue;
        }
        await rm(file, { force: true }).catch(() => undefined);
      }
    }),
  );

  const alive = (): number => [...starts.values()].filter((s) => !s.exited).length;

  /** Finds the trace this start's engine opened, by the task id of its root span (AC-08). */
  const findTrace = async (started: Started): Promise<void> => {
    const folder = join(started.root, TRACES);
    let names: string[];
    try {
      names = await readdir(folder);
    } catch {
      return;
    }
    for (const name of names) {
      if (!name.endsWith(TRACE_SUFFIX)) {
        continue;
      }
      const traceId = name.slice(0, -TRACE_SUFFIX.length);
      if (!isRunId(traceId)) {
        continue;
      }
      const key = join(folder, name);
      let task = traceTasks.get(key);
      if (!traceTasks.has(key)) {
        task = await taskOfTrace(key);
        // Only a complete first line is final: a file being written may not have one yet.
        if (task !== undefined) {
          traceTasks.set(key, task);
        }
      }
      if (task === started.startId) {
        started.runId = traceId;
        return;
      }
    }
  };

  const lookUp = (started: Started): Promise<void> => {
    started.lookup ??= findTrace(started).finally(() => {
      started.lookup = undefined;
    });
    return started.lookup;
  };

  const refuse = (code: string, message: string, detail?: Readonly<Record<string, unknown>>): never => {
    throw new RunControlError(code, message, detail);
  };

  const finder = options.finder ?? scanFinder(options.roots);

  /** The summary of a workflow, with the person's name for it when the registry has one. */
  const describe = async (found: ListedWorkflow): Promise<WorkflowSummary> => {
    const summary = await read(found);
    return found.entry === undefined ? summary : { ...summary, name: sanitize(found.entry.name) };
  };

  const read = async (found: ListedWorkflow): Promise<WorkflowSummary> => {
    const entry = found.entry;
    const summary = {
      id: found.id,
      path: found.path,
      project: entry?.project ?? basename(found.root),
      ...(entry === undefined
        ? {}
        : {
            tags: entry.tags,
            hidden: entry.hidden,
            ...(entry.lastRun === undefined ? {} : { lastRun: entry.lastRun }),
          }),
    };
    const fallbackName = basename(found.path).replace(/\.workflow\.ai\.ya?ml$|\.ya?ml$/, '');
    let buffer: Buffer;
    try {
      buffer = await readWorkflow(found);
    } catch (error) {
      const problem = error instanceof UnreadableWorkflow ? error.message : tooLarge();
      return { ...summary, name: sanitize(fallbackName), valid: false, problems: [problem] };
    }
    try {
      const workflow = options.parse(buffer.toString('utf8'));
      const inputs = declaredInputs(workflow);
      return {
        ...summary,
        name: sanitize(workflow.name),
        valid: true,
        problems: [],
        ...(inputs.length === 0 ? {} : { inputs }),
      };
    } catch (error) {
      const problems =
        error instanceof WorkflowValidationError
          ? error.problems
          : [error instanceof Error ? error.message : String(error)];
      return {
        ...summary,
        name: sanitize(fallbackName),
        valid: false,
        problems: problems.map((p) => sanitize(p)),
      };
    }
  };

  /**
   * What a start carries as confirmations is never trusted as it came: strings only, at most 50, each bounded and
   * printable and starting with a letter, so one can never read as an option of the child it is handed to.
   */
  const confirmedIds = (ids: readonly string[] | undefined): readonly string[] =>
    (ids ?? [])
      .filter(
        (id) =>
          typeof id === 'string' &&
          id.length >= 1 &&
          id.length <= 300 &&
          /^[A-Za-z]/.test(id) &&
          !Array.from(id).some((char) => {
            const code = char.codePointAt(0) ?? 0;
            return code < 0x20 || (code >= 0x7f && code <= 0x9f);
          }),
      )
      .slice(0, 50);

  /**
   * Writes the confirmed bytes where only this start reads them and starts one child on them. `argsFor` is given the
   * start id and the copy's path, relative to the root.
   */
  const launch = async (
    root: string,
    workflowPath: string,
    buffer: Buffer,
    argsFor: (startId: string, copy: string) => readonly string[],
  ): Promise<StartRunResponse> => {
    const startId = `web-${options.ids()}`;
    if (!START_ID.test(startId)) {
      refuse('start_failed', 'the generated start id has the wrong shape');
    }
    const folder = join(root, RUN_INPUTS);
    const copy = join(folder, `${startId}.yml`);
    try {
      await mkdir(folder, { recursive: true });
      // `wx`: an existing file, or a link planted at this name, is an error, never followed (AC-05).
      await writeFile(copy, buffer, { flag: 'wx' });
    } catch (error) {
      log.info('cli.ui', 'the run copy could not be written', {
        startId,
        reason: error instanceof Error ? error.message : String(error),
      });
      return refuse('start_failed', 'the run copy could not be written');
    }
    let child: RunChild;
    try {
      child = options.starter(argsFor(startId, `${RUN_INPUTS.split('\\').join('/')}/${startId}.yml`), {
        cwd: root,
        environment: options.environment,
      });
    } catch (error) {
      await rm(copy, { force: true }).catch(() => undefined);
      log.info('cli.ui', 'the run could not be started', {
        startId,
        reason: error instanceof Error ? error.message : String(error),
      });
      return refuse('start_failed', 'the run could not be started');
    }
    const started: Started = {
      startId,
      root,
      child,
      copy,
      runId: undefined,
      exited: false,
      released: false,
      settled: false,
      lookup: undefined,
      finished: Promise.resolve(),
    };
    started.finished = child.exited.then(async (code) => {
      started.exited = true;
      await rm(copy, { force: true }).catch(() => undefined);
      if (started.runId === undefined) {
        await lookUp(started);
      }
      started.settled = true;
      log.info('cli.ui', 'run ended', { startId, exitCode: code });
    });
    starts.set(startId, started);
    log.info('cli.ui', 'run started', { startId, workflow: workflowPath });
    return { startId };
  };

  const resumeOptions = {
    roots: options.roots,
    environment: options.environment,
    parse: options.parse,
    ...(options.parser === undefined ? {} : { parser: options.parser }),
    ...(options.sealer === undefined ? {} : { sealer: options.sealer }),
  };

  /** The refusal of an assessment, under the code the server knows it by (specs/resume-run, api-surface.md). */
  const refuseResume = (result: NotResumed): never => {
    const { refusal } = result;
    log.info('cli.resume', 'resume refused', { code: refusal.code });
    switch (refusal.code) {
      case 'run_not_found':
      case 'workflow_not_found':
        return refuse(refusal.code, refusal.message);
      case 'workflow_invalid':
        return refuse(refusal.code, refusal.message, { problems: result.problems ?? [] });
      case 'workflow_changed':
        return refuse(refusal.code, refusal.message, { changes: result.changes ?? [refusal.message] });
      case 'step_mismatch':
        return refuse(refusal.code, refusal.message, { stoppingStep: result.stoppingStep ?? '' });
      case 'inputs_required':
        return refuse(refusal.code, refusal.message, { refusal });
      default:
        return refuse('not_resumable', refusal.message, { refusal });
    }
  };

  return {
    resumeOffer: (runId: string): Promise<ResumeOffer> => {
      const pending = offers.get(runId) ?? makeOffer(runId).finally(() => offers.delete(runId));
      offers.set(runId, pending);
      return pending;
    },

    resume: async (runId: string, request: ResumeRunRequest): Promise<StartRunResponse> => {
      // Both shapes are checked before anything is read: no path is ever built from another (AC-22).
      if (!isRunId(runId)) {
        return refuse('run_not_found', 'no run has this id');
      }
      const { step } = request;
      if (!isStepName(step)) {
        return refuse('bad_request', 'the step is not a step id');
      }
      await swept;
      if (alive() + reserved >= maxConcurrent) {
        refuse('too_many_runs', `${maxConcurrent} runs are alive`);
      }
      if (resuming.has(runId)) {
        refuse('resume_in_progress', 'a resume of this run is alive');
      }
      resuming.add(runId);
      reserved += 1;
      let child: Promise<void> | undefined;
      try {
        const result = await assessForPage(resumeOptions, runId, step);
        if (!result.ok) {
          return refuseResume(result);
        }
        const { root, rootKey, found, buffer, workflow, plan } = result;
        const hash = contentHash(buffer);
        const confirmed = confirmedIds(request.confirmed);
        // A resume lists only what it can execute, so it never records the file as confirmed: a later start of the
        // whole file still asks (api-surface.md).
        if (!(await store.has(rootKey, found.path, hash)) && request.confirmedHash !== hash) {
          return refuse('confirmation_required', 'confirm what this resume uses', {
            contentHash: hash,
            use: summaryOfUse(mayRun(workflow, plan.willRun)),
          });
        }
        // Over the whole file, as the child checks it and as a start does.
        const fullSteps = summaryOfUse(workflow).fullAccessSteps;
        if (fullSteps.length > 0 && request.fullAccessConfirmedHash !== hash) {
          return refuse('full_access_required', 'confirm the steps that have full access', {
            contentHash: hash,
            steps: fullSteps,
          });
        }
        if (plan.rerunNeedsAcknowledgement && request.rerunAcknowledged !== true) {
          return refuse('rerun_acknowledgement_required', 'the commands of the step run again', {
            stepId: safeText(plan.stoppingStep, options.environment),
            commands: bounded(
              rerunLines(workflow, plan.stoppingStep).map((line) =>
                item(safeText(line, options.environment)),
              ),
            ),
          });
        }
        log.info('cli.resume', 'resume requested', {
          runId,
          stepId: plan.stoppingStep,
          reused: plan.reused.length,
        });
        const started = await launch(root, found.path, buffer, (startId, copy) => [
          'resume',
          '--workdir',
          root,
          '--task-id',
          startId,
          `--from=${plan.stoppingStep}`,
          `--source-path=${found.path}`,
          ...(fullSteps.length > 0 ? ['--allow-full-access=page'] : []),
          ...(plan.rerunNeedsAcknowledgement ? ['--yes'] : []),
          ...confirmed.flatMap((id) => ['--confirm', id]),
          '--',
          runId,
          copy,
        ]);
        child = starts.get(started.startId)?.finished;
        return started;
      } finally {
        reserved -= 1;
        if (child === undefined) {
          resuming.delete(runId);
        } else {
          void child.finally(() => resuming.delete(runId));
        }
      }
    },

    list: async (): Promise<WorkflowListResponse> => {
      const scan = await finder.list();
      return { workflows: await Promise.all(scan.found.map(describe)), truncated: scan.truncated };
    },

    start: async (request: StartRunRequest): Promise<StartRunResponse> => {
      await swept;
      if (alive() + reserved >= maxConcurrent) {
        refuse('too_many_runs', `${maxConcurrent} runs are alive`);
      }
      // The slot is held from here, so two starts at once cannot both pass the limit.
      reserved += 1;
      try {
        const found = await finder.find(request.workflowId);
        if (found === undefined) {
          return refuse('workflow_not_found', 'no workflow has this id');
        }
        let buffer: Buffer;
        try {
          buffer = await readWorkflow(found);
        } catch (error) {
          if (error instanceof UnreadableWorkflow && error.reason === 'too_large') {
            return refuse('workflow_invalid', error.message, { problems: [error.message] });
          }
          return refuse('workflow_not_found', 'the workflow could not be read');
        }
        let workflow: WorkflowDefinition;
        try {
          workflow = options.parse(buffer.toString('utf8'));
        } catch (error) {
          if (error instanceof WorkflowValidationError) {
            return refuse('workflow_invalid', 'the workflow is invalid', {
              problems: error.problems.map((p) => sanitize(p)),
            });
          }
          throw error;
        }
        const hash = contentHash(buffer);
        let rootKey: string;
        try {
          rootKey = await realpath(found.root);
        } catch {
          return refuse('workflow_not_found', 'the project is no longer there');
        }
        const confirmed = confirmedIds(request.confirmed);
        // The real folder, as the child resolves it. A refused value leaves nothing behind (tui-run-inputs, AC-05).
        const inputArgs = await inputArguments(workflow, request.inputs ?? {}, rootKey, confirmed);
        if (!(await store.has(rootKey, found.path, hash))) {
          if (request.confirmedHash !== hash) {
            // Nothing is written to the project for this answer (AC-05).
            return refuse('confirmation_required', 'confirm what this workflow uses', {
              contentHash: hash,
              use: summaryOfUse(workflow),
            });
          }
          try {
            await store.add(rootKey, found.path, hash);
          } catch (error) {
            log.info('cli.ui', 'a confirmation could not be saved', {
              reason: error instanceof Error ? error.message : String(error),
            });
            return refuse('not_saved', 'the confirmation could not be saved');
          }
        }
        // The `full` steps are listed every time a run starts, whether or not this file was confirmed before (AC-05).
        const fullSteps = summaryOfUse(workflow).fullAccessSteps;
        if (fullSteps.length > 0 && request.fullAccessConfirmedHash !== hash) {
          return refuse('full_access_required', 'confirm the steps that have full access', {
            contentHash: hash,
            steps: fullSteps,
          });
        }
        // `--` before the file, so a name that starts with "-" is not an option; cwd is the root, as the file is
        // resolved against the working directory (AC-03).
        return await launch(found.root, found.path, buffer, (startId, copy) => [
          'run',
          '--workdir',
          found.root,
          '--task-id',
          startId,
          // The run records the file the copy was made from, so it can be resumed (specs/resume-run, AC-01).
          `--source-path=${found.path}`,
          // Only after the person saw the `full` steps listed for this content (specs/agent-permissions, AC-05).
          ...(fullSteps.length > 0 ? ['--allow-full-access=page'] : []),
          // Confirmed for this run only (specs/run-readiness, AC-12); one option per id, so no id is split or joined.
          ...confirmed.flatMap((id) => ['--confirm', id]),
          // Checked above; each is one argument, and no shell reads it (specs/tui-run-inputs, AC-07).
          ...inputArgs,
          '--',
          copy,
        ]);
      } finally {
        reserved -= 1;
      }
    },

    readiness: async (request: ReadinessRequest): Promise<ReadinessResponse> => {
      const found = await finder.find(request.workflowId);
      if (found === undefined) {
        return refuse('workflow_not_found', 'no workflow has this id');
      }
      let workflow: WorkflowDefinition;
      try {
        workflow = options.parse((await readWorkflow(found)).toString('utf8'));
      } catch (error) {
        if (error instanceof WorkflowValidationError) {
          return refuse('workflow_invalid', 'the workflow is invalid', {
            problems: error.problems.map((p) => sanitize(p)),
          });
        }
        return refuse('workflow_not_found', 'the workflow could not be read');
      }
      const confirmed = new Set(confirmedIds(request.confirmed));
      // The probe reads the file system in one go; yielding first lets the screen draw its "checking" frame before that.
      await new Promise<void>((resolve) => setImmediate(resolve));
      return (
        options.readiness?.(workflow, found.root, confirmed) ?? {
          items: [],
          criticalMissing: 0,
          needsConfirmation: 0,
        }
      );
    },

    startStatus: (startId: string): StartStatusResponse | undefined => {
      const started = starts.get(startId);
      if (started === undefined) {
        return undefined;
      }
      if (started.runId !== undefined) {
        return { state: 'running', runId: started.runId };
      }
      if (started.settled) {
        const failure = failureText(redact(started.child.stderr(), options.environment));
        return { state: 'failed', failure };
      }
      // The next poll sees what this lookup finds; the answer itself never waits on the disk.
      void lookUp(started);
      return { state: 'starting' };
    },

    stop: (runId: string): StopRunResponse | undefined => {
      const started = [...starts.values()].find((s) => s.runId === runId);
      if (started === undefined) {
        return undefined;
      }
      if (started.exited) {
        return { state: 'ended' };
      }
      started.child.cancel();
      return { state: 'stopping' };
    },

    isAlive: (runId: string): boolean => [...starts.values()].some((s) => s.runId === runId && !s.exited),

    detach: (): void => {
      // Only a child that is still alive is released; releasing closes its channel, so it can no longer be asked to stop
      // from here, and it goes on without us. A second call finds nothing to release.
      const live = [...starts.values()].filter((s) => !s.exited && !s.released);
      for (const started of live) {
        started.released = true;
        started.child.release();
      }
      if (live.length > 0) {
        log.info('cli.ui', 'runs detached', { count: live.length });
      }
    },

    stopAll: async (): Promise<void> => {
      const running = [...starts.values()].filter((s) => !s.exited && !s.released);
      if (running.length === 0) {
        return;
      }
      for (const started of running) {
        started.child.cancel();
      }
      const allExited = Promise.all(running.map((s) => s.child.exited));
      await Promise.race([allExited, sleep(graceMs)]);
      // Only a child still alive now is killed; one that has exited is never signalled (AC-11).
      const stubborn = running.filter((s) => !s.exited);
      for (const started of stubborn) {
        started.child.kill();
      }
      if (stubborn.length > 0) {
        await Promise.race([Promise.all(stubborn.map((s) => s.child.exited)), sleep(graceMs)]);
      }
      // Let each exit handler remove its copy before the command ends.
      await Promise.race([Promise.all(running.map((s) => s.finished)), sleep(graceMs)]);
      log.info('cli.ui', 'runs stopped at exit', {
        cancelled: running.length - stubborn.length,
        killed: stubborn.length,
      });
    },
  };
}
