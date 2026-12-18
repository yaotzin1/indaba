/** The words of the section "Your own rules" (specs/work-graph-feature-rules, ux-panel.md, section 5). */
const counted = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

export const rulesMessages = {
  title: 'Your own rules',
  lead: 'Put folders, files or single changes into a feature you name. Indaba remembers your rules on this computer.',
  releases: 'Your own rules are paused while grouping by Releases. Switch grouping above to use them.',
  step1: '1. Tick what belongs together',
  step1Help:
    'Tick one or more rows below. Folder and file rules also catch future changes, whereas a single-change rule moves only that one change.',
  tabsLabel: 'What to show',
  unsortedTab: (n: number): string => `Unsorted (${n})`,
  allTab: (n: number): string => `All folders (${n})`,
  filter: 'Filter list',
  filterHint: 'Type part of a folder, file or change…',
  clearFilter: 'Clear filter',
  groups: {
    folder: (n: number): string => `Unsorted folders (${n})`,
    file: (n: number): string => `Unsorted files (${n})`,
    commit: (n: number): string => `Unsorted changes (${n})`,
  },
  kind: { folder: 'folder', file: 'file', commit: 'single change' },
  currentlyIn: (feature: string): string => `currently in ${feature}`,
  nothingUnsorted:
    'Everything in this period already belongs to a feature. Switch to All folders to reorganise folders.',
  noMatch: (query: string): string => `Nothing matches "${query}".`,
  step2: (n: number): string => `2. Selected (${n})`,
  nothingSelected: 'Nothing is selected yet. Tick at least one folder, file or change in step 1.',
  clearAll: 'Clear all',
  remove: 'Remove',
  unselect: (label: string): string => `Unselect ${label}`,
  step3: '3. Name the feature',
  featureName: 'Feature name',
  featureHint: 'New or existing name, such as Billing',
  existing: 'Existing features:',
  save: 'Save rule',
  idle: 'Tick items in step 1 and enter a feature name to see what Save rule will do.',
  willCreate: (feature: string): string =>
    `Save rule will create "${feature}", move matching changes into it, and highlight it on the graph.`,
  willMove: (feature: string): string =>
    `Save rule will move matching changes into "${feature}" and highlight it on the graph.`,
  badName: 'Enter a feature name of 1 to 80 characters other than "unsorted".',
  noSelection: 'Tick at least one folder, file or change in step 1 first.',
  full: 'You reached the limit of 500 saved rules; undo an older rule first.',
  saved: (n: number): string => `Saved rules (${n})`,
  savedHelp: 'Undo any rule to return its changes to automatic grouping.',
  noRules: 'You have not saved any rules yet.',
  undo: 'Undo',
  effect: {
    moved: (feature: string, commits: number, files: number): string =>
      `Updated "${feature}": ${counted(commits, 'commit')} and ${counted(files, 'file')} moved into it.`,
    noneInPeriod: (feature: string): string =>
      `Saved rule for "${feature}". Zero commits moved in this period; choose All time to check older changes.`,
    none: (feature: string): string =>
      `Saved rule for "${feature}", although zero commits moved because another rule claimed those changes.`,
    undone: (target: string, feature: string, commits: number, files: number): string =>
      `Undid rule for ${target}: ${counted(commits, 'commit')} and ${counted(files, 'file')} left "${feature}".`,
    grouped: (mode: string, features: number, unsorted: number): string =>
      `Now grouping by ${mode}: showing ${counted(features, 'feature')} and ${counted(unsorted, 'unsorted commit')}.`,
  },
} as const;
