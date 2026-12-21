import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { cleanAssistantDocs, SHIPPED, stageAssistantDocs } from './stage-assistant-docs.mjs';

function repo() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-assistant-'));
    for (const [from] of SHIPPED) {
        fs.mkdirSync(path.dirname(path.join(root, from)), { recursive: true });
        fs.writeFileSync(path.join(root, from), `text of ${from}`);
    }
    return root;
}

test('the three files are copied, and nothing else of docs/', () => {
    const root = repo();
    fs.writeFileSync(path.join(root, 'docs', 'other.md'), 'not shipped');
    const target = path.join(root, 'out');
    assert.equal(stageAssistantDocs(root, target), 3);
    assert.deepEqual(fs.readdirSync(target).sort(), ['review-debate.workflow.ai.yml', 'task-pipeline.workflow.ai.yml', 'workflow-format.md']);
    assert.equal(fs.readFileSync(path.join(target, 'workflow-format.md'), 'utf8'), 'text of docs/workflow-format.md');
});

test('a stale copy is replaced and --clean removes the folder', () => {
    const root = repo();
    const target = path.join(root, 'out');
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'stale.md'), 'old');
    stageAssistantDocs(root, target);
    assert.equal(fs.existsSync(path.join(target, 'stale.md')), false);
    cleanAssistantDocs(target);
    assert.equal(fs.existsSync(target), false);
});

test('a missing source is an error that names it', () => {
    const root = repo();
    fs.rmSync(path.join(root, 'examples', 'review-debate.workflow.ai.yml'));
    assert.throws(() => stageAssistantDocs(root, path.join(root, 'out')), /examples\/review-debate\.workflow\.ai\.yml is missing/);
});
