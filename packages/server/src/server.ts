import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { basename, join } from 'node:path';
import {
  type ApiError,
  type ContractResponse,
  DEFAULT_WORK_SETTINGS,
  type DiscussionResponse,
  type InputProblemView,
  LOGGING_SETTINGS,
  type Logger,
  type LoggingSettings,
  type LoggingSettingsCheckResponse,
  type LoggingSettingsResponse,
  MAX_WORK_SETTINGS_BYTES,
  noopLogger,
  parseWorkSettings,
  type ResumeOffer,
  type ResumeRefusal,
  type RunListResponse,
  type RunResponse,
  resolveLoggingSettings,
  SINK_DEFAULTS,
  type SinkSettings,
  type SinkTestResponse,
  type StartRunRequest,
  type StopRunResponse,
  type WorkflowEditRefused,
  type WorkflowNotEditable,
  type WorkGraphResponse,
  type WorkGraphSummary,
  type WorkSettings,
  type WorkSettingsResponse,
  type WorkSettingsState,
} from '@indaba/core';
import { DISCUSSION_DIRECTORY, DiscussionStore, isRunId, sanitize } from '@indaba/engine';
import {
  ASSISTANT_SESSION_ID,
  type AssistantControl,
  AssistantControlError,
  acceptRequestOf,
  answerRequestOf,
  contextRequestOf,
  MAX_ASSISTANT_BODY_BYTES,
  messageRequestOf,
  type Parsed,
  startRequestOf,
} from './assistant.js';
import { bearerOf, hostAllowed, originAllowed, SECURITY_HEADERS, tokenMatches } from './checks.js';
import {
  parseAddRoot,
  parseAnnotate,
  parseCopy,
  parseResolveRoot,
  REGISTRY_ID,
  type RegistryControl,
  RegistryControlError,
  registryRefusal,
} from './registry-control.js';
import { MAX_CONCURRENT_RUNS, type RunControl, RunControlError } from './run-control.js';
import { RunSource, stepOf } from './runs.js';
import { defaultSleep, type Sleep, streamRun, streamServer } from './sse.js';
import { readStatic } from './static.js';
import { editsOf, type WorkflowEditor, WorkflowEditorError } from './workflow-editor.js';
import {
  MAX_SOURCE_BODY_BYTES,
  MAX_SOURCE_BYTES,
  type WorkflowStore,
  WorkflowStoreError,
} from './workflow-store.js';

/** The contract between the page and the server; the major is what the page checks. */
export const CONTRACT_VERSION = '1.14.0';

const API = '/api/v1';
const SETTINGS_PATH = `${API}/settings/logging`;
const SINK_TEST_PATH = `${SETTINGS_PATH}/test`;
const SETTINGS_CHECK_PATH = `${SETTINGS_PATH}/check`;
const RUNS_PATH = `${API}/runs`;
const GRAPH_SETTINGS_PATH = `${API}/graph/settings`;
/** The registry's screens (specs/web-app-registry): the list, and the actions below it. */
const REGISTRY_PATH = `${API}/registry`;
/** `/api/v1/runs/{id}/stop`; the id is checked for shape when the request is handled, not here. */
const STOP_PATH = /^\/api\/v1\/runs\/[^/]+\/stop$/;
/** `/api/v1/runs/{id}/resume`; the id is checked for shape when the request is handled, as for a stop. */
const RESUME_PATH = /^\/api\/v1\/runs\/[^/]+\/resume$/;
/** A step id as the parser accepts one; nothing else is handed to the run control. */
const STEP_NAME = /^[A-Za-z0-9_-]{1,256}$/;

/** The longest workflow id a request may name. A scan's id is far shorter; this bounds what is compared. */
const MAX_WORKFLOW_ID = 256;
/** A content hash as the server hands it out: SHA-256, lowercase hexadecimal. */
const CONTENT_HASH = /^[0-9a-f]{64}$/;
/** `/api/v1/workflows/{id}/source`, and the check of a draft. */
const SOURCE_PATH = /^\/api\/v1\/workflows\/[^/]+\/source$/;
const CHECK_PATH = `${API}/workflows/check`;
const NEW_PATH = `${API}/workflows/new`;
/** The edit of a draft by the form, and what the form is built from (specs/web-app-editing-forms). */
const EDIT_PATH = `${API}/workflows/edit`;
const ASSISTANT_PATH = `${API}/assistant`;

/** The methods of the assistant resources, by address (AC-19). */
function assistantMethods(path: string): readonly string[] {
  const rest = path.slice(ASSISTANT_PATH.length + 1).split('/');
  if (rest.length === 1 && (rest[0] === 'profiles' || rest[0] === 'pack')) {
    return ['GET'];
  }
  if (rest.length === 1 && rest[0] === 'sessions') {
    return ['POST'];
  }
  if (rest.length === 2 && rest[0] === 'sessions') {
    return ['DELETE'];
  }
  if (rest.length === 3 && rest[0] === 'sessions') {
    return rest[2] === 'context' ? ['PUT'] : ['POST'];
  }
  return ['GET'];
}
/** A workflow id as the registry (16) or step 2's scan (32) hands it out; anything else is not looked up. */
const WORKFLOW_ID = /^[0-9a-f]{16}(?:[0-9a-f]{16})?$/;
/** A start id as the run control hands it out; anything else is not looked up. */
const START_ID = /^[A-Za-z0-9_-]{1,64}$/;

function described(state: LoggingSettingsState): LoggingSettingsResponse {
  return { ...state, descriptions: LOGGING_SETTINGS, sinkDefaults: SINK_DEFAULTS };
}

/**
 * The largest body the server reads, for the resources that write. The logging section of a project is a few hundred
 * bytes; this keeps a hostile body from filling memory. A starting value, not a measurement.
 */
export const MAX_BODY_BYTES = 64 * 1024;
/** A start carries the values of the inputs: up to 30000 characters of them, which JSON may escape to six bytes each. */
const MAX_START_BODY_BYTES = 256 * 1024;
/**
 * How many names and lines a start may carry before it is not read at all. Far above what one command takes, so that the
 * command line can answer a long list with a sentence for its field.
 */
const MAX_INPUT_NAMES = 200;
const MAX_INPUT_LINES = 5000;
const INPUT_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

/**
 * What the server may do with the logging settings of the project it was started in (specs/logging, AC-20, AC-21):
 * the command line supplies it, with the file, the environment and the sinks that are its own. Without it the server
 * only reads, as in delivery step 1, and the settings answer 404.
 */
/** What the backend knows of the project; the server adds the description of the settings from `@indaba/core`. */
export type LoggingSettingsState = Omit<LoggingSettingsResponse, 'descriptions' | 'sinkDefaults'>;

export interface LoggingSettingsBackend {
  read(): Promise<LoggingSettingsState>;
  /** Writes `indaba.config` through the same writer as `indaba settings`; rejects when it cannot. */
  save(settings: LoggingSettings): Promise<LoggingSettingsState>;
  /** Sends one test record through a sink built from these settings. */
  test(sink: SinkSettings): Promise<SinkTestResponse>;
}
const DEFAULT_POLL_MS = 1000;
const DEFAULT_COALESCE_MS = 50;

/** A span of time in seconds since the epoch, both ends included; an absent end is open. */
export interface WorkPeriod {
  readonly since?: number;
  readonly until?: number;
}

/** A `YYYY-MM-DD` day in UTC as seconds since the epoch, or undefined when the text is not a real day. */
function daySeconds(text: string): number | undefined {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : Number.NaN;
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== text ? undefined : time / 1000;
}

/** The `since` and `until` days of a request; `invalid` when one is not a day or they are in the wrong order. */
function periodOf(url: string): WorkPeriod | 'invalid' {
  const query = new URL(url, 'http://localhost').searchParams;
  const period: { since?: number; until?: number } = {};
  for (const name of ['since', 'until'] as const) {
    const text = query.get(name);
    if (text === null) {
      continue;
    }
    const seconds = daySeconds(text);
    if (seconds === undefined) {
      return 'invalid';
    }
    period[name] = name === 'since' ? seconds : seconds + 86_399;
  }
  const { since, until } = period;
  return since !== undefined && until !== undefined && since > until ? 'invalid' : period;
}

/** What the command line reads from a served folder for the work graph (specs/work-graph-web). */
export type WorkGraphProvider = (
  root: string,
  settings: WorkSettings,
  /** Only the commits of this span; an empty one is the whole history. */
  period?: WorkPeriod,
) => Promise<{ readonly state: 'ok' | 'not_git_repository'; readonly graph?: WorkGraphSummary }>;

