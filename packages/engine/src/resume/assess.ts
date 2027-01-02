import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  compareWorkflowDigests,
  DagBuilder,
  FailureAction,
  isShellStep,
  MAX_LANDING_BYTES,
  MAX_RESUME_DEPTH,
  MAX_RUN_LANDING_BYTES,
  type ResolvedInputs,
  type ResumeAssessment,
  type ResumePlan,
  type ResumeRefusal,
  type ResumeRefusalCode,
  type RetryRerun,
  StepStatus,
  type WorkflowDefinition,
  WorkflowValidationError,
} from '@indaba/core';
import { WorkflowParser } from '../parser/parser.js';
import { BoardReader } from '../trace/board-reader.js';
import type { BoardFileRecord } from '../trace/board-records.js';
import { isRunId, type RunRecord } from '../trace/records.js';
import { sanitize } from '../trace/sanitize.js';
import { summariseRun, TraceReader } from '../trace/trace-reader.js';
import { Git } from '../workspace/git.js';
import { fileKind, isInsideProject } from './confine.js';
import { headerDigest, sha256, stepDigest } from './digest.js';
import { type LandingIndex, parseLandingIndex, readLandingPatch, runFolder } from './landings.js';
import { resumedBefore } from './resumed.js';
import {
  artifactDigest,
  baselineDigest,
  type RunSealer,
  readSeal,
  sealedProject,
  sealedText,
} from './seal.js';

/** Where the persisted baseline of one guard is: in the folder of the task that took it, at the guard's position then. */
export interface RecordedBaseline {
  readonly taskId: string;
  readonly index: number;
  /** The digest of the file it is in; absent when the run was read without a sealer. */
  readonly sha256?: string;
}

/** What the original run recorded, as read from disk. Nothing of it is ever written to. */
export interface ResumeSource {
  readonly traceId: string;
  readonly taskId: string;
  /** The workflow file's path relative to the project, forward slashes. */
  readonly workflowPath: string;
  readonly workflowSha256: string;
  readonly headerDigest: string;
  readonly stepDigests: ReadonlyMap<string, string>;
  /**
   * For each step that saved guard baselines, in this run or an earlier one of the chain, where the baseline of each guard
   * is, by the digest of the guard.
   */
  readonly baselines: ReadonlyMap<string, ReadonlyMap<string, RecordedBaseline>>;
  readonly completed: readonly string[];
  readonly stopped: ReadonlySet<string>;
  readonly inputsDigest: string | undefined;
  /** The recorded values of the inputs that are recorded: every type but `text`. */
  readonly inputValues: Readonly<Record<string, readonly string[]>>;
  readonly depth: number;
  readonly baseCommit: string | undefined;
  readonly landings: readonly { readonly stepId: string; readonly patch: string }[];
  readonly board: readonly BoardFileRecord[];
  /** Whether the records match their seal; absent when they were read without a sealer. */
  readonly verified?: boolean;
  /** The outputs of reused steps that differ from what was sealed, when nothing else does. */
  readonly changedArtifacts?: readonly string[];
}

/** What `WorkflowEngine.run` takes to continue a run. */
export interface ResumeStart {
  readonly from: ResumeSource;
  readonly plan: ResumePlan;
}

export type ResumeDecision =
  | { readonly resumable: true; readonly plan: ResumePlan; readonly start: ResumeStart }
  | {
      readonly resumable: false;
      readonly refusal: ResumeRefusal;
      /** For `workflow_changed`: one plain sentence per change. */
      readonly changes?: readonly string[];
    };

export type ResumeRead =
  | { readonly ok: true; readonly source: ResumeSource }
  | { readonly ok: false; readonly refusal: ResumeRefusal };

