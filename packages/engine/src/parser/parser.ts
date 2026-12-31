import { readFile } from 'node:fs/promises';
import type {
  AgentSpec,
  BoardKind as BoardKindValue,
  ContextSpec,
  DecisionType as DecisionTypeValue,
  GuardDefinition,
  McpServerDefinition,
  OnFailure,
  RoleDefinition,
  StallPolicy,
  StepBoard,
  StepDefinition,
  StepPermissions,
  WorkflowDefinition,
  WriteFileSpec,
} from '@indaba/core';
import {
  AGENT_POSTABLE_KINDS,
  BoardKind,
  DecisionType,
  FailureAction,
  Isolation,
  isConsensusStep,
  isShellStep,
  itemReferences,
  MAX_CONTEXT_MAX_BYTES,
  MAX_REQUIREMENT_DESCRIPTION,
  MAX_REQUIREMENT_HOW,
  MAX_STALL_RETRIES,
  MAX_STALL_SECONDS,
  MAX_TIMEOUT_SECONDS,
  McpPolicy,
  MIN_CONTEXT_MAX_BYTES,
  MIN_STALL_SECONDS,
  PermissionLevel,
  PermissionMode,
  type Requirement,
  type ResolvedInputs,
  resolvePermissions,
  SHELL_RUNNER,
  templateErrors,
  WorkflowValidationError,
} from '@indaba/core';
import { parseAllDocuments } from 'yaml';
import { GuardRegistry } from '../guard/registry.js';
import { decodeWorkflow, YAML_OPTIONS } from './decode.js';
import { LineCounter, type Problem, place } from './diagnose.js';
import { ErrorBag } from './error-bag.js';
import { parseInputDeclarations } from './inputs.js';
import { Interpolator } from './interpolator.js';
import { isYamlMap, Node } from './node.js';
import { WorkflowValidator } from './validator.js';

const BOARD_KEYS = ['read', 'post', 'digest_chars'] as const;
const CONTEXT_KEYS = ['files', 'inline_artifacts', 'max_bytes'] as const;
const STALL_KEYS = ['after_seconds', 'retries'] as const;
const BOARD_READ_KEYS = ['steps', 'kinds'] as const;
const REQUIRES_KEYS = ['kind', 'name', 'description', 'how', 'critical'] as const;
const REQUIRES_KINDS: readonly Requirement['kind'][] = [
  'env',
  'file',
  'tool',
  'account',
  'decision',
  'asset',
];
/** The digest bounds of spec C-08: design choices, not measurements. */
const DEFAULT_DIGEST_CHARS = 4000;
const MIN_DIGEST_CHARS = 200;
const MAX_DIGEST_CHARS = 20000;

/** A relative path with no `..` segment (the confinement of an artifact path, applied at parse time). */
function isProjectRelative(path: string): boolean {
  if (path.startsWith('/') || path.startsWith('\\') || /^[A-Za-z]:/.test(path)) {
    return false;
  }
  return !path.split(/[\\/]/).includes('..');
}

/** Own, enumerable properties only: a key such as `__proto__` stays data. */
function record<T>(entries: readonly (readonly [string, T])[]): Record<string, T> {
  return Object.fromEntries(entries);
}

function lookup<T extends string>(values: Readonly<Record<string, T>>, name: string): T | undefined {
  return Object.values(values).find((value) => value === name);
}

/** Parses and validates a workflow file. Every problem found is reported at once. */
/** What a parse is given about the workflow's inputs (specs/workflow-inputs, AC-25). */
export interface ParseOptions {
  /** Resolved values: references expand as AC-10 says. */
  readonly inputs?: ResolvedInputs;
  /** Render every input reference as `<input: name>`; for `validate`, `plan` and lists. Ignored when `inputs` is given. */
  readonly placeholders?: boolean;
}

/**
 * AC-01: an agent step's effective block is the step's, else its role's, else `defaults`'s, whole. A shell step and a
 * debate step never receive a role's or `defaults`'s block (AC-03, AC-19).
 */
function resolveStepPermissions(
  step: StepDefinition,
  roles: Readonly<Record<string, RoleDefinition>>,
  defaults: StepPermissions | undefined,
): StepDefinition {
  const role = step.role !== undefined && Object.hasOwn(roles, step.role) ? roles[step.role] : undefined;
  if ((step.runner ?? role?.runner) === SHELL_RUNNER || isConsensusStep(step)) {
    return step;
  }
  const resolved = resolvePermissions({
    ...(step.permissions !== undefined ? { step: step.permissions } : {}),
    ...(role?.permissions !== undefined ? { role: role.permissions } : {}),
    ...(defaults !== undefined ? { defaults } : {}),
  });
  return resolved === undefined || resolved === step.permissions ? step : { ...step, permissions: resolved };
}

