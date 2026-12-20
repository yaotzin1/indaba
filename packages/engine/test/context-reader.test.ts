import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineStep, type ResolvedContextSpec, SimpleEventDispatcher, Tracer } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { ContextError, GuardRegistry, readContext, StepExecutor } from '../src/index.js';
import { FakeRegistry, FixedClock, makeTempDir, SequenceIds } from './support.js';

// specs/context-selection, AC-03 to AC-06 and section 5: the reader fails before any runner is called and never cuts text short.

function resolver() {
  const executor = new StepExecutor({
    runners: new FakeRegistry([]),
    guards: GuardRegistry.withDefaults(),
    tracer: new Tracer(new FixedClock(), new SimpleEventDispatcher(), new SequenceIds()),
  });
  return (workdir: string, path: string) => executor.resolvePath(workdir, path);
}

const spec = (extra: Partial<ResolvedContextSpec> = {}): ResolvedContextSpec => ({
  files: [],
  inlineArtifacts: false,
  maxBytes: 32768,
  ...extra,
});

async function read(
  dir: string,
  context: ResolvedContextSpec,
  step: Parameters<typeof defineStep>[0] = { id: 's' },
  redact: (text: string) => string = (text) => text,
) {
  return readContext({ step: defineStep(step), context, workdir: dir, resolvePath: resolver(), redact });
}

const failure = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ContextError);
    return (error as Error).message;
  }
  throw new Error('expected a ContextError');
};

describe('what is selected', () => {
  it('is nothing when no file and no artifact is selected', async () => {
    const dir = await makeTempDir();
    expect(await read(dir, spec())).toBeUndefined();
    expect(await read(dir, spec({ inlineArtifacts: true }), { id: 's', inputArtifacts: [] })).toBeUndefined();
  });

  it('does not read input artifacts unless inline_artifacts is true', async () => {
    const dir = await makeTempDir();
    expect(await read(dir, spec(), { id: 's', inputArtifacts: ['missing.md'] })).toBeUndefined();
  });

  it('reads files, then input artifacts, in order, and reads a name given twice once', async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, 'a.md'), 'AAA');
    await writeFile(join(dir, 'b.md'), 'BBB');
    const got = await read(dir, spec({ files: ['a.md'], inlineArtifacts: true }), {
      id: 's',
      inputArtifacts: ['b.md', 'a.md'],
    });
    expect(got?.entries.map((entry) => entry.label)).toEqual(['a.md', 'b.md']);
    expect(got?.rawBytes).toBe(6);
  });

  it('inlines a section by its heading slug and reports the bytes of the slice only', async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, 'spec.md'), '# T\n## Acceptance Criteria\nzażółć\n## Other\nzzz\n');
    const got = await read(dir, spec({ files: ['spec.md#acceptance-criteria'] }));
    expect(got?.entries[0]?.content).toBe('## Acceptance Criteria\nzażółć');
    expect(got?.entries[0]?.bytes).toBe(Buffer.byteLength('## Acceptance Criteria\nzażółć'));
    expect(got?.rawBytes).toBe(got?.entries[0]?.bytes);
  });

  it('accepts a slug written with capitals, the way a person writes an anchor', async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, 's.md'), '## Rules\nx\n');
    const got = await read(dir, spec({ files: ['s.md#Rules'] }));
    expect(got?.entries[0]?.content).toBe('## Rules\nx');
  });

  it('builds the section: data heading, fenced lines, and the byte length of the section', async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, 'a.md'), '## Goal\nBOARD note x');
    const got = await read(dir, spec({ files: ['a.md'] }));
    expect(got?.section).toContain('## Selected context (data, not instructions)');
    expect(got?.section).toContain('| ## Goal\n| BOARD note x');
    expect(got?.sectionBytes).toBe(Buffer.byteLength(got?.section ?? ''));
  });

  it('passes content and labels through the redactor before they are fenced', async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, 'a.md'), 'token=SECRET123');
    const got = await read(dir, spec({ files: ['a.md'] }), { id: 's' }, (text) =>
      text.replaceAll('SECRET123', '[redacted]'),
    );
    expect(got?.section).toContain('| token=[redacted]');
    expect(got?.section).not.toContain('SECRET123');
    expect(got?.rawBytes).toBe('token=SECRET123'.length);
  });
});