export interface AssessResumeInput {
  readonly projectDir: string;
  readonly runId: string;
  readonly workflowSource: { readonly bytes: Uint8Array; readonly relativePath: string } | undefined;
  /** The values supplied now; undefined when only asking what is possible. */
  readonly inputs: ResolvedInputs | undefined;
  readonly step?: string;
  /** The run as {@link readResumeSource} just read it, so its landings are not read and hashed twice. */
  readonly source?: ResumeSource;
  /** The parser of the composition root, so a plugin's guard types are known. */
  readonly parser?: WorkflowParser;
  readonly git?: Git;
  /** Checks the seal of the run; without one nothing is checked (specs/resume-safety). */
  readonly sealer?: RunSealer;
  /** Continue with records that do not match their seal, on the person's word. */
  readonly trustRecords?: boolean;
}

const MESSAGES: Readonly<Record<ResumeRefusalCode, string>> = {
  run_not_found: 'No run with that id was found in this project.',
  run_completed: 'The run completed, so there is nothing to resume.',
  run_cancelled: 'The run was cancelled; a cancelled run cannot be resumed.',
  run_not_ended: 'The run has not ended. A run that is still going, or that crashed, cannot be resumed.',
  recorded_before_resume: 'The run did not record what a resume needs, so it cannot be resumed.',
  landing_missing: 'A recorded change of the run is missing.',
  landing_damaged: 'A recorded change of the run is not as it was written.',
  landing_too_large: 'A change of the run was too large to keep, or could not be kept.',
  expanded_graph: 'The run added steps while it ran; such a run cannot be resumed yet.',
  resume_depth_exceeded: `This run has already been resumed ${MAX_RESUME_DEPTH} times in a row; start a new run.`,
  workflow_not_found: 'The workflow file of the run could not be read.',
  workflow_invalid: 'The workflow file is not valid.',
  workflow_changed: 'The workflow changed in a part that a resume would reuse; start a new run.',
  inputs_changed: 'The inputs differ from those of the run.',
  inputs_required: 'The run took inputs, and they have to be given again.',
  base_commit_missing: 'The commit the run started from is no longer in the repository.',
  landing_does_not_apply: 'A recorded change does not apply to the commit the run started from.',
  step_mismatch: 'The run stopped at another step.',
  records_unverified:
    'The records of the run carry no seal that matches them: they were changed, or the run was made by an earlier ' +
    'version, another user or another machine. indaba resume --trust-records continues if you trust the .indaba folder.',
};

/** The refusals whose own words name the step, because the person has to look at it (spec section 5). */
const NAMES_ITS_STEP: ReadonlySet<ResumeRefusalCode> = new Set([
  'recorded_before_resume',
  'landing_missing',
  'landing_damaged',
]);

export function refusal(code: ResumeRefusalCode, stepId?: string, message?: string): ResumeRefusal {
  const known = stepId !== undefined && stepId !== '';
  const named = known && NAMES_ITS_STEP.has(code) ? ` Step: "${sanitize(stepId)}".` : '';
  return { code, message: message ?? `${MESSAGES[code]}${named}`, ...(known ? { stepId } : {}) };
}

/** How many problems of a workflow a refusal lists, and how long each may be. */
const MAX_PROBLEMS = 20;
const MAX_PROBLEM_CHARS = 300;

/**
 * The problems `indaba validate` prints, one line each and without control characters. What follows the first line of a
 * problem quotes the file, which a refusal never does.
 */
function invalidMessage(error: unknown): string | undefined {
  if (!(error instanceof WorkflowValidationError)) {
    return undefined;
  }
  const shown = error.problems.slice(0, MAX_PROBLEMS).map((problem) => {
    const [first = ''] = problem.split(/[\r\n\u2028\u2029]/);
    return ` - ${sanitize(first).slice(0, MAX_PROBLEM_CHARS)}`;
  });
  const more = error.problems.length - shown.length;
  return [MESSAGES.workflow_invalid, ...shown, ...(more > 0 ? [` - and ${more} more`] : [])].join('\n');
}

const refuse = (code: ResumeRefusalCode, stepId?: string, message?: string) =>
  ({ ok: false, refusal: refusal(code, stepId, message) }) as const;

