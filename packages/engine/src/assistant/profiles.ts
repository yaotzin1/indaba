/**
 * The per-user file of assistant profiles (specs/workflow-assistant, AC-03). A pure parse: the text goes in, profiles or
 * problems come out. A problem names the profile and the key and never repeats a value, so a secret that was pasted by
 * mistake is not echoed.
 */

import type { AgentSpec } from '@indaba/core';
import { isSeq, parseDocument } from 'yaml';

export interface AssistantProfile {
  readonly name: string;
  readonly kind: 'agent' | 'service';
  /** Resolved by name in the runner registry, plugins included (AC-21). */
  readonly runner: string;
  /** For the `acp` runner: which agent to start. */
  readonly agent?: AgentSpec;
  /** For a service. */
  readonly model?: string;
}

const KEYS: readonly string[] = ['name', 'kind', 'runner', 'agent', 'model'];
const AGENT_KEYS: readonly string[] = ['preset', 'command', 'auth'];
const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** A key that looks like it holds a credential: a service's key comes from the environment, never from this file. */
const SECRET_LIKE = /(secret|token|password|passwd|credential|api[_-]?key|apikey|^key$|bearer)/i;
export const MAX_PROFILES = 32;
export const MAX_PROFILES_BYTES = 64 * 1024;

type Result = { readonly profiles: readonly AssistantProfile[] } | { readonly problems: readonly string[] };

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function agentOf(value: unknown, where: string, problems: string[]): AgentSpec | undefined {
  if (typeof value === 'string' && value.trim() !== '') {
    return { preset: value };
  }
  if (!isRecord(value)) {
    problems.push(`${where}.agent must be a preset name or a mapping`);
    return undefined;
  }
  let ok = true;
  for (const key of Object.keys(value)) {
    if (!AGENT_KEYS.includes(key)) {
      problems.push(`${where}.agent has the key "${key}", which is not allowed`);
      ok = false;
    }
  }
  const { preset, command, auth } = value;
  if (preset !== undefined && (typeof preset !== 'string' || preset === '')) {
    problems.push(`${where}.agent.preset must be text`);
    ok = false;
  }
  if (
    command !== undefined &&
    (!Array.isArray(command) ||
      command.length === 0 ||
      !command.every((c) => typeof c === 'string' && c !== ''))
  ) {
    problems.push(`${where}.agent.command must be a list of text`);
    ok = false;
  }
  if (auth !== undefined && (typeof auth !== 'string' || auth === '')) {
    problems.push(`${where}.agent.auth must be text`);
    ok = false;
  }
  if (preset === undefined && command === undefined) {
    problems.push(`${where}.agent needs a preset or a command`);
    ok = false;
  }
  if (!ok) {
    return undefined;
  }
  return {
    ...(typeof preset === 'string' ? { preset } : {}),
    ...(Array.isArray(command) ? { command: command.map(String) } : {}),
    ...(typeof auth === 'string' ? { auth } : {}),
  };
}

function profileOf(value: unknown, index: number, problems: string[]): AssistantProfile | undefined {
  const where = `profiles[${index}]`;
  if (!isRecord(value)) {
    problems.push(`${where} must be a mapping`);
    return undefined;
  }
  const before = problems.length;
  for (const key of Object.keys(value)) {
    if (SECRET_LIKE.test(key)) {
      problems.push(
        `${where} has the key "${key}", which looks like a secret: keys come from the environment`,
      );
    } else if (!KEYS.includes(key)) {
      problems.push(`${where} has the key "${key}", which is not allowed`);
    }
  }
  const { name, kind, runner, agent, model } = value;
  if (typeof name !== 'string' || !NAME.test(name)) {
    problems.push(`${where}.name must be 1 to 64 letters, digits, "_" or "-"`);
  }
  if (kind !== 'agent' && kind !== 'service') {
    problems.push(`${where}.kind must be "agent" or "service"`);
  }
  if (typeof runner !== 'string' || runner === '') {
    problems.push(`${where}.runner must name a runner`);
  }
  if (model !== undefined && (typeof model !== 'string' || model === '')) {
    problems.push(`${where}.model must be text`);
  }
  if (kind === 'service' && model === undefined) {
    problems.push(`${where}.model is required for a service`);
  }
  if (kind === 'service' && agent !== undefined) {
    problems.push(`${where}.agent applies to an agent, not a service`);
  }
  const spec = agent === undefined || kind === 'service' ? undefined : agentOf(agent, where, problems);
  if (problems.length > before || typeof name !== 'string' || typeof runner !== 'string') {
    return undefined;
  }
  return {
    name,
    kind: kind === 'agent' ? 'agent' : 'service',
    runner,
    ...(spec === undefined ? {} : { agent: spec }),
    ...(typeof model === 'string' ? { model } : {}),
  };
}

