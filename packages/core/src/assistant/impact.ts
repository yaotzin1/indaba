/**
 * Which proposed edits a person must accept one by one (specs/workflow-assistant, AC-13). The class is decided by the
 * program from the edit and the draft just before it, never from the model's words: the edit's `reason` is not read.
 *
 * The edit is applied to a copy of the draft, and what an agent may do, what runs and what is checked are compared
 * before and after. That finds a change however it is nested, and whether a step gets it from its own block, its role
 * or `defaults`. Where in doubt, an edit is marked: a needless mark costs a click, a missing one costs the protection.
 */

import type { JsonObject, JsonValue } from '../web-contract/api.js';
import type { ProposedEdit } from './reply.js';

/** `gate_approves` has no field until `review-gate` is implemented; nothing produces it yet. */
export type ImpactReason =
  | 'permissions'
  | 'mcp'
  | 'shell_command'
  | 'runner'
  | 'guard_changed'
  | 'arbiter'
  | 'isolation'
  | 'gate_approves';

const REASON_ORDER: readonly ImpactReason[] = [
  'permissions',
  'mcp',
  'shell_command',
  'runner',
  'guard_changed',
  'arbiter',
  'isolation',
  'gate_approves',
];

const ARTIFACT = /\$\{\{\s*artifacts\.([A-Za-z0-9_-]+)\s*\}\}/g;

function isObject(value: JsonValue | undefined): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isList(value: JsonValue | undefined): value is readonly JsonValue[] {
  return Array.isArray(value);
}

/** An own property; a `null` is absent, as the parser reads it. */
function get(value: JsonValue | undefined, key: string): JsonValue | undefined {
  if (!isObject(value) || !Object.hasOwn(value, key)) {
    return undefined;
  }
  return value[key] ?? undefined;
}

const items = (value: JsonValue | undefined): readonly JsonValue[] => {
  if (value === undefined) {
    return [];
  }
  return isList(value) ? value : [value];
};