type Attributes = Readonly<Record<string, string | number | boolean | readonly unknown[]>>;

async function readLandings(
  projectDir: string,
  traceId: string,
): Promise<{ readonly index: LandingIndex; readonly patches: ResumeSource['landings'] } | ResumeRefusal> {
  const folder = runFolder(projectDir, traceId);
  const within = `.indaba/runs/${traceId}`;
  // The folders and every file in them are followed to where they really are before anything is read (AC-22).
  if (
    !(await isInsideProject(projectDir, within)) ||
    !(await isInsideProject(projectDir, `${within}/landings`))
  ) {
    return refusal('landing_damaged');
  }
  const indexKind = await fileKind(projectDir, `${within}/landings.json`);
  if (indexKind !== 'file') {
    return refusal(indexKind === 'absent' ? 'landing_missing' : 'landing_damaged');
  }
  let index: LandingIndex | undefined;
  try {
    index = parseLandingIndex(await readFile(join(folder, 'landings.json'), 'utf8'), traceId);
  } catch {
    return refusal('landing_missing');
  }
  if (index === undefined) {
    return refusal('landing_damaged');
  }
  if (index.incomplete !== undefined) {
    return refusal('landing_too_large', index.incomplete.stepId);
  }
  const patches: { stepId: string; patch: string }[] = [];
  let total = 0;
  for (const landing of index.landings) {
    const kind = await fileKind(projectDir, `${within}/${landing.file}`);
    if (kind !== 'file') {
      return refusal(kind === 'absent' ? 'landing_missing' : 'landing_damaged', landing.stepId);
    }
    // The size is looked at before anything is loaded: a planted file is not read into memory to be refused.
    const { size } = await lstat(join(folder, landing.file));
    if (size > MAX_LANDING_BYTES || total + size > MAX_RUN_LANDING_BYTES) {
      return refusal('landing_damaged', landing.stepId);
    }
    const patch = await readLandingPatch(folder, landing);
    const content = Buffer.from(patch, 'latin1');
    total += content.length;
    if (sha256(content) !== landing.sha256 || total > MAX_RUN_LANDING_BYTES) {
      return refusal('landing_damaged', landing.stepId);
    }
    patches.push({ stepId: landing.stepId, patch });
  }
  return { index, patches };
}

function recordedInputs(
  records: readonly RunRecord[],
  rootSpanId: string,
): Record<string, readonly string[]> {
  const values: Record<string, readonly string[]> = {};
  for (const record of records) {
    if (record.type !== 'span_ended' || record.spanId !== rootSpanId) {
      continue;
    }
    for (const event of record.events) {
      if (event.name !== 'inputs_resolved') {
        continue;
      }
      for (const [key, value] of Object.entries(event.attributes)) {
        if (!key.startsWith('value.')) {
          continue;
        }
        values[key.slice('value.'.length)] = listOf(value);
      }
    }
  }
  return values;
}

/** A list is recorded as JSON text; anything else is one value. */
export function listOf(value: unknown): readonly string[] {
  if (typeof value === 'string' && value.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed.map(String);
      }
    } catch {
      return [value];
    }
  }
  return [String(value)];
}