/** The saved grouping of a served folder. The command line supplies it, so the server writes no file itself. */
export interface WorkSettingsBackend {
  read(
    root: string,
  ): Promise<{ readonly settings: WorkSettings; readonly state: 'none' | 'saved' | 'unreadable' }>;
  write(root: string, settings: WorkSettings): Promise<'saved' | 'unsaved' | 'not_git_repository'>;
}

export interface ServerOptions {
  /**
   * The work graph of a served folder. The command line supplies it, so the server starts no process; without it the
   * graph resource answers 404.
   */
  readonly graph?: WorkGraphProvider;
  /**
   * Reading and saving how the work graph is grouped (specs/work-graph-feature-rules), through
   * `PUT /api/v1/graph/settings`. Without it the graph is built with the defaults and nothing can be saved.
   */
  readonly graphSettings?: WorkSettingsBackend;
  /** Project roots whose `.indaba/traces` the server reads. */
  readonly roots: readonly string[];
  /** Folders to look in for the kept messages of debates, besides `<root>/.indaba/discussions` of each root. */
  readonly discussionDirectories?: readonly string[];
  /** The folder of the built page, served without the token. */
  readonly staticDir: string;
  /** Default: a free port. */
  readonly port?: number;
  /** The only accepted value in this version. */
  readonly host?: '127.0.0.1';
  /** Default: a random token, chosen at each start. A test passes its own. */
  readonly token?: string;
  /** How often the server-wide stream and a followed run look for news. Default 1000 and 100 ms. */
  readonly pollMs?: number;
  /** Replaces the wait between polls. Tests inject one. */
  readonly sleep?: Sleep;
  /** Events of one run that arrive within this many ms are sent as one snapshot. Default 50. */
  readonly coalesceMs?: number;
  /**
   * Where the server says what it did (specs/logging, AC-09): starting and stopping, each refused request, each stream
   * opening and closing, a request that failed. Never the token, a request body, the `Authorization` header or a query.
   * Default: a logger that records nothing.
   */
  readonly logger?: Logger;
  /**
   * The logging settings of the project, readable and writable from the page, through one resource
   * (`PUT /api/v1/settings/logging`, and `POST .../test` for a test record), with the token, the `Host` check and the
   * same-origin check.
   */
  readonly loggingSettings?: LoggingSettingsBackend;
  /**
   * Starting and stopping runs from the page (specs/web-app-actions). The command line supplies it, so the server itself
   * spawns nothing and writes nothing; without it the workflow and start resources answer 404 and the server only reads
   * runs.
   */
  readonly runs?: RunControl;
  /**
   * Reading, checking and saving a workflow's text from the page (specs/web-app-editing-core). The command line supplies
   * it; without it the source resources answer 404.
   */
  readonly workflowStore?: WorkflowStore;
  /**
   * Editing a draft through the form, and the schema and catalog the form is built from (specs/web-app-editing-forms).
   * The command line supplies it; without it the editor resources answer 404 and the page shows only the source view.
   */
  readonly workflowEditor?: WorkflowEditor;
  /**
   * The workflow assistant of the edit view (specs/workflow-assistant). The command line supplies it; without it the
   * assistant resources answer 404 and the panel is off.
   */
  readonly assistant?: AssistantControl;
  /**
   * Listing, annotating, copying and removing the entries of the workflow registry, and adding a folder to it, from the
   * page (specs/web-app-registry). The command line supplies it, so the server writes nothing itself; without it the
   * registry resources answer 404.
   */
  readonly registry?: RegistryControl;
}

export interface ServerHandle {
  /** The address to open, with the token in the fragment (a fragment is never sent to a server). */
  readonly url: string;
  readonly port: number;
  /** Stops the runs this server started (when it has a run control), then closes the listener and every stream. */
  close(): Promise<void>;
}

/** Every name in the graph comes from the repository, so each is cleaned like the text of a run. */
function cleanGraph(graph: WorkGraphSummary): WorkGraphSummary {
  // Names that differ only in what cleaning removes must stay apart: they are the ids of the picture.
  const distinct = (): ((name: string) => string) => {
    const taken = new Set<string>();
    return (name) => {
      const clean = sanitize(name);
      let unique = clean;
      for (let n = 2; taken.has(unique); n += 1) {
        unique = `${clean} (${n})`;
      }
      taken.add(unique);
      return unique;
    };
  };
  const featureName = distinct();
  const filePath = distinct();
  return {
    ...graph,
    project: sanitize(graph.project),
    grouping: {
      ...graph.grouping,
      examples: graph.grouping.examples.map((name) => sanitize(name)),
      choices: graph.grouping.choices.map((choice) => ({
        ...choice,
        examples: choice.examples.map((name) => sanitize(name)),
      })),
    },
    unsortedCommits: graph.unsortedCommits.map((commit) => ({
      ...commit,
      subject: sanitize(commit.subject),
    })),
    features: graph.features.map((feature) => ({ ...feature, name: featureName(feature.name) })),
    files: graph.files.map((file) => ({
      ...file,
      path: filePath(file.path),
      ...(file.earlier === undefined ? {} : { earlier: file.earlier.map(sanitize) }),
    })),
  };
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

function sendError(res: ServerResponse, status: number, error: ApiError): void {
  sendJson(res, status, error);
}

const NOT_FOUND: ApiError = { code: 'not_found', message: 'There is nothing at this address.' };

/** The longest path a record keeps; a longer one is cut, so a hostile address cannot fill the log. */
const MAX_LOGGED_PATH = 200;

/**
 * The path of a request as a record may carry it: no query and no fragment (a token never travels in either, but a
 * mistaken link might), cut to a bounded length. The logger removes escape sequences and redacts what is left.
 */
export function loggedPath(url: string | undefined): string {
  let path: string;
  try {
    path = new URL(url ?? '/', 'http://localhost').pathname;
  } catch {
    return '(not a valid address)';
  }
  return path.length > MAX_LOGGED_PATH ? `${path.slice(0, MAX_LOGGED_PATH)}…` : path;
}

class BodyProblem extends Error {
  constructor(
    readonly status: number,
    readonly error: ApiError,
  ) {
    super(error.code);
  }
}

/** Reads a JSON body of at most `limit` bytes; anything else is a problem with its own status. */
async function readJson(req: IncomingMessage, limit: number = MAX_BODY_BYTES): Promise<unknown> {
  const type = String(req.headers['content-type'] ?? '')
    .split(';')[0]
    ?.trim()
    .toLowerCase();
  if (type !== 'application/json') {
    throw new BodyProblem(415, { code: 'unsupported_media_type', message: 'Send the request as JSON.' });
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > limit) {
      throw new BodyProblem(413, { code: 'too_large', message: 'The request is too large.' });
    }
    chunks.push(buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new BodyProblem(400, { code: 'bad_request', message: 'The request is not valid JSON.' });
  }
}

/** The most confirmations one request carries, and the longest id: the control checks the rest. */
const MAX_CONFIRMED = 50;
const MAX_CONFIRMED_ID = 300;

function isConfirmedList(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_CONFIRMED &&
    value.every((id) => typeof id === 'string' && id.length >= 1 && id.length <= MAX_CONFIRMED_ID)
  );
}

/** The `confirm` entries of a query, or undefined when there are too many or one is too long. */
function confirmedFrom(url: string | undefined): readonly string[] | undefined {
  let ids: string[];
  try {
    ids = new URL(url ?? '/', 'http://localhost').searchParams.getAll('confirm');
  } catch {
    return undefined;
  }
  return isConfirmedList(ids) ? ids : undefined;
}

const READINESS_UNAVAILABLE: ApiError = {
  code: 'readiness_unavailable',
  message: 'This server cannot say what a run needs.',
};

function fieldOf(body: unknown, key: string): unknown {
  return typeof body === 'object' && body !== null && !Array.isArray(body)
    ? (body as Readonly<Record<string, unknown>>)[key]
    : undefined;
}

/**
 * The methods a path accepts. Everything is read-only but the logging settings and the runs, each only when the command
 * line supplied what does the work.
 */