/** Top-level keys of a repository's development workflow, a different format that shares the file name. */
const DEVELOPMENT_WORKFLOW_KEYS = ['governance', 'tracks', 'stages', 'quality_gates'];

export class WorkflowParser {
  static readonly SUPPORTED_VERSION = '1.0';

  constructor(
    private readonly guards: GuardRegistry = GuardRegistry.withDefaults(),
    private readonly validator: WorkflowValidator = new WorkflowValidator(),
    /** When given, a runner name it does not know is a parse error instead of a failure at run time. */
    private readonly runners?: { has(name: string): boolean },
  ) {}

  async parseFile(path: string, options?: ParseOptions): Promise<WorkflowDefinition> {
    let contents: string;
    try {
      contents = await readFile(path, 'utf8');
    } catch {
      throw new WorkflowValidationError([`cannot read workflow file "${path}"`]);
    }
    return this.parse(contents, options);
  }

  parse(source: string, options?: ParseOptions): WorkflowDefinition {
    const data = decodeWorkflow(source);
    if (!isYamlMap(data)) {
      throw new WorkflowValidationError(['the document root must be a mapping']);
    }

    const errors = new ErrorBag();
    const plain = new Node(data, '$', errors);

    const artifacts = record(plain.stringMap('artifacts'));
    const declarations = parseInputDeclarations(plain, errors);
    const interpolator = new Interpolator(artifacts, {
      declarations,
      resolved: options?.inputs,
      placeholders: options?.placeholders,
    });
    const root = new Node(data, '$', errors, interpolator);

    const version = root.string('version') ?? '';
    if (version !== '' && version !== WorkflowParser.SUPPORTED_VERSION) {
      errors.add(`unsupported version "${version}" (expected "${WorkflowParser.SUPPORTED_VERSION}")`);
      if (DEVELOPMENT_WORKFLOW_KEYS.some((key) => data.has(key))) {
        errors.add(
          'this looks like a development workflow (stages, governance), not an Indaba workflow: see docs/workflow-format.md',
        );
      }
    }
    const name = root.string('name') ?? '';

    const roleEntries: [string, RoleDefinition][] = [];
    for (const [roleName, node] of root.nodeMap('roles')) {
      const chain = this.runnerChain(node, true, errors);
      if (chain !== undefined) {
        const model = node.string('model', false);
        const agent = this.parseAgent(node, errors);
        const rolePermissions = this.parsePermissions(node, errors);
        const roleContext = this.parseContext(node, errors, true);
        if (roleContext !== undefined && chain.runner === SHELL_RUNNER) {
          errors.add(
            `${node.path}.context is not allowed on a shell role: a shell step runs the commands its author wrote`,
          );
        }
        if (rolePermissions?.level !== undefined && chain.runner === SHELL_RUNNER) {
          errors.add(
            `${node.path}.permissions.level is not allowed on a shell role: a shell step runs the commands its author wrote`,
          );
        }
        roleEntries.push([
          roleName,
          {
            name: roleName,
            runner: chain.runner,
            ...(chain.fallbackRunners.length > 0 ? { fallbackRunners: chain.fallbackRunners } : {}),
            ...(agent !== undefined ? { agent } : {}),
            ...(model !== undefined ? { model } : {}),
            mcp: node.stringList('mcp'),
            ...(rolePermissions !== undefined ? { permissions: rolePermissions } : {}),
            ...(roleContext !== undefined ? { context: roleContext } : {}),
          },
        ]);
      }
    }

    const steps: StepDefinition[] = [];
    for (const node of root.nodeList('steps')) {
      const step = this.parseStep(node, errors);
      if (step !== undefined) {
        steps.push(step);
      }
    }

    const serverEntries: [string, McpServerDefinition][] = [];
    for (const [serverName, serverNode] of root.nodeMap('mcp_servers')) {
      const command = serverNode.string('command', false);
      const url = serverNode.string('url', false);
      serverEntries.push([
        serverName,
        {
          name: serverName,
          ...(command !== undefined ? { command } : {}),
          args: serverNode.stringList('args'),
          env: record(serverNode.stringMap('env')),
          ...(url !== undefined ? { url } : {}),
        },
      ]);
    }
    const defaults = root.map('defaults');
    const defaultMcpPolicy =
      defaults === undefined
        ? McpPolicy.Required
        : (this.parsePolicy(defaults, errors) ?? McpPolicy.Required);

    const defaultPermissions = defaults === undefined ? undefined : this.parsePermissions(defaults, errors);
    const parallelMessage = 'max_parallel must be a whole number of at least 1';
    const maxParallel = root.boundedInt('max_parallel', 1, Number.MAX_SAFE_INTEGER, parallelMessage);
    const waitsMessage = 'max_waits must be a whole number of at least 1';
    const maxWaits = root.boundedInt('max_waits', 1, Number.MAX_SAFE_INTEGER, waitsMessage);
    const requires = this.parseRequires(root, errors);
    const owners = this.parseOwners(root, errors);
    for (const step of steps) {
      for (const guard of step.guards) {
        if (guard.waiveFromInput !== undefined) {
          interpolator.referenced.add(guard.waiveFromInput);
        }
      }
    }
    const unusedInputs = Object.keys(declarations).filter((name) => !interpolator.referenced.has(name));
    const roles = record(roleEntries);
    for (const step of steps) {
      const role = step.role !== undefined && Object.hasOwn(roles, step.role) ? roles[step.role] : undefined;
      if (
        step.permissions?.level !== undefined &&
        step.runner === undefined &&
        role?.runner === SHELL_RUNNER
      ) {
        errors.add(
          `step "${step.id}".permissions.level is not allowed: its role "${role.name}" runs shell commands the author wrote`,
        );
      }
      this.checkFanOut(step, artifacts, errors);
      if (step.context !== undefined && step.runner === undefined && role?.runner === SHELL_RUNNER) {
        errors.add(
          `step "${step.id}".context is not allowed: its role "${role.name}" runs shell commands the author wrote`,
        );
      }
      if (step.touches !== undefined && (step.runner ?? role?.runner) !== SHELL_RUNNER) {
        errors.add(
          `step "${step.id}": touches is only for a shell step; an agent step declares its intent when it runs`,
        );
      }
    }

    const workflow: WorkflowDefinition = {
      version,
      name,
      artifacts,
      roles,
      steps: steps.map((step) => resolveStepPermissions(step, roles, defaultPermissions)),
      mcpServers: record(serverEntries),
      defaultMcpPolicy,
      ...(defaultPermissions !== undefined ? { defaultPermissions } : {}),
      ...(maxParallel !== undefined ? { maxParallel } : {}),
      ...(maxWaits !== undefined ? { maxWaits } : {}),
      ...(requires.length > 0 ? { requires } : {}),
      ...(Object.keys(declarations).length > 0 ? { inputs: declarations } : {}),
      ...(unusedInputs.length > 0 ? { unusedInputs } : {}),
      ...(owners !== undefined ? { owners } : {}),
    };

    const problems = errors.isEmpty()
      ? [...this.validator.validate(workflow), ...this.replyGuardProblems(workflow)]
      : errors.all();
    if (problems.length > 0) {
      throw new WorkflowValidationError(problems);
    }
    return workflow;
  }

