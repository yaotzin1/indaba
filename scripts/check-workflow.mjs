/**
 * Fails when `workflow.ai.yml` claims something about the repository that is not true.
 *
 * The workflow file is what agents obey, and a claim nothing checks drifts. Each check below turns
 * one claim into a failure:
 *
 * - `project`: the Node floor, the package manager, the package names, the runtime and optional
 *   dependencies, the toolchain majors, the root scripts, the tsconfig strictness flags and the Biome
 *   escape-hatch rules match package.json, each packages/<name>/package.json, tsconfig.base.json
 *   and biome.json
 * - `stages` and `tracks`: every lead skill is registered, every stage a track names exists, every
 *   guidance file exists
 * - `skills.registry`: exactly the directories under .agents/skills, each with its SKILL.md
 * - `quality_gates.pre_commit`: every gate is run by the hook and by CI
 * - `ci.required_checks`: exactly the job names the CI file produces (a matrix is expanded), with the
 *   `os` matrix equal to `project.supported_os`
 * - `spec_kit`: every feature directory has the required files and accounts for the optional ones
 * - `architectural_rules`: each names its enforcement, and every file it names exists; each has a
 *   unique kebab-case `id` and a `binding` (enforced, review or both) that matches what it names
 * - `harness`: AGENTS.md stays under its byte limit, and the retired workflow_rules.md is gone; every file of
 *   .agents/rules/ has the frontmatter Antigravity needs, a description, a size under `topic_max_bytes`, rule
 *   blocks that name rules, and links that resolve
 * - `agents`: no instruction file is longer than the smallest limit among the agents that load it,
 *   and no `.agents/workflows/` directory or reference to one exists (Antigravity stops reading
 *   workflows on 2026-11-01; procedures are skills)
 *
 *   node scripts/check-workflow.mjs            the checks above (hook, CI)
 *   node scripts/check-workflow.mjs --remote   also compare branch protection on GitHub (needs gh)
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ruleBlockIds } from './lib/rules-index.mjs';
import { ROOT_DIR, readWorkflow } from './lib/workflow-yaml.mjs';

const read = (relative) => fs.readFileSync(path.join(ROOT_DIR, relative), 'utf8').replace(/\r\n/g, '\n');
const exists = (relative) => fs.existsSync(path.join(ROOT_DIR, relative));

/** The first major version a range admits: `^5.0.0` and `pnpm@9.15.1` give 5 and 9. */
export function majorOf(range) {
    const match = /(\d+)/.exec(String(range ?? ''));
    return match ? Number(match[1]) : null;
}

/** The npm package behind each short toolchain name in `project.toolchain`. */
export const TOOLCHAIN_PACKAGES = {
    typescript: 'typescript',
    vitest: 'vitest',
    biome: '@biomejs/biome',
    vitest_coverage_v8: '@vitest/coverage-v8',
};

/** A dependency on another package of this workspace, which is not a third-party decision. */
const isWorkspaceLink = (range) => String(range).startsWith('workspace:');

/** The third-party entries of one dependency section over every manifest: name to the ranges seen. */
function externalDependencies(manifests, section) {
    const found = new Map();
    for (const manifest of manifests) {
        for (const [name, range] of Object.entries(manifest[section] ?? {})) {
            if (!isWorkspaceLink(range)) found.set(name, [...(found.get(name) ?? []), String(range)]);
        }
    }
    return found;
}

function compareLists(errors, key, claimed, section, found, hint) {
    for (const name of claimed) {
        if (!found.has(name)) errors.push(`project.${key} lists ${name}, which no package.json ${section} has`);
    }
    for (const name of found.keys()) {
        if (!claimed.includes(name)) errors.push(`a package.json ${section} has ${name}, which project.${key} does not list; ${hint}`);
    }
}

/**
 * Compares `project` with the manifests. `manifests` is `{ root, packages: [{ file, json }] }`;
 * `tsconfig` and `biome` are the parsed tsconfig.base.json and biome.json, or null when missing.
 */
