import { IndabaError, type ResumeRefusal } from '@indaba/core';
import { isRecordable, type Workspace, type WorkspaceManager } from '../workspace/workspace.js';
import { type ResumeSource, refusal } from './assess.js';

/** A resume that was refused before anything of the run existed: no trace is opened and no worktree remains. */
export class ResumeRefusedError extends IndabaError {
  constructor(readonly refusal: ResumeRefusal) {
    super(refusal.message);
  }
}

/** The run worktree as the original left it: its base commit plus its landings, in order (specs/resume-run, AC-09). */
export async function restoreWorkspace(
  workspaces: WorkspaceManager,
  taskId: string,
  source: ResumeSource,
): Promise<Workspace | undefined> {
  if (source.baseCommit === undefined) {
    return undefined;
  }
  let workspace: Workspace;
  try {
    if (workspaces.createAt === undefined) {
      throw new ResumeRefusedError(refusal('base_commit_missing'));
    }
    workspace = await workspaces.createAt(taskId, source.baseCommit);
  } catch {
    throw new ResumeRefusedError(refusal('base_commit_missing'));
  }
  let step = '';
  try {
    if (!isRecordable(workspace)) {
      throw new ResumeRefusedError(refusal('landing_does_not_apply'));
    }
    for (const landing of source.landings) {
      step = landing.stepId;
      await workspace.applyPatch(landing.patch);
    }
  } catch {
    await workspace.destroy().catch(() => undefined);
    throw new ResumeRefusedError(refusal('landing_does_not_apply', step));
  }
  return workspace;
}
