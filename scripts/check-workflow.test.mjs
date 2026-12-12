import assert from 'node:assert/strict';
import test from 'node:test';
import {
    agentSizeReport,
    formatSizeReport,
    checkAgents,
    checkCi,
    checkEnforcement,
    checkGates,
    checkHarness,
    checkProject,
    checkRuleFiles,
    ruleFrontmatter,
    checkParity,
    checkRules,
    checkSpecDirectory,
    checkStructure,
    ciJobNames,
    majorOf,
    matchesLoad,
    runChecks,
    runsCommand,
} from './check-workflow.mjs';
import { parseWorkflowYaml, readWorkflow } from './lib/workflow-yaml.mjs';

const manifests = {
    root: {
        engines: { node: '>=22' },
        packageManager: 'pnpm@9.15.1',
        scripts: { test: 'vitest run', qa: 'pnpm lint && pnpm test' },
        devDependencies: { typescript: '^5.9.3', vitest: '^5.0.3', '@biomejs/biome': '2.5.15' },
    },
    packages: [
        { file: 'packages/core/package.json', json: { name: '@indaba/core', engines: { node: '>=22' } } },
        {
            file: 'packages/engine/package.json',
            json: { name: '@indaba/engine', engines: { node: '>=22' }, dependencies: { '@indaba/core': 'workspace:*', yaml: '^2.9.1' } },
        },
        {
            file: 'packages/runners/package.json',
            json: { name: '@indaba/runners', engines: { node: '>=22' }, optionalDependencies: { 'node-pty': '^1.1.0' } },
        },
    ],
};
const tsconfig = { compilerOptions: { strict: true, noUncheckedIndexedAccess: true } };
const biome = { linter: { rules: { suspicious: { noExplicitAny: 'error' } } } };
const project = {
    runtime: { node: '>=22' },
    package_manager: 9,
    packages: ['@indaba/core', '@indaba/engine', '@indaba/runners'],
    runtime_dependencies: ['yaml'],
    optional_dependencies: ['node-pty'],
    toolchain: { typescript: 5, vitest: 5, biome: 2 },
    scripts: ['test', 'qa'],
    strictness: ['strict', 'noUncheckedIndexedAccess'],
    biome_rules: ['suspicious.noExplicitAny'],
    supported_os: ['ubuntu-latest', 'windows-latest'],
};

test('version helpers', () => {
    assert.equal(majorOf('^2.1'), 2);
    assert.equal(majorOf('pnpm@9.15.1'), 9);
    assert.equal(majorOf(undefined), null);
});

test('checkProject passes for matching manifests, tsconfig and biome.json', () => {
    assert.deepEqual(checkProject(project, manifests, tsconfig, biome), []);
});

test('checkProject reports every kind of drift', () => {
    const drifted = {
        ...project,
        runtime: { node: '>=20' },
        package_manager: 8,
        packages: ['@indaba/core', '@indaba/ghost'],
        runtime_dependencies: [],
        optional_dependencies: ['node-pty', 'fsevents'],
        toolchain: { typescript: 4, vitest: 5, jest: 1 },
        scripts: ['test', 'missing'],
        strictness: ['strict', 'exactOptionalPropertyTypes'],
        biome_rules: ['suspicious.noExplicitAny', 'style.noNonNullAssertion'],
    };
    const errors = checkProject(drifted, manifests, tsconfig, biome).join('\n');
    assert.match(errors, /project\.runtime\.node is ">=20"/);
    assert.match(errors, /engines\.node is ">=22" but project\.runtime\.node is ">=20"/);
    assert.match(errors, /package_manager is 8/);
    assert.match(errors, /@indaba\/ghost, which no packages/);
    assert.match(errors, /publishes @indaba\/engine, which project\.packages does not list/);
    assert.match(errors, /has yaml, which project\.runtime_dependencies does not list/);
    assert.match(errors, /fsevents, which no package\.json optionalDependencies has/);
    assert.match(errors, /toolchain\.typescript is 4/);
    assert.match(errors, /jest/);
    assert.match(errors, /"missing"/);
    assert.match(errors, /exactOptionalPropertyTypes/);
    assert.match(errors, /style\.noNonNullAssertion/);
});

