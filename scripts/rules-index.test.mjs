import assert from 'node:assert/strict';
import test from 'node:test';
import { enforcerFiles, expandRuleBlocks, MAX_ENFORCERS, ruleBlockIds, ruleIndex, ruleIndexLine } from './lib/rules-index.mjs';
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

test('a rule with a topic names it on the index line, and not inside its own topic file', () => {
    const withTopic = { ...entry, binding: 'enforced', topic: 'security' };
    assert.equal(ruleIndexLine(withTopic), '- `a-rule` (enforced): It holds. Enforcer: `x/y.mjs`. Topic: security.');
    assert.equal(ruleIndexLine(withTopic, undefined, { topic: false }), '- `a-rule` (enforced): It holds. Enforcer: `x/y.mjs`.');
});

test('expandRuleBlocks writes the current line into each block and leaves the text around it alone', () => {
    const rules = [{ ...entry, topic: 'x' }];
    const text = 'before\n<!-- rule:a-rule -->\nstale\n<!-- /rule:a-rule -->\nafter\n<!-- rule:a-rule -->\n<!-- /rule:a-rule -->\n';
    const { text: out, unknown, unclosed } = expandRuleBlocks(text, rules);
    const block = '<!-- rule:a-rule -->\n- `a-rule` (both): It holds. Enforcer: `x/y.mjs`, review.\n<!-- /rule:a-rule -->';
    assert.equal(out, `before\n${block}\nafter\n${block}\n`);
    assert.deepEqual([unknown, unclosed], [[], 0]);
    assert.deepEqual(ruleBlockIds(text), ['a-rule', 'a-rule']);
    assert.equal(expandRuleBlocks(out, rules).text, out);
});

test('expandRuleBlocks reports an unknown id and an unclosed block, and rewrites neither', () => {
    const text = '<!-- rule:nope -->\nold\n<!-- /rule:nope -->\n<!-- rule:a-rule -->\nno end\n';
    const { text: out, unknown, unclosed } = expandRuleBlocks(text, [entry]);
    assert.equal(out, text);
    assert.deepEqual(unknown, ['nope']);
    assert.equal(unclosed, 1);
});
