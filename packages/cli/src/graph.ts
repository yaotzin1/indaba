import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  buildWorkGraph,
  featureByName,
  featuresOfFile,
  filesChangingWith,
  IndabaError,
  type Logger,
  type WorkFeature,
  type WorkGraph,
  type WorkGrouping,
  type WorkGroupingLayout,
  workGraphBetween,
} from '@indaba/core';
import {
  cachedWorkHistory,
  NotAWorkRepository,
  openWorkRepository,
  sanitize,
  workPath,
} from '@indaba/engine';
import type { Io } from './main.js';
import { EXIT_FAILURE, EXIT_OK, EXIT_USAGE } from './main.js';

export const GRAPH_USAGE = `Usage: indaba graph [options]

Show which features changed which files, read from the git history of the project. It changes nothing but its cache
under .indaba/graph, calls no model and sends nothing anywhere.

Options:
  -w, --workdir <dir>     A folder inside the repository (default: .)
      --file <path>       The features that changed this file, and the files that change with it
      --feature <name>    The commits and files of one feature
      --since <date>      Only commits made on or after this day (YYYY-MM-DD, UTC)
      --until <date>      Only commits made on or before this day (YYYY-MM-DD, UTC)
      --json              Print the answer as JSON
      --open              Show the graph in the web view (needs @indaba/server); serves until Ctrl+C
`;

/** How many rows of a list are printed; `--json` holds them all. */
const SHOWN = 20;

interface GraphOptions {
  readonly workdir: string | undefined;
  readonly file: string | undefined;
  readonly feature: string | undefined;
  readonly since: number | undefined;
  readonly until: number | undefined;
  readonly json: boolean;
  readonly help: boolean;
  readonly open: boolean;
}

class GraphUsageError extends Error {}

function day(value: string | undefined, option: string): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  const time = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : Number.NaN;
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw new GraphUsageError(`${option} takes a day written YYYY-MM-DD.`);
  }
  return time / 1000;
}

function parseGraphOptions(args: readonly string[]): GraphOptions {
  let values: ReturnType<typeof parse>['values'];
  try {
    values = parse(args).values;
  } catch (error) {
    throw new GraphUsageError(error instanceof Error ? error.message : String(error));
  }
  if (values.file !== undefined && values.feature !== undefined) {
    throw new GraphUsageError('Give --file or --feature, not both.');
  }
  const narrowed = [values.file, values.feature, values.since, values.until].some((v) => v !== undefined);
  if (values.open === true && (narrowed || values.json === true)) {
    throw new GraphUsageError('--open takes only --workdir.');
  }
  const until = day(values.until, '--until');
  return {
    workdir: values.workdir,
    file: values.file,
    feature: values.feature,
    since: day(values.since, '--since'),
    // The whole day is included.
    until: until === undefined ? undefined : until + 86_399,
    json: values.json === true,
    help: values.help === true,
    open: values.open === true,
  };
}

function parse(args: readonly string[]) {
  return parseArgs({
    args: [...args],
    strict: true,
    allowPositionals: false,
    options: {
      help: { type: 'boolean', short: 'h' },
      workdir: { type: 'string', short: 'w' },
      file: { type: 'string' },
      feature: { type: 'string' },
      since: { type: 'string' },
      until: { type: 'string' },
      json: { type: 'boolean' },
      open: { type: 'boolean' },
    },
  });
}

/** Text from the repository as a terminal may show it, on one line. */
const shown = (text: string): string => sanitize(text).replaceAll(/\s+/g, ' ');

const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

const FOLDERS: Readonly<Record<Exclude<WorkGroupingLayout, 'none'>, string>> = {
  packages: 'packages',
  containers: 'module folders',
  'source-folders': 'source folders',
  'top-folders': 'top-level folders',
};

/** What `Auto` took as features; the web view says the same sentence. */
function groupingLine(grouping: WorkGrouping): string {
  const { layout, modules, covered, considered, examples, reason } = grouping;
  if (layout !== 'none') {
    const such = examples.map(shown).join(' and ');
    return `Auto grouping: ${modules} ${FOLDERS[layout]}, such as ${such}, hold ${covered} of ${considered} files, not counting docs, tests and tooling folders. Other rules also apply.`;
  }
  return reason === 'too-few-files'
    ? 'Auto grouping: no project folders are used, because there are fewer than 6 files to judge, not counting docs, tests and tooling folders. Other rules still apply.'
    : 'Auto grouping: no project folders are used, because no clear set of modules was found. Other rules still apply.';
}

function featureLine(graph: WorkGraph, feature: WorkFeature): string {
  const ids = new Set(feature.commits.map((c) => c.id));
  const files = graph.files.filter((f) => f.commits.some((id) => ids.has(id))).length;
  const guessed = [...new Set(feature.commits.filter((c) => c.kind === 'guessed').map((c) => c.rule))];
  const how = guessed.length === 0 ? '' : ` (guessed: ${guessed.join(', ')})`;
  return `  ${shown(feature.name)}  ${count(feature.commits.length, 'commit')}, ${count(files, 'file')}${how}`;
}

function listed<T>(rows: readonly T[], line: (row: T) => string): string[] {
  const lines = rows.slice(0, SHOWN).map(line);
  return rows.length > SHOWN ? [...lines, `  and ${rows.length - SHOWN} more (--json lists all)`] : lines;
}

