import { describe, expect, it } from 'vitest';
import { agentNotice } from '../src/index.js';

/** specs/assistant-own-agent, AC-05: what is said before content goes to an agent that cannot be held back. */
describe('agentNotice', () => {
  it('speaks for every agent over ACP and names what is known about it', () => {
    expect(agentNotice({ runner: 'acp' })).toContain('may act without asking');
    expect(agentNotice({ runner: 'acp', agent: { preset: 'opencode' } })).toContain('OpenCode');
    expect(
      agentNotice({ runner: 'acp', agent: { command: ['C:\\\\tools\\\\Copilot.EXE', '--acp'] } }),
    ).toContain('GitHub Copilot CLI');
    expect(agentNotice({ runner: 'openclaw', agent: { command: ['/opt/openclaw', 'acp'] } })).toContain(
      'recommended are',
    );
  });

  it('says nothing about a runner Indaba holds back', () => {
    expect(agentNotice({ runner: 'claude-code' })).toBeUndefined();
    expect(agentNotice({ runner: 'antigravity', agent: {} })).toBeUndefined();
  });
});