  /**
   * The problems of a text, each placed in it (specs/workflow-editor, AC-05): the errors `parse` would throw, or, when
   * there are none, the warnings `indaba validate` prints. The sentences are those exactly; only the place is added.
   */
  diagnose(source: string): Problem[] {
    const lines = new LineCounter();
    const docs = Array.from(parseAllDocuments(source, { ...YAML_OPTIONS, lineCounter: lines }));
    const [doc, second] = docs;
    let workflow: WorkflowDefinition;
    try {
      workflow = this.parse(source, { placeholders: true });
    } catch (error) {
      if (!(error instanceof WorkflowValidationError)) {
        throw error;
      }
      if (doc === undefined) {
        return error.problems.map((message) => ({ path: '$', message, severity: 'error' }));
      }
      const syntax = doc.errors[0] ?? doc.warnings[0];
      return error.problems.map((message): Problem => {
        if (syntax !== undefined && message === `invalid YAML: ${syntax.message}`) {
          const at = syntax.linePos?.[0];
          return at === undefined
            ? { path: '$', message, severity: 'error' }
            : { path: '$', message, severity: 'error', line: at.line, column: at.col };
        }
        if (
          second !== undefined &&
          message.startsWith('invalid YAML: a workflow file holds exactly one document')
        ) {
          const { line, col } = lines.linePos(second.range[0]);
          return { path: '$', message, severity: 'error', line, column: col };
        }
        return place(doc, lines, message, 'error');
      });
    }
    // A text that parses has a first document.
    return doc === undefined
      ? []
      : this.validator.warnings(workflow).map((m) => place(doc, lines, m, 'warning'));
  }

