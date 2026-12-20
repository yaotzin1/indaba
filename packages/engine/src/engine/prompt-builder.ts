import { type PromptByteBreakdown, type StepDefinition, utf8Bytes } from '@indaba/core';

/** What an attempt adds to the step's own text when its prompt is built. */
export interface PromptParts {
  readonly feedback?: string | undefined;
  /** The board's notes from earlier steps (specs/run-blackboard). */
  readonly digest?: string | undefined;
  readonly contract?: string | undefined;
  /** The text and path inputs the goal names, as data (specs/workflow-inputs, AC-10 and AC-11). */
  readonly inputs?: string | undefined;
  readonly ownership?: string | undefined;
  /** The selected context as a finished prompt section (specs/context-selection, AC-06); absent: none. */
  readonly contextSection?: string | undefined;
}

/**
 * Builds the prompt for an agent step. On a retry only the latest failure is injected, trimmed to
 * its tail: a full error history would pollute the context with already-fixed problems.
 */
export class PromptBuilder {
  static readonly FEEDBACK_LIMIT = 4000;

  /** `digest` is the board's notes from earlier steps (specs/run-blackboard); absent, the prompt is as it always was. */
  build(
    step: StepDefinition,
    feedback?: string,
    digest?: string,
    contract?: string,
    inputs?: string,
    ownership?: string,
  ): string {
    return this.buildWithBreakdown(step, { feedback, digest, contract, inputs, ownership }).prompt;
  }

  /**
   * The prompt and where its bytes went (specs/context-selection, AC-10). `goalBytes` is the role line and the goal;
   * `inputsBytes` the inputs section and the list of input artifacts; `contextBytes` the selected context;
   * `boardBytes` the board digest; `feedbackBytes` the failure of the last attempt. The rest of the total is the
   * scaffolding between them. With no `contextSection` the prompt is the one `build` has always made.
   */
  buildWithBreakdown(
    step: StepDefinition,
    given: PromptParts = {},
  ): { readonly prompt: string; readonly bytes: PromptByteBreakdown } {
    const { feedback, digest, contract, inputs, ownership, contextSection } = given;
    const head = `# Role: ${step.role ?? 'agent'}`;
    const goal = `## Goal\n${step.goal}`;
    const parts = [head, goal];
    // The text and path inputs the goal names, as data (specs/workflow-inputs, AC-10 and AC-11); absent, the prompt is as it was.
    if (inputs !== undefined) {
      parts.push(inputs);
    }
    if (contextSection !== undefined && contextSection !== '') {
      parts.push(contextSection);
    }

    const artifacts =
      step.inputArtifacts.length > 0
        ? `## Input artifacts (read these first)\n${this.bullets(step.inputArtifacts)}`
        : undefined;
    if (artifacts !== undefined) {
      parts.push(artifacts);
    }
    const board = digest === undefined ? undefined : `## The board: notes from earlier steps\n${digest}`;
    if (board !== undefined) {
      parts.push(board);
    }
    if (contract !== undefined) {
      parts.push(`## The split agreed with the steps that run beside yours
${contract}`);
    }
    if (ownership !== undefined && ownership.trim() !== '') {
      parts.push(`## Ownership request outcomes\n${ownership}`);
    }
    if (step.outputs.length > 0) {
      parts.push(`## Required outputs (create these files)\n${this.bullets(step.outputs)}`);
    }
    const failure =
      feedback !== undefined && feedback.trim() !== ''
        ? `## The previous attempt failed verification\nFix exactly this failure:\n\n\`\`\`\n${this.tail(feedback)}\n\`\`\``
        : undefined;
    if (failure !== undefined) {
      parts.push(failure);
    }
    const prompt = parts.join('\n\n');
    return {
      prompt,
      bytes: {
        totalBytes: utf8Bytes(prompt),
        goalBytes: utf8Bytes(`${head}\n\n${goal}`),
        inputsBytes: utf8Bytes(inputs) + utf8Bytes(artifacts),
        contextBytes: utf8Bytes(contextSection),
        boardBytes: utf8Bytes(board),
        transcriptBytes: 0,
        feedbackBytes: utf8Bytes(failure),
      },
    };
  }

  tail(text: string): string {
    const trimmed = text.trim();
    return trimmed.length <= PromptBuilder.FEEDBACK_LIMIT
      ? trimmed
      : `[...truncated...]\n${trimmed.slice(-PromptBuilder.FEEDBACK_LIMIT)}`;
  }

  private bullets(items: readonly string[]): string {
    return items.map((item) => `- ${item}`).join('\n');
  }
}
