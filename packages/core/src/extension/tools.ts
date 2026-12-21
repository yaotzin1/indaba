import type { Runner } from '../runner/index.js';

/**
 * Implemented by runners that honour `RunRequest.withoutTools` (specs/workflow-assistant, AC-10): in such a call the
 * model is given no tool, or every request it makes through Indaba is refused, and no file is read for it. An agent that
 * cannot switch off its web search may keep it (`antigravity`); what the person confirms must then say so.
 */
export interface ToolFreeCapable {
  readonly canRunWithoutTools: boolean;
}

/** A runner that does not declare it, plugins included, cannot be asked for a call without tools. */
export function canRunWithoutTools(runner: Runner): boolean {
  return 'canRunWithoutTools' in runner && runner.canRunWithoutTools === true;
}