  private parseOwners(root: Node, errors: ErrorBag): Readonly<Record<string, readonly string[]>> | undefined {
    const raw = root.rawValue('owners');
    if (raw === undefined) {
      return undefined;
    }
    const section = root.map('owners');
    if (section === undefined) {
      return undefined;
    }
    const entries: [string, readonly string[]][] = [];
    for (const role of section.unknownKeys([])) {
      const value = section.rawValue(role);
      if (value === undefined) {
        errors.add(`$.owners.${role}: owner "${role}" must declare a non-empty list of paths`);
        continue;
      }
      const beforeErrors = errors.all().length;
      const paths = section.stringList(role);
      if (paths.length === 0) {
        if (errors.all().length === beforeErrors) {
          errors.add(`$.owners.${role}: owner "${role}" must declare a non-empty list of paths`);
        }
        continue;
      }
      const cleaned: string[] = [];
      paths.forEach((rawPath, i) => {
        const trimmed = rawPath.trim();
        if (trimmed === '' || !isProjectRelative(trimmed)) {
          errors.add(
            `$.owners.${role}[${i}]: owner "${role}" path "${rawPath}" must stay inside the project`,
          );
          return;
        }
        cleaned.push(trimmed.replaceAll('\\', '/'));
      });
      entries.push([role, cleaned]);
    }
    return entries.length > 0 ? record(entries) : undefined;
  }

  /**
   * A guard that reads the reply stands only where one agent replies once (specs/reply-check, AC-08). The rule is here
   * because only the parser knows which guard types read it.
   */
  private replyGuardProblems(workflow: WorkflowDefinition): string[] {
    return workflow.steps.flatMap((step, index) =>
      step.guards.flatMap((guard, gIndex) => {
        if (!this.guards.readsReply(guard.type)) {
          return [];
        }
        const at = `steps[${index}] guards[${gIndex}] (${guard.type})`;
        const where = isShellStep(step)
          ? 'a shell step'
          : isConsensusStep(step)
            ? 'a debate step'
            : step.writeFile !== undefined
              ? 'a write_file step'
              : (step.board?.post.length ?? 0) > 0
                ? 'a step with board.post'
                : undefined;
        return [
          ...(where === undefined ? [] : [`${at} is not allowed on ${where}`]),
          ...(guard.paths.length === 0 ? [] : [`${at} takes no paths`]),
        ];
      }),
    );
  }

