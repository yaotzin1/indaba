/**
 * The index of architectural rules that AGENTS.md carries: one line per rule, with its id, its binding
 * and what enforces it. The text of a rule is in workflow.ai.yml and nowhere else (specs/harness-epic).
 * Pure: the file check is passed in so a test needs no repository.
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
 * A first sentence shorter than this is a title, not the rule, so the next sentence is added. 60 and the
 * limit below are not documented figures: they were chosen on 2026-12-11 so that the index fits the 14,000
 * bytes of `harness.agents_md_max_bytes` (specs/harness-epic C-03) with the 20 rules of that day, which left
 * AGENTS.md at 13,908 bytes. They are a trade-off, recorded in specs/harness-epic/plan.md section 3.
 */
export const TITLE_MAX = 60;
/** A headline longer than this is cut at a word. */
export const HEADLINE_MAX = 150;

/** Cuts `text` to at most `max` characters at a word, never inside a backtick span, and marks the cut. */
export function cutAtWord(text, max) {
    if (text.length <= max) return text;
    let cut = text.slice(0, max - 3);
    const space = cut.lastIndexOf(' ');
    if (space > 0) cut = cut.slice(0, space);
    if ((cut.match(/`/g) ?? []).length % 2 === 1) cut = cut.slice(0, cut.lastIndexOf('`'));
    return `${cut.replace(/[\s,;:(]+$/, '')}...`;
}

/**
 * The first sentence of a rule, which is the rule, or the first two when the first is only a title
 * ("Retry-loop isolation."); the rest is why, and lives in workflow.ai.yml.
 */
export function headline(text) {
    const sentences = String(text).split(/(?<=\.)\s/);
    const first = sentences[0] ?? '';
    const joined = first.length < TITLE_MAX && sentences.length > 1 ? `${first} ${sentences[1]}` : first;
    return cutAtWord(joined, HEADLINE_MAX);
}

/** At most this many enforcer files are named on a line; the rest are in workflow.ai.yml. */
export const MAX_ENFORCERS = 1;

/** `- `id` (binding): headline Enforced by `a`, `b`; review.` */
export function ruleIndexLine(entry, escape = (text) => text) {
    const files = enforcerFiles(entry.enforced_by).slice(0, MAX_ENFORCERS);
    const by = [...files.map((file) => `\`${file}\``), ...(entry.binding === 'review' || entry.binding === 'both' ? ['review'] : [])];
    const enforcers = by.length > 0 ? by.join(', ') : 'no named file';
    return `- \`${entry.id}\` (${entry.binding}): ${escape(headline(entry.rule))} Enforced by ${enforcers}.`;
}

export function ruleIndex(rules, escape) {
    return rules.map((entry) => ruleIndexLine(entry, escape));
}
