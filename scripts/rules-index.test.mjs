import assert from 'node:assert/strict';
import test from 'node:test';
import { enforcerFiles, HEADLINE_MAX, headline, MAX_ENFORCERS, ruleIndex, ruleIndexLine } from './lib/rules-index.mjs';
import { readWorkflow } from './lib/workflow-yaml.mjs';

test('enforcerFiles lists the backticked files in order, without repeats', () => {
    assert.deepEqual(enforcerFiles('`a/b.mjs` (x), `c.ts` and `a/b.mjs`; review (.agents/rules/review.md)'), ['a/b.mjs', 'c.ts']);
    assert.deepEqual(enforcerFiles('review only'), []);
    assert.deepEqual(enforcerFiles(undefined), []);
});

test('headline is the first sentence, two when the first is only a title, and a long one is cut', () => {
    const long = `${'word '.repeat(20)}ends here.`;
    assert.equal(headline(`${long} Two.`), long);
    assert.equal(headline('Short title. The rule itself. Why.'), 'Short title. The rule itself.');
    assert.equal(headline('Only one.'), 'Only one.');
    assert.equal(headline(`${'x'.repeat(300)}.`).length, HEADLINE_MAX);
    assert.ok(headline(`${'x'.repeat(300)}.`).endsWith('...'));
});

test('a line carries the id, the binding, the headline and the enforcers', () => {
    const entry = { id: 'a-rule', binding: 'both', rule: 'It holds, and this sentence is long enough to be the rule on its own, not a title. Because.', enforced_by: '`x/y.mjs`, `z.test.ts`, `w.mjs` and review' };
    assert.equal(ruleIndexLine(entry), '- `a-rule` (both): It holds, and this sentence is long enough to be the rule on its own, not a title. Enforced by `x/y.mjs`, review.');
    assert.equal(MAX_ENFORCERS, 1);
    assert.equal(ruleIndexLine({ ...entry, binding: 'enforced' }), '- `a-rule` (enforced): It holds, and this sentence is long enough to be the rule on its own, not a title. Enforced by `x/y.mjs`.');
    assert.equal(ruleIndexLine({ ...entry, binding: 'review', enforced_by: 'review (x)' }), '- `a-rule` (review): It holds, and this sentence is long enough to be the rule on its own, not a title. Enforced by review.');
});

test('the escape function is applied to the headline only', () => {
    const line = ruleIndexLine({ id: 'r', binding: 'review', rule: 'A <b> rule.', enforced_by: 'review' }, (text) => text.replace(/</g, '&lt;'));
    assert.equal(line, '- `r` (review): A &lt;b> rule. Enforced by review.');
});

test('every rule of workflow.ai.yml gets one line with its id (AC-06)', () => {
    const rules = readWorkflow().architectural_rules;
    const lines = ruleIndex(rules);
    assert.equal(lines.length, rules.length);
    for (const [index, rule] of rules.entries()) assert.ok(lines[index].startsWith(`- \`${rule.id}\` (${rule.binding}): `), rule.id);
    assert.ok(lines.every((line) => line.includes(' Enforced by ')));
});
