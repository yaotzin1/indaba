import type {
  EnforcementDescription,
  PermissionLevel,
  Runner,
  StepDefinition,
  WorkflowDefinition,
} from '@indaba/core';
import {
  applyBound,
  DagBuilder,
  defineStep,
  describeEnforcement,
  effectiveLevel,
  isConsensusStep,
  isPermissionCapable,
  isShellStep,
  PermissionLevel as Level,
  PERMISSION_ORDER,
  permissionCapabilitiesOf,
  resolvePermissions,
  runsInProject,
  SHELL_RUNNER,
  unsupportedBy,
} from '@indaba/core';
import { inRepository } from '../workspace/read-baseline.js';
import { planForRole, planForStep } from './chain.js';

/** The part of the runner registry the checks need. The real `RunnerRegistry` satisfies it. */
export interface PermissionRunners {
  has(name: string): boolean;
  get(name: string): Runner;
}

/**
 * One thing `validate`, `plan` and the start of a run say about a step's permissions (specs/agent-permissions, AC-07,
 * AC-08, AC-18, C-10). Structured, with no English: the CLI and the page put it in words.
 */
export type PermissionFinding =
  | {
      readonly severity: 'error';
      readonly code: 'unsupported';
      readonly stepId: string;
      readonly runner: string;
      readonly level: PermissionLevel;
      readonly note: string | undefined;
    }
  | { readonly severity: 'error'; readonly code: 'read_with_mcp'; readonly stepId: string }
  | { readonly severity: 'note'; readonly code: 'edit_with_mcp'; readonly stepId: string }
  | { readonly severity: 'fact'; readonly code: 'default'; readonly stepId: string; readonly runner: string }
  | {
      readonly severity: 'fact';
      readonly code: 'full';
      readonly stepId: string;
      readonly runners: readonly string[];
    }
  | {
      readonly severity: 'fact';
      readonly code: 'enforcement';
      readonly stepId: string;
      readonly description: EnforcementDescription;
    }
  | {
      readonly severity: 'note';
      readonly code: 'denial_unrecognised';
      readonly stepId: string;
      readonly runner: string;
    }
  | { readonly severity: 'note'; readonly code: 'bound_no_effect'; readonly stepId: string };

/** A step with one speaker that can act: not a shell step and not a debate. */
export function isAgentStep(step: StepDefinition, workflow?: WorkflowDefinition): boolean {
  const role = step.role === undefined ? undefined : workflow?.roles[step.role];
  const runner = step.runner ?? role?.runner;
  return runner !== SHELL_RUNNER && !isShellStep(step) && !isConsensusStep(step);
}

/** A debate whose block writes a level: the level holds every participant (specs/quick-run, AC-14). */
function isLevelledDebate(step: StepDefinition): boolean {
  return !isShellStep(step) && isConsensusStep(step) && step.permissions?.level !== undefined;
}

/**
 * The steps a level can apply to. A shell step has none (specs/agent-permissions, AC-03), and a debate only the one it
 * writes itself: it inherits no role's and no `defaults`'s block (AC-19).
 */
function takesLevel(step: StepDefinition, workflow: WorkflowDefinition): boolean {
  return isAgentStep(step, workflow) || isLevelledDebate(step);
}

/** The roles that speak in a debate, each once. */
function speakingRoles(step: StepDefinition): readonly string[] {
  return [...new Set([...(step.role === undefined ? [] : [step.role]), ...step.consensusWith])];
}

function chainOf(
  step: StepDefinition,
  workflow: WorkflowDefinition,
  runners: PermissionRunners,
): readonly { readonly name: string; readonly runner: Runner }[] {
  const names = isConsensusStep(step)
    ? [...new Set(speakingRoles(step).flatMap((role) => planForRole(workflow, role).names))]
    : planForStep(step, workflow).names;
  const out: { name: string; runner: Runner }[] = [];
  for (const name of names) {
    if (runners.has(name)) {
      out.push({ name, runner: runners.get(name) });
    }
  }
  return out;
}

function hasMcp(step: StepDefinition, workflow: WorkflowDefinition): boolean {
  if (step.mcp.length > 0) {
    return true;
  }
  const roles = isConsensusStep(step) ? speakingRoles(step) : step.role === undefined ? [] : [step.role];
  return roles.some((name) => (workflow.roles[name]?.mcp.length ?? 0) > 0);
}

/**
 * Synthetic step views for owner roles that no step in `workflow.steps` uses directly (specs/path-ownership, AC-15),
 * so preflight checks (unsupported levels, `full` acknowledgement, MCP conflicts) cover owner-only roles too.
 */
