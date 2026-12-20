import { createHash } from 'node:crypto';
import {
  DagBuilder,
  MAX_INSTANCE_ID_LENGTH,
  type StepDefinition,
  type WorkflowDefinition,
  WorkflowValidationError,
} from '@indaba/core';

const STEP_ID = /^[A-Za-z0-9_-]+$/;

/** JSON with sorted keys and no white space, so two equal definitions give the same bytes (specs/step-fanout, AC-06). */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(',')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Readonly<Record<string, unknown>>;
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** The SHA-256 of the canonical JSON of a value, as hex. */
export function digestOf(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

export interface AddedSteps {
  /** The ids of the steps now in the graph for this expansion, in order. */
  readonly ids: readonly string[];
  /** The ids that were already in the graph and are kept (a retry's unchanged, completed instances). */
  readonly kept: readonly string[];
  /** The ids removed from the graph because the new expansion no longer has them. */
  readonly removed: readonly string[];
}

/**
 * The step graph of one run, which grows when a step is expanded (specs/step-fanout, AC-05, AC-08). `workflow` is a value whose
 * `steps` reads the current graph each time, so a component that holds it sees the steps added later. Nothing changes unless
 * the whole new graph is valid: a refused expansion leaves the graph as it was.
 */
export class LiveGraph {
  private readonly declared: readonly StepDefinition[];
  private readonly added = new Map<string, StepDefinition>();
  /** Steps whose dependencies were widened to wait for an expansion, by the expanded step. */
  private readonly widened = new Map<string, readonly string[]>();
  private readonly expansions = new Map<string, readonly string[]>();
  readonly workflow: WorkflowDefinition;

  constructor(
    declared: WorkflowDefinition,
    private readonly dag: DagBuilder = new DagBuilder(),
  ) {
    this.declared = declared.steps;
    const read = (): readonly StepDefinition[] => this.steps();
    this.workflow = {
      ...declared,
      get steps(): readonly StepDefinition[] {
        return read();
      },
    };
  }

  /** Declared steps, then added ones, each with the dependencies an expansion gave it. */
  steps(): readonly StepDefinition[] {
    const all = [...this.declared, ...this.added.values()];
    const extra = new Map<string, string[]>();
    for (const [expanded, ids] of this.expansions) {
      for (const dependant of this.widened.get(expanded) ?? []) {
        extra.set(dependant, [...(extra.get(dependant) ?? []), ...ids]);
      }
    }
    return all.map((step) => {
      const more = extra.get(step.id);
      return more === undefined
        ? step
        : { ...step, dependsOn: [...step.dependsOn, ...more.filter((id) => !step.dependsOn.includes(id))] };
    });
  }

  /** The graph in dependency order. */
  order(): readonly StepDefinition[] {
    return this.dag.build(this.workflow);
  }

  has(id: string): boolean {
    return this.steps().some((step) => step.id === id);
  }

  ids(): ReadonlySet<string> {
    return new Set(this.steps().map((step) => step.id));
  }

  /** The ids the expanded step added, in order; empty when it has not been expanded. */
  addedBy(expandedId: string): readonly string[] {
    return this.expansions.get(expandedId) ?? [];
  }

  /**
   * Adds the steps of an expansion, or replaces an earlier one. `keep` names ids of the earlier expansion to keep when the new
   * definition of that id is the same in canonical JSON; the others are dropped. Throws a `WorkflowValidationError` with the
   * reasons and changes nothing when the result is not valid: an id that is too long, taken or malformed, more steps than
   * `maxSteps`, a dependency that does not exist, or a cycle.
   */
  expand(
    expandedId: string,
    steps: readonly StepDefinition[],
    maxSteps: number,
    keep: ReadonlySet<string>,
  ): AddedSteps {
    const previous = this.expansions.get(expandedId) ?? [];
    const problems: string[] = [];
    if (steps.length > maxSteps) {
      problems.push(
        `the expansion of "${expandedId}" adds ${steps.length} steps and at most ${maxSteps} are allowed`,
      );
    }
    const taken = new Set([...this.ids()].filter((id) => !previous.includes(id)));
    const seen = new Set<string>();
    for (const step of steps) {
      if (!STEP_ID.test(step.id) || step.id.length > MAX_INSTANCE_ID_LENGTH) {
        problems.push(
          `the step id "${step.id}" must be 1 to ${MAX_INSTANCE_ID_LENGTH} characters from A-Z, a-z, 0-9, _ and -`,
        );
      } else if (taken.has(step.id) || seen.has(step.id)) {
        problems.push(`the step id "${step.id}" is already a step of the run`);
      }
      seen.add(step.id);
      for (const dependency of step.dependsOn) {
        if (
          !taken.has(dependency) &&
          !seen.has(dependency) &&
          !steps.some((other) => other.id === dependency)
        ) {
          problems.push(`step "${step.id}" depends on "${dependency}", which is not a step of the run`);
        }
      }
    }
    if (problems.length > 0) {
      throw new WorkflowValidationError(problems);
    }

    const kept: string[] = [];
    const nextAdded = new Map(this.added);
    for (const id of previous) {
      const next = steps.find((step) => step.id === id);
      const old = this.added.get(id);
      if (
        keep.has(id) &&
        next !== undefined &&
        old !== undefined &&
        canonicalJson(old) === canonicalJson(next)
      ) {
        kept.push(id);
      } else {
        nextAdded.delete(id);
      }
    }
    for (const step of steps) {
      if (!kept.includes(step.id)) {
        nextAdded.set(step.id, step);
      }
    }
    const removed = previous.filter((id) => !steps.some((step) => step.id === id));

    // Check the whole new graph before anything is committed: ordering fails on a cycle or an unknown dependency.
    const dependants = this.dependantsOf(expandedId);
    const trial = new LiveGraph({ ...this.workflow, steps: this.declared }, this.dag);
    trial.commit(
      nextAdded,
      new Map(this.expansions).set(
        expandedId,
        steps.map((s) => s.id),
      ),
      new Map(this.widened).set(expandedId, dependants),
    );
    trial.order();

    this.commit(
      nextAdded,
      new Map(this.expansions).set(
        expandedId,
        steps.map((s) => s.id),
      ),
      new Map(this.widened).set(expandedId, dependants),
    );
    return { ids: steps.map((step) => step.id), kept, removed };
  }

  private commit(
    added: ReadonlyMap<string, StepDefinition>,
    expansions: ReadonlyMap<string, readonly string[]>,
    widened: ReadonlyMap<string, readonly string[]>,
  ): void {
    this.added.clear();
    for (const [id, step] of added) {
      this.added.set(id, step);
    }
    this.expansions.clear();
    for (const [id, ids] of expansions) {
      this.expansions.set(id, ids);
    }
    this.widened.clear();
    for (const [id, ids] of widened) {
      this.widened.set(id, ids);
    }
  }

  /** The steps that name `id` in their own dependencies, not counting steps an expansion added for it. */
  private dependantsOf(id: string): readonly string[] {
    const own = new Set(this.addedBy(id));
    return [...this.declared, ...this.added.values()]
      .filter((step) => step.dependsOn.includes(id) && !own.has(step.id))
      .map((step) => step.id);
  }
}