test('checkProject treats workspace links as internal, not as dependencies', () => {
    const linked = structuredClone(manifests);
    linked.packages[0].json.dependencies = { '@indaba/engine': 'workspace:*' };
    assert.deepEqual(checkProject(project, linked, tsconfig, biome), []);
    linked.packages[0].json.dependencies = { left: '^1.0.0' };
    assert.match(checkProject(project, linked, tsconfig, biome).join(), /has left, which project\.runtime_dependencies does not list/);
});

test('checkProject holds the coverage thresholds at or above the declared floor', () => {
    const floor = { ...project, coverage_threshold: 85 };
    const withQa = structuredClone(manifests);
    withQa.root.scripts = { ...withQa.root.scripts, qa: 'pnpm lint && pnpm coverage' };
    const config = (t) => `export default { test: { coverage: { thresholds: { ${t} } } } };`;
    const good = config('statements: 85, branches: 90, functions: 85, lines: 85.5');
    assert.deepEqual(checkProject(floor, withQa, tsconfig, biome, good), []);

    const weak = config('statements: 85, branches: 80, functions: 85');
    const errors = checkProject(floor, withQa, tsconfig, biome, weak).join('\n');
    assert.ok(errors.includes('the branches coverage threshold to at least 85'));
    assert.ok(errors.includes('the lines coverage threshold to at least 85'));
    assert.ok(!errors.includes('the statements coverage threshold'));

    assert.ok(checkProject(floor, withQa, tsconfig, biome, null).join().includes('vitest.config.ts does not exist'));
    assert.ok(checkProject(floor, manifests, tsconfig, biome, good).join().includes('qa script does not run coverage'));
});

test('checkProject reports a missing tsconfig or biome.json when it claims flags', () => {
    const errors = checkProject(project, manifests, null, null).join('\n');
    assert.match(errors, /tsconfig\.base\.json does not exist/);
    assert.match(errors, /biome\.json does not exist/);
});

const ciText = [
    'jobs:',
    '  a:',
    '    name: Agent instruction set',
    '  verify:',
    '    name: Verify on ${{ matrix.os }}',
    '    runs-on: ${{ matrix.os }}',
    '    strategy:',
    '      fail-fast: false',
    '      matrix:',
    '        os: [ubuntu-latest, windows-latest]',
].join('\n');

test('ciJobNames expands the os matrix', () => {
    const { names, matrices } = ciJobNames(ciText);
    assert.deepEqual(names, ['Agent instruction set', 'Verify on ubuntu-latest', 'Verify on windows-latest']);
    assert.deepEqual(matrices.verify, ['ubuntu-latest', 'windows-latest']);
});

test('checkCi compares required checks and the os matrix with project.supported_os', () => {
    const ci = { workflow: 'ci.yml', required_checks: ['Agent instruction set', 'Verify on ubuntu-latest', 'Verify on windows-latest'] };
    assert.deepEqual(checkCi(ci, ciText, project), []);
    assert.match(checkCi({ ...ci, required_checks: ['Agent instruction set'] }, ciText, project).join(), /does not require/);
    assert.match(checkCi({ ...ci, required_checks: [...ci.required_checks, 'Gone'] }, ciText, project).join(), /"Gone", which no job/);
    assert.match(checkCi(ci, ciText, { supported_os: ['ubuntu-latest', 'windows-latest', 'macos-latest'] }).join(), /macos-latest, but no verify job runs on it/);
    assert.match(checkCi(ci, ciText, { supported_os: ['ubuntu-latest'] }).join(), /runs windows-latest, which project\.supported_os does not list/);
});

test('runsCommand matches whole commands', () => {
    assert.ok(runsCommand('      run: pnpm qa', 'pnpm qa'));
    assert.ok(!runsCommand('pnpm qatar', 'pnpm qa'));
});