export function checkProject(project, manifests, tsconfig = null, biome = null, vitestConfig = null) {
    const errors = [];
    if (!project) return ['workflow.ai.yml has no project section'];

    const root = manifests.root ?? {};
    const members = manifests.packages ?? [];
    const all = [root, ...members.map((entry) => entry.json)];

    if (project.runtime?.node !== root.engines?.node) {
        errors.push(`project.runtime.node is "${project.runtime?.node}" but package.json engines.node is "${root.engines?.node}"`);
    }
    for (const entry of members) {
        if (entry.json.private !== true && entry.json.engines?.node !== project.runtime?.node) {
            errors.push(`${entry.file} engines.node is "${entry.json.engines?.node}" but project.runtime.node is "${project.runtime?.node}"`);
        }
    }

    if (project.package_manager !== undefined && majorOf(root.packageManager) !== project.package_manager) {
        errors.push(`project.package_manager is ${project.package_manager} but package.json packageManager is "${root.packageManager}"`);
    }

    const names = members.filter((entry) => entry.json.private !== true).map((entry) => entry.json.name);
    for (const name of project.packages ?? []) {
        if (!names.includes(name)) errors.push(`project.packages lists ${name}, which no packages/*/package.json names`);
    }
    for (const name of names) {
        if (!(project.packages ?? []).includes(name)) errors.push(`a packages/*/package.json publishes ${name}, which project.packages does not list`);
    }

    compareLists(errors, 'runtime_dependencies', project.runtime_dependencies ?? [], 'dependencies', externalDependencies(all, 'dependencies'), 'a new runtime dependency is a recorded decision');
    compareLists(errors, 'optional_dependencies', project.optional_dependencies ?? [], 'optionalDependencies', externalDependencies(all, 'optionalDependencies'), 'a new optional dependency is a recorded decision');

    for (const [name, major] of Object.entries(project.toolchain ?? {})) {
        const pkg = TOOLCHAIN_PACKAGES[name];
        if (!pkg) {
            errors.push(`project.toolchain lists ${name}, which this checker does not know an npm package for`);
            continue;
        }
        const range = root.devDependencies?.[pkg];
        if (range === undefined) errors.push(`project.toolchain lists ${name} (${pkg}), which package.json devDependencies does not`);
        else if (majorOf(range) !== major) errors.push(`project.toolchain.${name} is ${major} but package.json devDependencies has "${range}"`);
    }

    for (const script of project.scripts ?? []) {
        if (!Object.hasOwn(root.scripts ?? {}, script)) errors.push(`project.scripts lists "${script}", which package.json scripts does not define`);
    }

    for (const flag of project.strictness ?? []) {
        if (!tsconfig) {
            errors.push('project.strictness is set but tsconfig.base.json does not exist');
            break;
        }
        if (tsconfig.compilerOptions?.[flag] !== true) errors.push(`project.strictness lists ${flag}, but tsconfig.base.json does not set it to true`);
    }

    for (const entry of project.biome_rules ?? []) {
        const [group, rule] = String(entry).split('.');
        if (!biome) {
            errors.push('project.biome_rules is set but biome.json does not exist');
            break;
        }
        if (biome.linter?.rules?.[group]?.[rule] !== 'error') errors.push(`project.biome_rules lists ${entry}, but biome.json does not set it to "error"`);
    }

    if (project.coverage_threshold !== undefined) {
        if (vitestConfig === null) {
            errors.push('project.coverage_threshold is set but vitest.config.ts does not exist');
        } else {
            const block = /thresholds\s*:\s*\{([^}]*)\}/.exec(vitestConfig)?.[1] ?? '';
            for (const metric of ['statements', 'branches', 'functions', 'lines']) {
                const value = Number(new RegExp(`\\b${metric}\\s*:\\s*(\\d+(?:\\.\\d+)?)`).exec(block)?.[1]);
                if (!(value >= project.coverage_threshold)) {
                    errors.push(`vitest.config.ts must set the ${metric} coverage threshold to at least ${project.coverage_threshold}`);
                }
            }
        }
        if (!/\bcoverage\b/.test(root.scripts?.qa ?? '')) errors.push('project.coverage_threshold is set but the qa script does not run coverage');
    }
    return errors;
}

/**
 * The display names of the jobs in a GitHub Actions file, with `${{ matrix.<key> }}` expanded over
 * an inline matrix list. Read with patterns rather than a parser: the CI file uses block scalars,
 * which the workflow parser refuses on purpose.
 */