  private parseStep(node: Node, errors: ErrorBag): StepDefinition | undefined {
    const id = node.string('id');
    if (id === undefined) {
      return undefined;
    }

    const guards: GuardDefinition[] = [];
    for (const guardNode of node.nodeList('guards')) {
      const typeName = guardNode.string('type');
      const type = typeName !== undefined && this.guards.has(typeName) ? typeName : undefined;
      if (typeName !== undefined && type === undefined) {
        errors.add(`${guardNode.path}.type "${typeName}" is not a known guard`);
      }
      const paths = guardNode.stringList('paths', true);
      const waiveFromInput = guardNode.string('waive_from_input', false);
      // Read only for a guard that uses them: another guard ignores the key, as it ignores any unknown one.
      const keys =
        type !== undefined && this.guards.readsReply(type) && guardNode.has('keys')
          ? guardNode.stringList('keys')
          : undefined;
      if (keys?.includes('') === true) {
        errors.add(`${guardNode.path}.keys must not hold an empty string`);
      }
      if (type !== undefined) {
        guards.push({
          type,
          paths,
          ...(keys !== undefined ? { keys } : {}),
          ...(waiveFromInput !== undefined ? { waiveFromInput } : {}),
        });
      }
    }

    const isolationName = node.string('isolation', false);
    let isolation: Isolation = Isolation.None;
    if (isolationName !== undefined) {
      const found = lookup(Isolation, isolationName);
      if (found === undefined) {
        errors.add(`${node.path}.isolation "${isolationName}" is not supported`);
      } else {
        isolation = found;
      }
    }

    const consensusWith = node.stringList('consensus_with');
    const decisionName = node.string('decision_type', false);
    const decision: DecisionTypeValue | undefined =
      decisionName === undefined ? undefined : lookup(DecisionType, decisionName);
    if (decisionName !== undefined && decision === undefined) {
      errors.add(`${node.path}.decision_type "${decisionName}" is not supported`);
    }

    const arbiter = node.string('arbiter', false);
    if (arbiter !== undefined && !/^[A-Za-z0-9_-]+$/.test(arbiter)) {
      errors.add(`${node.path}.arbiter "${arbiter}" must be letters, digits, _ or -`);
    }

    const role = node.string('role', false);
    const chain = this.runnerChain(node, false, errors);
    const agent = this.parseAgent(node, errors);
    const permissions = this.parsePermissions(node, errors);
    if (permissions?.level !== undefined && chain?.runner === SHELL_RUNNER) {
      errors.add(
        `${node.path}.permissions.level is not allowed on a shell step: a shell step runs the commands its author wrote`,
      );
    }
    const onFailure = this.parseOnFailure(node.map('on_failure'), errors);
    const mcpPolicy = this.parsePolicy(node, errors);
    const board = this.parseBoard(node.map('board'), errors);
    const context = this.parseContext(node, errors, false);
    if (context !== undefined && chain?.runner === SHELL_RUNNER) {
      errors.add(
        `${node.path}.context is not allowed on a shell step: a shell step runs the commands its author wrote`,
      );
    }
    const timeoutMessage = `step "${id}": timeout_seconds must be a whole number from 1 to ${MAX_TIMEOUT_SECONDS}`;
    const timeoutSeconds = node.boundedInt('timeout_seconds', 1, MAX_TIMEOUT_SECONDS, timeoutMessage);
    const touches = node.has('touches') ? node.stringList('touches') : undefined;
    const forEach = node.string('for_each', false);
    const stall = this.parseStall(node, id, errors, {
      shell: chain?.runner === SHELL_RUNNER,
      agent: role !== undefined || (chain !== undefined && chain.runner !== SHELL_RUNNER),
      debate: decision !== undefined || consensusWith.length > 0,
      worktree: isolation === Isolation.GitWorktree,
    });

    const writeFile = this.parseWriteFile(node, errors);
    const goal = node.goalText('goal');
    return {
      ...(writeFile !== undefined ? { writeFile } : {}),
      id,
      ...(goal.inputs.length > 0 ? { goalInputs: goal.inputs } : {}),
      ...(role !== undefined ? { role } : {}),
      ...(chain !== undefined ? { runner: chain.runner } : {}),
      ...(chain !== undefined && chain.fallbackRunners.length > 0
        ? { fallbackRunners: chain.fallbackRunners }
        : {}),
      ...(agent !== undefined ? { agent } : {}),
      ...(permissions !== undefined ? { permissions } : {}),
      goal: goal.text ?? '',
      dependsOn: node.stringList('depends_on'),
      inputArtifacts: node.stringList('input_artifacts', 'paths'),
      outputs: node.stringList('outputs', 'paths'),
      commands: node.stringList('commands', 'commands'),
      guards,
      isolation,
      ...(onFailure !== undefined ? { onFailure } : {}),
      consensusWith,
      ...(decision !== undefined ? { decisionType: decision } : {}),
      ...(arbiter !== undefined ? { arbiter } : {}),
      mcp: node.stringList('mcp'),
      ...(mcpPolicy !== undefined ? { mcpPolicy } : {}),
      ...(board !== undefined ? { board } : {}),
      ...(context !== undefined ? { context } : {}),
      ...(timeoutSeconds !== undefined ? { timeoutSeconds } : {}),
      ...(stall !== undefined ? { stall } : {}),
      ...(touches !== undefined ? { touches } : {}),
      ...(forEach !== undefined ? { forEach } : {}),
    };
  }

  /** `write_file` (specs/single-file-write, AC-01): the packet, a plain path inside the step's directory. */
  private parseWriteFile(node: Node, errors: ErrorBag): WriteFileSpec | undefined {
    if (!node.has('write_file')) {
      return undefined;
    }
    const block = node.map('write_file');
    if (block === undefined) {
      errors.add(`${node.path}.write_file needs a packet`);
      return undefined;
    }
    for (const key of block.unknownKeys(['packet'])) {
      errors.add(`${block.path}.${key} is not a write_file key`);
    }
    const packet = block.string('packet', false) ?? '';
    if (
      packet === '' ||
      packet.startsWith('/') ||
      /^[A-Za-z]:/.test(packet) ||
      packet.split(/[\\/]/).includes('..')
    ) {
      errors.add(`${block.path}.packet must be a path inside the working directory`);
      return undefined;
    }
    return { packet };
  }

  /**
   * A template's rules that need no run (specs/step-fanout, AC-01, AC-03): `for_each` names a declared artifact and the
   * step waits for something that can write it, and a write scope or guard path takes no field but `item.id`.
   */
  private checkFanOut(
    step: StepDefinition,
    artifacts: Readonly<Record<string, string>>,
    errors: ErrorBag,
  ): void {
    if (step.forEach === undefined) {
      for (const reference of itemReferences(step)) {
        errors.add(
          `step "${step.id}": \${{ item.${reference.field} }} in ${reference.where} needs for_each on the step`,
        );
      }
      return;
    }
    if (!Object.hasOwn(artifacts, step.forEach)) {
      errors.add(`step "${step.id}": for_each "${step.forEach}" is not a declared artifact`);
    }
    if (step.dependsOn.length === 0) {
      errors.add(
        `step "${step.id}": for_each needs depends_on, because the list is written by an earlier step`,
      );
    }
    for (const message of templateErrors(step)) {
      errors.add(message);
    }
  }