test('checkGates needs the hook and CI to run each gate', () => {
    const gates = [{ name: 'g', command: 'node scripts/x.mjs' }];
    assert.deepEqual(checkGates(gates, 'node scripts/x.mjs', 'run: node scripts/x.mjs'), []);
    assert.equal(checkGates(gates, '', '').length, 2);
});

test('checkEnforcement accepts "none" as the baseline before the first commit', () => {
    const enforcement = { baseline: 'none', tracks: ['feature'], source_paths: ['src/'], test_paths: ['t/'], changelogs: ['C'], release_paths: ['C'], protected_paths: ['w'] };
    assert.deepEqual(checkEnforcement(enforcement, [{ id: 'feature' }]), []);
    assert.match(checkEnforcement({ ...enforcement, baseline: 'abc' }, [{ id: 'feature' }]).join(), /baseline/);
});

const specKit = { required: ['spec.md', 'api-surface.md', 'review.md'], optional: ['plan.md', 'events.md'], omission_heading: '## Artifacts not written' };

test('spec directories: optional files are present or omitted with a reason', () => {
    const files = ['spec.md', 'api-surface.md', 'review.md'];
    const omit = '# S\n\n## Artifacts not written\n\n- `plan.md`: retroactive.\n- `events.md`: emits nothing.\n';
    assert.deepEqual(checkSpecDirectory('a', files, omit, specKit), []);
    assert.match(checkSpecDirectory('a', files, '# S\n', specKit).join(), /has no plan\.md/);
    assert.match(checkSpecDirectory('a', files, omit.replace('retroactive.', ''), specKit).join(), /without a reason/);
    assert.match(checkSpecDirectory('a', ['spec.md'], omit, specKit).join(), /missing api-surface\.md/);
});

test('the template example bullet inside a comment omits nothing', () => {
    const text = '## Artifacts not written\n\n<!--\n- `plan.md`: example\n-->\n';
    assert.match(checkSpecDirectory('a', ['spec.md', 'api-surface.md', 'review.md'], text, specKit).join(), /has no plan\.md/);
});

test('checkStructure finds unregistered skills, unknown stages and missing files', () => {
    const workflow = {
        stages: [{ id: 's', phase: 1, lead_skills: ['nope'], guidance: 'g.md' }],
        tracks: [{ id: 't', stages: ['s', 'ghost'] }],
        skills: { registry: [{ name: 'a', path: 'a.md' }] },
        architectural_rules: [{ rule: 'r', enforced_by: '`packages/x/test/X.test.ts`' }, { rule: 'only a rule' }],
    };
    const errors = checkStructure(workflow, { fileExists: () => false, skillDirectories: ['a', 'extra'] }).join('\n');
    assert.match(errors, /not in skills\.registry/);
    assert.match(errors, /ghost/);
    assert.match(errors, /g\.md, which does not exist/);
    assert.match(errors, /packages\/x\/test\/X\.test\.ts/);
    assert.match(errors, /needs both/);
    assert.match(errors, /extra is not in skills\.registry/);
});

test('agent file limits use the smallest limit among the loading agents', () => {
    const agents = [{ id: 'a', loads: ['AGENTS.md'], max_bytes: 100, verified: 'x' }, { id: 'b', loads: ['AGENTS.md'], max_bytes: 0, verified: 'x' }];
    assert.deepEqual(checkAgents(agents, { 'AGENTS.md': 100 }), []);
    assert.match(checkAgents(agents, { 'AGENTS.md': 101 }).join(), /over the 100/);
    assert.ok(matchesLoad('.agents/rules/*.md', '.agents/rules/a.md'));
    assert.ok(!matchesLoad('.agents/rules/*.md', '.agents/rules/sub/a.md'));
});