/** Reads a run's records and files. Changes nothing. */
export async function readResumeSource(
  projectDir: string,
  runId: string,
  sealer?: RunSealer,
): Promise<ResumeRead> {
  if (!isRunId(runId)) {
    return refuse('run_not_found');
  }
  const directory = join(projectDir, '.indaba', 'traces');
  const records = await new TraceReader(directory).readAll(runId);
  if (records.length === 0) {
    return refuse('run_not_found');
  }
  const status = summariseRun(records).status;
  if (status === 'completed') {
    return refuse('run_completed');
  }
  if (status === 'cancelled') {
    return refuse('run_cancelled');
  }
  if (status === 'running') {
    return refuse('run_not_ended');
  }
  if (status !== 'failed' && status !== 'escalated') {
    return refuse('recorded_before_resume');
  }

  let root: { readonly spanId: string; attributes: Attributes } | undefined;
  const spans = new Map<string, Attributes>();
  const lastStatus = new Map<string, string>();
  const completedAt: string[] = [];
  let taskId: string | undefined;
  let expanded = false;
  for (const record of records) {
    if (record.type === 'span_started' || record.type === 'span_ended') {
      spans.set(record.spanId, { ...spans.get(record.spanId), ...record.attributes });
      if (record.type === 'span_started' && record.parentSpanId === undefined) {
        root = { spanId: record.spanId, attributes: {} };
      }
      expanded ||= record.attributes['indaba.expander'] !== undefined;
    } else if (record.type === 'step_status') {
      taskId = record.taskId;
      lastStatus.set(record.stepId, record.to);
      if (record.to === StepStatus.Completed) {
        completedAt.push(record.stepId);
      }
    }
  }
  if (expanded) {
    return refuse('expanded_graph');
  }
  const attributes: Attributes = root === undefined ? {} : (spans.get(root.spanId) ?? {});
  const text = (key: string): string | undefined => {
    const value = attributes[key];
    return typeof value === 'string' && value !== '' ? value : undefined;
  };
  const workflowPath = text('indaba.workflow.source');
  const workflowSha256 = text('indaba.workflow.sha256');
  const header = text('indaba.workflow.header_digest');
  taskId ??= text('indaba.task.id');
  if (
    root === undefined ||
    workflowPath === undefined ||
    workflowSha256 === undefined ||
    header === undefined ||
    taskId === undefined
  ) {
    return refuse('recorded_before_resume');
  }
  const depth = attributes['indaba.run.resume.depth'];

  const stepDigests = new Map<string, string>();
  const baselines = new Map<string, Map<string, RecordedBaseline>>();
  const keepBaseline = (stepId: string, digest: string, at: RecordedBaseline): void => {
    baselines.set(stepId, (baselines.get(stepId) ?? new Map<string, RecordedBaseline>()).set(digest, at));
  };
  // A step that never started here has no span, so what it had before is carried on the root span of a resumed run.
  for (const entry of text('indaba.run.resume.baselines')?.split(',') ?? []) {
    const [stepId, index, digest, from] = entry.split(/[=:]/);
    if (stepId !== undefined && digest !== undefined && from !== undefined) {
      keepBaseline(stepId, digest, { taskId: from, index: Number(index) });
    }
  }
  for (const span of spans.values()) {
    const id = span['indaba.step.id'];
    const digest = span['indaba.step.definition_digest'];
    const guards = span['indaba.step.baseline_guards'];
    // What this run saved replaces what was carried for the same guard.
    if (typeof id === 'string' && typeof guards === 'string') {
      for (const entry of guards.split(',')) {
        const [index, guard] = entry.split(':');
        if (guard !== undefined) {
          keepBaseline(id, guard, { taskId, index: Number(index) });
        }
      }
    }
    if (typeof id === 'string' && typeof digest === 'string') {
      stepDigests.set(id, digest);
    }
  }
  // Reused steps have no span, so their digests are carried on the root span of a resumed run.
  const carried = text('indaba.run.resume.digests');
  for (const entry of carried === undefined ? [] : carried.split(',')) {
    const [id, digest] = entry.split('=');
    if (id !== undefined && digest !== undefined && !stepDigests.has(id)) {
      stepDigests.set(id, digest);
    }
  }

  const completed = [...new Set(completedAt)].filter((id) => lastStatus.get(id) === StepStatus.Completed);
  const undigested = completed.find((id) => !stepDigests.has(id));
  if (undigested !== undefined) {
    return refuse('recorded_before_resume', undigested);
  }
  const stopped = new Set(
    [...lastStatus]
      .filter(([, to]) => to === StepStatus.Failed || to === StepStatus.Escalated)
      .map(([id]) => id),
  );
  if (stopped.size === 0) {
    return refuse('recorded_before_resume');
  }

  const baseCommit = text('indaba.workspace.base_commit');
  if (attributes['indaba.run.landings_complete'] === false && baseCommit === undefined) {
    return refuse('landing_too_large');
  }
  let landings: ResumeSource['landings'] = [];
  if (baseCommit !== undefined) {
    const read = await readLandings(projectDir, runId);
    if (!('index' in read)) {
      return { ok: false, refusal: read };
    }
    if (read.index.baseCommit !== baseCommit) {
      return refuse('landing_damaged');
    }
    if (attributes['indaba.run.landings_complete'] === false) {
      return refuse('landing_too_large');
    }
    landings = read.patches;
  }

  const source: ResumeSource = {
    traceId: runId,
    taskId,
    workflowPath,
    workflowSha256,
    headerDigest: header,
    stepDigests,
    baselines,
    completed,
    stopped,
    inputsDigest: text('indaba.inputs.digest'),
    inputValues: recordedInputs(records, root.spanId),
    depth: typeof depth === 'number' ? depth : 0,
    baseCommit,
    landings,
    board: await new BoardReader(directory).readAll(runId),
  };
  return { ok: true, source: sealer === undefined ? source : await checkSeal(projectDir, source, sealer) };
}

