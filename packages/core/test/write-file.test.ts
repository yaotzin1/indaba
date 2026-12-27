import { describe, expect, it } from 'vitest';
import {
  failureTail,
  isForbiddenWriteTarget,
  MAX_PACKET_OUTPUT_BYTES,
  MAX_PACKET_PROMPT_BYTES,
  packetDigestInput,
  parseFileReply,
  readTaskPacket,
} from '../src/index.js';

const HASH = 'a'.repeat(64);
const raw = (change: Record<string, unknown> = {}): Record<string, unknown> => ({
  version: 1,
  target: { path: 'src/a.mjs', sha256: null },
  prompt: 'write it',
  max_output_bytes: 100,
  manifest: { packet_sha256: HASH },
  ...change,
});

describe('parseFileReply', () => {
  const wrap = (content: string): string => `<<<ISK_FILE\n${content}ISK_FILE>>>`;

  it('keeps the newline of the last content line', () => {
    expect(parseFileReply(wrap('a\n'))).toEqual({ content: 'a\n' });
    expect(parseFileReply(`${wrap('a\n\n')}\n`)).toEqual({ content: 'a\n\n' });
  });

  it('reads CRLF as LF and allows empty content', () => {
    expect(parseFileReply('<<<ISK_FILE\r\na\r\nISK_FILE>>>\r\n')).toEqual({ content: 'a\n' });
    expect(parseFileReply(wrap(''))).toEqual({ content: '' });
  });

  it('keeps markers that are inside the content', () => {
    expect(parseFileReply(wrap('ISK_FILE>>>\n<<<ISK_FILE\n'))).toEqual({
      content: 'ISK_FILE>>>\n<<<ISK_FILE\n',
    });
  });

  it.each([
    ['a preamble', `Here it is:\n${wrap('a\n')}`],
    ['text after the end', `${wrap('a\n')}\nDone.`],
    ['two final newlines', `${wrap('a\n')}\n\n`],
    ['a short closing marker', '<<<ISK_FILE\na\nISK_FILE>>'],
    ['a closing marker on a content line', '<<<ISK_FILE\naISK_FILE>>>'],
    ['only the opening', '<<<ISK_FILE\n'],
    ['a code fence', '```\na\n```'],
  ])('refuses %s', (_name, reply) => {
    expect(parseFileReply(reply)).toEqual({ error: 'format_error' });
  });
});

describe('readTaskPacket', () => {
  it('reads a packet', () => {
    expect(readTaskPacket(raw())).toEqual({
      packet: {
        target: { path: 'src/a.mjs', sha256: null },
        prompt: 'write it',
        maxOutputBytes: 100,
        packetSha256: HASH,
      },
    });
  });

  it.each([
    ['not an object', 'x'],
    ['another version', raw({ version: 2 })],
    ['no target', raw({ target: undefined })],
    ['a bad hash', raw({ target: { path: 'a', sha256: 'zz' } })],
    ['no prompt', raw({ prompt: '' })],
    ['a large prompt', raw({ prompt: 'ą'.repeat(MAX_PACKET_PROMPT_BYTES) })],
    ['no limit', raw({ max_output_bytes: 0 })],
    ['a large limit', raw({ max_output_bytes: MAX_PACKET_OUTPUT_BYTES + 1 })],
    ['no packet hash', raw({ manifest: {} })],
  ])('refuses %s', (_name, value) => {
    expect(readTaskPacket(value)).toHaveProperty('error');
  });

  it('builds the hashed text from the version, limit, target and prompt', () => {
    const result = readTaskPacket(raw());
    expect('packet' in result && packetDigestInput(result.packet)).toBe(
      '1\u0000100\u0000src/a.mjs\u0000null\u0000write it',
    );
  });
});

describe('isForbiddenWriteTarget', () => {
  it.each([
    '',
    '/etc/x',
    '../x',
    'a/../b',
    'a//b',
    './a',
    'a\\b',
    '.git/hooks/pre-commit',
    'src/.GIT/config',
    '.isk/topology.yml',
    '.Indaba/x',
    'C:/x',
    'a.txt:stream',
    '.git./config',
    'dir /x',
  ])('refuses %j', (path) => {
    expect(isForbiddenWriteTarget(path)).toBe(true);
  });

  it('allows an ordinary path', () => {
    expect(isForbiddenWriteTarget('services/orders/src/.env.example')).toBe(false);
    expect(isForbiddenWriteTarget('.github/x.yml')).toBe(false);
  });
});

describe('failureTail', () => {
  it('keeps the end within the byte limit without splitting a character', () => {
    expect(failureTail('abcdef', 3)).toBe('def');
    expect(failureTail('ąćę', 5)).toBe('ćę');
    expect(failureTail('a😀', 4)).toBe('😀');
    expect(failureTail('  short  ')).toBe('short');
  });
});
