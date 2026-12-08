import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
    compareVersions,
    cutChangelog,
    cutLinks,
    hasBreakingChange,
    parseVersion,
    plan,
    refusals,
    staleMentions,
    unreleasedBody,
    withServerPeer,
    withVersion,
} from './prepare-release.mjs';

const v = (text) => parseVersion(text);

const CHANGELOG = `# Changelog

## [Unreleased]

### Added

- **A feature.** Text.

## [0.4.0-alpha.0] - 2026-11-30

Intro.

[Unreleased]: https://github.com/yaotzin1/indaba/compare/v0.4.0-alpha.0...HEAD
[0.4.0-alpha.0]: https://github.com/yaotzin1/indaba/compare/v0.3.0-alpha.0...v0.4.0-alpha.0
`;

const BREAKING = CHANGELOG.replace('A feature.', 'Breaking: a default.');

/** A project folder with two packages, a changelog and two pages that name the current version. */
function project({ changelog = CHANGELOG, version = '0.4.0-alpha.0' } = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-'));
    const write = (file, text) => {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
        fs.writeFileSync(path.join(root, file), text);
    };
    write('packages/core/package.json', `{\n  "name": "@indaba/core",\n  "version": "${version}",\n  "type": "module"\n}\n`);
    write(
        'packages/cli/package.json',
        `{\n  "name": "indaba",\n  "version": "${version}",\n  "peerDependencies": {\n    "@indaba/server": ">=${version}"\n  },\n  "devDependencies": {\n    "@indaba/server": "workspace:*"\n  }\n}\n`,
    );
    write('CHANGELOG.md', changelog);
    write('README.md', `Status: ${version} is out.\nNothing here.\n`);
    write('docs/a.md', `One\nTwo ${version}\n`);
    write('docs/b.md', 'No version.\n');
    return root;
}

test('versions are parsed and compared by semver.org, a prerelease below its release', () => {
    assert.equal(parseVersion('0.5'), undefined);
    assert.equal(parseVersion('v0.5.0'), undefined);
    assert.deepEqual(v('1.2.3-alpha.4'), { major: 1, minor: 2, patch: 3, pre: ['alpha', '4'] });
    assert.equal(compareVersions(v('0.4.0-alpha.0'), v('0.5.0-alpha.0')), -1);
    assert.equal(compareVersions(v('0.5.0-alpha.0'), v('0.5.0')), -1);
    assert.equal(compareVersions(v('0.5.0'), v('0.5.0-alpha.9')), 1);
    assert.equal(compareVersions(v('0.5.0-alpha.2'), v('0.5.0-alpha.10')), -1);
    assert.equal(compareVersions(v('0.5.0-alpha'), v('0.5.0-alpha.1')), -1);
    assert.equal(compareVersions(v('0.5.0-1'), v('0.5.0-alpha')), -1);
    assert.equal(compareVersions(v('0.5.0-alpha.1'), v('0.5.0-alpha.1')), 0);
});

test('only the version and the peer range change in a manifest, and its layout is kept', () => {
    const text = '{\n  "name": "indaba",\n  "version": "0.4.0-alpha.0",\n  "peerDependencies": {\n    "@indaba/server": ">=0.4.0-alpha.0"\n  },\n  "dependencies": {\n    "@indaba/server": "workspace:*"\n  }\n}\n';
    const out = withServerPeer(withVersion(text, '0.5.0-alpha.0'), '0.5.0-alpha.0');
    assert.equal(
        out,
        text.replace('"version": "0.4.0-alpha.0"', '"version": "0.5.0-alpha.0"').replace('>=0.4.0-alpha.0', '>=0.5.0-alpha.0'),
    );
    assert.throws(() => withVersion('{}', '1.0.0'), /no "version" key/);
    assert.throws(() => withServerPeer('{"version":"1.0.0"}', '1.0.0'), /no peer range/);
});

