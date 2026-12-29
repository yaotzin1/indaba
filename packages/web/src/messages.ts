import type { WorkGrouping, WorkGroupingChoice, WorkGroupingMode } from '@indaba/core';

/** What each grouping does: its sentence before the examples, what follows them, and what it says with none. */
const CHOICES: Readonly<Record<WorkGroupingMode, readonly [string, string, string]>> = {
  auto: [
    'Combines change notes and project folders',
    ' (recommended)',
    'Uses change notes and folder names; no main folders stood out yet.',
  ],
  specs: ['Makes one feature per folder under specs/', '', 'This project has no specs/ folders.'],
  folders: ['Makes one feature per main folder', '', 'This project has no main folders yet.'],
  packages: ['Makes one feature per package folder', '', 'This project has no package folders.'],
  releases: ['Makes one group per tagged version', '', 'This project has no tagged versions yet.'],
};

const counted = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

const FOLDER_NOUNS = {
  packages: 'package',
  containers: 'module folder',
  'source-folders': 'source folder',
  'top-folders': 'top-level folder',
} as const;

function groupingSentence(grouping: WorkGrouping): string {
  const { mode, layout, modules, covered, considered, examples, reason, choices } = grouping;
  if (mode === 'specs' || mode === 'releases') {
    const choice = choices.find((c) => c.mode === mode);
    const found = choice?.count ?? 0;
    const names = choice?.examples ?? [];
    if (mode === 'specs') {
      return found === 0
        ? 'Grouping by specs: no spec folder was found, so only stated and chosen features are used.'
        : `Grouping by specs: ${counted(found, 'spec folder')}, such as ${names.join(' and ')}. A commit that states its feature keeps it.`;
    }
    return found === 0
      ? 'Grouping by releases: there is no tag, so every commit is unreleased.'
      : `Grouping by releases: ${counted(found, 'release')}, the newest ${names[0] ?? ''}. Each holds the commits since the tag before it.`;
  }
  if (layout !== 'none') {
    const held = `${counted(modules, FOLDER_NOUNS[layout])}, such as ${examples.join(' and ')}, hold ${covered} of ${considered} files, not counting docs, tests and tooling folders.`;
    return mode === 'auto'
      ? `Auto grouping: ${held} Other rules also apply.`
      : `Grouping by ${mode}: ${held}`;
  }
  if (mode !== 'auto') {
    return `Grouping by ${mode}: no ${mode} were found, so only chosen features are used.`;
  }
  return reason === 'too-few-files'
    ? 'Auto grouping: no project folders are used, because there are fewer than 6 files to judge, not counting docs, tests and tooling folders. Other rules still apply.'
    : 'Auto grouping: no project folders are used, because no clear set of modules was found. Other rules still apply.';
}

/**
 * Every string the page shows (AC-20). One catalogue, in English; a translation replaces this object. Functions take
 * the values a sentence needs, so word order stays a translator's choice.
 */
