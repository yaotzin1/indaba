import type { StepDefinition } from './model.js';

/** An item's id: it reaches step ids, worktree names and globs, so it is the only field allowed in a scope (C-04). */
export const FANOUT_ITEM_ID = /^[a-z0-9-]{1,48}$/;
/** The longest id an instance may have (AC-02). */
export const MAX_INSTANCE_ID_LENGTH = 64;
/** The cap on instances when nothing sets one (AC-02b). */
export const DEFAULT_MAX_FAN_OUT = 8;

const ITEM_REFERENCE = /\$\{\{\s*item\.([A-Za-z0-9_-]+)\s*\}\}/g;

export type FanOutItem = Readonly<Record<string, string>>;

/** The `item` fields a string refers to, in order of first reference. */
export function itemFieldsIn(value: string): readonly string[] {
  const found: string[] = [];
  for (const match of value.matchAll(ITEM_REFERENCE)) {
    const name = match[1] ?? '';
    if (!found.includes(name)) {
      found.push(name);
    }
  }
  return found;
}

/** Every `${{ item.<field> }}` a template's text fields refer to, with where it sits. */
export function itemReferences(
  template: StepDefinition,
): readonly { readonly where: ItemPlace; readonly field: string }[] {
  const places: readonly (readonly [ItemPlace, readonly string[]])[] = [
    ['goal', [template.goal]],
    ['input_artifacts', template.inputArtifacts],
    ['outputs', template.outputs],
    ['touches', template.touches ?? []],
    ['context.files', template.context?.files ?? []],
    ['permissions.fs.write', template.permissions?.fsWrite ?? []],
    ['guards.paths', template.guards.flatMap((guard) => guard.paths)],
  ];
  return places.flatMap(([where, values]) =>
    values.flatMap((value) => itemFieldsIn(value).map((field) => ({ where, field }))),
  );
}

export type ItemPlace =
  | 'goal'
  | 'input_artifacts'
  | 'outputs'
  | 'touches'
  | 'context.files'
  | 'permissions.fs.write'
  | 'guards.paths';

/** Where only `item.id` is allowed, so an agent-written field cannot widen a write or guard boundary (AC-03, C-04). */
const ID_ONLY: ReadonlySet<ItemPlace> = new Set(['permissions.fs.write', 'guards.paths']);

/** The placeholders of a template that break AC-03, as messages naming the step and the field. */
export function templateErrors(template: StepDefinition): readonly string[] {
  return itemReferences(template)
    .filter((reference) => ID_ONLY.has(reference.where) && reference.field !== 'id')
    .map(
      (reference) =>
        `step "${template.id}": \${{ item.${reference.field} }} is not allowed in ${reference.where}; only \${{ item.id }} may set a write scope or a guard path`,
    );
}

/**
 * Checks a list the engine has already parsed (AC-01, AC-02, AC-03): an array of maps with a valid, unique `id` and string
 * fields, at most `maxItems` long and carrying every field in `placeholders`.
 */
export function validateItems(
  value: unknown,
  placeholders: readonly string[],
  maxItems: number = DEFAULT_MAX_FAN_OUT,
): { readonly items: readonly FanOutItem[] } | { readonly errors: readonly string[] } {
  if (!Array.isArray(value)) {
    return { errors: ['the list must be an array of items'] };
  }
  if (value.length > maxItems) {
    return { errors: [`the list has ${value.length} items and at most ${maxItems} are allowed`] };
  }
  const errors: string[] = [];
  const items: FanOutItem[] = [];
  const seen = new Set<string>();
  value.forEach((entry: unknown, index) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      errors.push(`item ${index} must be a map`);
      return;
    }
    const fields: Record<string, string> = {};
    for (const [key, field] of Object.entries(entry)) {
      if (typeof field !== 'string') {
        errors.push(`item ${index}: the field "${key}" must be a string`);
        continue;
      }
      fields[key] = field;
    }
    const id = fields['id'];
    if (id === undefined || !FANOUT_ITEM_ID.test(id)) {
      errors.push(`item ${index}: "id" must be 1 to 48 characters from a-z, 0-9 and -`);
      return;
    }
    if (seen.has(id)) {
      errors.push(`item ${index}: the id "${id}" is used twice`);
      return;
    }
    seen.add(id);
    for (const name of placeholders) {
      if (!Object.hasOwn(fields, name)) {
        errors.push(`item "${id}" has no field "${name}", which the step refers to`);
      }
    }
    items.push(fields);
  });
  return errors.length > 0 ? { errors } : { items };
}

/** The id of an instance, or the reason it cannot be one (AC-02). */
export function instanceId(
  template: string,
  item: FanOutItem,
  taken: ReadonlySet<string>,
): { readonly id: string } | { readonly error: string } {
  const id = `${template}-${item['id'] ?? ''}`;
  if (id.length > MAX_INSTANCE_ID_LENGTH) {
    return { error: `the instance id "${id}" is longer than ${MAX_INSTANCE_ID_LENGTH} characters` };
  }
  if (taken.has(id)) {
    return { error: `the instance id "${id}" is already a step of the run` };
  }
  return { id };
}

const fill = (value: string, item: FanOutItem): string =>
  value.replace(ITEM_REFERENCE, (match, field: string) =>
    Object.hasOwn(item, field) ? (item[field] ?? match) : match,
  );

/** The same, for a write scope or a guard path: only `item.id` is filled, whatever else the text names (C-04). */
const fillId = (value: string, item: FanOutItem): string =>
  value.replace(ITEM_REFERENCE, (match, field: string) => (field === 'id' ? (item['id'] ?? match) : match));

/**
 * One instance of a template for one item: `item` placeholders are replaced in the fields AC-03 names, `forEach` is dropped
 * and the instance keeps the template's dependencies and never depends on another instance (AC-04).
 */
export function instantiate(template: StepDefinition, item: FanOutItem, id: string): StepDefinition {
  const { forEach: _forEach, ...rest } = template;
  const permissions = template.permissions;
  return {
    ...rest,
    id,
    goal: fill(template.goal, item),
    inputArtifacts: template.inputArtifacts.map((value) => fill(value, item)),
    outputs: template.outputs.map((value) => fill(value, item)),
    ...(template.touches !== undefined
      ? { touches: template.touches.map((value) => fill(value, item)) }
      : {}),
    ...(template.context?.files !== undefined
      ? { context: { ...template.context, files: template.context.files.map((value) => fill(value, item)) } }
      : {}),
    ...(permissions !== undefined
      ? { permissions: { ...permissions, fsWrite: permissions.fsWrite.map((value) => fillId(value, item)) } }
      : {}),
    guards: template.guards.map((guard) => ({
      ...guard,
      paths: guard.paths.map((value) => fillId(value, item)),
    })),
  };
}
