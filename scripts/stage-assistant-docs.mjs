/**
 * Puts the documentation the workflow assistant is given into the `indaba` package (specs/workflow-assistant, AC-08, C-04).
 *
 *   node scripts/stage-assistant-docs.mjs           copy the format document and two examples to packages/cli/assistant-docs
 *   node scripts/stage-assistant-docs.mjs --clean   remove packages/cli/assistant-docs
 *
 * The context pack is built from files shipped with the installed version, so a consumer's pack matches the Indaba they
 * run. The package's `prepack` runs this and its `postpack` removes the copy, so a checkout reads `docs/` and `examples/`
 * and never a stale copy. Only these three files ship: nothing else of `docs/` reaches the model.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = path.join(ROOT, 'packages', 'cli', 'assistant-docs');

/** What is copied, from the repository to the package's folder. */
export const SHIPPED = [
    ['docs/workflow-format.md', 'workflow-format.md'],
    ['examples/task-pipeline.workflow.ai.yml', 'task-pipeline.workflow.ai.yml'],
    ['examples/review-debate.workflow.ai.yml', 'review-debate.workflow.ai.yml'],
];

/** Copies the files; returns how many. A file that is missing is an error: a package without its documentation is not shipped. */
export function stageAssistantDocs(root = ROOT, target = TARGET) {
    fs.rmSync(target, { recursive: true, force: true });
    fs.mkdirSync(target, { recursive: true });
    for (const [from, to] of SHIPPED) {
        const source = path.join(root, from);
        if (!fs.existsSync(source)) throw new Error(`${from} is missing, and the assistant's documentation needs it`);
        fs.copyFileSync(source, path.join(target, to));
    }
    return SHIPPED.length;
}

export function cleanAssistantDocs(target = TARGET) {
    fs.rmSync(target, { recursive: true, force: true });
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        if (process.argv.includes('--clean')) {
            cleanAssistantDocs();
            console.log('stage-assistant-docs: removed packages/cli/assistant-docs');
        } else {
            console.log(`stage-assistant-docs: ${stageAssistantDocs()} files copied to packages/cli/assistant-docs`);
        }
    } catch (error) {
        console.error(`stage-assistant-docs: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
    }
}
