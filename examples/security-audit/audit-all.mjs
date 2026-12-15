// Starts the security-audit workflow once for each repository of a list and writes one summary.
//
//   node audit-all.mjs --list repos.txt --out audits [--limit 3] [--timeout 900] [--dry-run]
//   node audit-all.mjs --org my-org --out audits [--limit 3]
//
// Indaba runs a workflow against one project directory and has no loop over repositories, so this script is the loop:
// it shallow-clones each repository into <out>/clones/<name>, runs examples/security-audit.workflow.ai.yml there,
// copies the debate's transcript to <out>/<name>.transcript.md and adds one row for each repository to <out>/summary.md.
//
// - --list is a file with one `owner/name` per line (blank lines and lines starting with # are skipped).
// - --org asks the GitHub CLI (`gh`, signed in) for the organisation's repositories, skipping archived ones and forks.
// - --limit is how many repositories to audit in this call (default 3): start small, because a run costs money and
//   its cost is known only after it ran. The repositories already audited (a transcript exists) are skipped, so a
//   second call carries on where the first stopped.
// - --indaba-js is the path of Indaba's bin.js, started with this Node. Without it the script starts `indaba`, which
//   works where `indaba` is a real executable; on Windows an npm `.cmd` shim cannot be started without a shell.
// - --dry-run prints what would be audited and starts nothing.
//
// Nothing here uses a shell: every program is started with an argument array. A repository name is checked against a
// strict pattern before it reaches a path or an argument.
// Exit code: 0 when every audited repository finished, 1 when one failed, 2 for a usage error.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const workflow = path.resolve(here, '..', 'security-audit.workflow.ai.yml');
const NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function usage(message) {
    console.error(`${message}\nusage: node audit-all.mjs (--list <file> | --org <name>) --out <folder> [--limit <n>] [--timeout <secs>] [--indaba-js <bin.js>] [--dry-run]`);
    process.exit(2);
}

const options = { limit: '3', timeout: '900' };
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i += 1) {
    const key = args[i];
    if (key === '--dry-run') options.dryRun = true;
    else if (['--list', '--org', '--out', '--limit', '--timeout', '--indaba-js'].includes(key) && args[i + 1] !== undefined) {
        options[key.slice(2)] = args[i + 1];
        i += 1;
    } else usage(`unknown or incomplete option ${key}`);
}
if (!options.out) usage('--out is required');
if (Boolean(options.list) === Boolean(options.org)) usage('give exactly one of --list and --org');
const limit = Number(options.limit);
if (!Number.isInteger(limit) || limit < 1) usage('--limit must be a whole number of at least 1');
if (!/^[1-9][0-9]*$/.test(options.timeout)) usage('--timeout must be a whole number of seconds');

async function repositories() {
    if (options.list) {
        return fs
            .readFileSync(options.list, 'utf8')
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => line && !line.startsWith('#'));
    }
    if (!/^[A-Za-z0-9_.-]+$/.test(options.org)) usage('--org is not a valid organisation name');
    const { stdout } = await run('gh', ['repo', 'list', options.org, '--limit', '1000', '--no-archived', '--source', '--json', 'nameWithOwner']);
    return JSON.parse(stdout).map((entry) => entry.nameWithOwner);
}

const out = path.resolve(options.out);
const names = await repositories();
const bad = names.filter((name) => !NAME.test(name));
if (bad.length > 0) usage(`not a repository name (owner/name): ${bad.join(', ')}`);

const pending = names.filter((name) => !fs.existsSync(path.join(out, `${name.split('/')[1]}.transcript.md`)));
const batch = pending.slice(0, limit);
console.log(`${names.length} repositories listed, ${names.length - pending.length} already audited, auditing ${batch.length} now.`);
if (options.dryRun) {
    for (const name of batch) console.log(`would audit ${name}`);
    process.exit(0);
}

fs.mkdirSync(path.join(out, 'clones'), { recursive: true });
const [program, prefix] = options['indaba-js'] ? [process.execPath, [path.resolve(options['indaba-js'])]] : ['indaba', []];
const rows = [];
let failed = false;

for (const name of batch) {
    const short = name.split('/')[1];
    const clone = path.join(out, 'clones', short);
    const row = { name, status: 'failed', note: '' };
    try {
        if (!fs.existsSync(clone)) await run('git', ['clone', '--depth', '1', `https://github.com/${name}.git`, clone]);
        const { stdout } = await run(program, [...prefix, 'run', workflow, '--workdir', clone, '--timeout', options.timeout, '-v'], { maxBuffer: 64 * 1024 * 1024 });
        const last = stdout.trim().split('\n').pop() ?? '';
        row.status = /finished: COMPLETED/.test(last) ? 'completed' : 'not completed';
        row.note = last;
    } catch (error) {
        const text = `${error.stdout ?? ''}`.trim().split('\n').pop() || String(error.message).split('\n')[0];
        row.note = text;
    }
    const transcript = path.join(clone, '.indaba', 'artifacts', 'audit_debate.transcript.md');
    if (fs.existsSync(transcript)) fs.copyFileSync(transcript, path.join(out, `${short}.transcript.md`));
    else row.note = `${row.note} (no transcript)`.trim();
    if (row.status !== 'completed') failed = true;
    rows.push(row);
    console.log(`${name}: ${row.status}`);
}

const summary = path.join(out, 'summary.md');
const lines = fs.existsSync(summary) ? [] : ['# Security audit summary', '', '| Repository | Result | Last line of the run |', '| :--- | :--- | :--- |'];
for (const row of rows) lines.push(`| ${row.name} | ${row.status} | ${row.note.replaceAll('|', '/')} |`);
fs.appendFileSync(summary, `${lines.join('\n')}\n`);
process.exit(failed ? 1 : 0);
