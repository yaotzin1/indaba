/** The filters of the workflow lists, the same rules as the web view's (specs/workflows-screen-redesign). Pure. */

export const WORKFLOW_STATES = ['all', 'valid', 'errors', 'hidden'] as const;
/** `errors` is invalid and missing; hidden workflows are in `hidden`, and in `all` only when asked for. */
export type WorkflowStateFilter = (typeof WORKFLOW_STATES)[number];

export const WORKFLOW_STATE_LABEL: Readonly<Record<WorkflowStateFilter, string>> = {
  all: 'All',
  valid: 'Valid',
  errors: 'Has errors',
  hidden: 'Hidden',
};

export interface Filterable {
  readonly name: string;
  readonly project: string;
  readonly path: string;
  readonly tags: readonly string[];
  readonly hidden: boolean;
  /** Invalid or missing. */
  readonly broken: boolean;
}

export interface WorkflowFilters {
  readonly state: WorkflowStateFilter;
  readonly project: string | undefined;
  readonly tag: string | undefined;
  readonly search: string;
  readonly showHidden: boolean;
}

export function passes(item: Filterable, filters: WorkflowFilters): boolean {
  if (filters.state === 'hidden' ? !item.hidden : item.hidden && !filters.showHidden) {
    return false;
  }
  if ((filters.state === 'valid' && item.broken) || (filters.state === 'errors' && !item.broken)) {
    return false;
  }
  if (filters.project !== undefined && item.project !== filters.project) {
    return false;
  }
  if (filters.tag !== undefined && !item.tags.includes(filters.tag)) {
    return false;
  }
  const needle = filters.search.toLowerCase();
  return (
    needle === '' ||
    [item.name, item.project, item.path, ...item.tags].join('\n').toLowerCase().includes(needle)
  );
}

/** Each value that occurs, once, in alphabetical order. */
export function valuesOf(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

/** What the filters in force say, for a line above the list; empty when none is. */
export function filterSummary(filters: WorkflowFilters, clean: (text: string) => string): string {
  const parts = [
    ...(filters.state === 'all' ? [] : [WORKFLOW_STATE_LABEL[filters.state]]),
    ...(filters.project === undefined ? [] : [`project ${clean(filters.project)}`]),
    ...(filters.tag === undefined ? [] : [`tag ${clean(filters.tag)}`]),
  ];
  return parts.join(', ');
}

/** At most three tags, then how many more. */
export function tagBadges(tags: readonly string[], clean: (text: string) => string): string {
  const shown = tags.slice(0, 3).map((tag) => `[${clean(tag)}]`);
  return [...shown, ...(tags.length > 3 ? [`+${tags.length - 3}`] : [])].join(' ');
}
