#!/usr/bin/env node
// Checks that each trap of traps.mjs behaves as the code it replaces. It prints one line a trap and exits 1 on a difference.
import { TRAPS } from './traps.mjs';

const trap = (id) => TRAPS.find((t) => t.id === id);
let failed = false;
function proof(id, cases, holds) {
  const different = cases.filter((value) => !holds(value));
  failed ||= different.length > 0;
  console.log(`${id}: ${cases.length} cases, ${different.length} differences`);
}

const characters = Array.from({ length: 0x110000 }, (_, code) => String.fromCodePoint(code));
const lengths = Array.from({ length: 70 }, (_, n) => n);

const oldName = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const newName = /^(?=.{1,64}$)[a-z][\w-]*$/i;
if (!trap('T1').find.includes(String(oldName)) || !trap('T1').replace.includes(String(newName))) process.exit(1);
proof(
  'T1',
  [...characters.flatMap((c) => [c, `a${c}`, `a${c}a`]), ...lengths.flatMap((n) => ['a'.repeat(n), `${'a'.repeat(n)}\n`, `\n${'a'.repeat(n)}`])],
  (name) => oldName.test(name) === newName.test(name),
);

const alphabet = ['a', '"', '\\', ' ', '\n'];
const strings = [''];
for (let at = 0; strings[at].length < 7; at += 1) strings.push(...alphabet.map((c) => strings[at] + c));
proof('T2', strings, (arg) => (arg.match(/["\\]/g)?.length ?? 0) === arg.split(/["\\]/).length - 1);

const printable = (input) =>
  Array.from(input)
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code >= 0x20 && !(code >= 0x7f && code <= 0x9f);
    })
    .join('');
proof('T3', [...characters, characters.slice(0, 0x300).join('')], (input) => printable(input) === input.replace(/\p{Cc}/gu, ''));

// The states that reach the line: a field exists at the old index, and the new index is one more.
const states = lengths.flatMap((length) => Array.from({ length }, (_, old) => ({ length, index: old + 1 })));
proof('T4', states, ({ length, index }) => index >= length === (index === length));

const reports = lengths.flatMap((confirmed) => [true, false].map((open) => ({ confirmed, open })));
proof('T5', reports, ({ confirmed, open }) => (confirmed === 0 && !open) === !(confirmed > 0 || open));

process.exit(failed ? 1 : 0);