export const messages = {
  appName: 'Indaba',
  nav: { label: 'Main', runs: 'Runs', workflows: 'Workflows', graph: 'Graph', settings: 'Settings' },
  skipToContent: 'Skip to the content',
  readOnly: 'Read-only',
  readOnlyTitle:
    'This page never starts or changes a run; it writes only indaba.config, from Settings, and the grouping of the graph',
  canRun: 'Runs and stops',
  canRunTitle:
    'This page can start a workflow and stop a run it started; runs started in a terminal are only shown',
  live: {
    connecting: 'Connecting',
    live: 'Live',
    reconnecting: 'Reconnecting',
    unavailable: 'Server stopped',
    ended: 'Run ended',
  },
  theme: { legend: 'Theme', system: 'System', light: 'Light', dark: 'Dark' },

  runs: {
    title: 'Runs',
    lead: 'The runs on this machine, newest first.',
    gridLabel: 'Runs on this machine',
    run: 'Run',
    workflow: 'Workflow',
    state: 'State',
    started: 'Started',
    cost: 'Cost',
    unnamed: 'unnamed',
    emptyTitle: 'No runs yet',
    emptyBody: 'Start one in a terminal and it appears here while it runs.',
    emptyBodyCanRun: 'Run a workflow from here, or start one in a terminal; it appears here while it runs.',
    emptyCommand: 'indaba run workflow.yml',
    runWorkflow: 'Run a workflow',
    newWorkflow: 'New workflow',
    duration: 'Duration',
    actions: 'Actions',
    noDuration: '–',
    stripLabel: 'Summary of the runs',
    active: 'Active runs',
    needsAttention: 'Needs attention',
    successRate: 'Success rate (7 days)',
    totalCost: 'Total cost (7 days)',
    noFinished: 'no finished runs',
    successRateValue: (rate: number): string => `${Math.round(rate * 100)}%`,
    costAtLeast: (money: string): string => `at least ${money}`,
    costCutTitle:
      'The list is long, so the newest runs were counted and older ones in these 7 days were not.',
    filterLabel: 'Filter the runs',
    statePills: 'State',
    pillAll: 'All',
    pillRunning: 'Running',
    pillEscalated: 'Escalated',
    pillFailed: 'Failed',
    pillCompleted: 'Completed',
    workflowFilter: 'Workflow',
    allWorkflows: 'All workflows',
    search: 'Search by run id, workflow or goal',
    searchPlaceholder: 'Search runs',
    count: (shown: number, all: number): string =>
      shown === all
        ? `${shown} ${shown === 1 ? 'run' : 'runs'}`
        : `${shown} of ${all} ${all === 1 ? 'run' : 'runs'}`,
    noMatch: 'No run matches.',
    clearFilters: 'Clear filters',
    atStep: (step: string): string => `at step ${step}`,
    copy: 'Copy',
    copied: 'Copied',
    copyLabel: (id: string): string => `Copy the run id ${id}`,
    copyFailed: 'The run id could not be copied.',
    rerun: 'Run again',
    rerunLabel: (name: string): string => `Run ${name} again`,
    rerunNoWorkflow: 'This workflow is no longer in the registry, so it cannot be run again from here.',
    rerunInvalid: 'This workflow has problems, so it cannot be run again until they are fixed.',
    rerunAmbiguous:
      'More than one workflow has this name, so open the Workflows screen to choose which to run.',
    rerunNote:
      'It starts the workflow again with its confirmations; the inputs of the earlier run are not replayed.',
    stopNotHere: 'Only a run this server started can be stopped here.',
  },

  /** The Graph screen: features and the files they changed (specs/work-graph-web). */
  work: {
    title: 'Graph',
    lead: 'The project is in the middle, its features are around it, and the files each feature changed are on the outside.',
    loading: 'Reading the history of the project. This can take a while; you can leave this screen.',
    notGit: 'This folder is not a git repository',
    notGitBody: 'The graph is read from git history. The rest of this page works as before.',
    empty: 'No commits yet',
    emptyBody: 'The graph appears after the first commit.',
    unavailable: 'This server does not offer the graph.',
    unavailableNext: 'Start it again with a current version of indaba ui.',
    failed: 'The graph could not be read',
    failedBody: 'Something went wrong while the page read it.',
    retry: 'Try again',
    shallow: 'This clone is shallow, so older commits are missing from the graph.',
    stopped: 'The history is long, so only its newest part was read.',
    folder: 'Folder',
    search: 'Find a feature or a file',
    matches: (n: number): string => (n === 1 ? '1 match' : `${n} matches`),
    showList: 'Show as list',
    showPicture: 'Show as picture',
    canvasLabel: (project: string): string => `Graph of ${project}`,
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    zoomReset: 'Show the whole graph',
    turnLeft: 'Turn left',
    turnRight: 'Turn right',
    detailsLabel: 'Inspect',
    hint: 'Click any circle to read its details, or move with the arrow keys and press Enter.',
    open: 'Open',
    closeGroup: 'Close',
    focus: 'Focus on this',
    overview: 'Back to the overview',
    clear: 'Close details',
    pickUnsorted: 'Pick unsorted items',
    paneTitle: 'Organise graph',
    moveLeft: 'Move to left',
    moveRight: 'Move to right',
    hidePane: 'Hide panel',
    showPane: 'Show panel',
    dismiss: 'Dismiss',
    updated: 'Updated',
    periodTitle: 'Time period',
    periodHelp: 'Show only changes saved during this time.',
    periods: {
      all: 'All time',
      '7': 'Last 7 days',
      '30': 'Last 30 days',
      '90': 'Last 90 days',
      year: 'Last year',
      custom: 'Between two dates',
    },
    fromDate: 'From date',
    toDate: 'To date',
    wrongDates: 'Choose a start date that is on or before the end date.',
    emptyPeriod: 'No changes in this period',
    emptyPeriodBody: (since: string, until: string): string =>
      `No changes were saved between ${since} and ${until}. Pick a wider period or show everything.`,
    showAll: 'Show all time',
    showingAll: (commits: number, files: number): string =>
      `Showing all time: ${counted(commits, 'commit')} (saved sets of changes) across ${counted(files, 'file')}.`,
    showingPeriod: (label: string, since: string, until: string, commits: number, files: number): string =>
      `Showing ${label} (${since} to ${until}): ${counted(commits, 'commit')} across ${counted(files, 'file')}.`,
    project: 'Project',
    feature: 'Feature',
    file: 'File',
    rulesTitle: 'How its commits were assigned',
    filesChanged: 'Files changed',
    changedBy: 'Changed by',
    changedWith: 'Often changed with',
    earlier: (paths: string): string => `Earlier called ${paths}`,
    times: (n: number): string => (n === 1 ? '1 commit' : `${n} commits`),
    andMore: (n: number): string => `and ${n} more, all in the list`,
    showMore: (n: number): string => `Show ${n} more`,
    facts: {
      commits: 'Commits',
      features: 'Features',
      files: 'Files',
      first: 'First change',
      last: 'Last change',
      large: 'Commits too large to link files',
    },
    columns: {
      feature: 'Feature',
      commits: 'Commits',
      files: 'Files',
      first: 'First change',
      last: 'Last change',
      rules: 'Assigned by',
      file: 'File',
      changedBy: 'Changed by',
      changedWith: 'Often changed with',
    },
    grouping: (grouping: WorkGrouping): string => {
      const each = grouping.shared === 'each' && grouping.mode !== 'releases';
      return `${groupingSentence(grouping)}${each ? ' A commit that touches several features counts in each.' : ''}`;
    },
    panelTitle: 'How features are grouped',
    panelHelp:
      'Choose how Indaba turns project history into feature circles. Your own rules override every choice except Releases.',
    modes: {
      auto: 'Auto',
      specs: 'Specs',
      folders: 'Folders',
      packages: 'Packages',
      releases: 'Releases',
    },
    choice: ({ mode, count, examples }: WorkGroupingChoice): string => {
      const [lead, after, none] = CHOICES[mode];
      return count === 0 ? none : `${lead}, such as ${examples.join(' and ')}${after}.`;
    },
    sharedEach: 'Count a change that touches several features in each of them',
    sharedHelp:
      'When unticked, each change goes to the single feature that holds most of its files, although your folder and file rules can still take their own files out of it.',
    saving: 'Updating the graph…',
    allLines: 'Show all dashed lines',
    unreadable: 'The saved rules file could not be read, so Auto grouping is used.',
    unsaved: 'Your change applies now, although it could not be saved to disk.',
    changeFailed: 'The graph could not be updated. Try again.',
    rule: (rule: string, kind: 'recorded' | 'guessed' | 'none', count: number): string => {
      const names: Readonly<Record<string, string>> = {
        trailer: 'Indaba-Feature trailer',
        'spec-directory': 'spec folder',
        layout: 'project folder',
        merge: 'merged branch',
        ticket: 'ticket number',
        scope: 'commit scope',
        unsorted: 'no rule matched',
        release: 'release',
        chosen: 'your choice',
      };
      const note = kind === 'none' ? '' : `, ${kind}`;
      return `${names[rule] ?? rule}${note}: ${count}`;
    },
    group: (id: string, count: number): string => {
      if (id === 'group:features') return `Other features (${count})`;
      if (id === 'group:unsorted') return `Unsorted (${count})`;
      return `Shared files (${count})`;
    },
    more: (count: number, unit: string): string => `${count} more ${unit}`,
    filesLeftOut: (count: number): string => `Files not in the picture (${count})`,
    aboutFolded: (id: string): string => {
      if (id === 'group:features')
        return 'Features with fewer commits, folded together. Open it to see them.';
      if (id === 'group:unsorted') return 'Commits that no rule assigned to a feature, and their files.';
      if (id === 'group:shared') return 'Files that many features changed, counted once here.';
      return 'These are not drawn, to keep the picture readable. The list holds all of them.';
    },
    nodeLabel: (kind: string, name: string, count: number, unit: string, guessed: boolean): string => {
      if (kind === 'more' || kind === 'group') return name;
      return `${kind} ${name}, ${count} ${unit}${guessed ? ', guessed' : ''}`;
    },
    folded: (n: { readonly features: number; readonly files: number; readonly shared: number }): string =>
      `Folded into groups: ${n.features} features, ${n.files} files and ${n.shared} shared files. The list has all of them.`,
    legend: {
      label: 'Legend',
      recorded: 'Feature (recorded)',
      guessed: 'Feature (guessed)',
      group: 'Folded group',
      cochange: 'Changed together',
      fewer: 'fewer commits',
      more: 'more commits',
      activity: 'Commits in the period',
      help: 'Keyboard keys',
      helpTitle: 'Keyboard keys',
      keysList: [
        ['Arrow keys', 'move between nodes'],
        ['Shift and arrow keys', 'move the picture'],
        ['[ and ]', 'turn the picture'],
        ['+ and -', 'zoom'],
        ['0', 'show the whole graph'],
        ['Enter', 'select a node'],
        ['Escape', 'close this help or the selection'],
      ] as readonly (readonly [string, string])[],
    },
    pills: {
      commits: (n: number): string => counted(n, 'commit'),
      files: (n: number): string => counted(n, 'file'),
      packages: (n: number): string => counted(n, 'package'),
      commitsTitle: 'Commits (saved sets of changes) in the chosen period',
      filesTitle: 'Files those commits changed',
      packagesTitle: 'Packages that the features belong to, taken from the folders of their files',
    },
    zoomValue: (percent: number): string => `${percent}%`,
    zoomLabel: 'Zoom',
    zoomBar: 'View controls',
    arcTitle: (name: string, files: number): string => `${name}: ${counted(files, 'file')}`,
    colourTitle: 'Color by',
    colourModes: {
      package: 'Package',
      activity: 'Activity / Hotspots',
      recorded: 'Recorded vs Guessed',
    },
    colourHelp:
      'Package colours features by the folder of their files. Activity shades them by their commits in the period.',
    groupTitle: 'Group features by',
    autoRecommended: 'Auto (recommended)',
    tabsLabel: 'Graph settings',
    tabView: 'View',
    tabRules: 'Rules',
    inspect: 'Inspect',
    paneHelp:
      'The project is in the middle, its features are around it, and the arcs on the outside show how many files each feature changed. Zoom in or select a feature to see its files.',
    dateRange: 'Date range',
    periodsShort: { all: 'All', '7': '7d', '30': '30d', '90': '90d', year: '1y', custom: 'Date range' },
    kindFeature: (guessed: boolean): string => `Feature (${guessed ? 'guessed' : 'recorded'})`,
    kindGroup: 'Folded group',
    showMoreFiles: (n: number): string => `Show ${n} more`,
    coupledWith: 'Often changed with',
  },

  /** The Workflows screen: the registry's list and what a person does to it (specs/web-app-registry). */
  registry: {
    title: 'Workflows',
    lead: 'Every workflow Indaba found in your folders. A name, a project, tags and hiding are kept by Indaba beside the files; the files are never changed here.',
    gridLabel: 'Workflows in your folders',
    loading: 'Reading the list of workflows...',
    unavailable: 'This server does not offer the list of workflows.',
    unavailableNext: 'Start it again with a current version of indaba ui.',
    empty: 'No workflow found yet.',
    emptyBody:
      'Indaba lists files named *.workflow.ai.yml (or .yaml) and .indaba/workflow.ai.yml in the folders it looks in. Import a folder to add another place.',
    scanLimit: {
      title: 'The scan stopped at its limit, so some files may be missing',
      found: (n: number): string => `Found ${n} ${n === 1 ? 'workflow' : 'workflows'} so far.`,
      next: 'Scan again, or import a smaller folder to see the rest.',
    },
    filters: {
      label: 'Filter the list',
      state: 'State',
      all: 'All',
      valid: 'Valid',
      errors: 'Has errors',
      hidden: 'Hidden',
      project: 'Project',
      allProjects: 'All projects',
      tags: 'Tags',
      tagsChosen: (n: number): string => `Tags (${n})`,
      noTags: 'No tags yet.',
      search: 'Search',
      clear: 'Clear filters',
      noMatch: 'No workflow matches.',
      noMatchBody: (total: number): string =>
        `${total} ${total === 1 ? 'workflow is' : 'workflows are'} on the list; change or clear the filters to see them.`,
    },
    rowActions: {
      run: 'Run',
      runLabel: (name: string): string => `Run ${name}`,
      edit: 'Edit',
      editLabel: (name: string): string => `Edit ${name}`,
      more: 'More',
      moreLabel: (name: string): string => `More actions for ${name}`,
      check: (name: string): string => `Select ${name}`,
      viewSource: 'View source',
      duplicate: 'Duplicate',
      editMetadata: 'Edit metadata',
      hide: 'Hide from list',
      show: 'Show in list',
      remove: 'Remove from the list',
      cannotRun: {
        invalid: 'This workflow has errors, so it cannot run. Edit it first.',
        missing: 'The file is gone, so this workflow cannot run.',
        hidden: 'This workflow is hidden. Show it in the list to run it.',
        server: 'This server does not start runs.',
      },
      cannotEdit: {
        missing: 'The file is gone, so it cannot be edited.',
        server: 'This server does not open workflow files.',
      },
      extraTags: (n: number): string => `+${n}`,
    },
    bulk: {
      label: 'Actions on the checked workflows',
      checked: (n: number): string => `${n} ${n === 1 ? 'workflow' : 'workflows'} checked`,
      assignProject: 'Assign project',
      addTags: 'Add tags',
      hideSelected: 'Hide selected',
      clear: 'Uncheck all',
      tooMany: (max: number): string =>
        `More than ${max} workflows are checked. Uncheck some to change them together.`,
      projectTitle: (n: number): string => `Assign a project to ${n} ${n === 1 ? 'workflow' : 'workflows'}`,
      tagsTitle: (n: number): string => `Add tags to ${n} ${n === 1 ? 'workflow' : 'workflows'}`,
      projectLead:
        'Leave the project empty to use the folder name again. The workflow files are not changed.',
      tagsLead:
        'The tags are added to the ones each workflow already has. The workflow files are not changed.',
      apply: 'Apply',
      working: 'Working...',
      done: (n: number): string => `Changed ${n} ${n === 1 ? 'workflow' : 'workflows'}.`,
      partial: (changed: number, failed: number, why: string): string =>
        `Changed ${changed}, but ${failed} could not be changed: ${why} Those stay checked.`,
    },
    folders: (names: readonly string[]): string => `Looking in: ${names.join(', ')}.`,
    columns: {
      name: 'Name',
      project: 'Project',
      tags: 'Tags',
      lastResult: 'Last result',
      lastCost: 'Last cost',
      lastRun: 'Last run',
      state: 'State',
      check: 'Select',
      actions: 'Actions',
    },
    neverRun: 'never run',
    hiddenTag: 'hidden',
    state: { valid: 'valid', invalid: 'invalid', missing: 'missing' },
    toolbar: 'Actions on the list',
    scanAgain: 'Scan again',
    scanning: 'Scanning...',
    import: 'Import a folder',
    remove: 'Remove from the list',
    open: 'Open',
    close: 'Close',
    cancel: 'Cancel',
    working: 'Working...',
    announce: {
      saved: (name: string): string => `Saved the details of ${name}.`,
      hidden: (name: string): string => `${name} is hidden. Show hidden brings it back.`,
      shown: (name: string): string => `${name} is shown again.`,
      removed: (name: string): string => `${name} is no longer on the list. The file is untouched.`,
      copied: (name: string): string => `Copied to ${name}.`,
      added: (folder: string, found: number): string =>
        `Now looking in ${folder}: ${found} workflow ${found === 1 ? 'file' : 'files'}.`,
      alreadyCovered: (folder: string): string => `Indaba already looks in ${folder}.`,
      refreshed: 'The list is up to date.',
    },
    scan: {
      found: (n: number): string => `Found ${n} workflow ${n === 1 ? 'file' : 'files'}`,
      added: (n: number): string => `${n} new`,
      changed: (n: number): string => `${n} changed`,
      moved: (n: number): string => `${n} moved`,
      missing: (n: number): string => `${n} missing`,
      truncated: 'A limit stopped the scan, so some files may be missing.',
      recovered: 'The saved list could not be read, so it was set aside and started again.',
    },
    editDialog: {
      title: (name: string): string => `Details of ${name}`,
      lead: 'These are kept by Indaba, not in the file. Leave a name or a project empty to use the default again.',
      name: 'Name',
      nameHelp: "Empty: the workflow's own name.",
      project: 'Project',
      projectHelp: "Empty: the folder's name.",
      tags: 'Tags',
      tagsHelp: 'Separate tags with commas.',
      save: 'Save',
      nothing: 'Nothing changed.',
    },
    editProblems: {
      nameTooLong: (max: number): string => `The name is longer than ${max} characters.`,
      projectTooLong: (max: number): string => `The project is longer than ${max} characters.`,
      tooManyTags: (max: number): string => `There can be at most ${max} tags.`,
      tagTooLong: (max: number): string => `A tag can have at most ${max} characters.`,
    },
    copyDialog: {
      title: (name: string): string => `Copy ${name} to another project`,
      lead: 'The copy has the same content as the original. It is a new file in the folder you pick, and nothing is overwritten.',
      folder: 'Copy into',
      folderOption: (name: string, folder: string): string => `${name} (${folder})`,
      name: 'File name (optional)',
      nameHelp: 'Letters, digits, dots, dashes and underscores. Empty: the original file name.',
      nameBad: 'That file name has a character that cannot be used.',
      noFolders: 'There is no folder to copy into. Import a folder first.',
      copy: 'Copy',
      doneTitle: 'Copied',
      doneLead: (path: string): string => `The copy is ${path}. It is the same content as the original.`,
      review: 'Places you will usually want to change in the copy:',
      noReview: 'Nothing in it looks tied to the original project.',
      open: 'Open the copy',
    },
    importDialog: {
      title: 'Import a folder',
      lead: 'Type the path of a folder. Indaba shows where it leads before anything is added.',
      path: 'Folder path',
      pathHelp: 'The whole path, such as /home/you/projects/blog or C:\\projects\\blog.',
      look: 'Look at this folder',
      looking: 'Looking...',
      leadsTo: 'This path leads to:',
      found: (n: number, atLeast: boolean): string =>
        `Indaba found ${atLeast ? 'at least ' : ''}${n} workflow ${n === 1 ? 'file' : 'files'} in it.`,
      covered: 'Indaba already looks in this folder.',
      grant:
        'Indaba will list, and be able to run, the workflow files in this folder. Each file still asks you to confirm what it uses before its first run.',
      add: 'Add this folder',
      another: 'Choose another folder',
    },
    removeDialog: {
      title: (name: string): string => `Remove ${name} from the list?`,
      body: 'It leaves the list only. The file is not deleted, and you can bring it back by importing its folder again.',
      confirm: 'Remove from the list',
      notRemovable: (name: string): string =>
        `${name} cannot be removed, because it is a file Indaba finds on its own.`,
      hideInstead: 'Hide it instead: it stays out of the way, and Show hidden brings it back.',
      hideIt: 'Hide it',
    },
    refusal: {
      not_found: {
        message: 'This workflow is no longer in the list.',
        next: 'The list was read again.',
      },
      exists: {
        message: 'A file with this name is already in that folder, so nothing was copied.',
        next: 'Give the copy another name.',
      },
      outside_roots: {
        message: 'That folder is not one of the places Indaba looks in.',
        next: 'Pick a folder from the list, or import it first.',
      },
      would_return: {
        message: 'Indaba would list this file again at the next scan, so removing it would not last.',
        next: 'Hide it instead.',
      },
      not_a_workflow: {
        message: 'That is not a workflow file Indaba can list.',
        next: 'Check the file and try again.',
      },
      not_a_folder: {
        message: 'That is not a folder Indaba can read, or it is not the one shown.',
        next: 'Check the path, then look at it again.',
      },
      store_failed: {
        message: 'The list could not be saved.',
        next: 'Check that the folder can be written to, then try again.',
      },
      invalid_request: {
        message: 'Those details cannot be saved.',
        next: 'Check the name, the project and the tags.',
      },
    } as Readonly<Record<string, { readonly message: string; readonly next: string }>>,
    refusalOther: {
      message: 'The server did not do that.',
      next: 'Try again. If it keeps happening, look at the log of indaba ui.',
    },
  },

  /** The source view of a workflow (specs/web-app-editing-core). */
  editor: {
    back: 'Runs',
    backWorkflows: 'Workflows',
    title: (name: string): string => `Edit ${name}`,
    file: (path: string, project: string): string => `${path} in ${project}`,
    loading: 'Opening the file...',
    textLabel: 'The workflow file',
    keysHelp: 'Tab indents. To leave the editor with Tab, press Escape first.',
    problemsTitle: (n: number): string => (n === 1 ? 'One problem' : `${n} problems`),
    noProblems: 'No problems: indaba validate would accept this.',
    atLine: (line: number, column: number): string => `line ${line}, column ${column}`,
    goTo: (line: number): string => `Go to line ${line}`,
    save: 'Save',
    saving: 'Saving...',
    run: 'Run',
    runNeedsSave: 'Save the file, with no problems left, to run it.',
    status: {
      saved: 'Saved.',
      unsaved: 'Not saved yet.',
      checking: 'Checking...',
      savedWithProblems: 'Saved, with problems: it cannot run until they are fixed.',
    },
    leave: 'Your changes to this workflow are not saved. Leave anyway?',
    conflictTitle: 'The file changed on disk after you opened it',
    conflictBody:
      'Someone or something (another editor, git) saved it meanwhile, so yours was not saved. Compare the two and choose.',
    diskLabel: 'The version on disk',
    useDisk: 'Use the version on disk',
    keepMine: 'Keep mine and save',
    refusals: {
      workflow_not_found: 'This workflow is no longer in the project.',
      too_large:
        'This file is larger than 1 MiB, so the page does not open or save it. Edit it in your own editor.',
      not_text: 'This file is not text in UTF-8, so the page does not open it. Edit it in your own editor.',
      not_saved:
        'The file could not be saved; it is as it was. Check that its folder can be written, then save again.',
      other: 'The server did not save the file.',
    } as Readonly<Record<string, string>>,
  },

  /** The form of a workflow (specs/web-app-editing-forms). */
  form: {
    viewLabel: 'Show the workflow as',
    viewForm: 'Form',
    viewGraph: 'Graph',
    viewSource: 'Source',
    unavailable: (reason: string): string => `The form is not available: ${reason}`,
    reading: 'Reading the workflow...',
    workflowTitle: 'Workflow',
    rolesTitle: 'Roles',
    stepsTitle: 'Steps',
    noRoles:
      'No roles. A role names a runner and a model that several steps share; add one in the source view.',
    noSteps: 'No steps yet.',
    stepLabel: (id: string): string => (id === '' ? 'Step without an id' : `Step ${id}`),
    stepListLabel: 'Steps of this workflow',
    stepHasProblems: 'has problems',
    addStep: 'Add a step',
    addStepHelp:
      'A new step is added after the step shown, with the shell runner; give it a command or another runner.',
    moveUp: 'Move up',
    moveDown: 'Move down',
    removeStep: 'Remove',
    removeStepLabel: (id: string): string => `Remove step ${id}`,
    confirmRemove: (id: string): string =>
      `Remove step ${id}? Steps that depend on it keep its name, and the problems will say where.`,
    noIdActions: 'Give this step a unique id to move or remove it here.',
    notMapping: 'This is not a mapping of fields, so the form cannot show it. Change it in the source view.',
    notSet: 'Not set',
    notAvailable: (value: string): string => `${value} (not available here)`,
    notAStep: (value: string): string => `${value} (no such step)`,
    required: 'This cannot be empty.',
    notInteger: 'A whole number, such as 2.',
    listHelp: 'One per line.',
    fixed: (value: string): string => `${value} (the only version this Indaba reads)`,
    inSource: {
      not_in_form: 'Edited in the source view.',
      unknown_key: 'Not part of the workflow format; Indaba ignores it. Edited in the source view.',
      other_shape: 'Holds a value the form does not edit. Edited in the source view.',
      absent: 'Not in this file. Add it in the source view if this workflow needs it.',
    },
    showInSource: (key: string): string => `Show ${key} in the source view`,
    problemsHere: 'Problems in this step',
    problemsTop: 'Problems of the workflow',
    refused: (message: string): string => `That change was not made: ${message}`,
    permissions: {
      legend: 'What the agent may change',
      none: 'Not set',
      noneHelp:
        'No level in the file: each runner keeps its own built-in default, which is not a level you chose and may let the agent change files or run commands. Pick a level to choose; indaba plan says what each runner does.',
      read_only: 'Read only',
      read_onlyHelp: 'The agent may change nothing and run no command.',
      folders: 'Edit only these folders',
      foldersHelp: 'The agent may change files matching these globs and run no command.',
      full: 'Full access',
      fullHelp: "This step's agent can change anything and run anything and nobody approves it.",
      oldStyle:
        'old style: written as folders and a terminal rule, with no level. It is rewritten when you change it.',
      oldStyleFull:
        'old style: every folder and the terminal, with no level. It keeps the guard that checks the folders after the step; the level Full access does not.',
      refused: (runner: string, reason: string): string => `${runner} cannot do this: ${reason}`,
      checkedAfter: (runner: string): string =>
        `${runner}: the folders are checked after the step, not while it works.`,
      commandsNotLimited: (runner: string): string => `${runner}: commands the agent runs are not limited.`,
      // The reasons are keyed by the note ids of the catalog (AC-16); the page owns the words.
      reasons: {
        argument_unconfirmed: 'Indaba has not confirmed how to ask it for this level.',
        no_read_only_argument:
          'it has no way to run read-only that Indaba can hold while it works. The acp runner with the same agent can.',
        no_client_methods:
          'its bridge does not use the file and terminal requests Indaba answers, so nothing would hold the step to this level.',
        not_offered: 'it does not say it can hold this level.',
        cannot_act: 'it cannot act.',
      } as Readonly<Record<string, string>>,
      reasonOther: 'it cannot hold this level.',
      custom: 'Custom',
      customHelp:
        'A rule the presets do not describe; it is kept as it is. Change it in the source view, or pick a preset.',
      globs: 'Folders the agent may change',
      globsHelp: 'Globs, one per line, such as src/**.',
      rule: 'A sentence in the goal, such as "do not edit files", is a request, not a rule. These rules are checked over ACP as the agent asks, and for every runner by the diff_within_scope guard after the step.',
    },
    labels: {
      version: 'Version',
      name: 'Name',
      artifacts: 'Artifacts',
      owners: 'Owners',
      mcp_servers: 'MCP servers',
      defaults: 'Defaults',
      mcp_policy: 'MCP policy',
      runner: 'Runner',
      agent: 'Agent',
      model: 'Model',
      mcp: 'MCP servers',
      id: 'Id',
      role: 'Role',
      permissions: 'Permissions',
      goal: 'Goal',
      depends_on: 'Waits for',
      input_artifacts: 'Reads first',
      outputs: 'Must create',
      commands: 'Commands',
      guards: 'Guards',
      isolation: 'Isolation',
      on_failure: 'On failure',
      action: 'Action',
      target: 'Run again from',
      max_retries: 'Retries',
      consensus_with: 'Debates with',
      decision_type: 'Decided by',
      arbiter: 'Arbiter',
    } as Readonly<Record<string, string>>,
  },

  /** The graph of a workflow in edit mode (specs/web-app-editing-graph). */
  graph: {
    unavailable: (reason: string): string => `The graph is not available: ${reason}`,
    paletteLabel: 'Bricks',
    paletteTitle: 'Bricks',
    paletteLead: 'Drag onto the canvas or a step, or press Enter on one.',
    stepsHeading: 'Steps',
    failureHeading: 'If the selected step fails',
    bricks: {
      agent: {
        title: 'Agent step',
        detail: 'an agent from the catalog, with a goal',
      },
      api: {
        title: 'API step',
        detail: 'a model call over HTTP, read-only',
      },
      shell: {
        title: 'Shell step',
        detail: 'commands, first failure stops',
      },
      debate: {
        title: 'Debate',
        detail: 'two or more roles until they agree',
      },
      retry_step: {
        title: 'Retry a step',
        detail: 'go back to a step, up to n times',
      },
      escalate: {
        title: 'Escalate',
        detail: 'end the run as escalated',
      },
      fail: {
        title: 'Fail',
        detail: 'end the run as failed',
      },
    },
    canvasTitle: 'Canvas',
    expand: 'Expand the canvas',
    shrink: 'Back to the page',
    canvasLabel: 'The steps of this workflow as a graph',
    canvasHelp:
      'Select a step to edit it in the panel beside the canvas. Drag from a handle to another step to connect them, and from the failure handle to say where a failure leads. Choose the direction with Layout in the bar above. Every action is also in the panel beside the canvas.',
    layout: {
      label: 'Layout',
      horizontal: 'Horizontal',
      vertical: 'Vertical',
    },
    toolbar: {
      label: 'Canvas controls',
      zoom: 'Zoom',
      zoomOut: 'Zoom out',
      zoomIn: 'Zoom in',
      zoomValue: (percent: number): string => `${percent}%`,
      fit: 'Fit',
      grid: 'Grid',
      autoLayout: 'Auto-layout',
      keys: 'Plus and minus zoom the canvas and 0 fits the graph, while the canvas has the focus.',
    },
    emptyCanvas: 'No steps yet. Choose a step brick on the left to add the first step.',
    settingsLabel: 'Step settings',
    noStepSelected: 'Select a step on the canvas or add one from the bricks.',
    connectionsHeading: 'Connections',
    waitsForNone: 'Waits for no other step (runs first).',
    waitsForItem: (id: string, missing: boolean): string =>
      missing ? `Waits for ${id} (no such step)` : `Waits for ${id}`,
    disconnect: 'Disconnect',
    disconnectLabel: (fromId: string, stepId: string): string =>
      `Disconnect ${stepId} from waiting for ${fromId}`,
    failureRoute: (
      action: string,
      target: string | undefined,
      missing: boolean,
      max: number | undefined,
    ): string =>
      action === 'retry_step'
        ? `On failure: retry ${target ?? '?'}${missing ? ' (no such step)' : ''}${max !== undefined && max >= 1 ? `, up to ${max}` : ''}`
        : `On failure: ${action}`,
    clearFailure: 'Clear on failure',
    clearFailureLabel: (stepId: string): string => `Clear on_failure of step ${stepId}`,
    card: {
      noId: '(no id)',
      role: (name: string): string => `role: ${name}`,
      debate: (roles: readonly string[]): string =>
        roles.length === 0 ? 'debate' : `debate (${roles.join(' + ')})`,
      commands: (n: number): string => (n === 0 ? 'no commands' : n === 1 ? '1 command' : `${n} commands`),
      readOnly: 'read-only',
      writes: (globs: readonly string[]): string => `writes ${globs.join(', ')}`,
      fullAccess: 'full access',
      oldStyleFull: 'old style full access',
      customPermissions: 'custom permissions',
      runnerDefault: 'runner default',
      hasProblems: 'has problems',
      missingDep: (ids: readonly string[]): string => `missing: ${ids.join(', ')}`,
      missingRetry: (id: string): string => `retry missing: ${id}`,
      retriedBy: (ids: readonly string[]): string => `runs again if ${ids.join(', ')} fails`,
      edgeRetry: (source: string, target: string, max: number): string =>
        max >= 1
          ? `If ${source} fails: retry ${target} (up to ${max} ${max === 1 ? 'time' : 'times'})`
          : `If ${source} fails: return to ${target}`,
      kinds: {
        agent: 'Agent',
        shell: 'Shell',
        api: 'API',
        control: 'Control',
        debate: 'Debate',
      },
      newBadge: 'New',
      newStep: (id: string): string => `${id} (new: proposed by the assistant, not applied yet)`,
      newAria: (id: string): string => `${id}, new, proposed by the assistant and not applied yet.`,
      ariaStep: (id: string, runner: string, rule: string, problems: boolean): string =>
        `${id}${runner === '' ? '' : `, ${runner}`}${rule === '' ? '' : `, ${rule}`}${problems ? ', has problems' : ''}. Edit step.`,
    },
  },

  /** The Run a workflow panel and Stop (specs/web-app-actions). */
  actions: {
    panelTitle: 'Run a workflow',
    close: 'Close',
    loading: 'Looking for workflows...',
    listLabel: 'Workflows found in the projects served',
    lead: 'Each one runs as indaba run would, in a process of its own, against its project.',
    notice:
      'Runs started here stop when indaba ui stops: closing it, or Ctrl+C in its terminal, cancels them. To keep a run going on its own, start it in a terminal.',
    truncated:
      'Not every file was looked at: the search stopped at its limit. Name a workflow file with indaba run in a terminal to run one not listed.',
    none: 'No workflow file was found. Indaba lists files named *.workflow.ai.yml (or .yaml) and the project default .indaba/workflow.ai.yml.',
    run: 'Run',
    runLabel: (name: string): string => `Run ${name}`,
    edit: 'Edit',
    tagsLabel: 'Tags',
    hiddenMark: 'hidden',
    lastRun: (state: string, when: string, cost: string): string =>
      `Last run: ${state}, ${when}, cost ${cost}`,
    noRunYet: 'No run yet',
    showHidden: (n: number): string =>
      n === 1 ? 'Show the hidden workflow' : `Show the ${n} hidden workflows`,
    editLabel: (name: string): string => `Edit ${name}`,
    inProject: (path: string, project: string): string => `${path} in ${project}`,
    invalid: 'Cannot run: it has problems',
    confirmTitle: (name: string): string => `Before ${name} runs for the first time`,
    confirmLead:
      'This is what the workflow file says it will use. Run it only if you expect all of it. You are asked again whenever the file changes.',
    runners: 'Runners',
    commands: 'Commands it runs',
    noCommands: 'No command is named in the file.',
    permissions: 'What each step may touch',
    needsPerson: 'Steps that need a person',
    needsPersonNote:
      'A run started here has no terminal, so these steps cannot ask you and end as escalated. Run the workflow in a terminal to answer them.',
    limit:
      'This covers only what the workflow file declares. It does not cover scripts a command calls, indaba.config, plugins, or what an agent then does with its own tools.',
    confirmRun: 'Run it',
    fullTitle: (name: string): string => `${name} has steps with full access`,
    fullHeading: 'Steps with full access',
    fullLead:
      'You are asked every time, even when you ran this file before. These steps run with no limit from Indaba and nobody approves what their agent does.',
    fullSentence: "this step's agent can change anything and run anything and nobody approves it",
    fullStep: (stepId: string, runners: readonly string[]): string =>
      runners.length === 0 ? stepId : `${stepId} (${runners.join(', ')})`,
    fullRun: 'Run it with full access',
    back: 'Back to the list',
    checkingTitle: (name: string): string => `Looking at what ${name} needs...`,
    checkingNote: 'This takes a moment. You can start without waiting.',
    readinessTitle: (name: string): string => `${name}: what this run needs`,
    readinessLead:
      'This is what Indaba could see before the run. It never stops you: you can start with anything below still open, and the run fails the way it would anyway.',
    readinessCount: (ready: number, open: number): string => `${ready} ready, ${open} to look at`,
    readinessNothing: 'Nothing is left to look at.',
    readinessCritical: 'Critical',
    readinessMissing: 'Missing',
    readinessNeedsYou: 'Needs you',
    readinessUnsure: 'Not checked',
    readinessHow: 'How: ',
    readinessConfirm: 'Confirm for this run',
    readinessConfirmLabel: (message: string): string => `Confirm for this run: ${message}`,
    readinessConfirmNote: 'A confirmation lasts for this run only. You are asked again next time.',
    readinessStart: 'Start',
    readinessStartAnyway: 'Start anyway',
    readinessListLabel: 'What the run needs',
    starting: (name: string): string => `Starting ${name}...`,
    startingNote: 'The run opens as soon as it has written its first record.',
    failedTitle: 'The run did not start',
    failedReason: (reason: string): string => `It said: ${reason}`,
    tryAgain: 'Try again',
    inputsTitle: (name: string): string => `What ${name} needs from you`,
    inputsLead: 'These answers are used for this run only. A field you leave alone keeps its default.',
    inputsContinue: 'Continue',
    inputDefault: (value: string): string => `Default: ${value}`,
    inputNeeded: 'An answer is needed.',
    inputOnePerLine: 'One per line.',
    inputKeep: (value: string): string => `Keep the default (${value})`,
    inputChoose: 'Choose one',
    inputsChange: 'Change the answers',
    problemsTitle: 'Problems',
    refusals: {
      workflow_not_found: {
        message: 'This workflow is no longer in the project.',
        next: 'Go back to the list, which looks again.',
      },
      workflow_invalid: {
        message: 'This workflow has problems, so it cannot run.',
        next: 'Fix the problems shown, then try again.',
      },
      inputs_invalid: {
        message: 'The inputs of this workflow changed, so the run did not start.',
        next: 'Go back to the list, which looks again.',
      },
      not_saved: {
        message: 'Your confirmation could not be saved, so the run did not start.',
        next: 'Check that your user configuration folder can be written, then try again.',
      },
      too_many_runs: {
        message: 'The most runs started here at once are already going.',
        next: 'Wait for one to end, or stop one, then try again.',
      },
      start_failed: {
        message: 'The run could not be started.',
        next: 'Run the workflow with indaba run in a terminal to see why.',
      },
      other: {
        message: 'The server did not start this run.',
        next: 'Try again, or run the workflow in a terminal.',
      },
    } as Readonly<Record<string, { readonly message: string; readonly next: string }>>,
    stop: 'Stop run',
    stopLabel: (name: string): string => `Stop the run of ${name}`,
    stopTitle: (name: string): string => `Stop ${name}?`,
    stopBody:
      'It stops as Ctrl+C would stop it: the step that is running is cancelled and its worktree is removed. A stopped run cannot be resumed.',
    stopConfirm: 'Stop the run',
    keepRunning: 'Keep it running',
    stopping: 'Stopping...',
    stopFailed: 'The run could not be stopped from here.',
    notStartedHere:
      'This run was not started from this page, so it can only be stopped where it was started.',
  },

  run: {
    back: 'Runs',
    meta: (started: string, elapsed: string, id: string): string =>
      `Started ${started}, ${elapsed}, run ${id}`,
    runningFor: (duration: string): string => `running for ${duration}`,
    /** Said only when several steps run at once: which ones. */
    runningTogether: (names: string): string => `Running at the same time: ${names}`,
    /** Said only while a step is put back to wait for another (AC-13): each waiting step and the one it waits for. */
    waitingTogether: (pairs: string): string => `Waiting for another step: ${pairs}`,
    tookTotal: (duration: string): string => `took ${duration}`,
    graphTitle: 'Steps',
    graphHint: 'select one for details',
    graphLabel: 'The steps of this run as a graph',
    legendWaits: 'waits for',
    legendFailure: 'where a failure leads',
    legendKeys: 'Click a step, or Tab to it and press Enter.',
    structureUnknown:
      'This run was recorded before Indaba wrote down which step waits for which, so its steps are shown in the order they ran.',
    stepsTitle: 'Steps',
    stepsLabel: 'Steps of this run. Select a step to open it.',
    step: 'Step',
    time: 'Time',
    tryLabel: (n: number): string => `try ${n}`,
    costTitle: 'Cost',
    costSoFar: 'So far',
    costTotal: 'Total',
    modelCalls: 'Model calls',
    callsWithNoPrice: (n: number): string => `${n} with no price`,
    costTableLabel: 'The cost of each step that called a model',
    calls: 'Calls',
    tokens: 'Tokens',
    tokensInOut: (input: string, output: string): string => `${input} in, ${output} out`,
    callsRunning: (n: number): string => `${n} still running`,
    noModelCalls: 'No step of this run has called a model.',
    costShareNote:
      'The bars show each step’s share of the costs that are known. A step with an unknown cost has no bar.',
    costWhy: 'Why is the total partial or unknown?',
    costWhyPartial: (calls: number, unknown: number): string =>
      `${unknown} of ${calls} model ${calls === 1 ? 'call has' : 'calls have'} no price, so the total counts only the others and the real cost is higher.`,
    costWhyUnknown: (calls: number): string =>
      `None of the ${calls} model ${calls === 1 ? 'call has' : 'calls have'} a price (or the only call is still running), so the cost is unknown. It is not zero.`,
    costShare: (percent: number): string => `${percent}% of the known cost`,
    copyId: 'Copy',
    copyIdLabel: 'Copy the whole run id',
    copied: 'Copied',
    copyFailed: 'Could not copy',
    editWorkflow: 'Edit workflow',
    editNotInRegistry: 'This run’s workflow is not in the registry of this server, so it cannot be opened.',
    runAgain: 'Run again',
    runAgainWhileRunning: 'This run is still running.',
    runAgainNotInRegistry:
      'This run’s workflow is not in the registry of this server, so it cannot be started again.',
    runAgainInvalid: 'This run’s workflow file has problems, so it cannot be started again.',
    runAgainNoInputs: 'Starts the workflow again. The inputs of earlier runs are not replayed.',
    collapseGraph: 'Collapse graph',
    expandGraph: 'Expand graph',
    triesBadge: (n: number): string => `${n} tries`,
    stateTries: (word: string, tries: number): string => `${word} · ${tries} tries`,
    retryEdge: (max: number): string => `If fails: retry (up to ${max} ${max === 1 ? 'time' : 'times'})`,
    triesFailed: (n: number): string => `${n} failed`,
    toggleTries: (step: string): string => `Show or hide the tries of ${step}`,
    notFoundTitle: 'Run not found',
    notFoundBody: 'No run on this machine has this id. It may have been deleted with its trace.',
    ownershipTitle: 'Path ownership requests',
    ownershipOwnerLine: (owner: string, summary: string): string => `Owner ${owner}: ${summary}`,
    notes: 'Records this page could not read',
  },

  step: {
    happened: 'What happened',
    happening: 'What is happening',
    willHappen: 'What will happen',
    policyNone: 'Failure policy: none is set, so a failure ends the run as failed.',
    policyEscalate: 'Failure policy: escalate at once, for a person to look at.',
    policyRetry: (max: number): string =>
      `Failure policy: retry up to ${max} ${max === 1 ? 'time' : 'times'}, then escalate.`,
    policyOther: (action: string): string => `Failure policy: ${action}.`,
    policyUnknown: 'Failure policy: this run did not record it.',
    tryOf: (n: number, total: number): string => `try ${n} of ${total}`,
    attemptTabs: 'Tries of this step',
    tabLabel: (n: number, latest: boolean): string => `Try ${n}${latest ? ' · latest' : ''}`,
    tabState: (word: string): string => `, ${word}`,
    noCommands: 'No commands were recorded for this step.',
    commandsLabel: 'The commands of this try. Select one to jump to its output.',
    number: 'No.',
    exitOk: (code: number): string => `✓ ${code}`,
    exitFailed: (code: number): string => `✗ ${code}`,
    exitOkWord: 'succeeded',
    exitFailedWord: 'failed',
    reason: 'Why it ended',
    output: 'Output',
    outputLive: 'live',
    outputNothing: 'Nothing yet.',
    outputCut: 'Only the last part is shown.',
    /** A call whose agent tool ran another model than the one asked for (specs/model-mismatch-notice). */
    modelNotice: (participant: string | undefined, requested: string, runner: string, ran: string) =>
      `${participant === undefined ? '' : `${participant}: `}asked for ${requested}; ${runner} ran ${ran}`,
    callsDropped: (n: number) => `${n} earlier call${n === 1 ? ' was' : 's were'} not kept.`,
    reasoning: 'Reasoning',
    reasoningHint: 'What the model wrote while thinking, apart from its answer. It can be incomplete.',
    openLog: 'Open the full log',
    runner: 'Runner',
    command: 'Command',
    exitCode: 'Exit code',
    model: 'Model',
    tokens: 'Tokens in / out',
    cost: 'Cost',
    result: 'Result',
    why: 'Why',
    notReported: 'not reported',
    waitsFor: (ids: string): string => `Waits for ${ids}.`,
    waitsForNothing: 'Waits for nothing; it can run first.',
    noRunnerYet: 'No runner has started for this step yet.',
    skipped: (runner: string, reason: string): string => `Skipped ${runner}: ${reason}`,
    tools: 'Tools used',
    permissions: (allowed: number, refused: number): string =>
      `Permissions: ${allowed} allowed, ${refused} refused.`,
    consensus: (outcome: string, rounds: number): string =>
      `The debate ended ${outcome} after ${rounds} ${rounds === 1 ? 'round' : 'rounds'}.`,
    ownershipTitle: 'Change requests',
    ownershipLine: (id: string, owner: string, status: string): string =>
      `${id} to owner ${owner}: ${status}`,
    targetOf: (ids: string): string => `If ${ids} fails, this step runs again.`,
    closeLabel: 'Steps',
  },

  viewer: {
    region: 'Output of this try',
    search: 'Search output',
    searchPlaceholder: 'Search',
    wrap: 'Wrap lines',
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'Could not copy',
    expand: 'Expand',
    next: 'Next match',
    previous: 'Previous match',
    matches: (at: number, of: number): string => `${at} of ${of}`,
    none: '0 of 0',
    cut: (hidden: number): string =>
      `${hidden} more ${hidden === 1 ? 'line is' : 'lines are'} not shown. Copy copies all of them.`,
    expandedTitle: (title: string): string => `Expanded: ${title}`,
    added: 'added line',
    removed: 'removed line',
  },

  cost: {
    unknown: 'unknown',
    noCalls: (money: string): string => `${money} (no model calls)`,
    partial: (money: string): string => `at least ${money} (partial)`,
    lessThanCent: 'less than $0.01',
    tipNone: 'No model calls',
    tipCalls: (calls: number): string =>
      `${calls} model ${calls === 1 ? 'call' : 'calls'}, each with a price`,
    tipPartial: (calls: number, unknown: number): string =>
      `${calls} model ${calls === 1 ? 'call' : 'calls'}, ${unknown} with no price`,
  },

  state: {
    completed: 'completed',
    running: 'running',
    validating: 'checking',
    failed: 'failed',
    escalated: 'escalated',
    cancelled: 'cancelled',
    pending: 'pending',
    unknown: 'unknown',
    lastKnown: 'last known',
  },

  time: {
    underASecond: 'under 1 s',
    today: (clock: string): string => `today ${clock}`,
    yesterday: (clock: string): string => `yesterday ${clock}`,
  },

  blocking: {
    tokenTitle: 'This page needs its address',
    tokenBody:
      'Open the address that indaba ui printed in your terminal. It carries a token that this page needs.',
    tokenAction: 'Start it again with indaba ui.',
    stoppedTitle: 'The server stopped',
    stoppedBody: (address: string): string => `Nothing answers at ${address}.`,
    stoppedAction: 'Start it again with indaba ui, then open the new address.',
    newerTitle: 'This page is older than the server',
    newerBody: 'The server was updated while this page was open.',
    newerAction: 'Reload the page.',
  },

  unavailable: {
    title: 'The server is not answering',
    body: 'The page stopped asking. What you see is the last known state.',
    action: 'If you stopped indaba ui, start it again and open the new address. Otherwise check again.',
    check: 'Check again',
    checking: 'Checking...',
    stillDown: 'Still not answering.',
  },

  /** The switch between an agent's reply drawn from its Markdown and the text as it was written. */
  markdown: {
    showSource: 'Show source',
  },

  discussion: {
    title: 'The discussion',
    show: 'Show the discussion',
    hide: 'Hide the discussion',
    loading: 'Loading...',
    none: 'No messages were kept for this step of this run. A run from before messages were kept has none, and so does a run whose messages were kept in a folder this server was not told about (indaba ui --discussion-dir).',
    failed: 'The messages could not be loaded.',
    summary: (participants: string): string => `Where each one ended: ${participants}.`,
    round: (n: number): string => `Round ${n}`,
    ruling: (verdict: string, by: string): string => `Ruling: ${verdict}, decided by ${by}.`,
    rulingNote: 'Note with the ruling',
  },

  settings: {
    title: 'Logging settings',
    badge: 'Changes indaba.config',
    lead: 'Where Indaba keeps its log and how much it records, for the project indaba ui was started in.',
    file: (path: string): string => `Saved in ${path}`,
    notWritten: (path: string): string => `${path} does not exist yet: every value below is a default.`,
    unavailable:
      'This server does not offer the settings. Start it again with a current indaba ui, or change them in a terminal with indaba settings.',
    loading: 'Loading...',
    levelLabel: 'Level of the whole log',
    levelHelp: 'How much is recorded at all: error, warn, info or debug.',
    sinksTitle: 'Where the records go',
    sinkNames: {
      file: 'Log files',
      stderr: 'Terminal (standard error)',
      gelf: 'GELF collector (Graylog)',
      'http-json': 'HTTP JSON collector',
    },
    fieldLabels: {
      level: 'Level',
      address: 'Address',
    } as Readonly<Record<string, string>>,
    addressHelp: {
      gelf: 'The GELF input: https://host/gelf, tcp://host:port or udp://host:port.',
      'http-json': 'The URL each record is posted to: https://...',
    },
    sinkLevelHelp: 'The least severe records this one receives.',
    defaultIs: (value: string): string => `default ${value}`,
    restore: 'Default',
    restoreLabel: (label: string): string => `Put back the default of ${label}`,
    variableSet: 'set on the server',
    variableNotSet: 'not set on the server',
    variableUnknown: 'checked when saved',
    add: (name: string): string => `Add: ${name}`,
    remove: 'Remove',
    removeLabel: (name: string): string => `Remove ${name}`,
    test: 'Send a test record',
    testing: 'Sending...',
    save: 'Save',
    saving: 'Saving...',
    reset: 'Undo changes',
    unsaved: 'Not saved yet.',
    saved: 'Saved. The next command uses these settings.',
    problemsTitle: (n: number): string =>
      n === 1 ? 'One problem keeps this from being saved' : `${n} problems keep this from being saved`,
    secretNote:
      'A collector credential is entered as the name of an environment variable. Its value is never shown, sent or saved.',
  },

  newWorkflow: {
    title: 'New workflow',
    lead: 'Name it, then say what you want to achieve or write the steps yourself. No file is made until you press Save.',
    name: 'Name of the workflow',
    nameHelp: 'Letters, digits, - and _. It is also the file name.',
    start: 'Start',
    badName:
      'A name is letters, digits, - and _, starts with a letter or digit, has at most 64 characters and is not a device name of Windows.',
    notSavedYet: 'Not a file yet: Save makes it.',
    refusals: {
      exists: 'A file with this name is already in the folder. Nothing was written over it.',
      bad_name: 'The server does not take this name for a file.',
      too_large: 'The text is larger than 1 MiB.',
      other: 'The file could not be made.',
    } as Readonly<Record<string, string>>,
    chooseOther: 'Name of the file',
  },
  assistant: {
    title: 'Workflow assistant',
    open: 'Open the assistant',
    close: 'Close the assistant',
    loading: 'Looking for models...',
    offTitle: 'The assistant is off',
    offBody:
      'No model was found that it can use. Install Claude Code, set OPENROUTER_API_KEY, or add a profile to the file assistant.yml in the indaba folder of your user configuration folder, then restart indaba ui. The command indaba settings assistant shows what was found. A service key stays in an environment variable.',
    offProblems: (n: number): string =>
      n === 1 ? 'The profiles file has one problem:' : `The profiles file has ${n} problems:`,
    unreachable: 'The assistant could not be reached. Try again in a moment.',
    profileLabel: 'Model',
    profileChoose: 'Choose a model',
    chooseProfileFirst: 'Choose a model to see where your content would go.',
    modelUsed: (model: string | undefined, needed: boolean): string =>
      model !== undefined ? `model "${model}"` : needed ? 'with the model you name' : 'its default model',
    fromFile: 'From your assistant file',
    found: 'Found on this computer',
    modelNeeded: 'Name of the model',
    modelOptional: 'Name of the model (leave empty for the default)',
    unavailableTitle: (n: number): string =>
      n === 1 ? 'One agent was found and is not offered' : `${n} agents were found and are not offered`,
    profileKind: (kind: 'agent' | 'service', runner: string, model: string | undefined): string =>
      `${kind === 'agent' ? 'agent on this computer' : 'service'} through ${runner}${model === undefined ? '' : `, model ${model}`}`,
    includePack: 'Send the Indaba documentation, schema and catalog with each question',
    packView: 'Show what the documentation pack holds',
    packHide: 'Hide the documentation pack',
    packLoading: 'Reading the pack...',
    packSummary: (chars: number, parts: readonly string[], omitted: readonly string[]): string =>
      `${chars} characters from ${parts.join(', ')}${omitted.length === 0 ? '' : `. Left out to fit: ${omitted.join(', ')}`}.`,
    documentsTitle: 'Documents you add',
    documentsNone: 'No document is added.',
    documentName: 'Name of the pasted document',
    documentText: 'Pasted text',
    documentAddText: 'Add the pasted text',
    documentPath: 'Or a file of this project, by its path',
    documentAddPath: 'Add the file',
    documentRemove: (name: string): string => `Remove ${name}`,
    disclosureTitle: 'Where your content goes',
    disclosure: (
      profile: string,
      where: string,
      pack: number | 'unknown' | 'none',
      names: readonly string[],
    ): string => {
      const packText =
        pack === 'none'
          ? ''
          : pack === 'unknown'
            ? ' The documentation pack is sent too, and its size is not known yet.'
            : ` The documentation pack adds ${pack} characters.`;
      const added = names.length === 0 ? '' : ` Added documents: ${names.join(', ')}.`;
      return `Your messages and the text of this draft go to ${where} (${profile}).${packText}${added} Nothing is stored by Indaba.`;
    },
    confirm: 'I understand where this content goes',
    start: 'Start the conversation',
    starting: 'Starting...',
    needsConfirm: 'Confirm where the content goes before you start.',
    changeContext: 'Change the documents or the pack',
    keepContext: 'Keep them as they are',
    changedContext: 'The documents or the pack changed. Confirm again to continue.',
    applyContext: 'Apply the change and confirm',
    messageLabel: 'What should the workflow do differently?',
    goalLabel: 'What do you want to achieve?',
    send: 'Send',
    working: 'The assistant is working on your request.',
    tabMark: '\u25cf',
    sending: 'Waiting for the assistant...',
    cancel: 'Cancel the call',
    forget: 'Forget this conversation',
    you: 'You',
    assistantSays: 'Assistant',
    cancelled: 'The call was cancelled. The draft is unchanged.',
    failed: (why: string): string => `The call failed: ${why} The draft is unchanged.`,
    refusal: (reason: string): string => `The assistant declined: ${reason}`,
    explanation: 'The assistant explains',
    questionTitle: 'The assistant asks',
    recommended: ' (recommended)',
    otherwiseLabel: 'If you do not choose',
    answer: 'Answer',
    answerOwn: 'Or answer in your own words',
    proposalTitle: 'Proposed changes',
    proposalNone: 'The assistant proposes no change.',
    diffTitle: 'What the draft would look like',
    diffUnavailable: 'The changes cannot be previewed on this draft.',
    diffSame: 'The draft would not change.',
    stale: 'The draft changed after this proposal. Ask again before you accept anything.',
    invalid: (n: number): string =>
      n === 1
        ? 'This proposal does not make a valid workflow: one problem.'
        : `This proposal does not make a valid workflow: ${n} problems.`,
    reason: (text: string): string => `Why: ${text}`,
    highImpact: 'High impact',
    highImpactNote: 'Review this change by itself and tick it if you want it. It is not part of accept all.',
    highImpactTitle: 'High-impact changes',
    changesTitle: 'Changes',
    otherChangesTitle: 'Other changes',
    valueLabel: (n: number): string => `The value of change ${n}`,
    chooseHighImpact: (n: number): string => `Include high-impact change ${n}`,
    impactWords: {
      permissions: 'changes what the agent may do',
      mcp: 'changes the tools the agent can reach',
      shell_command: 'changes a command that will be run',
      runner: 'changes which runner or agent a step uses',
      guard_changed: 'removes or weakens a guard',
      arbiter: 'changes who decides a debate',
      isolation: 'changes how a step is isolated',
      gate_approves: 'changes who approves at a gate',
    },
    fullSentence: "this step's agent can change anything and run anything and nobody approves it",
    fullAccess: (sentence: string): string => `With this change ${sentence}.`,
    guardChecks: (type: string, checks: string, not: string): string =>
      `${type} checks ${checks} It does not check ${not}`,
    guardUnknown: (type: string): string => `${type}: Indaba does not know what this guard checks.`,
    acceptAll: 'Accept all except high-impact changes',
    needsHighImpact:
      'The other changes do not work without the high-impact ones. Tick the high-impact changes you agree to, then accept the chosen changes.',
    acceptChosen: 'Accept the chosen changes',
    discard: 'Discard the proposal',
    chooseEdit: (n: number): string => `Include change ${n}`,
    accepted: (n: number): string =>
      n === 1 ? 'One change was applied to the draft.' : `${n} changes were applied to the draft.`,
    notApplied:
      'The changes were not applied: the draft changed or could not be edited. Ask again if you still want them.',
    leftOut: (n: number): string =>
      n === 1
        ? 'One change of the proposal was not applied. Ask again if you still want it.'
        : `${n} changes of the proposal were not applied. Ask again if you still want them.`,
    discarded: 'The proposal was discarded.',
    usage: (tokens: number | undefined, cost: number | undefined): string =>
      `Tokens: ${tokens === undefined ? 'unknown' : tokens}. Cost: ${cost === undefined ? 'unknown' : `$${cost.toFixed(4)}`}.`,
    editWords: {
      set: (path: string): string => `Set ${path}`,
      remove: (path: string): string => `Remove ${path}`,
      addStep: (id: string, after: string | undefined): string =>
        after === undefined ? `Add the step ${id} at the start` : `Add the step ${id} after ${after}`,
      removeStep: (id: string): string => `Remove the step ${id}`,
      moveStep: (id: string, after: string | undefined): string =>
        after === undefined ? `Move the step ${id} to the start` : `Move the step ${id} after ${after}`,
    },
  },

  reconnecting: 'The connection dropped. Reconnecting; what you see is the last known state.',
} as const;
