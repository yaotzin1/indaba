# Dependency map

How the packages depend on each other, and what breaks what. Updated at stage 8 of every feature.

## Import direction

```mermaid
graph BT
    subgraph Domain["@indaba/core: pure domain, no dependencies, no node: import"]
        Core["errors, workflow model, DagBuilder, StepState"]
        Mesh["mesh: AgentMessage, Blackboard, ConsensusArbiter"]
        Contracts["Runner, RunRequest, RunResult, Guard, Adjudicator, McpCapable, Plugin, PluginHost"]
        Obs["Tracer, Span, TokenUsage, PricingTable, EventDispatcher, Clock, IdGenerator"]
    end

    Engine["@indaba/engine: parser (yaml), guards, WorkflowEngine, git workspaces, span exporter, log sinks, indaba.config"]
    Runners["@indaba/runners: ShellRunner, OpenAiCompatibleRunner, AcpRunner (presets: claude, codex, gemini, opencode), agent CLI runners incl. OpenCodeRunner (node-pty optional)"]
    Cli["indaba: run, quick, plan, validate, watch, report, settings, ui, workflows, schema, catalog, plugin loading, composition root"]
    Tui["@indaba/tui: the Ink terminal application: Home, run control, a pane for each running step, the run dashboard (TUI-EPIC release 1 built; workflow list, questions and editing not started)"]
    Server["@indaba/server: the local server of indaba ui, HTTP and SSE over the traces; starts and stops runs through the CLI (optional)"]
    Web["@indaba/web: the page indaba ui serves; private, bundled into static files"]
    Plugin["a third-party plugin"]

    Mesh --> Core
    Mesh --> Contracts
    Contracts --> Core
    Obs --> Core
    Engine --> Domain
    Runners --> Domain
    Cli --> Engine
    Cli --> Runners
    Cli --> Domain
    Tui --> Engine
    Server --> Engine
    Server --> Domain
    Web -. "types only, erased at build" .-> Domain
    Server -. "serves the built files, no import" .-> Web
    Plugin --> Contracts
    Cli -. "loads at run time (--plugin)" .-> Plugin
    Cli -. "dynamic import at run time; a dependency of the package, never a static import" .-> Tui
    Cli -. "dynamic import at run time; optional peer, installed separately" .-> Server
```

Arrows point toward the package depended on, so `@indaba/core` sits at the bottom and imports
nothing. `engine` and `runners` never import each other; only `indaba` (the CLI) knows both, and it
registers the built-in runners and the git-diff guard through the same `PluginHost` a third-party
plugin receives. The mesh depends on the `Runner` *contract*, which lives in core, never on a
runner. A plugin depends only on the contracts in `@indaba/core`.

The guards are the layers tests: `packages/core/test/architecture.test.ts` (core imports only itself,
no `node:` module), `packages/engine/test/layers.test.ts` and `packages/runners/test/layers.test.ts`
(only relative files, `node:*`, the declared dependency and `@indaba/core`; never the runners, the
engine or the CLI upward). Two more keep the edges at the top honest. `packages/cli/test/layers.test.ts`
allows only `node:`, its own files and `@indaba/core`, `@indaba/engine` and `@indaba/runners`; the CLI
reaches `@indaba/tui` at run time, never by a static import. `packages/tui/test/layers.test.ts` allows
only its own files and `@indaba/engine`, with `ink` and `react` in a single adapter file, and fails if
core, engine or runners import the dashboard, or the CLI imports `ink`, `react` or a subpath of it.
`packages/server/test/layers.test.ts` allows its own files, `node:*`, `@indaba/core` and `@indaba/engine`, and no UI
package. `packages/web/test/layers.test.ts` allows its own files, the libraries it bundles (React, `apsw-gridwright`,
`@xyflow/react`, `@dagrejs/dagre`, the fonts) and `import type` from `@indaba/core`, and no `node:` module; it fails if
any other package imports the page. The page's libraries are build-time dependencies of a private package, so none of
them enters a consumer's tree. A new edge is a design question first
and a test change second.

## Progress

What is done and what is not, from the first day a spec was written to its last change. Last checked against
`main` on 2026-12-18 (commit `f336159`, release `0.8.0-alpha.0`). Every date is a commit date from git; a bar is the time the spec
directory was being worked on, not an estimate. Grey is implemented, at least in part (the Status column of the
next table gives the exceptions); blue is specified and waiting.
The Status column of the next table gives the same facts with the exceptions.
What each published release carried is in the table "What shipped, release by release" of [docs/roadmap.md](../docs/roadmap.md).

```mermaid
gantt
    dateFormat YYYY-MM-DD
    axisFormat %d %b
    section Implemented
    workflow-engine        :done, 2026-10-03, 2026-10-04
    agent-mesh             :done, 2026-10-03, 2026-10-04
    runner-adapters        :done, 2026-10-03, 2026-10-04
    git-workspace          :done, 2026-10-03, 2026-10-04
    observability          :done, 2026-10-03, 2026-10-04
    cli                    :done, 2026-10-03, 2026-10-04
    mcp-support            :done, 2026-10-04, 1d
    typescript-port        :done, 2026-10-04, 2026-10-10
    tui read-only dashboard (TUI-0) :done, 2026-10-04, 2026-10-10
    transport-priority     :done, 2026-10-05, 2026-10-10
    debate-arbiter         :done, 2026-10-10, 1d
    opencode               :done, 2026-10-10, 1d
    attempt-history        :done, 2026-10-14, 1d
    watch-workflow-name    :done, 2026-10-14, 1d
    logging                :done, 2026-10-20, 2026-10-21
    web-app-actions        :done, 2026-10-22, 1d
    web-app-editing-core   :done, 2026-10-22, 1d
    web-app-editing-forms  :done, 2026-10-23, 1d
    web-app-editing-graph  :done, 2026-10-24, 1d
    web-app-registry       :done, 2026-10-24, 1d
    workflows-screen-redesign :done, 2026-12-22, 1d
    workflow-editor        :done, 2026-10-22, 2d
    workflow-registry      :done, 2026-10-23, 1d
    agent-permissions      :done, 2026-10-23, 2026-10-24
    run-blackboard         :done, 2026-10-11, 2026-10-16
    agent-reasoning        :done, 2026-11-01, 2026-11-04
    claude-code-usage      :done, 2026-11-02, 1d
    step-stalls            :done, 2026-11-05, 2026-11-06
    tui-default dashboard comes with indaba :done, 2026-11-06, 1d
    tui-home (TUI-1)       :done, 2026-11-13, 1d
    tui-run-control (TUI-2) :done, 2026-11-13, 1d
    tui-agent-panes (TUI-3) :done, 2026-11-14, 1d
    tui-pane-focus (TUI-3.7) :done, 2026-11-15, 1d
    tui-workflows (TUI-5)  :done, 2026-12-10, 1d
    tui-redesign           :done, 2026-12-26, 1d
    host-process-containment :done, 2026-11-12, 1d
    openclaw               :done, 2026-11-23, 1d
    plan-explain           :done, 2026-11-22, 2026-11-27
    program-lookup         :done, 2026-11-30, 1d
    acp-model-choice       :done, 2026-12-04, 1d
    quick-run (slices 1 to 4) :done, 2026-11-29, 2026-12-12
    model-mismatch-notice  :done, 2026-12-08, 1d
    prompt-on-stdin        :done, 2026-12-08, 1d
    frozen-guard           :done, 2026-12-18, 2026-12-19
    section Implemented in part
    web-app                :active, 2026-10-04, 2026-10-16
    parallel-steps (slices 1 to 4 on main) :active, 2026-10-27, 2026-11-12
    workflow-inputs (slices 1 and 2, slice 3 part 1) :active, 2026-10-11, 2026-11-24
    run-readiness (all but AC-03) :active, 2026-11-20, 1d
    run-assist (RA-1 built, RA-2 not) :active, 2026-11-18, 1d
    tui-epic (release 1 built) :active, 2026-11-06, 1d
    message-rendering (slices 1 and 2) :active, 2026-12-05, 2026-12-17
    harness-epic (H-1 to H-4 built) :active, 2026-12-10, 2026-12-11
    work-graph-epic (WG-1, WG-2, WG-5 slices 1 to 3b built) :active, 2026-12-17, 2026-12-18
    spec-ratchet-epic (SR-2 & SR-3 built) :active, 2026-12-18, 2026-12-19
    section Specified, not started
    scope-guard-keeps-work :active, 2026-12-18, 1d
    acp-agent-install      :active, 2026-10-05, 2026-10-16
    debate-findings        :active, 2026-10-10, 2026-10-16
    ruling-channel         :active, 2026-10-10, 2026-10-16
    step-verdicts          :active, 2026-10-10, 2026-10-16
    step-budgets           :active, 2026-10-10, 2026-10-16
    workspace-without-git  :active, 2026-10-11, 2026-10-16
    question-contract      :active, 2026-10-23, 2026-10-24
    review-gate            :active, 2026-10-23, 2026-10-24
    workflow-assistant     :active, 2026-10-23, 2026-10-25
    single-step-run        :active, 2026-10-12, 2026-10-16
    agent-sandbox          :active, 2026-10-12, 2026-10-16
    agent-conversation     :active, 2026-10-22, 2026-10-23
    path-ownership         :active, 2026-10-27, 1d
    step-fanout            :active, 2026-10-27, 1d
    tui-questions (TUI-4)  :active, 2026-11-06, 1d
    tui-editing (TUI-6)    :active, 2026-11-06, 1d
    run-handover (RA-2)    :active, 2026-11-20, 1d
    runner-env-passthrough :active, 2026-11-13, 1d
    workflow-supervisor      :active, 2026-11-22, 1d
    arbiter-send-back        :active, 2026-11-22, 1d
    landing-recheck          :active, 2026-11-22, 1d
    landing-bisection        :active, 2026-12-10, 1d
    resource-scopes          :active, 2026-12-10, 1d
    limit-handoff            :active, 2026-11-12, 1d
    agent-cli-runners        :active, 2026-11-19, 1d
    diff-comments            :active, 2026-11-19, 1d
    tracker-triggers         :active, 2026-11-19, 1d
    run-preview              :active, 2026-11-19, 1d
    run-integration          :active, 2026-11-19, 1d
    telemetry-epic           :active, 2026-12-09, 1d
    context-selection        :active, 2026-12-18, 1d
```

