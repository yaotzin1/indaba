import {
  PermissionLevel,
  type Runner,
  type RunRequest,
  RunResult,
  WorkflowValidationError,
} from '@indaba/core';
import { describe, expect, it } from 'vitest';
import {
  applyRunBounds,
  checkPermissions,
  DEFAULT_CONTEST_TIMEOUT_SECONDS,
  fullAccessSteps,
  McpPlanner,
  PROJECT_CONFIG_SECTIONS,
  parseProjectConfig,
  parseWorkflow,
  SystemTimer,
  WorkflowValidator,
  workflowJsonSchema,
} from '../src/index.js';

const BASE_WORKFLOW = `
version: "1.0"
name: "ownership-test"
roles:
  core:
    runner: "claude-code"
  plugin:
    runner: "claude-code"
steps:
  - id: "build"
    role: "plugin"
    goal: "Build a plugin."
`;

describe('owners workflow parsing and validation (AC-01, AC-02)', () => {
  it('parses workflows without owners identically to before', () => {
    const wf = parseWorkflow(BASE_WORKFLOW);
    expect(wf.owners).toBeUndefined();
    expect(new WorkflowValidator().warnings(wf)).toEqual([]);
  });

  it('parses valid owners and normalizes path separators', () => {
    const wf = parseWorkflow(`${BASE_WORKFLOW}
owners:
  core:
    - "src/core/**"
    - "src\\\\shared\\\\types.ts"
`);
    expect(wf.owners).toEqual({
      core: ['src/core/**', 'src/shared/types.ts'],
    });
  });

  it('rejects unknown role, empty list, unconfined paths, shell owner role, and duplicate literal paths', () => {
    expect(() =>
      parseWorkflow(`${BASE_WORKFLOW}
owners:
  ghost:
    - "src/core/**"
`),
    ).toThrow(WorkflowValidationError);

    expect(() =>
      parseWorkflow(`${BASE_WORKFLOW}
owners:
  core: []
`),
    ).toThrow(WorkflowValidationError);

    expect(() =>
      parseWorkflow(`${BASE_WORKFLOW}
owners:
  core:
    - "../outside/**"
`),
    ).toThrow(WorkflowValidationError);

    expect(() =>
      parseWorkflow(`
version: "1.0"
name: "shell-owner"
roles:
  sh:
    runner: "shell"
  plugin:
    runner: "claude-code"
owners:
  sh:
    - "src/core/**"
steps:
  - id: "build"
    role: "plugin"
    goal: "Build."
`),
    ).toThrow(WorkflowValidationError);

    let err: unknown;
    try {
      parseWorkflow(`${BASE_WORKFLOW}
owners:
  core:
    - "src/core/index.ts"
  plugin:
    - "./src/core/index.ts"
`);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(WorkflowValidationError);
    expect((err as WorkflowValidationError).problems.join('\n')).toContain('src/core/index.ts');
  });

  it('emits a warning rather than an error when two owners have overlapping globs', () => {
    const wf = parseWorkflow(`${BASE_WORKFLOW}
owners:
  core:
    - "src/core/**"
  plugin:
    - "src/core/plugins/**"
`);
    const warnings = new WorkflowValidator().warnings(wf);
    expect(
      warnings.some((w) => w.includes('core') && w.includes('plugin') && w.includes('overlapping')),
    ).toBe(true);
  });

  it('exposes owners in the workflow JSON schema', () => {
    const schema = workflowJsonSchema();
    const props = schema.properties as Record<string, unknown>;
    expect(props.owners).toBeDefined();
  });
});

describe('ProjectConfig ownership section and SystemTimer (AC-09)', () => {
  it('includes ownership in PROJECT_CONFIG_SECTIONS with default 900s contest timeout', () => {
    expect(PROJECT_CONFIG_SECTIONS).toContain('ownership');
    const empty = parseProjectConfig('');
    expect(empty.problems).toEqual([]);
    expect(empty.ownership.contestTimeoutSeconds).toBe(DEFAULT_CONTEST_TIMEOUT_SECONDS);
    expect(empty.ownership.contestTimeoutSeconds).toBe(900);

    const custom = parseProjectConfig('ownership:\n  contest_timeout_seconds: 120\n');
    expect(custom.problems).toEqual([]);
    expect(custom.ownership.contestTimeoutSeconds).toBe(120);

    const bad = parseProjectConfig('ownership:\n  contest_timeout_seconds: 0\n  extra: 1\n');
    expect(bad.ownership.contestTimeoutSeconds).toBe(900);
    expect(bad.problems).toEqual([
      'ownership.extra is not a key of ownership (allowed: contest_timeout_seconds)',
      'ownership.contest_timeout_seconds must be a whole number of at least 1',
    ]);
  });

  it('SystemTimer resolves after delay and clears cleanly on abort', async () => {
    const timer = new SystemTimer();
    const ac = new AbortController();
    const p = timer.after(60_000, ac.signal);
    ac.abort();
    await expect(p).resolves.toBeUndefined();

    const ac2 = new AbortController();
    await expect(timer.after(1, ac2.signal)).resolves.toBeUndefined();
  });
});

describe('owner-only role permission and MCP preflight checks (AC-15)', () => {
  const fakeRunner = (name: string): Runner => ({
    name,
    async run(_req: RunRequest): Promise<RunResult> {
      return new RunResult({ output: '', exitCode: 0, durationMs: 1 });
    },
  });

  it('checks permissions and MCP for an owner role that no step references', () => {
    const wf = parseWorkflow(`
version: "1.0"
name: "owner-only-preflight"
mcp_servers:
  docs:
    url: "https://example.invalid/mcp"
roles:
  core:
    runner: "fake-api"
    mcp: ["docs"]
    permissions:
      level: "full"
  plugin:
    runner: "fake-api"
owners:
  core:
    - "src/core/**"
steps:
  - id: "build"
    role: "plugin"
    goal: "Build a plugin."
`);
    const runners = {
      has: (n: string) => n === 'fake-api',
      get: (n: string) => fakeRunner(n),
    };
    const findings = checkPermissions(wf, runners);
    expect(findings.some((f) => f.stepId === 'owner:core' && f.code === 'full')).toBe(true);
    expect(fullAccessSteps(wf, runners)).toEqual([{ stepId: 'owner:core', runners: ['fake-api'] }]);

    const bounded = applyRunBounds(wf, [{ level: PermissionLevel.Read }], runners);
    expect(bounded.workflow.roles.core?.permissions?.level).toBe(PermissionLevel.Read);

    const mcpIssues = new McpPlanner(runners).preflight(wf);
    expect(mcpIssues.some((i) => i.stepId === 'owner:core' && i.isError)).toBe(true);
  });
});