/** The same text for equal data, whatever the order of its keys. Iterative depth is bounded by the caller's JSON. */
function stable(value: JsonValue | undefined): string {
  if (value === undefined) {
    return '';
  }
  if (isList(value)) {
    return `[${value.map(stable).join(',')}]`;
  }
  if (isObject(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

// Applying an edit to plain data.

type Path = readonly (string | number)[];

/** The node with `path` set to `value`; a `null` or missing part is created, a path through a value changes nothing. */
function setIn(node: JsonValue | undefined, path: Path, value: JsonValue): JsonValue {
  const [part, ...rest] = path;
  if (part === undefined) {
    return value;
  }
  const base = node ?? (typeof part === 'number' ? [] : {});
  if (typeof part === 'number' && isList(base)) {
    // An index past the end appends: padding the list would let an edit ask for any amount of memory.
    const at = Math.min(part, base.length);
    const copy = [...base];
    copy[at] = setIn(base[at], rest, value);
    return copy;
  }
  if (typeof part === 'string' && isObject(base)) {
    return { ...base, [part]: setIn(Object.hasOwn(base, part) ? base[part] : undefined, rest, value) };
  }
  return base;
}

function removeIn(node: JsonValue, path: Path): JsonValue {
  const [part, ...rest] = path;
  if (typeof part === 'number' && isList(node)) {
    const child = node[part];
    if (child === undefined) {
      return node;
    }
    return rest.length === 0
      ? node.filter((_, i) => i !== part)
      : node.map((item, i) => (i === part ? removeIn(child, rest) : item));
  }
  if (typeof part === 'string' && isObject(node) && Object.hasOwn(node, part)) {
    const entries = Object.entries(node);
    return Object.fromEntries(
      rest.length === 0
        ? entries.filter(([key]) => key !== part)
        : entries.map(([key, item]) => [key, key === part ? removeIn(item, rest) : item]),
    );
  }
  return node;
}

function apply(draft: JsonValue, edit: ProposedEdit): JsonValue {
  switch (edit.op) {
    case 'set':
      return setIn(draft, edit.path, edit.value);
    case 'remove':
      return removeIn(draft, edit.path);
    case 'addStep':
      return setIn(draft, ['steps'], [...items(get(draft, 'steps')), edit.step]);
    case 'removeStep': {
      const steps = items(get(draft, 'steps'));
      const at = steps.findIndex((step) => get(step, 'id') === edit.id);
      return at < 0
        ? draft
        : setIn(
            draft,
            ['steps'],
            steps.filter((_, i) => i !== at),
          );
    }
    case 'moveStep':
      return draft;
  }
}

// What the draft allows, runs and checks.

interface StepFacts {
  readonly runner: string;
  readonly agent: JsonValue | undefined;
  readonly permissions: JsonValue | undefined;
  /** Whether the step itself names a runner or an agent, as opposed to taking its role's. */
  readonly ownRunner: boolean;
  readonly mcp: string;
  readonly commands: string;
  readonly isolated: boolean;
  readonly arbiter: string;
  readonly guards: readonly string[];
}

/** `${{ artifacts.name }}` expanded, so that changing a path an artifact names counts as changing its use. */
function expand(draft: JsonValue, value: JsonValue): JsonValue {
  if (typeof value !== 'string') {
    return value;
  }
  const artifacts = get(draft, 'artifacts');
  return value.replace(ARTIFACT, (match, name: string) => {
    const found = get(artifacts, name);
    return typeof found === 'string' ? found : match;
  });
}

/** A guard as it acts: its paths expanded, and the default of the input that supplies its waivers. */
function guardFacts(draft: JsonValue, guard: JsonValue): string {
  const waiver = get(guard, 'waive_from_input');
  const waived = typeof waiver === 'string' ? get(get(get(draft, 'inputs'), waiver), 'default') : undefined;
  const paths = items(get(guard, 'paths')).map((path) => expand(draft, path));
  return `${stable(guard)}|${stable(paths)}|${stable(waived)}`;
}

const names = (value: JsonValue | undefined): readonly string[] => items(value).map(stable);

function stepFacts(draft: JsonValue, step: JsonValue): StepFacts {
  const roleName = get(step, 'role');
  const role = typeof roleName === 'string' ? get(get(draft, 'roles'), roleName) : undefined;
  const mcp = [...new Set([...names(get(role, 'mcp')), ...names(get(step, 'mcp'))])].sort();
  const commands = items(get(step, 'commands')).map((command) => expand(draft, command));
  return {
    runner: stable(get(step, 'runner') ?? get(role, 'runner')),
    agent: get(step, 'agent') ?? get(role, 'agent'),
    permissions:
      get(step, 'permissions') ?? get(role, 'permissions') ?? get(get(draft, 'defaults'), 'permissions'),
    ownRunner: get(step, 'runner') !== undefined || get(step, 'agent') !== undefined,
    mcp: mcp.join(','),
    commands: commands.length === 0 ? '' : stable(commands),
    isolated: get(step, 'isolation') === 'git_worktree',
    arbiter: stable(get(step, 'arbiter')),
    guards: items(get(step, 'guards')).map((guard) => guardFacts(draft, guard)),
  };
}

/** The entries of `before` that `after` no longer has, counting repeats. */
function missing(before: readonly string[], after: readonly string[]): boolean {
  const left = [...after];
  return before.some((entry) => {
    const at = left.indexOf(entry);
    if (at < 0) {
      return true;
    }
    left.splice(at, 1);
    return false;
  });
}

type Add = (reason: ImpactReason) => void;

/** A changed agent is a changed runner; a changed `command` of it is also a program that will be started. */
function compareAgent(before: JsonValue | undefined, after: JsonValue | undefined, add: Add): void {
  if (stable(before) === stable(after)) {
    return;
  }
  add('runner');
  const command = get(after, 'command');
  if (command !== undefined && stable(command) !== stable(get(before, 'command'))) {
    add('shell_command');
  }
}

function compareSteps(draft: JsonValue, next: JsonValue, add: Add): void {
  const waiting = new Map<string, JsonValue[]>();
  for (const step of items(get(draft, 'steps'))) {
    const id = stable(get(step, 'id'));
    waiting.set(id, [...(waiting.get(id) ?? []), step]);
  }
  for (const step of items(get(next, 'steps'))) {
    const old = waiting.get(stable(get(step, 'id')))?.shift();
    const now = stepFacts(next, step);
    if (old === undefined) {
      // A new step: what it brings itself is marked, and full access however it gets it.
      if (now.ownRunner) {
        add('runner');
        compareAgent(undefined, get(step, 'agent'), add);
      }
      if (get(now.permissions, 'level') === 'full') {
        add('permissions');
      }
      if (get(step, 'mcp') !== undefined && items(get(step, 'mcp')).length > 0) {
        add('mcp');
      }
      if (now.commands !== '') {
        add('shell_command');
      }
      continue;
    }
    const was = stepFacts(draft, old);
    if (was.runner !== now.runner) {
      add('runner');
    }
    compareAgent(was.agent, now.agent, add);
    if (stable(was.permissions) !== stable(now.permissions)) {
      add('permissions');
    }
    if (was.mcp !== now.mcp) {
      add('mcp');
    }
    if (was.commands !== now.commands) {
      add('shell_command');
    }
    if (missing(was.guards, now.guards)) {
      add('guard_changed');
    }
    if (was.isolated && !now.isolated) {
      add('isolation');
    }
    if (was.arbiter !== '' && was.arbiter !== now.arbiter) {
      add('arbiter');
    }
  }
  // Removed steps take their guards, their commands (a test run is often a step of its own) and their arbiter with them.
  for (const step of [...waiting.values()].flat()) {
    if (items(get(step, 'guards')).length > 0) {
      add('guard_changed');
    }
    const gone = stepFacts(draft, step);
    if (gone.commands !== '') {
      add('shell_command');
    }
    if (gone.arbiter !== '') {
      add('arbiter');
    }
  }
}

function compareShared(draft: JsonValue, next: JsonValue, add: Add): void {
  const roles = get(next, 'roles');
  if (isObject(roles)) {
    for (const [name, role] of Object.entries(roles)) {
      const old = get(get(draft, 'roles'), name);
      if (stable(get(old, 'runner')) !== stable(get(role, 'runner'))) {
        add('runner');
      }
      compareAgent(get(old, 'agent'), get(role, 'agent'), add);
      if (stable(get(old, 'permissions')) !== stable(get(role, 'permissions'))) {
        add('permissions');
      }
      if (stable(get(old, 'mcp')) !== stable(get(role, 'mcp'))) {
        add('mcp');
      }
    }
  }
  if (
    stable(get(get(draft, 'defaults'), 'permissions')) !== stable(get(get(next, 'defaults'), 'permissions'))
  ) {
    add('permissions');
  }
  const servers = get(next, 'mcp_servers');
  if (stable(get(draft, 'mcp_servers')) !== stable(servers)) {
    add('mcp');
    for (const [name, server] of isObject(servers) ? Object.entries(servers) : []) {
      const old = get(get(draft, 'mcp_servers'), name);
      if (get(server, 'command') !== undefined && stable(old) !== stable(server)) {
        add('shell_command');
      }
    }
  }
}

/**
 * Whether the edit names or carries a `permissions` block or an `arbiter`. Writing one is marked even when it repeats
 * what is there.
 */
function writtenKeys(edit: ProposedEdit, add: Add): void {
  const mark = (key: string | number): void => {
    if (key === 'permissions' || key === 'arbiter') {
      add(key);
    }
  };
  let written: JsonValue | undefined;
  if (edit.op === 'set' || edit.op === 'remove') {
    for (const part of edit.path) {
      mark(part);
    }
    written = edit.op === 'set' ? edit.value : undefined;
  } else if (edit.op === 'addStep') {
    written = edit.step;
  }
  const open: (JsonValue | undefined)[] = [written];
  while (open.length > 0) {
    const value = open.pop();
    if (isList(value)) {
      for (const item of value) {
        open.push(item);
      }
    } else if (isObject(value)) {
      for (const [key, item] of Object.entries(value)) {
        if (item !== null) {
          mark(key);
          open.push(item);
        }
      }
    }
  }
}

/**
 * AC-13: whether an edit is high-impact, against `draftBefore`, the plain data of the draft after the earlier edits. The
 * reasons come in a fixed order, for a front end to put in words.
 */
export function classifyEdit(
  edit: ProposedEdit,
  draftBefore: JsonValue,
): { readonly highImpact: boolean; readonly reasons: readonly ImpactReason[] } {
  const found = new Set<ImpactReason>();
  const add: Add = (reason) => {
    found.add(reason);
  };
  const next = apply(draftBefore, edit);
  writtenKeys(edit, add);
  compareShared(draftBefore, next, add);
  compareSteps(draftBefore, next, add);
  const reasons = REASON_ORDER.filter((reason) => found.has(reason));
  return { highImpact: reasons.length > 0, reasons };
}
