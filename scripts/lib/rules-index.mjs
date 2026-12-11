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

/** `- `id` (binding): summary Enforcer: `a`, `b`, review.` */
export function ruleIndexLine(entry, escape = (text) => text) {
    const files = enforcerFiles(entry.enforced_by).slice(0, MAX_ENFORCERS);
    const by = [...files.map((file) => `\`${file}\``), ...(entry.binding === 'review' || entry.binding === 'both' ? ['review'] : [])];
    const enforcers = by.length > 0 ? by.join(', ') : 'none named';
    return `- \`${entry.id}\` (${entry.binding}): ${escape(String(entry.summary ?? '').trim())} Enforcer: ${enforcers}.`;
}

export function ruleIndex(rules, escape) {
    return rules.map((entry) => ruleIndexLine(entry, escape));
}
