import type { Logger, Span } from '@indaba/core';
import { isRecordable, type RecordableWorkspace, type Workspace } from '../workspace/workspace.js';
import { isInsideProject } from './confine.js';
import { LandingRecorder, runFolder } from './landings.js';

/**
 * Follows the run worktree of one run: what each completed step added to it is kept as a patch. The caller holds the
 * worktree lock around `keep` when steps run side by side.
 */
export class RunRecording {
  private tree = '';
  private base = '';
  private constructor(
    private readonly workspace: RecordableWorkspace,
    private readonly recorder: LandingRecorder,
    private readonly root: Span,
    private readonly logger: Logger,
  ) {}

  /** Undefined when the workspace cannot be followed; the run goes on and is not resumable. */
  static async start(input: {
    readonly workspace: Workspace;
    readonly projectDir: string;
    readonly root: Span;
    readonly logger: Logger;
    /** The patches a resumed run has already put into the worktree. */
    readonly carried?: readonly { readonly stepId: string; readonly patch: string }[];
    readonly carriedFrom?: string;
  }): Promise<RunRecording | undefined> {
    const { workspace, projectDir, root } = input;
    // A run whose changes are not kept says so, and a resume of it is refused rather than started without them.
    const notRecorded = (): undefined => {
      root.setAttribute('indaba.run.landings_complete', false);
      input.logger.warn('engine.resume', 'landing not recorded', { reason: 'no_worktree_state' });
      return undefined;
    };
    if (!isRecordable(workspace)) {
      return notRecorded();
    }
    // Nothing is written through a link that leads out of the project.
    if (
      !(await isInsideProject(projectDir, '.indaba')) ||
      !(await isInsideProject(projectDir, '.indaba/runs'))
    ) {
      return notRecorded();
    }
    try {
      const base = await workspace.baseCommit();
      const recorder = new LandingRecorder(runFolder(projectDir, root.traceId), root.traceId, base);
      const recording = new RunRecording(workspace, recorder, root, input.logger);
      recording.base = base;
      await recorder.open();
      for (const landing of input.carried ?? []) {
        await recorder.record({
          ...landing,
          ...(input.carriedFrom === undefined ? {} : { carriedFrom: input.carriedFrom }),
        });
      }
      recording.tree = await workspace.snapshot();
      root.setAttribute('indaba.workspace.base_commit', base);
      return recording;
    } catch {
      return notRecorded();
    }
  }

  /** Never throws into the run. */
  async keep(stepId: string, span: Span): Promise<void> {
    try {
      const next = await this.workspace.snapshot();
      if (next === this.tree) {
        return;
      }
      const patch = await this.workspace.changesBetween(this.tree, next);
      this.tree = next;
      const landed = await this.recorder.record({ stepId, patch });
      if (landed !== undefined) {
        span.setAttribute('indaba.landing.seq', landed.seq);
        span.setAttribute('indaba.landing.bytes', landed.bytes);
        span.setAttribute('indaba.landing.sha256', landed.sha256);
        this.logger.info('engine.resume', 'landing recorded', { stepId, bytes: landed.bytes });
      }
    } catch {
      await this.recorder.giveUp(stepId, 'write_failed');
    }
    if (!this.recorder.complete()) {
      this.logger.warn('engine.resume', 'landing not recorded', { stepId, reason: 'incomplete' });
    }
  }

  /** What the seal of the run says about its changes. */
  sealed(): {
    readonly baseCommit: string;
    readonly landings: ReturnType<LandingRecorder['written']>;
    readonly complete: boolean;
  } {
    return { baseCommit: this.base, landings: this.recorder.written(), complete: this.recorder.complete() };
  }

  async end(completed: boolean): Promise<void> {
    this.root.setAttribute('indaba.run.landings_complete', this.recorder.complete());
    if (completed) {
      await this.recorder.remove();
    }
  }
}