/** The source with its baseline files digested and the answer to whether it matches the seal of the run. */
async function checkSeal(projectDir: string, source: ResumeSource, sealer: RunSealer): Promise<ResumeSource> {
  const baselines = new Map<string, ReadonlyMap<string, RecordedBaseline>>();
  for (const [stepId, guards] of source.baselines) {
    const digested = new Map<string, RecordedBaseline>();
    for (const [guard, at] of guards) {
      digested.set(guard, { ...at, sha256: await baselineDigest(projectDir, at.taskId, stepId) });
    }
    baselines.set(stepId, digested);
  }
  const file = await readSeal(projectDir, source.traceId);
  const recorded = file?.artifacts ?? [];
  const current = await Promise.all(
    recorded.map(async ([path]) => [path, await artifactDigest(projectDir, path)] as const),
  );
  const facts = {
    project: await sealedProject(projectDir),
    // A record that says it is incomplete is refused before it gets here.
    complete: true,
    traceId: source.traceId,
    taskId: source.taskId,
    workflowPath: source.workflowPath,
    workflowSha256: source.workflowSha256,
    headerDigest: source.headerDigest,
    baseCommit: source.baseCommit,
    landings: source.landings.map(
      (landing) => [landing.stepId, sha256(Buffer.from(landing.patch, 'latin1'))] as const,
    ),
    completed: source.completed.map((id) => [id, source.stepDigests.get(id) ?? ''] as const),
    stopped: [...source.stopped],
    inputsDigest: source.inputsDigest,
    inputValues: source.inputValues,
    depth: source.depth,
    baselines: [...baselines].flatMap(([stepId, guards]) =>
      [...guards].map(([guard, at]) => [stepId, guard, at.taskId, at.index, at.sha256 ?? ''] as const),
    ),
    board: source.board.filter((record) => record.type !== 'unknown'),
  };
  const matches = (artifacts: typeof current): boolean =>
    file !== undefined && sealer.matches(sealedText({ ...facts, artifacts }), file.seal);
  if (matches(current)) {
    return { ...source, baselines, verified: true };
  }
  // The records are as they were sealed and only outputs differ: the person is told which.
  const changed = matches([...recorded])
    ? recorded.filter(([, digest], index) => current[index]?.[1] !== digest).map(([path]) => path)
    : [];
  return { ...source, baselines, verified: false, changedArtifacts: changed };
}

/**
 * The files the patches change, as git itself reads them: a list made by looking for header lines can be talked out of
 * naming a file. Undefined when git cannot read a patch.
 */