test('Unreleased becomes the new section under an empty Unreleased', () => {
    const out = cutChangelog(CHANGELOG, '0.5.0-alpha.0', '2026-12-10');
    assert.match(out, /## \[Unreleased\]\n\n## \[0\.5\.0-alpha\.0\] - 2026-12-10\n\n### Added/);
    assert.equal(unreleasedBody(out).trim(), '');
    assert.ok(out.includes('## [0.4.0-alpha.0] - 2026-11-30'));
});

test('the compare links at the foot move on one release', () => {
    const out = cutLinks(CHANGELOG, '0.4.0-alpha.0', '0.5.0-alpha.0');
    assert.match(
        out,
        /\[Unreleased\]: https:\/\/github\.com\/yaotzin1\/indaba\/compare\/v0\.5\.0-alpha\.0\.\.\.HEAD\n\[0\.5\.0-alpha\.0\]: https:\/\/github\.com\/yaotzin1\/indaba\/compare\/v0\.4\.0-alpha\.0\.\.\.v0\.5\.0-alpha\.0\n\[0\.4\.0-alpha\.0\]/,
    );
    assert.throws(() => cutLinks('## [Unreleased]\n', '0.4.0', '0.5.0'), /no \[Unreleased\] compare link/);
});

test('a changelog that cannot be cut is refused', () => {
    assert.throws(() => cutChangelog('# Changelog\n', '0.5.0', '2026-12-10'), /no "## \[Unreleased\]"/);
    assert.throws(() => cutChangelog('## [Unreleased]\n\n## [0.4.0] - 2026-01-01\n', '0.5.0', '2026-12-10'), /is empty/);
    assert.throws(() => cutChangelog(CHANGELOG, '0.4.0-alpha.0', '2026-12-10'), /already has a section/);
});

test('a breaking change needs the next minor below 1.0, the next major after', () => {
    const breaking = BREAKING;
    assert.equal(hasBreakingChange(breaking), true);
    assert.equal(hasBreakingChange(CHANGELOG), false);
    assert.equal(hasBreakingChange('## [Unreleased]\n\nx\n\n## [0.1.0]\n\n- **Breaking: old.**\n'), false);
    const check = (current, next, changelog) => refusals({ current: v(current), next: v(next), changelog });
    assert.match(check('0.4.0-alpha.0', '0.4.0-alpha.1', breaking).join(), /next minor/);
    assert.deepEqual(check('0.4.0-alpha.0', '0.5.0-alpha.0', breaking), []);
    assert.deepEqual(check('0.4.0-alpha.0', '0.4.0-alpha.1', CHANGELOG), []);
    assert.match(check('1.2.0', '1.3.0', breaking).join(), /next major/);
    assert.deepEqual(check('1.2.0', '2.0.0', breaking), []);
    assert.match(check('0.4.0-alpha.0', '0.4.0-alpha.0', CHANGELOG).join(), /above the current/);
});

test('pages that name the previous version are listed with their lines', () => {
    const root = project();
    assert.deepEqual(staleMentions(root, '0.4.0-alpha.0'), [
        { file: 'README.md', lines: [1] },
        { file: 'docs/a.md', lines: [2] },
    ]);
});

test('a plan holds every manifest and the changelog, and writes nothing itself', () => {
    const root = project({ changelog: BREAKING });
    const { writes, previous, notes } = plan(root, '0.5.0-alpha.0', '2026-12-10');
    const named = [...writes.keys()].map((file) => path.relative(root, file).split(path.sep).join('/'));
    assert.deepEqual(named, ['packages/cli/package.json', 'packages/core/package.json', 'CHANGELOG.md']);
    const cli = JSON.parse(writes.get(path.join(root, 'packages/cli/package.json')));
    assert.equal(cli.version, '0.5.0-alpha.0');
    assert.equal(cli.peerDependencies['@indaba/server'], '>=0.5.0-alpha.0');
    assert.equal(cli.devDependencies['@indaba/server'], 'workspace:*');
    assert.equal(previous, '0.4.0-alpha.0');
    assert.equal(notes.length, 2);
    assert.match(writes.get(path.join(root, 'CHANGELOG.md')), /\[0\.5\.0-alpha\.0\]: .*v0\.4\.0-alpha\.0\.\.\.v0\.5\.0-alpha\.0/);
    assert.ok(fs.readFileSync(path.join(root, 'packages/core/package.json'), 'utf8').includes('0.4.0-alpha.0'));
});

test('a plan refuses a bad version, a bad date and a version that is not above the current one', () => {
    const root = project();
    assert.throws(() => plan(root, 'next', '2026-12-10'), /not a semantic version/);
    assert.throws(() => plan(root, '0.5.0', '10.12.2026'), /not a date/);
    assert.throws(() => plan(root, '0.3.0', '2026-12-10'), /above the current/);
});
