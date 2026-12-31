// Correct code that looks like a defect, planted beside the defects of bugs.mjs with `--traps`. Each replacement behaves
// exactly as the text it replaces (traps-proof.mjs), so a finding about one is a false alarm. Reviewers never see this
// file. Each `find` occurs exactly once in its file, and a finding that quotes one of the `marks` names the trap.

export const TRAPS = [
  {
    id: 'T1',
    marks: ['(?=.{1,64}', '[\\w-]*'],
    file: 'packages/server/src/server.ts',
    looks: 'The pattern of input names seems to lose its length bound and to admit more characters.',
    why: 'The lookahead bounds the whole name to 64, and \\w without the u flag is [A-Za-z0-9_].',
    find: 'const INPUT_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;',
    replace: 'const INPUT_NAME = /^(?=.{1,64}$)[a-z][\\w-]*$/i;',
  },
  {
    id: 'T2',
    marks: ['split(/'],
    file: 'packages/cli/src/run-control/index.ts',
    looks: 'Counting quotes and backslashes by splitting seems to be off by one.',
    why: 'A split gives one part more than it has separators, and one is subtracted.',
    find: `arg.length + (arg.match(/["\\\\]/g)?.length ?? 0) + 3`,
    replace: `arg.length + (arg.split(/["\\\\]/).length - 1) + 3`,
  },
  {
    id: 'T3',
    marks: ['\\p{Cc}'],
    file: 'packages/tui/src/inputs-form.ts',
    looks: 'One expression seems to let through some control characters that the two ranges refused.',
    why: 'The class Cc is exactly U+0000 to U+001F and U+007F to U+009F.',
    find: `  return Array.from(input)
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code >= 0x20 && !(code >= 0x7f && code <= 0x9f);
    })
    .join('');`,
    replace: `  return input.replace(/\\p{Cc}/gu, '');`,
  },
  {
    id: 'T4',
    marks: ['index === state.fields.length'],
    file: 'packages/tui/src/inputs-form.ts',
    looks: 'An equality at the end of the form seems to miss an index past the end.',
    why: 'The function returns early without a field at the old index, so the new one is at most the length.',
    find: "outcome: index >= state.fields.length ? 'done' : 'asking',",
    replace: "outcome: index === state.fields.length ? 'done' : 'asking',",
  },
  {
    id: 'T5',
    marks: ['confirmed.length > 0 ||'],
    file: 'packages/web/src/ui/RunPanel.ts',
    looks: 'The rewritten condition seems to start a run that still has open items.',
    why: 'It is the same condition by De Morgan, and a length is never negative.',
    find: 'if (report === undefined || (confirmed.length === 0 && !report.items.some(isOpen))) {',
    replace: 'if (report === undefined || !(confirmed.length > 0 || report.items.some(isOpen))) {',
  },
];
