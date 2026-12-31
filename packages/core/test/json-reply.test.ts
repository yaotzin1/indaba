import { describe, expect, it } from 'vitest';
import { checkJsonReply, MAX_JSON_REPLY_CHARS } from '../src/index.js';

const reasonOf = (reply: string, keys: readonly string[] = []): string => {
  const checked = checkJsonReply(reply, keys);
  return checked.ok ? '' : checked.reason;
};

describe('checkJsonReply', () => {
  it('refuses an object followed by one extra brace inside an array (the reply of 2026-12-31)', () => {
    const reply = '{"findings":[{"line":1}},{"line":2}],"rejected":[]}';

    expect(reasonOf(reply, ['findings', 'rejected'])).toBe(
      'The reply is not valid JSON: unexpected "}" at line 1, column 24.',
    );
  });

  it('accepts one object, alone or inside one code fence', () => {
    const object = '{"findings":[],"rejected":[]}';
    for (const reply of [
      object,
      `  \n${object}\n`,
      `\`\`\`json\n${object}\n\`\`\``,
      `\`\`\`\r\n${object}\r\n\`\`\``,
    ]) {
      expect(checkJsonReply(reply, ['findings', 'rejected'])).toEqual({ ok: true, json: object });
    }
  });

  it('refuses text around the object, and anything but an object', () => {
    for (const reply of [
      'Here it is: {}',
      '{} done',
      '{}{}',
      '```json\n{}\n```\nDone.',
      '[]',
      '1',
      '"a"',
      'null',
    ]) {
      expect(checkJsonReply(reply, []).ok, reply).toBe(false);
    }
    expect(reasonOf('[]')).toBe('The reply is JSON but not one object.');
    expect(reasonOf('  ')).toBe('The reply is empty.');
  });

  it('names the missing keys from the list it was given, and does not look at values', () => {
    expect(reasonOf('{"findings":1}', ['findings', 'rejected', 'toString'])).toBe(
      'The reply has no key "rejected", "toString".',
    );
    expect(checkJsonReply('{"findings":null}', ['findings']).ok).toBe(true);
  });

  it('refuses a reply over the size limit', () => {
    expect(reasonOf(`{"a":"${'x'.repeat(MAX_JSON_REPLY_CHARS)}"}`)).toBe(
      `The reply is longer than ${MAX_JSON_REPLY_CHARS} characters.`,
    );
  });

  it('gives the line and column of the first wrong character and never quotes the reply', () => {
    const cases: readonly (readonly [string, string])[] = [
      ['{\n  "a": tru }', 'unexpected U+0020 at line 2, column 11'],
      ['{"a":1,}', 'unexpected "}" at line 1, column 8'],
      ['{"a" 1}', 'unexpected "1" at line 1, column 6'],
      ['{a:1}', 'unexpected "a" at line 1, column 2'],
      ['{"a":[1 2]}', 'unexpected "2" at line 1, column 9'],
      ['{"a":01}', 'unexpected "1" at line 1, column 7'],
      ['{"a":1.}', 'unexpected "}" at line 1, column 8'],
      ['{"a":1e+}', 'unexpected "}" at line 1, column 9'],
      ['{"a":-}', 'unexpected "}" at line 1, column 7'],
      ['{"a":"\\x"}', 'unexpected "x" at line 1, column 8'],
      ['{"a":"\\u12g4"}', 'unexpected "g" at line 1, column 11'],
      ['{"a":"\t"}', 'unexpected U+0009 at line 1, column 7'],
      ['{"a":1', 'it ends too early at line 1, column 7'],
      ['{"a":"secret', 'it ends too early at line 1, column 13'],
      ['{"a":true,"b":false,"c":null,"d":-1.5e3,"e":"\\u00e9\\n"}x', 'unexpected "x" at line 1, column 56'],
    ];
    for (const [reply, expected] of cases) {
      expect(reasonOf(reply), reply).toBe(`The reply is not valid JSON: ${expected}.`);
    }
  });

  it('still gives a reason for nesting deeper than the locator follows', () => {
    expect(reasonOf(`{"a":${'['.repeat(100000)}`)).toContain('The reply is not valid JSON');
  });
});
