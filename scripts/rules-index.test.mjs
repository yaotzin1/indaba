import assert from 'node:assert/strict';
import test from 'node:test';
import { enforcerFiles, MAX_ENFORCERS, ruleIndex, ruleIndexLine } from './lib/rules-index.mjs';
import { readWorkflow } from './lib/workflow-yaml.mjs';

const entry = { id: 'a-rule', binding: 'both', summary: 'It holds.', rule: 'It holds. Because of a long reason.', enforced_by: '`x/y.mjs`, `z.test.ts`, `w.mjs` and review' };

test('enforcerFiles lists the backticked files in order, without repeats', () => {
    assert.deepEqual(enforcerFiles('`a/b.mjs` (x), `c.ts` and `a/b.mjs`; review (.agents/rules/review.md)'), ['a/b.mjs', 'c.ts']);
    assert.deepEqual(enforcerFiles('review only'), []);
    assert.deepEqual(enforcerFiles(undefined), []);
});

test('a line carries the id, the binding, the summary and the enforcers, not the rule text', () => {
    assert.equal(MAX_ENFORCERS, 1);
    assert.equal(ruleIndexLine(entry), '- `a-rule` (both): It holds. Enforcer: `x/y.mjs`, review.');
    assert.equal(ruleIndexLine({ ...entry, binding: 'enforced' }), '- `a-rule` (enforced): It holds. Enforcer: `x/y.mjs`.');
    assert.equal(ruleIndexLine({ ...entry, binding: 'review', enforced_by: 'review (x)' }), '- `a-rule` (review): It holds. Enforcer: review.');
});

test('the escape function is applied to the summary only', () => {
    const line = ruleIndexLine({ ...entry, id: 'r', binding: 'review', summary: 'A <b> rule.', enforced_by: 'review' }, (text) => text.replace(/</g, '&lt;'));
    assert.equal(line, '- `r` (review): A &lt;b> rule. Enforcer: review.');
});

test('an enforced rule with no named file says so instead of leaving a gap', () => {
    assert.equal(ruleIndexLine({ ...entry, binding: 'enforced', enforced_by: 'pnpm qa' }), '- `a-rule` (enforced): It holds. Enforcer: none named.');
});

test('every rule of workflow.ai.yml gets one line with its id and its summary (AC-06)', () => {
    const rules = readWorkflow().architectural_rules;
    const lines = ruleIndex(rules);
    assert.equal(lines.length, rules.length);
    for (const [index, rule] of rules.entries()) {
        assert.ok(lines[index].startsWith(`- \`${rule.id}\` (${rule.binding}): ${rule.summary} Enforcer: `), rule.id);
        assert.equal((lines[index].match(/`/g) ?? []).length % 2, 0, lines[index]);
    }
});