export function ciJobNames(ciText) {
    const lines = ciText.split('\n');
    const jobsAt = lines.findIndex((line) => /^jobs:\s*$/.test(line));
    if (jobsAt === -1) return { names: [], matrices: {} };

    const names = [];
    const matrices = {};
    let job = null;

    for (const line of lines.slice(jobsAt + 1)) {
        if (/^\S/.test(line)) break;
        const jobKey = /^ {2}([\w-]+):\s*$/.exec(line);
        if (jobKey) {
            job = { key: jobKey[1], name: jobKey[1], matrix: {} };
            names.push(job);
            continue;
        }
        if (!job) continue;
        const name = /^ {4}name:\s*(.+?)\s*$/.exec(line);
        if (name) job.name = name[1].replace(/^["']|["']$/g, '');
        const axis = /^\s+([\w-]+):\s*\[(.+)\]\s*$/.exec(line);
        if (axis) job.matrix[axis[1]] = axis[2].split(',').map((value) => value.trim().replace(/^["']|["']$/g, ''));
    }

    const expanded = names.flatMap((entry) => {
        const reference = /\$\{\{\s*matrix\.([\w-]+)\s*\}\}/.exec(entry.name);
        if (!reference) return [entry.name];
        const values = entry.matrix[reference[1]] ?? [];
        matrices[entry.key] = values;
        return values.map((value) => entry.name.replace(reference[0], value));
    });

    return { names: expanded, matrices };
}

/** Compares the required checks with the CI file, and the `os` matrix with `project.supported_os`. */
export function checkCi(ci, ciText, project = {}) {
    const errors = [];
    if (!ci) return ['workflow.ai.yml has no ci section'];

    const { names, matrices } = ciJobNames(ciText);
    if (names.length === 0) return [`found no jobs in ${ci.workflow}`];

    const required = new Set(ci.required_checks ?? []);
    for (const check of required) {
        if (!names.includes(check)) errors.push(`ci.required_checks names "${check}", which no job in ${ci.workflow} produces`);
    }
    for (const name of names) {
        if (!required.has(name)) errors.push(`${ci.workflow} runs "${name}", which ci.required_checks does not require`);
    }

    const supported = project?.supported_os ?? [];
    if (supported.length > 0) {
        const tested = Object.values(matrices).find((values) => values.some((value) => /^(ubuntu|windows|macos)/.test(value))) ?? [];
        for (const os of supported) {
            if (!tested.includes(os)) errors.push(`project.supported_os lists ${os}, but no verify job runs on it; a supported platform nothing tests is a guess`);
        }
        for (const os of tested) {
            if (!supported.includes(os)) errors.push(`the CI os matrix runs ${os}, which project.supported_os does not list`);
        }
    }
    return errors;
}

/** True when the text runs the command. Tokens may be split by any whitespace. */
export function runsCommand(text, command) {
    const tokens = command.trim().split(/\s+/).map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const pattern = new RegExp(`(^|[\\s;&|])${tokens.join('\\s+')}(?=$|[\\s;&|>])`, 'm');
    return pattern.test(text);
}

/** Every gate must be run by the hook and by CI, or it is a gate in name only. */
export function checkGates(gates, hookText, ciText) {
    const errors = [];
    for (const gate of gates ?? []) {
        if (!runsCommand(hookText, gate.command)) errors.push(`gate "${gate.name}" (${gate.command}) is not run by .githooks/pre-commit`);
        if (gate.ci !== false && !runsCommand(ciText, gate.ci_command ?? gate.command)) {
            errors.push(`gate "${gate.name}" (${gate.ci_command ?? gate.command}) is not run by CI`);
        }
    }
    return errors;
}

/** Commit-message gates run from the commit-msg hook and in CI; the hook file must exist and call them. */
export function checkCommitMsgGates(gates, hookText, ciText) {
    const errors = [];
    for (const gate of gates ?? []) {
        if (hookText === null) errors.push(`gate "${gate.name}" needs .githooks/commit-msg, which does not exist`);
        else if (!runsCommand(hookText, gate.command)) errors.push(`gate "${gate.name}" (${gate.command}) is not run by .githooks/commit-msg`);
        if (!runsCommand(ciText, gate.command)) errors.push(`gate "${gate.name}" (${gate.command}) is not run by CI`);
    }
    return errors;
}

/**
 * The `enforcement` block: a baseline (a full commit hash, or "none" before the first commit), the
 * tracks, and the path lists the track check reads.
 */
export function checkEnforcement(enforcement, tracks) {
    const errors = [];
    if (!enforcement || typeof enforcement !== 'object') return ['workflow.ai.yml has no `enforcement` block, so the tracks are guidance only'];
    if (!/^([0-9a-f]{40}|none)$/.test(String(enforcement.baseline ?? ''))) errors.push('enforcement.baseline must be a full 40-character commit hash, or "none" before the first commit');
    const declared = new Set((tracks ?? []).map((track) => track.id));
    const listed = enforcement.tracks ?? [];
    for (const id of declared) if (!listed.includes(id)) errors.push(`enforcement.tracks does not list the track "${id}"`);
    for (const id of listed) if (!declared.has(id)) errors.push(`enforcement.tracks lists "${id}", which is not a track`);
    for (const key of ['source_paths', 'test_paths', 'changelogs', 'release_paths', 'protected_paths']) {
        if (!Array.isArray(enforcement[key]) || enforcement[key].length === 0) errors.push(`enforcement.${key} must be a non-empty list`);
    }
    return errors;
}

/**
 * One feature directory against `spec_kit`. `files` is the directory listing; `specText` is spec.md
 * or null. An optional artifact is accounted for by a bullet under the omission heading that names
 * the file in backticks and gives a reason after a colon.
 */
export function checkSpecDirectory(name, files, specText, specKit) {
    const errors = [];
    for (const file of specKit.required ?? []) {
        if (!files.includes(file)) errors.push(`specs/${name} is missing ${file}`);
    }

    const omitted = new Map();
    if (specText) {
        // The template's example bullet sits inside a comment; a copy that keeps it has omitted nothing.
        const lines = specText.replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '').split('\n');
        const start = lines.findIndex((line) => line.trim() === specKit.omission_heading);
        if (start !== -1) {
            for (const line of lines.slice(start + 1)) {
                if (/^#{1,2}\s/.test(line)) break;
                const bullet = /^\s*-\s+`([^`]+)`\s*:\s*(.*)$/.exec(line);
                if (bullet) omitted.set(bullet[1], bullet[2].trim());
            }
        }
    }

    for (const file of specKit.optional ?? []) {
        const present = files.includes(file);
        if (present && omitted.has(file)) {
            errors.push(`specs/${name} has ${file} and also lists it under "${specKit.omission_heading}"`);
        } else if (!present && !omitted.has(file)) {
            errors.push(`specs/${name} has no ${file}; write it, or list it in spec.md under "${specKit.omission_heading}" with the reason`);
        } else if (!present && omitted.get(file) === '') {
            errors.push(`specs/${name} omits ${file} without a reason`);
        }
    }
    for (const file of omitted.keys()) {
        if (!(specKit.optional ?? []).includes(file)) {
            errors.push(`specs/${name} omits ${file}, which is not optional`);
        }
    }
    return errors;
}

/**
 * Rule R-01 of the TUI epic (specs/tui-epic): a feature of it has a "Parity" section holding a table, with a row for
 * each capability and no empty cell. A cell that says "not yet" names a date or a spec; this checks that it is not empty.
 * Specs that are not features of the epic (they do not say so in their header) are not held to it.
 */
export function checkParity(name, specText) {
    if (!specText || !/feature of \[`tui-epic`\]/.test(specText)) return [];
    const lines = specText.replace(/\r\n/g, '\n').split('\n');
    const start = lines.findIndex((line) => /^##\s+(?:\d+\.\s+)?Parity\s*$/.test(line.trim()));
    if (start === -1) return [`specs/${name} is a feature of tui-epic and has no "Parity" section (rule R-01)`];
    const table = [];
    for (const line of lines.slice(start + 1)) {
        if (/^#{1,2}\s/.test(line)) break;
        if (line.trim().startsWith('|')) table.push(line.trim());
    }
    const width = (row) => row.replace(/^\|/, '').replace(/\|$/, '').split('|').length;
    const body = table.slice(2);
    if (body.length === 0) return [`specs/${name} has a "Parity" section with no table rows (rule R-01)`];
    const errors = [];
    for (const row of body) {
        const cells = row.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
        if (width(row) !== width(table[0])) errors.push(`specs/${name} has a row of a different width than its "Parity" header: ${row} (rule R-01)`);
        if (cells.some((cell) => cell === '')) errors.push(`specs/${name} has an empty cell in its "Parity" table: ${row} (rule R-01)`);
    }
    return errors;
}

/** Stages, tracks, registry and rules against each other and the file system. */
export function checkStructure(workflow, { fileExists = exists, skillDirectories = [] } = {}) {
    const errors = [];
    const stages = workflow.stages ?? [];
    const registry = workflow.skills?.registry ?? [];
    const skillNames = new Set(registry.map((skill) => skill.name));
    const stageIds = new Set();

    for (const stage of stages) {
        if (stageIds.has(stage.id)) errors.push(`stage id "${stage.id}" is used twice`);
        stageIds.add(stage.id);
        for (const skill of stage.lead_skills ?? []) {
            if (!skillNames.has(skill)) errors.push(`stage "${stage.id}" is led by "${skill}", which is not in skills.registry`);
        }
        if (!stage.guidance) errors.push(`stage "${stage.id}" names no guidance file`);
        else if (!fileExists(stage.guidance)) errors.push(`stage "${stage.id}" points at ${stage.guidance}, which does not exist`);
    }

    const phases = stages.map((stage) => stage.phase);
    for (const track of workflow.tracks ?? []) {
        const order = (track.stages ?? []).map((id) => {
            if (!stageIds.has(id)) errors.push(`track "${track.id}" names stage "${id}", which does not exist`);
            return phases[stages.findIndex((stage) => stage.id === id)];
        });
        if (order.some((phase, index) => index > 0 && phase <= order[index - 1])) {
            errors.push(`track "${track.id}" lists its stages out of order`);
        }
        if (track.guidance && !fileExists(track.guidance)) errors.push(`track "${track.id}" points at ${track.guidance}, which does not exist`);
    }

    for (const skill of registry) {
        if (!fileExists(skill.path)) errors.push(`skill "${skill.name}" points at ${skill.path}, which does not exist`);
    }
    for (const directory of skillDirectories) {
        if (!skillNames.has(directory)) errors.push(`.agents/skills/${directory} is not in skills.registry`);
    }

    for (const [index, entry] of (workflow.architectural_rules ?? []).entries()) {
        if (typeof entry !== 'object' || !entry.rule || !entry.enforced_by) {
            errors.push(`architectural_rules[${index}] needs both "rule" and "enforced_by"`);
            continue;
        }
        for (const [, file] of entry.enforced_by.matchAll(/`([\w./-]+\.[a-z]+)`/g)) {
            if (file.includes('/') && !fileExists(file)) errors.push(`architectural_rules[${index}] is enforced by ${file}, which does not exist`);
        }
    }
    return errors;
}

/** The values `binding` of an architectural rule can take. */
export const RULE_BINDINGS = ['enforced', 'review', 'both'];

/**
 * Architectural rules: each has a stable `id` (unique, kebab-case) and a `binding` that says what
 * stops a breach: `enforced` (a named file fails), `review` (only a reviewer does) or `both`. The
 * binding is held to what `enforced_by` says, so the index generated from it cannot overclaim.
 */
export function checkRules(rules, { fileExists = exists } = {}) {
    const errors = [];
    const seen = new Set();
    if (rules !== undefined && !Array.isArray(rules)) return ['architectural_rules must be a list'];
    for (const [index, entry] of (rules ?? []).entries()) {
        if (typeof entry !== 'object' || entry === null) continue;
        const label = `architectural_rules[${index}]`;
        const id = entry.id;
        if (typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(id)) {
            errors.push(`${label} needs an "id" in kebab-case (letters, digits and hyphens, starting with a letter)`);
        } else if (seen.has(id)) {
            errors.push(`${label} repeats the id "${id}"`);
        } else {
            seen.add(id);
        }
        const name = typeof id === 'string' ? `rule "${id}"` : label;
        if (typeof entry.summary !== 'string' || entry.summary.trim() === '' || /[\r\n]/.test(entry.summary) || entry.summary !== entry.summary.trim()) {
            errors.push(`${name} needs a one-line "summary" with no line break and no leading or trailing space (it is the line AGENTS.md carries)`);
        }
        if (entry.topic !== undefined && (typeof entry.topic !== 'string' || !/^[a-z][a-z_]*$/.test(entry.topic) || !fileExists(`.agents/rules/${entry.topic}.md`))) {
            errors.push(`${name} has a "topic" that is not the name of a file in .agents/rules/ (without .md)`);
        }
        if (!RULE_BINDINGS.includes(entry.binding)) {
            errors.push(`${name} needs "binding" to be one of ${RULE_BINDINGS.join(', ')}`);
            continue;
        }
        const enforcedBy = typeof entry.enforced_by === 'string' ? entry.enforced_by : '';
        const files = [...enforcedBy.matchAll(/`([\w./-]+\.[a-z]+)`/g)].map((match) => match[1]);
        const namesFile = files.some((file) => fileExists(file));
        const namesReview = /\breview(ed)?\b/.test(enforcedBy);
        if (entry.binding !== 'review' && !namesFile) errors.push(`${name} is bound "${entry.binding}" but enforced_by names no existing file in backticks`);
        if (entry.binding !== 'enforced' && !namesReview) errors.push(`${name} is bound "${entry.binding}" but enforced_by does not mention review`);
    }
    return errors;
}

/**
 * The harness files an agent loads before it works: `AGENTS.md` stays at or under
 * `harness.agents_md_max_bytes` (specs/harness-epic C-03), and the retired
 * `.agents/rules/workflow_rules.md` does not come back (C-04).
 */
export function checkHarness(harness, { agentsMdBytes, retiredFiles = [] }) {
    const errors = [];
    const max = harness?.agents_md_max_bytes;
    if (typeof max !== 'number' || !Number.isInteger(max) || max <= 0) {
        errors.push('harness.agents_md_max_bytes must be a positive whole number of bytes');
    } else if (!Number.isInteger(agentsMdBytes)) {
        errors.push('the size of AGENTS.md was not measured');
    } else if (agentsMdBytes > max) {
        errors.push(`AGENTS.md is ${agentsMdBytes} bytes, over the ${max} that harness.agents_md_max_bytes allows`);
    }
    const topicMax = harness?.topic_max_bytes;
    if (typeof topicMax !== 'number' || !Number.isInteger(topicMax) || topicMax <= 0) {
        errors.push('harness.topic_max_bytes must be a positive whole number of bytes');
    }
    for (const file of retiredFiles) errors.push(`${file} was retired by harness-epic H-2 and must not exist; the rules are indexed in AGENTS.md and written in workflow.ai.yml`);
    return errors;
}

/** The triggers Antigravity accepts in the frontmatter of a rule file (its rules page, read 2026-12-10 and 2026-12-11). */
export const RULE_TRIGGERS = ['always_on', 'model_decision', 'glob', 'manual'];

/** The frontmatter of a rule file as `{ trigger, description, ... }`, or null when the file does not start with one. */
export function ruleFrontmatter(text) {
    const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
    if (match === null) return null;
    const fields = {};
    for (const line of match[1].split('\n')) {
        const pair = /^([a-z_]+):\s*(.*)$/.exec(line);
        if (pair === null) continue;
        const raw = pair[2];
        // A quoted value is closed and holds no quote of its own, or a reader of the frontmatter would cut it short.
        fields[pair[1]] = raw.startsWith('"') ? (/^"[^"]*"$/.test(raw) ? raw.slice(1, -1) : `${raw}\u0000unclosed`) : raw;
    }
    return fields;
}

/**
 * The files of `.agents/rules/` (harness-epic H-3). Antigravity silently discards one with no valid frontmatter, so each
 * starts with one: a `trigger` it accepts, and a `description` for `model_decision`. A file is at most `harness.topic_max_bytes`.
 * A `<!-- rule:<id> -->` block names a rule that exists, and a link or a path in backticks that names a repository file resolves.
 * That a block holds what the generator writes is `sync-agent-docs --check`.
 *
 * `files` maps a name (`security.md`) to its text; `fileExists` takes a repository-relative path.
 */
export function checkRuleFiles(files, { rules = [], max, fileExists = exists, others = [] } = {}) {
    const errors = [];
    for (const name of others) errors.push(`.agents/rules/${name} is not a .md file, which Antigravity does not load as a rule`);
    const ids = new Set(rules.map((entry) => entry?.id));
    for (const [name, text] of files) {
        const label = `.agents/rules/${name}`;
        const front = ruleFrontmatter(text);
        if (front === null) {
            errors.push(`${label} has no frontmatter; Antigravity silently discards a rule file without it`);
        } else {
            if (!RULE_TRIGGERS.includes(front.trigger)) errors.push(`${label} has trigger "${front.trigger ?? ''}", which is not one of ${RULE_TRIGGERS.join(', ')}`);
            for (const [key, value] of Object.entries(front)) {
                if (value.endsWith('\u0000unclosed')) errors.push(`${label} has a ${key} whose quotes do not close, or that holds a quote of its own`);
            }
            if (front.trigger === 'glob' && (front.globs ?? front.glob ?? '') === '') errors.push(`${label} is glob and needs globs`);
            if (front.trigger === 'model_decision' && (front.description ?? '') === '') errors.push(`${label} is model_decision and needs a description: it is all the agent sees until it reads the file`);
        }
        const bytes = Buffer.byteLength(text, 'utf8');
        if (typeof max === 'number' && bytes > max) errors.push(`${label} is ${bytes} bytes, over the ${max} that harness.topic_max_bytes allows`);
        for (const id of ruleBlockIds(text)) {
            if (!ids.has(id)) errors.push(`${label} has a rule block for "${id}", which is no architectural rule`);
        }
        const body = text.replace(/^---\n[\s\S]*?\n---\n/, '');
        for (const [, target] of body.matchAll(/\]\(([^)\s]+)\)/g)) {
            const file = target.split('#')[0];
            if (file !== '' && !/^[a-z]+:/.test(file) && !fileExists(path.posix.normalize(`.agents/rules/${file}`))) errors.push(`${label} links to ${target}, which does not exist`);
        }
        for (const [, file] of body.matchAll(/`((?:(?:packages|scripts|docs|specs|\.agents|\.github|\.githooks)\/[\w./-]+\.[a-z]+)|(?:workflow\.ai\.yml|AGENTS\.md|CLAUDE\.md|GEMINI\.md|README\.md|CHANGELOG\.md|SECURITY\.md))`/g)) {
            if (!fileExists(file)) errors.push(`${label} names ${file}, which does not exist`);
        }
    }
    return errors;
}

/** Whether a repository-relative path matches a `loads` pattern: an exact name, or `dir/*.ext`. */
export function matchesLoad(pattern, file) {
    const star = pattern.indexOf('*');
    if (star === -1) return pattern === file;
    const prefix = pattern.slice(0, star);
    const suffix = pattern.slice(star + 1);
    return file.length >= prefix.length + suffix.length && file.startsWith(prefix) && file.endsWith(suffix) && !file.slice(prefix.length, file.length - suffix.length).includes('/');
}

/**
 * Instruction files against the agents that read them.
 *
 * `files` maps a repository-relative path to its size in UTF-8 bytes. A file is held to the
 * smallest `max_bytes` among the agents that load it, because a file too long for one supported
 * agent is broken for that agent; 0 means no limit is enforced.
 */
export function checkAgents(agents, files) {
    const errors = [];
    const seen = new Set();
    for (const agent of agents ?? []) {
        if (!agent.id) errors.push('an entry under agents has no id');
        else if (seen.has(agent.id)) errors.push(`agent "${agent.id}" is listed twice`);
        seen.add(agent.id);
        if (!Array.isArray(agent.loads) || agent.loads.length === 0) errors.push(`agent "${agent.id}" lists no files it loads`);
        if (typeof agent.max_bytes !== 'number' || agent.max_bytes < 0) errors.push(`agent "${agent.id}" needs max_bytes, a number (0 for none enforced)`);
        if (!agent.verified) errors.push(`agent "${agent.id}" does not say how its facts were learned (verified)`);
        if (agent.budget_tokens !== undefined && (!Number.isInteger(agent.budget_tokens) || agent.budget_tokens <= 0)) errors.push(`agent "${agent.id}" has a budget_tokens that is not a positive whole number; leave it out when no documentation states one`);
        if (agent.includes !== undefined && !Object.hasOwn(INCLUDE_SYNTAXES, agent.includes)) errors.push(`agent "${agent.id}" has includes "${agent.includes}", which is not one of ${Object.keys(INCLUDE_SYNTAXES).join(' or ')}`);
    }

    for (const [file, length] of Object.entries(files)) {
        const limits = (agents ?? [])
            .filter((agent) => (agent.loads ?? []).some((pattern) => matchesLoad(pattern, file)) && agent.max_bytes > 0)
            .map((agent) => ({ id: agent.id, max: agent.max_bytes }));
        if (limits.length === 0) continue;
        const smallest = limits.reduce((a, b) => (b.max < a.max ? b : a));
        if (length > smallest.max) {
            errors.push(`${file} is ${length} bytes, over the ${smallest.max} that ${smallest.id} reads; split it or shorten it`);
        }
    }
    return errors;
}


/** The include forms an agent can expand: the pattern captures the path, relative to the including file. */
export const INCLUDE_SYNTAXES = {
    '@[label](path)': /@\[[^\]\n]*\]\(([^)\s]+)\)/g,
    '@path': /(?:^|\s)@([\w./-]+\.md)\b/g,
};

/** The text of a rule file without its frontmatter, and the frontmatter's `trigger`. */
function splitFrontmatter(text) {
    const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
    if (!match) return { body: text, trigger: undefined };
    const trigger = /^trigger:\s*"?([a-z_]+)"?\s*$/m.exec(match[1])?.[1];
    return { body: text.slice(match[0].length), trigger };
}

/**
 * What each agent loads (harness-epic H-4, AC-04): for every file its `loads` patterns match, the bytes it
 * measures after the agent's own include form is expanded, whether the file is always on, and the sums.
 * `files` maps a repository-relative path to its text. A token figure is `bytes / 4` and is labelled an
 * estimate: there is no tokenizer here, and no budget is invented for an agent whose documentation states none.
 */
export function agentSizeReport(agents, files) {
    const bytes = (text) => Buffer.byteLength(text, 'utf8');
    return (agents ?? []).map((agent) => {
        const include = INCLUDE_SYNTAXES[agent.includes];
        const pulledIn = new Set();
        const expandedBytes = (file, seen) => {
            const text = files[file];
            if (text === undefined) return 0;
            const own = splitFrontmatter(text).body;
            let total = bytes(own);
            if (!include || seen.size > 8) return total;
            for (const [, target] of own.matchAll(new RegExp(include.source, include.flags))) {
                const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), target));
                if (seen.has(resolved) || files[resolved] === undefined) continue;
                pulledIn.add(resolved);
                total += expandedBytes(resolved, new Set([...seen, resolved]));
            }
            return total;
        };
        const rows = Object.keys(files)
            .filter((file) => (agent.loads ?? []).some((pattern) => matchesLoad(pattern, file)))
            .sort()
            .map((file) => {
                const trigger = splitFrontmatter(files[file]).trigger;
                return { file, bytes: expandedBytes(file, new Set([file])), alwaysOn: trigger === undefined || trigger === 'always_on' };
            });
        // A file another loaded file already includes is not counted twice in a sum.
        const sum = (list) => list.filter((row) => !pulledIn.has(row.file)).reduce((total, row) => total + row.bytes, 0);
        const alwaysOn = sum(rows.filter((row) => row.alwaysOn));
        return {
            id: agent.id,
            rows,
            totalBytes: sum(rows),
            alwaysOnBytes: alwaysOn,
            estimateTokens: agent.budget_tokens === undefined ? undefined : Math.ceil(alwaysOn / 4),
            budgetTokens: agent.budget_tokens,
        };
    });
}

/** The report as lines for a terminal. */
export function formatSizeReport(report) {
    const lines = [];
    for (const agent of report) {
        lines.push(`${agent.id}: ${agent.rows.length} file(s), ${agent.totalBytes} bytes, ${agent.alwaysOnBytes} always on`);
        for (const row of agent.rows) lines.push(`  ${String(row.bytes).padStart(6)}  ${row.file}${row.alwaysOn ? '' : '  (on demand)'}`);
        if (agent.budgetTokens !== undefined) {
            lines.push(`  always-on estimate: about ${agent.estimateTokens} tokens (bytes / 4, an estimate: no tokenizer) of a stated ${agent.budgetTokens}; not enforced`);
        }
    }
    return lines;
}

/** A workflows directory, or a reference to one, in a file an agent reads. Specs are history and are skipped. */
export function checkNoWorkflowDirectory({ directoryExists, references }) {
    const errors = [];
    if (directoryExists) errors.push('.agents/workflows/ exists: Antigravity stops reading it on 2026-11-01. Procedures are skills under .agents/skills/');
    for (const file of references) errors.push(`${file} refers to .agents/workflows/, which no longer exists; point it at the skill`);
    return errors;
}

/** Branch protection on GitHub against `ci.required_checks`. Needs an authenticated `gh`. */
export function checkRemote(ci) {
    const remote = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: ROOT_DIR, encoding: 'utf8' }).trim();
    const slugMatch = /github\.com[:/]([^/]+\/[^/.]+)(?:\.git)?$/.exec(remote);
    if (!slugMatch) return [`origin (${remote}) is not a GitHub repository`];

    const output = execFileSync(
        'gh',
        ['api', `repos/${slugMatch[1]}/branches/${ci.protected_branch}/protection/required_status_checks`, '--jq', '.contexts[]'],
        { cwd: ROOT_DIR, encoding: 'utf8' },
    );
    const actual = new Set(output.split('\n').map((line) => line.trim()).filter(Boolean));
    const expected = new Set(ci.required_checks ?? []);
    const errors = [];
    for (const check of expected) if (!actual.has(check)) errors.push(`branch protection on ${ci.protected_branch} does not require "${check}"`);
    for (const check of actual) if (!expected.has(check)) errors.push(`branch protection on ${ci.protected_branch} requires "${check}", which ci.required_checks does not list; a check no job produces blocks every merge`);
    return errors;
}