test('the workflow YAML subset parser reads lists of mappings and refuses block scalars', () => {
    const parsed = parseWorkflowYaml('a:\n  - id: x\n    n: 1\n  - id: y\n    tags: [p, "q:r"]\n');
    assert.deepEqual(parsed, { a: [{ id: 'x', n: 1 }, { id: 'y', tags: ['p', 'q:r'] }] });
    assert.throws(() => parseWorkflowYaml('a: |\n  text\n'), /block scalars/);
    assert.throws(() => parseWorkflowYaml('a: 1\na: 2\n'), /duplicate key/);
});

const epicFeature = (parity) => `# Feature

> **Level**: feature of [\`tui-epic\`](../tui-epic/spec.md).

${parity}`;
const goodParity = [
    '## 7. Parity',
    '',
    '| Capability | Web view | TUI | `--plain` / CLI |',
    '| :--- | :--- | :--- | :--- |',
    '| Home | header | this feature | `indaba --help` |',
    '',
    '## 8. Next',
    '',
].join('\n');

test('checkParity accepts a full table and ignores specs that are not features of the TUI epic', () => {
    assert.deepEqual(checkParity('tui-x', epicFeature(goodParity)), []);
    assert.deepEqual(checkParity('other', '# Other\n\nno parity here\n'), []);
    assert.deepEqual(checkParity('none', null), []);
});

test('checkParity fails a feature of the TUI epic without a Parity section, without rows, or with an empty cell', () => {
    assert.match(checkParity('tui-x', epicFeature('## 1. Other\n')).join(), /no "Parity" section/);
    const noRows = '## Parity\n\n| A | B |\n| :--- | :--- |\n';
    assert.match(checkParity('tui-x', epicFeature(noRows)).join(), /no table rows/);
    const empty = goodParity.replace('| header |', '|  |');
    assert.match(checkParity('tui-x', epicFeature(empty)).join(), /empty cell/);
});

test('checkParity fails a row that is narrower or wider than the header', () => {
    const narrow = goodParity.replace('| Home | header | this feature | `indaba --help` |', '| Home | header |');
    assert.match(checkParity('tui-x', epicFeature(narrow)).join(), /different width/);
});

test('checkParity does not read a table past the next heading', () => {
    const other = '## 7. Parity\n\n| A | B |\n| :--- | :--- |\n| x | y |\n\n## 8. Other\n\n| a | |\n';
    assert.deepEqual(checkParity('tui-x', epicFeature(other)), []);
});

test('this repository passes its own checks', () => {
    assert.deepEqual(runChecks(), []);
});

// AC-06 of specs/harness-epic: no rule is lost. A rule is removed or renamed only by editing this list in the same
// commit, where a reviewer sees it.
const RULE_IDS = [
    'core-pure',
    'typescript-strict',
    'engine-deterministic',
    'retry-isolation',
    'one-runner-contract',
    'tools-as-they-are',
    'secrets-never-logged',
    'logging-required',
    'no-shell-interpolation',
    'paths-confined',
    'otel-genai',
    'spec-directory',
    'runtime-dependencies',
    'api-surface-classified',
    'extension-contracts',
    'one-command-any-os',
    'no-publish-without-ask',
    'docs-move-with-change',
    'tested-coverage',
    'no-invented-numbers',
];

const present = { fileExists: () => true };
const goodRule = { id: 'a-rule', binding: 'both', summary: 'A summary.', rule: 'r', enforced_by: '`scripts/x.mjs` and review (.agents/rules/review.md)' };

test('checkRules accepts a well-formed list', () => {
    const rules = [
        goodRule,
        { id: 'only-review', binding: 'review', summary: 's', rule: 'r', enforced_by: 'review (.agents/rules/review.md, dimension 2)' },
        { id: 'only-file', binding: 'enforced', summary: 's', rule: 'r', enforced_by: '`scripts/y.mjs` (the flags)' },
    ];
    assert.deepEqual(checkRules(rules, present), []);
    assert.deepEqual(checkRules(undefined), []);
});

test('checkRules fails a missing, multi-line or padded summary', () => {
    for (const summary of [undefined, '', '   ', 'two\nlines', ' padded', 'padded ', 7]) {
        assert.match(checkRules([{ ...goodRule, summary }], present).join(), /needs a one-line "summary"/, String(summary));
    }
});

