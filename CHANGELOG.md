# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows
[semantic versioning](https://semver.org/spec/v2.0.0.html).

A changed default is treated as a breaking change even though nothing fails to type-check: the
consumer's code stays green and their runs behave differently, which is exactly what makes it worth
a major. Until 1.0, a breaking change takes the next minor and is labelled as such. The workflow
file schema, the command line, emitted events and span attribute names are part of the public
surface.

The first published version is `0.1.0-alpha.0`, a preview of the packages named under "The TypeScript
port". The PHP prototype that preceded them was never published.

## [Unreleased]

### Fixed

- The `acp` runner no longer runs two agent messages together on one line. It starts a new line when text follows a new
  tool call or carries a new message id, so that a reply tag such as `AGREEMENT:` is read at the start of its line.

## [0.10.0-alpha.0] - 2027-01-02

The fourteenth preview, published under the `next` tag. It resumes a failed or escalated run, lets a step require a reply
that a program can read, keeps each agent call's reply, asks for a workflow's inputs and redesigns the terminal app. It
fixes two security problems: a stored reply could keep a secret behind a repeated JSON key, and a link in a parent folder
could lead a write out of the working directory. **It holds breaking changes**, and the entries marked "breaking" below
describe them. `indaba`'s optional peer range for `@indaba/server` is now `>=0.10.0-alpha.0`.

### Added

- **Resume over the local server** (`specs/resume-run`, release R2, minor; track `feature`). `indaba ui` serves
  `POST /api/v1/runs/{id}/resume`, `GET /api/v1/runs/{id}` answers whether the run can be resumed, and the run list names
  `resumedFrom` and `resumedBy`. The contract version is `1.14.0`. `RunControl` takes two optional members,
  `resumeOffer` and `resume`, and `indaba resume` accepts `--source-path`. The page has no buttons for it yet. It verifies the seal of a run as the command line does (`records_unverified`).

### Changed

- **Breaking: a retry no longer runs completed side branches again** (`specs/resume-safety`, minor before 1.0; track
  `feature`). `on_failure` with `retry_step` resets the target, the steps on the way to the failed step and the failed
  step; a completed step off that way keeps its result (new root span event `indaba.step.kept`). The reason of a reset is
  now `retry of <step>: it failed and sends the work back to <target>` when the target is another step.
- **Breaking: `indaba resume` refuses records it cannot verify** (`records_unverified`). A failed or escalated run is
  sealed with a key outside the project; `--trust-records` continues without a matching seal, which is needed for runs
  made before this change. The declared outputs of completed steps are part of the seal, and an edited one is named. A resume
  plan says when the run was already resumed. A resume plan now lists the files the restored changes write and the reused steps a retry
  could run again.

### Fixed

- **A stored reply no longer keeps the earlier value of a repeated key** (track `fix`). Such a reply was saved as it came
  under `.indaba/replies/`, including a secret that parsing had discarded before redaction.
- **A path behind a symbolic link is confined before its file exists** (track `fix`). A link in a parent folder could lead
  a write, such as a stored reply, out of the working directory.
- **A run started from the web page can be resumed** (track `feature`). Such a run recorded the temporary copy it was run
  from as its workflow file, so a resume could not find it. It now records the workflow file. A run that the page started
  before this change still has to be resumed with `indaba resume <run-id> <file>`.
- **Starting a workflow with inputs** (track `fix`). The web page no longer sends a choice the file stopped offering, keeps
  the confirmations when the answers are changed, and offers to change the answers after a start that failed before its
  run. While that next try is pending, the page no longer lets the person leave and then be pulled back by the reply. In the terminal, the note about changed inputs is shown once and no longer claims a change when nothing was asked,
  and an input named `constructor` no longer distorts the form's header. `docs/web-view.md` no longer lists the form as
  missing.
- **Gaps in resuming a run** (`specs/resume-run`, minor; track `feature`). A run whose worktree cannot be recorded is now refused
  instead of resumed without its changes. The first guard baseline of a step survives a chain of resumes, also through one
  in which the step never started (new root span attribute `indaba.run.resume.baselines`). The landing index, folder and
  patches are refused, and no landing is written, when a link leads them out of the project. The refusals
  `landing_missing`, `landing_damaged` and `recorded_before_resume` name the step, and `workflow_invalid` lists the
  problems of the file.

### Added

- **Resume a failed or escalated run** (`specs/resume-run`, release R1; a major that below 1.0 takes the next minor;
  track `feature`). `indaba resume <run-id>` continues from the step that stopped the run, as a new run linked to the old
  one; `--check` says whether it would, and `indaba run` gains `--source-path`. Runs now record digests of the workflow
  and of each step, the base commit, and what each step added to the worktree (`.indaba/runs/`, removed when the run
  completes). Runs made by earlier versions cannot be resumed.

- **A step can require a reply a program can read** (`specs/reply-check`, a major that below 1.0 takes the next minor;
  track `feature`). The new guard
  `reply_is_json`, with an optional `keys` list, fails a step whose reply is not one JSON object with those keys, and
  `on_failure` can ask again with the reason. Every checked reply is kept under `.indaba/replies/<trace id>/`, and the
  step span names it in `indaba.reply.path`. The review example's `verify` step uses it. New: `checkJsonReply`,
  `JsonReplyCheck`, `MAX_JSON_REPLY_CHARS`, `ReplyIsJsonGuard`, `ReplyUnderCheck`, `Guard.readsReply`, a third
  `context` argument of `Guard.check`, `GuardCheckContext.reply`, `GuardDefinition.keys`, `GuardType.ReplyIsJson`,
  `ExplainedGuard.keys`, `GuardRegistry.readsReply`, `StepOutcome.replied` and `StepOutcome.reply`.

- **Each agent call keeps its whole reply and what it read** (`specs/agent-call-records`, minor; track `feature`).
  Under `.indaba/traces/<traceId>.calls/`, redacted and bounded: the reply, past the 4096-character limit of
  `events.jsonl`, and the file reads, searches and shell commands that `claude-code`, `antigravity` and `acp` agents
  report. Other runners record `unknown`. New: `RunResult.toolCalls`, `partial`, `outputUnreadable`,
  `ToolCallReport`, `ToolCallRecord`, `MAX_TOOL_CALLS`, `CallRecordWriter`, `StepExecutorOptions.callRecords` and the
  `indaba.reply.*` and `indaba.tools.*` span attributes. No command line of any tool changed.
  `.indaba/traces` now holds a folder beside the files, so a script that reads every entry there has to skip it.
- **A benchmark of five pull-request review setups on historical commits** (`examples/review-benchmark/`, `docs/review-benchmark.md`, track `chore`).
  Compares one reviewer against four multi-agent setups (`team`, `mixed` pairing Claude Code with JetBrains Junie over
  ACP, `debate`, and mechanically byte-balanced `sharded`) across four historical commits with 14 later-fixed defects
  and one unseeded recent commit, reading native `.indaba/replies/` and trace spans. Records the 25-run audited series
  (debated across three audit rounds with Claude Code), the prompt-leakage regression test, the ACP message-chunk
  boundary finding with Junie, and the defects uncovered in `6abb925`.
- **Home and the web page ask for a workflow's inputs** (`specs/tui-run-inputs`, minor; track `feature`). A workflow
  that declares `inputs` can now be started from Home, the workflow list, Run again and the web Run panel. Every declared
  input is asked, an empty answer keeps its default, and a refused value is shown with its question. New in the web
  contract (1.13): `WorkflowSummary.inputs`, `StartRunRequest.inputs`, `WorkflowInputView`, `InputProblemView` and the refusal
  `inputs_invalid`; in `@indaba/tui`, `FormField.default` and earlier answers in `initialForm`. `POST /api/v1/runs`
  accepts a body of up to 256 KiB.
- **`write_file`: a step that writes one file from a model without tools** (`specs/single-file-write`, minor; track
  `feature`). The prompt is that of a task packet v1, the reply is the file, and the engine writes it atomically inside
  `permissions.fs.write`. New: `StepDefinition.writeFile`, `WriteFileSpec`, `TaskPacket`, `readTaskPacket`,
  `packetDigestInput`, `parseFileReply`, `failureTail`, `isForbiddenWriteTarget`, `RunResult.truncated`, the setting
  `write_file.packet` of `plan --explain`, and the step span attributes `indaba.write.*`. The OpenAI-compatible runners
  mark a reply cut off at its length limit.

### Changed

- **The review example's verifier lists what it did not check** (patch; track `chore`; `examples/review/`, `docs/cookbook-review.md`). Every surviving finding carries `unchecked`, so doubt stays visible on a finding that is confirmed. Nothing a consumer installs changes.
- **The review example's verifier keeps what it cannot check** (patch; track `chore`; `examples/review/`, `docs/cookbook-review.md`). A finding whose code the verifier could not read or check stays in `findings` with the status `unverified`, and every rejection names the lines that were read. Nothing a consumer installs changes.
- **The review example's verifier reports what it rejected** (patch; track `chore`; `examples/review/`, `docs/cookbook-review.md`). The verifier now replies with a JSON object: `findings` holds what survived, and `rejected` holds every dropped finding with a reason. Nothing a consumer installs changes.
- **Breaking: the cost a runner reports replaces the built-in price** (major, released as a minor below 1.0; track
  `feature`). `indaba.cost.usd` used to hold the figure from the pricing table when the model was in it. The new span
  attribute `indaba.cost.source` says `reported` or `pricing_table`, and is absent when the cost is unknown.
- **Home says what it does not know.** A run whose calls have no price reads `unknown` instead of `$0.00+N unpriced`, and
  a partly priced one reads `at least $X.XX (N unpriced)`.
- **Breaking (0.x): the terminal app is redesigned** (`specs/tui-redesign`). Every screen now fills the terminal on its
  alternate screen, with framed panes from 12 rows up, so the scrollback is left as it was. `alternateScreen: false` on the
  options of `run`, `watch`, `runDashboard`, `editLoggingSettings` and `collectInputs` keeps the old place of drawing.
- **Breaking (0.x):** `indaba watch --plain` and the app mark a completed step or run `√` and a failed one `×` (before `✔`
  and `✖`), because the old marks took more than one cell on Windows Terminal. Some board marks changed for the same reason.
- **Breaking (0.x):** the exported state, flow and layout types of `@indaba/tui` have new members.
- The dashboard opens on the running step, else the last failed or escalated one, and follows it until a key is pressed.

### Added

- **The `openrouter` runner reports what OpenRouter charged** (minor). A BYOK call stays unpriced, because OpenRouter's
  `cost` is then only its fee. `OpenAiCompatibleRunnerOptions.reportsCost` is off for other servers.
- Home: figures for active runs, runs needing attention and the last seven days; state and workflow filters and a search;
  step, duration, goal and the reason of a partial cost; `R` to run a workflow again.
- Dashboard: one tab per attempt with the calls of that attempt, search and wrapping of output, the failure policy of a
  step, and the cost of the run step by step.
- Workflow lists: file paths, tags and filters; starting a workflow from the Workflows screen; bulk project, tags and hide.

### Fixed

- **A run that did not start now says why.** Home, the workflow list and the web page showed only the first line of the
  refusal, such as `The workflow did not start:`, and dropped the lines that named the missing inputs (track `fix`).
- **The documented debate command runs** (track `chore`; `README.md`, `docs/getting-started.md`, the home page and its social card). The pages showed `indaba quick` with `--agent claude-code --agent codex`, which exits with code 2 because `codex` cannot hold the default level `read`. They now name `claude-code` twice, and a test runs each documented `quick` command with `--plan`.
- A one-row divider between the panes, list columns capped at 32, doubly cut rows and key lines longer than the screen.

## [0.9.0-alpha.0] - 2026-12-24

The thirteenth preview, published under the `next` tag. It redesigns the Runs, run, Workflows and Graph screens of the web
view, and it starts a new workflow from a goal with the assistant beside it. **It holds breaking changes**: a debate now
stops when a participant cannot run, and the workflow assistant now offers the models it finds without an
`assistant.yml`. The entries marked "breaking" below describe them. `indaba`'s optional peer range for `@indaba/server`
is now `>=0.9.0-alpha.0`.

Documentation: what the API, CLI and ACP connections can and cannot do (`docs/runners.md`, README, the docs index, the site's landing page and runners tile).

### Fixed

- **Five defects of the web view** (patch; track `fix`). Turning **Grid** off in the workflow editor leaves no dots. The
  expanded canvas has the **Layout** control. After the direction changes or the canvas is expanded, the canvas pans
  sideways to the selected step when it would be cut off (a step far down a tall graph can still be out of view). The expand button no longer reports a pressed state next to its changing label. An
  attempt tab of a step shows the status symbol as well as the coloured dot.

### Added

- **A draft specification for native Indaba Spec Kit support** (track `feature`; `specs/spec-kit-native`). It describes how
  Indaba could generate the kit's skeleton and read its services, contracts, invariants and changes. The support is
  optional and free of charge, and other specification kits keep working. Nothing is implemented, so nothing a consumer
  installs changes.
- **A Graph screen that reads better** (minor; track `feature`; `specs/work-graph-screen-redesign`). The header is one
  row with the title, the counts of commits, files and packages, the search and **Show as list**. Names never run upside
  down. The outer ring is one arc per feature, as long as its number of files, and single files appear when you zoom in
  or select a feature. **Color by** offers Package, Activity / Hotspots and Recorded vs Guessed, and the browser
  remembers it. Folded groups have a muted fill and a dashed border. Selecting a node washes its wedge, steps the rest
  back and draws curved dashed lines to the features it changes together with. The side pane has the tabs **View** and
  **Rules** and an **Inspect** section, and the legend and the zoom controls are one bar each. `@indaba/core` adds
  `labelPlacement` and `fileArcs`; nothing in the HTTP resource, the CLI or the workflow file changes. The three
  screenshots `docs/assets/work-graph-overview.png`, `work-graph-feature.png` (dark) and `work-graph-light.png` are
  new captures of the built web view, taken with headless Chrome on this repository's history, and the captions in
  `docs/work-graph.md` and the alt text in the README describe them.
- **The page of a run, redesigned** (minor; track `feature`; `specs/run-details-redesign`). The header has **Edit workflow**
  (it opens the editor on its Graph tab), **Run again** (the same questions as **Run a workflow**; its tooltip says that the inputs of earlier runs are not replayed) and, for a running run, **Stop run**; the run id is cut to eight characters with a **Copy** button, and a running
  duration pauses while the tab is hidden. The step graph can be collapsed (kept in the browser only), is as tall as its rows
  and labels a retry route "If fails: retry (up to N times)". A step that ran more than once shows its tries as tabs, the
  latest or the failing one first, with only that try's commands and output on the page. The output is in a box of at most
  560 px with search, wrap, copy and expand, cut at 5,000 lines with the count said. The step list and the cost stay in
  view in a second column on a wide screen; the step list shows a "3 tries" badge and opens the tries of the selected
  and the failed steps; the cost card explains a partial or unknown total in words and draws a bar for each known share,
  none for an unknown one, and no longer shows a budget. No published option, event or attribute changes, and `RunnerView` gains the optional
  `label` (the span's `indaba.label`, cleaned and cut at 200 characters, so the web contract version is not raised for it, as for
  `requestedModel`), and the command table shows it as the command, with the runner beside it. No dependency added. The screenshots `docs/assets/web-view-run-dark.png` and `web-view-run-light.png` are new captures of the built page in Chrome (1280 by 1140 pixels, with no mouse pointer), and the alt text and caption in the README and `docs/web-view.md` describe the new screen.
- **A Runs screen that says which run needs you** (minor; track `feature`; `specs/runs-screen-redesign`). A strip shows
  the active runs, the runs that need attention, the success rate of the last seven days and their cost, which reads "at
  least" or "unknown" instead of inventing a number. Pills, a workflow dropdown and a search filter the list. Each row
  shows the step a running, failed or escalated run is at, a duration that counts up while it runs, the whole run id on a
  **Copy** button, and **Stop** or **Run again**. `RunSummary` gains the optional `endedAt`, `stoppedAt` and `goal` (web
  contract 1.12). Two real screenshots of the screen, taken in headless Chrome from invented runs, `docs/assets/web-view-runs-light.png` and `-dark.png`, are on the web view page and in the README. No run records its goal yet, so the goal line stays empty until the engine writes it.
- **A specification for resuming a failed or escalated run** (track `feature`; `specs/resume-run`). It describes how a run
  could continue from the step that stopped it: what a run must record, how the worktree and the board are restored,
  what happens to the side effects of steps that already completed, and the command, the HTTP resource and the trace
  link a resume would add. Nothing is implemented, so nothing a consumer installs changes.
- **Graph view controls in the web view** (minor; track `feature`; `specs/graph-view-controls`). The Graph tab of the
  workflow editor gains a **Layout** control (**Horizontal** or **Vertical**, kept in the browser only), a horizontal
  layout that wraps a long chain into rows, a canvas toolbar (zoom from 25% to 200%, **Fit**, **Grid**, **Auto-layout**,
  and the keys `+`, `-` and `0`), step cards with a type badge, a subtitle and a command pill, a thicker outline for the
  selected step, and a **New** mark on the steps that the assistant's pending proposal would add. A failure route reads
  "If verify_fixes fails: retry fix (up to 2 times)". The editor's link back leads to **Workflows** or **Runs**,
  whichever the person came from. No published package, workflow field, command or event changes. Documentation: new screenshots of the editor's Graph tab, `docs/assets/web-view-editor-dark.png` and `web-view-editor-light.png`, shown in `docs/web-view.md`.
- **The Workflows screen is easier to use with many files** (minor; track `feature`; `specs/workflows-screen-redesign`).
  Each row shows the path of its file under its name, tags as pills and a state badge. The list has pills for
  **All**, **Valid**, **Has errors** and **Hidden**, a project list, a tag list and a search that also finds a path. Every
  row has **Run**, **Edit** (the Graph tab) and a **More** menu with **View source**, **Duplicate**, **Edit metadata** and
  **Hide from list**, so no row needs selecting first. Checked rows can be given a project, tags or hidden together
  (at most 50 at a time). When the scan stops at its limit, the screen shows a warning with **Scan again** and
  **Import a folder**. The address `/workflows/<id>` accepts `?view=graph` and `?view=source`. The HTTP resources and the
  web contract are unchanged. New real screenshots of the screen, `docs/assets/web-view-workflows-light.png` and `docs/assets/web-view-workflows-dark.png`, are in `docs/web-view.md` and the README.
- **A new workflow from a goal in the web view** (minor; track `feature`; `specs/assistant-goal-first`). **New
  workflow** names a draft, the assistant asks what you want to achieve, and no file exists until **Save**, which never
  writes over one. The assistant stands beside the editor on a wide screen, the graph canvas can be expanded, and the
  panel says that it is working. `@indaba/core` adds `newWorkflowText`, `isWorkflowName` and the two shapes of the new
  resource; `@indaba/server` adds `POST /api/v1/workflows/new` and the optional `WorkflowStore.create` (contract 1.11).
- **An agent of your own for the assistant** (minor; track `feature`; `specs/assistant-own-agent`).
  `indaba settings assistant` accepts `a` and asks for an ACP agent's program and arguments, such as `copilot` `--acp`.
  Before content goes to an agent over ACP, both views say that it may act without asking.
- **A proposal whose plain changes need a high-impact one says so** (patch). "Accept all except high-impact changes"
  failed with "edit 8 is refused: no step has the id …"; it is now disabled with the reason.

### Changed

- **The registry scan skips `.stryker` and `.stryker-tmp`** (minor; track `feature`). A mutation-test run leaves copies of the whole project in
  `.stryker/tmp/` (or `.stryker-tmp/`, StrykerJS's default), and the scan listed every workflow in them, so a project showed each workflow many times. The scan now
  skips that folder as it skips `node_modules` and `.git`, so a project that keeps workflow files under `.stryker` or `.stryker-tmp` no longer
  lists them.
- **The workflow assistant offers the models it finds on your computer** (minor, breaking; track `feature`). It was off
  without an `assistant.yml`; now the panel of `indaba ui` offers `claude`, `agy`, OpenRouter (when its key is set)
  and configured OpenAI-compatible endpoints, with none preselected, and lists other agents it found with the reason they are
  not offered. `indaba settings assistant` saves a choice after you confirm it. Nothing is sent until you confirm. The
  `antigravity` runner can now make a call without tools, by deny rules passed for that run; `agy` can still search the
  web in it, which the confirmation says.

### Changed

- **The review cookbook now starts from a real review** (patch; track `chore`; `docs/cookbook-review.md`, `examples/review/`). The page follows the team review of pull request 260, and `examples/review/pull-request-team.workflow.ai.yml` is its workflow with general areas. `review-output.mjs` now says when the trace shortened the reply it prints. Nothing a consumer installs changes.

### Fixed

- **The workflow assistant now says why a model call gave no answer** (patch; track `fix`). Every failure was shown as
  "The model could not be reached", although a call that ran into its 180 second limit (a large request together with
  the default documentation can take that long with `agy`) had reached the model. The message now names the time limit,
  a stall or the exit code, and still never repeats what the model printed.
- **The workflow assistant now proposes changes with a `claude-code` profile** (patch; track `fix`). The call without
  tools was also put in plan mode, so the model described a plan and no proposal appeared.
- **An `antigravity` call that gives no answer no longer passes its raw event stream on as the answer** (patch; track
  `fix`). When `agy` denied an action and ended with `SUCCESS` and an empty response, the JSON lines became the agent's
  reply, for example in a debate. The call now fails and names what was denied, and a successful empty answer with
  nothing denied stays empty.
- **`indaba ui` without `@indaba/server` now says how to install both packages together** (patch; track `fix`). The
  old advice, `npm install -g @indaba/server`, did not help when `indaba` was run by `npx`, which does not see global
  packages.

### Added

- **The workflow assistant of `indaba ui`** (minor; track `feature`; `specs/workflow-assistant`). In the editor you can describe a change in words and get a proposal for the open draft: a diff, a list of changes in plain words with the assistant's reasons, questions with options and a recommendation (at most five per request), explanations and refusals. You accept all but the high-impact changes, some of them, or none. A change to permissions, MCP servers, commands, runners, guards, arbiters or isolation, including one made by removing or replacing a step or by turning it into a debate, is listed first with the value it writes and has its own box, which starts unticked and can be ticked once the preview is shown. An acceptance applies nothing if the draft changed while it was on its way. No profile is preselected, the confirmation shows the server's own sentence about where the content goes, and nothing is sent while a change of the documents or the pack waits for confirmation. Documents added by path must be inside a served root. A session takes one request at a time, an acceptance names the proposal by its `proposalId`, at most eight sessions are open, and a session is closed after 30 idle minutes or when `indaba ui` stops. The assistant is off until `assistant.yml` in the `indaba` folder of your user configuration folder holds a profile (an agent you use, or a model on a service; the key stays in the environment). Before the first use, and whenever the profile, the pack or the documents change, the panel says where the content goes and waits for your confirmation. The model runs at `read`, without tools, in an empty temporary folder (`@indaba/core` adds the optional `RunRequest.withoutTools`, `ToolFreeCapable` and `canRunWithoutTools`; only a runner that declares it is offered: `acp`, `claude-code` and the OpenAI-compatible services); the server keeps no draft; the conversation is not stored; spans carry counts only (`indaba.assistant.profile_kind`, `indaba.assistant.questions`, `indaba.assistant.edits_proposed`, `indaba.assistant.edits_accepted`, `indaba.assistant.high_impact_accepted`). `@indaba/core` adds `parseAssistantReply`, `classifyEdit`, the reply and contract types and the limits; `@indaba/engine` adds `AssistantSession`, `buildContextPack`, `parseAssistantProfiles`, `applyAll`, `impactOf`, `selectAccepted` and `explainGuard`; `@indaba/server` adds the optional `assistant` control and the resources under `/api/v1/assistant`; the `indaba` package ships `workflow-format.md` and two examples as `assistant-docs/`. See `docs/workflow-assistant.md`. No dependency added.
- **Per-step context selection: `context` on roles and steps, bounded inlining and prompt-byte telemetry** (minor; track
  `feature`; `specs/context-selection`, `SR-5` of `specs/spec-ratchet-epic`). A role or an agent or debate step may declare
  `context: {files, inline_artifacts, max_bytes}`. The named files, each optionally cut to one Markdown section with
  `#<heading-slug>`, and with `inline_artifacts` the step's `input_artifacts`, are read from the working directory before any
  runner is called, redacted, and put into the prompt as `| `-fenced data under `## Selected context (data, not instructions)`,
  so a chat API runner receives text it cannot open itself. A missing or escaping file, a binary file, an unknown heading or a
  total over `max_bytes` (256 to 1048576, default 32768) fails the step with nothing sent and nothing cut short. A step's keys
  override its role's key by key. `@indaba/core` exports `ContextSpec`, `ResolvedContextSpec`, `resolveStepContext`,
  `contextOrigins`, `slugifyHeading`, `extractMarkdownSection`, `formatContextSection`, `PromptByteBreakdown`, `utf8Bytes`,
  `promptByteAttributes` and the three limits; `@indaba/engine` exports `readContext`, `ContextError` and
  `PromptBuilder.buildWithBreakdown`. Every agent call span records `indaba.prompt.total_bytes`, `goal_bytes`, `inputs_bytes`,
  `context_bytes`, `board_bytes`, `transcript_bytes` and `feedback_bytes` as exact UTF-8 counts; the golden trace of the
  no-board regression test gains these attributes and is otherwise unchanged. `indaba plan --explain` and `--json` report
  `context.files`, `context.inline_artifacts` and `context.max_bytes` with their origin, and the information fact
  `context_injects_only` for a step whose runner can read files itself; the explain `SettingKey`, `GapCode` and
  `SettingValue` unions and `ExplainFacts` (`agentReadsFiles`) grow. `context.files` of a `for_each` template may use any
  `${{ item.<field> }}`. **A debate prompt now runs from static to dynamic:** the round number is no longer on line 1 but in
  `## Discussion so far (entering round N)` at the end, round 1 has no discussion section, and `ParticipantCall` gains
  `bytes`. No reply keyword changes.

- **Step fan-out: `for_each` is parsed, checked and expanded by the engine, and the graph extension point exists** (minor;
  track `feature`; `specs/step-fanout`, `SR-4` of `specs/spec-ratchet-epic`). A step may declare `for_each: <artifact
  key>` and use `${{ item.<field> }}` in `goal`, `input_artifacts`, `outputs` and `touches`, but only `${{ item.id }}`
  in `permissions.fs.write` and guard `paths`; the parser refuses an undeclared artifact, a template with no
  `depends_on`, another field in a scope, and an `item` placeholder in a step without `for_each`. `@indaba/core`
  exports `GraphExpander`, `ExpansionContext`, `Expansion`, `validateItems`, `instantiate`, `instanceId`,
  `itemReferences`, `itemFieldsIn`, `templateErrors` and the constants `FANOUT_ITEM_ID`, `MAX_INSTANCE_ID_LENGTH` and
  `DEFAULT_MAX_FAN_OUT`, and `PluginHost` gains `registerGraphExpander` (another implementation of `PluginHost` must add
  it). The engine expands a ready template into one instance per item (second slice, `LiveGraph` in `@indaba/engine`): the
  instances are ordinary steps, a step that depends on the template waits for each of them, a retry of the template reads
  the list again and keeps the instances that are `COMPLETED` with an unchanged item, and `WorkflowEngineOptions` gains
  `graphExpanders`, `maxFanOut` (default 8) and `expanderTimeoutSeconds` (default 30). `indaba run` takes `--max-fan-out <n>`,
  the variable `INDABA_MAX_FAN_OUT` and `parallel.max_fan_out` in `indaba.config` (strongest first, default 8), the resolved
  `parallel` section gains `maxFanOut`, and `indaba plan` names every template. An expansion span `expansion <step>` carries the digest of the list, the count
  and the structure it added (`indaba.expansion.structure`); the run view (`StepStructure.expandedFrom`, `mergeExpansion`),
  the web grid, the terminal dashboard and `indaba watch --plain` show each instance under, or marked `from`, its template.
  The template runs no guard of its own: its guards are copied onto every instance. A template whose instances did not
  all complete when the run ended is `FAILED`.

- **The pure core of the workflow assistant** (minor; track `feature`; `specs/workflow-assistant`, T-01 to T-03).
  `@indaba/core` reads a model's reply as a closed structure (`parseAssistantReply`), decides which proposed edits a
  person must accept one by one (`classifyEdit`), and checks a structured question (`checkQuestion`, from
  `specs/question-contract`). Nothing calls a model yet, and no command or page uses it.
- **The work graph can be turned like a wheel** (minor; track `feature`; `specs/work-graph-turn`). `[` and `]`, Shift
  with the scroll wheel and two buttons turn the picture around the project, and a search turns it towards what it
  found. `0` and **Show the whole graph** also undo the turn.
- **Path ownership (`owners`) routes shared-path changes through an owning role** (minor; track `feature`;
  `specs/path-ownership`, `SR-3` of `specs/spec-ratchet-epic`). A workflow can declare top-level `owners` mapping role
  names to project-relative paths or globs that only the owning role may change directly. Other steps ask owners before
  working via `REQUEST <owner>: <what and why>` lines in parallel intent calls (at most 5 per call; owned paths are
  stripped from `INTENT` and refused in `SPLIT` contracts) or automatically at landing (including single-step runs with
  a limit of 1) where `splitDiffByPaths` splits the owned diff into a `change_request` and pauses the step until
  settled. Owner calls run one at a time per owner in board order, apply owner guards, retry once on out-of-scope
  edits, and answer either with a landed change or `REJECT:` / `INSTEAD:` (contestable once via debate and arbiter
  bounded by `ownership.contest_timeout_seconds` in `indaba.config`, default `900`, measured by an injected `Timer`).
  `@indaba/core` exports `ownerOf`, `roleOwnsPath`, `mayRoleChangePath`, `MAX_REQUESTS_PER_CALL`, `RequestOutcome`,
  `OwnerAnswer`, `parseOwnerAnswer`, `ContestDecision`, `parseContestDecision`, `ownershipIntentInstruction`, `Timer`,
  `ENGINE_ONLY_KINDS`, `OwnershipRequestView`, and the two new `BoardKind` members `ChangeRequest` (`'change_request'`)
  and `RequestAnswer` (`'request_answer'`, engine-written only, exempt from agent board caps and excluded from digests);
  `@indaba/engine` exports `splitDiffByPaths`, `diffPaths`, `SystemTimer`, `DEFAULT_CONTEST_TIMEOUT_SECONDS`,
  `ResolvedOwnership`, `resolveOwnership`, adds `'ownership'` to `PROJECT_CONFIG_SECTIONS`, checks owner-only roles in
  preflight permissions/MCP, emits `indaba.ownership.call` spans (`indaba.ownership.owner`, `indaba.ownership.request`,
  `indaba.ownership.outcome`) and `engine.ownership` structured logs with zero agent text; `indaba plan`, `watch
  --plain`, `@indaba/tui` and `@indaba/web` display owners and open/settled requests. No runtime dependency was added.

- **A `frozen` guard keeps existing tests, fixtures and configs from being weakened while allowing new files** (minor;
  track `feature`; `specs/frozen-guard`, `SR-2` of `specs/spec-ratchet-epic`). A step can declare `type: "frozen"` with
  confined `paths` globs and an optional `waive_from_input` naming a `text` workflow input (`<exact-relative-path>:
  <reason>`, wildcards refused). Before Attempt 1 begins, the engine hashes every pre-existing matched file via streaming
  SHA-256 without calling `git` and persists the `GuardBaseline` under `.indaba/baselines/` across retries, conflict
  resolutions and resumed runs; new files pass, whereas modifying, deleting, moving or replacing a pre-existing matched
  file fails unless waived by input. `@indaba/core` exports `GuardType.Frozen`, `BaselineCapableGuard`,
  `isBaselineCapableGuard`, `GuardBaseline`, `BaselineEntry`, `BaselineEntryKind`, `FrozenWaiver`, `GuardCheckContext`,
  `parseFrozenWaivers`, `diffFrozenBaseline` and `formatFrozenFailure`; `@indaba/engine` exports `FrozenGuard` and
  `GuardCheckOptions` and records `indaba.guard.frozen.baseline_count`, `indaba.guard.frozen.violations` and
  `indaba.guard.frozen.waived` on step spans; `indaba plan --explain` notes `waive_from_input` and `[this step only]`. No
  runtime dependency was added.

### Changed

- **Breaking: a debate stops when a participant cannot run** (major, a minor below 1.0; track `feature`;
  `specs/debate-participant-failed`). Before, a participant whose runner failed was recorded as an ordinary `CRITIQUE`
  holding the whole error, and the debate went on, usually to `max_rounds_exceeded`. Now a failed turn is tried once
  more, and a second failure keeps only the last line of the error (at most 300 characters). When the quorum can no
  longer be met, the step ends at once with the new outcome `participant_failed` and its arbiter is not asked.
  `ConsensusOutcome` gains `ParticipantFailed`, so code that switches over every outcome needs the new case, and
  `AgentMessage` gains an optional `failed` field. A retried call is a call you may pay for.

## [0.8.0-alpha.0] - 2026-12-18

The twelfth preview, published under the `next` tag. It adds the work graph: `indaba graph` and the Graph screen of the
web view show which features changed which files, and you choose how the work is grouped. **It holds breaking changes**
to how the work graph groups commits and to the types of `buildWorkGraph`; the entries marked "Breaking" below describe
them. The work graph was not part of any earlier release, so they matter only to someone who used it from the source
tree. `indaba`'s optional peer range for `@indaba/server` is now `>=0.8.0-alpha.0`.

### Added

- **The Graph screen has one side pane, a period and visible effects** (minor; track `feature`;
  `specs/work-graph-feature-rules`, slice 3b). Grouping, your own rules and the period are in one pane that can be put
  on either side or hidden. What is selected is listed with its count, and a saved rule highlights its feature and says
  how many commits and files moved. `GET /api/v1/graph` takes `since` and `until` (`YYYY-MM-DD`, both included; web
  contract 1.10.0), and `@indaba/server` exports `WorkPeriod`, which `WorkGraphProvider` takes as an optional third
  argument.

### Fixed

- Git run from a folder under a step's temporary folder (`<working directory>/.indaba/tmp`) found the surrounding
  repository, so tests that expect "not a git repository" failed when a gate step ran them. The folder now holds a
  `.git` file that makes git stop there, while a repository created deeper inside still works. The wording of git's
  error there depends on its version.
- A feature made by hand could be missing from the drawn graph, because it was folded into `Other features` when others
  held more commits. It is now always drawn.
- A folder or file rule of the work graph could move far more than it matched, such as a whole first commit for two
  small folders. It now moves only the matching files, and a whole commit only when more than half of its files match,
  so a commit can count in two features. `buildWorkGraph` gives such memberships `paths`.
- Merged branches such as `origin/develop` or `refs/heads/develop` were shown as features. The ref and remote prefixes
  are now removed before the excluded names are compared.
- On the Graph screen, `Save rule` could be out of sight after ticking rows, and the `Releases` choice was hidden in a
  scrolling list. The name box, the next step and `Save rule` now have a place of their own at the bottom of the pane
  from the start, so they never cover a row, and the pane scrolls above them while its lists do not scroll on their
  own. The message after saving says how many files moved and from how many changes. Dashed lines are drawn for the
  circle you point at or select, or all of them on request.

### Changed

- **Breaking: the work graph detects project folders by default and skips non-feature branch and scope names** (major,
  minor below 1.0; track `feature`; `specs/work-graph-feature-rules`, slice 1). **Before:** `buildWorkGraph` grouped
  commits by `Indaba-Feature:` trailer, `specs/<name>/`, merged branch (including `main`, `release/...` and `merge <id>`
  fallbacks), ticket id, conventional commit scope (including `release`, `docs`, `ci`, `deps` and `chore`), and
  `unsorted`, and `WorkRule` / `WorkRuleName` had six members. **After:** `Auto` inspects the live files at `HEAD` across
  four tiers (`packages`, `containers`, `source-folders`, `top-folders`), inserts the `layout` rule between
  `spec-directory` and `merge` when one detected module holds strictly more than half of a commit's module paths, and
  lets excluded merge and scope names fall through to the next rule. `WorkRule` and `WorkRuleName` gain `'layout'`;
  `@indaba/core` exports `WorkGrouping`, `WorkGroupingLayout`, `WorkGroupingReason`, `WorkModuleFolder` and
  `WorkFileModule`; `WorkGraph` gains `grouping` and `moduleFolders`, `WorkMember` gains the optional `fileModules`, and
  `WorkGraphSummary` gains `grouping` (`version` remains `1`). `indaba graph` and the Graph screen show one `Auto
  grouping:` sentence explaining what `Auto` chose, `indaba graph --json` includes `grouping` on `--file` and
  `--feature` responses as well as on the full graph, `@indaba/server` sanitizes `grouping.examples` and raises
  `CONTRACT_VERSION` to `1.8.0`, and `docs/work-graph.md` corrects the trailer example to `Indaba-Feature:` and explains
  how to work with git. No runtime dependency was added.
- **Breaking: you choose how the work graph is grouped, and you can sort it by hand** (major, minor below 1.0; track
  `feature`; `specs/work-graph-feature-rules`, slices 2 and 3). The Graph screen gains the panels **Grouping** (`Auto`,
  specs, folders, packages, releases, and counting a shared commit in each feature) and **Your own rules** (folders, files
  and commits given to a feature, with undo), and `indaba graph` gains `--group` and `--shared`. The choice is saved in
  `.indaba/graph/settings.json`. `WorkRule` and `WorkRuleName` gain `'release'` and `'chosen'`; `WorkGrouping` gains
  `mode`, `shared` and `choices`, `WorkGraphSummary` gains `unsortedCommits` and `WorkGraphResponse` gains `settings` and
  `settingsState`, all required. `@indaba/core` adds `parseWorkSettings`, `filesOfFeature` and the settings types and
  limits, `WorkHistory` gains the optional `tags`, `@indaba/engine` adds `readWorkSettings` and `writeWorkSettings`,
  and `@indaba/server` adds `PUT /api/v1/graph/settings` and raises `CONTRACT_VERSION` to `1.9.0`. No runtime
  dependency was added.

### Fixed

- **An isolated step no longer fails in a project that ignores `.indaba/`** (patch; track `fix`; `specs/parallel-steps`).
  Staging a worktree named `.indaba` in an exclude, which git refuses for an ignored path, so steps that run at the
  same time failed before their first change landed.
- **The graph uses the whole width of a wide screen** (patch; track `fix`; `specs/work-graph-web`). The Graph screen of
  the web view stopped at 1280 pixels; it now takes the window, with a taller picture and a wider details panel.
- **The `+N` node of the graph lists its files** (patch; track `fix`; `specs/work-graph-web`). Selecting it only said
  that more files exist; the details panel now lists every file of that feature that is not in the picture.

### Added

- **The work graph in the web view** (minor; track `feature`; `specs/work-graph-web`). `indaba graph --open`, or the
  Graph link of `indaba ui`, draws the project, its features and their files from git history, with open, focus, search,
  zoom and a list. `@indaba/core` adds `summarizeWorkGraph`, `layoutWorkGraph` and their types; the server adds
  `GET /api/v1/graph` (contract 1.7.0) and starts no process itself. No dependency added.
- **`indaba graph`: which features changed which files** (minor; track `feature`; `specs/work-graph-index`). Read from the
  git history of any repository: the features and their files, the files that change together, `--file`, `--feature`,
  `--since`, `--until` and `--json`. A guessed feature says which rule guessed it. It calls no model, reads no author,
  runs no program the repository configures and refuses a partial clone. `@indaba/core` adds `buildWorkGraph` and its
  queries. No dependency added.
- **Specification for a work graph** (specification only, no code; track `feature`). `specs/work-graph-epic` and its four features specify a graph of a project's features and files built from git history, a radial view of it in the web view, a replay over time, and a layer that links Indaba's runs, costs and decisions to it.

## [0.7.0-alpha.0] - 2026-12-17

The eleventh preview, published under the `next` tag. A credential split across streamed chunks is now redacted before it
is stored or shown, and the dashboard and the web view draw the Markdown that agents write. **Nothing here is labelled
breaking**, but `StepOutput` and `StepThought` now arrive redacted and in whole lines when the engine is given a `redact`
function; the entry below describes it. `indaba`'s optional peer range for `@indaba/server` is now `>=0.7.0-alpha.0`.

### Security

- **A credential split across streamed chunks is now redacted** (track `feature`; `specs/logging`, AC-24 to AC-31). An agent's output and reasoning were redacted a chunk at a time, so a credential cut in two could be stored in `.indaba/traces`, shown by `run --tui`, `watch` and the web view, written to the `debug` log and passed to plugin listeners. The engine now redacts each call's stream, a whole line at a time, before any of them receives it. A value that holds line breaks is also replaced line by line. **A line longer than 64 KiB is left out** of what is shown, stored and dispatched, with a marker, and is not cut into parts; the step's result keeps it. This affects every published release up to `0.6.0-alpha.0`; traces already written are not rewritten, so delete `.indaba/traces` if a credential may be in them.
- **Development tools with published advisories are upgraded** (patch; track `chore`). `vite` goes to 8.3.7 (critical, GHSA-p4f5-76q4-ffq7) and `semver` to 7.8.6 (moderate, GHSA-rfgr-cjwv-66j6). Both are used to build and test Indaba, and no published package gains or changes a dependency.

### Changed

- **Error output of a CLI or shell step waits for a line of standard output to end** (patch). On pipes the two streams share one consumer, and error output landing inside a line could split a credential.
- **What `StepOutput` and `StepThought` carry** (minor, below 1.0). When the engine is given a `redact` function, their text is redacted, has no terminal control sequences and arrives in whole lines, so it no longer matches a runner's chunks and is shown later. Without `redact`, chunks arrive as before. The step's result is unchanged.

### Added

- **An agent's reply is drawn from its Markdown** (minor, below 1.0; track `feature`; `specs/message-rendering`, slice 2 of 4, T-21 to T-24). In the dashboard (`run --tui`, `watch`, `indaba` Home) and in the web view of `indaba ui`, an agent's reply shows headings, bold, italic, code, lists whose wrapped lines continue under the text, quotes, fenced code, rules and links instead of their marks; the output of a shell command is never drawn. `m` in the dashboard and a **Show source** box in the web view switch back to the text as written. A heading has a line under it, so it stands out without colour. `@indaba/tui` adds `Row.segments`, `RowSegment`, `SegmentStyle` and `UiState.source`; `@indaba/engine` re-exports `readMarkdown` and `markdownRunsText`. The web view never turns agent text into HTML, and opens only `http:` and `https:` links, in a new tab, with no referrer. Agents are not told to draw diagrams yet, and a `mermaid` block is shown as code. No dependency added.
- **`createStreamRedactor` in `@indaba/core`** (minor): redaction of text that arrives in chunks.

## [0.6.0-alpha.0] - 2026-12-14

The tenth preview, published under the `next` tag. `indaba quick` with one agent now prints what the agent writes,
streamed output is redacted before it is printed, `w` on Home manages the workflow list, and the `antigravity` runner takes a
long prompt on standard input. **Breaking, hence the minor:** the output of `quick` with one agent now holds the reply; the
entry below has its before and after. `indaba`'s optional peer range for `@indaba/server` is now `>=0.6.0-alpha.0`.

### Changed

- **Breaking: `indaba quick` with one agent prints its reply** (minor below 1.0; track `feature`; `specs/quick-run`, AC-18). It printed only the step states unless given `-vv`, so a run looked as if it had answered nothing. **Before:** standard output held the preview, the step states and the result line. **After:** what the agent writes is there too, as it arrives, between the step states. A script that reads that output now finds the reply in it. A debate is unchanged.
- **Streamed output is redacted** (patch; `specs/quick-run`, AC-19). `run -vv` and `quick -vv` printed what an agent streamed as it came, although credentials are documented as replaced in what Indaba prints. It is now redacted before it is printed, so it appears a line at a time. The `--tui` dashboard is unchanged: it redacts a chunk at a time.
- **A long prompt reaches the `antigravity` runner** (minor, below 1.0; track `feature`; `specs/prompt-on-stdin`, AC-05 to AC-07). The runner put the prompt after `-p`, so a debate's growing prompt hit the Windows command-line limit. It now sends one `stream-json` message on standard input (`--input-format stream-json --output-format stream-json -p=`; `agy -p` reads nothing from standard input), reads the answer and the tokens from the stream's last event and hands the answer to `onOutput` once. Newly reported: the tokens `agy` prints (never a cost; the cache is counted into the prompt tokens and thinking is taken to be inside the output tokens, both inferred from one observation); a status `ERROR`, or a stream with no result event, is a failure even when `agy` exits 0. **Not verified:** where the permission-refusal message appears in the stream. Checked live on Windows with a one-word prompt; a 100,000-character prompt is tested with a fake process, not with `agy`. `codex`, `cursor` and `opencode` still use their arguments.

### Added

- **`w` on Home manages the workflow list** (minor; track `feature`; `specs/tui-workflows`, TUI-5 of `specs/tui-epic`). The list is the registry's, the same as `indaba workflows` and the web view's Workflows screen, and every action is a call to the same control: `x` hides or shows an entry, `e` edits its name, project and tags (an emptied name or project goes back to its default, only what changed is sent), `c` copies it into another folder of the list and lists what to review, `a` adds a folder after showing back the folder the typed path resolved to and how many workflows it holds (`y` adds), `s` looks at every folder again and sums what changed, `d` takes a missing entry, or one added by path, off the list (the file is never deleted), `h` shows or hides the hidden entries (off at the start), `/` filters. A refusal is shown in plain words. The key is absent without a registry control, so Home without one is unchanged. New in `@indaba/tui`: `RegistryControlPort`, `isRegistryControlError`, `openManage`, `reduceManage`, `visibleRegistryEntries`, `buildManageScreen` and the state and event types; `HomeOptions.workflows`; `KeyDef.id` `'workflows'`. New in `@indaba/engine`: re-exports of the registry wire types. `indaba` passes the control with every string cleared of credentials. One `info` record per change, with ids and no free text. No dependency added. **Not done:** `TUI-6` (editing a workflow's content) and, still blocked, `TUI-3` slice 3b and `TUI-4`.
- **`readMarkdown` in `@indaba/core`** (minor, below 1.0; track `feature`; `specs/message-rendering` slice 2, T-20). Reads the Markdown agents write into blocks (heading, paragraph, item with depth and marker, quote, code, rule) and runs (text, bold, italic, code, link), with `markdownRunsText`. Pure, never throws, linear in its input, and keeps unrecognised text as written. Nothing draws it yet: the dashboard and the web view follow in T-21 to T-23, and until then no one sees a change.
- **A cookbook for reviewing every change** (patch; track `chore`; `docs/cookbook-review.md`, `examples/review/`). An agent reviews what is staged in a git hook (`pre-commit`, advisory by default, a refusal only on an explicit `VERDICT: BLOCK` with `INDABA_REVIEW_BLOCK=1`) and each pull request in GitHub Actions, as one `indaba quick` run at `read`; the workflow edits one comment and appends "Reviewed using Indaba" itself, skips fork pull requests and empty or long diffs. `review-output.mjs` reads a single agent's reply from the run's trace, apart from the status lines. The hook was run live; the workflow was parsed but has not run on GitHub. Nothing a consumer installs changes.

## [0.5.0-alpha.0] - 2026-12-09

The ninth preview, published under the `next` tag. `indaba quick` runs one goal, or a debate of several agents, without a
workflow file; a debate's output is shown one call at a time in the dashboard and the web view; and Indaba says when an agent
tool ran another model than the one asked for. **Breaking, hence the minor:** `gen_ai.request.model` is now the model asked for,
a role's `model` now holds for the `acp` and `openclaw` runners, a permission level written on a debate step now holds every
participant, a participant refused a permission now fails, and a step at `read` is judged by what changed during it; each
"Breaking" entry below has its before and after, and `docs/upgrading.md` the steps. `indaba`'s optional peer range for
`@indaba/server` is now `>=0.5.0-alpha.0`.

### Added

- **A script and a workflow that prepare a release** (patch; track `chore`; `scripts/prepare-release.mjs`, `.github/workflows/release-pr.yml`, `.github/workflows/release.yml`). `node scripts/prepare-release.mjs <version>` sets the version in every package and the peer range of `indaba` on `@indaba/server`, cuts Unreleased into a section of its own with the compare links, lists the pages that still name the previous version, and refuses a version that does not raise the minor while Unreleased holds a breaking change. The new `Release PR` workflow runs it and opens the pull request; it needs a `RELEASE_PR_TOKEN` secret, because a pull request opened by `GITHUB_TOKEN` starts no checks. The tag and the approval on npm stay the maintainer's. The release workflow now creates a version with a hyphen as a GitHub prerelease, so an alpha is no longer shown as the latest release. Nothing a consumer installs changes.
- **Indaba says when an agent tool ran another model than the one asked for** (track `feature`; `specs/model-mismatch-notice`). Tried on 2026-12-08: Claude Code at `read` (its plan mode) given `--model haiku` did the work on `claude-sonnet-5-5`. Indaba passes the model you name and does not change the tool; it now shows the difference: a line under the step in `indaba run` and `indaba quick` (at every verbosity), a line marked `!` in the dashboard's output pane and a note in the web view's step panel (under that call's header in a debate), and an `info` log record `engine.model`. Two names match when either appears, as whole parts, in the other (`haiku` in `claude-haiku-5-5`, a dated id and the undated name); Indaba keeps no table of aliases. `@indaba/core` adds `modelsDiffer`, `modelNotices`, `formatModelNotice`, `ModelNotice`, `Tracer.ATTR_RESPONSE_MODEL`, `Tracer.recordModels` and the optional `RunnerView.requestedModel`; `@indaba/engine` re-exports the notice functions. The workflow file gains the architectural rule "Agent tools are used as they are". No dependency added.
- **A debate's output is shown one call at a time** (minor; track `feature`; `specs/message-rendering`, slice 1 of 4). In the dashboard and the web view, each agent call of a debate is a block of its own under a header such as `agent1 · claude-code (sonnet) · round 2 · AGREEMENT`; a step with one call looks as before. `@indaba/core` adds the optional `StepView.blocks` and `StepView.blocksDropped`, `OutputBlockView`, the optional `RunnerView.round` and `RunnerView.participant`, `outputBlockHeaders`, `formatOutputBlockHeader`, `outputBlockBody`, `readReplyTag` and `ReplyTag`, `ParticipantCall` (a third argument of `RunnerParticipantOptions.invoke`, which a two-argument hook still satisfies), and `Tracer.ATTR_MESH_ROUND` and `Tracer.ATTR_MESH_PARTICIPANT`. A debate call's `invoke_agent` span carries the new attributes `indaba.mesh.round` and `indaba.mesh.participant`. `@indaba/engine` adds `MAX_OUTPUT_BLOCKS` (100) and re-exports the new functions; the server cleans the new text fields like the others. The page of `indaba ui` may now import core's pure functions, not only its types; its layers test checks that core imports only itself. No dependency added.
- **Specification for a rich telemetry view** (specification only, no code; track `feature`). `specs/telemetry-epic` and its four features specify a telemetry view of a run, one key (dashboard) or one tab (web view) away: totals, cost and tokens by step, agent, round, participant and attempt, curves over the run's time, a timeline of calls, the cost of retries, a comparison with earlier runs of the workflow, and `indaba telemetry` to export JSON and CSV. One pure function in `@indaba/core` computes every figure, so the two views cannot disagree; an unknown price is shown as unknown, never zero. Clarifications confirmed; plan, tasks and analysis written (planning found that cache tokens must be recorded as parts of the input tokens, never added to them, and added one read-only history endpoint to the local server).
- **Specification for readable agent messages** (specification only, no code; track `feature`). `specs/message-rendering` specifies, for the dashboard and the web view, each agent call's output as a block under a header (participant, runner, model, round, message kind), the common Markdown drawn instead of shown as its marks, the board's notes readable in full, and `mermaid` blocks drawn as diagrams in the web view, with the source one key away. Debate participants will be told to draw diagrams in Mermaid. Four slices; clarifications confirmed.
- **`indaba quick`: one goal, without a workflow file** (minor; track `feature`; `specs/quick-run`, slice 3 of 3). `indaba quick "<goal>" --agent <runner>[:<model>]...` builds an ordinary workflow from its options, checks it like a file and runs it through the path of `run`: one agent runs the goal, two or more debate it with the `human` arbiter, at `read` unless `--permissions edit --write <glob>` or `full` (one agent only) is asked. Indaba never picks an agent or a model. Before the start it prints the folder, the commit, whether there are uncommitted changes, the agents and models, the level and the full text sent; `--plan` starts nothing; `--save <file>` writes the workflow to a new file of the project; `--goal-file` and `--file` read files inside the project. The step is `quick_<8 hex>`, so a debate's transcript (printed after it) is never overwritten. `--tui` writes the workflow to `.indaba/quick/` and runs it in the dashboard. Usage errors exit 2 before anything starts. No dependency added.
- **The builder of a quick run** (minor; track `feature`; `specs/quick-run`, slice 2 of 3). `@indaba/core` adds `quickWorkflow`, `parseQuickAgent`, `QUICK_WORKFLOW_NAME`, `QUICK_DEBATE_INSTRUCTION` and the types `QuickAgent`, `QuickRunRequest`, `QuickProblem`, `QuickAgentResult`, `QuickWorkflowResult`: the workflow of one agent, or of several that debate at `read`, built from a few options as plain data, with every problem as a code. `@indaba/engine` adds `quickWorkflowText`, which writes it as a file's text that the parser reads back unchanged. The `indaba quick` command that uses them is the next slice.

### Changed

- **Breaking: `gen_ai.request.model` is the model asked for** (minor below 1.0; track `feature`; `specs/model-mismatch-notice`, C-01). On an agent call's span it held the model the tool reported, or the one asked for when it reported none. **Before:** a call that asked for `haiku` and ran `claude-sonnet-5-5` had `gen_ai.request.model: claude-sonnet-5-5`. **After:** `gen_ai.request.model: haiku` and the new `gen_ai.response.model: claude-sonnet-5-5`, each set only when known, with or without token usage. The cost is still priced as the model that ran, and the run view, the dashboard and the web view read an older trace as before. `Tracer.recordUsage` no longer sets the model attribute; `Tracer.recordModels` does. See `docs/upgrading.md`.
- **The size limit of Antigravity's rule files is 24,000 bytes** (patch; track `chore`; `workflow.ai.yml`, `scripts/check-workflow.mjs`). The agents table held every file Antigravity loads to 12,000 characters, a figure carried over from a third-party report of 2026-09-15. Antigravity's documentation, read on 2026-12-08, says it truncates a rule file over 24,000 bytes; the table now says so (`max_bytes`, renamed from `max_chars`), with the source and the date, and the check measures UTF-8 bytes. The 20,000-token budget that all its always-on rules share is recorded and not enforced: no tokenizer. Nothing a consumer installs changes.
- **Breaking: a role's `model` now holds for the `acp` and `openclaw` runners** (minor below 1.0; track `feature`; `specs/acp-model-choice`). Both ignored it: the agent ran on its own default model, though the workflow format says the model is passed. Now the runner chooses it through the agent's model option (ACP `session/set_config_option`) before the prompt. **Before:** `model: big` on an `acp` role whose agent lists no model choice, or not `big`, ran on the agent's default. **After:** the runner is unavailable before the prompt with a fixed reason (`The agent does not offer the model "big".`), so the next runner of the chain is tried, and with none left the step fails. Remove the `model`, or write a value the agent lists, exactly. Checked live: `opencode acp`, the `claude` preset and `agy acp` list their models this way; `gemini --acp` (0.52.0) does not, so a `gemini` preset role with a `model` is now unavailable. A role with no `model` is unchanged.
- **What an `antigravity` step at `read` needs to run a command** (patch; track `chore`; `docs/workflow-format.md`, `specs/quick-run/review.md`). Tried once on 2026-12-04 with `agy` 1.5.24 run directly in plan mode on Windows: a rule naming the exact command (`command(git diff --stat)`) under `permissions.allow` of its own `settings.json` let it run that command and answer; without one it was refused, printed the refusal on its error output and exited 0. Other forms of rule, and other systems, were not tried. The page now warns that the file holds `agy`'s rules for every session, so only commands that change nothing belong there. Nothing a consumer installs changes.
- **The mutation shards of core and the engine are cut finer** (patch; track `chore`; `.github/workflows/mutation.yml`). In the first sharded run (47332661451) the five interface and runner shards finished in 30 to 105 minutes, but `core`, `engine-run` and `engine-rest` hit the 300-minute limit at 98%, 88% and 97% of their mutants: a mutant there costs several times as much. They are now ten shards of about 2,000 lines each (core two, engine eight), from 726 to 2,742 mutants, which Stryker counts at 4,248 and 14,076 together, the whole of each package. Nothing a consumer installs changes.
- **The weekly mutation run is split into eight shards** (patch; track `chore`; `.github/workflows/mutation.yml`). Once its tests passed under Stryker, the whole run (46,948 mutants) needed about ten hours, past GitHub's six-hour cap per job: run 47304901289 tested 9,166 in its 120 minutes. Each package is now a shard of its own, and the engine two, from 2,293 mutants (server) to 10,839 (web); they add up to the whole set. Each shard runs every test, has 300 minutes, and keeps its own report. Nothing a consumer installs changes.
- **The weekly mutation run works again** (patch; track `chore`; `vitest.mutation.config.ts`, `packages/core/test/board.timing.test.ts`). Every run since 2026-11-01 stopped before trying a mutant: Stryker's instrumentation made the 1 MiB board-scan test take 3.7 to 4.8 s against its 1 s budget. Wall-clock tests now live in `*.timing.test.ts`, which `pnpm qa` runs with the same budget and the mutation run leaves out. Behind it, three tests of where an ACP agent starts failed under Stryker, which runs tests in worker threads where a stubbed `HOME` does not reach `os.homedir()`; they now mock it. Two more tests that read the source text (the schema's list of keys the parser reads, and the web contract's types-only files) are now `*.source.test.ts`, left out of the mutation run like the architecture tests. Nothing a consumer installs changes.

- **Breaking: a permission level written on a debate step now holds every participant** (minor below 1.0; track `feature`). Before, a `permissions.level` on a debate step reached no participant: each runner behaved as with no level. Now every participant's runner is sent it, `validate`, `plan` and the start of a run refuse a level that a runner of any participant cannot hold (for example `read` with `codex`, `cursor` or `opencode`) and `read` with a participant role's `mcp` servers, `--permissions` can lower it, `plan --explain` shows it, the editor of the web view offers only the levels every participant holds, `validate` and `plan` print how each runner holds it, and `full` needs the acknowledgement. **Before:** `permissions: { level: read }` on a debate with a `codex` participant ran. **After:** it is refused; choose a runner that holds `read`, or remove the level. A debate with no level, and the blocks of roles and `defaults`, are unchanged. The example workflows that write `level: read` on a debate now start their participants in read mode.
- **Breaking: a debate participant that was refused a permission now fails** (minor below 1.0; track `feature`). A command-line agent run headless can be refused a tool and still exit 0 with only a message, which a debate counted as a proposal. A runner that recognises the refusal now fails that participant with a fixed reason, unless its reply begins with a reply keyword, only its error output holds the refusal beside a reply, or the step is at `full`. `antigravity` at `read` meets this when it asks to run a command.
- **Breaking: a step at `read` is judged by what changed during it** (minor below 1.0; track `feature`). Before, it failed whenever `git status` showed anything, also changes made before the run. Now it fails only if the commit, branch, staged files or the content of a listed path differ afterwards, a retry of a step that failed so is still held to its first change, and **outside a git repository the step runs with nothing checking it** (before, it failed), which `plan` and the start of the run say. Guards an author declares, and the `edit` level, are unchanged. A plugin that replaced the `diff_within_scope` guard is not consulted for the check a `read` level adds inside a git repository. `@indaba/engine` adds `ReadBaseline`, `StepExecutor.baseline`, `uncheckedReadSteps`, an optional `baseline` for `StepExecutor.validate` and in `StepRunOptions`.
- **The documentation matches 0.4.0-alpha.0** (patch; track `chore`; `README.md`, `docs/`, `packages/cli/README.md`, `specs/DEPENDENCY_MAP.md`). The pages still named `0.3.0-alpha.0` as the newest version. They now give `0.4.0-alpha.0`, `getting-started` says what to change when upgrading to it, the roadmap lists what each release carried and which specifications are still unbuilt, and the dependency map is checked against `main` of 2026-11-30 (the finished steps of `parallel-steps`, `openclaw`, and the slices of `workflow-inputs`). The README gains badges (npm `next` and `latest`, CI, licence), a row of links and two feature lines, and a Ko-fi link; `.github/FUNDING.yml` adds the Sponsor button. Nothing a consumer installs changes.
- **Five new pages on the documentation site** (patch; track `chore`; `docs/`, `site/`, `scripts/build-site.mjs`): What's new (each release, newest first), Upgrading and security (what to change for each release), The terminal app (Home, starting runs, the dashboard), Parallel steps (when it helps, how to turn it on, what it costs and what is not there yet), and a Support section on the landing page. They are in the site's navigation and in `llms.txt`. Nothing a consumer installs changes.

### Fixed

- **A debate that an error stops still keeps what was said.** `docs/workflow-format.md` says every debate writes its transcript, but one stopped by an error (an agent program that could not start, such as `ENAMETOOLONG` on a long command line) or a cancel wrote neither the transcript nor the discussion the web view reads, so replies already paid for were only in the raw trace. Both are now written with what was said, the outcome `failed` or `cancelled` (new values of the discussion's `outcome` string, which the page does not interpret), the round reached and the error's message, redacted. The step fails or is cancelled as before; a failure to write the record never hides the error. Patch; track `fix`. No dependency added.
- **A long prompt reaches `claude-code`** (minor; track `feature`; `specs/prompt-on-stdin`). The runner put the prompt on the command line, which on Windows holds about 32,000 characters: a three-agent debate failed in round 3 with `Cannot start "claude": ENAMETOOLONG`. The prompt now goes on the program's standard input, which `claude -p` reads (checked with a 40,006-character prompt on Claude Code 2.1.339). A prompt is also no longer visible in the process list, nor read as an option when it starts with `-`. `@indaba/runners` adds the optional `ProcessSpec.input` and a fourth `PreparedCommand` parameter `input`; a process given input runs on pipes. `codex`, `antigravity`, `cursor` and `opencode` still put the prompt in their arguments. No dependency added.
- **Each agent call's output starts on a line of its own** (patch; track `fix`; `@indaba/engine`, the run view). An agent's answer usually ends without a newline, and the run view kept that last line open across calls, so in a debate the next agent's reply was joined to it (`…changed no file.AGREEMENT: …`) in the dashboard, `watch --plain` and the web view. A call's open output and reasoning lines now end when the call ends. Seen in `indaba quick --tui` with two `claude-code` agents on 2026-12-05.
- **An agent step that was refused a permission is failed when the refusal is on its error output too** (patch; track `fix`). A command-line agent run headless can be refused a tool and still exit 0. The step failed with a fixed reason only when the refusal was in its standard output; with the notice on the error output alone, a step that did nothing passed, though the workflow format says it fails. Now either output counts. A step that wrote its declared outputs, or changed the working tree with none declared, still passes.

## [0.4.0-alpha.0] - 2026-11-30

The eighth preview, published under the `next` tag. **It fixes a way in which a file in your project could run in place
of a program Indaba starts** (see "Security"); upgrade from any of `0.1.0-alpha.0` to `0.3.0-alpha.0`. **Breaking, hence the
minor:** a program installed in the project is no longer found by name, an agent no longer finds the project's package
binaries by name, and the `claude` and `codex` presets of `acp` no longer use the project's own copy of an agent or its
`.npmrc`. Also fixed: `@indaba/server` carries the licence, and the pseudo-terminal keeps a command as written.
`indaba`'s optional peer range for `@indaba/server` is now `>=0.4.0-alpha.0`.

### Security

- **A file in the project folder could run in place of git, an agent or the command interpreter** (high, [GHSA-jr4h-2hj5-vwwx](https://github.com/yaotzin1/indaba/security/advisories/GHSA-jr4h-2hj5-vwwx); affects `0.1.0-alpha.0` to `0.3.0-alpha.0`; the changes are under "Changed"). Indaba named the programs it started without a folder and started them in the project folder or a task worktree. On Windows, where `NoDefaultCurrentDirectoryInExePath` is not set (the default), Windows looks in that folder first: a `git.exe`, an agent program, `cmd.exe`, `taskkill` or `rundll32.exe` placed there ran instead of the installed one, with your rights and outside the limits of a step's `permissions`. Such a file could come with a cloned repository, or be written by an agent during a run. On any system the same could follow from an empty, relative or project folder in `PATH`, such as the `node_modules/.bin` that `npx` and `pnpm` add, and the `claude` and `codex` presets of `acp` ran a copy of the agent found in the project and read the project's `.npmrc`. **Still yours to guard:** the command lines of a `shell` step follow the shell's own rules, so on Windows set `NoDefaultCurrentDirectoryInExePath` to `1` to keep `cmd.exe` from looking in the current folder (it is now passed on); a folder of the project that you put in `PATH` yourself still reaches agents; and the program that opens a browser on Linux and macOS is whatever `PATH` gives.

### Changed

- **Breaking: which program a name means** (minor below 1.0; track `feature`, `specs/program-lookup`). A program named without a folder (git, an agent program, a runner's `command`) is now looked up in the folders `PATH` names in full, outside the project: an empty or relative entry, an entry inside the project (also one that leads there through a link) and on Windows one without a drive or server are passed over. The project is the outermost repository around the folder the program starts in, for a task worktree the project that holds it, and without a repository the folder itself; the home folder, what contains it and a whole drive are never one. **Before:** a program in `node_modules/.bin` of the project, or in a folder of it that `PATH` named, could be started by name. **After:** write its path. `cmd.exe` and the other programs of Windows are taken from its system folder, and the readiness report counts what a start would find. A name written with a folder is used as written, and a program that is not found is reported as before. On Linux and macOS a program now receives the path it was found at as its own name, not the bare name. The command lines of `shell` steps are unchanged.
- **Breaking: the `PATH` an agent gets is narrower** (minor below 1.0). The agent programs and the protocol agents no longer receive empty or relative `PATH` entries (on Windows also those without a drive or server), nor the project's `node_modules/.bin`. **Before:** an agent's command, or an MCP server it starts by name, could be a tool of the project. **After:** run it through `npm`, `pnpm` or `npx`, or by its path. Other folders of the project that you put in `PATH` stay, and `shell` steps get `PATH` as it is.
- **Breaking: the `claude` and `codex` presets of `acp` start outside the project** (minor below 1.0). Their `npx` starts in an empty folder made for the call under `.indaba` in your home folder, with the project's entries taken out of its `PATH`; the agent still works in the step's working directory. **Before:** a copy of the adapter installed in the project, the project's `.npmrc` and a Node version the project pins were used. **After:** they are not; write `command` for a pinned or local copy. A folder that cannot be made is a runner that could not run.
- **A child process receives `NoDefaultCurrentDirectoryInExePath`** when you have set it. `BASELINE_ENV_NAMES` of `@indaba/runners` holds it.

### Added

- **Specification for a quick run** (specification only, no code; track `feature`). `specs/quick-run` specifies `indaba quick`: a goal and one agent, or several for a debate, each optionally with its model, run without a workflow file, with a preview before anything is sent and the option to save the run as a workflow file. It comes with its plan and tasks, which include one breaking change to come: a permission level written on a debate step will reach the participants. Some decisions are open and nothing is built.

### Fixed

- **`@indaba/server` carries the licence** (patch; track `fix`). Its tarball held the licences of the libraries bundled into the page, but not Indaba's own `LICENSE`, in the published versions up to `0.3.0-alpha.0`. The packed-install smoke test and the release audit now refuse any package without one.
- **The pseudo-terminal no longer changes a runner's command** (patch; track `fix`; affects the published versions up to `0.3.0-alpha.0`, with the optional `node-pty` loaded). Some commands did not reach the program as written. On Windows, an argument that starts and ends with a double quote and holds a space or a tab was split at every space or tab, so the program could read the pieces as options, and an argument that is a single space or tab disappeared. On any system, a NUL character cut an argument short, and on Windows also dropped the arguments after it; an empty program name started a shell. Those Windows arguments now go over plain pipes, which pass them whole. A command holding a NUL is refused with `RunnerUnavailableError`, whose message carries nothing of the command, and an empty program name fails to start. The prompts Indaba composes start with fixed text, so its own steps did not meet the quoting cases; a program that calls the runners of `@indaba/runners` with its own arguments could. A NUL could arrive through text a model wrote.

## [0.3.0-alpha.0] - 2026-11-28

The seventh preview, published under the `next` tag. **It fixes two ways in which the text of a prompt could run as
commands on your machine** (the two entries under "Security"): a prompt could reach the shell runner, on any system, and
on Windows, with `node-pty` loaded, a runner pointed at a `.cmd` or `.bat` file passed it through the command
interpreter. Both affect `0.1.0-alpha.0` to `0.2.0-alpha.0`; upgrade from any of them. **Breaking, hence the minor:**
a workflow file that sends a prompt to the shell runner is now refused, such a batch file is no longer started on
Windows, and a literal `${{ inputs.x }}` in a goal, `input_artifacts` or `outputs` is now a reference. New: workflow
inputs, given on the command line or asked for at a terminal and in the `run --tui` form; a readiness report before a
run; `indaba plan --explain` and `--json`; and an OpenClaw runner, not yet run against a live Gateway. `indaba`'s
optional peer range for `@indaba/server` is now `>=0.3.0-alpha.0`, because a range written against `0.2.0` prereleases does
not match `0.3.0-alpha.0`.

### Security

- **On Windows, a `.cmd` or `.bat` program is no longer started** (**breaking** for a runner pointed at one; track `fix`; affects `0.1.0-alpha.0` to `0.2.0-alpha.0` on Windows). Windows runs such a file through its command interpreter, which reads the arguments as commands, and an agent CLI runner passes the prompt as an argument. With the optional `node-pty` loaded, a runner whose program named such a file with its `.cmd` or `.bat` extension, as a path or as a name on `PATH` (for example through `INDABA_CODEX_CMD`), started it, so characters in the prompt, which can quote text a model wrote, could run commands. Both process spawners of `@indaba/runners` now refuse the file, with or without a pseudo-terminal, also when the path ends in dots, spaces or `.` and `..` segments, and the error asks for a native executable, as the documentation already did. Over plain pipes, a name ending in the extension already failed to start. `indaba plan` reports such a program as missing. **If you pointed a runner at a `.cmd` or `.bat` file on Windows, treat the text of its prompts as possibly run on your machine.** Do not wrap such a file in `cmd /c`: the command interpreter would read the prompt again. The `shell` runner and its `commands` are unchanged.
- **An agent's prompt can no longer reach the shell runner** (**breaking**: a workflow file that was accepted may now be refused; track `fix`; affects `0.1.0-alpha.0` to `0.2.0-alpha.0`). The shell runner hands what it is given to the system shell. It could get a prompt in two ways, and the prompt then went to that shell: `/bin/sh -c` reads it line by line and runs what it can until a line it cannot parse, `cmd.exe` runs the first line. A prompt holds the goal and can hold text a model wrote, for example board notes, the reason of the last failure, the messages of a debate or what another step says it will change. (1) A step that is not a shell step reached it through a role whose runner is `shell`, or through `shell` later in a list of runners. **A workflow written that way is now refused**: `validate`, `plan` and `run` report `step "x" would send an agent's prompt to the shell runner`, for such a step's own list of runners and for every role it names, including the roles of `consensus_with`. `StepExecutor` also refuses to send a prompt to a list of runners that names `shell`, before it calls any of them, so a workflow a program builds is covered. (2) With a parallel limit above 1 (from `0.2.0-alpha.0`), a shell step that names such a role put that role into the negotiation of steps whose intents meet. The file is still accepted, and a role that names `shell` now takes no part in a negotiation. Shell steps still run their `commands` as before. **If you ran a workflow of this shape, treat the text of its prompts as run on your machine.** To check a file, look for `shell` under `roles`, and for `shell` after the first name in a step's `runner` list.

### Added

- **`run --tui` asks for a run's missing inputs in a form, and an example that uses inputs** (minor; track `feature`; `specs/workflow-inputs`, T-23 and T-30). The questions come one at a time, with the description and what an answer looks like; `Enter` answers, an empty line ends a list or a multi-line text, `Backspace` erases, `Esc` cancels and nothing starts. A refused answer is asked again, by the same check as every other way of giving a value, and what is typed is in no log line. New in `@indaba/tui`: `collectInputs` and the pure state of the form (`FormField`, `initialForm`, `reduceForm`, `formLines`, `formResult`, `answerHint`, `takesLines`); `TuiModule.collectInputs` is optional in the CLI, so an older `@indaba/tui` keeps the plain questions. [`examples/review-specs.workflow.ai.yml`](examples/review-specs.workflow.ai.yml) asks for a list of folders and a tone. **Not done:** the readiness items for inputs, the Home and web start dialogs (`tui-run-inputs`), and the channel records (T-24, waits for `ruling-channel`).
- **Specification for a landing recheck** (specification only, no code; track `feature`). `specs/landing-recheck` specifies an opt-in `land_check`, a list of guards run on the combined result in a scratch fork before a step lands, routed to the existing resolution, and the end state `moved` when the integration target moves twice. Nothing is built.
- **Specification for an arbiter send-back** (specification only, no code; track `feature`). `specs/arbiter-send-back` specifies a ruling that carries one of the labels of the step's gate and a note, so `reject <label>` sends the run back to an earlier step instead of ending it `ESCALATED`, bounded by the gate's counter. Nothing is built; it waits for `review-gate`.
- **OpenClaw runner** (`specs/openclaw`, minor). `runner: openclaw` starts `openclaw acp`, OpenClaw's ACP bridge to the Gateway on the machine, and speaks ACP to it as the `acp` runner does (events, cancel, timeout, login; only the baseline and `OPENCLAW_*` variables reach it). It is a runner of its own, not an `acp` preset, because the bridge uses neither the client's file and terminal methods nor MCP servers: a step on it that writes `permissions.level` `read` or `edit` is an error in `validate`, `plan` and at the start of a run (`full` is accepted), and MCP servers named for it are refused in `plan` when required and skipped when optional. `agent: { command, auth }` on its role overrides the command (a native executable on Windows, or `--session`). Readiness looks for the `openclaw` program; the Gateway is not checked. New: `OpenClawRunner` in `@indaba/runners`, the permission note `no_client_methods`; `AcpRunner.name` and `description` are typed `string`. Written from OpenClaw's documentation, not yet run against a live Gateway.
- **`indaba plan --explain` and `--json`** (`specs/plan-explain`, minor; track `feature`). `--explain` prints, under each step of the plan, the effective value of each setting that decides what the step may do and when it stops (`runner` chain, `permissions.level`, `permissions.fs.write`, `permissions.terminal`, `isolation`, `timeout_seconds`, `stall`, `on_failure`, `guards`, `mcp_policy`, and for a debate `decision_type`, `arbiter`, `rounds`), each with its origin at the end of the line (`<- file, line 6`, `<- role writer, line 3`, `<- workflow_defaults, line 4`, `<- fallback, engine`), then the gaps the step has as facts that never change the exit code: `no_permission_level`, `no_write_scope`, `no_check_on_result` (with the later shell steps that may check it), `failure_stops_run`, `full_access`. `--json` prints the same as JSON (`schema: "indaba.plan-explain"`, `version: 1`, fixed key order, no timestamp, no absolute path, no environment value) and nothing else on stdout, and implies `--explain`; an invalid file leaves stdout empty and its problems go to stderr. `indaba plan` without the options prints what it printed before (checked byte for byte against the output of every example; the one exception is under "Fixed on the way"), and `validate` and `run` refuse the two options. Nothing is estimated and no default changes. New in `@indaba/core`: `explainPlan`, `PlanExplanation`, `ExplainedStep`, `ExplainedSetting`, `ExplainedGap`, `Origin`, `OriginMap`, `ExplainFacts`, `DEFAULT_MAX_ROUNDS` (the rounds `ConsensusArbiter` already used, now a constant), `defaultLevelSentence`, `fullAccessSentence`, and the resolvers a run and the explanation share (`effectiveGuards`, `planForStep`, `planForRole`, `stepTimeoutSeconds`), which `@indaba/engine` imports from core and still re-exports; new in `@indaba/engine`: `readOrigins`. A test runs the steps of the example workflows through `StepExecutor` and fails when the guards, the limit of a call or the permissions the run resolves differ from the explanation. **Fixed on the way:** `indaba plan` printed the commands of a shell step and the paths of a scope guard as they were written in the file, so a control or escape sequence in them reached the terminal; they are now printed as plain text on one line, and so are role names (output changes only where such text held something a terminal would not show as written: a line break or a tab becomes a space, surrounding spaces are trimmed, and control characters and direction marks are removed). Not done: printing the explanation at the start of `run` (a later decision, C-05).
- **Specification for an optional workflow supervisor** (specification only, no code; track `feature`). `specs/workflow-supervisor` specifies `indaba supervise`: an opt-in model, chosen by the person, that reads a fixed deterministic input (the `plan --explain` JSON, the task, facts about the repository) before a run, or a digest of a failed step after it, and returns findings that must point at evidence plus an optional patch. It never touches a running workflow: its output is a closed list of edits validated on a copy, shown as a diff and written only after a person says yes, with high-impact edits accepted one by one and no `--yes`. It is separate from `plan`, which stays offline, and shares the profile, the edits and their classification with `specs/workflow-assistant`. Every decision of the specification is confirmed. Nothing is implemented, so nothing a consumer installs changes.
- **Workflow inputs from the command line** (`specs/workflow-inputs`, slice 2 of 3, minor). `indaba run`, `plan` and `validate` take `--input <name>=<value>` (repeatable; a list input is repeated), and `run` takes `--input-file <name>=<path>` for a text input. An input left out is asked for at a terminal in plain words (`terminalInputAsker`; a refused answer is asked again, up to three times); with nothing to ask at, `run` exits 2 and prints each missing input with a line to copy. Every input is resolved before a task, a worktree, a trace or a ledger entry exists, and one message lists every problem. `plan` prints an **Inputs** block and warns about an input no step uses; `validate` and `plan` read the file with placeholders and check the values they are given. `run --tui` asks first and hands the child `--input`. A step whose goal names a `text` or `path` input gets one **Inputs** section in its prompt (also in a debate's topic and an intent call), fenced longer than any backtick run in a value, under a fixed sentence that says the values are data and not instructions; at most 50000 characters of values per step. The root span carries `indaba.inputs.count`, `indaba.inputs.digest` and `indaba.inputs.asked` and an `inputs_resolved` event (a text value as its length only). `@indaba/engine` exports `buildInputsSection` and `INPUTS_NOTICE`; `WorkflowEngineOptions` and `StepExecutorOptions` gain an optional `inputs`; `PromptBuilder.build` an optional fifth argument; `Io` of `indaba` an optional `askInputs`. The terminal form, the readiness items for inputs and the web view are the next slice.
- **Workflow inputs: the declarations, the references and the checks** (`specs/workflow-inputs`, slice 1 of 3, minor). A workflow may declare `inputs` (`text`, `path`, `choice`, `number`, `boolean`, each optionally a list, with a plain-words description and an optional default) and use them with `${{ inputs.<name> }}` in a step's `goal`, `input_artifacts` and `outputs` (never in `commands`). `@indaba/core` gains the types and the pure checks (`checkTextValue`, `checkChoiceValue`, `checkNumberValue`, `checkBooleanValue`, `normalizeInputPath`, `describeInputs`, `canonicalInputs`), `WorkflowDefinition.inputs` and `unusedInputs`, `StepDefinition.goalInputs`. `@indaba/engine` gains `readInputDeclarations`, `resolveInputs` (every problem at once; paths confined lexically and through `realpath`; a SHA-256 digest of the canonical inputs) and `ParseOptions` (`inputs` or `placeholders`) as the second argument of `parse`, `parseFile` and `parseWorkflow`. **Changed:** a literal `${{ inputs.x }}` in a goal, `input_artifacts` or `outputs` is now a reference, and an undeclared one is an error naming it. **Not yet usable from the command line:** `--input`, the terminal prompt, the dashboard form and the readiness items come in the next slices.
- **Readiness report before a run** (`specs/run-readiness`, RA-1, minor). `indaba plan` prints, and `indaba run` prints as a warning, what the run needs and what is missing on this machine: runners and their programs, the variables a runner reads (by name, never by value), input files, the workspace. A new optional top-level `requires` list declares what Indaba cannot infer (`env`, `file`, `tool`, `account`, `decision`, `asset`); `indaba run --confirm <id>` confirms an item for one run. In the terminal Home, starting a workflow shows the report first when something needs a look: `c` confirms the selected item for that run, `Enter` always starts (the confirmations travel on `StartRunRequest.confirmed`, a new optional field, and a run control may offer `readiness`). The report never changes the exit code or stops a start. `@indaba/core` exports `analyzeReadiness`, `ReadinessProbe`, `ReadinessReport`, `AttentionItem` and `Requirement`; `@indaba/engine` exports `createReadinessProbe`; the run span records `indaba.readiness.critical_missing`, `indaba.readiness.needs_confirmation` and `indaba.readiness.items`. The web page shows the same report in its Run panel before a start, with **Confirm for this run** on an item only a person can judge and **Start anyway** always there. `GET /api/v1/workflows/{id}/readiness` (token-protected like the others; repeat `confirm=<id>` in the query for what was confirmed) answers it; `POST /api/v1/runs` takes an optional `confirmed` list; `RunControl` of `@indaba/server` gains an optional `readiness`. A confirmation is a part of the start request, not a separate call, so there is no `POST /runs/{id}/confirm`. Input checks wait for `workflow-inputs`.

### Fixed

- **`plan --explain` now says what a run does** (`specs/plan-explain`, found by its review before any release carried it). At `level: full` it no longer states that the step may write nothing with the terminal denied, but `unlimited` writing and terminal `allow`; a debate names the runners of every role that speaks, not the step's own or the first one's, with their `mcp_policy`, and with no limit of its own it shows the runners' default whatever the run's; a step that depends on a worktree step is shown in the worktree and without `no_write_scope`; `no_check_on_result` is reported for debates too, says that declared `outputs` are checked, and is not reported for a shell step, whose commands fail it when they exit with an error; `no_permission_level` describes every runner of the chain; declared and implied guards are separate settings, each with its origin. `plan` prints role names as plain text, so an escape sequence in one no longer reaches the terminal.

## [0.2.0-alpha.0] - 2026-11-18

The sixth preview, published under the `next` tag. Its point is steps that run at the same time: with a limit above 1
(`--parallel`, `INDABA_PARALLEL`, `max_parallel`) steps that work in a worktree each get a fork, say what they intend to
change, negotiate a contract and have colliding landings resolved by agents. The terminal dashboard gains a home screen
(bare `indaba` on a terminal), starts and stops runs, shows a pane for each running step and says where the arrow keys
are. **Breaking, hence the minor: host processes are contained** (an agent or shell command no longer inherits all of
`process.env`; see the entry below) **and bare `indaba` on a terminal opens Home instead of a usage error.** The default
limit stays 1, so a workflow that does not ask for parallel steps behaves as before. `indaba`'s optional peer range
for `@indaba/server` is now `>=0.2.0-alpha.0`, because a range written against `0.1.0` prereleases does not match
`0.2.0-alpha.0`.

### Changed

- **The documentation matches 0.2.0-alpha.0** (patch; track `chore`; `README.md`, `docs/`). The pages still gave
  `0.1.0-alpha.3` as the newest preview and said `@indaba/server` could not be installed from npm and `@indaba/tui`
  was a separate install; both have been installable together with `indaba` since `0.1.0-alpha.4`. They now give
  `0.2.0-alpha.0`, the `npx -p indaba@next -p @indaba/server@next indaba ui` command, and no longer say that steps
  always run one at a time or that `--parallel` is only recorded. The workflow format page names the `indaba.step.wait`
  and `indaba.resolution` spans.

### Added

- **Agent patterns page and a parallel example** (track `chore`; documentation and an example only). [docs/agent-patterns.md](docs/agent-patterns.md) names the ways to arrange agents (in order, plan then execute, parallel then joined, debate with an arbiter, self-healing retry, a person deciding, supervision) with the workflow field for each and whether it works, works in part or is only specified, and is on the documentation site. [`examples/parallel-modules.workflow.ai.yml`](examples/parallel-modules.workflow.ai.yml) is a planner, two builders in separate worktrees and a check.
- **The dashboard says where the arrow keys are, and `tab` reaches every area at every width** (minor; track `feature`; `specs/tui-pane-focus`, TUI-3.7). From 12 rows up every area has a title row (`▶ Steps`, `▶ Detail: <step>`, `▶ Board`); the focused one is inverse and starts with `▶` (`>` in ASCII), so it shows under `NO_COLOR`, and the bottom line now names the area, what the arrows do there and where `tab` goes next. `shift-tab` goes back. **Changed:** below 160 columns `tab` used to go steps to board to steps while the board was open and could never reach the board otherwise; it now visits the steps, the detail and the board at every width, and a board that is not docked is shown in place of the detail while it has the arrow keys. The line under the block of running-step panes is labelled (`Running steps 2 of 5   [ ] move`). The row counts of `computeLayout` fall by one per area at 12 rows and up. New in `@indaba/tui`: the key name `'shift-tab'`, `UiContext.hasBoard`, `Layout.titleRows`, `Screen.titles`, `areaOrder`, `focusTitle`, `TITLE_MIN_ROWS`.
- **The dashboard shows the reasoning, a pane for each running step, and can enlarge one** (minor; track `feature`; `specs/tui-agent-panes`, slice 3a, TUI-3). `r` shows the reasoning of the step instead of its output and `o` goes back, each with its own scroll position; a debate step shows its outcome and rounds in both. A pane for each running step (state as a glyph and a word, attempt, cost and the tail of its output) is drawn above the detail pane when the terminal has room for at least one (a third of the detail pane, in panes of four rows, so a small terminal is as it was); `[` `]` move between them, `Enter` or `z` enlarge one, `Esc` puts it back, and an enlarged pane closes with the line "step is no longer running" when its step stops. The cost of a step is the sum over its agents, `cost unknown` when none has a price and `$X+` when only some do. New in `@indaba/tui`: `panesFor`, `paneBlockRows`, `stepCost`, `runningIds`, `paneRowsFor`, `reasoningLinesOf`, and members of `UiState`, `UiContext`, `Layout` and `Screen`. Several panes side by side (3b) and chat wait for `parallel-steps` and `agent-conversation`.
- **Home starts and stops runs** (minor; track `feature`; `specs/tui-run-control`, TUI-2 of `specs/tui-epic`). On the home screen, `n` lists the project's workflows and starts one through the same two-step confirmation as the web view (what it uses; then, for a `full` step, a separate screen), `s` stops a run started there after one question, and quitting while such a run goes asks to detach, stop or stay. New: `@indaba/tui` exports `RunControlPort`, `reduceFlow`, `buildFlowScreen`, `isRunControlError` and the flow types, and `HomeOptions.runs` and `pollMs`; `@indaba/engine` re-exports the wire types of starting and stopping a run; `createRunControl(...).detach()` lets live runs go on without stopping them. Changed: the sweep of `.indaba/run-inputs` removes only copies older than 15 minutes (`RUN_INPUT_MAX_AGE_MS`), so a second process cannot take a copy from a child that has not read it. **Not done:** inputs of a workflow (`tui-run-inputs`, blocked on `workflow-inputs`).
- **Bare `indaba` opens a home screen on a terminal** (track `feature`; `specs/tui-home`, TUI-1 of `specs/tui-epic`). **Changed default, a major below 1.0 so the next `0.x` minor:** `indaba` with no arguments was always a usage error (stderr, exit 2); on a terminal it now opens Home, the runs of the project with `Enter` to open one in the dashboard, `r` to refresh, `?` for the keys and `q` to quit. Unchanged, byte for byte: without a terminal (a pipe, CI) and with `INDABA_NO_TUI=1`. New: `INDABA_NO_TUI`, `INDABA_ASCII`; `@indaba/tui` exports `run`, `HomeOptions`, `HomeResult`, `HomeRunSource`, `KEYS`, `shippedKeys`, `initialHome`, `reduceHome`, `buildHomeScreen` and `costText`; `TuiModule.run` is optional, so an older `@indaba/tui` leaves bare `indaba` as it was. A terminal that cannot be put in raw mode is refused with exit 1 and the name of `indaba watch --plain`. Home starts and stops nothing (starting a run from it is `tui-run-control`); `scripts/check-workflow.mjs` now fails a feature spec of the TUI epic without a filled "Parity" table.
- **BREAKING (next `0.x` minor): host processes are contained** (track `feature`; `specs/host-process-containment`). Before: every agent CLI and `shell` command inherited all of `process.env` (an unrelated cloud key or token was readable by the agent), `TEMP`, `TMP` and `TMPDIR` pointed at the system temporary directory, `claude-code` could start its own subagents, and a step in a worktree could delete or move a branch or tag of the repository. After: a child receives only an allowlist (`BASELINE_ENV_NAMES`, its provider's prefixes, `passEnv` and the request's `env`; the `shell` runner never gets a provider key); `TEMP`, `TMP` and `TMPDIR` are `<working directory>/.indaba/tmp`, created before and removed after each call (calls that overlap in one directory share it); `claude-code` gets `--disallowedTools Task` unless `allowSubagents: true` or `extraArgs` sets a tool filter; and an isolated step that adds, moves or deletes a branch or tag has them put back and fails with `Step "<id>" modified git references outside its isolated worktree (...)`. New exports in `@indaba/runners`: `BASELINE_ENV_NAMES`, `buildRunnerEnvironment`, `RunnerEnvOptions`; new optional members: `CliRunnerOptions.env` and `passEnv`, `ShellRunnerOptions.env` and `passEnv`, `ClaudeRunnerOptions.allowSubagents`, `ProcessSpec.inheritEnv`, `RestorableWorkspace.verifyRefs`; a checkpoint of a git worktree also carries `refs`. A run that needs a variable the allowlist drops (for example `AWS_PROFILE` for `claude-code` on Bedrock) must name it in `passEnv` of the runner it builds.
- **Parallel steps run at the same time** (minor; track `feature`; `specs/parallel-steps`, slice 4, T-15). The release cap is gone: `--parallel <n>`, `INDABA_PARALLEL`, `parallel.max_steps` and a workflow's `max_parallel` now run that many steps at once, each in a fork of the run worktree, with the intent call, negotiation and resolution of the earlier changes. `indaba run` and `indaba plan` print what that costs instead of "steps run one at a time in this version". Removed: `PARALLEL_STEP_CAP` and `WorkflowEngineOptions.maxParallelCap`, which no version has shipped. The default limit is still 1, so a run without the option behaves as before. **Review before landing is not there yet**: it waits for `step-verdicts` (AC-21); a step lands after its guards and, on a collision, the resolution. See `specs/parallel-steps/review.md`.
- **A conflicting landing of parallel steps is resolved by the agents** (minor; track `feature`; `specs/parallel-steps`, slice 4, T-14). With a limit above 1, when the change of a step conflicts with one that landed before it, the step no longer fails at once: its agent makes the combined change in the landing worktree (given the conflicting regions and the goal, intent and contract of the step it met, all fenced as untrusted), the engine checks that no conflict marker is left and runs the step's guards, and the agent of the step it met examines the result in a debate of the two roles (the arbiter decides without consensus). Accepted, it lands; otherwise the step fails with the files named and nothing of it applied. One resolution per landing, not counted against `max_retries`; a new `indaba.resolution` span records the outcome. The release cap stays.
- **The views show steps that wait for another step** (minor; track `feature`; `specs/parallel-steps`, slice 3, T-13). A step put back to wait because its intent meets a step already working is now recorded in the trace as an `indaba.step.wait` span (attributes `indaba.step.id`, `indaba.wait.blocker`, `indaba.wait.count`) that lasts until the step is admitted, reset or the run ends. The run view model reads it into the optional `StepView.waitingFor` (and `SpanOwner.kind` gains `wait`), and `watch --plain`, the dashboard and the web run screen say `waiting for <step>`. The release cap stays.
- **Specifications for host process containment and limit handoff** (specification only, no code; track `feature`). `specs/host-process-containment` hardens host runs alongside `agent-sandbox`. `specs/limit-handoff` specifies what happens when a subscription limit stops an agent: a limit becomes a distinct result (`RunResult.limit`), and a step may continue on the next runner of its list or wait for the reset (`on_limit: fail | handoff | wait`, `max_wait`); the default `fail` keeps today's behaviour. Nothing is implemented, so nothing a consumer installs changes.
- **The intent call, the wait and the negotiation of parallel steps** (minor; track `feature`; `specs/parallel-steps`, slice 3, T-12). With a limit above 1, each step that works in a worktree is first asked, in one short call to its own runner, what it will change, provide and need (a shell step's answer is its `touches`); the answer is posted to the board as an `intent`. A step whose intent meets a step already working is put back to wait until that one is `COMPLETED` (at most `max_waits` times, then it is admitted alone). Steps admitted together whose intents meet hold a debate of their own and agree on a contract (`SPLIT` and `INTERFACE` lines), which is posted to the board and carried in each step's work prompt; if they cannot agree and the arbiter does not settle it, the decider a plugin registered with `registerNegotiationDecider` chooses (one after another, an order, or stop), and with none they run one after another. New: `StepExecutor.intent`, `StepRunOptions.contract` and `debate`, `WorkflowEngineOptions.negotiationDecider` (the command line passes what a plugin registered). **Nothing changes in a release**: `PARALLEL_STEP_CAP` stays at 1, and at a limit of 1 no call is made. Known gaps are listed in `specs/parallel-steps/review.md`.
- **Intents, contracts and the negotiation decider, as pure core** (minor; track `feature`; `specs/parallel-steps`, slice 3, T-11). `@indaba/core` gains `Intent`, `Contract`, `parseIntent`, `parseContract`, `INTENT_INSTRUCTION`, `NEGOTIATION_INSTRUCTION`, `contractSection`, `meets`, `mustWait` and `NegotiationDecider`: what a step declares it will change, how two declarations meet (a path against a path, a glob by its literal prefix, or a `NEEDS` against a `PROVIDES`), what steps agree on, and the prompt text for both. Agent text is bounded, cleaned and confined to relative paths before it becomes a value. **`PluginHost` gains `registerNegotiationDecider(decider)`** (the last registration wins), so a host written outside this repository must add it; `RegistryPluginHost` stores it. **`BoardKind` gains `intent` and `contract`** (**Breaking** for code that switches over `BoardKind` exhaustively; the TUI board pane marks both): they belong to the engine, no agent can post them, and they never reach a step's digest, even when `board.read.kinds` names them. Nothing runs yet: the engine side is T-12, and `PARALLEL_STEP_CAP` stays at 1.
- **The views show steps that run at the same time** (minor; track `feature`; `specs/parallel-steps`, slice 2, T-10). The run's header, in `watch --plain` and the dashboard, says `N running` when more than one step is under way, and the web run screen says "Running at the same time: ..."; a run that takes one step at a time reads exactly as before. New: `activeSteps` in `@indaba/engine`. Every view already kept steps apart, so interleaved events and output stay with their step. Showing a step that waits is T-13.
- **Steps run in forks and land one at a time** (minor; track `feature`; `specs/parallel-steps`, slice 2, T-09). With a limit above 1, a step that works in a worktree gets a fork of the run worktree, works there, and its change lands in the run worktree by a three-way apply, one landing at a time in the order steps finish; the `patch` artifact is written after each landing. A landing that conflicts changes nothing and fails the step naming the files (the resolution of slice 4 is not there yet). A retry aborts the running steps it resets and sends them back to `PENDING`; a step worktree that cannot be removed ends the run `FAILED` with "The workspace could not be removed." **No release runs steps at the same time yet**: `PARALLEL_STEP_CAP` (1) stays until negotiation and resolution (slices 3 and 4) are in, so no run changes; `WorkflowEngineOptions.maxParallelCap` lifts it for the engine's own tests.
- **Fork and land for parallel steps** (minor; track `feature`; `specs/parallel-steps`, slice 2, T-08). `GitWorktree` can fork itself into a worktree whose `HEAD` commits its current state, and land a child's change with a three-way apply: a clean landing changes the run workspace, a conflict leaves it as it was and returns bounded, cleaned `ConflictHunk`s with the landing worktree. Exposed as `ForkableWorkspace` and `isForkable`, optional like `RestorableWorkspace`. Nothing uses it yet: the cap of one step at a time stays until steps run in forks (T-09), so no run changes.
- **The pool, the fields and the limit of parallel steps** (minor; track `feature`; `specs/parallel-steps`, slice 1). The run loop now goes through a pool and a pure admission decision, and the limit of steps that may run at once is resolved and recorded: `--parallel <n>` on `indaba run`, the variable `INDABA_PARALLEL`, `parallel.max_steps` and `parallel.max_waits` in `indaba.config`, and the workflow fields `max_parallel` and `max_waits` (a workflow lowers the limit, never raises it). A shell step may declare `touches`. The root span carries `indaba.workflow.max_parallel` and `indaba.workflow.max_parallel.source`. **This release does not run steps at the same time**: until each step has a worktree of its own (slice 2) and the steps negotiate (slices 3 and 4), the limit that runs is `PARALLEL_STEP_CAP` (1), a request for more is recorded as asked and `indaba run` and `indaba plan` say that steps still run one at a time. New: `admit`, `runsInProject`, `parallelGroups`, `Admission`, `AdmitInput` and `WorkflowDefinition.maxParallel`, `maxWaits`, `StepDefinition.touches` in `@indaba/core`; `StepPool`, `WorkflowEngineOptions.maxParallelSteps`, `maxParallelSource`, `maxWaits`, `RunOptions.onStepOutput`, `PARALLEL_STEP_CAP`, `ProjectConfig.parallel`, `ResolvedParallel` in `@indaba/engine`. A run with the default limit behaves as before; its trace differs only by the two root attributes.
- **The terminal dashboard comes with `indaba`** (minor; track `feature`; `specs/tui-default`). `@indaba/tui` moves from an optional peer
  dependency to a dependency of `indaba`, so `npx indaba@next watch` and `run --tui` open the dashboard without a second install, and
  `ink` and `react` enter every consumer's tree. `@indaba/server` (the web view) stays optional: install it next to `indaba`, or
  `npx -p indaba@next -p @indaba/server@next indaba ui`. When the dashboard cannot be loaded, `watch`, `settings` and `run --tui` now
  say so and give the reason instead of telling the user to install the package.
- **`stall` on a step** (minor; track `feature`; `specs/step-stalls`, release 2). A step may set `stall: { after_seconds, retries }`.
  A runner that can report activity stops an attempt that is silent for `after_seconds` (60 to 3600) and returns a result marked
  stalled; the attempt fails with `Stalled: no activity for N seconds.`, never as a timeout. With `retries` left (0 to 3, default 0,
  above 0 needs `isolation: git_worktree` on the step) the engine puts the step's worktree back as it was when the step began and
  runs it again, the next prompt carrying only the stall. The stall retries and `on_failure` are separate budgets. Nothing is on
  by default and a step without `stall` behaves exactly as before. New: `StallPolicy`, `StepDefinition.stall`,
  `MIN_STALL_SECONDS` (60), `MAX_STALL_SECONDS`, `MAX_STALL_RETRIES`, `RunRequest.stallSeconds`, `RunResult.stalled`,
  `StallCapable` and `isStallCapable` in `@indaba/core`; `ProcessSpec.stallSeconds`, `ProcessOutcome.stalled` and
  `STALL_EXIT_CODE` (125) in `@indaba/runners`; `RestorableWorkspace`, `WorkspaceCheckpoint`, `isRestorable`, `checkStalls` and
  `describeStallFinding` in `@indaba/engine` (`GitWorktree` implements the restore as a snapshot, so what earlier steps wrote and
  nobody committed survives). Only `claude-code` can report activity today, and only while it reads its stream; any other runner is
  refused by name in a step that sets `stall`, by `validate`, `plan` and the start of a run. The step span gets
  `indaba.stall.after_seconds`, `indaba.stall.retries` and `indaba.stall.count`, a stalled `invoke_agent` span gets
  `indaba.stall.silent_seconds`, and each stalled attempt adds an `indaba.step.stalled` event. **The smallest `after_seconds` is 60,
  not the 30 the first draft of the specification said:** a measured, healthy 75 second tool call of `claude-code` sent its
  events 30 seconds apart (five calls, one machine; `specs/step-stalls/research.md`). `indaba plan` and `indaba schema` show the
  field. Files git ignores and everything under `.indaba/` are not restored after a stall.
- **`timeout_seconds` on a step** (minor; track `feature`; `specs/step-stalls`, release 1). A step may set its own limit, a
  whole number from 1 to 86400, for each call of a runner and each command of a shell step. It replaces `indaba run
  --timeout` (default 900) for that step; a step without it behaves exactly as before. On a debate step it limits each
  participant call (new optional `RunnerParticipantOptions.timeoutSeconds`); a debate without it is still not bound by
  `--timeout`. The step span gets `indaba.step.timeout_seconds` when set, and `indaba plan` and `indaba schema` show the
  field. New core exports: `MAX_TIMEOUT_SECONDS` and `StepDefinition.timeoutSeconds`. **Note:** the parser has never
  rejected unknown step keys, so a file that already carries a `timeout_seconds` on a step, ignored until now, will start
  to apply. The `stall` block and its retry came in the next release (above).
- **The model's reasoning, apart from its answer.** A runner whose transport streams reasoning (`acp`'s
  `agent_thought_chunk`, OpenRouter's `delta.reasoning` and `delta.reasoning_content`) hands it to the new optional
  `RunRequest.onThought`; a plugin runner uses the same callback. It never joins `RunResult.output`, so a model thinking
  about `AGREEMENT:` or `BOARD note:` changes no vote and posts nothing. The engine dispatches a `StepThought` event per
  chunk, `<id>.events.jsonl` gets `thought` records (redacted, bounded, and counted against the same 2 MiB as the
  output), and the `invoke_agent` span gets `indaba.thought.chars`, never the text. `indaba watch --thoughts` prints
  `[thought]` lines; the dashboard says how many lines a step has and the web view shows them in a shut section.
  `TokenUsage` gains an optional `reasoningTokens`, read from `completion_tokens_details.reasoning_tokens` and recorded as
  `indaba.usage.reasoning_tokens`; it is a breakdown of `output_tokens`, so cost is not charged twice. Specification:
  [specs/agent-reasoning](specs/agent-reasoning/spec.md).
- **Tokens and cost from the `claude-code` runner.** The runner now asks Claude Code for `--output-format stream-json
  --verbose` and reports the tokens (input counts the cache reads and writes) and the `total_cost_usd` of its final
  `result` event, so `indaba watch`, the trace and the summary show them instead of "unknown" (follow-up T-27 of
  [step budgets](specs/step-budgets/spec.md), for this CLI; the others stay unmetered). The call runs on pipes rather than
  a pseudo-terminal and the answer reaches `onOutput` once; `new ClaudeRunner({ reportUsage: false })`, or an `extraArgs` that
  holds `--output-format`, keeps the plain-text call. Specification: [specs/claude-code-usage](specs/claude-code-usage/spec.md).
- **Two cookbooks that build a whole application with agents.** [docs/cookbook-quick-start.md](docs/cookbook-quick-start.md):
  you write a few sentences in `idea.md`, and [`examples/idea-to-app.workflow.ai.yml`](examples/idea-to-app.workflow.ai.yml)
  has agents debate it into a first version, then write a spec-kit constitution, `AGENTS.md`, a spec-kit spec, plan and
  tasks, project skills, tests and code, held to a test gate and a mutation-testing gate (Stryker), before a review
  debate. [docs/cookbook-crud.md](docs/cookbook-crud.md) explains every stage of the same process for one application
  (an inventory CRUD app), with [`examples/crud-inventory.workflow.ai.yml`](examples/crud-inventory.workflow.ai.yml) and a
  black-box acceptance test, [`examples/crud-inventory/acceptance.mjs`](examples/crud-inventory/acceptance.mjs), as a third
  gate. [docs/cookbook-stages.md](docs/cookbook-stages.md) shows what each stage produces, with real excerpts from a run, where the code is while and after a run, and how to watch it. [docs/cookbook-tutorial.md](docs/cookbook-tutorial.md) is a tutorial for new users: what to write in the idea, the principles, `AGENTS.md`, the specification and the skills, how to check each, running the recipe in two halves to review the spec before any code, and how to fix a bad result. All four are on the documentation site. Documentation and examples only; no package changes.
- **A cookbook for writing the specs yourself.** [docs/cookbook-spec-first.md](docs/cookbook-spec-first.md): you write each
  specification by hand (spec-driven development) for an app built one window at a time, and Indaba reviews it:
  [`examples/contacts-review-spec.workflow.ai.yml`](examples/contacts-review-spec.workflow.ai.yml) has two agents debate the
  spec before any code, and [`examples/contacts-review-code.workflow.ai.yml`](examples/contacts-review-code.workflow.ai.yml)
  runs the tests and has them debate the code. After three features the process is kept as a `workflow.ai.yml`
  ([`examples/contacts.workflow.ai.yml`](examples/contacts.workflow.ai.yml)): a spec gate, tasks, tests first, code, a test
  gate with retries and a code review, committed stage by stage to a branch. [docs/cookbook-spec-first-tutorial.md](docs/cookbook-spec-first-tutorial.md)
  gives every text word for word: the constitution, `AGENTS.md`, and the specs of a login window, a contact list window, a
  contact window (add, change, delete) and a CSV export. The playbook's new section
  [Choose a way of working](docs/playbook.md#choose-a-way-of-working) recommends this way for an application you will keep,
  and says what each of the other cookbooks shows. [docs/sdd-patterns.md](docs/sdd-patterns.md) places the cookbooks among
  the spec-driven development frameworks a year on: four pattern families (gated phase pipeline, change deltas, a planning
  team of role agents, gates inside the prompt), what has and has not been measured, a choice matrix by kind of change,
  how Indaba supports each family, and workflow sketches for a bug fix (the test must fail first) and a change across
  components. Documentation and examples only; no package changes.
- **Specification: step stalls.** [specs/step-stalls](specs/step-stalls/spec.md) specifies, in two releases, an optional per-step
  `timeout_seconds` (release 1, implemented above), a `stall` block (a silence limit and a bounded retry in place) and an optional `StallCapable` runner
  interface, with the `claude-code` runner's streaming mode as the activity signal. The `stall` block (release 2) is
  specification only and waits for a measured hang.

### Fixed

- **A debate participant now gets its role's `agent` (#111).** In a `consensus_with` step the role's `agent` was not
  passed to the runner, so `acp` was skipped with "needs an agent" and the debate fell back to the next runner. On a
  machine where ACP works, a debate whose roles list `acp` first now runs over ACP, as an ordinary step does.
- **Removing a task worktree is retried, then forced (#110).** On Windows a handle held inside the folder could make
  `git worktree remove` fail, which marked a run whose steps all completed as `failed`. The removal is now tried four
  times with a doubling wait (250 ms first); if git still refuses, the folder is deleted directly and the registration
  pruned. A run is marked failed for this only when that also fails.

## [0.1.0-alpha.5] - 2026-10-31

The fifth preview, published under the `next` tag. Its point is the run board: steps can leave each other notes, a
debate's messages land on the same board, `indaba plan` and `indaba watch --plain` show it, and the dashboard has a
board pane (`b`). The documentation gains a playbook for people and one for AI agents, and the site serves `llms.txt`
and `llms-full.txt`. Every change is additive; a workflow without `board` fields runs exactly as before, and the one
visible difference is a third file per run in `.indaba/traces`.

### Added

- **The run board, in `@indaba/core`** (minor; track `feature`; `specs/run-blackboard`). `RunBoard` (an append-only board of
  notes between steps, settled by records, rebuildable with `replay`), `buildDigest`, `parseBoardLines`, `BoardKind`,
  `BoardRecorded`, `StepDefinition.board` and an optional `observer` fourth parameter of `ConsensusArbiter.deliberate` and `Tracer.now()`.
  Every run now makes a board and hands it, with the attempt number, to each step; settlement follows the step's result
  and a retry's reset (`WorkflowEngineOptions.board` sets its limits and redaction).
  The step field `board:` (`read`, `post`, `digest_chars`) is parsed, validated with the path of each problem and
  described in the editor schema.
- **The run board, in `@indaba/engine` and `indaba`** (minor; same feature). A step with `board.post` has its reply scanned
  for `BOARD <kind>: <text>` lines (`BOARD fact <key>: <text>` for a fact); a step with `board.read` gets the notes of earlier steps
  added to its prompt as a bounded section. Notes are settled with the step: accepted when it completes, discarded when it
  fails, replaced when a retry resets it. A debate's messages, outcome and ruling are put on the board by the engine. Every
  run writes `.indaba/traces/<traceId>.board.jsonl` (`BoardWriter`, read with `BoardReader`), redacted as the event stream is;
  a failure to write it never fails the run and is reported once on the root span (`indaba.board.degraded`). New span
  attributes: `indaba.board.digest.entries`, `.digest.chars`, `.digest.omitted`, `indaba.board.posted`, `indaba.board.ignored`.
  `indaba plan` prints a `board:` line under each step that has the field, and `indaba watch --plain` ends with the board
  (a run with no board file prints what it did). Workflows without `board` fields run byte for byte as before; the trace file
  and event stream are pinned by a test against files the older code wrote. The new third file in `.indaba/traces` is the one
  visible difference.
- **The board pane, in `@indaba/tui`** (minor; same feature). `b` opens the board in the dashboard: one line per entry with a
  symbol and a word per kind, filters by step, kind and sender, the facts, one entry in full, and plain messages when there is
  no board file yet or the board is incomplete. `watch` follows the board file beside the trace. Exports: `reduceBoard`,
  `boardAction`, `boardRows` and the related state functions. On a terminal at least `DOCK_COLUMNS` (160) wide, with a board,
  the pane is docked beside the steps and the output; `computeLayout` takes an optional `{ dock }`, `Layout` gains `dockWidth` and
  `dockRows`, `Screen` gains `dock`. The width is a first choice from rendering a few sizes, not a measurement.
- **Playbooks, and documentation for machines.** [docs/playbook.md](docs/playbook.md) has a recipe for each way of working, with terminal
  pictures made from real output; [docs/ai-playbook.md](docs/ai-playbook.md) is for an AI agent that uses Indaba (the loop, exit
  codes, the files, the board grammar, failures and what to do). The site build now also writes `llms.txt` (an index) and
  `llms-full.txt` (every page in one Markdown file) at the site root, so they always match the documentation; `examples/board-handoff.workflow.ai.yml` shows the board.

## [0.1.0-alpha.4] - 2026-10-28

The fourth preview, published under the `next` tag. Its point is `@indaba/server`: the `0.1.0-alpha.3` on npm cannot
be installed, and this one can, so `indaba ui` works from npm (`npm install -g indaba@next @indaba/server@next`). Every
package now has a README on npm, and the documentation site is up to date. No behaviour of the engine, the runners or
the CLI changes.

### Fixed

- **`@indaba/server` installs from npm again with the next release** (patch; track `chore`; `.github/workflows/release.yml`,
  `scripts/smoke-pack.mjs`). Its `0.1.0-alpha.3` was published by hand with `npm publish`, which kept the
  `workspace:*` ranges on `@indaba/core` and `@indaba/engine`, so `npm install @indaba/server` fails with
  `EUNSUPPORTEDPROTOCOL`. The release workflow now packs and stages it with the other packages, and before staging
  it audits the tarballs: every published package present, the tag's version, and no `workspace:`, `link:`, `file:`
  or `portal:` range left. `pnpm smoke` runs the same range check.

### Documentation

- **Every package has a README** (patch; track `chore`; `packages/*/README.md`, `scripts/smoke-pack.mjs`). The pages
  of the packages on npm were empty. Each published package now carries a README: what it is, how to install it,
  how it is used, and links to the documentation site. The runners' npm description names all of them. `pnpm smoke`
  and the release's tarball audit now refuse a published package without a README.
- **The documentation site matches 0.1.0-alpha.3** (patch; track `chore`; every page of `docs/`, `README.md`, the
  landing page). The pages still described 0.1.0-alpha.2 as the newest preview, the web view as unpublished and
  read-only, and most of phase 6 of the roadmap as planned. They now give the alpha.3 versions, the commands and
  options as built (`ui`, `settings`, `report`, permission levels, `--allow-full-access`), the Workflows, editor and
  Settings screens, the plugin contracts as exported, and the roadmap's built and not-built work. `@indaba/server`
  0.1.0-alpha.3 is on npm but cannot be installed (its manifest kept `workspace:*`), so the pages say to run
  `indaba ui` from a checkout for now.
- **The vision page describes the TypeScript implementation** (patch; track `chore`; `docs/vision.md`). The page still
  presented Indaba as PHP 8.4 with Symfony, PHPStan and Composer, under a supersession note. It now states the same
  mission, modules and workflow contract as built: TypeScript for Node 22+, the pnpm packages, the current runners,
  `pnpm test` in the example. The PHP original stays in git history, and the "kept verbatim" rule is retired.

- **Pattern: a review debate** (patch; track `chore`; `docs/workflow-format.md`, `examples/review-debate.workflow.ai.yml`).
  A debate that reviews work ended `max_rounds_exceeded` although the reviewers agreed with each other, because
  `AGREEMENT` was defined as "the work is good" and they kept answering `CRITIQUE`. The docs (and so the docs site)
  now describe the pattern: `AGREEMENT` means "I accept the other reviewers' findings", `CRITIQUE` means a finding is
  missing or wrong. The example uses it. No engine behaviour changes.

## [0.1.0-alpha.3] - 2026-10-26

The third preview, published under the `next` tag. It adds `indaba ui` (the web view and `@indaba/server`, now staged by the release workflow too), permission levels, the Workflows screen and the graph editor, and the logging settings. Entries below are the detail.

### Added

- **Edit a workflow on the graph in `indaba ui`** (patch; track `feature`; spec `specs/web-app-editing-graph`, step 3c of
  `specs/web-app`; `@indaba/web`). The workflow editor screen (`/workflows/{id}`) gains **Graph** alongside **Form** and
  **Source** on the same draft. `buildWorkflowGraph` in `@indaba/web` lays out the draft's steps deterministically with
  `@dagrejs/dagre` (left to right, or top to bottom below 640 px) and keeps dangling `depends_on` and `on_failure.target`
  references visible on the step card and in the **Connections** panel without silent repair. A **Bricks** palette adds
  an **Agent step**, **API step**, **Shell step** or **Debate**, or sets **Retry a step**, **Escalate** or **Fail** on the
  selected step, by click/Enter or drag-and-drop; handles on addressable steps connect `depends_on` (`out` to `in`) and
  `retry_step` (`fail-out` to `fail-in`); the side panel edits the selected step's connections, order and schema-driven
  fields through the sequential edit queue. No public API or dependency changed.

- **The Workflows screen: the registry from the page** (minor; track `feature`; spec `specs/web-app-registry`; `@indaba/core`, `@indaba/engine`,
  `indaba`, `@indaba/server`, `@indaba/web`; web contract 1.6.0). A **Workflows** item in the header opens a table (`apsw-gridwright`, already a
  dependency) of every workflow the registry lists, hidden and missing ones included on request: name, project, tags, last result, last cost, last run and
  state. From it a person edits an entry's name, project and tags, hides or shows it, copies it into another folder of the registry (and sees the places
  to review), imports a folder by typing its path once and confirming the folder Indaba resolved it to, removes an entry that a scan would not list again
  (never deleting a file), and scans on request. New resources `GET /api/v1/registry` and `POST /api/v1/registry/{scan, roots/resolve, roots, {id}/annotate,
  {id}/copy, {id}/remove}`, served only when the command line supplies a `RegistryControl`; the server writes nothing itself. **Widened behaviour:** `indaba ui`
  now also covers the folders of `indaba workflows add` (the per-user list), so a folder added on either side shows on the other, and a workflow of it can
  be run from the page after its usual confirmation. New in `@indaba/core`: the `Registry*View` and `Registry*Request` types; in `@indaba/engine`:
  `isWorkflowFileName`. No dependency added.

- **Agent permissions in the page and the editor** (minor; track `feature`; spec `specs/agent-permissions`, T-14; `@indaba/core`, `@indaba/engine`,
  `@indaba/runners`, `indaba`, `@indaba/server`, `@indaba/web`; web contract 1.5.0). `indaba catalog` and the editor's catalog gain, per runner,
  `permissions: { read, edit, full }`, each with a `mode`, a `scope` and a `note` id (optional, so `catalog` stays `1`); a runner that does not
  implement `PermissionCapable` is listed as unable to hold any level. The permissions field of the form offers the levels: *Read only* writes
  `{ level: read }`, *Edit only these folders* `{ level: edit, fs: { write } }`, *Full access* `{ level: full }`, switching presets is one edit per path and
  removes the keys the new shape forbids, a level the runner of the step cannot hold is refused in plain words, and a level only checked after the step
  or an `edit` whose commands are not limited says so. A block written before levels existed is still shown under its preset's name, marked old style,
  and is rewritten only when changed; the old Full access is not `level: full`. `POST /runs` accepts `fullAccessConfirmedHash` and answers
  `409 full_access_required` with the steps whose agent has `full` access, **every time** a run starts, whether or not the file was confirmed before; with
  the hash the server starts the child with `--allow-full-access=page`. `RunSummaryOfUse` gains `fullAccessSteps`. The Run confirmation lists those
  steps. New in `@indaba/core`: `permissionMapOf`, `CatalogPermissions`, `FullAccessStep`, `FullAccessRequired`. No dependency added.

- **Agent permissions: `permissions.level`** (minor; track `feature`; spec `specs/agent-permissions`, core, engine, runners and CLI; the page
  and the editor presets are the entry above). A `permissions` block gains `level` (`read`, `edit`, `full`) and is valid on a role and in
  `defaults` (the step's, else the role's, else `defaults`'s, whole). Each runner turns a written level into its own arguments, placed after
  `extraArgs`; `validate`, `plan` and run start refuse a level a runner of the chain cannot hold and state, for a step with no level, the
  built-in default its runner applies. `indaba run --permissions [<step>=]<level>` lowers levels for one run; `--allow-full-access` acknowledges
  steps at `full` when there is no terminal. A runner refused a permission in headless mode (`antigravity`) now fails the step with a fixed reason.
  New in `@indaba/core`: `PermissionLevel`, `PermissionCapable`, `resolvePermissions`, `applyBound` and friends; `RunRequest.permissionLevel`;
  span attributes `indaba.permissions.level`, `.mode`, `.scope` and `indaba.permissions.full_acknowledged`. **Behaviour change to know:** a
  `permissions` block that a file already carried on a role or in `defaults` was ignored and now applies. Nothing else that exists changes; the
  removal of the runners' built-in defaults is a later labelled release. `ask` is reserved. No dependency added.

- **`indaba ui` lists the workflow registry** (minor; track `feature`; spec `specs/workflow-registry`, slice 2). The Run a
  workflow panel lists the registry of the served folders by the registry's ids: each workflow with the name, project
  and tags set by `indaba workflows annotate` and its last run (state, when, cost); hidden ones behind a toggle; the list
  asked for again when the window gains focus, the folders scanned at most every 30 seconds; a deleted file is not
  offered. `WorkflowSummary` in `@indaba/core` gains optional `tags`, `hidden` and `lastRun`; `@indaba/server` takes a
  workflow id of 16 or 32 hexadecimal characters; `CONTRACT_VERSION` is `1.4.0`. No dependency added.

- **The workflow registry and `indaba workflows`** (minor; track `feature`; spec `specs/workflow-registry`, slice 1).
  `indaba workflows list | scan | add | annotate | remove | copy` lists the workflow files of the current folder and of
  folders you add (kept in `<user config>/indaba/workflow-roots.json`), each valid or with its first problem, its last
  run (matched by the workflow's name within its folder), your name, project and tags, or hidden. The list is a JSON
  index per folder in `.indaba/registry/`, with a `.gitignore` so it stays on the machine; files are never deleted or
  rewritten, and a copy is written beside the others with `wx` and says what to review. New in `@indaba/core`:
  `WorkflowRegistry`, `RegistryEntry`, `RegistryScanReport`, `RegistryAnnotation`, `RegistryCopy`, `RegistryOrigin`,
  `RegistryValidation`, `RegistryErrorCode`, `RegistryError`, and the optional `PluginHost.registerRegistry`. New in
  `@indaba/engine`: `FileWorkflowRegistry`, `REGISTRY_INDEX`, and the walk and confined read the page already used,
  moved from the command line (`scanWorkflowFiles`, `readWorkflowFile`, `UnreadableWorkflow`, `tooLarge`, the scan
  limits, `DEFAULT_WORKFLOW`, `MAX_WORKFLOW_BYTES`); what they find is unchanged. No dependency added.

- **Edit a workflow as a form in `indaba ui`** (minor; track `feature`; spec `specs/web-app-editing-forms`, step 3b of
  `specs/web-app`). The workflow screen has **Form** and **Source**, two views of one draft; the form comes first when the
  file can be read. Its fields are read from the workflow's JSON Schema and its choices from the catalog and the file:
  the name, each role's runner and model, and every field of a step but `agent` and `guards`, with presets for what a
  step's agent may change (read only, edit only these folders, full access). Each change is one edit of its path, so the
  file's comments and layout stay; steps can be added, removed and moved; a problem is shown at its field. New in
  `@indaba/core` (types only): `JsonValue`, `JsonObject`, `WorkflowPath`, `WorkflowEdit`, `EditWorkflowRequest`,
  `WorkflowEditResponse`, `WorkflowNotEditable`, `WorkflowEditRefused`, `CatalogEntry`, `EditorCatalog`,
  `EditorResponse`, and `path` on `WorkflowProblem`. New in `@indaba/server`: `WorkflowEditor`, `WorkflowEditorError`,
  `MAX_EDITS`, `MAX_PATH_PARTS`, `MAX_KEY_LENGTH`, `MAX_VALUE_DEPTH`, `ServerOptions.workflowEditor`,
  `GET /api/v1/editor` and `POST /api/v1/workflows/edit`; the check and save answers carry `path` on their problems.
  `CONTRACT_VERSION` is `1.3.0`. The page's first view of a workflow is the form when it can be read (it was the text).
  No dependency added.

- **Descriptions, and `indaba catalog`** (minor; track `feature`; spec `specs/workflow-editor`, part 3).
  `Runner`, `Guard` and `Adjudicator` in `@indaba/core` may carry an optional `description`, one line a wizard shows
  next to the name; every built-in has one (this also delivers `specs/debate-arbiter` T16). `Described` is exported;
  `AdjudicatorRegistry`, `GuardRegistry` and `RunnerRegistry` gain `describe()`. `catalogOf(sources)` and the
  `Catalog` shape in `@indaba/engine` list the runners, guard types and arbiters of an installation, cleaned and cut
  at 200 characters, with the format's allowed values; `indaba catalog [--json] [--plugin <spec>]` prints it (exit
  `1` when a plugin fails to load, `2` for a usage error). `voters`, `prompts` and `values.promptAdditions` are empty
  until later features fill them.

- **Edit a workflow file without losing its text, and its JSON Schema** (minor; track `feature`; spec
  `specs/workflow-editor`, part 2). `WorkflowDocument` in `@indaba/engine` holds a workflow's text and edits it by path
  (`get`, `set`, `remove`, `has`) and by step id (`addStep`, `removeStep`, `moveStep`); everything not edited stays byte
  for byte (comments, blank lines, key order, quoting), and every edit is checked by reading the result back.
  `problems()` places what `indaba validate` reports. It refuses keys that reach a prototype, values that are not plain
  JSON, text over 1 MiB (`MAX_DOCUMENT_BYTES`) and more than 100 aliases (`MAX_ALIASES`), with a
  `WorkflowDocumentError` naming the path. `workflowJsonSchema()` and the new command `indaba schema` give the file's
  JSON Schema (draft 2020-12), kept equal to the parser by a test. `ajv` joins the development dependencies for that
  test; nothing new ships.

- **Every problem of a workflow file, placed** (minor; track `feature`; spec `specs/workflow-editor`, part 2, T5 and
  T5b). `WorkflowParser.diagnose(text)` in `@indaba/engine` answers the problems `indaba validate` reports (the same
  sentences: errors, or the warnings of a valid file), each with its `path` (`$.steps[0].role`), `severity`, and a
  1-based `line` and `column`; a missing key points at the mapping that lacks it. New exports: `Problem`, `Path`,
  `pathText`. The source view of `indaba ui` now has a line for every problem, not only for YAML syntax. `parse` and
  `validate` are unchanged.

- **Edit a workflow's text from `indaba ui`** (minor; track `feature`; spec `specs/web-app-editing-core`, step 3a of
  `specs/web-app`). **Edit** in the Run a workflow panel opens a workflow file as text, with line numbers, the problems
  `indaba validate` would report as you type (with line and column for YAML syntax), **Save**, and **Run** once the
  saved file is valid. A save is against the version read: a file changed on disk since is not overwritten, and the
  page shows both versions to choose from. A save writes a temporary file beside the target and renames it over, keeping
  its permission bits. Saving changes the content hash, so the next Run asks for a confirmation again. New in
  `@indaba/core` (types only): `WorkflowProblem`, `WorkflowSourceResponse`, `SaveWorkflowSourceRequest`,
  `SaveWorkflowSourceResponse`, `WorkflowChangedOnDisk`, `CheckWorkflowRequest`, `WorkflowCheckResponse`. New in
  `@indaba/server`: `WorkflowStore`, `WorkflowStoreError`, `MAX_SOURCE_BYTES`, `MAX_SOURCE_BODY_BYTES`,
  `ServerOptions.workflowStore`, `GET` and `PUT /api/v1/workflows/{id}/source`, `POST /api/v1/workflows/check`;
  `CONTRACT_VERSION` is `1.2.0`. No dependency added.

- **Run and Stop from `indaba ui`** (minor; track `feature`; spec `specs/web-app-actions`, the first slice of step 2 of
  `specs/web-app`). The Runs screen has **Run a workflow**: a panel with the workflow files of the served projects (a
  bounded search; an invalid file listed with its problems and not runnable). The first run of a workflow's content shows
  what its file says it will use (runners, commands, permissions, steps that need a person) and runs on confirmation;
  the confirmation is kept per SHA-256 of the file in the user's configuration folder, outside every project. Each run
  is an `indaba run` of its own, from a copy of the confirmed bytes under `.indaba/run-inputs/`. The Run screen has
  **Stop** for a run the page started, which stops it as Ctrl+C does; closing `indaba ui` stops the runs it started
  (cancel, five seconds, then the process tree). New in `@indaba/core` (types only): `WorkflowSummary`,
  `WorkflowListResponse`, `RunSummaryOfUse`, `StartRunRequest`, `StartRunResponse`, `ConfirmationRequired`,
  `StartStatusResponse`, `StopRunResponse`, and `canStop` on `RunResponse`. New in `@indaba/server`: `RunControl`,
  `RunControlError`, `MAX_CONCURRENT_RUNS`, `ServerOptions.runs`, `GET /api/v1/workflows`, `POST /api/v1/runs`,
  `GET /api/v1/starts/{id}`, `POST /api/v1/runs/{id}/stop`; `CONTRACT_VERSION` is `1.1.0`. Without `runs` the server
  is the read-only one. No dependency added.

- **The cost of a run in the list of runs** (minor; track `feature`; spec `specs/web-app`, task T-23, answer 1 of the
  sketches). `RunSummary` gains `cost` (`RunCost` in `@indaba/core`: `usd`, `unknown`, `calls`, the shape
  `RunState.cost` already had), filled by `TraceReader.listRuns` with the reducer a run's own view uses, so the two never
  disagree; `GET /api/v1/runs` carries it. The Runs screen of `indaba ui` has a Cost column (`unknown`, `at least … (partial)`
  and `$0.00 (no model calls)` as on the Run screen) with what the cost is made of in a tooltip, and the Run screen has a
  table of the cost of each step that called a model. Code that builds its own `RunSummary` value adds the field.
- **The discussion of a debate, kept and shown** (minor; track `feature`; spec `specs/web-app`, task T-21). When a debate
  step ends, the engine keeps its messages (round, sender, type, text, and the ruling if one was asked for) as
  `<traceId>.<stepId>.json`, redacted and with control sequences dropped, in `.indaba/discussions` or the folder given
  with `indaba run --discussion-dir <dir>`. The server answers
  `GET /api/v1/runs/{id}/steps/{step}/discussion` (404 `discussion_not_found` when none was kept) and looks in each
  root's default folder plus any `indaba ui --discussion-dir <dir>`. The step panel of a debate has a closed
  `Show the discussion` section: the rounds, who said what, where each participant ended, and the ruling, as plain text.
  New in `@indaba/core`: `DiscussionView`, `DiscussionMessage`, `DiscussionRuling`, `DiscussionResponse` (types only);
  in `@indaba/engine`: `DiscussionStore`, `discussionOf`, `DISCUSSION_DIRECTORY`. A run from before this change has no
  messages and the page says so.
- **The page stops asking a server that is not there** (minor; track `feature`; spec `specs/web-app`, answer 2 of the
  sketches). After 8 failed attempts in a row (about half a minute with the growing waits; a starting value, not a
  measurement) a stream reports `unavailable`; the header says `Server stopped`, a banner says what to do, and a
  `Check again` button asks the server once and restarts the screen's streams when it answers. The state on screen stays
  as the last known one.
- **`@indaba/server`, the local server of the web view** (minor, below 1.0; track `feature`; spec `specs/web-app`, tasks
  T-01 to T-06, T-10 and T-12). A new optional package. `startServer({ roots, staticDir, port?, token?, pollMs?, sleep?,
  coalesceMs?, discussionDirectories?, logger? })` returns `{ url, port, close() }`, and `CONTRACT_VERSION` is `1.0.0`. It answers
  `GET` only, under `/api/v1`: `/contract`, `/runs`, `/runs/{id}`, `/runs/{id}/events` (Server-Sent Events, resumable
  with `Last-Event-ID`), `/runs/{id}/steps/{step}/log`, `/runs/{id}/steps/{step}/discussion` and `/events` (a run
  started or ended). Its defaults are part of the contract, and changing any of them later is a major: it listens on
  `127.0.0.1` only, requires `Authorization: Bearer <token>` on every API request with a new random token at each start,
  accepts only its own `Host` (`localhost`, `127.0.0.1` or `[::1]` with its port), refuses every other method, sends no
  CORS header, and serves the page with a Content-Security-Policy that allows no inline script. Run and step ids are
  matched before any path is built, and every text of a run (output, reasons, names of the workflow, the steps' runners
  and models, states, tool kinds) is sent with control and escape sequences removed. The built page ships in the
  package's `page/`. With `logger` (the contract of `specs/logging`) it records its start and stop with the address but
  never the token, each refused request, each stream opening and closing and a failed request; `indaba ui` hands it the
  command's logger, so all of it lands in `.indaba/logs`. `loggedPath` is exported. New in `@indaba/core`, as declarations only: the `web-contract` types (`RunSnapshot`, `RunSummary`,
  `RunCost`, `ApiError`, the request, response and stream types), and `RunState`, `StepView`, `AttemptView`,
  `RunnerView`, `SkippedRunnerView` and `RunStatus`, which moved from `@indaba/engine`; the engine re-exports them, so no
  import path breaks.
- **`indaba ui [--root <dir>]... [--discussion-dir <dir>]... [--port <n>] [--no-open]`** (minor; track `feature`; spec `specs/web-app`, task T-11). Starts
  the local server over the runs of one or more projects, prints the address with its token, opens the browser unless
  `--no-open`, and serves until Ctrl+C. `@indaba/server` is loaded on demand like `@indaba/tui` (an optional peer
  dependency of `indaba`), and says what to install when it is missing; `@indaba/server` gains `defaultPageDirectory()`.
  The browser is opened with `rundll32`, `open` or `xdg-open` and the address as one argument, never through a shell.
- **The page of `indaba ui`** (minor; track `feature`; spec `specs/web-app`, tasks T-07 and T-08). A new private
  package, `@indaba/web`, built into static files for `@indaba/server` to serve: the runs on this machine in an
  `apsw-gridwright` grid, and one run live, with its steps as a graph (React Flow, laid out left to right by
  `@dagrejs/dagre`), the failure route drawn, every step selectable from the graph or the step list, what happened in
  it and what happens if it fails, its tries and its output as plain text, and the cost with unknowns marked. Light
  and dark themes that follow the system, keyboard and screen-reader use, and a phone at 320 px, where the graph runs
  top to bottom. While the connection is down every state says `last known` in words as well as turning grey. Opening a
  run adds one entry to the browser's history, so Back leaves it at once. The token is read
  from the address fragment, removed from it and kept in memory; the event stream is read with `fetch` so it carries
  the header, and resumes after a drop. It starts nothing and changes nothing. The page is not published on its own
  and adds nothing to a consumer's dependencies: its build ships inside `@indaba/server`, in `page/`, with
  `page/THIRD-PARTY-LICENSES.txt` carrying the licence of every library it bundles (task T-10). `indaba ui` serves it, and `pnpm try:ui`
  serves it from a checkout (`--demo` runs a small workflow with a retry first, with no agent or key). Documented in
  `docs/web-view.md`, and for contributors in `docs/web-view-development.md`.
- **A run records the shape of its workflow** (minor; track `feature`; spec `specs/web-app`, task T-20). When a run
  starts, its root span gains `indaba.workflow.structure`: every step, in the order the engine runs them, with
  `depends_on` and `on_failure`, as one JSON string. It is written once, on the root, because a step's own span exists
  only when the step runs. New in `@indaba/core`: `RunState.structure`, `StepStructure` and `StepFailureRoute`. New in
  `@indaba/engine`: `describeStructure`, `readStructure`, `WORKFLOW_STRUCTURE_ATTRIBUTE` and `MAX_STRUCTURE_STEPS`. The
  reducer fills `structure` and leaves it `undefined` for an older run or a value it cannot trust; `steps`, the dashboard
  and the plain output are unchanged.
- **Every command keeps a log file** (minor; track `feature`; spec `specs/logging`). With no setup, `indaba
  validate`, `plan`, `run` and `watch` append JSON lines to `.indaba/logs/indaba-<yyyy-mm-dd>.log.jsonl` in the
  project (for `run`, the one of `--workdir`): a `process.start` record (command name, Indaba, Node, platform and
  architecture, never the arguments) and a `process.end` record with the exit code. A file is closed at 10 MiB and
  10 files are kept; both are starting values, not measurements. `warn` and above also go to standard error as one
  plain line; standard output does not change. New options on every command: `--log-level <error|warn|info|debug>`
  (default `info`; also the variable `INDABA_LOG_LEVEL`, which the option overrides) and `--log-dir <dir>` (a
  relative folder must stay inside the project). An unknown level is a usage error, exit code 2. A folder that cannot
  be written costs one warning and the command goes on. New in `@indaba/core`: `Logger`, `LogRecord`, `LogSink`,
  `createLogger`, `noopLogger`, `LOGGING_DEFAULTS`, `LOGGING_SETTINGS`, `resolveLoggingSettings` and the optional
  `PluginHost.logger`. New in `@indaba/engine`: `FileLogSink`, `logEngineEvents` (every step state change and every
  span that ends with an error is a record with its task, step or trace id; at `debug`, what a step streams) and the
  logging contract re-exported. New options: `logger` on `createEngine` of `indaba` and on `watch` of `@indaba/tui`.
  A plugin logs through `host.logger`.
- **Logging is configured in `indaba.config`, reaches Graylog and any JSON collector, and a plugin can add a sink**
  (minor; track `feature`; spec `specs/logging`). A YAML file `indaba.config` in the project root may hold a `logging:`
  section: `level` and a list of `sinks`, each `file` (`folder`, `maxFileBytes`, `maxFiles`), `stderr`, `gelf` (GELF
  1.1 over `http(s)://`, `tcp://` or `udp://`, for Graylog) or `http-json` (one JSON record per POST), each with its
  own `level`. A missing file means the defaults; an unknown key, a wrong type or an unknown section is a usage error
  naming the key, exit code 2. `--log-level`, then `INDABA_LOG_LEVEL`, then the file decide the level; `--log-dir`
  replaces the folder of every file sink. A remote sink never holds up a command: it queues (1000 records; the oldest
  `debug` ones go first when full), gives an attempt 5 seconds, retries 3 times while the collector is up and once
  while it is down, costs one warning per outage, and `flush` waits at most one timeout; all of them are settings and
  starting values, not measurements. A collector's credential is the NAME of a variable (`secretEnv`), sent as the
  `Authorization` header and redacted from every record; an address with a user name or password is refused. The
  redaction of every record now also removes bearer tokens, `Authorization` values, API-key and token shapes (OpenAI
  style, GitHub, GitLab, Slack, AWS, Google, JWT, private key blocks), a credential in a URL query or fragment
  (`#token=`) and a URL's password; the same rule now redacts the errors, traces and events the command line already
  redacted. The built-in runners record every process they start and end (the program's name, never its arguments)
  and every HTTP request (host and path, never the query or headers). A second Ctrl+C now writes the last records
  (for at most 2 seconds) before leaving; a third leaves at once. New in `@indaba/core`: `createRedactor`,
  `secretValuesOf`, `REDACTED`, `LogSinkRegistry` (`createLogger` now also returns `addSink`),
  `loggingSettingsToConfig`, `defaultLoggingSettings`, `Plugin.logSinks` and the optional
  `PluginHost.registerLogSink`. New in `@indaba/engine`: `GelfLogSink`, `HttpJsonLogSink`, `RemoteLogSink`,
  `parseCollectorAddress`, `readProjectConfig`, `parseProjectConfig`, `writeLoggingConfig` and `PROJECT_CONFIG_FILE`.
  New in `@indaba/runners`: `LoggingProcessSpawner`, `LoggingStreamingSpawner`, `loggingFetch` and the `logger`
  option of `RunnerRegistry.withDefaults`. New in `indaba`: `CreateEngineOptions.logSinks`.
- **`indaba report [run]` and `indaba settings`** (minor; track `feature`; spec `specs/logging`). `report` writes one
  redacted folder under `.indaba/reports/` (or `--out`) with the log lines of the commands that ran the run, its trace
  and events, the workflow file, `indaba.config` and the environment, says what it could not include, and sends
  nothing. `settings` prints the logging settings in use (`--plain`, or without a terminal) or, with `@indaba/tui`,
  opens a Settings screen: each value with its default beside it, checked as it is typed by the same rules as the
  file, a test record through one sink, and Save, which writes `indaba.config` keeping its comments and other keys.
  A collector's credential is entered as a variable's name; the screen shows whether it is set, never its value. New
  in `@indaba/tui`: `editLoggingSettings` and the pure state behind it (`reduceSettings`, `buildSettingsScreen`, ...);
  the engine re-exports the settings description so the dashboard takes it from there.
- **A Settings screen in `indaba ui`** (minor; track `feature`; spec `specs/logging`). `/settings` shows the same
  settings with their defaults, checked by the server as they are typed, a test record per sink, and Save. It is the
  one thing the server writes: `GET`/`PUT /api/v1/settings/logging`, `POST .../check` and `POST .../test`, only when
  the command line supplies `ServerOptions.loggingSettings` (it does, for the first `--root`), with the token, the
  `Host` check, a same-origin check, JSON bodies of at most 64 KiB; every other address still answers `GET` only.
  New in `@indaba/core`: `SINK_DEFAULTS`, the response shapes and `ApiError.problems`.
- **The list of runs names the workflow** (minor; track `feature`; spec `specs/watch-workflow-name`). `indaba watch`
  with no run id prints `<id>  <status>  <started>  <workflow>`; the workflow comes last so a script that reads the
  first three columns keeps working, and a run whose name is unknown shows `-`. The name is read from a file, so it
  is printed as plain text on one line and cut at 60 characters. New in `@indaba/engine`: `RunSummary.workflow` and
  the same field on what `summariseRun` returns.
- **A debate can have an arbiter** (minor; track `feature`; spec `specs/debate-arbiter`). A debate step may set
  `arbiter: "human"` (or the name of one a plugin registers). When its debate ends `stalled` or
  `max_rounds_exceeded`, the arbiter rules `accept` (the step completes) or `reject` (it escalates, with the note)
  instead of escalating at once. `human` asks in the terminal; with no terminal, `--tui` or a cancel it cannot
  answer, so the step escalates exactly as before. New in `@indaba/core`: `Adjudicator`, `Ruling`, `Verdict`,
  `RulingRequest`, `AdjudicatorRegistry`, the step field `arbiter` and `PluginHost.registerAdjudicator`. New span
  attributes: `indaba.arbiter.kind`, `.verdict`, `.source` and `.memo`. Every debate step now also writes
  `.indaba/artifacts/<step>.transcript.md`; a ruled one writes `<step>.ruling.md`.
- **A retried step shows each attempt** (minor; track `feature`; spec `specs/attempt-history`). The dashboard and
  the plain view showed a retried step only as `attempt 2` and the reason of the current attempt; the reason of an
  earlier one was dropped when the step ran again. They now print a line for each earlier attempt, such as
  `attempt 1: failed after 3s: tests red`. New in `@indaba/engine`: `StepView.history` (the newest 20 attempts),
  `AttemptView`, `MAX_ATTEMPTS_KEPT` and `attemptLines`. An agent CLI's own internal retries are not recorded and are
  not shown.
- **A decision ledger** in `.indaba-decisions/<workflow>.jsonl`, meant to be committed. Every ruling is appended as
  one JSON line (verdict, redacted note, outcome, rounds, commit, time; never the transcript). Before a debate
  runs, a ruling for the same workflow, step, goal and committed files is reused and the debate is skipped; with
  uncommitted changes, or outside git, nothing is reused. A malformed line fails the step, naming file and line.
- `examples/review-debate.workflow.ai.yml`: `claude-code` and `antigravity` review a project and debate it.
- **OpenCode** (minor; track `feature`; spec `specs/opencode`). `agent: "opencode"` on an `acp` role starts `opencode acp`
  and passes on only `OPENCODE_`, `ANTHROPIC_`, `OPENAI_`, `GOOGLE_`, `GEMINI_` and `OPENROUTER_` variables. A new `opencode`
  runner (`OpenCodeRunner`, `opencode run [--model <m>] <prompt>`) is the last-resort CLI transport, so
  `runner: ["acp", "opencode"]` is the chain; it never adds `--auto`. `ACP_AGENT_PRESETS` gains the key `opencode`.
  No dependency is added, and the flags follow OpenCode's documentation but have not yet been run against an
  installed OpenCode.
- **A run event stream** (minor; track `feature`; spec `specs/tui`). Every `indaba run` now also writes
  `.indaba/traces/<traceId>.events.jsonl` while it runs: one record per line for each span start and end, each
  step status change (`PENDING -> RUNNING -> ...`) and each chunk of output a step streams. It exists so
  something can follow a run live: the trace file only gets a span when the span ends, and records neither
  step states nor output. Output is passed through the same credential redaction the command line uses for its
  own messages (variables named like a key, token, secret, password or credential), cut to 4096 characters a
  record, and capped at 2 MiB a run, after which one `truncated` record is written. It can still hold whatever
  an agent printed, so it stays under `.indaba/` (gitignored, local).
- **`@indaba/tui`**, an optional terminal dashboard for a run (minor; track `feature`; spec `specs/tui`). A new
  package built on Ink 8 and React 19, both MIT and pinned exactly, and used by nothing else: steps on one side,
  the selected step's output on the other, keys for selecting, scrolling, following and help, a stacked layout
  below 80 columns, and a notice below 40x8. Every state is a glyph and a word as well as a colour, text from an
  agent is stripped of terminal control sequences before it is drawn, and the terminal is always given back
  (raw mode off, cursor shown) even when drawing fails. It follows a live run or replays a finished one at 1x or
  10x. `indaba watch` opens it on a terminal when it is installed.
  It always draws interactively on a terminal, even when `CI` is set, instead of leaving Ink to treat that as "no
  screen" and write only the last frame.
- **`indaba watch` opens the dashboard** on a terminal when `@indaba/tui` is installed (minor; track `feature`).
  `--plain` or `--output` print lines as before, `--ascii` draws without box or arrow characters, and with no
  terminal, or with the package absent (it says how to install it), the command prints lines. `indaba` lists
  `@indaba/tui` as an optional peer dependency, so `indaba` alone installs none of Ink or React.
- **`indaba run --tui`** (minor; track `feature`; spec `specs/tui`): starts the run in a process of its own and
  opens the dashboard on it, so closing the screen never decides whether the run lives. Quitting asks to detach (the
  run goes on) or cancel (it stops and removes its worktree); an interrupt on the command line cancels. Cancel is a
  message over the child's channel, not a signal, so it stops the run gracefully on Windows too. It needs a
  terminal and `@indaba/tui`, and starts nothing without them.
- **`indaba watch [run]`**: follow a run from the files it writes, or read a finished one. With no run it lists
  them, newest first; a run is its id, a unique start of it, or `latest`. It prints each step change and runner
  start and end as it happens (`--output` adds the streamed lines), then a final view, and exits the way the run
  did (0 completed, 1 failed, 2 escalated, 130 cancelled, 3 when the files end without a final state or the run
  goes quiet for `--stale` seconds). `--replay [--speed 1|10]` plays a finished run with its original timing. Agent
  text is stripped of terminal control sequences before it is printed. Plain output only for now.
- `@indaba/engine`: a pure run view model (`reduceRun`, `RunState`) and plain formatters (`formatPlain`,
  `formatEvent`) over the event stream, and the terminal-text sanitizer (`sanitize`, `createSanitizer`) the CLI
  used internally, now exported.
- `@indaba/core`: a `StepOutput` event, dispatched for each streamed chunk. `@indaba/engine`: `RunEventWriter`,
  `TraceReader` (read all, follow live, list runs; tolerates half-written and malformed lines, and reads runs
  written before the stream existed from their trace file), `parseRecord` and the record types.

### Changed

- **A write to `indaba ui`'s server needs the page's own `Origin`** (minor below 1.0, a tightened check; spec
  `specs/web-app-actions`, AC-16). A request without an `Origin` header was accepted with the token; it is now
  `403 origin_not_allowed`. A browser always sends one on `POST` and `PUT`, so the page is unaffected; a script that
  wrote the logging settings with only the token must send `Origin: http://127.0.0.1:<port>`. The 400, 403, 413 and
  415 answers no longer mention settings. `indaba ui`'s help no longer says it starts nothing.
- **The page of `indaba ui` uses `apsw-gridwright` 0.22.0** (track `chore`; bundled at build time, nothing enters a
  consumer's tree).
- A run now leaves two files in `.indaba/traces/` instead of one. The trace file `<traceId>.jsonl` is
  byte-for-byte what it was; the new `<traceId>.events.jsonl` has its own record format. A script that reads
  every `*.jsonl` there and expects span lines should skip names ending in `.events.jsonl`.

### Fixed

- A `retry_step` no longer fails the run when a step that does not depend on the target sits after it (patch; track `fix`). The
  loop moved back to the target and then tried to run that completed, unreset step again, which the state machine refuses
  (`Step "x" cannot move from COMPLETED to RUNNING`). A completed step that was not reset is now skipped.
- `WorkflowDocument.set` into an empty `{}` map no longer respaces the whole file (patch; track `fix`; spec
  `specs/workflow-editor`, AC-04). The edit now splices only its own text, as every other edit does.
- A run with no model call says so (patch; track `fix`). The cost in the header and the plain status line read
  `cost none` for a run that made no model call, which looks like a free run. It now reads `cost no model calls`; a
  call priced at exactly zero still shows `$0.0000`, and `unknown` stays for a call that could not be priced.
  `RunState.cost` gains a `calls` count.
- The runner line of a step is clearer (patch; track `fix`). The shell commands of a step are listed on a
  `commands (n): ok 0s, ok 2s` line instead of `shell ok 0s -> shell ok 2s`, which read like a fallback chain; an
  agent that has finished shows its tokens and cost, or says `tokens unknown` and `cost unknown`. Both the
  terminal dashboard and the plain `run` and `watch` output change; `runnerLines` is exported from
  `@indaba/engine`.
- The terminal dashboard shows a failed step more plainly (patch; track `fix`). The reason no longer repeats the
  error text the output pane already shows (its first line, which says what happened, stays), and a finished step
  that printed nothing says `(no output)`, with the exit code when a runner reported one, instead of an empty pane.
- The output pane of the terminal dashboard wraps a long line (patch; track `fix`). A line longer than the pane was
  cut with `…`, so the end of a long message could not be read. It now continues on the next rows, and scrolling
  counts rows as drawn.
- A credential no longer reaches the trace through a failed step (patch; track `fix`). The text a step reports when it
  fails (the command line, a runner's error output, a guard's message, the message of an error a runner throws) and
  the `indaba.label` span attribute were redacted on the terminal but stored as they were in `<traceId>.jsonl`,
  `<traceId>.events.jsonl` and the plain `run` status line. They are now redacted in the step executor before the engine
  records them. The redaction is still by variable name (key, token, secret, password, credential) and value, so a
  secret in a variable with another name is not recognised.
- `indaba` now exits when its work is done (patch; track `fix`). On Windows, a run that used a pseudo-terminal
  (every agent CLI runner by default) printed its result and then never returned the prompt, because the
  terminal's `conhost` outlived its child and kept Node's event loop alive. The command line now flushes
  stdout and stderr and exits with the run's status. A program that embeds `@indaba/runners` and uses the
  pseudo-terminal on Windows is not helped by this and must exit itself; `@indaba/runners` is unchanged.
- A cost an ACP agent reports in USD is now recorded on the step's span as `indaba.cost.usd`. The `acp` runner
  returned it as `RunResult.reportedCostUsd` and the changelog said it was used, but the engine never copied it
  onto a span, so such steps had no cost in the trace. A cost worked out from the pricing table still wins, and
  nothing is recorded when neither exists.

## [0.1.0-alpha.2] - 2026-10-05

The second preview, and the release `0.1.0-alpha.1` was meant to be. It makes the API and ACP the primary
ways to reach an agent, with the agent CLIs as a fallback; the changes are listed under
`0.1.0-alpha.1` below. The API is still not stable. It is published under the `next` tag; `latest` stays on
`0.1.0-alpha.0` until the maintainer decides otherwise.

### Fixed

- The four packages now declare `repository`, `bugs` and `homepage`. npm's trusted publishing with provenance
  requires the repository in `package.json` to match the one that built the package; without it, staging
  failed with `422 ... "repository.url" is ""`.

## [0.1.0-alpha.1] - 2026-10-05

**Never published.** The version was tagged, its verification gate passed, and then npm refused to stage
`@indaba/core` because the manifests had no `repository` field (see `0.1.0-alpha.2`). No package of this
version reached npm, and the tag stays as it is. Its contents are released as `0.1.0-alpha.2`.

### Added

- `pnpm try:agent` (`scripts/try-agent.mjs`): tries a real ACP agent from a clean state (a throwaway project,
  the agent from npm into a cache, no machine-specific paths) with three scenarios, `read`, `edit` and
  `outside` a write scope, and checks the trace and patch. Needs `--yes`; never part of CI.
- **Transport priority: API and ACP first, the CLI as a fallback** (minor; track `feature`; spec
  `specs/transport-priority`).
  - `runner` accepts a name or a list in priority order, on a role and on a step. A runner that could
    not run is passed over for the next; a runner that ran and failed is a failed task and is never
    retried elsewhere. New `RunnerUnavailableError` (a `RunnerError`) marks "nothing was sent to the
    agent"; plugin runners throw it too. `indaba plan` prints the list.
  - `acp` runner: any agent that speaks the Agent Client Protocol (v1) over stdio, started from a preset
    (`claude`, `codex`, `gemini`) or `agent: { command: [...] }`. Indaba answers the agent's permission
    requests and serves its file requests only inside the step's scope; it never selects an "always"
    option and offers no terminal. Tool calls, plans, permission decisions and context use are recorded as
    span events. A cost the agent reports in USD is used; no token counts are invented.
  - `permissions` on a step (`fs.read`, `fs.write` globs, `terminal`) and a `diff_within_scope` guard,
    added automatically, that fails a step which changed anything outside `fs.write`, for every runner.
    `indaba validate` warns about `permissions` without a worktree or without an `acp` runner.
  - `OpenAiCompatibleRunner`: any OpenAI-compatible endpoint (OpenAI, vLLM, Ollama, LM Studio),
    configured with `INDABA_OPENAI_COMPAT_<NAME>_*` environment variables, never from a workflow file.
    `openrouter` is unchanged and still registered.
  - Span events (`Span.addEvent`, written under `events` in the JSONL trace only for spans that have
    them): `indaba.runner.skipped`, `indaba.acp.*`. `RunRequest` gains `permissions`, `agent` and
    `onEvent`; `RunResult` gains `reportedCostUsd`. Through the command line, an unknown runner name is
    now a validation error.
  - Logging in to an ACP agent: `agent: { preset | command, auth }` names the agent's own login method
    (from the `authMethods` it lists), and when it is left out and a person is at a terminal, `indaba run`
    lists the methods and asks, as an editor does. Without a terminal it never asks. A failed login is a
    runner that could not run. Found by a first run against the real Gemini CLI, which accepts a session
    without a login and fails at its first model call.
  - Examples `examples/transport-fallback.workflow.ai.yml` and `examples/api-only.workflow.ai.yml`, and a
    guide to this alpha: `docs/using-the-alpha.md`.

### Changed

- When a step sets both a `role` and a `runner`, the step's `runner` is now used (before, the role's
  silently won). The role still supplies the model. `indaba validate` warns when they differ.
- The `openrouter` runner now reports "could not run" (so a fallback list moves on) when there is no key or
  model, when the key is rejected (HTTP 401 or 403), and when the endpoint gives no response at all; it
  used to return a failed result for the last two. Other HTTP errors are still failed results.
- Every runner's "cannot start" error, and an unknown runner name, is now a `RunnerUnavailableError`
  (still a `RunnerError`).

### Fixed

- `indaba run` printed a status line glued to the end of an agent's answer when the answer did not end with a
  newline; it now starts on a fresh line.
- `indaba run -vv` wrote an agent's streamed output to the terminal as it came, so escape sequences in it
  (clear screen, window title, hyperlinks, carriage returns, bidirectional overrides) acted on the
  terminal. It now prints plain text only, newlines and tabs kept, including when a sequence is split
  across two chunks. Applies to every runner.
- ACP tool-call events now carry the kind of the call they belong to (an update repeats only the id).
- `indaba run`, `plan` and `validate` without a file now say that `.indaba/workflow.ai.yml` was the default
  they tried and how to name a file, instead of only reporting that the default could not be read.
- Cancelling a run (Ctrl+C) while a step is running now ends it as `CANCELLED` with exit code 130. The
  process runners report an abort as a failed result rather than an exception, so the engine recorded
  the run as `FAILED`. Found by the new end-to-end test on Linux.
- Giving `indaba` a development workflow (`version: "2.0"` with `stages`, `governance`, `tracks` or
  `quality_gates`, like this repository's own `workflow.ai.yml`) now says it looks like a development
  workflow instead of only reporting an unsupported version.

## [0.1.0-alpha.0] - 2026-10-04

A preview that reserves the package names, published by hand with a security-key login. Because it is
the first version, npm also pointed `latest` at it; from the next prerelease on, prereleases go to
`next`. The API is not stable.

### Added

- **The TypeScript port** (major per the semver rules, but nothing was ever published, so no consumer
  is broken; the first npm release is `0.1.0`; track `feature`). Spec: `specs/typescript-port`.
  - Four npm packages in a pnpm workspace, ESM only, types shipped, Node 22 or newer:
    - `@indaba/core`: the pure domain (workflow model, DAG, step state, mesh, `Runner`, `Guard`,
      `Plugin` and `PluginHost` contracts, tracer, typed event dispatcher). No dependencies, no
      `node:` import; a test fails the build otherwise.
    - `@indaba/engine`: the parser and validator, guards, `WorkflowEngine`, git worktrees and the
      JSONL span exporter. Runtime dependency: `yaml`.
    - `@indaba/runners`: `ShellRunner`, `OpenRouterRunner` (SSE over `fetch`), the Claude Code, Codex,
      Cursor and Antigravity CLI runners, `RunnerRegistry`. CLI runners use a pseudo-terminal through
      the optional `node-pty` and fall back to piped stdio.
    - `indaba`: the `validate`, `plan` and `run` commands with the same options as before, and
      `createEngine`.
  - A plugin contract: `Plugin` and `PluginHost` live in `@indaba/core`, guard types are an open string
    validated against the guard registry, and the command line loads plugins with a repeatable
    `--plugin <module-specifier-or-path>` option. Built-ins register through the same host.
  - Behaviour is a port: the workflow format (`version: "1.0"`), the exit codes, the events
    (`StepStatusChanged`, `SpanStarted`, `SpanEnded`), the `gen_ai.*` span attributes and the JSONL
    trace keep their names and shapes. Public names follow `specs/typescript-port/api-surface.md`
    (`RunnerInterface` is `Runner`, `*Exception` is `*Error`).
  - CI runs `pnpm qa` and a packed-install smoke test on Ubuntu, Windows and macOS, a dependency audit,
    and the Node gates. A release workflow publishes with provenance when a maintainer pushes a `v*`
    tag.
  - User documentation: `docs/getting-started.md`, `docs/workflow-format.md`, `docs/extending.md`.

### Changed

- The development governance is retargeted from PHP, Composer and Docker to Node, pnpm and TypeScript:
  `workflow.ai.yml`, `AGENTS.md`, the hooks, the CI jobs, the skills and rules. The quality gate is
  `pnpm qa` (Biome, `tsc` strict, Vitest) on the host, on any OS; TypeScript strictness replaces the
  analyser level, and no suppression comment of any tool is allowed. `scripts/security-audit.mjs` and
  `scripts/check-workflow.mjs` check TypeScript, `package.json`, `tsconfig.base.json` and `biome.json`.
- `docs/vision.md` is unchanged except for a note that its language references are superseded.
- The older feature specs carry a note that the implementation language changed and behaviour did not.

### Removed

- The PHP implementation, `composer.json` and `composer.lock`, the Docker files, and the PHP analyser,
  formatter and test configuration. History keeps them. The PHP prototype was never published, so
  there is no migration.

### History before the port

These entries describe the PHP prototype that existed in this repository before the port. It was never
published, so nothing below was ever released.

- **The initial engine** (minor; track `feature`). Specs: `specs/workflow-engine`,
  `specs/agent-mesh`, `specs/runner-adapters`, `specs/git-workspace`, `specs/observability` and
  `specs/cli`.
  - A workflow engine: a YAML parser with parse-time validation, DAG ordering, a step state machine,
    guards and bounded, isolated retries.
  - An agent mesh: immutable messages, a blackboard, a consensus arbiter and ping-pong detection.
  - Runners behind one `RunnerInterface`: shell, Claude Code and Cursor CLIs, and OpenRouter over
    Server-Sent Events.
  - Git worktree isolation per task, with diff and patch handling.
  - Tracing aligned with the OpenTelemetry GenAI conventions, token usage and cost accounting, and
    PSR-14 span events.
  - A `bin/indaba` command line with `validate`, `plan` and `run`.
  - MCP support through agents: `mcp_servers`, role and step `mcp`, and a `required` (default) or
    `optional` policy, set per workflow (`defaults.mcp_policy`) or per step. Claude Code and Codex get
    the servers injected, Antigravity and Cursor are agent-managed, runners without MCP are refused
    before the run under `required`. Specs: `specs/mcp-support`.
  - First-class `CodexRunner` (`codex exec --sandbox workspace-write`) and `AntigravityRunner`
    (`agy -p`), their invocations taken from the vendors' headless-mode documentation, replacing
    the placeholder command templates; both remain overridable through `INDABA_CODEX_CMD` and
    `INDABA_ANTIGRAVITY_CMD`.
- GitHub releases publish through npm trusted publishing (OIDC, no stored token or one-time
  password): the release workflow packs the four packages with pnpm and stages the tarballs with
  `npm stage publish`; the maintainer approves each staged version with 2FA, prereleases under `next`.
- Development governance: `workflow.ai.yml` (the *development* workflow, not the format Indaba
  executes), the agent instruction set, skills, rules, hooks and CI.

[Unreleased]: https://github.com/yaotzin1/indaba/compare/v0.10.0-alpha.0...HEAD
[0.10.0-alpha.0]: https://github.com/yaotzin1/indaba/compare/v0.9.0-alpha.0...v0.10.0-alpha.0
[0.9.0-alpha.0]: https://github.com/yaotzin1/indaba/compare/v0.8.0-alpha.0...v0.9.0-alpha.0
[0.8.0-alpha.0]: https://github.com/yaotzin1/indaba/compare/v0.7.0-alpha.0...v0.8.0-alpha.0
[0.7.0-alpha.0]: https://github.com/yaotzin1/indaba/compare/v0.6.0-alpha.0...v0.7.0-alpha.0
[0.6.0-alpha.0]: https://github.com/yaotzin1/indaba/compare/v0.5.0-alpha.0...v0.6.0-alpha.0
[0.5.0-alpha.0]: https://github.com/yaotzin1/indaba/compare/v0.4.0-alpha.0...v0.5.0-alpha.0
[0.4.0-alpha.0]: https://github.com/yaotzin1/indaba/compare/v0.3.0-alpha.0...v0.4.0-alpha.0
[0.3.0-alpha.0]: https://github.com/yaotzin1/indaba/compare/v0.2.0-alpha.0...v0.3.0-alpha.0