  /**
   * `stall: { after_seconds, retries }` (specs/step-stalls, AC-04, AC-11, AC-13). The messages are the contract's; they carry
   * the step id and numbers, never anything from the file's text. Which runner can hold it is checked later, with the registry.
   */
  private parseStall(
    node: Node,
    id: string,
    errors: ErrorBag,
    where: {
      readonly shell: boolean;
      readonly agent: boolean;
      readonly debate: boolean;
      readonly worktree: boolean;
    },
  ): StallPolicy | undefined {
    const kind = node.kind('stall');
    if (kind === 'absent') {
      return undefined;
    }
    const block = kind === 'mapping' ? node.map('stall') : undefined;
    if (block === undefined || block.unknownKeys(STALL_KEYS).length > 0) {
      errors.add(`step "${id}": stall takes after_seconds and retries only`);
      return undefined;
    }
    const afterMessage = `step "${id}": stall.after_seconds must be a whole number from ${MIN_STALL_SECONDS} to ${MAX_STALL_SECONDS}`;
    if (block.kind('after_seconds') === 'absent') {
      errors.add(afterMessage);
    }
    const [least, most] = [MIN_STALL_SECONDS, MAX_STALL_SECONDS];
    const afterSeconds = block.boundedInt('after_seconds', least, most, afterMessage);
    const retriesMessage = `step "${id}": stall.retries must be a whole number from 0 to ${MAX_STALL_RETRIES}`;
    const retries = block.boundedInt('retries', 0, MAX_STALL_RETRIES, retriesMessage) ?? 0;

    if (where.shell || !where.agent) {
      errors.add(`step "${id}": stall needs an agent step`);
    } else if (where.debate) {
      errors.add(`step "${id}": stall is not supported on a debate step in this version`);
    } else if (retries > 0 && !where.worktree) {
      errors.add(`step "${id}": stall.retries above 0 needs isolation: git_worktree`);
    }
    return afterSeconds === undefined ? undefined : { afterSeconds, retries };
  }

  /** `runner` is a name or a list; the first is the primary, the rest are fallbacks. */
  private runnerChain(
    node: Node,
    required: boolean,
    errors: ErrorBag,
  ): { readonly runner: string; readonly fallbackRunners: readonly string[] } | undefined {
    const names = node.stringOrList('runner', required);
    const [runner, ...fallbackRunners] = names ?? [];
    if (runner === undefined) {
      return undefined;
    }
    if (this.runners !== undefined) {
      for (const name of [runner, ...fallbackRunners]) {
        if (!this.runners.has(name)) {
          errors.add(`${node.path}.runner "${name}" is not a known runner`);
        }
      }
    }
    return { runner, fallbackRunners };
  }

  /**
   * A preset name, or a mapping with a `preset` or a `command` list (`[program, ...arguments]`) and
   * optionally `auth`, the agent's own id for how to log in.
   */
  private parseAgent(node: Node, errors: ErrorBag): AgentSpec | undefined {
    const value = node.stringOrMap('agent');
    if (value === undefined) {
      return undefined;
    }
    if (value.text !== undefined) {
      return { preset: value.text };
    }
    const block = value.node;
    const preset = block?.string('preset', false);
    const command = block?.stringList('command') ?? [];
    const auth = block?.string('auth', false);
    if (preset === undefined && command.length === 0) {
      errors.add(`${node.path}.agent needs a preset name or a non-empty command list`);
      return undefined;
    }
    return {
      ...(command.length > 0 ? { command } : { preset: preset ?? '' }),
      ...(auth !== undefined ? { auth } : {}),
    };
  }

  /** Scope for a step's agent. A block with no `terminal` key denies the terminal. */
  private parsePermissions(node: Node, errors: ErrorBag): StepPermissions | undefined {
    const block = node.map('permissions');
    if (block === undefined) {
      return undefined;
    }
    const fs = block.map('fs');
    const terminalName = block.string('terminal', false) ?? PermissionMode.Deny;
    const terminal = lookup(PermissionMode, terminalName);
    if (terminal === undefined) {
      errors.add(`${block.path}.terminal "${terminalName}" must be "allow" or "deny"`);
    }
    const fsRead = fs?.stringList('read') ?? [];
    const fsWrite = fs?.stringList('write') ?? [];
    const level = this.parseLevel(block, errors);
    if (block.has('timeout_seconds')) {
      errors.add(
        `${block.path}.timeout_seconds is not supported: this version cannot ask a person about an agent's actions yet`,
      );
    }
    if (level === PermissionLevel.Edit && fsWrite.length === 0) {
      errors.add(`${block.path}.level "edit" needs the folders it may change: add fs.write`);
    }
    if (level === PermissionLevel.Read && (fsWrite.length > 0 || terminal === PermissionMode.Allow)) {
      errors.add(
        `${block.path}.level "read" may not write files or run commands: remove fs.write and terminal "allow"`,
      );
    }
    if (level === PermissionLevel.Full && (block.has('fs') || block.has('terminal'))) {
      errors.add(`${block.path}.level "full" has no limits to give: remove fs and terminal`);
    }
    return {
      ...(level !== undefined ? { level } : {}),
      fsRead,
      fsWrite,
      terminal: terminal ?? PermissionMode.Deny,
    };
  }