function methodsOf(
  path: string,
  settings: boolean,
  runs: boolean,
  store: boolean,
  editor: boolean,
  registry: boolean,
  assistant: boolean,
): readonly string[] {
  if (path === GRAPH_SETTINGS_PATH) {
    return ['PUT'];
  }
  if (registry && path === REGISTRY_PATH) {
    return ['GET'];
  }
  if (registry && path.startsWith(`${REGISTRY_PATH}/`)) {
    return ['POST'];
  }
  if (assistant && path.startsWith(`${ASSISTANT_PATH}/`)) {
    return assistantMethods(path);
  }
  if (editor && path === EDIT_PATH) {
    return ['POST'];
  }
  if (store && (path === CHECK_PATH || path === NEW_PATH)) {
    return ['POST'];
  }
  if (store && SOURCE_PATH.test(path)) {
    return ['GET', 'PUT'];
  }
  if (runs && path === RUNS_PATH) {
    return ['GET', 'POST'];
  }
  if (runs && (STOP_PATH.test(path) || RESUME_PATH.test(path))) {
    return ['POST'];
  }
  if (settings && path === SETTINGS_PATH) {
    return ['GET', 'PUT'];
  }
  if (settings && (path === SINK_TEST_PATH || path === SETTINGS_CHECK_PATH)) {
    return ['POST'];
  }
  return ['GET'];
}

function lastEventId(req: IncomingMessage): number {
  const header = req.headers['last-event-id'];
  const value = Array.isArray(header) ? header[0] : header;
  const parsed = value === undefined ? 0 : Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

/** A refusal of the registry control, recognised like {@link isRunControlError} by name and `code`. */
function isRegistryControlError(error: unknown): error is Refusal {
  return (
    error instanceof RegistryControlError ||
    (error instanceof Error &&
      error.name === 'RegistryControlError' &&
      typeof (error as { code?: unknown }).code === 'string')
  );
}

/** A refusal of a workflow store, by name and `code` as well as class, for the reason {@link isRunControlError} gives. */
function isStoreError(error: unknown): error is Refusal {
  return (
    error instanceof WorkflowStoreError ||
    (error instanceof Error &&
      error.name === 'WorkflowStoreError' &&
      typeof (error as { code?: unknown }).code === 'string')
  );
}

/** The `inputs` of a start: names of the right shape, each with lines of text. The command line checks the values. */
function isInputValues(value: unknown): value is Readonly<Record<string, readonly string[]>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  let lines = 0;
  const entries = Object.entries(value);
  if (entries.length > MAX_INPUT_NAMES) {
    return false;
  }
  for (const [name, given] of entries) {
    if (
      !INPUT_NAME.test(name) ||
      !Array.isArray(given) ||
      given.length === 0 ||
      !given.every((line) => typeof line === 'string')
    ) {
      return false;
    }
    lines += given.length;
  }
  return lines <= MAX_INPUT_LINES;
}

/** The problems of refused inputs as the wire carries them; anything of another shape is left out. */
function inputProblems(value: unknown): readonly InputProblemView[] {
  return (Array.isArray(value) ? value : []).flatMap((item): InputProblemView[] => {
    const { input, message, unknown } = (item ?? {}) as Partial<Record<keyof InputProblemView, unknown>>;
    return typeof input === 'string' && typeof message === 'string'
      ? [{ input, message, ...(unknown === true ? { unknown } : {}) }]
      : [];
  });
}

/** The status and plain words of each refusal a workflow store may give; undefined for a code it should not give. */
function storeRefusal(error: Refusal): { status: number; error: ApiError } | undefined {
  switch (error.code) {
    case 'workflow_not_found':
      return {
        status: 404,
        error: {
          code: error.code,
          message: 'This workflow is no longer in the project.',
          nextAction: 'Open the list of workflows again.',
        },
      };
    case 'too_large':
      return {
        status: 413,
        error: {
          code: error.code,
          message: 'This workflow file is larger than 1 MiB, so the page does not open or save it.',
          nextAction: 'Edit it in your own editor.',
        },
      };
    case 'bad_name':
      return {
        status: 422,
        error: {
          code: error.code,
          message:
            'A name is letters, digits, - and _, starts with a letter or digit, has at most 64 characters and is not a device name of Windows.',
        },
      };
    case 'exists':
      return {
        status: 409,
        error: {
          code: error.code,
          message: 'A file with this name is already in the folder. Nothing was written over it.',
          nextAction: 'Choose another name.',
        },
      };
    case 'not_text':
      return {
        status: 422,
        error: {
          code: error.code,
          message: 'This file is not text in UTF-8, so the page does not open it.',
          nextAction: 'Edit it in your own editor.',
        },
      };
    case 'changed_on_disk': {
      const current = error.detail?.current;
      const text =
        typeof current === 'object' && current !== null ? (current as { text?: unknown }).text : undefined;
      const hash =
        typeof current === 'object' && current !== null
          ? (current as { contentHash?: unknown }).contentHash
          : undefined;
      if (typeof text !== 'string' || typeof hash !== 'string') {
        return undefined;
      }
      return {
        status: 409,
        error: {
          code: error.code,
          message: 'The file changed on disk after you opened it, so it was not saved.',
          nextAction: 'Use the version on disk, or keep yours and save again.',
          current: { text, contentHash: hash },
        } as ApiError,
      };
    }
    case 'not_saved':
      return {
        status: 409,
        error: {
          code: error.code,
          message: 'The file could not be saved; it is as it was.',
          nextAction: 'Check that its folder can be written, then save again.',
        },
      };
    default:
      return undefined;
  }
}

/** A refusal of a workflow editor, recognised by name and `code` for the reason a store's is. */
function isEditorError(error: unknown): error is Refusal & Error {
  return (
    error instanceof WorkflowEditorError ||
    (error instanceof Error &&
      error.name === 'WorkflowEditorError' &&
      typeof (error as { code?: unknown }).code === 'string')
  );
}

/** The plain words of an editor's refusal, with the document's own sentence; undefined for a code it should not give. */
function editorRefusal(
  error: Refusal & { readonly message: string },
): WorkflowEditRefused | WorkflowNotEditable | undefined {
  // The first line: a YAML error goes on to quote the text it could not read, which the page already has.
  const sentence = sanitize(error.message.split('\n')[0] ?? '').trim();
  if (error.code === 'not_editable') {
    return {
      code: 'not_editable',
      message: `The form cannot read this text: ${sentence}.`,
      nextAction: 'Fix it in the source view; the form comes back when the text can be read.',
    };
  }
  if (error.code === 'edit_refused') {
    const index = error.detail?.index;
    const path = error.detail?.path;
    if (typeof index !== 'number') {
      return undefined;
    }
    return {
      code: 'edit_refused',
      message: `This change cannot be made: ${sentence}.`,
      index,
      ...(typeof path === 'string' ? { path: sanitize(path) } : {}),
    };
  }
  return undefined;
}

interface Refusal {
  readonly code: string;
  readonly detail?: Readonly<Record<string, unknown>> | undefined;
}

/**
 * A refusal of a run control. Recognised by its name and `code`, not only by class: the command line, which supplies
 * the control, does not import this package (it is optional), and two installed copies would defeat `instanceof`.
 */
function isRunControlError(error: unknown): error is Refusal {
  return (
    error instanceof RunControlError ||
    (error instanceof Error &&
      error.name === 'RunControlError' &&
      typeof (error as { code?: unknown }).code === 'string')
  );
}

/** The status and plain words of each refusal a run control may give; undefined for a code it should not give. */
function startRefusal(error: Refusal): { status: number; error: ApiError } | undefined {
  const problems = error.detail?.problems;
  switch (error.code) {
    case 'workflow_not_found':
      return {
        status: 404,
        error: {
          code: error.code,
          message: 'This workflow is no longer in the project.',
          nextAction: 'Open the list of workflows again.',
        },
      };
    case 'workflow_invalid':
      return {
        status: 422,
        error: {
          code: error.code,
          message: 'This workflow has problems, so it cannot run.',
          nextAction: 'Fix the problems shown, then try again.',
          problems: Array.isArray(problems) ? problems.filter((p): p is string => typeof p === 'string') : [],
        },
      };
    case 'inputs_invalid':
      return {
        status: 422,
        error: {
          code: error.code,
          message: 'Some values cannot be used, so the run did not start.',
          nextAction: 'Correct the values shown, then try again.',
          inputProblems: inputProblems(problems),
        } as ApiError,
      };
    case 'confirmation_required': {
      const contentHash = error.detail?.contentHash;
      const use = error.detail?.use;
      if (typeof contentHash !== 'string' || typeof use !== 'object' || use === null) {
        return undefined;
      }
      return {
        status: 409,
        error: {
          code: error.code,
          message: 'Confirm what this workflow will use before it runs.',
          contentHash,
          use,
        } as ApiError,
      };
    }
    case 'full_access_required': {
      const contentHash = error.detail?.contentHash;
      const steps = error.detail?.steps;
      if (typeof contentHash !== 'string' || !Array.isArray(steps)) {
        return undefined;
      }
      return {
        status: 409,
        error: {
          code: error.code,
          message: 'Some steps of this workflow have full access. Confirm them before it runs.',
          contentHash,
          steps,
        } as ApiError,
      };
    }
    case 'not_saved':
      return {
        status: 409,
        error: {
          code: error.code,
          message: 'Your confirmation could not be saved, so the run did not start.',
          nextAction: 'Check that your user configuration folder can be written, then try again.',
        },
      };
    case 'too_many_runs':
      return {
        status: 429,
        error: {
          code: error.code,
          message: `${MAX_CONCURRENT_RUNS} runs started here are still going, which is the most at once.`,
          nextAction: 'Wait for one to end, or stop one, then try again.',
        },
      };
    case 'start_failed':
      return {
        status: 500,
        error: {
          code: error.code,
          message: 'The run could not be started.',
          nextAction: 'Run the workflow with indaba run in a terminal to see why.',
        },
      };
    default:
      return undefined;
  }
}

