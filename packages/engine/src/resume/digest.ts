import { createHash } from 'node:crypto';
import type { McpServerDefinition, StepDefinition, WorkflowDefinition } from '@indaba/core';

export function sha256(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** JSON with the keys of every object sorted and no whitespace; a member that is undefined is left out. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item ?? null)).join(',')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const members = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`);
    return `{${members.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** The parsed step with the role it takes its settings from and the defaults that apply to it. */
export function stepDigest(step: StepDefinition, workflow: WorkflowDefinition): string {
  const names = [step.role, ...step.consensusWith].filter((name): name is string => name !== undefined);
  const roles = Object.fromEntries(
    names.flatMap((name) => (Object.hasOwn(workflow.roles, name) ? [[name, workflow.roles[name]]] : [])),
  );
  return sha256(
    canonicalJson({
      step,
      roles,
      permissions: step.permissions === undefined ? workflow.defaultPermissions : undefined,
      mcpPolicy: step.mcpPolicy ?? workflow.defaultMcpPolicy,
    }),
  );
}

/** A server without the values of its environment: they may be secrets, and only the names say what it is given. */
function withoutValues(server: McpServerDefinition): unknown {
  return { ...server, env: Object.keys(server.env).sort() };
}

/** Everything in the workflow that is not a step. */
export function headerDigest(workflow: WorkflowDefinition): string {
  return sha256(
    canonicalJson({
      name: workflow.name,
      artifacts: workflow.artifacts,
      inputs: workflow.inputs,
      owners: workflow.owners,
      maxParallel: workflow.maxParallel,
      maxWaits: workflow.maxWaits,
      mcpServers: Object.fromEntries(
        Object.entries(workflow.mcpServers).map(([name, server]) => [name, withoutValues(server)]),
      ),
      defaultMcpPolicy: workflow.defaultMcpPolicy,
      defaultPermissions: workflow.defaultPermissions,
      roles: workflow.roles,
    }),
  );
}