function ownerOnlySteps(workflow: WorkflowDefinition): readonly StepDefinition[] {
  if (workflow.owners === undefined) {
    return [];
  }
  const usedRoles = new Set(workflow.steps.map((s) => s.role).filter((r): r is string => r !== undefined));
  const out: StepDefinition[] = [];
  for (const roleName of Object.keys(workflow.owners)) {
    if (usedRoles.has(roleName) || !Object.hasOwn(workflow.roles, roleName)) {
      continue;
    }
    const role = workflow.roles[roleName];
    if (role === undefined) {
      continue;
    }
    const permissions = resolvePermissions({
      ...(role.permissions === undefined ? {} : { role: role.permissions }),
      ...(workflow.defaultPermissions === undefined ? {} : { defaults: workflow.defaultPermissions }),
    });
    out.push(
      defineStep({
        id: `owner:${roleName}`,
        role: roleName,
        ...(permissions !== undefined ? { permissions } : {}),
      }),
    );
  }
  return out;
}

/**
 * AC-07, AC-08, AC-18: what the permissions of every agent step, every debate that writes a level, and every
 * owner-only role (specs/path-ownership, AC-15) mean for the runners of their chains. A runner that is not
 * registered is skipped here (the parser and the run report it). A written level that a runner of the chain cannot
 * honour is an error; everything else is a fact or a note.
 */
export function checkPermissions(
  workflow: WorkflowDefinition,
  runners: PermissionRunners,
): PermissionFinding[] {
  const findings: PermissionFinding[] = [];
  for (const step of [...workflow.steps, ...ownerOnlySteps(workflow)]) {
    if (!takesLevel(step, workflow)) {
      continue;
    }
    const chain = chainOf(step, workflow, runners);
    const current = effectiveLevel(step.permissions);

    if (current.kind === 'default') {
      for (const { name, runner } of chain) {
        // A runner that cannot act has no default worth stating, unless the step gives it tools (AC-18).
        if (
          !hasMcp(step, workflow) &&
          permissionCapabilitiesOf(runner).some((c) => c.note === 'cannot_act')
        ) {
          continue;
        }
        findings.push({ severity: 'fact', code: 'default', stepId: step.id, runner: name });
      }
      continue;
    }

    const level = current.level;
    for (const miss of unsupportedBy(
      level,
      chain.map(({ name, runner }) => ({ name, capabilities: permissionCapabilitiesOf(runner) })),
    )) {
      findings.push({
        severity: 'error',
        code: 'unsupported',
        stepId: step.id,
        runner: miss.runner,
        level,
        note: miss.capability?.note,
      });
    }
    if (level === Level.Full) {
      findings.push({ severity: 'fact', code: 'full', stepId: step.id, runners: chain.map((c) => c.name) });
    }
    if (hasMcp(step, workflow) && level !== Level.Full) {
      findings.push(
        level === Level.Read
          ? { severity: 'error', code: 'read_with_mcp', stepId: step.id }
          : { severity: 'note', code: 'edit_with_mcp', stepId: step.id },
      );
    }
    for (const { name, runner } of chain) {
      const capability = permissionCapabilitiesOf(runner).find((c) => c.level === level);
      if (capability !== undefined && capability.mode !== 'unsupported') {
        findings.push({
          severity: 'fact',
          code: 'enforcement',
          stepId: step.id,
          description: describeEnforcement(name, capability),
        });
      }
      // A refusal fails an agent step only; a debate's participants are not judged by it.
      const judged = !isConsensusStep(step) && level !== Level.Full;
      if (judged && isPermissionCapable(runner) && !runner.canRecogniseDenial) {
        findings.push({ severity: 'note', code: 'denial_unrecognised', stepId: step.id, runner: name });
      }
    }
  }
  return dropDuplicateFacts(findings);
}

