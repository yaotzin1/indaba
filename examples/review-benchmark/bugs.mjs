// The defects planted into the reviewed change. Reviewers never see this file: they get a copy of the repository
// as it was at CHANGE, before the benchmark existed. Each `find` must occur exactly once in its file. A finding
// in that file which quotes one of the `marks` names the defect even when its line number is wrong.
export const CHANGE = '8b525e8';

export const BUGS = [
  {
    id: 'B1',
    marks: ["given.some"],
    file: 'packages/server/src/server.ts',
    what: 'One string among the lines of an input is enough, so lines that are not strings are accepted.',
    find: "!given.every((line) => typeof line === 'string')",
    replace: "!given.some((line) => typeof line === 'string')",
  },
  {
    id: 'B2',
    marks: ["name !== ''"],
    file: 'packages/tui/src/run-flow.ts',
    what: 'An input asked again and left empty keeps its refused answer instead of falling back to the default.',
    find: '.filter(([name]) => !asked.has(name)),',
    replace: ".filter(([name]) => name !== ''),",
  },
  {
    id: 'B3',
    marks: ["joined with `&&`", "uses `&&`"],
    file: 'packages/cli/src/run-control/index.ts',
    what: 'The two bounds on the arguments are joined with "and", so either one alone no longer refuses a start.',
    find: 'args.length / 2 > INPUT_LIMITS.options || length',
    replace: 'args.length / 2 > INPUT_LIMITS.options && length',
  },
  {
    id: 'B4',
    marks: ["sanitize(problem"],
    file: 'packages/cli/src/run-control/index.ts',
    what: 'A refusal message reaches the page without being sanitized.',
    find: `sanitize(problem.code === 'missing' ? \`"\${problem.input}" needs an answer.\` : problem.message),`,
    replace: `problem.code === 'missing' ? \`"\${problem.input}" needs an answer.\` : problem.message,`,
  },
  {
    id: 'B5',
    marks: ["line !== ''"],
    file: 'packages/web/src/ui/InputsForm.ts',
    what: 'Lines of spaces only are sent as items of a list.',
    find: ".filter((line) => line.trim() !== '')",
    replace: ".filter((line) => line !== '')",
  },
  {
    id: 'B6',
    marks: ["askAgain` stores", "askAgain` saves"],
    file: 'packages/web/src/ui/RunPanel.ts',
    what: 'A late reply is no longer dropped, so it replaces the view the person has moved on to.',
    find: `      setBusy(false);
      if (lookToken.current !== token) {
        return;
      }
      if (list !== undefined) {`,
    replace: `      setBusy(false);
      if (list !== undefined) {`,
    anchor: '      if (list !== undefined) {\n        setListing(list);',
  },
  {
    id: 'B7',
    marks: ["outOfDate = unknown"],
    file: 'packages/tui/src/run-flow.ts',
    what: 'Only the last refused input decides whether the form is out of date, so an unknown input before it is missed.',
    find: 'outOfDate ||= unknown === true;',
    replace: 'outOfDate = unknown === true;',
  },
  {
    id: 'B8',
    marks: ["slice(1)"],
    file: 'packages/tui/src/inputs-form.ts',
    what: 'Backspace on an empty line removes the first line of the list rather than the last.',
    find: 'lines: state.lines.slice(0, -1),',
    replace: 'lines: state.lines.slice(1),',
  },
];
