import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { MAX_LANDING_BYTES, MAX_RUN_LANDING_BYTES } from '@indaba/core';
import { isRunId } from '../trace/records.js';
import { sha256 } from './digest.js';

/** The step ids a file name may be made of. */
const STEP_ID = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$/;
const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const SHA256 = /^[0-9a-f]{64}$/;

export interface Landing {
  /** From 1, in the order the landings were applied to the run worktree. */
  readonly seq: number;
  readonly stepId: string;
  /** `landings/<seq>-<stepId>.patch`, relative to the run's folder. */
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
  /** Set when a resume copied this landing from the run it continued. */
  readonly carriedFrom?: string;
}

export interface LandingIndex {
  readonly version: 1;
  readonly traceId: string;
  readonly baseCommit: string;
  readonly landings: readonly Landing[];
  readonly incomplete?: { readonly stepId: string; readonly reason: 'landing_too_large' | 'write_failed' };
}

export interface RecordedLanding {
  readonly seq: number;
  readonly bytes: number;
  readonly sha256: string;
}

export interface LandingBounds {
  readonly perLanding: number;
  readonly perRun: number;
}

export function runFolder(projectDir: string, traceId: string): string {
  if (!isRunId(traceId)) {
    throw new RangeError('A run id is lowercase hexadecimal.');
  }
  return join(projectDir, '.indaba', 'runs', traceId);
}

/** The only file name a landing may have, so a record can never name another file. */
export function landingFile(seq: number, stepId: string): string {
  if (!Number.isInteger(seq) || seq < 1 || !STEP_ID.test(stepId)) {
    throw new RangeError('Not a landing name.');
  }
  return `landings/${seq}-${stepId}.patch`;
}

/** A patch holds one character per byte of the files it changes. */
const patchBytes = (patch: string): Buffer => Buffer.from(patch, 'latin1');

async function writeAtomically(target: string, content: string | Buffer): Promise<void> {
  const temporary = `${target}.tmp`;
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  await writeFile(temporary, content, { mode: 0o600 });
  await rename(temporary, target);
}

/**
 * Keeps what each step landed in the run worktree, so a later run can rebuild it (specs/resume-run). Recording never fails
 * the run: a failure leaves the record marked incomplete and `record` answers undefined.
 */
export class LandingRecorder {
  private readonly landings: Landing[] = [];
  private total = 0;
  private incomplete: LandingIndex['incomplete'];

  constructor(
    private readonly folder: string,
    private readonly traceId: string,
    private readonly baseCommit: string,
    private readonly bounds: LandingBounds = {
      perLanding: MAX_LANDING_BYTES,
      perRun: MAX_RUN_LANDING_BYTES,
    },
  ) {}

  /** What was landed, as it was written: the step and the digest of each patch, in order. */
  written(): readonly (readonly [stepId: string, sha256: string])[] {
    return this.landings.map((landing) => [landing.stepId, landing.sha256] as const);
  }

  complete(): boolean {
    return this.incomplete === undefined;
  }

  /** Writes the index, so a run that lands nothing still says which commit it started from. */
  async open(): Promise<boolean> {
    try {
      await this.writeIndex();
      return true;
    } catch {
      this.incomplete = { stepId: '', reason: 'write_failed' };
      return false;
    }
  }

  async record(input: {
    readonly stepId: string;
    readonly patch: string;
    readonly carriedFrom?: string;
  }): Promise<RecordedLanding | undefined> {
    if (this.incomplete !== undefined || input.patch === '') {
      return undefined;
    }
    const content = patchBytes(input.patch);
    const bytes = content.length;
    if (bytes > this.bounds.perLanding || this.total + bytes > this.bounds.perRun) {
      await this.giveUp(input.stepId, 'landing_too_large');
      return undefined;
    }
    try {
      const seq = this.landings.length + 1;
      const file = landingFile(seq, input.stepId);
      const digest = sha256(content);
      await writeAtomically(join(this.folder, file), content);
      this.landings.push({
        seq,
        stepId: input.stepId,
        file,
        bytes,
        sha256: digest,
        ...(input.carriedFrom === undefined ? {} : { carriedFrom: input.carriedFrom }),
      });
      this.total += bytes;
      await this.writeIndex();
      return { seq, bytes, sha256: digest };
    } catch {
      await this.giveUp(input.stepId, 'write_failed');
      return undefined;
    }
  }

  /** Called when a change could not even be read: the record is then not the whole run. */
  async giveUp(stepId: string, reason: 'landing_too_large' | 'write_failed'): Promise<void> {
    this.incomplete = { stepId, reason };
    await this.writeIndex().catch(() => undefined);
  }

  /** A completed run is not resumable, so nothing of it is kept. */
  async remove(): Promise<void> {
    await rm(this.folder, { recursive: true, force: true }).catch(() => undefined);
  }

  private async writeIndex(): Promise<void> {
    const index: LandingIndex = {
      version: 1,
      traceId: this.traceId,
      baseCommit: this.baseCommit,
      landings: this.landings,
      ...(this.incomplete === undefined ? {} : { incomplete: this.incomplete }),
    };
    await writeAtomically(join(this.folder, 'landings.json'), `${JSON.stringify(index, null, 2)}\n`);
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseLanding(raw: unknown, position: number): Landing | undefined {
  if (!isObject(raw)) {
    return undefined;
  }
  const { seq, stepId, file, bytes, sha256: digest, carriedFrom } = raw;
  if (
    seq !== position ||
    typeof stepId !== 'string' ||
    !STEP_ID.test(stepId) ||
    file !== landingFile(position, stepId) ||
    typeof bytes !== 'number' ||
    !Number.isInteger(bytes) ||
    bytes < 0 ||
    bytes > MAX_LANDING_BYTES ||
    typeof digest !== 'string' ||
    !SHA256.test(digest)
  ) {
    return undefined;
  }
  return {
    seq: position,
    stepId,
    file,
    bytes,
    sha256: digest,
    ...(typeof carriedFrom === 'string' && isRunId(carriedFrom) ? { carriedFrom } : {}),
  };
}

/** The index as read from disk; undefined when it is not one this version wrote for that run. */
export function parseLandingIndex(text: string, traceId: string): LandingIndex | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (
    !isObject(data) ||
    data.version !== 1 ||
    data.traceId !== traceId ||
    typeof data.baseCommit !== 'string' ||
    !OBJECT_ID.test(data.baseCommit) ||
    !Array.isArray(data.landings)
  ) {
    return undefined;
  }
  const landings: Landing[] = [];
  for (const [index, raw] of (data.landings as unknown[]).entries()) {
    const landing = parseLanding(raw, index + 1);
    if (landing === undefined) {
      return undefined;
    }
    landings.push(landing);
  }
  const incomplete = isObject(data.incomplete) ? data.incomplete : undefined;
  return {
    version: 1,
    traceId,
    baseCommit: data.baseCommit,
    landings,
    ...(incomplete === undefined
      ? {}
      : {
          incomplete: {
            stepId: typeof incomplete.stepId === 'string' ? incomplete.stepId : '',
            reason: incomplete.reason === 'landing_too_large' ? 'landing_too_large' : 'write_failed',
          },
        }),
  };
}

export async function readLandingPatch(folder: string, landing: Landing): Promise<string> {
  return await readFile(join(folder, landingFile(landing.seq, landing.stepId)), 'latin1');
}