function notes(graph: WorkGraph): string[] {
  const lines: string[] = [];
  if (graph.shallow) {
    lines.push('This is a shallow clone, so history is missing.');
  }
  if (graph.stoppedAt !== null) {
    lines.push(`Only the newest ${count(graph.commits.length, 'commit')} were read.`);
  }
  if (graph.largeCommits > 0) {
    lines.push(`${count(graph.largeCommits, 'commit')} changed too many files to link them with each other.`);
  }
  return lines;
}

function overview(graph: WorkGraph): string[] {
  if (graph.commits.length === 0) {
    return [`${shown(graph.project)}: no commits.`];
  }
  return [
    `${shown(graph.project)}: ${count(graph.commits.length, 'commit')}, ${count(graph.features.length, 'feature')}, ${count(graph.files.length, 'file')}`,
    groupingLine(graph.grouping),
    '',
    'Features, most commits first:',
    ...listed(graph.features, (f) => featureLine(graph, f)),
    ...(graph.pairs.length === 0 ? [] : ['', 'Files that change together most:']),
    ...listed(graph.pairs, (p) => `  ${p.count}x  ${shown(p.a)}  ${shown(p.b)}`),
  ];
}

function fileView(graph: WorkGraph, path: string): string[] {
  const together = filesChangingWith(graph, path);
  return [
    shown(path),
    '',
    'Features that changed it:',
    ...listed(featuresOfFile(graph, path), (f) => featureLine(graph, f)),
    '',
    together.length === 0 ? 'No file changed together with it.' : 'Files that changed with it:',
    ...listed(together, (p) => `  ${p.count}x  ${shown(p.a === path ? p.b : p.a)}`),
  ];
}

function featureView(graph: WorkGraph, feature: WorkFeature): string[] {
  const ids = new Set(feature.commits.map((c) => c.id));
  const commits = graph.commits.filter((c) => ids.has(c.id));
  const files = graph.files.filter((f) => f.commits.some((id) => ids.has(id)));
  return [
    featureLine(graph, feature).trim(),
    '',
    'Commits, newest first:',
    ...listed(
      commits,
      (c) =>
        `  ${c.id.slice(0, 7)}  ${new Date(c.time * 1000).toISOString().slice(0, 10)}  ${shown(c.subject)}`,
    ),
    '',
    'Files:',
    ...listed(files, (f) => `  ${shown(f.path)}`),
  ];
}

export async function graphCommand(
  args: readonly string[],
  io: Io,
  logger: Logger,
  openView: (directory: string) => Promise<number>,
): Promise<number> {
  let options: GraphOptions;
  try {
    options = parseGraphOptions(args);
  } catch (error) {
    if (!(error instanceof GraphUsageError)) {
      throw error;
    }
    io.stderr.write(`${error.message}\n\n${GRAPH_USAGE}`);
    return EXIT_USAGE;
  }
  if (options.help) {
    io.stdout.write(GRAPH_USAGE);
    return EXIT_OK;
  }
  const directory = options.workdir === undefined ? io.cwd : resolve(io.cwd, options.workdir);
  try {
    const repository = await openWorkRepository(directory);
    if (options.open) {
      return await openView(repository.root);
    }
    const { history, cacheable } = await cachedWorkHistory(repository);
    if (!cacheable) {
      io.stderr.write(
        'The graph was built without a cache: .indaba/graph is not a folder Indaba may write.\n',
      );
    }
    const whole = buildWorkGraph(history, { project: repository.project });
    const graph =
      options.since === undefined && options.until === undefined
        ? whole
        : workGraphBetween(whole, options.since, options.until);
    logger.debug('graph.built', 'The work graph was built.', {
      commits: graph.commits.length,
      files: graph.files.length,
    });
    let path: string | undefined;
    if (options.file !== undefined) {
      path = workPath(repository.root, directory, options.file);
      if (path === undefined) {
        io.stderr.write('--file must name a file inside the repository.\n');
        return EXIT_USAGE;
      }
    }
    const feature = options.feature === undefined ? undefined : featureByName(graph, options.feature);
    if (options.feature !== undefined && feature === undefined) {
      io.stderr.write(`No feature has the name "${shown(options.feature)}".\n`);
      return EXIT_FAILURE;
    }
    if (options.json) {
      const answer =
        path !== undefined
          ? {
              version: graph.version,
              path,
              grouping: graph.grouping,
              features: featuresOfFile(graph, path),
              pairs: filesChangingWith(graph, path),
            }
          : feature !== undefined
            ? { version: graph.version, grouping: graph.grouping, feature }
            : graph;
      io.stdout.write(`${JSON.stringify(answer)}\n`);
      return EXIT_OK;
    }
    const lines =
      path !== undefined
        ? fileView(graph, path)
        : feature !== undefined
          ? featureView(graph, feature)
          : overview(graph);
    io.stdout.write(`${[...lines, ...notes(graph)].join('\n')}\n`);
    return EXIT_OK;
  } catch (error) {
    if (!(error instanceof IndabaError)) {
      throw error;
    }
    io.stderr.write(`${shown(error.message)}\n`);
    return error instanceof NotAWorkRepository ? EXIT_USAGE : EXIT_FAILURE;
  }
}
