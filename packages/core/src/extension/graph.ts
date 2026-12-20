import type { StepDefinition, WorkflowDefinition } from '../workflow/model.js';
import type { StepStatus } from '../workflow/state.js';

/** The steps an expander adds to the run's graph when the step it expands becomes ready (specs/step-fanout, AC-08). */
export interface Expansion {
  readonly steps: readonly StepDefinition[];
}

/** What an expander may know and ask for. It gets no clock and no randomness, so an expansion is deterministic (AC-13). */
export interface ExpansionContext {
  readonly workflow: WorkflowDefinition;
  /** Reads a declared artifact, at most 1 MiB; an undeclared key gives `undefined` (AC-12). */
  readonly readArtifact: (key: string) => Promise<string | undefined>;
  /** The most steps one expansion may add (AC-02b). The engine enforces it for every expander. */
  readonly maxSteps: number;
  /** Ids already in the run's graph. */
  readonly existingIds: ReadonlySet<string>;
  /** What an earlier expansion of the same step added, with each step's status (AC-06, AC-09). */
  readonly previous: readonly { readonly step: StepDefinition; readonly status: StepStatus }[];
  readonly signal: AbortSignal;
}

/**
 * Grows a run's graph when a step becomes ready. Register one with `PluginHost.registerGraphExpander`; the built-in
 * `for_each` is one, with no access a plugin's expander lacks (specs/step-fanout, AC-09).
 */
export interface GraphExpander {
  readonly name: string;
  /** `null` when this expander does not expand `step`; the first expander that does not return `null` wins. */
  expand(step: StepDefinition, context: ExpansionContext): Promise<Expansion | null>;
}