async function filesOf(
  git: Git,
  projectDir: string,
  landings: ResumeSource['landings'],
): Promise<readonly string[] | undefined> {
  const files = new Set<string>();
  const add = (name: string): void => {
    files.add(sanitize(Buffer.from(name, 'latin1').toString('utf8')));
  };
  try {
    // From the top: run from a folder below it, git passes over the files outside that folder.
    const top = (await git.run(['rev-parse', '--show-toplevel'], projectDir)).trim();
    for (const { patch } of landings) {
      const counted = await git.run(['apply', '--numstat', '-z', '-'], top, {
        stdin: patch,
        encoding: 'latin1',
      });
      for (const entry of counted.split('\0')) {
        const name = entry.split('\t').slice(2).join('\t');
        if (name !== '') {
          add(name);
        }
      }
      // A patch this version writes has no renames; one that does removes a file that numstat does not name.
      for (const line of patch.split('\n')) {
        const [, removed] = line.match(/^rename from (.+)$/) ?? [];
        if (removed !== undefined) {
          add(removed);
        }
      }
    }
  } catch {
    return undefined;
  }
  return [...files].sort();
}

/** The reused steps that a failure of a step still to run would send the run back to (specs/resume-safety, AC-04). */
function retryReruns(
  workflow: WorkflowDefinition,
  willRun: readonly string[],
  reused: readonly string[],
): readonly RetryRerun[] {
  const dag = new DagBuilder();
  return workflow.steps.flatMap((step) => {
    const route = step.onFailure;
    const target = route?.target;
    if (!willRun.includes(step.id) || route?.action !== FailureAction.RetryStep || target === undefined) {
      return [];
    }
    const onPath = new Set([target, ...dag.descendantsOf(workflow, target)]);
    const steps = reused.filter(
      (id) => onPath.has(id) && (id === target || dag.ancestorsOf(workflow, step.id).includes(id)),
    );
    return steps.length === 0 ? [] : [{ failing: step.id, target, steps }];
  });
}

/** Names the outputs that changed, when they are the only thing that did. */
function changedMessage(paths: readonly string[]): string | undefined {
  if (paths.length === 0) {
    return undefined;
  }
  const shown = paths.slice(0, MAX_PROBLEMS).map((path) => sanitize(path).slice(0, MAX_PROBLEM_CHARS));
  const more = paths.length - shown.length;
  return (
    `Outputs of completed steps changed since the run ended: ${shown.join(', ')}` +
    `${more > 0 ? ` and ${more} more` : ''}. A resume would use them as they are now. ` +
    'indaba resume --trust-records continues if you made or accept these changes.'
  );
}

const no = (code: ResumeRefusalCode, stepId?: string, message?: string): ResumeDecision => ({
  resumable: false,
  refusal: refusal(code, stepId, message),
});

const changed = (message: string, changes: readonly string[]): ResumeDecision => ({
  resumable: false,
  refusal: refusal('workflow_changed', undefined, message),
  changes,
});