/** The text of every file the agents load, by repository-relative path. */
function loadedTexts(agents) {
    return Object.fromEntries(Object.keys(instructionFiles(agents)).map((file) => [file, read(file).replace(/\r\n/g, '\n')]));
}

/** Each loaded file's size after the include forms are expanded: the larger of the sizes any agent measures. */
function effectiveSizes(agents) {
    const sizes = instructionFiles(agents);
    for (const agent of agentSizeReport(agents, loadedTexts(agents))) {
        for (const row of agent.rows) sizes[row.file] = Math.max(sizes[row.file] ?? 0, row.bytes);
    }
    return sizes;
}

/** The files that carry instructions to an agent, with their lengths in characters. */
function instructionFiles(agents) {
    const names = new Set();
    for (const agent of agents ?? []) {
        for (const pattern of agent.loads ?? []) {
            const star = pattern.indexOf('*');
            if (star === -1) {
                if (exists(pattern)) names.add(pattern);
                continue;
            }
            const directory = pattern.slice(0, pattern.lastIndexOf('/'));
            if (!exists(directory)) continue;
            for (const entry of fs.readdirSync(path.join(ROOT_DIR, directory))) {
                const file = `${directory}/${entry}`;
                if (matchesLoad(pattern, file)) names.add(file);
            }
        }
    }
    return Object.fromEntries([...names].map((file) => [file, Buffer.byteLength(read(file), 'utf8')]));
}