  private parseLevel(block: Node, errors: ErrorBag): PermissionLevel | undefined {
    const name = block.string('level', false);
    if (name === undefined) {
      return undefined;
    }
    if (name === 'ask') {
      errors.add(
        `${block.path}.level "ask" is not available yet: this version cannot ask a person about an agent's actions; use "read", "edit" or "full"`,
      );
      return undefined;
    }
    const level = lookup(PermissionLevel, name);
    if (level === undefined) {
      errors.add(`${block.path}.level "${name}" must be "read", "edit" or "full"`);
    }
    return level;
  }

  /** The `requires` list (specs/run-readiness, AC-07 and AC-09): what a run needs that Indaba cannot infer. */
  private parseRequires(root: Node, errors: ErrorBag): Requirement[] {
    const found: Requirement[] = [];
    for (const node of root.nodeList('requires')) {
      for (const key of node.unknownKeys(REQUIRES_KEYS)) {
        errors.add(`${node.path}.${key} is not a requires setting`);
      }
      const kindName = node.string('kind');
      const kind = REQUIRES_KINDS.find((candidate) => candidate === kindName);
      if (kindName !== undefined && kind === undefined) {
        errors.add(`${node.path}.kind must be one of ${REQUIRES_KINDS.join(', ')}`);
      }
      const name = node.string('name');
      const description = node.string('description');
      const how = node.string('how', false);
      const critical = node.bool('critical');
      if (description !== undefined && description.length > MAX_REQUIREMENT_DESCRIPTION) {
        errors.add(`${node.path}.description must be at most ${MAX_REQUIREMENT_DESCRIPTION} characters`);
      }
      if (how !== undefined && how.length > MAX_REQUIREMENT_HOW) {
        errors.add(`${node.path}.how must be at most ${MAX_REQUIREMENT_HOW} characters`);
      }
      if (kind === 'file' && name !== undefined && !isProjectRelative(name)) {
        errors.add(
          `${node.path}.name must be a path inside the project: no absolute path and no ".." segment`,
        );
      }
      if (kind !== undefined && name !== undefined && description !== undefined) {
        found.push({
          kind,
          name,
          description,
          ...(how !== undefined ? { how } : {}),
          ...(critical !== undefined ? { critical } : {}),
        });
      }
    }
    return found;
  }

