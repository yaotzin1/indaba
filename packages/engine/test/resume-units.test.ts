import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { canonicalJson, LandingRecorder, parseLandingIndex, sha256 } from '../src/index.js';

const TRACE = 'a'.repeat(32);
const BASE = 'b'.repeat(40);
const folders: string[] = [];

async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'indaba-landing-'));
  folders.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of folders.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

const index = async (dir: string) =>
  parseLandingIndex(await readFile(join(dir, 'landings.json'), 'utf8'), TRACE);

describe('canonicalJson', () => {
  it('does not depend on the order of the keys', () => {
    expect(canonicalJson({ b: [1, undefined], a: { d: 1, c: undefined } })).toBe(
      '{"a":{"d":1},"b":[1,null]}',
    );
  });
});

describe('LandingRecorder', () => {
  it('writes one byte for each character of a patch', async () => {
    const dir = await folder();
    const recorder = new LandingRecorder(dir, TRACE, BASE);
    await recorder.open();
    const landed = await recorder.record({ stepId: 'one', patch: 'caf\u00e9\n' });
    const bytes = await readFile(join(dir, 'landings', '1-one.patch'));
    expect(bytes.toString('hex')).toBe('636166e90a');
    expect(landed).toEqual({ seq: 1, bytes: 5, sha256: sha256(bytes) });
    expect((await index(dir))?.landings).toHaveLength(1);
  });

  it('stops at its bound and says so', async () => {
    const dir = await folder();
    const recorder = new LandingRecorder(dir, TRACE, BASE, { perLanding: 4, perRun: 100 });
    expect(await recorder.record({ stepId: 'one', patch: '12345' })).toBeUndefined();
    expect(recorder.complete()).toBe(false);
    expect((await index(dir))?.incomplete).toEqual({ stepId: 'one', reason: 'landing_too_large' });
  });

  it('never throws when the disk refuses a write', async () => {
    const dir = await folder();
    const file = join(dir, 'taken');
    await writeFile(file, '');
    const recorder = new LandingRecorder(file, TRACE, BASE);
    expect(await recorder.open()).toBe(false);
    expect(await recorder.record({ stepId: 'one', patch: 'x' })).toBeUndefined();
    expect(recorder.complete()).toBe(false);
  });

  it.each([
    'not json',
    '{}',
    `{"version":1,"traceId":"${TRACE}","baseCommit":"${BASE}","landings":[{"seq":2}]}`,
  ])('does not accept the index %s', (text) => {
    expect(parseLandingIndex(text, TRACE)).toBeUndefined();
  });
});
