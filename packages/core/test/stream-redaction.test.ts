import { describe, expect, it } from 'vitest';
import { createRedactor, createStreamRedactor, REDACTED } from '../src/index.js';

// Built from parts, so no file holds anything shaped like a credential.
const value = ['stream', 'test', 'secret', 'value'].join('-');
const apiKey = ['sk', 'a1b2c3d4e5f6g7h8i9j0k1l2'].join('-');
const bearer = ['Bearer', 'abcdefgh12345678'].join(' ');
const marks = '-'.repeat(5);
const keyBlock = [
  `${marks}BEGIN PRIVATE KEY${marks}`,
  'bodyofthekey',
  `${marks}END PRIVATE KEY${marks}`,
].join('\n');

const redact = createRedactor({ environment: { STREAM_TEST_TOKEN: value } });

/** Everything released for these chunks, the end included. */
function run(chunks: readonly string[], options?: { maxHeld?: number }, by = redact): string {
  const stream = createStreamRedactor(by, options);
  return chunks.map((chunk) => stream.write(chunk)).join('') + stream.end();
}

describe('createStreamRedactor (specs/logging, AC-24, AC-25, AC-29)', () => {
  const text = `one ${value}\ntwo ${apiKey} three\nAuthorization: ${bearer}\n${keyBlock}\nafter`;
  const whole = redact(text);

  it('replaces the same as on the whole text, split in two at every place', () => {
    for (let at = 0; at <= text.length; at += 1) {
      expect(run([text.slice(0, at), text.slice(at)])).toBe(whole);
    }
  });

  it('replaces the same one character at a time', () => {
    expect(run([...text])).toBe(whole);
  });

  it('releases whole lines as they end and keeps the rest until the end', () => {
    const stream = createStreamRedactor(redact);
    expect(stream.write('first\nsec')).toBe('first\n');
    expect(stream.write('ond')).toBe('');
    expect(stream.end()).toBe('second');
    expect(stream.end()).toBe('');
  });

  const leftOut = `${REDACTED} (a line too long to check was left out)\n`;
  const begin = `${marks}BEGIN PRIVATE KEY${marks}`;
  const end = `${marks}END PRIVATE KEY${marks}`;

  it('never releases part of a line, however long it is below the limit', () => {
    const stream = createStreamRedactor(redact);
    expect(stream.write(`${'word '.repeat(2000)}Authorization: `)).toBe('');
    expect(stream.write('y'.repeat(9000))).toBe('');
  });

  it('leaves out a line over the limit, whole, and resumes at the next one', () => {
    const chunks = [
      `${'w '.repeat(60)}${value.slice(0, 6)}`,
      `${value.slice(6)} more`,
      ' and more\nnext line\n',
    ];
    expect(run(chunks, { maxHeld: 100 })).toBe(`${leftOut}next line\n`);
    expect(run(['x'.repeat(150), 'y'.repeat(150)], { maxHeld: 100 })).toBe(leftOut);
  });

  it('keeps leaving out when a line left out ends by naming a credential', () => {
    const out = run([`${'x'.repeat(150)} Authorization:`, '\n', `Basic ${'q'.repeat(20)}\nafter\n`], {
      maxHeld: 100,
    });
    expect(out).toBe(`${leftOut}after\n`);
  });

  it('leaves out a key block that starts on a line left out, however it arrives', () => {
    const body = 'k'.repeat(90);
    const text = `${'x'.repeat(150)} ${begin}\n${body}\n${body}\n${end}\nafter\n`;
    for (const chunks of [[text], [...text], [text.slice(0, 160), text.slice(160)]]) {
      const out = run(chunks, { maxHeld: 100 });
      expect(out).not.toContain('kkk');
      expect(out.endsWith('after\n')).toBe(true);
    }
  });

  it('keeps a private key block that outgrows the limit redacted until it ends', () => {
    const body = 'k'.repeat(90);
    const chunks = [`${begin}\n`, body, body, `${body}${end.slice(0, 9)}`, `${end.slice(9)}\nafter\n`];
    expect(run(chunks, { maxHeld: 100 })).toBe(`${REDACTED}\nafter\n`);
  });

  it('holds a line that names a credential until its value has arrived', () => {
    const pasted = ['abcdefgh', '12345678'].join('');
    for (const lead of ['Bearer', 'Authorization:', 'Authorization: Basic', '"authorization": "Bearer']) {
      const out = run([`${lead}\n`, `${pasted}\n`, 'after\n']);
      expect(out).not.toContain(pasted);
    }
  });

  it('redacts each line of a secret that holds line breaks, whatever the line ends are', () => {
    const lines = ['first-part-of-it', 'second-part-of-it', 'third-part-of-it'];
    const by = createRedactor({ environment: { MULTI_SECRET: lines.join('\r\n') } });
    const out = run(
      lines.map((line) => `${line}\n`),
      {},
      by,
    );
    expect(out).toBe(`${REDACTED}\n`.repeat(3));
  });

  it('holds a naming word however much blank space follows it', () => {
    const pasted = ['abcdefgh', '12345678'].join('');
    for (const gap of ['\n'.repeat(400), `${' '.repeat(400)}\n`]) {
      expect(run([`Bearer${gap}`, `${pasted}\n`])).not.toContain(pasted);
    }
  });

  it('redacts a multiline secret of short lines, and one with a trailing line end', () => {
    for (const [secret, printed] of [
      ['ab12cd\nef34gh\nij56kl', 'ab12cd\nef34gh\nij56kl\n'],
      ['pw12ab\r\n', 'pw12ab\n'],
    ] as const) {
      const by = createRedactor({ environment: { SHORT_SECRET: secret } });
      const out = run(printed.split(/(?<=\n)/), {}, by);
      expect(out).not.toMatch(/ab12cd|ef34gh|ij56kl|pw12ab/);
    }
  });

  it('does not take the frame lines of a key in a variable for secrets of their own', () => {
    const by = createRedactor({ environment: { A_PRIVATE_KEY: `${begin}\nmine-mine-mine\n${end}` } });
    expect(by(`${begin}\nsomeone-elses-key\n${end}`)).toBe(REDACTED);
  });
});