/** An empty text, or one with no `profiles`, is no profiles: the assistant is off (AC-01). */
export function parseAssistantProfiles(text: string): Result {
  if (Buffer.byteLength(text, 'utf8') > MAX_PROFILES_BYTES) {
    return { problems: ['the profiles file is too large'] };
  }
  const document = parseDocument(text, {
    schema: 'core',
    uniqueKeys: true,
    strict: true,
    logLevel: 'silent',
  });
  if (document.errors.length > 0) {
    return { problems: ['the profiles file is not valid YAML'] };
  }
  let root: unknown;
  try {
    root = document.toJS({ maxAliasCount: 0 });
  } catch {
    // An alias parses and only fails here.
    return { problems: ['the profiles file must not use YAML aliases'] };
  }
  if (root === null || root === undefined) {
    return { profiles: [] };
  }
  if (!isRecord(root)) {
    return { problems: ['the profiles file must be a mapping with a "profiles" list'] };
  }
  const problems: string[] = [];
  for (const key of Object.keys(root)) {
    if (key !== 'profiles') {
      problems.push(
        SECRET_LIKE.test(key)
          ? `the key "${key}" looks like a secret: keys come from the environment`
          : `the key "${key}" is not allowed at the top`,
      );
    }
  }
  const list = root['profiles'];
  if (list === undefined || list === null) {
    return problems.length > 0 ? { problems } : { profiles: [] };
  }
  if (!Array.isArray(list)) {
    return { problems: [...problems, 'profiles must be a list'] };
  }
  if (list.length > MAX_PROFILES) {
    return { problems: [...problems, `there are more than ${MAX_PROFILES} profiles`] };
  }
  const profiles: AssistantProfile[] = [];
  for (const [index, item] of list.entries()) {
    const profile = profileOf(item, index, problems);
    if (profile !== undefined) {
      if (profiles.some((p) => p.name === profile.name)) {
        problems.push(`profiles[${index}].name repeats an earlier profile`);
      } else {
        profiles.push(profile);
      }
    }
  }
  return problems.length > 0 ? { problems } : { profiles };
}

export type AddedProfiles =
  | { readonly text: string; readonly added: readonly string[] }
  | { readonly problems: readonly string[] };

/**
 * The profiles file with `profiles` added (specs/assistant-model-picker, AC-09). What the file holds, comments included,
 * is kept; a profile whose name, or runner and model, is already there is left out; a file with problems is not changed.
 */
const OWN_AGENT =
  'This agent may act without asking: Indaba can only refuse actions the agent asks permission for';
const NOTES: Readonly<Record<string, string>> = {
  copilot:
    'GitHub Copilot CLI: in one test it read a file outside the project folder; its cost is not reported to Indaba, and each request counts against your Copilot plan; GitHub calls its ACP support a public preview',
  opencode:
    'OpenCode: not tried with the assistant; its documentation says most actions are allowed by default',
};
const RECOMMENDED =
  'Using it is possible; recommended are a model service (no tools), Claude Code (tools switched off) or Antigravity (it can still search the web)';

/**
 * What a person should know before content goes to an agent that Indaba cannot hold back (specs/assistant-own-agent,
 * AC-05): every agent over the Agent Client Protocol, with a note for those known to need one. `undefined` for the
 * others. It reports, and changes nothing about the call.
 */
export function agentNotice(profile: Pick<AssistantProfile, 'runner' | 'agent'>): string | undefined {
  const command = profile.agent?.command;
  if (profile.runner !== 'acp' && profile.runner !== 'openclaw') {
    return undefined;
  }
  const program = command?.[0]
    ?.split(/[\\/]/)
    .pop()
    ?.replace(/\.exe$/i, '')
    .toLowerCase();
  const note = NOTES[program ?? profile.agent?.preset ?? ''];
  return [OWN_AGENT, ...(note === undefined ? [] : [note]), RECOMMENDED].join('. ');
}

export function addProfiles(text: string | undefined, profiles: readonly AssistantProfile[]): AddedProfiles {
  const current = parseAssistantProfiles(text ?? '');
  if ('problems' in current) {
    return { problems: current.problems };
  }
  const taken = new Set(current.profiles.map((held) => held.name));
  const agentOf = (p: AssistantProfile): string => JSON.stringify([p.agent?.preset, p.agent?.command]);
  const same = (a: AssistantProfile, b: AssistantProfile): boolean =>
    a.runner === b.runner && a.model === b.model && agentOf(a) === agentOf(b);
  const fresh: AssistantProfile[] = [];
  for (const wanted of profiles) {
    if ([...current.profiles, ...fresh].some((held) => same(held, wanted))) {
      continue;
    }
    // The same service with another model is another profile, under a name of its own.
    let name = wanted.name;
    for (let n = 2; taken.has(name); n += 1) {
      name = `${wanted.name.slice(0, 60)}-${n}`;
    }
    taken.add(name);
    fresh.push({ ...wanted, name });
  }
  if (fresh.length === 0) {
    return { text: text ?? '', added: [] };
  }
  const document = parseDocument(text ?? '', { schema: 'core' });
  const entries = fresh.map(({ name, kind, runner, model, agent }) => ({
    name,
    kind,
    runner,
    ...(model === undefined ? {} : { model }),
    ...(agent === undefined ? {} : { agent }),
  }));
  if (isSeq(document.get('profiles'))) {
    for (const entry of entries) {
      document.addIn(['profiles'], document.createNode(entry));
    }
  } else {
    document.set('profiles', document.createNode(entries));
  }
  const next = document.toString();
  // The result is read back, so that nothing is written which the assistant would then refuse.
  const check = parseAssistantProfiles(next);
  return 'problems' in check
    ? { problems: check.problems }
    : { text: next, added: fresh.map((profile) => profile.name) };
}