`desktop-app` was dropped and is left out of the chart.

## Epics, features and stories

Large work is split as **epic, feature, story**. An epic is a spec (`specs/<epic>/`) that orders its features; each feature is a
spec of its own that is shippable alone; the stories are the numbered stories inside a feature's `spec.md`. Solid arrows are
"needs before it can ship"; a dashed arrow is a dependency on a spec that is not implemented yet.

### Epic `TUI-EPIC`: `@indaba/tui` as the real terminal application

```mermaid
graph LR
    Epic(["TUI-EPIC: tui-epic"])
    T0["TUI-0 delivered: tui, tui-default"]
    T1["TUI-1: tui-home (release 1)"]
    T2["TUI-2: tui-run-control (release 1)"]
    T3A["TUI-3 slice 3a: panel, highlighting (release 1)"]
    T3B["TUI-3 slice 3b: parallel panes, chat"]
    T4["TUI-4: tui-questions"]
    T5["TUI-5: tui-workflows (release 2)"]
    T6["TUI-6: tui-editing (6.1 release 3, rest deferred)"]
    Epic --> T1 & T2 & T3A & T3B & T4 & T5 & T6
    T0 --> T1
    T1 --> T2 & T3A
    T3A --> T3B
    T2 --> T4 & T5
    T3B --> T4
    T5 --> T6
    T2 -.-> WAA["web-app-actions (implemented), workflow-inputs (slices 1 and 2 implemented)"]
    T3A -.-> RB["run-blackboard, agent-reasoning (implemented)"]
    T5 -.-> WR["workflow-registry (implemented)"]
    T6 -.-> WE["workflow-editor (implemented)"]
    T3B -.-> PS["parallel-steps (in progress)"]
    T3B -.-> AC["agent-conversation (not started)"]
    T4 -.-> AC
    T4 -.-> QC["question-contract (not started)"]
    T4 -.-> RG["review-gate (not started)"]
    T4 -.-> RC["ruling-channel (not started)"]
```

| Epic | Feature | Stories | Ships without an unimplemented spec |
| :--- | :--- | :--- | :--- |
| `TUI-EPIC` | `TUI-1` `tui-home` | 1.1 to 1.6 | yes (release 1) |
| | `TUI-2` `tui-run-control` | 2.1 to 2.8 | yes (release 1) |
| | `TUI-3` `tui-agent-panes` | 3.1 to 3.6 | slice 3a (3.1 to 3.4) yes (release 1); slice 3b (3.5, 3.6) no |
| | `TUI-4` `tui-questions` | 4.1 to 4.6 | no (blocked) |
| | `TUI-5` `tui-workflows` | 5.1 to 5.4 | yes (release 2), implemented |
| | `TUI-6` `tui-editing` | 6.1 to 6.6 | 6.1 yes (release 3); 6.2 to 6.6 deferred behind a demand check |

Every feature of the epic carries a parity table (web view, TUI, `--plain`/CLI), per the epic's rule R-01. The cut line is in the epic's section 3: release 1 is `TUI-1` + `TUI-2` + slice 3a.

### Specs of 2026-11-19

Five specifications, all drafts with no code. Solid arrows are "needs before it can ship"; a dashed arrow is a dependency on a
spec that is not implemented yet. Related points are covered elsewhere: `limit-handoff` (continue on another agent when a
limit is reached), `review-gate` (who decides at a stage), `web-app-editing-graph` (the node editor) and the Cursor and
Antigravity runners.

```mermaid
graph LR
    ACR["agent-cli-runners"]
    DC["diff-comments"]
    TT["tracker-triggers"]
    RP["run-preview"]
    RI["run-integration"]
    ACR --> RA["runner-adapters (implemented)"]
    ACR --> TP["transport-priority (implemented)"]
    ACR --> AP["agent-permissions (implemented)"]
    ACR --> HPC["host-process-containment (implemented)"]
    PL["program-lookup"] --> HPC
    PL --> RA
    PL --> GW["git-workspace (implemented)"]
    ACR -.-> LH["limit-handoff (T-01 gathers each CLI's limit signal)"]
    DC -.-> RG["review-gate (not started)"]
    DC -.-> SV["step-verdicts (not started)"]
    DC --> RB["run-blackboard (implemented)"]
    DC --> PS["parallel-steps (in progress)"]
    TT -.-> WI["workflow-inputs (slices 1 and 2 implemented)"]
    TT -.-> SB["step-budgets (not started)"]
    TT --> WAA["web-app-actions (implemented)"]
    RP --> GW["git-workspace (implemented)"]
    RP --> PS
    RP --> HPC
    RI --> PS
    RI --> GW
    RI -.-> RG
    RI -.-> RC["ruling-channel (not started)"]
    RI -.-> SB
    RI -.-> WWG["workspace-without-git (not started)"]
    RI -. "may follow a preview" .-> RP
    TT -. "a listener never turns on integrate" .-> RI
```