const textsOf = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

/** The refusal of the domain as a control's detail carries it; undefined when it has another shape. */
function domainRefusal(value: unknown): ResumeRefusal | undefined {
  const { code, message, stepId } = (value ?? {}) as Partial<Record<keyof ResumeRefusal, unknown>>;
  if (typeof code !== 'string' || typeof message !== 'string') {
    return undefined;
  }
  return {
    code: code as ResumeRefusal['code'],
    message,
    ...(typeof stepId === 'string' ? { stepId } : {}),
  };
}

/**
 * The status and answer of each refusal of a resume. The codes a start shares keep a start's words; the control's own
 * message is never sent, and what it carries as detail was made safe where it was read from.
 */
function resumeRefusal(error: Refusal): { status: number; error: ApiError } | undefined {
  const { code, detail } = error;
  switch (code) {
    case 'bad_request':
      return { status: 400, error: { code, message: 'The request does not name a step.' } };
    case 'run_not_found':
      return { status: 404, error: { code, message: 'No run has this id.' } };
    case 'workflow_not_found':
      return {
        status: 404,
        error: {
          code,
          message: 'The workflow file of this run is not among the workflows of the project.',
          nextAction: 'Resume it with indaba resume and name the file.',
        },
      };
    case 'not_resumable': {
      const refusal = domainRefusal(detail?.refusal);
      return refusal === undefined
        ? undefined
        : { status: 409, error: { code, message: refusal.message, refusal } as ApiError };
    }
    case 'inputs_required':
      return {
        status: 409,
        error: {
          code,
          message: 'This run took inputs the page cannot supply, so it cannot be resumed here.',
          nextAction: 'Resume it with indaba resume in a terminal.',
        },
      };
    case 'resume_in_progress':
      return {
        status: 409,
        error: {
          code,
          message: 'A resume of this run is already running.',
          nextAction: 'Wait for it to end, or stop it.',
        },
      };
    case 'step_mismatch': {
      const stoppingStep = detail?.stoppingStep;
      return typeof stoppingStep !== 'string'
        ? undefined
        : {
            status: 409,
            error: {
              code,
              message: 'The run stopped at another step than the one this page showed.',
              nextAction: 'Open the run again.',
              stoppingStep,
            } as ApiError,
          };
    }
    case 'workflow_changed':
      return {
        status: 409,
        error: {
          code,
          message: 'The workflow changed in a part that a resume would reuse.',
          nextAction: 'Start a new run.',
          changes: textsOf(detail?.changes),
        } as ApiError,
      };
    case 'rerun_acknowledgement_required': {
      const stepId = detail?.stepId;
      return typeof stepId !== 'string'
        ? undefined
        : {
            status: 409,
            error: {
              code,
              message: 'The step that stopped the run runs its commands again. Acknowledge that to resume.',
              stepId,
              commands: textsOf(detail?.commands),
            } as ApiError,
          };
    }
    default:
      return startRefusal(error);
  }
}

/**
 * Starts the local server on 127.0.0.1. It reads files and serves them; it writes and starts nothing itself. Every
 * `/api/v1` request needs the token; the files of the page do not, because a browser navigation cannot send a
 * header. Every request must carry a `Host` the server owns (DNS rebinding), and every write the `Origin` of its own
 * page. Only `GET` is served, except what the command line supplied a backend for, such as the logging settings
 * (`loggingSettings`), the grouping of the work graph (`graphSettings`) and starting and stopping runs (`runs`).
 */
