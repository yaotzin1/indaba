import type { Guard, GuardCheckContext, GuardDefinition } from '@indaba/core';
import { checkJsonReply, GuardResult, GuardType } from '@indaba/core';

/** The step's reply is one JSON object with the keys the workflow names (specs/reply-check). */
export class ReplyIsJsonGuard implements Guard {
  readonly type = GuardType.ReplyIsJson;
  readonly description = "The step's reply is one JSON object, with the top-level keys named in keys.";
  readonly readsReply = true;

  async check(guard: GuardDefinition, _workdir: string, context?: GuardCheckContext): Promise<GuardResult> {
    if (context?.reply === undefined) {
      return GuardResult.fail('There is no reply to check.');
    }
    const checked = checkJsonReply(context.reply, guard.keys ?? []);
    return checked.ok ? GuardResult.pass() : GuardResult.fail(checked.reason);
  }
}
