// Prints the reply an `indaba quick` run streamed, read from the run's trace.
//
//   node review-output.mjs <trace id> [project folder]
//
// `indaba quick` prints a single agent's reply among its status lines (a release before this behaviour prints it only
// with `-vv`). The reply is also written, as `output` records, to .indaba/traces/<trace id>.events.jsonl (see
// "What a run leaves behind" in docs/getting-started.md). The trace id is on the last line of the run:
//   Task task-... finished: COMPLETED (trace <id>)
// Exit code: 0 with the reply on standard output; 1 when the trace or its output is missing.

import fs from 'node:fs';
import path from 'node:path';

const [traceId, folder = '.'] = process.argv.slice(2);
if (!traceId || !/^[0-9a-f]{16,64}$/.test(traceId)) {
    console.error('usage: node review-output.mjs <trace id> [project folder]');
    process.exit(1);
}
const file = path.join(folder, '.indaba', 'traces', `${traceId}.events.jsonl`);
if (!fs.existsSync(file)) {
    console.error(`no trace at ${file}`);
    process.exit(1);
}
const chunks = [];
let cut = false;
for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
        const record = JSON.parse(line);
        if (record.type === 'output' && typeof record.text === 'string') {
            chunks.push(record.text);
            cut ||= record.cut === true;
        }
    } catch {
        // a line cut off at the 2 MiB limit of the events file
    }
}
if (chunks.length === 0) {
    console.error('the run streamed no output');
    process.exit(1);
}
process.stdout.write(`${chunks.join('')}\n`);
if (cut) process.stdout.write('\n(This reply is incomplete: the trace shortens a long one.)\n');
