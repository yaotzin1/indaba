/**
 * Prepare a release: the part of a release that is arithmetic, so that a person only writes the words.
 *
 *   node scripts/prepare-release.mjs <version> [--date YYYY-MM-DD] [--check]
 *
 * It sets `version` in every package under packages/ (the private @indaba/web too, so the set stays
 * in step), sets the optional peer range of `indaba` on @indaba/server to `>=<version>`, and turns the
 * `## [Unreleased]` section of CHANGELOG.md into `## [<version>] - <date>` under a new, empty
 * `## [Unreleased]`, with the compare links at the foot of the changelog. It then lists the pages that
 * still name the previous version: what they say about a release is prose and is a person's to write, and
 * it goes in a pull request of its own, because a pull request on the `release` track may touch only
 * version files and changelogs (scripts/check-track.mjs).
 *
 * It refuses, and changes nothing, when
 *   - the version is not a semantic version, or is not above the current one;
 *   - Unreleased is empty, or the changelog already has a section for the version;
 *   - Unreleased holds a breaking change and the version does not raise the minor (the CHANGELOG's rule:
 *     below 1.0 a breaking change takes the next minor, and a changed default counts as one).
 *
 * `--check` prints what would change and writes nothing. It never commits, tags or publishes: a pushed
 * tag is the maintainer's decision (CONTRIBUTING.md), and `.github/workflows/release.yml` takes it from there.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const UNRELEASED = '## [Unreleased]';

/** The parts of a semantic version, or undefined. */
export function parseVersion(text) {
    const match = SEMVER.exec(text);
    if (!match) return undefined;
    return {
        major: Number(match[1]),
        minor: Number(match[2]),
        patch: Number(match[3]),
        pre: match[4] === undefined ? [] : match[4].split('.'),
    };
}

/** -1, 0 or 1, by the rules of semver.org: a prerelease is below its release, identifiers compare one by one. */
export function compareVersions(a, b) {
    for (const key of ['major', 'minor', 'patch']) {
        if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
    }
    if (a.pre.length === 0 || b.pre.length === 0) return a.pre.length === b.pre.length ? 0 : a.pre.length === 0 ? 1 : -1;
    for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i += 1) {
        const left = a.pre[i];
        const right = b.pre[i];
        if (left === undefined) return -1;
        if (right === undefined) return 1;
        if (left === right) continue;
        const leftNumber = /^\d+$/.test(left);
        const rightNumber = /^\d+$/.test(right);
        if (leftNumber && rightNumber) return Number(left) < Number(right) ? -1 : 1;
        if (leftNumber !== rightNumber) return leftNumber ? -1 : 1;
        return left < right ? -1 : 1;
    }
    return 0;
}

