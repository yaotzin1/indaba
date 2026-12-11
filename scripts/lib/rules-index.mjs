/**
 * The index of architectural rules that AGENTS.md carries: one line per rule, with its id, its binding,
 * a one-line summary and what enforces it. The summary and the full text are in workflow.ai.yml, next
 * to each other, and nowhere else (specs/harness-epic). Pure, so a test needs no repository.
 */

/** Files an `enforced_by` names in backticks, in order, without repeats. */
export function enforcerFiles(enforcedBy) {
    const files = [];
    for (const [, file] of String(enforcedBy ?? '').matchAll(/`([\w./-]+\.[a-z]+)`/g)) {
        if (!files.includes(file)) files.push(file);
    }
    return files;
}

/**
 * At most this many enforcer files are named on a line; the rest are in workflow.ai.yml. Chosen on
 * 2026-12-11 with the summaries so the 20 rules fit `harness.agents_md_max_bytes`; not a documented figure.
 */
export const MAX_ENFORCERS = 1;

/**
 * `- `id` (binding): summary Enforcer: `a`, review. Topic: security.` The topic is the file in `.agents/rules/` that holds
 * the detail, which an agent that cannot load that folder reads on demand (specs/harness-epic C-05). Inside that file
 * itself it is left out (`topic: false`).
 */
export function ruleIndexLine(entry, escape = (text) => text, { topic = true } = {}) {
    const files = enforcerFiles(entry.enforced_by).slice(0, MAX_ENFORCERS);
    const by = [...files.map((file) => `\`${file}\``), ...(entry.binding === 'review' || entry.binding === 'both' ? ['review'] : [])];
    const enforcers = by.length > 0 ? by.join(', ') : 'none named';
    const where = topic && typeof entry.topic === 'string' && entry.topic !== '' ? ` Topic: ${entry.topic}.` : '';
    return `- \`${entry.id}\` (${entry.binding}): ${escape(String(entry.summary ?? '').trim())} Enforcer: ${enforcers}.${where}`;
}

export function ruleIndex(rules, escape) {
    return rules.map((entry) => ruleIndexLine(entry, escape));
}

/** A block a topic file holds in place of a sentence that restates a rule; the generator writes what is between the markers. */
const BLOCK = /<!-- rule:([^\s>]+) -->\n(?:[\s\S]*?\n)?<!-- \/rule:\1 -->/g;
const OPEN = /<!-- rule:([^\s>]+) -->/g;

/** The ids of the rule blocks in a text, in order. */
export function ruleBlockIds(text) {
    return [...String(text).matchAll(BLOCK)].map((match) => match[1]);
}

/**
 * Writes the current text of every `<!-- rule:<id> -->` block of `text`. `unknown` lists the ids no rule has, and
 * `unclosed` counts opening markers with no closing one; a block with the first problem is left as it was.
 */
export function expandRuleBlocks(text, rules, escape = (value) => value) {
    const byId = new Map(rules.map((entry) => [entry.id, entry]));
    const unknown = [];
    const expanded = String(text).replace(BLOCK, (whole, id) => {
        const entry = byId.get(id);
        if (entry === undefined) {
            unknown.push(id);
            return whole;
        }
        return `<!-- rule:${id} -->\n${ruleIndexLine(entry, escape, { topic: false })}\n<!-- /rule:${id} -->`;
    });
    const unclosed = [...String(text).matchAll(OPEN)].length - ruleBlockIds(text).length;
    return { text: expanded, unknown, unclosed };
}