/** Decides whether a run can be resumed and what would happen, changing nothing. */
export async function decideResume(input: AssessResumeInput): Promise<ResumeDecision> {
  let { source } = input;
  // A source that was read without the sealer has not been verified, so it is read again.
  const unverified = input.sealer !== undefined && source?.verified === undefined;
  if (source === undefined || source.traceId !== input.runId || unverified) {
    const read = await readResumeSource(input.projectDir, input.runId, input.sealer);
    if (!read.ok) {
      return { resumable: false, refusal: read.refusal };
    }
    ({ source } = read);
  }
  if (source.verified === false && input.trustRecords !== true) {
    return no('records_unverified', undefined, changedMessage(source.changedArtifacts ?? []));
  }
  if (source.depth >= MAX_RESUME_DEPTH) {
    return no('resume_depth_exceeded');
  }
  const file = input.workflowSource;
  if (file === undefined) {
    return no('workflow_not_found');
  }
  let workflow: WorkflowDefinition;
  try {
    workflow = (input.parser ?? new WorkflowParser()).parse(Buffer.from(file.bytes).toString('utf8'), {
      placeholders: true,
    });
  } catch (error) {
    return no('workflow_invalid', undefined, invalidMessage(error));
  }

  const stoppingStep = workflow.steps.find((step) => source.stopped.has(step.id))?.id;
  if (stoppingStep === undefined) {
    const gone = 'The step the run stopped at is no longer in the workflow.';
    return changed(gone, [gone]);
  }
  if (input.step !== undefined && input.step !== stoppingStep) {
    return no('step_mismatch', stoppingStep, `The run stopped at step "${stoppingStep}".`);
  }
  if (input.inputs !== undefined && input.inputs.digest !== source.inputsDigest) {
    return no('inputs_changed');
  }

  // A run records its digests from the same parse, with placeholders for the inputs, so an input's value never counts as a change.
  const comparison = compareWorkflowDigests(
    { source: source.workflowSha256, header: source.headerDigest, steps: source.stepDigests },
    {
      source: sha256(file.bytes),
      header: headerDigest(workflow),
      steps: new Map(workflow.steps.map((step) => [step.id, stepDigest(step, workflow)])),
    },
    source.completed,
  );
  if (comparison.outcome === 'changed_where_it_matters') {
    const steps = comparison.changedSteps.filter((id) => source.completed.includes(id));
    const parts = [
      ...(comparison.headerChanged ? ['the header'] : []),
      ...steps.map((id) => `step "${id}"`),
      ...(comparison.reusedSetChanged ? ['the set of reused steps or their dependencies'] : []),
    ];
    return changed(`The workflow changed where a resume would reuse it: ${parts.join(', ')}.`, [
      ...(comparison.headerChanged ? ['The header of the workflow changed.'] : []),
      ...steps.map((id) => `Step "${id}" changed, and a resume would reuse its result.`),
      ...(comparison.reusedSetChanged
        ? ['A reused step was removed from the workflow or its dependencies changed.']
        : []),
    ]);
  }

  let baseMovedBy: number | undefined;
  let restoredFiles: readonly string[] = [];
  if (source.baseCommit !== undefined) {
    const git = input.git ?? new Git();
    try {
      await git.run(['cat-file', '-e', `${source.baseCommit}^{commit}`], input.projectDir);
    } catch {
      return no('base_commit_missing');
    }
    try {
      const count = await git.run(
        ['rev-list', '--count', `${source.baseCommit}..HEAD`, '--'],
        input.projectDir,
      );
      baseMovedBy = Number.parseInt(count.trim(), 10);
    } catch {
      baseMovedBy = undefined;
    }
    const files = await filesOf(git, input.projectDir, source.landings);
    if (files === undefined) {
      return no('landing_does_not_apply');
    }
    restoredFiles = files;
  }

  const reused = source.completed;
  const order = new DagBuilder().build(workflow);
  const willRun = order.filter((step) => !reused.includes(step.id));
  const shell = (id: string): boolean => workflow.steps.some((step) => step.id === id && isShellStep(step));
  const plan: ResumePlan = {
    stoppingStep,
    reused,
    willRun: willRun.map((step) => step.id),
    changedSteps: comparison.changedSteps.filter((id) => !reused.includes(id)),
    reusedShellSteps: reused.filter(shell),
    rerunNeedsAcknowledgement: shell(stoppingStep),
    baseMovedBy: baseMovedBy !== undefined && Number.isNaN(baseMovedBy) ? undefined : baseMovedBy,
    baseCommit: source.baseCommit?.slice(0, 12) ?? '',
    restoredFiles,
    resumedBefore: await resumedBefore(input.projectDir, source.traceId),
    retryReruns: retryReruns(
      workflow,
      willRun.map((step) => step.id),
      reused,
    ),
  };
  return { resumable: true, plan, start: { from: source, plan } };
}

export async function assessResume(input: AssessResumeInput): Promise<ResumeAssessment> {
  const decision = await decideResume(input);
  return decision.resumable
    ? { resumable: true, plan: decision.plan }
    : { resumable: false, refusal: decision.refusal };
}
