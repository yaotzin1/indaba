import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline/promises';
import type { InputDefinition, ResumePlan, ResumeRefusal, WorkflowDefinition } from '@indaba/core';
import type { SuppliedInputs } from '@indaba/engine';
import {
  isInsideProject,
  type ResumeSource,
  readResumeSource,
  sha256,
  type WorkflowParser,
} from '@indaba/engine';
import type { Io } from './main.js';
import { printableText } from './printable.js';

/** What `indaba resume` was asked for, beside the options of a run. */
export interface ResumeRequest {
  readonly runId: string;
  /** The workflow file the person named; without one the recorded file is used. */
  readonly file: string | undefined;
  readonly from: string | undefined;
  readonly yes: boolean;
  readonly check: boolean;
  /** Resume although the records do not match their seal. */
  readonly trustRecords: boolean;
}

export const refusalText = (refusal: ResumeRefusal): string =>
  `The run cannot be resumed (${refusal.code}): ${refusal.message}\n`;

/** The original run and the file to resume it with, or why there is neither. */
export async function openResume(
  request: ResumeRequest,
  projectDir: string,
  cwd: string,
): Promise<{ readonly source: ResumeSource; readonly file: string } | { readonly refusal: ResumeRefusal }> {
  const read = await readResumeSource(projectDir, request.runId);
  if (!read.ok) {
    return { refusal: read.refusal };
  }
  const { source } = read;
  if (request.file !== undefined) {
    return { source, file: resolve(cwd, request.file) };
  }
  // A recorded path is data from a file: it is opened only when it stays inside the project.
  if (!(await isInsideProject(projectDir, source.workflowPath))) {
    return {
      refusal: {
        code: 'workflow_not_found',
        message: 'The workflow file of the run is not inside the project; name it after the run id.',
      },
    };
  }
  return { source, file: join(projectDir, source.workflowPath) };
}

/** The recorded values stand in for the inputs that were not given again; a `text` value is never recorded. */
export function withRecordedInputs(
  supplied: SuppliedInputs,
  declarations: Readonly<Record<string, InputDefinition>>,
  recorded: ResumeSource['inputValues'],
): SuppliedInputs {
  const values: Record<string, readonly string[]> = { ...supplied.values };
  for (const [name, value] of Object.entries(recorded)) {
    const type = Object.hasOwn(declarations, name) ? declarations[name]?.type : undefined;
    if (type !== undefined && type !== 'text' && !Object.hasOwn(values, name)) {
      values[name] = value;
    }
  }
  return { values };
}

/**
 * The path a run records for its workflow file, relative to the project with forward slashes. A file outside the
 * project records `..`, which is never opened: resuming such a run needs the file to be named.
 */
export async function recordedPath(
  projectDir: string,
  file: string,
  sourcePath: string | undefined,
): Promise<string> {
  let target: string;
  if (sourcePath !== undefined) {
    target = resolve(projectDir, sourcePath);
  } else {
    target = await realpath(file).catch(() => file);
  }
  const rel = relative(projectDir, target);
  const outside = rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel);
  return outside ? '..' : rel.split(sep).join('/');
}

/** What a run of this file records so that it can be resumed; undefined when the file cannot be read again. */
export async function runSource(
  parser: WorkflowParser,
  projectDir: string,
  file: string,
  sourcePath: string | undefined,
): Promise<
  { readonly path: string; readonly sha256: string; readonly declared: WorkflowDefinition } | undefined
> {
  try {
    const bytes = await readFile(file);
    return {
      path: await recordedPath(projectDir, file, sourcePath),
      sha256: sha256(bytes),
      declared: parser.parse(bytes.toString('utf8'), { placeholders: true }),
    };
  } catch {
    return undefined;
  }
}

const MAX_RESTORED_SHOWN = 50;

/** The confirmation: what is reused, what runs, and what running a shell step again means. */
export function planLines(plan: ResumePlan, runId: string, workflow: WorkflowDefinition): readonly string[] {
  const list = (ids: readonly string[]): string => (ids.length === 0 ? 'none' : ids.join(', '));
  const lines = [
    `Resume run ${runId} from step "${plan.stoppingStep}".`,
    `  Reused, not run again: ${list(plan.reused)}`,
    `  Will run: ${list(plan.willRun)}`,
  ];
  const before = plan.resumedBefore ?? [];
  if (before.length > 0) {
    lines.push(
      `  This run was already resumed as ${list(before)}; its changes are applied again and its steps run again.`,
    );
  }
  for (const rerun of plan.retryReruns ?? []) {
    lines.push(
      `  If "${rerun.failing}" fails, it sends the work back to "${rerun.target}", which runs these reused steps again: ${list(rerun.steps)}`,
    );
  }
  const restored = plan.restoredFiles ?? [];
  if (restored.length > 0) {
    const shown = restored.slice(0, MAX_RESTORED_SHOWN).map((file) => printableText(file));
    const more = restored.length - shown.length;
    lines.push(`  Restores the changes of the run to: ${list(shown)}${more > 0 ? `, and ${more} more` : ''}`);
  }
  if (plan.changedSteps.length > 0) {
    lines.push(`  Changed since the run: ${list(plan.changedSteps)}`);
  }
  if (plan.baseMovedBy !== undefined && plan.baseMovedBy > 0) {
    lines.push(
      `  The project is ${plan.baseMovedBy} commit(s) ahead; isolated steps still start from ${plan.baseCommit}.`,
    );
  }
  if (plan.reusedShellSteps.length > 0) {
    lines.push(
      `  What these shell steps did outside the checkout is not undone, verified or repeated: ${list(plan.reusedShellSteps)}`,
    );
  }
  if (plan.rerunNeedsAcknowledgement) {
    const step = workflow.steps.find((entry) => entry.id === plan.stoppingStep);
    lines.push(
      `  Step "${plan.stoppingStep}" runs again from its first command; commands that already ran will run again:`,
    );
    for (const command of step?.commands ?? []) {
      lines.push(`    ${printableText(command)}`);
    }
    if (step?.touches !== undefined) {
      lines.push(`  It touches: ${step.touches.map((path) => printableText(path)).join(', ')}`);
    }
  }
  return lines;
}

export async function confirmRerun(terminal: NonNullable<Io['terminal']>): Promise<boolean> {
  const lines = createInterface({ input: terminal.stdin, output: terminal.stdout });
  try {
    const answer = await lines.question('Run those commands again? [y/N] ');
    return /^\s*y(es)?\s*$/i.test(answer);
  } finally {
    lines.close();
  }
}