| Spec | Adds to `@indaba/core` | Adds a command or field | Waits for |
| :--- | :--- | :--- | :--- |
| `agent-cli-runners` | nothing | four agent names | its own research task (C-01); nothing else |
| `diff-comments` | `DiffComment`, `CommentStore`, a `BoardKind` member | `indaba comment`, `indaba comments` | `review-gate`, `step-verdicts` |
| `tracker-triggers` | `TriggerSource`, `TriggerEvent`, `PluginHost.registerTriggerSource` | `indaba listen`, `indaba triggers` | `step-budgets`; `workflow-inputs` slices 1 and 2 are implemented |
| `scope-guard-keeps-work` | Not started (specified; draft; stage 1; agents are told their write scope, the changes of a failed step are kept as a patch, and only the step's own branches are rolled back; narrows AC-12 of `host-process-containment`) | `@indaba/engine`, `indaba` |
| `run-preview` | `PreviewSpec`, `PreviewHost`, `PluginHost.registerPreviewHost` | field `preview`, `indaba preview`, `indaba previews` | nothing |
| `run-integration` | `IntegrationSpec`, `RunIntegrator`, `PluginHost.registerIntegrator` | field `integrate`, options `--integrate`, `--integrate-target` | `review-gate`, `ruling-channel`, `step-budgets` for the full conflict options; `off`, `branch` and `stop` ship without them |

### Specs of 2026-12-10

Two drafts with no code, from a review of where Indaba's deterministic checks and its isolation stop. Solid arrows are "needs
before it can ship"; a dashed arrow is a dependency on a spec that is not implemented yet.

```mermaid
graph LR
    LB["landing-bisection"]
    RS["resource-scopes"]
    LB --> PS["parallel-steps (in progress)"]
    LB -.-> RI["run-integration (not started: the pre-swap check, AC-07)"]
    RS --> PS
    RS -. "container set-up stays out of scope" .-> AS["agent-sandbox (not started)"]
```

| Spec | Adds to `@indaba/core` | Adds a command or field | Waits for |
| :--- | :--- | :--- | :--- |
| `landing-bisection` | `WorkflowDefinition.landBisect`, the pure search over the landing order | field `land_bisect`, span `indaba.bisect` | `run-integration` (the check that starts it) |
| `resource-scopes` | `StepDefinition.resources`, the resources held as an input of the admission decision | field `resources`, lines in `indaba plan`, wait attributes | nothing: `parallel-steps` is implemented on `main` |

### Epic `RUN-ASSIST`: Indaba tells the person what a run needs and what is left

```mermaid
graph LR
    Epic(["RUN-ASSIST: run-assist"])
    R1["RA-1: run-readiness (before a run)"]
    R2["RA-2: run-handover (after a run)"]
    Epic --> R1 & R2
    R1 --> R2
    R1 -.-> WI["workflow-inputs (slices 1 and 2 implemented)"]
    R1 -.-> RC["tui-run-control (implemented)"]
    R2 -.-> DF["debate-findings, step-verdicts (not started)"]
    R2 -.-> TQ["tui-questions (blocked)"]
```

| Epic | Feature | Stories | Ships without an unimplemented spec |
| :--- | :--- | :--- | :--- |
| `RUN-ASSIST` | `RA-1` `run-readiness` | 1.1 to 1.6 | partly: the inferred checks need no other spec; the readiness items for inputs wait for slice 3 of `workflow-inputs` |
| | `RA-2` `run-handover` | 2.1 to 2.6 | CLI and web yes; the TUI answers wait for `tui-questions`; finding sources wait for `debate-findings` and `step-verdicts` |

Both features carry a parity table, per the epic's rule R-04.

### Epic `TEL-EPIC`: a rich telemetry view in the dashboard and the web view

```mermaid
graph LR
    Epic(["TEL-EPIC: telemetry-epic"])
    M["TEL-1: telemetry-model"]
    T["TEL-2: telemetry-tui"]
    W["TEL-3: telemetry-web"]
    H["TEL-4: telemetry-history"]
    Epic --> M & T & W & H
    M --> T & W & H
    T --> H
    W --> H
    H -.-> ST["step-budgets (not started)"]
```

| Epic | Feature | Stories | Ships without an unimplemented spec |
| :--- | :--- | :--- | :--- |
| `TEL-EPIC` | `TEL-1` `telemetry-model` | 1 to 3 | yes (changes nothing a person sees) |
| | `TEL-2` `telemetry-tui` | 1 to 4 | yes, after `TEL-1` |
| | `TEL-3` `telemetry-web` | 1 to 5 | yes, after `TEL-1` |
| | `TEL-4` `telemetry-history` | 1 to 4 | yes, after `TEL-1`, `TEL-2` and `TEL-3` |

Every feature carries a parity table (dashboard, web view, `--plain`/CLI), per the epic's rule R-04.

### Epic `WG-EPIC`: a graph of files, features and runs

```mermaid
graph LR
    Epic(["WG-EPIC: work-graph-epic"])
    I["WG-1: work-graph-index"]
    W["WG-2: work-graph-web"]
    R["WG-3: work-graph-replay"]
    N["WG-4: work-graph-runs"]
    F["WG-5: work-graph-feature-rules (slices 1 to 3b built)"]
    Epic --> F
    I --> F
    W --> F
    Epic --> I & W & R & N
    I --> W --> R
    I --> N
    TM["TEL-1: telemetry-model (not started)"] -.-> N
```

| Epic | Feature | Stories | Ships without an unimplemented spec |
| :--- | :--- | :--- | :--- |
| `WG-EPIC` | `WG-1` `work-graph-index` | 1 to 3 | yes |
| | `WG-2` `work-graph-web` | 1 to 3 | yes, after `WG-1` |
| | `WG-3` `work-graph-replay` | 1 | yes, after `WG-2` |
| | `WG-4` `work-graph-runs` | 1 to 2 | the cost figures wait for `telemetry-model` |
| | `WG-5` `work-graph-feature-rules` | 1 to 5 | slices 1 to 3b built (after `WG-1` and `WG-2`); slice 4 is a draft |

### Epic `SR-EPIC`: iterative feature ratchet and bounded-context architecture

Specified on 2026-12-18 after a two-agent Indaba debate (`indaba quick`, step `quick_e0f23ce3`, trace `13fe57ec9e1b4c5d75f748d730e8d9d4`: `claude-code` and `antigravity`, agreed in 3 rounds). Indaba enforces boundaries, immutability ratchets, ownership, fan-out scoping and injected-context budgets, while external scripts and `shell` steps keep specification templates, `< 1 KB` digests (`--check`), topology manifests, test runners and wire-contract compatibility checkers.

```mermaid
graph LR
    Epic(["SR-EPIC: spec-ratchet-epic"])
    SR1["SR-1: baseline cookbook and measurement (docs only)"]
    SR2["SR-2: frozen-guard (MVP code slice)"]
    SR3["SR-3: path-ownership + shell compatibility gates"]
    SR4["SR-4: step-fanout (item.id-restricted scope templating)"]
    SR5["SR-5: context-selection (bounded inlining and byte telemetry)"]
    Epic --> SR1 & SR2 & SR3 & SR4 & SR5
    SR1 --> SR2 --> SR3 --> SR4 --> SR5
    HE["harness-epic H-3 (built)"] --> SR5
    RC["ruling-channel (not started)"] -. "interactive waivers later" .-> SR2
```

| Epic | Feature | Stories | Ships without an unimplemented spec |
| :--- | :--- | :--- | :--- |
| `SR-EPIC` | `SR-1` cookbook and baseline | epic US-05 | yes (uses today's `permissions.fs.write` and `shell` gates) |
| | `SR-2` `frozen-guard` | 1 to 5 | yes, implemented (`workflow-inputs` slices 1 and 2 are built; interactive waiver rulings wait for `ruling-channel`) |
| | `SR-3` `path-ownership` | 1 to 6 | yes, implemented (`parallel-steps` and `run-blackboard` are built) |
| | `SR-4` `step-fanout` | 1 to 6 | yes, implemented (`parallel-steps` and `run-blackboard` are built) |
| | `SR-5` `context-selection` | 1 to 5 | yes (`text/markdown.ts`, `plan-explain` and `workflow-editor` are built) |

### Proposed epic `SPEC-KIT`: native Indaba Spec Kit support

Drafted on 2026-12-24 in [`spec-kit-native`](spec-kit-native/spec.md). The kit is optional, its support is free of charge, and every other specification kit keeps working.

```mermaid
graph LR
    SKG["SK-G: generate the skeleton"] --> SK1["SK-1: read"] --> SK2["SK-2: dependency graph"]
    SK1 --> SK3["SK-3: enforce"]
    SK2 --> SK4["SK-4: distributed"]
    SKG --> SK0["SK-0: adopt an existing app"]
```

### Proposed epic `DOCS-SITE`: a cleaner documentation site and the rules that keep it clean

Not specified yet: no `specs/` directory exists for it, and none of its features is a commitment. It comes from an Indaba
debate (`indaba quick`, run `quick_ab5938ee`, 2026-12-09: `antigravity:gemini-4-neon-high` against
`claude-code:claude-fable-5-2`, both at `read`). The run ended as failed in round 3 because of the command-line limit that
`prompt-on-stdin` (#202) since fixed, but the two agents had reached the same answer by round 2, so the table below is
what they agreed. Each feature would get its own spec before any code, as every feature does.

```mermaid
graph LR
    Epic(["DOCS-SITE (proposed)"])
    D1["DOCS-1: link, anchor and asset checks, redirects, generated README block"]
    D2["DOCS-2: regroup PAGES into six groups"]
    D3["DOCS-3: split cli.md and runners.md out of getting-started.md"]
    D4["DOCS-4: release facts to whats-new.md, working notes to specs/"]
    D5["DOCS-5: cookbook order and openings"]
    Epic --> D1 & D2 & D3 & D4 & D5
    D1 --> D2 & D3
    D3 --> D4
    D4 --> D5
    D4 -.-> WF["workflow.ai.yml rule on the npm table: needs a Workflow-Change trailer"]
```

| Feature | What | Why this order |
| :--- | :--- | :--- |
| `DOCS-1` | `build-site.mjs --check` also fails on a broken relative link, a missing `#anchor`, a missing asset or repo path (read with a line scan, so it still runs without `node_modules`); a `REDIRECTS` map for removed pages; a generated block in `docs/README.md`; `llmsFull: false` for pages kept out of `llms-full.txt`; at most 8 pages in a group | the later splits move anchors; this check catches what they break |
| `DOCS-2` | six groups (Start here, Cookbooks, Reference, Run and watch, Guides and patterns, Releases and project); a Releases link in the top bar; the `documentation` skill and the pull request template describe what exists | moves no content and no URL |
| `DOCS-3` | `cli.md` and `runners.md` split from `getting-started.md` (526 lines); `using-the-alpha.md` folded into `runners.md` with a redirect (the two pages contradict each other on ACP); a length cap for start pages set after the split | needs `DOCS-1` for the 16 anchors that point into `getting-started.md` |
| `DOCS-4` | the npm table and release history live on `whats-new.md` and `upgrading.md`; release strings checked outside them; the roadmap keeps its phases and the maintainer's working notes move to `specs/`; the maintainer decides what happens to `hosted-service.md` | touches a rule of `workflow.ai.yml`, so it carries a `Workflow-Change:` trailer |
| `DOCS-5` | cookbooks ordered by track (demo, spec-first, agent-written), distinct titles, each opening with where it sits; stale statements fixed | last, content only |

Rules the agents proposed, with their enforcement: one navigation source (enforced); no broken link, anchor or asset
(enforced); one owner page per fact (partly enforced by tests, the rest review); no release strings outside the release
pages (enforced); a published URL never disappears (enforced once redirects exist); no working notes on the site (review);
a new page is the exception (review). The group limit and the length cap are judgements and are written as such.

Open for the maintainer: whether to specify this epic, and what to do with `hosted-service.md`.

## Feature to package

| Feature (spec) | Status | Packages |
| :--- | :--- | :--- |
| `typescript-port` | Implemented | all |
| `workflow-engine` | Implemented | `@indaba/core` (model, DAG, state), `@indaba/engine` (parser, guards, engine) |
| `agent-mesh` | Implemented | `@indaba/core` |
| `debate-arbiter` | Implemented (T16, `Adjudicator.description`, delivered with `workflow-editor`) | `@indaba/core` (`Adjudicator` contract, `PluginHost.registerAdjudicator`, the `arbiter` step field), `@indaba/engine` (parser, decision ledger, debate records, `StepExecutor`), `indaba` (the terminal arbiter) |
| `runner-adapters` | Implemented | `@indaba/core` (contract), `@indaba/runners` |
| `transport-priority` | Implemented, except T-22 (the runner contract test helper) | `@indaba/core` (runner chain, permissions model, glob, span events), `@indaba/engine` (parser, fallback loop, scope guard), `@indaba/runners` (API and ACP runners), `indaba` |
| `git-workspace` | Implemented | `@indaba/engine` |
| `observability` | Implemented | `@indaba/core` (tracer, value types), `@indaba/engine` (exporter) |
| `cli` | Implemented | `indaba` |
| `tui` | Implemented as the read-only dashboard (`TUI-0` of `tui-epic`), except one manual run on Windows Terminal | `@indaba/engine` (event stream, run view model, sanitizer), `@indaba/tui` (the dashboard), `indaba` (`watch`) |
| `mcp-support` | Implemented | `@indaba/core` (capability contracts), `@indaba/engine`, `@indaba/runners` |
| `openclaw` | Implemented; builds on `acp` (`transport-priority`), `agent-permissions` and `mcp-support`; no dependency added. Written from the documentation of its ACP bridge, not run against a live Gateway | `@indaba/runners` (`OpenClawRunner`), `@indaba/engine` (the readiness program), `indaba`, `@indaba/web` (words) |
| `opencode` | Implemented | `@indaba/runners` (`OpenCodeRunner`, the `opencode` ACP preset) |
| `attempt-history` | Implemented | `@indaba/engine` (`AttemptView`, `StepView.history`, plain output), `@indaba/tui` (detail pane) |
| `watch-workflow-name` | Implemented | `@indaba/engine` (`RunSummary.workflow`), `indaba` (`watch`) |
| `logging` | Implemented, except the web Settings screen (T-12, `feat/web-app-logging`); streamed output is redacted as a stream (section 9, AC-24 to AC-31, 2026-12-14) | `@indaba/core` (contract, settings, redaction), `@indaba/engine` (file, GELF and HTTP-JSON sinks, `indaba.config`, the event bridge), `@indaba/runners` (process and HTTP records), `@indaba/tui` (the Settings screen), `indaba` (the composition root, `report`, `settings`). No dependency added |
| `web-app` | In progress: delivery step 1 (the server, the page, Runs and Run, `indaba ui`) and the Settings screen are merged; step 2 has its first slice in `web-app-actions`; step 3 (editing) is implemented as 3a (`web-app-editing-core`), 3b (`web-app-editing-forms`) and 3c (`web-app-editing-graph`); not built: the resume buttons (the server resource is in `resume-run`), run one step, answers, apply or discard a change list, health | `@indaba/core` (contract types, `RunState.structure`), `@indaba/engine` (`indaba.workflow.structure`), `@indaba/server`, `@indaba/web` (private), `indaba` (`ui`) |
| `web-app-actions` | Implemented (merged, #59), except the real-browser check at 320 px (see its `review.md`) | `@indaba/core` (contract types, `canStop`), `@indaba/server` (`RunControl`, three resources, `Origin` required on writes), `@indaba/web` (Run a workflow panel, Stop), `indaba` (`run-control/`, `kill()` of the run child). No dependency added |
| `web-app-editing-core` | Implemented (merged, #60), except the real-browser check (see its `review.md`) | `@indaba/core` (source types), `@indaba/server` (`WorkflowStore`, three resources), `@indaba/web` (the source view), `indaba` (`run-control/source.ts`). No dependency added |
| `web-app-registry` | Implemented on `feat/web-app-registry-screens`, except the real-browser check (see its `review.md`) | `@indaba/core` (registry view types), `@indaba/engine` (`isWorkflowFileName`), `@indaba/server` (`RegistryControl`, seven resources), `@indaba/web` (the Workflows screen and its dialogs), `indaba` (`run-control/registry.ts`, `roots.ts`; `indaba ui` covers the per-user folders). No dependency added |
| `workflows-screen-redesign` | Implemented on `feat/workflows-screen-redesign`, except the real-browser check (see its `review.md`) | `@indaba/web` (paths, filters, row actions, bulk edits, the scan callout; the route `?view=`), `@indaba/engine` (the scan skips `.stryker`). Parent: `web-app-registry`. No dependency added |
| `web-app-editing-forms` | Implemented on `feat/web-app-editing-forms`, except the real-browser check (see its `review.md`) | `@indaba/core` (edit and editor types, `WorkflowProblem.path`), `@indaba/server` (`WorkflowEditor`, two resources), `@indaba/web` (the form), `indaba` (`run-control/editor.ts`, `problems.ts`). No dependency added |
| `web-app-editing-graph` | Implemented on `feat/web-app-editing-graph`, except the real-browser check (see its `review.md`) | `@indaba/web` (`buildWorkflowGraph`, brick and connection edit helpers, edit mode on `RunGraph`, `GraphView`, **Graph** in `SourceScreen`). No dependency added |
| `workflow-registry` | Implemented: slice 1 (#69, contract, file store, `indaba workflows`) and slice 2 (`feat/workflow-registry-ui`, `indaba ui` and the page) | `@indaba/core` (contract, `PluginHost.registerRegistry`), `@indaba/engine` (`FileWorkflowRegistry`, the walk of workflow files), `indaba` (`workflows`). No dependency added |
| `single-step-run` | Not started (specified; builds on `workspace-without-git` and `step-budgets`, neither built) | `@indaba/core`, `@indaba/engine`, `indaba` |
| `agent-sandbox` | Not started (specified) | `@indaba/core` (contracts), `@indaba/engine`, `@indaba/runners`, `indaba` (container backend; a `vm` backend is a plugin, not in this repository) |
| `acp-agent-install` | Not started (specified) | `@indaba/core` (registry types), `@indaba/runners` (installer, store), `indaba` (`agents`, the consent prompt) |
| `debate-findings` | Not started (specified; stacked on the private `voter-arbiter`) | `@indaba/core`, `@indaba/engine`, `indaba` |
| `ruling-channel` | Not started (specified) | `@indaba/core`, `@indaba/engine`, `indaba` |
| `voter-arbiter` | Specification moved to a private repository (see `specs/PRIVATE.md`); not started | `@indaba/core`, `@indaba/engine`, `indaba` |
| `step-variants` | Specification moved to a private repository (see `specs/PRIVATE.md`); not started | `@indaba/core`, `@indaba/engine`, `indaba` |
| `step-verdicts` | Not started (specified) | `@indaba/core`, `@indaba/engine`, `indaba` |
| `step-budgets` | Not started (specified) | `@indaba/core`, `@indaba/engine`, `@indaba/runners`, `indaba` |
| `step-stalls` | Implemented: release 1 `timeout_seconds` (#119) and release 2 `stall` with a bounded retry (#122) | `@indaba/core` (`StallPolicy`, `StallCapable`, limits), `@indaba/runners` (`stallSeconds`, `STALL_EXIT_CODE`), `@indaba/engine` (restore of a worktree, `checkStalls`), `indaba` |
| `workflow-editor` | Implemented: part 1 (`diagnose`, #61), part 2 (`WorkflowDocument`, the schema, `indaba schema`, #62), part 3 (descriptions, `indaba catalog`, #63). Voters and prompts in the catalog wait for their specs | `@indaba/core` (descriptions, part 3), `@indaba/engine` (`diagnose`, `editor/`), `indaba` (`schema`, `catalog`). Dev dependency: `ajv` (test only) |
| `workspace-without-git` | Not started (specified) | `@indaba/core`, `@indaba/engine`, `indaba` |
| `run-blackboard` | Implemented | `@indaba/core`, `@indaba/engine`, `indaba`, `@indaba/tui` |
| `agent-reasoning` | Implemented (builds on `observability`, `runner-adapters` and `run-blackboard`) | `@indaba/core`, `@indaba/engine`, `@indaba/runners`, `indaba`, `@indaba/tui`, `@indaba/server`, `@indaba/web` |
| `tui-default` | Implemented (a packaging change; no symbol added) | `indaba` (`@indaba/tui` becomes a dependency) |
| `tui-epic` | Epic. Release 1 built (`TUI-1`, `TUI-2`, slice 3a of `TUI-3`); `TUI-5` (release 2) is next; slice 3b and `TUI-4` are blocked on specs with no code, `TUI-6` is deferred behind a demand check | orders `TUI-1` to `TUI-6`; `@indaba/tui`, `indaba` |
| `tui-home` | Feature `TUI-1`, epic release 1. Implemented on `feat/tui-home` (bare `indaba` on a terminal opens Home; the key map, the run list and opening a run in the dashboard; `INDABA_NO_TUI`, `INDABA_ASCII`; the parity check of `check-workflow`); settings stays a command and starting a run is `tui-run-control` | `@indaba/tui`, `indaba` |
| `tui-run-control` | Feature `TUI-2`, epic release 1. Implemented on `feat/tui-run-control` (picker, confirmation, full-access confirmation, start, stop, detach; stacked on `tui-home`); story 2.5 (inputs) is delivered by `tui-run-inputs` | `@indaba/tui`, `indaba` |
| `tui-agent-panes` | Feature `TUI-3`; slice 3a is epic release 1 and is implemented on `feat/tui-agent-panes` (reasoning view, a pane for each running step, focus and enlarge; stacked on `tui-run-control`); slice 3b waits for `parallel-steps` and `agent-conversation` | `@indaba/tui` |
| `tui-pane-focus` | Follow-up `TUI-3.7` of `tui-agent-panes`: a title row and a `▶` mark for the area that has the arrow keys, `tab` and `shift-tab` over steps, detail and board at every width, a footer built from the focused area; implemented on `feat/tui-pane-focus` | `@indaba/tui` |
| `tui-questions` | Feature `TUI-4`. Not started (specified; draft; blocked; waits for `agent-conversation`, `question-contract`, `review-gate`, `ruling-channel`) | `@indaba/tui`, `indaba` |
| `tui-workflows` | Feature `TUI-5`, epic release 2. Implemented: `w` on Home opens the workflow list (edit, hide, copy, add a folder, rescan, remove) through the registry control `indaba ui` uses; it was never blocked | `@indaba/tui`, `@indaba/engine`, `indaba` |
| `tui-editing` | Feature `TUI-6`; 6.1 is epic release 3, the rest deferred behind a demand check. Not started (builds on `workflow-editor`) | `@indaba/tui`, `@indaba/engine`, `indaba` |
| `run-assist` | Epic. `RA-1` is built except AC-03; `RA-2` is not started | orders `RA-1` and `RA-2`; `@indaba/core`, `@indaba/engine`, `indaba`, `@indaba/tui`, `@indaba/web`, `@indaba/server` |
| `run-readiness` | Feature `RA-1`. Implemented (core, engine, `plan`, `run`, `--confirm`, the TUI Home start confirmation, the web Run panel and `GET /api/v1/workflows/{id}/readiness`), except AC-03 (the items for inputs; waits for slice 3 of `workflow-inputs`) (specified; draft): a readiness report before a run, computed, shown in the start confirmation | `@indaba/core`, `@indaba/engine`, `indaba`, `@indaba/tui`, `@indaba/web`, `@indaba/server` |
| `run-handover` | Feature `RA-2`. Not started (specified; draft): open items and human-only checks after a run, answered fix / accept / defer | `@indaba/core`, `@indaba/engine`, `indaba`, `@indaba/tui`, `@indaba/web`, `@indaba/server` |
| `question-contract` | Not started (builds on `agent-conversation` (not implemented) and `run-blackboard` (implemented), and ships with or before the question loop) | `@indaba/core`, `@indaba/engine`, `indaba` |
| `review-gate` | Not started (builds on `step-verdicts`, `agent-conversation` and `workspace-without-git` (none implemented) and `run-blackboard` (implemented)) | `@indaba/core`, `@indaba/engine`, `indaba`, `@indaba/tui` |
| `workflow-assistant` | Implemented in `@indaba/core`, `@indaba/engine`, `indaba`, `@indaba/server` and `@indaba/web` (the session, the context pack, the profiles file, the resources under `/api/v1/assistant`, the panel of the edit view) (free (MIT); builds on `workflow-editor`, `web-app-editing-core`, `web-app-editing-forms`, `question-contract` (`checkQuestion` implemented) and `agent-permissions` (implemented)) | `@indaba/core`, `@indaba/engine`, `indaba`, `@indaba/server`, `@indaba/web` |
| `assistant-epic` | Epic. `AE-1` and `AE-2` built; the others not specified (2026-12-21). The workflow assistant as the way into Indaba: `AE-1` `assistant-model-picker`, `AE-2` goal first (built before the terminal, at the maintainer's request), then `AE-5` `assistant-tui`, `AE-3` review and derive, `AE-4` several models | orders `AE-1` to `AE-5` |
| `assistant-model-picker` | Feature `AE-1`. Implemented on `feat/assistant-model-picker` (2026-12-21; builds on `workflow-assistant`): the models found on the machine are offered without a profile, and `indaba settings assistant` saves a confirmed choice. No dependency added | `@indaba/core`, `@indaba/engine`, `@indaba/runners`, `indaba`, `@indaba/server`, `@indaba/web` |
| `assistant-goal-first` | Feature `AE-2`. Built on `feat/assistant-goal-first` (2026-12-21; builds on `assistant-model-picker`): **New workflow** from a goal, the assistant beside the editor, an expandable graph canvas. No dependency added | `@indaba/core`, `@indaba/server`, `indaba`, `@indaba/web` |
| `assistant-own-agent` | Built on `feat/assistant-own-agent` (2026-12-21; builds on `assistant-model-picker`): `indaba settings assistant` adds an ACP agent of the person's own. No dependency added | `@indaba/engine`, `indaba` |
| `agent-permissions` | Implemented in `@indaba/core`, `@indaba/engine`, `@indaba/runners`, `indaba`, `@indaba/server` and `@indaba/web` (the catalog map, the `full` confirmation of the page, the editor presets; web contract 1.5.0) (specified; draft; the level `ask` is reserved for a later spec; removing the runners' hard-coded defaults is a later labelled minor) | `@indaba/core`, `@indaba/engine`, `@indaba/runners`, `indaba`, `@indaba/server`, `@indaba/web` |
| `workflow-inputs` | Slices 1 and 2 implemented (declarations, references, checks, `resolveInputs`, the prompt section, the run record, `--input`, `--input-file`, the terminal questions, the form of `run --tui`, `examples/review-specs.workflow.ai.yml`); the readiness items, the Home and web dialogs and the channel are not done (specified) | `@indaba/core`, `@indaba/engine`, `indaba`, `@indaba/tui` |
| `tui-run-inputs` | Implemented: Home, the workflow list and the web Run panel ask for every declared input before a start, and a refused start shows its whole reason; builds on `workflow-inputs`, `tui-workflows` and `run-readiness` | `@indaba/core`, `indaba`, `@indaba/server`, `@indaba/tui`, `@indaba/web` |
| `agent-conversation` | Not started (specified; draft, awaiting maintainer confirmation of the section 8 decisions; builds on `run-blackboard` and `debate-arbiter` (built) and on `ruling-channel`, `step-budgets`, `step-verdicts`, `debate-findings`, `acp-agent-install` (none built)) | `@indaba/core`, `@indaba/engine`, `indaba`, `@indaba/tui` |
| `parallel-steps` | In progress, on `main` (a limit above 1 runs steps at the same time): slice 1 (#125), slice 2 (forks and landing, T-08 to T-10, #128 to #130) and slice 3 engine side (intents, contracts, negotiation, T-11 and T-12, #131 and #132); T-13 (the views show waiting steps, #134), T-14 (resolution of a conflicting landing, #136), T-15 (the release cap is lifted, #137) and T-16 (review, docs, positioning row, #138) are on `main` and in `0.2.0-alpha.0`; the intents and contracts are in the dashboard board pane, the web view has no board; only AC-21 (review before landing, waits for `step-verdicts`) and AC-22a (the guards run on the combined tip, added 2026-11-24, #159) are open. Specified; plan and tasks written, decisions C-01 to C-11 confirmed; replaces the `workflow-engine` non-goal "one step at a time") | `@indaba/core` (scheduling), `@indaba/engine` (run loop, step worktrees, landing), `indaba` (`--parallel`, `plan`), `@indaba/tui`, `@indaba/server`, `@indaba/web` (several running steps) |
| `path-ownership` | Feature `SR-3`. Implemented on `feat/path-ownership` (2026-12-19; decisions C-01 to C-04 confirmed; builds on `parallel-steps` and `run-blackboard`): top-level `owners` map, `ownerOf`/`mayRoleChangePath`, `BoardKind.ChangeRequest`/`RequestAnswer` (engine-only, cap-exempt), `REQUEST`/`REJECT`/`INSTEAD`/`CONTEST` parsers, `splitDiffByPaths`, per-owner FIFO queue, single-step and parallel landing deferral + AC-07 continuation, `Timer`-bounded 1-contest debate/arbiter (`ownership.contest_timeout_seconds`, default 900), `indaba.ownership.call` spans, zero-agent-text `engine.ownership` logs, and CLI/TUI/web views | `@indaba/core`, `@indaba/engine`, `indaba`, `@indaba/tui`, `@indaba/web`. No dependency added |
| `step-fanout` | Implemented 2026-12-20 on `feat/step-fanout` (field, parse checks, `GraphExpander`, `registerGraphExpander`, pure item logic, the engine's expansion with retry, the cap settings, the `indaba plan` line and the views of instances under their template; builds on `parallel-steps` and `run-blackboard`; replaces the `workflow-engine` non-goal "dynamic graphs"; updated 2026-12-18 as `SR-4` of `spec-ratchet-epic` so `for_each` templates `input_artifacts` and `permissions.fs.write` while restricting write scopes and guard `paths` to `item.id`) | `@indaba/core` (`for_each`, `GraphExpander`, `PluginHost.registerGraphExpander`), `@indaba/engine`, `indaba`, `@indaba/tui`, `@indaba/server`, `@indaba/web` |
| `single-file-write` | Implemented on `feat/single-file-write-impl` (`write_file.packet`: one call without tools, the reply is one file, written atomically inside `fs.write`; builds on `context-selection`, `frozen-guard`, `agent-permissions` and the task packet v1 of Indaba Spec Kit) | `@indaba/core`, `@indaba/runners`, `@indaba/engine` |
| `reply-check` | Implemented on `feat/reply-check` (the `reply_is_json` guard; a guard can read the step's reply; builds on `workflow-engine`) | `@indaba/core`, `@indaba/engine`, `indaba`. No dependency added |
| `cost-source` | Implemented (the reported cost replaces the table price, `indaba.cost.source` records which, `openrouter` reports its charge) | `@indaba/core` (`Tracer.ATTR_COST_SOURCE`), `@indaba/engine`, `@indaba/runners` (`reportsCost`), `@indaba/tui`. No dependency added |
| `claude-code-usage` | Implemented (the `claude-code` runner reports tokens and `total_cost_usd` from `--output-format stream-json`; follow-up T-27 of `step-budgets`) | `@indaba/runners` (`ClaudeRunner`, `parseClaudeStream`, internal). No dependency added |
| `runner-env-passthrough` | Not started (specified; draft; section 8 confirmed 2026-11-13; builds on `host-process-containment`, `transport-priority` and `logging`): the composition root never sets `passEnv`; names would come from the user-level `indaba.config` | `@indaba/runners` (`RunnerRegistry.withDefaults`), `@indaba/core` or `@indaba/runners` (`parsePassEnv`), `indaba` (the composition root, `indaba.config`). No dependency added |
| `host-process-containment` | Implemented in `@indaba/runners` and `@indaba/engine` on `feat/host-process-containment` (specified; stages 1 to 7 done; builds on `runner-adapters`, `transport-priority`, `git-workspace`, `step-stalls`; hardens host runs alongside `agent-sandbox`) | `@indaba/runners` (`buildRunnerEnvironment`, confined `.indaba/tmp`, `ClaudeRunner` `--disallowedTools Task`), `@indaba/engine` (`GitWorktree.verifyRefs` and ref rollback), `indaba` |
| `limit-handoff` | Not started (specified; stages 1 to 5 done; builds on `transport-priority`, `step-budgets`, `ruling-channel`, `git-workspace`; T-01 research on real CLI signals comes first) | `@indaba/core` (`RunLimit`, `classifyLimit`, `LimitLedger`, `decideOnLimit`, `on_limit`), `@indaba/engine` (executor, handoff note, wait), `@indaba/runners` (signal adapters), `indaba`, `@indaba/tui`, `@indaba/web` |
| `agent-cli-runners` | Not started (specified; draft; each CLI's facts are gathered first, C-01) | `@indaba/runners` (a runner or an ACP preset for each of `copilot`, `junie`, `kimi`, `omp`), `indaba` (the composition root). No dependency added |
| `diff-comments` | Not started (builds on `review-gate`, `step-verdicts` and `run-blackboard`; the first two not implemented yet) | `@indaba/core` (`DiffComment`, `CommentStore`, `BoardKind`), `@indaba/engine` (the store, the prompt block), `indaba` (`comment`, `comments`), `@indaba/tui`, `@indaba/server`, `@indaba/web`. No dependency added |
| `tracker-triggers` | Not started (builds on `workflow-inputs` (slices 1 and 2 implemented) and `step-budgets` (not implemented)) | `@indaba/core` (`TriggerSource`, `PluginHost.registerTriggerSource`), `@indaba/engine` (matcher, handled-id store), `indaba` (`listen`, `triggers`), `@indaba/server`, `@indaba/web`, `@indaba/tui` (read-only state). No dependency added |
| `run-preview` | Not started (builds on `git-workspace`, `parallel-steps` and `host-process-containment`, all implemented or in progress) | `@indaba/core` (`PreviewSpec`, `PreviewHost`, `PluginHost.registerPreviewHost`), `@indaba/engine` (`LocalPreviewHost`), `indaba` (`preview`, `previews`), `@indaba/tui`, `@indaba/server`, `@indaba/web`. No dependency added |
| `run-integration` | Not started (builds on `parallel-steps` (its conflict resolution) and `git-workspace`; the conflict options `resolve` and `ask` wait for `review-gate`, `ruling-channel` and `step-budgets`) | `@indaba/core` (`IntegrationSpec`, `RunIntegrator`, `PluginHost.registerIntegrator`), `@indaba/engine` (`GitIntegrator`), `indaba` (options), `@indaba/tui`, `@indaba/server`, `@indaba/web`. No dependency added |
| `plan-explain` | Implemented in two pull requests (#171: the pure explanation, the shared resolvers, `readOrigins`; then `plan --explain` and `--json`, the renderings, the documents), reviewed 2026-11-27 (`review.md`; its decisions C-09 to C-13 confirmed) (decisions confirmed 2026-11-22; builds on `workflow-engine`, `transport-priority`, `agent-permissions`, `step-stalls`). Offline and model-free | `@indaba/core` (`explainPlan`, `PlanExplanation`, `Origin`, `DEFAULT_MAX_ROUNDS`; `effectiveGuards`, `planForStep`, `planForRole` moved here from the engine, with the new `stepTimeoutSeconds`), `@indaba/engine` (`readOrigins`; imports and still re-exports the moved resolvers), `indaba` (`plan --explain`, `--json`, `plan-explain.ts`). No dependency added |
| `workflow-supervisor` | Not started (specified; draft; decisions confirmed 2026-11-22; builds on `plan-explain` (implemented: its `--json` contract is the supervisor's input) and `workflow-assistant` (not implemented); shares `ProposedEdit` and `classifyEdit` with the assistant, whichever is built first adds them) | `@indaba/core` (`supervisor/` model and checks), `@indaba/engine` (repo facts, failure digest, `superviseOnce`), `indaba` (`supervise`). No dependency added |
| `arbiter-send-back` | Not started (builds on `debate-arbiter` (implemented), `review-gate` and `step-verdicts` (neither implemented); implemented after them) | `@indaba/core` (`Ruling.label`, `RulingOptions`), `@indaba/engine` (ledger `label`), `indaba` (terminal arbiter). No dependency added |
| `landing-recheck` | Not started (builds on `parallel-steps` and, for AC-07 only, `run-integration`; overlaps AC-22a of `parallel-steps`, to be reconciled) | `@indaba/core` (`WorkflowDefinition.landCheck`), `@indaba/engine` (landing), `indaba`. No dependency added |
| `landing-bisection` | Not started (specified; draft; diagnosis only, decided 2026-12-13; builds on `parallel-steps` (implemented) and `run-integration` (not implemented); implemented after it) | `@indaba/core` (`WorkflowDefinition.landBisect`, the search), `@indaba/engine` (recording landed changes, prefixes in a scratch fork), `indaba`. No dependency added |
| `resource-scopes` | Not started (builds on `parallel-steps`; leaves container set-up to `agent-sandbox`) | `@indaba/core` (`StepDefinition.resources`, the admission decision), `@indaba/engine` (holding and releasing, spans), `indaba` (`plan`). No dependency added |
| `quick-run` | Slices 1 to 4 implemented (slice 4: a one-agent quick run prints the reply, and streamed output is redacted) (a debate step's level reaches its participants; a `read` step is judged by what changed; the builder `quickWorkflow` and `quickWorkflowText`; the command `indaba quick`); one debate with the real `claude-code` and `antigravity` agreed in 3 rounds (T-16) (builds on `workflow-engine`, `debate-arbiter`, `agent-permissions`, `run-readiness` and `plan-explain`): a run of one agent or a debate from the command line, without a workflow file, and saving it as a file | `@indaba/core` (building the workflow from the options), `@indaba/engine` (the text, the level of a debate, the `read` check), `@indaba/runners`, `indaba` (`quick`). No dependency added |
| `program-lookup` | Implemented (specified; C-01 to C-04 confirmed 2026-11-30; builds on `host-process-containment`, `runner-adapters` and `git-workspace`): which program a name means: `PATH` folders written in full and outside the project, the programs of Windows from its system folder, the empty folder of the `npx` presets of `acp` | `@indaba/engine`, `@indaba/runners`, `indaba`. No dependency added |
| `acp-model-choice` | Implemented (builds on `transport-priority` and `openclaw`): a role's `model` is chosen through the ACP agent's model option, and the runner is unavailable before the prompt when the agent cannot take it | `@indaba/runners`. No dependency added |
| `message-rendering` | Slice 1 implemented (#200, in `0.5.0-alpha.0`: message blocks with headers); slice 2 (Markdown) implemented: the reader merged 2026-12-10 (#212), the dashboard and web drawing merged 2026-12-17 (#235, in `0.7.0-alpha.0`); slices 3 and 4 are open. Specified (C-01 to C-09 confirmed 2026-12-05; builds on `tui`, `tui-agent-panes`, `run-blackboard`, `web-app`, `agent-mesh`, all implemented). Four slices: message blocks with headers, Markdown, the board in full, Mermaid diagrams (web view only); in the dashboard and the web view | `@indaba/core` (Markdown reader, run view fields), `@indaba/engine` (blocks, round and participant on a debate call), `@indaba/tui`, `@indaba/web` (via `@indaba/server`). One dependency planned: Mermaid 11 in `@indaba/web` only |
| `agent-call-records` | Implemented (builds on `observability`, `runner-adapters` and `agent-reasoning`): the whole reply and the reported tool calls of each agent call, beside the trace | `@indaba/core`, `@indaba/runners`, `@indaba/engine`, `indaba`. No dependency added |
| `model-mismatch-notice` | Implemented, in `0.5.0-alpha.0` (C-01 to C-04 confirmed 2026-12-08; builds on `claude-code-usage` and `observability`, both implemented). Keeps the model asked for and the one the tool ran on each agent call, and says when they differ; never changes the tool | `@indaba/core` (`modelsDiffer`, `modelNotices`, `Tracer.recordModels`), `@indaba/engine` (both attributes, the run view, the log record), `@indaba/cli`, `@indaba/tui`, `@indaba/web` (via `@indaba/server`). No dependency added |
| `prompt-on-stdin` | Implemented (builds on `claude-code-usage` and the `claude-code` runner; its spec also names `agent-cli-runners`, which is a draft with no code, so that line is an open inconsistency in the spec). The `claude-code` runner sends the prompt on standard input, and since 2026-12-11 so does `antigravity` (through `--input-format stream-json`); `codex`, `cursor` and `opencode` are follow-ups | `@indaba/runners` (`ProcessSpec.input`, `PreparedCommand`, `ClaudeRunner`). No dependency added |
| `telemetry-epic` | Epic. Specified (stages 1 to 5, plan, tasks and analysis; C-01 to C-06 confirmed 2026-12-09; no code) | orders `TEL-1` to `TEL-4`; `@indaba/core`, `@indaba/engine`, `@indaba/tui`, `@indaba/web`, `indaba` |
| `telemetry-model` | Feature `TEL-1`. Specified (stages 1 to 5; no code) | `@indaba/core` (`telemetryOf`), the run view; optional cache-token attributes (C-02) |
| `telemetry-tui` | Feature `TEL-2`. Specified (stages 1 to 5; no code; needs `telemetry-model`) | `@indaba/tui` |
| `telemetry-web` | Feature `TEL-3`. Specified (stages 1 to 5; no code; needs `telemetry-model`) | `@indaba/web`, `@indaba/server` (optional cache-token fields, C-02) |
| `telemetry-history` | Feature `TEL-4`. Specified (stages 1 to 5; no code; needs `TEL-1` to `TEL-3`) | `@indaba/core`, `@indaba/engine`, `indaba` (`indaba telemetry`) |
| `work-graph-epic` | Epic. In progress (`WG-1`, `WG-2` and slices 1 to 3b of `WG-5` implemented; `WG-3` and `WG-4` specified with no code) | orders `WG-1` to `WG-5`; `@indaba/core`, `@indaba/engine`, `@indaba/server`, `@indaba/web`, `indaba` |
| `work-graph-index` | Feature `WG-1`. Implemented (`indaba graph`); the commit bound is not measured | `@indaba/core` (`buildWorkGraph`), `@indaba/engine`, `indaba` (`indaba graph`) |
| `work-graph-web` | Feature `WG-2`. Implemented (the Graph screen); pinch zoom, filters and reload on focus are deferred | `@indaba/core`, `@indaba/server`, `@indaba/web`, `indaba` |
| `work-graph-replay` | Feature `WG-3`. Specified (stage 1; no code; needs `work-graph-web`) | `@indaba/core`, `@indaba/web` |
| `work-graph-runs` | Feature `WG-4`. Specified (stage 1; no code; needs `work-graph-index`) | `@indaba/core`, `@indaba/engine`, `indaba` |
| `work-graph-feature-rules` | Feature `WG-5`. Slice 1 implemented (`Auto` folder-layout detection, the `layout` rule, excluded merge and scope names, the `Auto grouping:` sentence in `indaba graph` and the Graph screen, and the git workflow guide in `docs/work-graph.md`). Slices 2 and 3 (grouping modes, rules of your own, `--group`, `--shared`, `PUT /api/v1/graph/settings`, web contract 1.9.0) and slice 3b (side pane, visible selection, effect of a rule, period, web contract 1.10.0) are implemented, released in `0.8.0-alpha.0`; slice 4 is a draft | `@indaba/core` (`WorkGrouping`, `WorkSettings`, `parseWorkSettings`), `@indaba/engine` (tags, settings file), `@indaba/server`, `@indaba/web`, `indaba`. No dependency added |
| `work-graph-turn` | Implemented: the work graph can be turned with `[` and `]`, Shift with the scroll wheel, two buttons and a search | `@indaba/web`. No dependency added |
| `harness-epic` | Epic. `H-1` to `H-4` merged 2026-12-11 (#217, #218, #220, #221, #222); `H-5` and the epic's close are open (specified 2026-12-10, section 8 decided). One source for every rule, `AGENTS.md` as a generated index, topic rules with triggers, a size report per agent, a digest per spec; five chore pull requests `H-1` to `H-5`. Context selection per step is specified in `context-selection` | `workflow.ai.yml`, `AGENTS.md`, `.agents/rules`, `scripts/`; no package changes |
| `spec-ratchet-epic` | Epic. In progress (`SR-2` `frozen-guard` and `SR-3` `path-ownership` implemented 2026-12-19, `SR-4` `step-fanout` and `SR-5` `context-selection` 2026-12-20; specified 2026-12-18 from debate `quick_e0f23ce3`). Orders `SR-1` (cookbook and baseline), `SR-2` (`frozen-guard`), `SR-3` (`path-ownership`), `SR-4` (`step-fanout` hardened templating) and `SR-5` (`context-selection`) | orders `SR-1` to `SR-5`; `@indaba/core`, `@indaba/engine`, `indaba`, `docs/`, `examples/` |
| `frozen-guard` | Feature `SR-2`. Implemented on `feat/frozen-guard` (2026-12-19; C-01 to C-04 confirmed; MVP code slice of `spec-ratchet-epic`; builds on `workflow-engine`, `agent-permissions`, `workflow-inputs` and `plan-explain`): git-independent SHA-256 baseline guard captured once before Attempt 1 and persisted under `.indaba/baselines/` across retries, conflict resolutions and resumes, allowing new files while refusing edits or deletions on existing matched files without an input waiver (`waive_from_input`) | `@indaba/core` (`GuardType.Frozen`, `BaselineCapableGuard`, `GuardBaseline`, `FrozenWaiver`, `parseFrozenWaivers`, `diffFrozenBaseline`, `formatFrozenFailure`), `@indaba/engine` (`FrozenGuard`, baseline store, span attributes), `indaba` (`plan --explain`, `examples/feature-ratchet.workflow.ai.yml`). No dependency added |
| `context-selection` | Feature `SR-5` and follow-up C-07 of `harness-epic`. Implemented 2026-12-20 in one pull request (builds on `workflow-engine`, `plan-explain`, `workflow-editor` and `message-rendering`'s Markdown reader): `context` on roles and steps for confined file and `#heading` section inlining up to `max_bytes`, static-first debate prompt ordering, and `indaba.prompt.*_bytes` call-span telemetry | `@indaba/core` (`ContextSpec`, `resolveStepContext`, `extractMarkdownSection`, `formatContextSection`, `PromptByteBreakdown`, `RunnerParticipant`), `@indaba/engine` (`readContext`, `ContextError`, `PromptBuilder.buildWithBreakdown`, the `context` parser and schema), `indaba` (`plan --explain` settings). No dependency added |
| `resume-run` | R1 (engine, trace and `indaba resume`) implemented; R2 (the resume resource of `indaba ui` and contract `1.14.0`) implemented on `feat/resume-run-r2`; the page slice is not built; section 8 proposed, awaiting the maintainer. Resume a failed or escalated run from the step that stopped it as a new, linked run; builds on `workflow-engine`, `git-workspace`, `observability`, `web-app-actions`, `workflow-inputs` and `run-blackboard` (implemented); meets `step-budgets` (its `--resume` is a different feature, not built) and `frozen-guard`; R1 engine, trace and `indaba resume`, R2 the HTTP resource and contract types, buttons in a later `@indaba/web` slice | `@indaba/core`, `@indaba/engine`, `@indaba/server`, `indaba` (`@indaba/web` later) |
| `resume-safety` | Implemented and merged in #305, not released. A retry runs only the path to the failed step again, and the records a resume reuses are sealed with a key outside the project; amends `resume-run` AC-18 and `parallel-steps` AC-28 | `@indaba/core`, `@indaba/engine`, `indaba` |
| `spec-kit-native` | Epic. Draft (stage 1; no code). `indaba spec init` and `spec new`, reading `.isk/`, a dependency graph, enforcement and distributed services | `indaba`, `@indaba/core`, `@indaba/engine` (provisional) |
| `desktop-app` | Dropped | kept for history |

## What breaks what

- Changing `Runner`, `RunRequest` or `RunResult` in core breaks every runner, the mesh participant
  and every plugin's runner: a major.
- Changing `Guard`, `Plugin`, `PluginHost`, `Adjudicator` (including its `RulingRequest`) or `McpCapable`
  breaks every plugin: a major. One exception, with its reason: **adding a method to `PluginHost`** breaks no plugin,
  because plugins call the host and never implement it; it breaks only another implementation of `PluginHost`, and the
  CLI's `RegistryPluginHost` is the only one. Below 1.0 such an addition is a minor, named in the changelog (precedent:
  `registerAdjudicator` in `debate-arbiter`). Changing or removing a method is still a major.
- Changing `Logger`, `LogRecord` or `LogSink`, or what the redaction removes, changes every plugin sink and every
  log a person sends: the record shape is a major; a redaction that removes more is a minor, one that removes less
  is a major.
- Changing what goes into the decision ledger's key changes which rulings are reused: a major.
- Changing a workflow model type or the schema breaks the parser, the engine and every workflow file
  in the wild: a major.
- Changing `effectiveGuards`, `planForStep`, `planForRole` or `stepTimeoutSeconds` in `@indaba/core` changes what a run does **and**
  what `plan --explain` says, on purpose: both call the one function, and `packages/engine/test/explain-parity.test.ts` fails when
  an example workflow's explanation and what `StepExecutor` resolves disagree. A second copy of a default is the drift that
  test exists to stop.
- Renaming a span attribute or an event breaks consumers' dashboards and listeners: a major.
- Adding a member to a string-literal union (a step status, a failure action) breaks consumers who
  switch over it exhaustively. It is a major in practice; below 1.0 it takes the next minor and the changelog says so
  (the rule `workspace-without-git` proposes for `Isolation.copy`; that spec is not built, so it is no precedent yet). A union whose readers are required by their own spec to
  treat an unknown member as unknown (the board's `BoardKind`, `run-blackboard` AC-30) is classified the same way:
  the reader rule protects the shipped readers, not a third party's exhaustive switch.
- Adding a method to `PluginHost` for a new extension point (`registerTriggerSource`, `registerPreviewHost`,
  `registerIntegrator`) is the case named above: a minor below 1.0, in the changelog.
- `run-integration` is the only feature that changes a branch of the person's repository. Its `RunIntegrator` contract is
  what a plugin replaces to push or open a pull request; changing the contract's outcome union breaks those plugins: a major.
- A new runtime dependency changes every consumer's dependency tree; it is a recorded decision
  (`project.runtime_dependencies` and `project.optional_dependencies` in `workflow.ai.yml`). Today:
  `yaml` in the engine, `ink` and `react` in `@indaba/tui` (a dependency of `indaba` since `tui-default`, but only loaded at run time by the dashboard), and optionally `node-pty` in the runners.

## Runtime state, not code

`.indaba/worktrees/`, `.indaba/baselines/`, `.indaba/traces/`, `.indaba/artifacts/` and (with `resume-run`) `.indaba/runs/` are produced by Indaba when it runs,
and are gitignored. `.indaba-decisions/` (the arbiter ledger) is also written by Indaba but is committed on purpose. They are unrelated to the development workflow file at the repository root.