test('checkRules fails a missing, malformed or repeated id', () => {
    assert.match(checkRules([{ ...goodRule, id: undefined }]).join(), /needs an "id"/);
    for (const id of ['Upper', '1abc', 'with space', 'under_score', '']) {
        assert.match(checkRules([{ ...goodRule, id }]).join(), /needs an "id"/, id);
    }
    assert.match(checkRules([goodRule, { ...goodRule }]).join(), /repeats the id "a-rule"/);
});

test('checkRules fails a binding that is missing or that enforced_by does not support', () => {
    assert.match(checkRules([{ ...goodRule, binding: undefined }], present).join(), /"binding" to be one of/);
    assert.match(checkRules([{ ...goodRule, binding: 'maybe' }]).join(), /"binding" to be one of/);
    assert.match(checkRules([{ ...goodRule, binding: 'enforced', enforced_by: 'review (x)' }], present).join(), /no existing file/);
    assert.match(checkRules([{ ...goodRule, binding: 'both', enforced_by: '`scripts/x.mjs`' }], present).join(), /does not mention review/);
    const reviewOnly = checkRules([{ ...goodRule, binding: 'review', enforced_by: '`scripts/x.mjs`' }], present);
    assert.equal(reviewOnly.length, 1);
    assert.match(reviewOnly[0], /does not mention review/);
    assert.match(checkRules([{ ...goodRule, enforced_by: '`scripts/x.mjs` previewed' }], present).join(), /does not mention review/);
    assert.match(checkRules([goodRule], { fileExists: () => false }).join(), /no existing file/);
    assert.match(checkRules([{ ...goodRule, binding: 'enforced', enforced_by: '`CHANGELOG.md`' }], { fileExists: () => false }).join(), /no existing file/);
    assert.match(checkRules([{ ...goodRule, enforced_by: 42 }], present).join(), /names no existing file/);
    assert.deepEqual(checkRules({ a: 1 }), ['architectural_rules must be a list']);
    assert.match(checkRules([{ ...goodRule, binding: 'both', enforced_by: 'review (x)' }], present).join(), /no existing file/);
});

test('workflow.ai.yml keeps every rule id, each valid, and passes checkRules', () => {
    const rules = readWorkflow().architectural_rules;
    assert.deepEqual(
        rules.map((rule) => rule.id),
        RULE_IDS,
    );
    assert.deepEqual(checkRules(rules), []);
});

test('checkHarness holds AGENTS.md to its limit and refuses the retired rules file', () => {
    const harness = { agents_md_max_bytes: 14000, topic_max_bytes: 5000 };
    assert.deepEqual(checkHarness(harness, { agentsMdBytes: 14000 }), []);
    assert.match(checkHarness(harness, { agentsMdBytes: 14001 }).join(), /14001 bytes, over the 14000/);
    assert.match(checkHarness(harness, { agentsMdBytes: undefined }).join(), /not measured/);
    assert.match(checkHarness(undefined, { agentsMdBytes: 1 }).join(), /must be a positive whole number/);
    assert.match(checkHarness({ agents_md_max_bytes: 0 }, { agentsMdBytes: 1 }).join(), /must be a positive whole number/);
    assert.match(checkHarness({ agents_md_max_bytes: 1.5 }, { agentsMdBytes: 1 }).join(), /must be a positive whole number/);
    assert.match(checkHarness({ agents_md_max_bytes: 14000 }, { agentsMdBytes: 1 }).join(), /topic_max_bytes must be a positive whole number/);
    assert.match(checkHarness(harness, { agentsMdBytes: 1, retiredFiles: ['.agents/rules/workflow_rules.md'] }).join(), /workflow_rules\.md was retired/);
});