export async function startServer(options: ServerOptions): Promise<ServerHandle> {
  const token = options.token ?? randomBytes(32).toString('base64url');
  const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
  const sleep = options.sleep ?? defaultSleep;
  const coalesceMs = options.coalesceMs ?? DEFAULT_COALESCE_MS;
  const source = new RunSource(options.roots, { sleep, pollMs: Math.max(10, Math.min(pollMs, 100)) });
  const discussions = [
    ...options.roots.map((root) => join(root, DISCUSSION_DIRECTORY)),
    ...(options.discussionDirectories ?? []),
  ].map((directory) => new DiscussionStore(directory));
  const open = new Set<AbortController>();
  const log = options.logger ?? noopLogger;
  let port = 0;

  /**
   * A request the server turned away. `info`, not `warn`: a page left open after a restart asks with its old token until
   * it gives up, and that is no reason to write in the person's terminal. The file keeps it.
   */
  const refuse = (req: IncomingMessage, res: ServerResponse, status: number, error: ApiError): void => {
    log.info('server.http', 'request refused', {
      method: req.method ?? '?',
      path: loggedPath(req.url),
      status,
      reason: error.code,
    });
    sendError(res, status, error);
  };

  /** Nothing at this address: an ordinary answer (a debate with no kept messages is one), so `debug` only. */
  const missing = (req: IncomingMessage, res: ServerResponse, error: ApiError): void => {
    log.debug('server.http', 'nothing found', {
      method: req.method ?? '?',
      path: loggedPath(req.url),
      reason: error.code,
    });
    sendError(res, 404, error);
  };

  /** One read of a folder at a time: requests with the same settings that arrive while it runs share its answer. */
  const reading = new Map<string, ReturnType<WorkGraphProvider>>();
  /** Settings that could not be written, by the index of their root. They apply until the server stops. */
  const unsaved = new Map<number, WorkSettings>();

  /** The served folder a request names with `root`, the first one by default. */
  const rootOf = (req: IncomingMessage): { index: number; root: string } | undefined => {
    const wanted = new URL(req.url ?? '/', 'http://localhost').searchParams.get('root') ?? '0';
    const index = /^\d{1,4}$/.test(wanted) ? Number(wanted) : Number.NaN;
    const root = options.roots[index];
    return root === undefined ? undefined : { index, root };
  };

  const settingsOf = async (
    index: number,
    root: string,
  ): Promise<{ readonly settings: WorkSettings; readonly state: WorkSettingsState }> => {
    const kept = unsaved.get(index);
    if (kept !== undefined) {
      return { settings: kept, state: 'unsaved' };
    }
    return (
      (await options.graphSettings?.read(root)) ?? { settings: DEFAULT_WORK_SETTINGS, state: 'none' as const }
    );
  };

  const handleGraph = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const served = rootOf(req);
    if (options.graph === undefined || req.method !== 'GET' || served === undefined) {
      missing(req, res, NOT_FOUND);
      return;
    }
    const { index, root } = served;
    const period = periodOf(req.url ?? '/');
    if (period === 'invalid') {
      refuse(req, res, 422, {
        code: 'invalid_period',
        message: 'A period is two days written as YYYY-MM-DD, the first not after the second.',
      });
      return;
    }
    const { settings, state } = await settingsOf(index, root);
    const key = `${index} ${JSON.stringify(period)} ${JSON.stringify(settings)}`;
    let pending = reading.get(key);
    if (pending === undefined) {
      pending = options.graph(root, settings, period).finally(() => reading.delete(key));
      reading.set(key, pending);
    }
    const answer = await pending;
    const body: WorkGraphResponse = {
      root: index,
      roots: options.roots.map((folder) => sanitize(basename(folder))),
      state: answer.state,
      ...(answer.graph === undefined ? {} : { graph: cleanGraph(answer.graph) }),
      settings,
      settingsState: state,
    };
    const tag = `"${index}-${createHash('sha256').update(JSON.stringify(body)).digest('hex')}"`;
    if (req.headers['if-none-match'] === tag) {
      res.writeHead(304, { ...SECURITY_HEADERS, ETag: tag, 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    res.setHeader('ETag', tag);
    sendJson(res, 200, body);
  };

  const handleGraphSettings = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const backend = options.graphSettings;
    const served = rootOf(req);
    if (backend === undefined || served === undefined) {
      missing(req, res, NOT_FOUND);
      return;
    }
    let body: unknown;
    try {
      body = await readJson(req, MAX_WORK_SETTINGS_BYTES);
    } catch (error) {
      if (error instanceof BodyProblem) {
        refuse(req, res, error.status, error.error);
        return;
      }
      throw error;
    }
    const settings = parseWorkSettings(body);
    if (settings === undefined) {
      refuse(req, res, 422, {
        code: 'invalid_settings',
        message: 'These settings are not allowed, so nothing was saved.',
      });
      return;
    }
    const written = await backend.write(served.root, settings);
    if (written === 'not_git_repository') {
      missing(req, res, NOT_FOUND);
      return;
    }
    if (written === 'saved') {
      unsaved.delete(served.index);
    } else {
      unsaved.set(served.index, settings);
    }
    log.info('server.settings', 'the grouping of the work graph was changed', { state: written });
    const answer: WorkSettingsResponse = { settingsState: written };
    sendJson(res, 200, answer);
  };

  const handleApi = async (req: IncomingMessage, res: ServerResponse, path: string): Promise<void> => {
    if (!tokenMatches(bearerOf(req.headers.authorization), token)) {
      refuse(req, res, 401, {
        code: 'unauthorized',
        message: 'This page needs the address that indaba ui printed, with its token.',
        nextAction: 'Start it again with indaba ui.',
      });
      return;
    }
    const parts = path
      .slice(API.length)
      .split('/')
      .filter((part) => part !== '');
    const [head, runId, tail, stepId] = parts;

    if (head === 'contract' && parts.length === 1) {
      const body: ContractResponse = { contractVersion: CONTRACT_VERSION };
      sendJson(res, 200, body);
      return;
    }
    if (head === 'graph' && parts.length === 1) {
      await handleGraph(req, res);
      return;
    }
    if (path === GRAPH_SETTINGS_PATH) {
      await handleGraphSettings(req, res);
      return;
    }
    if (head === 'registry') {
      await handleRegistry(req, res, parts);
      return;
    }
    if (head === 'settings' && [SETTINGS_PATH, SINK_TEST_PATH, SETTINGS_CHECK_PATH].includes(path)) {
      await handleSettings(req, res, path);
      return;
    }
    if (head === 'assistant') {
      await handleAssistant(req, res, parts);
      return;
    }
    if (head === 'editor' && parts.length === 1) {
      handleEditorInfo(req, res);
      return;
    }
    if (head === 'workflows' && parts.length === 2 && runId === 'edit') {
      await handleEdit(req, res);
      return;
    }
    if (head === 'workflows' && parts.length === 2 && runId === 'new') {
      await handleNew(req, res);
      return;
    }
    if (head === 'workflows' && parts.length === 2 && runId === 'check') {
      await handleCheck(req, res);
      return;
    }
    if (head === 'workflows' && parts.length === 3 && tail === 'source' && runId !== undefined) {
      await handleSource(req, res, runId);
      return;
    }
    if (head === 'workflows' && parts.length === 3 && tail === 'readiness' && runId !== undefined) {
      await handleReadiness(req, res, runId);
      return;
    }
    if ((head === 'workflows' && parts.length === 1) || (head === 'starts' && parts.length === 2)) {
      await handleRunControl(req, res, head, runId);
      return;
    }
    if (head === 'runs' && runId === undefined && req.method === 'POST') {
      await handleStart(req, res);
      return;
    }
    if (head === 'runs' && runId !== undefined && tail === 'stop' && parts.length === 3) {
      await handleStop(req, res, runId);
      return;
    }
    if (head === 'runs' && runId !== undefined && tail === 'resume' && parts.length === 3) {
      await handleResume(req, res, runId);
      return;
    }
    if (head === 'events' && parts.length === 1) {
      await stream(res, { stream: 'server' }, (signal) => streamServer(source, res, signal, pollMs, sleep));
      return;
    }
    if (head !== 'runs') {
      missing(req, res, NOT_FOUND);
      return;
    }
    if (runId === undefined) {
      const body: RunListResponse = { runs: await source.list() };
      sendJson(res, 200, body);
      return;
    }
    const reader = await source.find(runId);
    if (reader === undefined) {
      missing(req, res, { code: 'run_not_found', message: 'No run has this id.' });
      return;
    }
    if (tail === undefined && parts.length === 2) {
      const run = await source.read(runId);
      if (run === undefined) {
        missing(req, res, { code: 'run_not_found', message: 'No run has this id.' });
        return;
      }
      const resume = await resumeOfferOf(runId);
      const body: RunResponse = {
        run,
        canStop: options.runs?.isAlive(runId) ?? false,
        ...(resume === undefined ? {} : { resume }),
      };
      sendJson(res, 200, body);
      return;
    }
    if (tail === 'events' && parts.length === 3) {
      const resume = lastEventId(req);
      await stream(res, { stream: 'run', runId, resumedFrom: resume }, (signal) =>
        streamRun(reader, runId, res, signal, { lastEventId: resume, coalesceMs }),
      );
      return;
    }
    if (tail === 'steps' && stepId !== undefined && parts.length === 5 && parts[4] === 'discussion') {
      for (const store of discussions) {
        const discussion = await store.read(runId, stepId);
        if (discussion !== undefined) {
          const body: DiscussionResponse = { discussion };
          sendJson(res, 200, body);
          return;
        }
      }
      missing(req, res, {
        code: 'discussion_not_found',
        message: 'No messages were kept for this step of this run.',
      });
      return;
    }
    if (tail === 'steps' && stepId !== undefined && parts.length === 5 && parts[4] === 'log') {
      const run = await source.read(runId);
      const step = run === undefined ? undefined : stepOf(run, stepId);
      if (step === undefined) {
        missing(req, res, { code: 'step_not_found', message: 'This run has no step with this id.' });
        return;
      }
      const text = `${step.output.join('\n')}${step.partialLine === '' ? '' : `\n${step.partialLine}`}\n`;
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(text);
      return;
    }
    missing(req, res, NOT_FOUND);
  };

  const SOURCE_UNAVAILABLE: ApiError = {
    code: 'source_unavailable',
    message: 'This server does not open workflow files.',
  };

  /** A JSON body of a source request, or undefined once the refusal has been sent. */
  const sourceBody = async (req: IncomingMessage, res: ServerResponse): Promise<unknown> => {
    try {
      return await readJson(req, MAX_SOURCE_BODY_BYTES);
    } catch (error) {
      if (error instanceof BodyProblem) {
        refuse(req, res, error.status, error.error);
        return undefined;
      }
      throw error;
    }
  };

  /** The text of a body, checked for type and size; undefined once the refusal has been sent. */
  const sourceText = (req: IncomingMessage, res: ServerResponse, body: unknown): string | undefined => {
    const text = fieldOf(body, 'text');
    if (typeof text !== 'string') {
      refuse(req, res, 400, { code: 'bad_request', message: 'The request carries no workflow text.' });
      return undefined;
    }
    if (Buffer.byteLength(text, 'utf8') > MAX_SOURCE_BYTES) {
      refuse(req, res, 413, storeRefusal({ code: 'too_large' })?.error ?? NOT_FOUND);
      return undefined;
    }
    return text;
  };

  const handleNew = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const store = options.workflowStore;
    if (store?.create === undefined) {
      missing(req, res, SOURCE_UNAVAILABLE);
      return;
    }
    const body = await sourceBody(req, res);
    if (body === undefined) {
      return;
    }
    const text = sourceText(req, res, body);
    if (text === undefined) {
      return;
    }
    const name = fieldOf(body, 'name');
    if (typeof name !== 'string') {
      refuse(req, res, 400, { code: 'bad_request', message: 'The request carries no name.' });
      return;
    }
    try {
      // Only these two fields are read; the folder is the store's, never the request's.
      sendJson(res, 201, await store.create({ name, text }));
    } catch (error) {
      if (!isStoreError(error)) {
        throw error;
      }
      const answer = storeRefusal(error);
      if (answer === undefined) {
        throw error;
      }
      log.info('server.workflows', 'create refused', { code: error.code });
      sendError(res, answer.status, answer.error);
    }
  };

  const handleCheck = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const store = options.workflowStore;
    if (store === undefined) {
      missing(req, res, SOURCE_UNAVAILABLE);
      return;
    }
    const body = await sourceBody(req, res);
    if (body === undefined) {
      return;
    }
    const text = sourceText(req, res, body);
    if (text === undefined) {
      return;
    }
    sendJson(res, 200, store.check(text));
  };

  const ASSISTANT_UNAVAILABLE: ApiError = {
    code: 'assistant_unavailable',
    message: 'This server has no assistant for the edit view.',
  };

  /** The words and status of a refusal of the assistant control: the codes it gives, and nothing else. */
  const ASSISTANT_STATUS: Readonly<Record<string, number>> = {
    unknown_profile: 404,
    unknown_session: 404,
    not_confirmed: 409,
    bad_document: 422,
    bad_model: 422,
    no_proposal: 409,
    busy: 409,
    closing: 503,
    too_many_sessions: 429,
    refused: 422,
  };

  const assistantBody = async (req: IncomingMessage, res: ServerResponse): Promise<unknown> => {
    try {
      return await readJson(req, MAX_ASSISTANT_BODY_BYTES);
    } catch (error) {
      if (error instanceof BodyProblem) {
        refuse(req, res, error.status, error.error);
        return undefined;
      }
      throw error;
    }
  };

  const handleAssistant = async (
    req: IncomingMessage,
    res: ServerResponse,
    parts: readonly string[],
  ): Promise<void> => {
    const control = options.assistant;
    if (control === undefined) {
      missing(req, res, ASSISTANT_UNAVAILABLE);
      return;
    }
    const [, first, id, action] = parts;
    const aborter = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        aborter.abort();
      }
    });
    const badRequest = (message: string): void => refuse(req, res, 400, { code: 'bad_request', message });
    /** The parsed body, or undefined once the refusal has been sent. */
    const parsed = async <T>(read: (body: unknown) => Parsed<T>): Promise<T | undefined> => {
      const body = await assistantBody(req, res);
      if (body === undefined) {
        return undefined;
      }
      const result = read(body);
      if (!result.ok) {
        badRequest(result.message);
        return undefined;
      }
      return result.value;
    };
    try {
      if (parts.length === 2 && first === 'profiles') {
        sendJson(res, 200, await control.profiles());
        return;
      }
      if (parts.length === 2 && first === 'pack') {
        sendJson(res, 200, await control.pack());
        return;
      }
      if (parts.length === 2 && first === 'sessions') {
        const request = await parsed(startRequestOf);
        if (request !== undefined) {
          sendJson(res, 201, await control.start(request));
        }
        return;
      }
      if (first !== 'sessions' || id === undefined || !ASSISTANT_SESSION_ID.test(id)) {
        missing(req, res, NOT_FOUND);
        return;
      }
      if (parts.length === 3 && req.method === 'DELETE') {
        control.forget(id);
        sendJson(res, 200, { forgotten: true });
        return;
      }
      if (parts.length !== 4 || action === undefined) {
        missing(req, res, NOT_FOUND);
        return;
      }
      if (action === 'cancel') {
        control.cancel(id);
        sendJson(res, 200, { cancelled: true });
      } else if (action === 'context') {
        const request = await parsed(contextRequestOf);
        if (request !== undefined) {
          sendJson(res, 200, await control.setContext(id, request));
        }
      } else if (action === 'messages') {
        const request = await parsed(messageRequestOf);
        if (request !== undefined) {
          sendJson(res, 200, await control.message(id, request, aborter.signal));
        }
      } else if (action === 'answers') {
        const request = await parsed(answerRequestOf);
        if (request !== undefined) {
          sendJson(res, 200, await control.answer(id, request, aborter.signal));
        }
      } else if (action === 'accept') {
        const request = await parsed(acceptRequestOf);
        if (request !== undefined) {
          sendJson(res, 200, await control.accept(id, request));
        }
      } else {
        missing(req, res, NOT_FOUND);
      }
    } catch (error) {
      const coded =
        error instanceof AssistantControlError ||
        (error instanceof Error &&
          error.name === 'AssistantControlError' &&
          typeof (error as { code?: unknown }).code === 'string');
      if (!coded) {
        throw error;
      }
      const code = (error as AssistantControlError).code;
      const status = ASSISTANT_STATUS[code] ?? 422;
      log.info('server.assistant', 'assistant request refused', { code });
      sendError(res, status, { code, message: error.message });
    }
  };

  const EDITOR_UNAVAILABLE: ApiError = {
    code: 'editor_unavailable',
    message: 'This server does not edit workflows as a form.',
  };

  const handleEditorInfo = (req: IncomingMessage, res: ServerResponse): void => {
    const editor = options.workflowEditor;
    if (editor === undefined) {
      missing(req, res, EDITOR_UNAVAILABLE);
      return;
    }
    sendJson(res, 200, editor.info());
  };

  const handleEdit = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const editor = options.workflowEditor;
    if (editor === undefined) {
      missing(req, res, EDITOR_UNAVAILABLE);
      return;
    }
    const body = await sourceBody(req, res);
    if (body === undefined) {
      return;
    }
    const text = sourceText(req, res, body);
    if (text === undefined) {
      return;
    }
    const edits = editsOf(body);
    if (!edits.ok) {
      refuse(req, res, 400, { code: 'bad_request', message: edits.message });
      return;
    }
    try {
      // Only the text and the copied edits are passed; nothing else of the body reaches the editor (AC-13).
      sendJson(res, 200, editor.edit({ text, edits: edits.edits }));
    } catch (error) {
      const answer = isEditorError(error) ? editorRefusal(error) : undefined;
      if (answer === undefined) {
        throw error;
      }
      log.info('server.workflows', 'edit refused', {
        code: answer.code,
        ...('index' in answer ? { index: answer.index } : {}),
      });
      sendError(res, 422, answer);
    }
  };

  const handleSource = async (req: IncomingMessage, res: ServerResponse, id: string): Promise<void> => {
    const store = options.workflowStore;
    if (store === undefined) {
      missing(req, res, SOURCE_UNAVAILABLE);
      return;
    }
    const notFound = (): void =>
      missing(req, res, storeRefusal({ code: 'workflow_not_found' })?.error ?? NOT_FOUND);
    if (!WORKFLOW_ID.test(id)) {
      notFound();
      return;
    }
    try {
      if (req.method === 'GET') {
        sendJson(res, 200, await store.read(id));
        return;
      }
      const body = await sourceBody(req, res);
      if (body === undefined) {
        return;
      }
      const text = sourceText(req, res, body);
      if (text === undefined) {
        return;
      }
      const baseHash = fieldOf(body, 'baseHash');
      if (typeof baseHash !== 'string' || !CONTENT_HASH.test(baseHash)) {
        refuse(req, res, 400, {
          code: 'bad_request',
          message: 'The request does not say which version of the file it started from.',
        });
        return;
      }
      // Only these two fields are read; a path or an id in the body never reaches the store (AC-06).
      const saved = await store.save(id, { text, baseHash });
      sendJson(res, 200, saved);
    } catch (error) {
      if (!isStoreError(error)) {
        throw error;
      }
      const answer = storeRefusal(error);
      if (answer === undefined) {
        throw error;
      }
      log.info('server.workflows', 'save refused', { code: error.code, method: req.method ?? '?' });
      sendError(res, answer.status, answer.error);
    }
  };

  const REGISTRY_UNAVAILABLE: ApiError = {
    code: 'registry_unavailable',
    message: 'This server does not offer the list of workflows.',
  };

  const handleRegistry = async (
    req: IncomingMessage,
    res: ServerResponse,
    parts: readonly string[],
  ): Promise<void> => {
    const registry = options.registry;
    if (registry === undefined) {
      missing(req, res, REGISTRY_UNAVAILABLE);
      return;
    }
    const [, second, third] = parts;
    /** The parsed body of a write, or undefined once the refusal has been sent. */
    const bodyOf = async <T>(
      parse: (
        body: unknown,
      ) => { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string },
    ): Promise<T | undefined> => {
      let body: unknown;
      try {
        body = await readJson(req);
      } catch (error) {
        if (error instanceof BodyProblem) {
          refuse(req, res, error.status, error.error);
          return undefined;
        }
        throw error;
      }
      const parsed = parse(body);
      if (!parsed.ok) {
        refuse(req, res, 400, { code: 'invalid_request', message: parsed.message });
        return undefined;
      }
      return parsed.value;
    };
    try {
      if (parts.length === 1) {
        sendJson(res, 200, await registry.list());
        return;
      }
      if (parts.length === 2 && second === 'scan') {
        const scanned = await registry.scan();
        log.info('server.registry', 'scanned', {
          folders: scanned.reports.length,
          found: scanned.reports.reduce((sum, r) => sum + r.found, 0),
        });
        sendJson(res, 200, scanned);
        return;
      }
      if (second === 'roots' && parts.length === 3 && third === 'resolve') {
        const request = await bodyOf(parseResolveRoot);
        if (request !== undefined) {
          const resolved = await registry.resolveRoot(request);
          log.info('server.registry', 'folder resolved', { found: resolved.found });
          sendJson(res, 200, resolved);
        }
        return;
      }
      if (second === 'roots' && parts.length === 2) {
        const request = await bodyOf(parseAddRoot);
        if (request !== undefined) {
          const added = await registry.addRoot(request);
          log.info('server.registry', 'folder added', {
            rootId: added.root.id,
            alreadyCovered: added.alreadyCovered,
          });
          sendJson(res, 200, added);
        }
        return;
      }
      if (parts.length === 3 && second !== undefined && REGISTRY_ID.test(second)) {
        if (third === 'annotate') {
          const request = await bodyOf(parseAnnotate);
          if (request !== undefined) {
            const entry = await registry.annotate(second, request);
            log.info('server.registry', 'annotated', { id: second, members: Object.keys(request).join(',') });
            sendJson(res, 200, entry);
          }
          return;
        }
        if (third === 'copy') {
          const request = await bodyOf(parseCopy);
          if (request !== undefined) {
            const copied = await registry.copy(second, request);
            log.info('server.registry', 'copied', { from: second, id: copied.entry.id });
            sendJson(res, 200, copied);
          }
          return;
        }
        if (third === 'remove') {
          await registry.remove(second);
          log.info('server.registry', 'removed', { id: second });
          res.writeHead(204, { ...SECURITY_HEADERS, 'Cache-Control': 'no-store' });
          res.end();
          return;
        }
      }
      missing(req, res, NOT_FOUND);
    } catch (error) {
      if (!isRegistryControlError(error)) {
        throw error;
      }
      const answer = registryRefusal(error.code);
      if (answer === undefined) {
        throw error;
      }
      log.info('server.registry', 'refused', { code: error.code, path: loggedPath(req.url) });
      sendError(res, answer.status, answer.error);
    }
  };

  const RUNS_UNAVAILABLE: ApiError = {
    code: 'runs_unavailable',
    message: 'This server does not start runs.',
  };

  const handleRunControl = async (
    req: IncomingMessage,
    res: ServerResponse,
    head: string,
    startId: string | undefined,
  ): Promise<void> => {
    const runs = options.runs;
    if (runs === undefined) {
      missing(req, res, RUNS_UNAVAILABLE);
      return;
    }
    if (head === 'workflows') {
      sendJson(res, 200, await runs.list());
      return;
    }
    const status = startId !== undefined && START_ID.test(startId) ? runs.startStatus(startId) : undefined;
    if (status === undefined) {
      missing(req, res, { code: 'start_not_found', message: 'No run was started here with this id.' });
      return;
    }
    sendJson(res, 200, status);
  };

  const handleReadiness = async (req: IncomingMessage, res: ServerResponse, id: string): Promise<void> => {
    const runs = options.runs;
    if (runs?.readiness === undefined) {
      missing(req, res, READINESS_UNAVAILABLE);
      return;
    }
    const confirmed = confirmedFrom(req.url);
    if (!START_ID.test(id) || confirmed === undefined) {
      refuse(req, res, 400, { code: 'bad_request', message: 'The request does not name a workflow.' });
      return;
    }
    try {
      sendJson(res, 200, await runs.readiness({ workflowId: id, confirmed }));
    } catch (error) {
      if (!isRunControlError(error)) {
        throw error;
      }
      const answer = startRefusal(error);
      if (answer === undefined) {
        throw error;
      }
      log.info('server.runs', 'readiness refused', { code: error.code });
      sendError(res, answer.status, answer.error);
    }
  };

  const handleStart = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const runs = options.runs;
    if (runs === undefined) {
      missing(req, res, RUNS_UNAVAILABLE);
      return;
    }
    let body: unknown;
    try {
      body = await readJson(req, MAX_START_BODY_BYTES);
    } catch (error) {
      if (error instanceof BodyProblem) {
        refuse(req, res, error.status, error.error);
        return;
      }
      throw error;
    }
    // Only the fields named here are read; anything else in the body (a task id, a path) is ignored (AC-03).
    const workflowId = fieldOf(body, 'workflowId');
    const confirmedHash = fieldOf(body, 'confirmedHash');
    const fullAccessConfirmedHash = fieldOf(body, 'fullAccessConfirmedHash');
    const confirmed = fieldOf(body, 'confirmed');
    const inputs = fieldOf(body, 'inputs');
    if (typeof workflowId !== 'string' || workflowId === '' || workflowId.length > MAX_WORKFLOW_ID) {
      refuse(req, res, 400, { code: 'bad_request', message: 'The request does not name a workflow.' });
      return;
    }
    if (
      confirmedHash !== undefined &&
      (typeof confirmedHash !== 'string' || !CONTENT_HASH.test(confirmedHash))
    ) {
      refuse(req, res, 400, {
        code: 'bad_request',
        message: 'The confirmation sent is not one this server gave.',
      });
      return;
    }
    if (
      fullAccessConfirmedHash !== undefined &&
      (typeof fullAccessConfirmedHash !== 'string' || !CONTENT_HASH.test(fullAccessConfirmedHash))
    ) {
      refuse(req, res, 400, {
        code: 'bad_request',
        message: 'The confirmation sent is not one this server gave.',
      });
      return;
    }
    if (confirmed !== undefined && !isConfirmedList(confirmed)) {
      refuse(req, res, 400, {
        code: 'bad_request',
        message: 'The confirmations sent are not ones this server gave.',
      });
      return;
    }
    if (inputs !== undefined && !isInputValues(inputs)) {
      refuse(req, res, 400, {
        code: 'bad_request',
        message: 'The values sent for the inputs are not ones this server can read.',
      });
      return;
    }
    const request: StartRunRequest = {
      workflowId,
      ...(confirmed === undefined || confirmed.length === 0 ? {} : { confirmed }),
      ...(confirmedHash === undefined ? {} : { confirmedHash }),
      ...(fullAccessConfirmedHash === undefined ? {} : { fullAccessConfirmedHash }),
      ...(inputs === undefined || Object.keys(inputs).length === 0 ? {} : { inputs }),
    };
    try {
      const started = await runs.start(request);
      sendJson(res, 202, started);
    } catch (error) {
      if (!isRunControlError(error)) {
        throw error;
      }
      const answer = startRefusal(error);
      if (answer === undefined) {
        throw error;
      }
      log.info('server.runs', 'start refused', { code: error.code });
      sendError(res, answer.status, answer.error);
    }
  };

  /** The offer is an extra of the run's answer: a control that fails to give one never takes the run away. */
  const resumeOfferOf = async (runId: string): Promise<ResumeOffer | undefined> => {
    try {
      return await options.runs?.resumeOffer?.(runId);
    } catch (error) {
      log.info('server.runs', 'the resume offer could not be made', {
        runId,
        error: error instanceof Error ? error.message : String(error),
      });
      return undefined;
    }
  };

  const handleResume = async (req: IncomingMessage, res: ServerResponse, runId: string): Promise<void> => {
    const runs = options.runs;
    if (runs?.resume === undefined) {
      missing(req, res, RUNS_UNAVAILABLE);
      return;
    }
    if (!isRunId(runId)) {
      missing(req, res, { code: 'run_not_found', message: 'No run has this id.' });
      return;
    }
    let body: unknown;
    try {
      body = await readJson(req);
    } catch (error) {
      if (error instanceof BodyProblem) {
        refuse(req, res, error.status, error.error);
        return;
      }
      throw error;
    }
    // Only the five fields of the request are read; a path, a flag or a file name in the body is ignored (AC-32).
    const step = fieldOf(body, 'step');
    const confirmedHash = fieldOf(body, 'confirmedHash');
    const fullAccessConfirmedHash = fieldOf(body, 'fullAccessConfirmedHash');
    const confirmed = fieldOf(body, 'confirmed');
    const rerunAcknowledged = fieldOf(body, 'rerunAcknowledged');
    const bad = (message: string): void => refuse(req, res, 400, { code: 'bad_request', message });
    if (typeof step !== 'string' || !STEP_NAME.test(step)) {
      bad('The request does not name a step.');
      return;
    }
    const isHash = (value: unknown): value is string | undefined =>
      value === undefined || (typeof value === 'string' && CONTENT_HASH.test(value));
    if (!isHash(confirmedHash) || !isHash(fullAccessConfirmedHash)) {
      bad('The confirmation sent is not one this server gave.');
      return;
    }
    if (confirmed !== undefined && !isConfirmedList(confirmed)) {
      bad('The confirmations sent are not ones this server gave.');
      return;
    }
    if (rerunAcknowledged !== undefined && typeof rerunAcknowledged !== 'boolean') {
      bad('The acknowledgement sent is not true or false.');
      return;
    }
    try {
      const started = await runs.resume(runId, {
        step,
        ...(confirmedHash === undefined ? {} : { confirmedHash }),
        ...(fullAccessConfirmedHash === undefined ? {} : { fullAccessConfirmedHash }),
        ...(confirmed === undefined ? {} : { confirmed }),
        ...(rerunAcknowledged === undefined ? {} : { rerunAcknowledged }),
      });
      log.info('server.runs', 'resume requested', { runId, startId: started.startId });
      sendJson(res, 202, started);
    } catch (error) {
      const answer = isRunControlError(error) ? resumeRefusal(error) : undefined;
      if (answer === undefined) {
        throw error;
      }
      log.info('server.runs', 'resume refused', { runId, code: answer.error.code });
      sendError(res, answer.status, answer.error);
    }
  };

  const handleStop = async (req: IncomingMessage, res: ServerResponse, runId: string): Promise<void> => {
    const runs = options.runs;
    if (runs === undefined || !isRunId(runId)) {
      missing(req, res, { code: 'run_not_found', message: 'No run has this id.' });
      return;
    }
    const stopped: StopRunResponse | undefined = runs.stop(runId);
    if (stopped === undefined) {
      if ((await source.find(runId)) === undefined) {
        missing(req, res, { code: 'run_not_found', message: 'No run has this id.' });
        return;
      }
      // The server never signals a process it does not own (AC-09).
      refuse(req, res, 409, {
        code: 'not_started_here',
        message: 'This run was not started from this page, so it cannot be stopped here.',
        nextAction: 'Stop it where it was started, with Ctrl+C.',
      });
      return;
    }
    log.info('server.runs', 'run stop requested', { runId, state: stopped.state });
    sendJson(res, stopped.state === 'stopping' ? 202 : 200, stopped);
  };

  const handleSettings = async (req: IncomingMessage, res: ServerResponse, path: string): Promise<void> => {
    const backend = options.loggingSettings;
    if (backend === undefined) {
      missing(req, res, {
        code: 'settings_unavailable',
        message: 'This server does not offer the settings.',
      });
      return;
    }
    if (req.method === 'GET') {
      sendJson(res, 200, described(await backend.read()));
      return;
    }
    let body: unknown;
    try {
      body = await readJson(req);
    } catch (error) {
      if (error instanceof BodyProblem) {
        refuse(req, res, error.status, error.error);
        return;
      }
      throw error;
    }
    if (path === SETTINGS_CHECK_PATH) {
      // What saving would say, without saving: the page checks a draft as the person types.
      const checked: LoggingSettingsCheckResponse = {
        problems: resolveLoggingSettings(fieldOf(body, 'logging')).problems,
      };
      sendJson(res, 200, checked);
      return;
    }
    if (path === SINK_TEST_PATH) {
      const checked = resolveLoggingSettings({ sinks: [fieldOf(body, 'sink')] });
      const sink = checked.settings.sinks[0];
      if (checked.problems.length > 0 || sink === undefined) {
        refuse(req, res, 422, {
          code: 'invalid_settings',
          message: 'This sink cannot be tested until its problems are fixed.',
          problems: checked.problems.map((p) => p.replace(/^sinks\[0\]\./, '')),
        });
        return;
      }
      const result = await backend.test(sink);
      log.info('server.settings', 'a test record was sent', { sink: sink.type, ok: result.ok });
      sendJson(res, 200, result);
      return;
    }
    const checked = resolveLoggingSettings(fieldOf(body, 'logging'));
    if (checked.problems.length > 0) {
      refuse(req, res, 422, {
        code: 'invalid_settings',
        message: 'The settings were not saved: fix the problems shown.',
        problems: checked.problems,
      });
      return;
    }
    let saved: LoggingSettingsState;
    try {
      saved = await backend.save(checked.settings);
    } catch (error) {
      log.info('server.settings', 'the settings could not be saved', {
        reason: error instanceof Error ? error.message : String(error),
      });
      refuse(req, res, 409, {
        code: 'not_saved',
        message:
          'indaba.config could not be written. It may not be valid YAML, or the folder may be read-only.',
        nextAction: 'Run indaba settings in a terminal to see why.',
      });
      return;
    }
    log.info('server.settings', 'the logging settings were saved', { sinks: saved.settings.sinks.length });
    sendJson(res, 200, described(saved));
  };

  const stream = async (
    res: ServerResponse,
    what: Readonly<Record<string, string | number>>,
    run: (signal: AbortSignal) => Promise<void>,
  ): Promise<void> => {
    const controller = new AbortController();
    open.add(controller);
    res.on('close', () => controller.abort());
    log.info('server.stream', 'stream opened', what);
    try {
      await run(controller.signal);
    } finally {
      open.delete(controller);
      // Ended means the run ended and the server said so; dropped means the page went away or the server closed.
      log.info('server.stream', 'stream closed', { ...what, ended: !controller.signal.aborted });
    }
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!hostAllowed(req.headers.host, port)) {
      refuse(req, res, 421, {
        code: 'host_not_allowed',
        message: 'This server answers only to its own address.',
      });
      return;
    }
    let path: string;
    try {
      path = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      refuse(req, res, 400, { code: 'bad_request', message: 'The address is not valid.' });
      return;
    }
    const allowed = methodsOf(
      path,
      options.loggingSettings !== undefined,
      options.runs !== undefined,
      options.workflowStore !== undefined,
      options.workflowEditor !== undefined,
      options.registry !== undefined,
      options.assistant !== undefined,
    );
    if (!allowed.includes(req.method ?? '')) {
      res.setHeader('Allow', allowed.join(', '));
      refuse(req, res, 405, {
        code: 'method_not_allowed',
        message:
          allowed.length === 1 && allowed[0] === 'GET'
            ? 'This server only reads.'
            : 'This address does not take that.',
      });
      return;
    }
    // A write must come from the page itself: a browser names the page that sent it, and another one is refused even
    // with the token (which another page cannot have; this is a second lock on the same door).
    if (req.method !== 'GET' && !originAllowed(req.headers.origin, port)) {
      refuse(req, res, 403, {
        code: 'origin_not_allowed',
        message: 'Only the page of this server can make changes.',
      });
      return;
    }
    if (path === API || path.startsWith(`${API}/`)) {
      await handleApi(req, res, path);
      return;
    }
    const file = await readStatic(options.staticDir, path);
    if (file === undefined) {
      missing(req, res, NOT_FOUND);
      return;
    }
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': file.type,
      'Content-Length': file.body.length,
      'Cache-Control': 'no-cache',
    });
    res.end(file.body);
  };

  const server: Server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      // A fault of the server, not of the request: `error`, so the person sees it, with what the error said. The
      // response names no path; the record may, because it stays on this machine and passes the redaction.
      log.error('server.http', 'request failed', {
        method: req.method ?? '?',
        path: loggedPath(req.url),
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      });
      if (!res.headersSent) {
        sendError(res, 500, { code: 'internal', message: 'The server could not answer this request.' });
      } else {
        res.end();
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, options.host ?? '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  port = (server.address() as AddressInfo).port;
  // The address without its token: the token is the one thing a log must never hold.
  log.info('server.http', 'server started', {
    address: `http://127.0.0.1:${port}/`,
    roots: options.roots.length,
  });

  return {
    url: `http://127.0.0.1:${port}/#token=${token}`,
    port,
    close: async () => {
      // The runs first, while the page can still be told nothing new: cancel, a bounded wait, then the trees (AC-11).
      if (options.runs !== undefined) {
        try {
          await options.runs.stopAll();
        } catch (error) {
          log.error('server.runs', 'the runs could not all be stopped', {
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      // Cancels the calls in flight and removes the folders of the sessions.
      try {
        await options.assistant?.close();
      } catch (error) {
        log.error('server.assistant', 'the assistant sessions could not all be closed', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
      await new Promise<void>((resolve) => {
        for (const controller of open) {
          controller.abort();
        }
        server.close(() => {
          log.info('server.http', 'server stopped', { port });
          resolve();
        });
        server.closeAllConnections();
      });
    },
  };
}
