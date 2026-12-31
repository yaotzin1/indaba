import type { Described, Guard, GuardBaseline, GuardCheckContext, GuardDefinition } from '@indaba/core';
import { GuardResult, isBaselineCapableGuard } from '@indaba/core';
import { DiffWithinScopeGuard } from './diff-within-scope-guard.js';
import { FrozenGuard } from './frozen-guard.js';
import { GitDiffEmptyGuard } from './git-diff-empty-guard.js';
import { ReplyIsJsonGuard } from './reply-is-json-guard.js';

export interface GuardCheckOptions {
  readonly baseline?: GuardBaseline;
  readonly context?: GuardCheckContext;
}

export class GuardRegistry {
  private readonly guards = new Map<string, Guard>();

  constructor(guards: readonly Guard[] = []) {
    for (const guard of guards) {
      this.register(guard);
    }
  }

  static withDefaults(): GuardRegistry {
    return new GuardRegistry([
      new GitDiffEmptyGuard(),
      new DiffWithinScopeGuard(),
      new FrozenGuard(),
      new ReplyIsJsonGuard(),
    ]);
  }

  /** A later registration of the same type replaces the earlier one. */
  register(guard: Guard): this {
    this.guards.set(guard.type, guard);
    return this;
  }

  has(type: string): boolean {
    return this.guards.has(type);
  }

  /** True when the guard of this type judges the step's reply. */
  readsReply(type: string): boolean {
    return this.guards.get(type)?.readsReply === true;
  }

  types(): readonly string[] {
    return [...this.guards.keys()];
  }

  /** Each guard type with its description, `""` when it has none, in the order they were registered. */
  describe(): readonly Described[] {
    return [...this.guards.values()].map((guard) => ({
      name: guard.type,
      description: guard.description ?? '',
    }));
  }

  /** Captures a pre-Attempt-1 baseline when the registered guard implements `BaselineCapableGuard`. */
  async prepare(definition: GuardDefinition, workdir: string): Promise<GuardBaseline | undefined> {
    const guard = this.guards.get(definition.type);
    if (guard === undefined || !isBaselineCapableGuard(guard)) {
      return undefined;
    }
    return await guard.prepare(definition, workdir);
  }

  async check(
    definition: GuardDefinition,
    workdir: string,
    options?: GuardCheckOptions,
  ): Promise<GuardResult> {
    const guard = this.guards.get(definition.type);
    if (guard === undefined) {
      return GuardResult.fail(`No implementation registered for guard "${definition.type}".`);
    }
    if (isBaselineCapableGuard(guard) && options?.baseline !== undefined) {
      return await guard.checkWithBaseline(definition, workdir, options.baseline, options.context);
    }
    return await guard.check(definition, workdir, options?.context);
  }
}
