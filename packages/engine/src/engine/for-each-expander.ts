import {
  type Expansion,
  type ExpansionContext,
  type GraphExpander,
  instanceId,
  instantiate,
  itemReferences,
  type StepDefinition,
  validateItems,
} from '@indaba/core';
import { parse } from 'yaml';

/**
 * The built-in `for_each` (specs/step-fanout, AC-01 to AC-03, AC-09): it reads the list a step declared, checks it and returns
 * one instance per item. It reaches the run only through `ExpansionContext`, as a plugin's expander does.
 */
export class ForEachExpander implements GraphExpander {
  readonly name = 'for_each';

  async expand(step: StepDefinition, context: ExpansionContext): Promise<Expansion | null> {
    const key = step.forEach;
    if (key === undefined) {
      return null;
    }
    const text = await context.readArtifact(key);
    if (text === undefined) {
      throw new Error(`The list "${key}" for step "${step.id}" is missing or not a declared artifact.`);
    }
    let value: unknown;
    try {
      value = parse(text);
    } catch {
      throw new Error(`The list "${key}" for step "${step.id}" is neither valid JSON nor valid YAML.`);
    }
    const fields = [...new Set(itemReferences(step).map((reference) => reference.field))];
    const checked = validateItems(value, fields, context.maxSteps);
    if ('errors' in checked) {
      throw new Error(`The list "${key}" for step "${step.id}" breaks a rule: ${checked.errors.join('; ')}.`);
    }
    const taken = new Set(context.existingIds);
    for (const earlier of context.previous) {
      taken.delete(earlier.step.id);
    }
    const steps: StepDefinition[] = [];
    for (const item of checked.items) {
      const named = instanceId(step.id, item, taken);
      if ('error' in named) {
        throw new Error(`Step "${step.id}": ${named.error}.`);
      }
      taken.add(named.id);
      steps.push(instantiate(step, item, named.id));
    }
    return { steps };
  }
}
