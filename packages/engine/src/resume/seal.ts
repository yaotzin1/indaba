import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { isInsideProject } from './confine.js';
import { canonicalJson, sha256 } from './digest.js';
import { runFolder } from './landings.js';

/** Signs and checks the records of a run. The key stays with whoever made the sealer (specs/resume-safety, AC-06). */
export interface RunSealer {
  seal(content: string): string;
  matches(content: string, seal: string): boolean;
}

export function hmacSealer(key: Uint8Array): RunSealer {
  const seal = (content: string): string => createHmac('sha256', key).update(content).digest('hex');
  return {
    seal,
    matches: (content, given) => {
      const expected = Buffer.from(seal(content));
      const actual = Buffer.from(given);
      return actual.length === expected.length && timingSafeEqual(actual, expected);
    },
  };
}

/** What a resume takes from a run. The engine builds it from memory, the reader from disk; they have to agree. */
export interface SealedFacts {
  /** The real path of the project, so records copied to another checkout do not match there. */
  readonly project: string;
  /** False when some change of the run could not be kept; a resume of such a run reuses less than it did. */
  readonly complete: boolean;
  readonly traceId: string;
  readonly taskId: string;
  readonly workflowPath: string;
  readonly workflowSha256: string;
  readonly headerDigest: string;
  readonly baseCommit: string | undefined;
  readonly landings: readonly (readonly [stepId: string, sha256: string])[];
  readonly completed: readonly (readonly [stepId: string, digest: string])[];
  readonly stopped: readonly string[];
  readonly inputsDigest: string | undefined;
  readonly inputValues: Readonly<Record<string, readonly string[]>>;
  readonly depth: number;
  readonly baselines: readonly (readonly [
    stepId: string,
    guard: string,
    taskId: string,
    index: number,
    sha256: string,
  ])[];
  readonly board: readonly unknown[];
  /** The declared outputs of completed steps as they lie in the project; an empty digest means there was no file. */
  readonly artifacts: readonly (readonly [path: string, sha256: string])[];
}

const sorted = <T>(items: readonly T[]): readonly T[] =>
  [...items].sort((a, b) => (canonicalJson(a) < canonicalJson(b) ? -1 : 1));

/** One spelling of the facts, whatever order they were collected in. The board keeps its order. */
export function sealedText(facts: SealedFacts): string {
  return canonicalJson({
    version: 1,
    ...facts,
    completed: sorted(facts.completed),
    stopped: sorted(facts.stopped),
    baselines: sorted(facts.baselines),
    artifacts: sorted(facts.artifacts),
    // As it comes back from a file: a member that is undefined is not there.
    board: facts.board.map((record) => JSON.parse(JSON.stringify(record)) as unknown),
  });
}

/** The digest of the file that holds the guard baselines of one step; empty when it cannot be read. */
export async function baselineDigest(projectDir: string, taskId: string, stepId: string): Promise<string> {
  const within = `.indaba/baselines/${taskId}/${stepId}.json`;
  try {
    return (await isInsideProject(projectDir, within))
      ? sha256(await readFile(join(projectDir, within)))
      : '';
  } catch {
    return '';
  }
}

/** More paths than a workflow declares; a seal file with more is not one this version wrote. */
const MAX_SEALED_ARTIFACTS = 1000;

/** The digest of a declared output in the project; empty when there is no file there, or none inside it. */
export async function artifactDigest(projectDir: string, path: string): Promise<string> {
  try {
    return (await isInsideProject(projectDir, path)) ? sha256(await readFile(resolve(projectDir, path))) : '';
  } catch {
    return '';
  }
}

export async function sealedProject(projectDir: string): Promise<string> {
  return await realpath(projectDir).catch(() => projectDir);
}

export interface SealFile {
  readonly seal: string;
  /** What `SealedFacts.artifacts` held. The seal covers it, so it cannot be edited without being noticed. */
  readonly artifacts: SealedFacts['artifacts'];
}

export async function writeSeal(projectDir: string, traceId: string, file: SealFile): Promise<boolean> {
  // Nothing is written through a link that leads out of the project.
  if (
    !(await isInsideProject(projectDir, '.indaba')) ||
    !(await isInsideProject(projectDir, '.indaba/runs')) ||
    !(await isInsideProject(projectDir, `.indaba/runs/${traceId}`))
  ) {
    return false;
  }
  const folder = runFolder(projectDir, traceId);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const target = join(folder, 'seal.json');
  // Removed first and then made new, so a link left in its place is never written through.
  await rm(`${target}.tmp`, { force: true });
  await writeFile(`${target}.tmp`, `${JSON.stringify({ version: 1, ...file })}\n`, {
    flag: 'wx',
    mode: 0o600,
  });
  await rename(`${target}.tmp`, target);
  return true;
}

export async function readSeal(projectDir: string, traceId: string): Promise<SealFile | undefined> {
  const within = `.indaba/runs/${traceId}/seal.json`;
  try {
    if (!(await isInsideProject(projectDir, within))) {
      return undefined;
    }
    const data = JSON.parse(await readFile(join(projectDir, within), 'utf8')) as Record<string, unknown>;
    const { seal, artifacts } = data;
    if (typeof seal !== 'string' || !Array.isArray(artifacts) || artifacts.length > MAX_SEALED_ARTIFACTS) {
      return undefined;
    }
    const listed = (artifacts as unknown[]).flatMap((entry) =>
      Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'string'
        ? [[entry[0], entry[1]] as const]
        : [],
    );
    return listed.length === artifacts.length ? { seal, artifacts: listed } : undefined;
  } catch {
    return undefined;
  }
}
