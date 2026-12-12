# API surface: quick run

> Stage 3. C-01 to C-12 are confirmed. The exports of the `read` check were added on 2026-11-30, before their code.
> On 2026-12-04, before slice 2 was written, C-10 was revised: `ModelIgnoring` and `isModelIgnoring` are dropped, the
> problem `acp_agent` and the two constants are added. After the review debate of slice 2 (2026-12-04), `bad_timeout`
> is added: a timeout that is not a whole number from 1 to 86400.

## Command line (`indaba`)

`indaba quick <goal>`

| Option | Default | Meaning |
| :--- | :--- | :--- |
| `--agent <runner>[:<model>]` | none, required | repeatable; one is a single step, several debate |
| `--goal-file <path>` | absent | the goal from a file in the project, instead of the argument; giving both is a usage error |
| `--file <path>` | none | repeatable; files in the project the agents read first |
| `--permissions <level>` | `read` | `read`, `edit` or `full` (C-11) |
| `--write <glob>` | none | repeatable; what may be changed; required by `edit`, refused otherwise (C-11) |
| `--plan` | off | show the preview and start nothing |
| `--save <file>` | absent | write the workflow text; an existing file is not overwritten. With `--plan`, only save and show |
| `-w, --workdir`, `--timeout`, `--tui`, `-v`, `--plugin`, `--allow-full-access`, `--confirm`, `--discussion-dir`, `--log-level`, `--log-dir` | as `run` | the same meaning; `--timeout` limits each call, in a debate too |

`--permissions` here chooses the level; on `run` it lowers the levels a file wrote.

Exit codes as `indaba run`; 2 for a usage error, before anything exists.

**Output (slice 4, AC-18, AC-19).** With one agent and without `--tui`, what the agent writes to its output is printed
on standard output between the step's state lines, without `-vv`. With several agents it is not printed, as before (a debate's
calls do not reach the terminal at any verbosity). Streamed output that `run` and `quick` print (not the `--tui`
dashboard) is redacted and appears a line at a time. No option, export, workflow field,
event or attribute changes. Semver: a changed default, so breaking: a minor below 1.0. A script that reads the standard
output of a one-agent `quick` now finds the reply there.

The step is named `quick_<8 hex>`, so a debate's transcript is `.indaba/artifacts/quick_<8 hex>.transcript.md` and is
never overwritten. With `--tui`, the workflow that runs is written to `.indaba/quick/<step id>.workflow.ai.yml` first and
started as `indaba run` in the dashboard.

Several agents at `edit` or `full` are a usage error (C-11).

## `@indaba/core`

```ts
export interface QuickAgent {
  readonly runner: string;
  /** Absent: the runner's own default. */
  readonly model?: string;
}

export interface QuickRunRequest {
  readonly stepId: string;
  readonly goal: string;
  readonly agents: readonly QuickAgent[];
  readonly files: readonly string[];
  readonly level: PermissionLevel;
  readonly write: readonly string[];
  readonly timeoutSeconds?: number;
}

export type QuickProblem =
  | { readonly code: 'no_goal' | 'no_agent' | 'write_needed' | 'write_refused' | 'debate_must_read' }
  | { readonly code: 'bad_agent'; readonly value: string }
  | { readonly code: 'shell_agent' | 'acp_agent' }
  | { readonly code: 'bad_timeout'; readonly value: number }
  | { readonly code: 'reference'; readonly field: 'goal' | 'file'; readonly value: string };

export type QuickAgentResult = { readonly agent: QuickAgent } | { readonly problem: QuickProblem };
export function parseQuickAgent(text: string): QuickAgentResult;

/** The workflow as plain data in the shape of the file, or everything that is wrong with the request. */
export type QuickWorkflowResult =
  | { readonly document: Readonly<Record<string, unknown>> }
  | { readonly problems: readonly QuickProblem[] };
export function quickWorkflow(request: QuickRunRequest): QuickWorkflowResult;

/** The workflow name a quick run writes, and the instruction a debate's goal ends with (AC-10). */
export const QUICK_WORKFLOW_NAME: string;
export const QUICK_DEBATE_INSTRUCTION: string;
```

## `@indaba/engine`

```ts
/** The YAML text of a document from `quickWorkflow`. */
export function quickWorkflowText(document: Readonly<Record<string, unknown>>): string;

/** What a step at `read` is compared with. Made by `StepExecutor.baseline` and given back to it. */
export class ReadBaseline {}

class StepExecutor {
  /**
   * The working tree before a step at `read` runs; absent for any other step and outside a git repository. `earlier` is
   * the baseline of an attempt that failed the check: what changed then is still held against the step. Throws
   * `WorkspaceError` when there is a repository and it cannot be read.
   */
  baseline(step: StepDefinition, workdir: string, earlier?: ReadBaseline): Promise<ReadBaseline | undefined>;
  /**
   * With a baseline, the implied scope guard of a `read` step judges only what changed since. Without one it judges the
   * whole tree, and outside a git repository it is not run.
   */
  validate(step: StepDefinition, workdir: string, baseline?: ReadBaseline): Promise<StepOutcome>;
}

interface StepRunOptions {
  /** The step's baseline, so that the engine's own writes during the step are not held against it. */
  readonly baseline?: ReadBaseline | undefined;
}

/** Ids of the steps at `read` whose result nothing will check, because `projectDir` is in no git repository. */
export function uncheckedReadSteps(workflow: WorkflowDefinition, projectDir: string): Promise<readonly string[]>;
```

## Workflow file

No new field. Changed meaning, **breaking**:

| Written | Before | After |
| :--- | :--- | :--- |
| `permissions.level` on a debate step | not passed to any participant | passed to every participant's runner; refused when one cannot hold it |
| a step at `read`, in a tree that already had changes | fails | passes when the step changes nothing (C-09) |
| a step at `read`, outside a git repository | fails | runs; `plan` and the start of the run say nothing checks it (C-09) |
| `--permissions <debate step>=<level>` | a usage error | lowers the level the debate step wrote; still an error for one with no level |
| a debate participant refused a permission: the notice is in a reply with no reply keyword, or there is no reply and it is in the error output (a runner that recognises it, below `full`) | its text, or nothing, was a proposal | it fails with a fixed reason, as a participant whose runner failed (C-12) |

## Events and span attributes

No new name. The `indaba.permissions.*` attributes now appear for the participants of a debate with a written level.
Nothing marks a run as a quick run.

## Semver classification

A new command and new exports are a minor. The changed meaning above is breaking, which below 1.0 takes the next minor
and is labelled in the changelog.