function dropDuplicateFacts(findings: PermissionFinding[]): PermissionFinding[] {
  const seen = new Set<string>();
  return findings.filter((finding) => {
    const key = JSON.stringify(finding);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/** AC-05: the steps (and owner-only roles, specs/path-ownership AC-15) whose effective level is `full`, with the runners of their chains, in workflow order. */
export function fullAccessSteps(
  workflow: WorkflowDefinition,
  runners: PermissionRunners,
): readonly { readonly stepId: string; readonly runners: readonly string[] }[] {
  return [...workflow.steps, ...ownerOnlySteps(workflow)]
    .filter((step) => takesLevel(step, workflow) && step.permissions?.level === Level.Full)
    .map((step) => ({
      stepId: step.id,
      runners: chainOf(step, workflow, runners).map((c) => c.name),
    }));
}

/** AC-12: one `--permissions [<step>=]<level>` value. */
export interface RunBound {
  readonly step?: string;
  readonly level: PermissionLevel;
}

/** Parses `read`, `edit`, `full`, or `<step>=<level>`; the error names what was wrong. */
export function parseRunBound(text: string): RunBound | { readonly error: string } {
  const at = text.indexOf('=');
  const levelName = at < 0 ? text : text.slice(at + 1);
  const level = PERMISSION_ORDER.find((candidate) => candidate === levelName);
  if (level === undefined) {
    return { error: `--permissions "${text}": the level must be read, edit or full` };
  }
  if (at < 0) {
    return { level };
  }
  const step = text.slice(0, at);
  return step === '' ? { error: `--permissions "${text}": the step name is empty` } : { step, level };
}

export interface BoundedWorkflow {
  readonly workflow: WorkflowDefinition;
  /** Usage errors (AC-12); the run must not start when this is not empty. */
  readonly errors: readonly string[];
  readonly findings: readonly PermissionFinding[];
}

/**
 * AC-12: lower the permissions of this run. A bound never raises a level and never writes the file; it returns a new
 * workflow whose steps carry the lowered block, so every reader (the guards, the runner request, the confirmation) sees
 * the effective block. Every bound that applies to a step is applied and the lowest wins, so a bound for one step
 * and a bound for all steps never raise each other. `full` lowered to `edit` becomes `read`, because `full` names no
 * folders for `edit` to allow (AC-03).
 */
export function applyRunBounds(
  workflow: WorkflowDefinition,
  bounds: readonly RunBound[],
  runners: PermissionRunners,
): BoundedWorkflow {
  if (bounds.length === 0) {
    return { workflow, errors: [], findings: [] };
  }
  const errors: string[] = [];
  const findings: PermissionFinding[] = [];
  const everywhere = bounds
    .filter((b) => b.step === undefined)
    .reduce<PermissionLevel | undefined>(
      (lowest, b) =>
        lowest === undefined || PERMISSION_ORDER.indexOf(b.level) < PERMISSION_ORDER.indexOf(lowest)
          ? b.level
          : lowest,
      undefined,
    );
  for (const named of bounds.filter((b) => b.step !== undefined)) {
    const target = workflow.steps.find((s) => s.id === named.step);
    if (target === undefined) {
      errors.push(`--permissions: the workflow has no step "${named.step}"`);
    } else if (!takesLevel(target, workflow)) {
      errors.push(
        `--permissions: step "${named.step}" is not an agent step, so it has no permissions to bound`,
      );
    }
  }

  const steps = workflow.steps.map((step) => {
    if (!takesLevel(step, workflow)) {
      return step;
    }
    const own = bounds.filter((b) => b.step === step.id).map((b) => b.level);
    const all = [...own, ...(everywhere === undefined ? [] : [everywhere])];
    let result = step;
    for (const bound of all) {
      const bounded = applyBound(result.permissions, bound);
      if (bounded.changed && bounded.permissions !== undefined) {
        result = { ...result, permissions: bounded.permissions };
      }
    }
    if (all.length > 0 && result === step && effectiveLevel(step.permissions).kind === 'default') {
      findings.push({ severity: 'note', code: 'bound_no_effect', stepId: step.id });
    }
    if (result !== step && result.permissions?.level !== undefined) {
      const chain = chainOf(result, workflow, runners);
      for (const miss of unsupportedBy(
        result.permissions.level,
        chain.map(({ name, runner }) => ({ name, capabilities: permissionCapabilitiesOf(runner) })),
      )) {
        errors.push(
          `--permissions: runner "${miss.runner}" of step "${step.id}" cannot hold the level "${result.permissions.level}"`,
        );
      }
    }
    return result;
  });
  const roles =
    everywhere === undefined || workflow.owners === undefined
      ? workflow.roles
      : Object.fromEntries(
          Object.entries(workflow.roles).map(([name, role]) => {
            if (!Object.hasOwn(workflow.owners ?? {}, name)) {
              return [name, role];
            }
            const effective = resolvePermissions({
              ...(role.permissions === undefined ? {} : { role: role.permissions }),
              ...(workflow.defaultPermissions === undefined ? {} : { defaults: workflow.defaultPermissions }),
            });
            const bounded = applyBound(effective, everywhere);
            return bounded.changed && bounded.permissions !== undefined
              ? [name, { ...role, permissions: bounded.permissions }]
              : [name, role];
          }),
        );
  return { workflow: { ...workflow, roles, steps }, errors, findings: dropDuplicateFacts(findings) };
}

/**
 * The ids of the steps at `read` whose result nothing will check, because `projectDir` is in no git repository
 * (specs/quick-run, AC-15). A step in a worktree is not among them: it cannot run there at all.
 */
export async function uncheckedReadSteps(
  workflow: WorkflowDefinition,
  projectDir: string,
): Promise<readonly string[]> {
  const isolated = new Set<string>();
  const unchecked: string[] = [];
  for (const step of new DagBuilder().build(workflow)) {
    if (!runsInProject(step, isolated)) {
      isolated.add(step.id);
    } else if (!isShellStep(step) && step.permissions?.level === Level.Read) {
      unchecked.push(step.id);
    }
  }
  return unchecked.length === 0 || (await inRepository(projectDir)) ? [] : unchecked;
}
