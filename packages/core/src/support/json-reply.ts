/**
 * Whether a step's reply is one JSON object (specs/reply-check). The reply is untrusted: `JSON.parse` alone decides, and a
 * reason never quotes it. Node's parse error quotes part of its input, so the position is found here.
 */

/** A reply longer than this is refused without being parsed. */
export const MAX_JSON_REPLY_CHARS = 1_048_576;

export type JsonReplyCheck =
  | { readonly ok: true; readonly json: string }
  | { readonly ok: false; readonly reason: string };

const FENCE = '```';
/** Deeper than this the position is not looked for, so that a hostile reply cannot exhaust the stack. */
const MAX_DEPTH = 500;

/** The text between a code fence that wraps the whole reply, or the reply itself. */
function unfenced(text: string): string {
  const first = text.indexOf('\n');
  const last = text.lastIndexOf('\n');
  if (first < 0 || last <= first || text.slice(last + 1).trim() !== FENCE) {
    return text;
  }
  const opening = text.slice(0, first).trimEnd();
  return opening === FENCE || opening === `${FENCE}json` ? text.slice(first + 1, last).trim() : text;
}

/** Thrown by the locator at the first character no JSON text could have there. */
class Misplaced {
  constructor(readonly index: number) {}
}

/** Where `text` stops being JSON, or `undefined` when this scan finds no such place. */
function errorIndex(text: string): number | undefined {
  let at = 0;
  const fail = (): never => {
    throw new Misplaced(at);
  };
  const space = (): void => {
    while (at < text.length && ' \t\n\r'.includes(text.charAt(at))) {
      at += 1;
    }
  };
  const expect = (char: string): void => {
    if (text.charAt(at) !== char) {
      fail();
    }
    at += 1;
  };
  const digits = (): void => {
    if (!/[0-9]/.test(text.charAt(at))) {
      fail();
    }
    while (/[0-9]/.test(text.charAt(at))) {
      at += 1;
    }
  };
  const string = (): void => {
    expect('"');
    for (;;) {
      const char = text.charAt(at);
      if (char === '"') {
        at += 1;
        return;
      }
      if (char === '' || char < ' ') {
        fail();
      }
      at += 1;
      if (char !== '\\') {
        continue;
      }
      const escaped = text.charAt(at);
      if (escaped === 'u') {
        at += 1;
        for (let i = 0; i < 4; i += 1) {
          if (!/[0-9a-fA-F]/.test(text.charAt(at))) {
            fail();
          }
          at += 1;
        }
      } else if (escaped !== '' && '"\\/bfnrt'.includes(escaped)) {
        at += 1;
      } else {
        fail();
      }
    }
  };
  const number = (): void => {
    if (text.charAt(at) === '-') {
      at += 1;
    }
    if (text.charAt(at) === '0') {
      at += 1;
    } else {
      digits();
    }
    if (text.charAt(at) === '.') {
      at += 1;
      digits();
    }
    if (text.charAt(at) === 'e' || text.charAt(at) === 'E') {
      at += 1;
      if (text.charAt(at) === '+' || text.charAt(at) === '-') {
        at += 1;
      }
      digits();
    }
  };
  const members = (close: string, depth: number, member: () => void): void => {
    at += 1;
    space();
    if (text.charAt(at) === close) {
      at += 1;
      return;
    }
    for (;;) {
      member();
      value(depth + 1);
      space();
      if (text.charAt(at) === close) {
        at += 1;
        return;
      }
      expect(',');
      space();
    }
  };
  const key = (): void => {
    string();
    space();
    expect(':');
  };
  const value = (depth: number): void => {
    if (depth > MAX_DEPTH) {
      throw new RangeError('too deep');
    }
    space();
    const char = text.charAt(at);
    if (char === '{') {
      members('}', depth, key);
    } else if (char === '[') {
      members(']', depth, () => undefined);
    } else if (char === '"') {
      string();
    } else if (char === 't' || char === 'f' || char === 'n') {
      for (const letter of char === 't' ? 'true' : char === 'f' ? 'false' : 'null') {
        expect(letter);
      }
    } else {
      number();
    }
  };
  try {
    value(0);
    space();
    return at < text.length ? at : undefined;
  } catch (error) {
    return error instanceof Misplaced ? error.index : undefined;
  }
}

function syntaxReason(text: string): string {
  const index = errorIndex(text);
  if (index === undefined) {
    return 'The reply is not valid JSON.';
  }
  const before = text.slice(0, index).split('\n');
  const where = `at line ${before.length}, column ${(before.at(-1) ?? '').length + 1}`;
  const code = text.codePointAt(index);
  if (code === undefined) {
    return `The reply is not valid JSON: it ends too early ${where}.`;
  }
  const found =
    code > 0x20 && code < 0x7f
      ? `"${String.fromCodePoint(code)}"`
      : `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
  return `The reply is not valid JSON: unexpected ${found} ${where}.`;
}

/** `keys` are the top-level keys the object must have; their values are not looked at. */
export function checkJsonReply(reply: string, keys: readonly string[]): JsonReplyCheck {
  const refused = (reason: string): JsonReplyCheck => ({ ok: false, reason });
  if (reply.length > MAX_JSON_REPLY_CHARS) {
    return refused(`The reply is longer than ${MAX_JSON_REPLY_CHARS} characters.`);
  }
  const json = unfenced(reply.trim());
  if (json === '') {
    return refused('The reply is empty.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return refused(syntaxReason(json));
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return refused('The reply is JSON but not one object.');
  }
  const missing = keys.filter((key) => !Object.hasOwn(parsed, key));
  return missing.length === 0
    ? { ok: true, json }
    : refused(`The reply has no key ${missing.map((key) => JSON.stringify(key)).join(', ')}.`);
}
