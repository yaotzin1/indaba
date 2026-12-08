import { modelsDiffer } from '../observability/models.js';
import type { StepView } from '../web-contract/index.js';

/** One agent call that ran another model than the one asked for (specs/model-mismatch-notice, AC-01). */
export interface ModelNotice {
  /** The debate participant (its role), when the call was part of a debate. */
  readonly participant: string | undefined;
  readonly runner: string;
  readonly requested: string;
  readonly ran: string;
  /** The call's span, so a front end can place the notice under that call's block. */
  readonly spanId: string;
}

/**
 * Every agent call of a step whose tool ran another model than the one asked for, in the order of `step.runners`.
 * Indaba does not change the tool to get the model asked for: it says so (rule "Agent tools are used as they are").
 * Pure: the same view gives the same notices.
 */
export function modelNotices(step: StepView): readonly ModelNotice[] {
  const notices: ModelNotice[] = [];
  for (const runner of step.runners) {
    const requested = runner.requestedModel;
    const ran = runner.model;
    if (
      runner.operation === 'invoke_agent' &&
      requested !== undefined &&
      ran !== undefined &&
      modelsDiffer(requested, ran)
    ) {
      notices.push({
        participant: runner.participant,
        runner: runner.name,
        requested,
        ran,
        spanId: runner.spanId,
      });
    }
  }
  return notices;
}

/** One line, such as `agent2: asked for haiku; claude-code ran claude-sonnet-5-5`. The caller makes it printable. */
export function formatModelNotice(notice: ModelNotice): string {
  const text = `asked for ${notice.requested}; ${notice.runner} ran ${notice.ran}`;
  return notice.participant === undefined ? text : `${notice.participant}: ${text}`;
}
