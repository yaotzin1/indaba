import { IndabaError } from '../errors/index.js';
import { runnerChain } from '../runner/index.js';
import {
  type AgentSpec,
  type ContextSpec,
  DEFAULT_CONTEXT_MAX_BYTES,
  type GuardDefinition,
  GuardType,
  PermissionLevel,
  roleOf,
  type StepDefinition,
  type WorkflowDefinition,
} from './model.js';

/**
 * The pure resolvers that decide what a step means. The run and `plan --explain` call these same functions, so an
 * explanation cannot drift from what a run does (specs/plan-explain, AC-04, AC-14).
 */

/** Which runners a speaker may use, in order, and what goes with them. */
export interface RunnerPlan {
  readonly names: readonly string[];
  readonly model: string | undefined;
  readonly agent: AgentSpec | undefined;
}

/** A role's own chain: used by every participant of a consensus. */
export function planForRole(workflow: WorkflowDefinition, roleName: string): RunnerPlan {
  const role = roleOf(workflow, roleName);
  return { names: runnerChain(role), model: role.model, agent: role.agent };
}

/**
 * The chain for a step's single speaker. A runner written on the step wins over the role's (the
 * role still supplies the model and, unless the step has its own, the agent).
 */
export function planForStep(step: StepDefinition, workflow: WorkflowDefinition): RunnerPlan {
  const role = step.role === undefined ? undefined : roleOf(workflow, step.role);
  if (step.runner !== undefined) {
    return {
      names: runnerChain({
        runner: step.runner,
        ...(step.fallbackRunners !== undefined ? { fallbackRunners: step.fallbackRunners } : {}),
      }),
      model: role?.model,
      agent: step.agent ?? role?.agent,
    };
  }
  if (role === undefined) {
    throw new IndabaError('Step has neither role nor runner.');
  }
  return { names: runnerChain(role), model: role.model, agent: step.agent ?? role.agent };
}

/**
 * The guards that will run: the declared ones, plus a scope guard implied by a `permissions` block (an empty
 * `fs.write` list means the step may change nothing). For a block that writes a level the implied guard is added **in
 * addition to** a declared one at `read` and `edit`, so a loose declared guard cannot weaken the author's
 * `fs.write`; at `full` none is added. A block with no level keeps today's rule: a declared guard replaces the
 * implied one (specs/agent-permissions, AC-04, AC-14).
 */
export function effectiveGuards(step: StepDefinition): readonly GuardDefinition[] {
  const permissions = step.permissions;
  if (permissions === undefined || permissions.level === PermissionLevel.Full) {
    return step.guards;
  }
  const declared = step.guards.some((g) => g.type === GuardType.DiffWithinScope);
  if (declared && permissions.level === undefined) {
    return step.guards;
  }
  return [...step.guards, { type: GuardType.DiffWithinScope, paths: permissions.fsWrite }];
}

/**
 * The limit, in seconds, for each call of a runner and each command of a step: the step's own, else the run's
 * `--timeout`, which is itself the default of 900 when the run was not given one (specs/step-stalls, AC-01).
 */
export function stepTimeoutSeconds(step: StepDefinition, runTimeoutSeconds: number): number {
  return step.timeoutSeconds ?? runTimeoutSeconds;
}

/** A step's `context` once the role's is folded in (specs/context-selection, AC-02). */
export interface ResolvedContextSpec {
  readonly files: readonly string[];
  readonly inlineArtifacts: boolean;
  readonly maxBytes: number;
}

/** Which layer wrote a key of a step's context: the step's own text, its role's, or Indaba's built-in default. */
export type ContextOrigin = 'file' | 'role' | 'fallback';

export interface ContextOrigins {
  readonly files: ContextOrigin;
  readonly inlineArtifacts: ContextOrigin;
  readonly maxBytes: ContextOrigin;
}

function roleContext(step: StepDefinition, workflow: WorkflowDefinition): ContextSpec | undefined {
  return step.role === undefined ? undefined : workflow.roles[step.role]?.context;
}

/**
 * The context a step's prompt gets. Each key the step writes overrides the role's; a key it omits comes from the role
 * (on a debate step, the primary `role`). Neither writes one: `undefined`, and the prompt is built as it always was
 * (specs/context-selection, AC-02).
 */
export function resolveStepContext(
  step: StepDefinition,
  workflow: WorkflowDefinition,
): ResolvedContextSpec | undefined {
  const own = step.context;
  const inherited = roleContext(step, workflow);
  if (own === undefined && inherited === undefined) {
    return undefined;
  }
  return {
    files: own?.files ?? inherited?.files ?? [],
    inlineArtifacts: own?.inlineArtifacts ?? inherited?.inlineArtifacts ?? false,
    maxBytes: own?.maxBytes ?? inherited?.maxBytes ?? DEFAULT_CONTEXT_MAX_BYTES,
  };
}

/** Where each key of `resolveStepContext` came from, for `plan --explain` (specs/context-selection, AC-08). */
export function contextOrigins(step: StepDefinition, workflow: WorkflowDefinition): ContextOrigins {
  const inherited = roleContext(step, workflow);
  const of = (key: keyof ContextSpec): ContextOrigin =>
    step.context?.[key] !== undefined ? 'file' : inherited?.[key] !== undefined ? 'role' : 'fallback';
  return { files: of('files'), inlineArtifacts: of('inlineArtifacts'), maxBytes: of('maxBytes') };
}
