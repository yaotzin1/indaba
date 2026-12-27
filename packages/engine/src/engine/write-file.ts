/**
 * The files of a `write_file` step (specs/single-file-write): the task packet is read and checked, the target is held
 * to what the step may change, and the content is written atomically. The packet and the reply are untrusted.
 */
import { createHash, randomUUID } from 'node:crypto';
import { chmod, link, lstat, mkdir, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  GuardType,
  isForbiddenWriteTarget,
  matchesAny,
  packetDigestInput,
  readTaskPacket,
  type StepDefinition,
  type TaskPacket,
} from '@indaba/core';
import { effectiveGuards } from './chain.js';

const MAX_PACKET_FILE_BYTES = 1_048_576;
/** The largest existing target that is hashed; a larger one is refused. */
const MAX_TARGET_BYTES = 16 * 1_048_576;
const RATCHET_LOCK = '.isk/ratchet.lock.json';

export type WriteRefusal = 'bad_packet' | 'stale_target' | 'path_denied';

export interface Refused {
  readonly refused: WriteRefusal;
  /** A fixed sentence that says why, without anything the packet or the reply holds. */
  readonly reason: string;
}

export interface CheckedTarget {
  readonly absolute: string;
  /** The permission bits of the file being replaced; absent for a new file. */
  readonly mode?: number;
}

const refuse = (refused: WriteRefusal, reason: string): Refused => ({ refused, reason });

const digest = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex');

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR');
}

async function statOf(path: string): Promise<Awaited<ReturnType<typeof lstat>> | undefined> {
  try {
    return await lstat(path);
  } catch (error) {
    if (isMissing(error)) {
      return undefined;
    }
    throw error;
  }
}

/**
 * Reads the step's packet. A packet whose hash does not match, or whose prompt the redactor would change, is refused
 * before any call: a placeholder would otherwise end up in the written file (section 5).
 */
export async function loadPacket(
  workdir: string,
  packetPath: string,
  redact: (text: string) => string,
): Promise<{ readonly packet: TaskPacket } | Refused> {
  let text: string;
  try {
    const base = await realpath(workdir);
    const real = await realpath(resolve(base, packetPath));
    const inside = relative(base, real);
    if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
      return refuse('bad_packet', 'The task packet is outside the working directory.');
    }
    const info = await lstat(real);
    if (!info.isFile() || info.size > MAX_PACKET_FILE_BYTES) {
      return refuse('bad_packet', 'The task packet is not a file of an acceptable size.');
    }
    text = await readFile(real, 'utf8');
  } catch {
    return refuse('bad_packet', 'The task packet cannot be read.');
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return refuse('bad_packet', 'The task packet is not JSON.');
  }
  const read = readTaskPacket(value);
  if ('error' in read) {
    return refuse('bad_packet', `The task packet is refused: ${read.error}.`);
  }
  if (digest(packetDigestInput(read.packet)) !== read.packet.packetSha256) {
    return refuse('bad_packet', 'The task packet does not match its hash.');
  }
  if (redact(read.packet.prompt) !== read.packet.prompt) {
    return refuse('bad_packet', 'The task packet holds what looks like a secret; nothing was sent.');
  }
  return { packet: read.packet };
}

/** Whether the lock of the Spec Kit names the path. A lock that cannot be read locks everything. */
async function isLocked(base: string, target: string): Promise<boolean> {
  let text: string;
  try {
    text = await readFile(join(base, RATCHET_LOCK), 'utf8');
  } catch (error) {
    return !isMissing(error);
  }
  try {
    const lock: unknown = JSON.parse(text);
    const files = typeof lock === 'object' && lock !== null && 'files' in lock ? lock.files : undefined;
    if (typeof files !== 'object' || files === null) {
      return true;
    }
    const wanted = target.toLowerCase();
    return Object.keys(files).some((name) => name.toLowerCase() === wanted);
  } catch {
    return true;
  }
}

/**
 * Holds the packet's target to the step (AC-04, AC-07, AC-08, AC-14). Run before the call, and again after it, since a
 * call can take minutes. No part of the path may be a symlink.
 */
export async function checkTarget(
  workdir: string,
  step: StepDefinition,
  packet: TaskPacket,
): Promise<CheckedTarget | Refused> {
  const { path, sha256 } = packet.target;
  if (isForbiddenWriteTarget(path)) {
    return refuse('path_denied', 'The target is not a path a step may write.');
  }
  if (!matchesAny(step.permissions?.fsWrite ?? [], path)) {
    return refuse('path_denied', "The target is outside the step's fs.write.");
  }
  const base = await realpath(workdir);
  if (await isLocked(base, path)) {
    return refuse('path_denied', 'The target is locked by .isk/ratchet.lock.json.');
  }
  const parts = path.split('/');
  let current = base;
  let info: Awaited<ReturnType<typeof statOf>>;
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    info = await statOf(current);
    if (info === undefined) {
      break;
    }
    if (info.isSymbolicLink()) {
      return refuse('path_denied', 'The target goes through a symlink.');
    }
    if (index < parts.length - 1 ? !info.isDirectory() : !info.isFile()) {
      return refuse('path_denied', 'The target is not a regular file.');
    }
  }
  const absolute = join(base, ...parts);
  if (info === undefined) {
    return sha256 === null
      ? { absolute }
      : refuse('stale_target', 'The target was removed after the packet was compiled.');
  }
  const frozen = effectiveGuards(step).some(
    (guard) => guard.type === GuardType.Frozen && matchesAny(guard.paths, path),
  );
  if (frozen) {
    return refuse('path_denied', 'A frozen guard of the step covers the target.');
  }
  if (sha256 === null || info.size > MAX_TARGET_BYTES || digest(await readFile(absolute)) !== sha256) {
    return refuse('stale_target', 'The target changed after the packet was compiled.');
  }
  return { absolute, mode: Number(info.mode) & 0o777 };
}

/**
 * Writes through a temporary file in the target's directory: the target holds the old or the new content, never a part.
 * A new file is created with `link`, which fails when something appeared there meanwhile.
 */
export async function writeTarget(target: CheckedTarget, content: string): Promise<Refused | undefined> {
  const directory = dirname(target.absolute);
  await mkdir(directory, { recursive: true });
  const temporary = join(directory, `.indaba-write-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, content, { encoding: 'utf8', flag: 'wx' });
    if (target.mode === undefined) {
      try {
        await link(temporary, target.absolute);
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
          return refuse('stale_target', 'The target appeared after the packet was compiled.');
        }
        throw error;
      }
    } else {
      await chmod(temporary, target.mode);
      await rename(temporary, target.absolute);
    }
    return undefined;
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}