/** The text of a package.json with its own version (the first `"version"` key) replaced; the layout is kept. */
export function withVersion(manifestText, version) {
    const pattern = /^(\s*"version"\s*:\s*")[^"]*(")/m;
    if (!pattern.test(manifestText)) throw new Error('no "version" key');
    return manifestText.replace(pattern, `$1${version}$2`);
}

/** The text of the manifest of `indaba` with the peer range on @indaba/server set to `>=version`. */
export function withServerPeer(manifestText, version) {
    const pattern = /("peerDependencies"\s*:\s*\{[^}]*?"@indaba\/server"\s*:\s*")[^"]*(")/;
    if (!pattern.test(manifestText)) throw new Error('no peer range for @indaba/server');
    return manifestText.replace(pattern, `$1>=${version}$2`);
}

/** The body of the Unreleased section: from its heading to the next `## [`. */
export function unreleasedBody(changelog) {
    const start = changelog.indexOf(UNRELEASED);
    if (start < 0) return undefined;
    const from = start + UNRELEASED.length;
    const next = changelog.indexOf('\n## [', from);
    return changelog.slice(from, next < 0 ? undefined : next);
}

/** The changelog with Unreleased turned into the section of `version` and an empty Unreleased above it. */
export function cutChangelog(changelog, version, date) {
    if (changelog.includes(`\n## [${version}]`)) throw new Error(`CHANGELOG.md already has a section for ${version}`);
    const body = unreleasedBody(changelog);
    if (body === undefined) throw new Error('CHANGELOG.md has no "## [Unreleased]" section');
    if (body.trim() === '') throw new Error('The Unreleased section of CHANGELOG.md is empty');
    return changelog.replace(UNRELEASED, `${UNRELEASED}\n\n## [${version}] - ${date}`);
}

/** The compare links at the foot of the changelog moved on one release: Unreleased from the new tag, the new section from the old. */
export function cutLinks(changelog, previous, version) {
    const unreleased = /^\[Unreleased\]: (https:\/\/github\.com\/[^/]+\/[^/]+)\/compare\/.*$/m.exec(changelog);
    if (!unreleased) throw new Error('CHANGELOG.md has no [Unreleased] compare link at its foot');
    const base = unreleased[1];
    return changelog.replace(
        unreleased[0],
        `[Unreleased]: ${base}/compare/v${version}...HEAD\n[${version}]: ${base}/compare/v${previous}...v${version}`,
    );
}

/** Whether the Unreleased section holds an entry marked breaking (`**Breaking` as the changelog writes it). */
export function hasBreakingChange(changelog) {
    return /\*\*Breaking\b/.test(unreleasedBody(changelog) ?? '');
}

/** The reasons the version cannot be the next one, as sentences; empty when it can. */
export function refusals({ current, next, changelog }) {
    const errors = [];
    if (compareVersions(next, current) <= 0) errors.push(`The version must be above the current one (${formatVersion(current)}).`);
    const body = unreleasedBody(changelog);
    if (body !== undefined && body.trim() !== '' && hasBreakingChange(changelog)) {
        const raisesMinor = next.major > current.major || (next.major === current.major && next.minor > current.minor);
        if (current.major === 0 ? !raisesMinor : next.major === current.major) {
            errors.push(
                'Unreleased holds a breaking change: below 1.0 it takes the next minor, from 1.0 the next major (CHANGELOG.md, top).',
            );
        }
    }
    return errors;
}

export function formatVersion(v) {
    return `${v.major}.${v.minor}.${v.patch}${v.pre.length > 0 ? `-${v.pre.join('.')}` : ''}`;
}

/** The files of README.md and docs/ that still name `previous`: prose a person updates. */
export function staleMentions(root, previous) {
    const files = ['README.md'];
    const docs = path.join(root, 'docs');
    if (fs.existsSync(docs)) {
        for (const name of fs.readdirSync(docs).sort()) if (name.endsWith('.md')) files.push(`docs/${name}`);
    }
    const found = [];
    for (const file of files) {
        const lines = fs.readFileSync(path.join(root, file), 'utf8').split('\n');
        const hits = lines.flatMap((line, index) => (line.includes(previous) ? [index + 1] : []));
        if (hits.length > 0) found.push({ file, lines: hits });
    }
    return found;
}

/** Everything a release changes, computed from the files and not yet written: `{ writes, notes, previous }`. */
export function plan(root, versionText, date) {
    const next = parseVersion(versionText);
    if (!next) throw new Error(`"${versionText}" is not a semantic version (for example 0.5.0-alpha.0)`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`"${date}" is not a date (YYYY-MM-DD)`);
    const packagesDir = path.join(root, 'packages');
    const manifests = fs
        .readdirSync(packagesDir)
        .map((name) => path.join(packagesDir, name, 'package.json'))
        .filter((file) => fs.existsSync(file))
        .sort();
    const core = JSON.parse(fs.readFileSync(path.join(packagesDir, 'core', 'package.json'), 'utf8'));
    const current = parseVersion(core.version);
    if (!current) throw new Error(`@indaba/core is at "${core.version}", which is not a semantic version`);
    const changelogFile = path.join(root, 'CHANGELOG.md');
    const changelog = fs.readFileSync(changelogFile, 'utf8');
    const errors = refusals({ current, next, changelog });
    if (errors.length > 0) throw new Error(errors.join('\n'));

    const writes = new Map();
    for (const file of manifests) {
        let text = withVersion(fs.readFileSync(file, 'utf8'), versionText);
        if (JSON.parse(text).name === 'indaba') text = withServerPeer(text, versionText);
        writes.set(file, text);
    }
    writes.set(changelogFile, cutLinks(cutChangelog(changelog, versionText, date), formatVersion(current), versionText));
    return { writes, previous: formatVersion(current), notes: staleMentions(root, formatVersion(current)) };
}

function main(argv) {
    const args = argv.slice(2);
    const check = args.includes('--check');
    const dateAt = args.indexOf('--date');
    const date = dateAt >= 0 ? args[dateAt + 1] : new Date().toISOString().slice(0, 10);
    const version = args.find((arg, index) => !arg.startsWith('--') && args[index - 1] !== '--date');
    if (!version) {
        console.error('usage: node scripts/prepare-release.mjs <version> [--date YYYY-MM-DD] [--check]');
        return 2;
    }
    let result;
    try {
        result = plan(ROOT, version, date);
    } catch (error) {
        console.error(`prepare-release: ${error.message}`);
        return 1;
    }
    for (const file of result.writes.keys()) {
        console.log(`${check ? 'would change' : 'changed'} ${path.relative(ROOT, file).split(path.sep).join('/')}`);
        if (!check) fs.writeFileSync(file, result.writes.get(file));
    }
    console.log(`\n${result.previous} -> ${version} (${date}). Still to write by hand:`);
    console.log('  - the intro paragraph under the new CHANGELOG heading (what the release is, what is breaking);');
    console.log('  - the pages below, in a pull request of their own (a release pull request holds version files and changelogs only):');
    for (const { file, lines } of result.notes) console.log(`  - ${file}: names ${result.previous} on line ${lines.join(', ')}`);
    return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv);