const FRONT = (trigger = 'model_decision', description = 'When to read it.') => `---\ntrigger: ${trigger}\n${description === null ? '' : `description: "${description}"\n`}---\n\n# Title\n`;
const RULES = [{ id: 'core-pure' }, { id: 'paths-confined' }];
const rulesOf = (files, options = {}) => checkRuleFiles(new Map(Object.entries(files)), { rules: RULES, max: 5000, fileExists: () => true, ...options });

test('ruleFrontmatter reads the fields, and is null when the file does not start with frontmatter', () => {
    assert.deepEqual(ruleFrontmatter(FRONT()), { trigger: 'model_decision', description: 'When to read it.' });
    assert.equal(ruleFrontmatter('# Title\n---\ntrigger: always_on\n---\n'), null);
});

test('checkRuleFiles accepts a file with valid frontmatter, a description and known blocks', () => {
    const text = `${FRONT()}\n<!-- rule:core-pure -->\nx\n<!-- /rule:core-pure -->\n`;
    assert.deepEqual(rulesOf({ 'a.md': text, 'b.md': FRONT('always_on', null) }), []);
});

test('checkRuleFiles fails a file with no frontmatter, a trigger Antigravity would discard, or no description', () => {
    assert.match(rulesOf({ 'a.md': '# Title\n' }).join(), /a\.md has no frontmatter; Antigravity silently discards/);
    assert.match(rulesOf({ 'a.md': FRONT('modelDecision') }).join(), /trigger "modelDecision"/);
    assert.match(rulesOf({ 'a.md': FRONT('model_decision', null) }).join(), /needs a description/);
    assert.match(rulesOf({ 'a.md': FRONT('model_decision', '') }).join(), /needs a description/);
});

test('checkRuleFiles holds a file to the size limit in bytes, not characters', () => {
    assert.deepEqual(rulesOf({ 'a.md': `${FRONT()}${'x'.repeat(4000)}` }), []);
    assert.match(rulesOf({ 'a.md': `${FRONT()}${'x'.repeat(5000)}` }).join(), /a\.md is 5\d\d\d bytes, over the 5000/);
    assert.match(rulesOf({ 'a.md': `${FRONT()}${'\u00e9'.repeat(2500)}` }).join(), /over the 5000/);
});

test('checkRuleFiles fails an unclosed quote, a glob rule with no globs, a non-md file, and a dead root-file path', () => {
    assert.match(rulesOf({ 'a.md': '---\ntrigger: model_decision\ndescription: "open\n---\n' }).join(), /quotes do not close/);
    assert.match(rulesOf({ 'a.md': '---\ntrigger: model_decision\ndescription: "an "inner" quote"\n---\n' }).join(), /quotes do not close/);
    assert.match(rulesOf({ 'a.md': FRONT('glob', null) }).join(), /is glob and needs globs/);
    assert.match(rulesOf({}, { others: ['notes.txt'] }).join(), /notes\.txt is not a \.md file/);
    assert.match(rulesOf({ 'a.md': `${FRONT()}\nSee \`workflow.ai.yml\`.\n` }, { fileExists: () => false }).join(), /names workflow\.ai\.yml/);
});

test('checkRuleFiles fails a rule block for an id that is no rule', () => {
    const text = `${FRONT()}\n<!-- rule:made-up -->\n<!-- /rule:made-up -->\n`;
    assert.match(rulesOf({ 'a.md': text }).join(), /rule block for "made-up", which is no architectural rule/);
});