  /**
   * The `context` mapping of a role or a step (specs/context-selection, AC-01): the keys, their types and the byte
   * bounds. Whether a file exists, is text or fits is a matter of the run, not of the file.
   */
  private parseContext(node: Node, errors: ErrorBag, role: boolean): ContextSpec | undefined {
    const context = node.map('context');
    if (context === undefined) {
      if (node.has('context')) {
        errors.add(`${node.path}.context must be a mapping; write context: {} to take the defaults`);
      }
      return undefined;
    }
    for (const key of context.unknownKeys(CONTEXT_KEYS)) {
      errors.add(`${context.path}.${key} is not a context setting`);
    }
    const before = errors.all().length;
    const listed = context.has('files') ? context.stringList('files', 'paths') : undefined;
    const files = listed?.map((entry) => entry.trim());
    if (files !== undefined && errors.all().length === before) {
      files.forEach((entry, i) => {
        const at = `${context.path}.files[${i}]`;
        const hash = entry.indexOf('#');
        const path = hash < 0 ? entry : entry.slice(0, hash);
        if (path === '' || !isProjectRelative(path)) {
          errors.add(`${at}: "${entry}" must be a project-relative file path`);
        } else if (hash >= 0 && entry.slice(hash + 1) === '') {
          errors.add(`${at}: "${entry}" has an empty #heading-slug`);
        } else if (role && /\$\{\{\s*item\./.test(entry)) {
          errors.add(`${at}: a role cannot use \${{ item.<field> }}; write it on the step that has for_each`);
        }
      });
    }
    const inlineArtifacts = context.bool('inline_artifacts');
    const tooBig = `${context.path}.max_bytes must be a whole number from ${MIN_CONTEXT_MAX_BYTES} to ${MAX_CONTEXT_MAX_BYTES}`;
    const maxBytes = context.boundedInt('max_bytes', MIN_CONTEXT_MAX_BYTES, MAX_CONTEXT_MAX_BYTES, tooBig);
    return {
      ...(files !== undefined ? { files } : {}),
      ...(inlineArtifacts !== undefined ? { inlineArtifacts } : {}),
      ...(maxBytes !== undefined ? { maxBytes } : {}),
    };
  }

  /** The `board` field (specs/run-blackboard): shape and kinds here, what needs other steps in the validator. */
  private parseBoard(node: Node | undefined, errors: ErrorBag): StepBoard | undefined {
    if (node === undefined) {
      return undefined;
    }
    for (const key of node.unknownKeys(BOARD_KEYS)) {
      errors.add(`${node.path}.${key} is not a board setting`);
    }
    const readErrors = errors.all().length;
    const readNode = node.map('read');
    if (readNode === undefined && node.has('read') && errors.all().length === readErrors) {
      errors.add(`${node.path}.read must be a mapping; write read: {} for the defaults`);
    }
    let read: StepBoard['read'];
    if (readNode !== undefined) {
      for (const key of readNode.unknownKeys(BOARD_READ_KEYS)) {
        errors.add(`${readNode.path}.${key} is not a board setting`);
      }
      const before = errors.all().length;
      const steps = readNode.stringList('steps');
      if (readNode.has('steps') && steps.length === 0 && errors.all().length === before) {
        errors.add(`${readNode.path}.steps must name at least one step`);
      }
      const kindsBefore = errors.all().length;
      const kinds = this.boardKinds(
        readNode,
        'kinds',
        readNode.stringList('kinds'),
        kindsBefore,
        undefined,
        errors,
      );
      read = {
        ...(steps.length > 0 ? { steps } : {}),
        ...(kinds !== undefined ? { kinds } : {}),
      };
    }
    const postBefore = errors.all().length;
    const post =
      this.boardKinds(node, 'post', node.stringList('post'), postBefore, AGENT_POSTABLE_KINDS, errors) ?? [];
    const digestChars = node.int('digest_chars', DEFAULT_DIGEST_CHARS);
    if (node.has('digest_chars') && (digestChars < MIN_DIGEST_CHARS || digestChars > MAX_DIGEST_CHARS)) {
      errors.add(`${node.path}.digest_chars must be from ${MIN_DIGEST_CHARS} to ${MAX_DIGEST_CHARS}`);
    }
    return { ...(read !== undefined ? { read } : {}), post, digestChars };
  }

  /** A list of board kinds; with `only`, a kind of the closed set that is not in it is refused by name. */
  private boardKinds(
    node: Node,
    key: string,
    names: readonly string[],
    before: number,
    only: readonly BoardKindValue[] | undefined,
    errors: ErrorBag,
  ): BoardKindValue[] | undefined {
    if (!node.has(key)) {
      return undefined;
    }
    if (names.length === 0 && only === undefined && errors.all().length === before) {
      errors.add(`${node.path}.${key} must name at least one kind`);
    }
    const kinds: BoardKindValue[] = [];
    names.forEach((name, i) => {
      const kind = lookup(BoardKind, name);
      if (kind === undefined) {
        errors.add(`${node.path}.${key}[${i}] "${name}" is not a kind`);
      } else if (only !== undefined && !only.includes(kind)) {
        errors.add(`${node.path}.${key}[${i}] "${name}" cannot be posted by a step`);
      } else {
        kinds.push(kind);
      }
    });
    return kinds;
  }

  private parsePolicy(node: Node, errors: ErrorBag): McpPolicy | undefined {
    const name = node.string('mcp_policy', false);
    if (name === undefined) {
      return undefined;
    }
    const policy = lookup(McpPolicy, name);
    if (policy === undefined) {
      errors.add(`${node.path}.mcp_policy "${name}" must be "required" or "optional"`);
    }
    return policy;
  }

  private parseOnFailure(node: Node | undefined, errors: ErrorBag): OnFailure | undefined {
    if (node === undefined) {
      return undefined;
    }
    const actionName = node.string('action');
    const action = actionName === undefined ? undefined : lookup(FailureAction, actionName);
    if (actionName !== undefined && action === undefined) {
      errors.add(`${node.path}.action "${actionName}" is not supported`);
    }
    if (action === undefined) {
      return undefined;
    }
    const target = node.string('target', false);
    return { action, ...(target !== undefined ? { target } : {}), maxRetries: node.int('max_retries', 0) };
  }
}

export function parseWorkflow(source: string, options?: ParseOptions): WorkflowDefinition {
  return new WorkflowParser().parse(source, options);
}
