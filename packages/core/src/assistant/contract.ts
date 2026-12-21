/**
 * What the page and the server say to each other about the workflow assistant (specs/workflow-assistant, AC-19).
 * Declarations only. The server holds no draft: the page sends the text of its draft with every request, and an accepted
 * proposal comes back as edits for the page to apply with the editing resource. Nothing here carries a key, a path of the
 * machine or a prompt.
 */

import type { WorkflowEdit, WorkflowProblem } from '../web-contract/api.js';
import type { ImpactReason } from './impact.js';
import type { AssistantReply } from './reply.js';

/** A profile as the page may see it: no secret exists in a profile, and a service's key comes from the environment. */
export interface AssistantProfileView {
  readonly name: string;
  readonly kind: 'agent' | 'service';
  readonly runner: string;
  readonly model?: string;
  /** Plain words naming where the content goes, shown before the person confirms (AC-14). */
  readonly where: string;
}

/** A model found on the machine and offered without a profile (specs/assistant-model-picker, AC-01). */
export interface DetectedModel {
  /** What the page sends back to choose it; it never sends a runner or a command. */
  readonly id: string;
  readonly label: string;
  readonly kind: 'agent' | 'service';
  readonly runner: string;
  /** Plain words naming where the content goes (AC-14 of workflow-assistant). */
  readonly where: string;
  readonly model?: string;
  /** A service with no default model: the person has to name one. */
  readonly needsModel: boolean;
}

/** An agent that was found and is not offered, with the reason. */
export interface UnavailableModel {
  readonly label: string;
  readonly reason: string;
}

export interface AssistantProfilesResponse {
  readonly detected?: readonly DetectedModel[];
  readonly unavailable?: readonly UnavailableModel[];
  /** Empty when the assistant is off (AC-01). */
  readonly profiles: readonly AssistantProfileView[];
  /** Whether the profiles file has problems, so the page can say the assistant is off for that reason; the sentences never repeat a value. */
  readonly problems: readonly string[];
}

export interface AssistantPackResponse {
  readonly text: string;
  readonly chars: number;
  readonly parts: readonly string[];
  readonly omitted: readonly string[];
}

/** A document the person adds: pasted text, or a file of a served root by its path relative to that root. */
export type AssistantDocumentInput =
  | { readonly name: string; readonly text: string }
  | { readonly path: string };

/** What a session sends and where, in words (AC-14); the page shows it and waits for the person. */
export interface AssistantDisclosure {
  readonly profile: string;
  /** Plain words naming where the content goes. */
  readonly where: string;
  readonly packChars: number;
  readonly documents: readonly { readonly name: string; readonly chars: number }[];
}

export interface StartAssistantRequest {
  /** The name of a profile, or the id of a detected model. */
  readonly profile: string;
  /** The model a person named; only for a detected model. */
  readonly model?: string;
  readonly includePack: boolean;
  readonly documents: readonly AssistantDocumentInput[];
  /** The person's confirmation of the disclosure (AC-14); `true` or the request is refused. */
  readonly confirmed: boolean;
}

export interface StartAssistantResponse {
  readonly sessionId: string;
  readonly disclosure: AssistantDisclosure;
}

export interface AssistantContextRequest {
  readonly includePack: boolean;
  readonly documents: readonly AssistantDocumentInput[];
  readonly confirmed: boolean;
}

export interface AssistantContextResponse {
  readonly disclosure: AssistantDisclosure;
}

export interface AssistantMessageRequest {
  readonly message: string;
  /** The text of the draft as it is now. */
  readonly text: string;
}

export interface AssistantAnswerRequest {
  readonly questionId: string;
  readonly answer: string;
  readonly text: string;
}

export interface AssistantTurnResponse {
  readonly reply: AssistantReply;
  /** Present with a proposal; accepting names it, so positions are never applied to another proposal. */
  readonly proposalId?: string;
  readonly validation?: readonly WorkflowProblem[];
  readonly impact?: readonly { readonly index: number; readonly reasons: readonly ImpactReason[] }[];
  readonly guards?: readonly {
    readonly index: number;
    readonly type: string;
    readonly known: boolean;
    readonly checks: string;
    readonly doesNotCheck: string;
  }[];
  /** Absent means unknown (AC-15). */
  readonly usage: { readonly tokens?: number; readonly costUsd?: number };
}

export interface AssistantAcceptRequest {
  readonly proposalId: string;
  readonly text: string;
  readonly indexes: readonly number[];
  readonly acceptedHighImpact: readonly number[];
}

export interface AssistantAcceptResponse {
  readonly edits: readonly WorkflowEdit[];
  readonly counts: {
    readonly proposed: number;
    readonly accepted: number;
    readonly highImpactAccepted: number;
  };
}
