# API surface: quick run

> Stage 3. A contract for C-01 to C-08; the parts marked C-09 to C-11 wait for their confirmation.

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
  | { readonly code: 'shell_agent' }
  | { readonly code: 'reference'; readonly field: 'goal' | 'file'; readonly value: string };

export type QuickAgentResult = { readonly agent: QuickAgent } | { readonly problem: QuickProblem };
export function parseQuickAgent(text: string): QuickAgentResult;

/** The workflow as plain data in the shape of the file, or everything that is wrong with the request. */
export type QuickWorkflowResult =
  | { readonly document: Readonly<Record<string, unknown>> }
  | { readonly problems: readonly QuickProblem[] };
export function quickWorkflow(request: QuickRunRequest): QuickWorkflowResult;

/** Set by a runner that does not pass a request's model on (C-10). */
export interface ModelIgnoring {
  readonly ignoresModel: true;
}
export function isModelIgnoring(runner: Runner): runner is Runner & ModelIgnoring;
```

## `@indaba/engine`

```ts
/** The YAML text of a document from `quickWorkflow`. */
export function quickWorkflowText(document: Readonly<Record<string, unknown>>): string;
```

## Workflow file

No new field. Changed meaning, **breaking**:

| Written | Before | After |
| :--- | :--- | :--- |
| `permissions.level` on a debate step | not passed to any participant | passed to every participant's runner; refused when one cannot hold it |
| a step at `read`, in a tree that already had changes | fails | passes when the step changes nothing (C-09) |

## Events and span attributes

No new name. The `indaba.permissions.*` attributes now appear for the participants of a debate with a written level.
Nothing marks a run as a quick run.

## Semver classification

A new command and new exports are a minor. The changed meaning above is breaking, which below 1.0 takes the next minor
and is labelled in the changelog.
