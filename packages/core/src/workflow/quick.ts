import { MAX_TIMEOUT_SECONDS, PermissionLevel } from './model.js';

/**
 * specs/quick-run, slice 2: a quick run is an ordinary workflow built from command-line options. This module builds
 * it as plain data in the shape of the file; the engine writes it as text and the real parser reads it back, so nothing
 * runs that a file could not say. Pure: the step id is given, and problems are codes, never sentences.
 */

/** One agent of a quick run: `<runner>` or `<runner>:<model>`. */
export interface QuickAgent {
  readonly runner: string;
  /** Absent: the runner's own default. */
  readonly model?: string;
}

export interface QuickRunRequest {
  readonly stepId: string;
  readonly goal: string;
  readonly agents: readonly QuickAgent[];
  readonly files: readonly string[];
  readonly level: PermissionLevel;
  readonly write: readonly string[];
  readonly timeoutSeconds?: number;
}

export type QuickProblem =
  | { readonly code: 'no_goal' | 'no_agent' | 'write_needed' | 'write_refused' | 'debate_must_read' }
  | { readonly code: 'bad_agent'; readonly value: string }
  | { readonly code: 'shell_agent' | 'acp_agent' }
  | { readonly code: 'bad_timeout'; readonly value: number }
  | { readonly code: 'reference'; readonly field: 'goal' | 'file'; readonly value: string };

export type QuickAgentResult = { readonly agent: QuickAgent } | { readonly problem: QuickProblem };

/** The workflow as plain data in the shape of the file, or everything that is wrong with the request. */
export type QuickWorkflowResult =
  | { readonly document: Readonly<Record<string, unknown>> }
  | { readonly problems: readonly QuickProblem[] };

/** The workflow name a quick run writes. */
export const QUICK_WORKFLOW_NAME = 'quick';

/** What a debate's goal ends with, so the debate can reach an end (AC-10). */
export const QUICK_DEBATE_INSTRUCTION =
  "How to take part: in your first reply, give your own answer to the question above. To agree is to accept the other participants' answer as your own, not to approve of their work. Do not change any file.";

/** The opening of a reference in the workflow format, which has no escape for it. */
const REFERENCE = '${{';

/**
 * Whitespace, a control character (C0 and C1), a format character (such as a direction override) or a separator: none
 * belongs in a runner name or a model id, and each could hide or reorder what a person reads in the preview.
 */
const UNSAFE = /[\s\p{Cc}\p{Cf}\p{Z}]/u;

function hasSpaceOrControl(text: string): boolean {
  return UNSAFE.test(text);
}

/** A runner name or a model that an agent program could not mistake for an option or split into several words. */
function usable(text: string): boolean {
  return text.length > 0 && !text.startsWith('-') && !hasSpaceOrControl(text);
}

function checkAgent(agent: QuickAgent, written: string): QuickProblem | undefined {
  if (!usable(agent.runner) || (agent.model !== undefined && !usable(agent.model))) {
    return { code: 'bad_agent', value: written };
  }
  if (agent.runner === 'shell') {
    return { code: 'shell_agent' };
  }
  // `acp` also needs the name of an agent, which `<runner>:<model>` cannot say (C-10).
  if (agent.runner === 'acp') {
    return { code: 'acp_agent' };
  }
  return undefined;
}

function written(agent: QuickAgent): string {
  return agent.model === undefined ? agent.runner : `${agent.runner}:${agent.model}`;
}

/** Reads `<runner>` or `<runner>:<model>`, split at the first `:` so a model keeps its own colons (AC-01). */
export function parseQuickAgent(text: string): QuickAgentResult {
  const colon = text.indexOf(':');
  const agent: QuickAgent =
    colon < 0 ? { runner: text } : { runner: text.slice(0, colon), model: text.slice(colon + 1) };
  const problem = checkAgent(agent, text);
  return problem === undefined ? { agent } : { problem };
}

function problemsOf(request: QuickRunRequest): readonly QuickProblem[] {
  const problems: QuickProblem[] = [];
  if (request.goal.trim() === '') {
    problems.push({ code: 'no_goal' });
  }
  if (request.agents.length === 0) {
    problems.push({ code: 'no_agent' });
  }
  for (const agent of request.agents) {
    const problem = checkAgent(agent, written(agent));
    if (problem !== undefined) {
      problems.push(problem);
    }
  }
  if (request.goal.includes(REFERENCE)) {
    problems.push({ code: 'reference', field: 'goal', value: request.goal });
  }
  for (const file of request.files) {
    if (file.includes(REFERENCE)) {
      problems.push({ code: 'reference', field: 'file', value: file });
    }
  }
  const timeout = request.timeoutSeconds;
  if (
    timeout !== undefined &&
    !(Number.isInteger(timeout) && timeout >= 1 && timeout <= MAX_TIMEOUT_SECONDS)
  ) {
    problems.push({ code: 'bad_timeout', value: timeout });
  }
  if (request.agents.length > 1 && request.level !== PermissionLevel.Read) {
    problems.push({ code: 'debate_must_read' });
  }
  if (request.level === PermissionLevel.Edit && request.write.length === 0) {
    problems.push({ code: 'write_needed' });
  }
  if (request.level !== PermissionLevel.Edit && request.write.length > 0) {
    problems.push({ code: 'write_refused' });
  }
  return problems;
}

/**
 * The workflow of a quick run (specs/quick-run, plan section 4): one agent step, or a debate of every agent in the order
 * given, with the level written on the step. Every problem is returned, in a fixed order.
 */
export function quickWorkflow(request: QuickRunRequest): QuickWorkflowResult {
  const problems = problemsOf(request);
  if (problems.length > 0) {
    return { problems };
  }
  const roles: Record<string, Record<string, string>> = {};
  request.agents.forEach((agent, index) => {
    roles[`agent${index + 1}`] = {
      runner: agent.runner,
      ...(agent.model !== undefined ? { model: agent.model } : {}),
    };
  });
  const debate = request.agents.length > 1;
  const step: Record<string, unknown> = {
    id: request.stepId,
    role: 'agent1',
    goal: debate ? `${request.goal}\n\n${QUICK_DEBATE_INSTRUCTION}` : request.goal,
    ...(request.files.length > 0 ? { input_artifacts: [...request.files] } : {}),
    permissions:
      request.level === PermissionLevel.Edit
        ? { level: request.level, fs: { write: [...request.write] } }
        : { level: request.level },
    ...(request.timeoutSeconds !== undefined ? { timeout_seconds: request.timeoutSeconds } : {}),
    ...(debate
      ? {
          consensus_with: request.agents.slice(1).map((_, index) => `agent${index + 2}`),
          decision_type: 'consensus',
          arbiter: 'human',
        }
      : {}),
  };
  return { document: { name: QUICK_WORKFLOW_NAME, roles, steps: [step] } };
}