const WORKFLOW_REFERENCE = /\.agents\/workflows\b/;
const SKIPPED_DIRECTORIES = new Set(['node_modules', '.git', '.indaba', 'specs', 'dist', '.stryker', 'coverage']);

/** Every text file outside specs, the changelog and node_modules, found by walking the tree: no git history is needed. */
function* walkFiles(directory = '') {
    for (const entry of fs.readdirSync(path.join(ROOT_DIR, directory), { withFileTypes: true })) {
        const relative = directory === '' ? entry.name : `${directory}/${entry.name}`;
        if (entry.isDirectory()) {
            if (!SKIPPED_DIRECTORIES.has(entry.name)) yield* walkFiles(relative);
        } else if (entry.isFile()) {
            yield relative;
        }
    }
}

/** Files that could point an agent at a procedure. */
function filesReferringToWorkflows() {
    const own = new Set(['scripts/check-workflow.mjs', 'scripts/check-workflow.test.mjs']);
    return [...walkFiles()].filter((file) => {
        if (own.has(file) || /(^|\/)CHANGELOG\.md$/.test(file)) return false;
        if (!/\.(md|mjs|ts|yml|yaml|json)$/.test(file)) return false;
        return WORKFLOW_REFERENCE.test(read(file));
    });
}

export function runChecks({ remote = false } = {}) {
    const workflow = readWorkflow();
    const readJson = (relative) => (exists(relative) ? JSON.parse(read(relative)) : null);
    const packagesDir = path.join(ROOT_DIR, 'packages');
    const manifests = {
        root: readJson('package.json') ?? {},
        packages: fs.existsSync(packagesDir)
            ? fs
                  .readdirSync(packagesDir, { withFileTypes: true })
                  .filter((entry) => entry.isDirectory() && exists(`packages/${entry.name}/package.json`))
                  .map((entry) => ({ file: `packages/${entry.name}/package.json`, json: readJson(`packages/${entry.name}/package.json`) }))
            : [],
    };
    const ciText = read(workflow.ci?.workflow ?? '.github/workflows/ci.yml');
    const hookText = read(workflow.quality_gates?.local_hook?.path ?? '.githooks/pre-commit');
    const commitMsgPath = workflow.quality_gates?.local_hook?.commit_msg_path ?? '.githooks/commit-msg';
    const skillsDir = path.join(ROOT_DIR, workflow.skills?.directory ?? '.agents/skills');
    const skillDirectories = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);

    const errors = [
        ...checkProject(workflow.project, manifests, readJson('tsconfig.base.json'), readJson('biome.json'), exists('vitest.config.ts') ? read('vitest.config.ts') : null),
        ...checkStructure(workflow, { skillDirectories }),
        ...checkGates(workflow.quality_gates?.pre_commit, hookText, ciText),
        ...checkCommitMsgGates(workflow.quality_gates?.commit_msg, exists(commitMsgPath) ? read(commitMsgPath) : null, ciText),
        ...checkEnforcement(workflow.enforcement, workflow.tracks),
        ...checkCi(workflow.ci, ciText, workflow.project),
        ...checkRules(workflow.architectural_rules),
        ...checkHarness(workflow.harness, {
            agentsMdBytes: Buffer.byteLength(read('AGENTS.md').replace(/\r\n/g, '\n'), 'utf8'),
            retiredFiles: ['.agents/rules/workflow_rules.md'].filter((file) => exists(file)),
        }),
        ...checkRuleFiles(
            new Map(
                fs
                    .readdirSync(path.join(ROOT_DIR, '.agents', 'rules'))
                    .filter((name) => name.endsWith('.md'))
                    .sort()
                    .map((name) => [name, read(`.agents/rules/${name}`)]),
            ),
            {
                rules: workflow.architectural_rules,
                max: workflow.harness?.topic_max_bytes,
                others: fs.readdirSync(path.join(ROOT_DIR, '.agents', 'rules')).filter((name) => !name.endsWith('.md')),
            },
        ),
        ...checkAgents(workflow.agents, effectiveSizes(workflow.agents)),
        ...checkNoWorkflowDirectory({ directoryExists: exists('.agents/workflows'), references: filesReferringToWorkflows() }),
    ];

    const specKit = workflow.spec_kit;
    const specsDir = path.join(ROOT_DIR, specKit.directory);
    for (const entry of fs.readdirSync(specsDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith('_')) continue;
        const directory = path.join(specsDir, entry.name);
        const files = fs.readdirSync(directory);
        const specText = files.includes('spec.md') ? fs.readFileSync(path.join(directory, 'spec.md'), 'utf8') : null;
        errors.push(...checkSpecDirectory(entry.name, files, specText, specKit));
        errors.push(...checkParity(entry.name, specText));
    }

    if (remote) errors.push(...checkRemote(workflow.ci));
    return errors;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const remote = process.argv.includes('--remote');
    let errors;
    try {
        errors = runChecks({ remote });
    } catch (error) {
        console.error(`check-workflow: ${error.message}`);
        process.exit(1);
    }

    if (errors.length > 0) {
        console.error('workflow.ai.yml claims something the repository does not do:');
        for (const error of errors) console.error(`  - ${error}`);
        process.exit(1);
    }
    console.log(`workflow.ai.yml matches the repository${remote ? ', including branch protection' : ''}`);
    for (const line of formatSizeReport(agentSizeReport(readWorkflow().agents, loadedTexts(readWorkflow().agents)))) console.log(line);
}
