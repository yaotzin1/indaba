import { describe, expect, it } from 'vitest';
import { main } from '../src/index.js';
import { captureIo, makeTempDir, writeWorkflow } from './support.js';

// specs/reply-check, AC-09.

const SOURCE = `version: "1.0"
name: reply
roles:
  verifier: { runner: claude-code }
steps:
  - id: verify
    role: verifier
    goal: reply with JSON
    guards: [{ type: reply_is_json, keys: [findings, rejected] }]
`;

describe('plan --explain with a reply guard', () => {
  it('shows the guard and the keys it requires', async () => {
    const dir = await makeTempDir();
    await writeWorkflow(dir, 'workflow.ai.yml', SOURCE);
    const captured = captureIo(dir);

    await main(['plan', 'workflow.ai.yml', '--explain'], captured.io);

    expect(captured.stdout()).toContain('reply_is_json keys findings, rejected (declared)');
  });
});