test('checkRuleFiles fails a link and a repository path that do not resolve, and ignores URLs and anchors', () => {
    const text = `${FRONT()}\nSee [x](missing.md), [y](https://example.org/a), [z](#top) and \`scripts/gone.mjs\`, \`scripts/here.mjs\`.\n`;
    const errors = rulesOf({ 'a.md': text }, { fileExists: (file) => file === 'scripts/here.mjs' || file === '.agents/rules/a.md' }).join('\n');
    assert.match(errors, /links to missing\.md/);
    assert.match(errors, /names scripts\/gone\.mjs/);
    assert.doesNotMatch(errors, /example\.org|#top|here\.mjs/);
});

test('every file of .agents/rules/ passes checkRuleFiles, and the rule topics name a file there', () => {
    assert.deepEqual(runChecks().filter((error) => error.startsWith('.agents/rules/')), []);
    const rules = readWorkflow().architectural_rules;
    assert.ok(rules.filter((rule) => rule.topic !== undefined).length > 0);
    assert.deepEqual(checkRules(rules).filter((error) => /topic/.test(error)), []);
    assert.match(checkRules([{ ...rules[0], topic: 'no_such_file' }]).join(), /"topic" that is not the name of a file/);
});

const sizeAgents = [
    { id: 'big', loads: ['A.md', 'rules/*.md'], max_bytes: 50, budget_tokens: 100, includes: '@[label](path)', verified: 'x' },
    { id: 'plain', loads: ['B.md'], max_bytes: 0, includes: '@path', verified: 'x' },
];

test('the size report counts bytes after the agent include form is expanded, once, with frontmatter stripped', () => {
    const files = {
        'A.md': 'x'.repeat(10) + ' @[r](rules/one.md)\n',
        'B.md': 'see @A.md\n',
        'rules/one.md': '---\ntrigger: always_on\ndescription: "d"\n---\nabcd',
        'rules/two.md': '---\ntrigger: model_decision\ndescription: "d"\n---\n12345678',
    };
    const [big, plain] = agentSizeReport(sizeAgents, files);
    const a = big.rows.find((row) => row.file === 'A.md');
    assert.equal(a.bytes, Buffer.byteLength(files['A.md']) + 4);
    assert.equal(big.rows.find((row) => row.file === 'rules/two.md').alwaysOn, false);
    assert.equal(big.rows.find((row) => row.file === 'rules/two.md').bytes, 8);
    // rules/one.md is pulled in by A.md, so the sum counts it once
    assert.equal(big.totalBytes, a.bytes + 8);
    assert.equal(big.alwaysOnBytes, a.bytes);
    assert.equal(big.estimateTokens, Math.ceil(a.bytes / 4));
    // the other agent imports A.md with its own form (@path) and does not expand A.md's @[label](path)
    assert.equal(plain.rows[0].bytes, Buffer.byteLength(files['B.md']) + Buffer.byteLength(files['A.md']));
    assert.equal(plain.estimateTokens, undefined);
});

test('the size report labels the token figure an estimate and prints none for an agent without a budget', () => {
    const lines = formatSizeReport(agentSizeReport(sizeAgents, { 'A.md': 'aaaa', 'B.md': 'bb' })).join('\n');
    assert.match(lines, /big: 1 file/);
    assert.match(lines, /an estimate/);
    assert.equal((lines.match(/always-on estimate/g) ?? []).length, 1);
    assert.match(lines, /plain: 1 file/);
});

test('an include loop and a missing include target do not hang or fail the report', () => {
    const files = { 'A.md': '@[x](A.md) @[y](gone.md)' };
    const [big] = agentSizeReport([sizeAgents[0]], files);
    assert.equal(big.rows[0].bytes, Buffer.byteLength(files['A.md']));
});

test('agents with a bad budget_tokens or an unknown include form are refused', () => {
    const errors = checkAgents(
        [{ id: 'a', loads: ['A.md'], max_bytes: 0, verified: 'x', budget_tokens: 0, includes: '@@' }],
        {},
    ).join('\n');
    assert.match(errors, /budget_tokens/);
    assert.match(errors, /includes/);
    assert.deepEqual(checkAgents(sizeAgents, {}), []);
});

test('a file over max_bytes after its includes are expanded fails', () => {
    const files = { 'A.md': `${'x'.repeat(30)} @[r](rules/one.md)`, 'rules/one.md': 'y'.repeat(30) };
    const sizes = {};
    for (const row of agentSizeReport([sizeAgents[0]], files)[0].rows) sizes[row.file] = row.bytes;
    assert.match(checkAgents([sizeAgents[0]], sizes).join(), /A\.md is \d+ bytes, over the 50/);
});
