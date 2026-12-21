import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Catalog, PackSources } from '@indaba/engine';

/** The files of the documentation the assistant reads, as they are named in the package and in a checkout. */
export const FORMAT_FILE = 'workflow-format.md';
export const EXAMPLE_FILES: readonly { readonly name: string; readonly file: string }[] = [
  { name: 'task-pipeline', file: 'task-pipeline.workflow.ai.yml' },
  { name: 'review-debate', file: 'review-debate.workflow.ai.yml' },
];
/** What the pack says when the documentation is not in this installation, so the model is not told something false. */
export const NOT_SHIPPED = '(the documentation of the workflow format is not part of this installation)';

async function readIfThere(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch {
    return undefined;
  }
}

/**
 * Where the documentation is, in order: the folder `assistant-docs` of the installed `indaba` package (put there when the
 * package is packed, `scripts/stage-assistant-docs.mjs`), then `docs/` and `examples/` of a checkout. Both are files
 * shipped or checked out with this version, so the pack matches the installed version (AC-08).
 */
export function documentationFolders(here: string = dirname(fileURLToPath(import.meta.url))): readonly {
  readonly format: string;
  readonly examples: string;
}[] {
  const packageRoot = join(here, '..', '..');
  const staged = join(packageRoot, 'assistant-docs');
  const checkout = join(packageRoot, '..', '..');
  return [
    { format: staged, examples: staged },
    { format: join(checkout, 'docs'), examples: join(checkout, 'examples') },
  ];
}

/** The sources of the default context pack from the documentation of this version, and the schema and catalog given. */
export async function loadPackSources(
  parts: { readonly schema: Readonly<Record<string, unknown>>; readonly catalog: Catalog },
  folders: ReturnType<typeof documentationFolders> = documentationFolders(),
): Promise<PackSources> {
  let format: string | undefined;
  for (const folder of folders) {
    format = await readIfThere(join(folder.format, FORMAT_FILE));
    if (format !== undefined) {
      break;
    }
  }
  const examples: { name: string; text: string }[] = [];
  for (const { name, file } of EXAMPLE_FILES) {
    for (const folder of folders) {
      const text = await readIfThere(join(folder.examples, file));
      if (text !== undefined) {
        examples.push({ name, text });
        break;
      }
    }
  }
  return { format: format ?? NOT_SHIPPED, schema: parts.schema, catalog: parts.catalog, examples };
}