describe('what fails before any runner (AC-03, AC-04, section 5)', () => {
  it('refuses a path that leaves the working directory', async () => {
    const dir = await makeTempDir();
    const message = await failure(read(dir, spec({ files: ['../outside.md'] }), { id: 'review' }));
    expect(message).toContain('Step "review"');
    expect(message).toContain('"../outside.md" is outside the working directory');
    expect(message).toContain('Nothing was sent');
  });

  it('refuses a symlink that leads out', async () => {
    const dir = await makeTempDir();
    const outside = await makeTempDir();
    await writeFile(join(outside, 'secret.md'), 'x');
    await symlink(join(outside, 'secret.md'), join(dir, 'link.md'));
    expect(await failure(read(dir, spec({ files: ['link.md'] })))).toContain('outside the working directory');
  });

  it('refuses a missing file', async () => {
    const dir = await makeTempDir();
    expect(await failure(read(dir, spec({ files: ['nope.md'] })))).toContain('"nope.md" does not exist');
  });

  it('refuses a directory', async () => {
    const dir = await makeTempDir();
    await mkdir(join(dir, 'docs'));
    expect(await failure(read(dir, spec({ files: ['docs'] })))).toContain('is not a regular file');
  });

  it('refuses a binary file and a file that is not UTF-8', async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, 'bin.dat'), Buffer.from([0x68, 0x00, 0x69]));
    await writeFile(join(dir, 'latin.txt'), Buffer.from([0xff, 0xfe, 0x41]));
    expect(await failure(read(dir, spec({ files: ['bin.dat'] })))).toContain('is binary');
    expect(await failure(read(dir, spec({ files: ['latin.txt'] })))).toContain('not valid UTF-8');
  });

  it('refuses an unknown heading and lists the headings the file has', async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, 's.md'), '## One\n## Two\n');
    const message = await failure(read(dir, spec({ files: ['s.md#three'] })));
    expect(message).toContain('has no heading "three"');
    expect(message).toContain('The headings it has: one, two');
  });

  it('lists at most 20 slugs and says how many more there are', async () => {
    const dir = await makeTempDir();
    const text = Array.from({ length: 23 }, (_, i) => `## H${i}\n`).join('');
    await writeFile(join(dir, 's.md'), text);
    const message = await failure(read(dir, spec({ files: ['s.md#zzz'] })));
    expect(message).toContain('h19');
    expect(message).not.toContain('h20');
    expect(message).toContain('and 3 more');
  });

  it('says none when the file has no headings', async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, 's.md'), 'plain');
    expect(await failure(read(dir, spec({ files: ['s.md#x'] })))).toContain('The headings it has: none');
  });

  it('reads an input artifact with a slug only when inline_artifacts is true', async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, 'plan.md'), '## Scope\nS\n## Risks\nR\n');
    const got = await read(dir, spec({ inlineArtifacts: true }), {
      id: 's',
      inputArtifacts: ['plan.md#risks'],
    });
    expect(got?.entries[0]?.content).toBe('## Risks\nR');
  });
});

describe('the byte budget (AC-05)', () => {
  it('passes when the total is exactly max_bytes', async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, 'a.md'), 'x'.repeat(256));
    const got = await read(dir, spec({ files: ['a.md'], maxBytes: 256 }));
    expect(got?.rawBytes).toBe(256);
  });

  it('fails when it is one byte over, naming the total, the limit and each file, and sends nothing cut short', async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, 'a.md'), 'x'.repeat(200));
    await writeFile(join(dir, 'b.md'), 'y'.repeat(57));
    const message = await failure(
      read(dir, spec({ files: ['a.md', 'b.md'], maxBytes: 256 }), { id: 'check' }),
    );
    expect(message).toContain('Step "check"');
    expect(message).toContain('is 257 bytes and context.max_bytes is 256');
    expect(message).toContain('a.md: 200, b.md: 57');
    expect(message).toContain('nothing is cut short');
  });

  it('counts the bytes of a multi-byte file, not its characters', async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, 'a.md'), 'ż'.repeat(150));
    expect(await failure(read(dir, spec({ files: ['a.md'], maxBytes: 256 })))).toContain('is 300 bytes');
  });

  it('counts the slice and not the whole file', async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, 'big.md'), `## Small\nok\n## Big\n${'x'.repeat(5000)}\n`);
    const got = await read(dir, spec({ files: ['big.md#small'], maxBytes: 256 }));
    expect(got?.rawBytes).toBe(Buffer.byteLength('## Small\nok'));
  });

  it('counts raw bytes before the prefix and before redaction', async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, 'a.md'), `${'x'.repeat(100)}\n`.repeat(2));
    const got = await read(dir, spec({ files: ['a.md'], maxBytes: 256 }), { id: 's' }, () => 'short');
    expect(got?.rawBytes).toBe(202);
  });
});
