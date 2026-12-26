/**
 * The keys of Home. One table: the key line, the `?` overlay and the documentation are all made from it, and a test fails
 * when they differ (specs/tui-home, AC-03). A key whose feature has not shipped is not in the table at all.
 */
export interface KeyDef {
  readonly id:
    | 'up'
    | 'down'
    | 'open'
    | 'new'
    | 'stop'
    | 'again'
    | 'workflows'
    | 'state'
    | 'flow'
    | 'search'
    | 'clear'
    | 'refresh'
    | 'help'
    | 'quit';
  /** As shown to the person. ASCII only, so it reads on any terminal. */
  readonly keys: string;
  readonly label: string;
  /** The word on the key line, where there is room for little. */
  readonly short: string;
  /** The key exists only when the caller supplied this option (a view that is not wired is absent, never empty). */
  readonly needs?: 'openRun' | 'runs' | 'workflows';
}

export const KEYS: readonly KeyDef[] = [
  { id: 'up', keys: 'Up k', label: 'previous run', short: 'move' },
  { id: 'down', keys: 'Down j', label: 'next run', short: 'move' },
  { id: 'open', keys: 'Enter', label: 'open the run', short: 'open', needs: 'openRun' },
  { id: 'new', keys: 'n', label: 'start a workflow', short: 'new', needs: 'runs' },
  { id: 'stop', keys: 's', label: 'stop a run started here', short: 'stop', needs: 'runs' },
  { id: 'again', keys: 'R', label: "run the selected run's workflow again", short: 'again', needs: 'runs' },
  { id: 'workflows', keys: 'w', label: 'manage the workflow list', short: 'flows', needs: 'workflows' },
  { id: 'state', keys: 'f', label: 'filter by state', short: 'state' },
  { id: 'flow', keys: 'v', label: 'filter by workflow', short: 'workflow' },
  { id: 'search', keys: '/', label: 'search id, workflow and goal', short: 'find' },
  { id: 'clear', keys: 'x', label: 'clear the filters', short: 'clear' },
  { id: 'refresh', keys: 'r', label: 'refresh the list', short: 'reload' },
  { id: 'help', keys: '?', label: 'show or hide this help', short: 'help' },
  { id: 'quit', keys: 'q', label: 'quit', short: 'quit' },
];

/** The keys that work now, given what the caller wired. */
export function shippedKeys(available: {
  readonly openRun: boolean;
  readonly runs?: boolean;
  readonly workflows?: boolean;
}): readonly KeyDef[] {
  return KEYS.filter((key) => key.needs === undefined || available[key.needs] === true);
}
