# Upgrading and security

Indaba is a preview, so a breaking change takes the next minor and the [CHANGELOG](../CHANGELOG.md) labels it. This page
says what to do for each step of the way. If you are on `0.3.0-alpha.0` or older, upgrade: each of these releases fixed a
way in which something other than you could run a program on your machine.

```bash
npm view indaba dist-tags      # where `next` and `latest` point
npx indaba@next validate workflow.ai.yml   # runs the newest preview
```

## To 0.10.0-alpha.0

Upgrade if you run workflows in folders that may hold links. In `0.9.0-alpha.0`, a link in a parent folder could lead a
write out of the working directory. The entries marked "Breaking" are in the
[CHANGELOG](../CHANGELOG.md#0100-alpha0---2027-01-02).

- **A retry no longer runs completed side branches again.** `retry_step` resets the target, the steps on the way to the
  failed step and the failed step. If a side branch has to run again, make it part of that way.
- **The terminal app is redesigned.** `indaba watch --plain` marks a completed step `√` and a failed one `×`, so update a
  script that reads the old marks. If your code uses the exported types of `@indaba/tui`, they have new members.
- **`indaba resume` verifies the records of a run.** It refuses records whose seal does not match unless you give
  `--trust-records`. Runs made by earlier releases cannot be resumed.
- **`indaba.cost.usd` prefers what the runner reported** over the built-in pricing table, so totals for the models in the
  table can differ from earlier runs. `indaba.cost.source` says which it was: `reported` or `pricing_table`. A trace
  written before has no source.

If you use `indaba ui`, install `@indaba/server` 0.10.0-alpha.0 or newer next to `indaba`.

## To 0.9.0-alpha.0

Two entries are marked "breaking" in the [CHANGELOG](../CHANGELOG.md#090-alpha0---2026-12-24).

- **A debate stops when a participant cannot run.** A failed turn is tried once more, and you may pay for that call. When
  the quorum can no longer be met, the step ends with `participant_failed` and the arbiter is not asked. If your code
  switches over every `ConsensusOutcome`, add the `ParticipantFailed` case.
- **The workflow assistant is offered without an `assistant.yml`.** The panel of `indaba ui` lists the agents and
  endpoints it finds, with none preselected, and sends nothing until you confirm one.

If you use `indaba ui`, install `@indaba/server` 0.9.0-alpha.0 or newer next to `indaba`.

## To 0.8.0-alpha.0

The entries marked "Breaking" in the [CHANGELOG](../CHANGELOG.md#080-alpha0---2026-12-18) concern the work graph. No
earlier release had it, so there is nothing to change unless you used the graph from a checkout of the repository.

- **Features may be grouped differently.** `Auto` now detects the folders of your project and skips branch and scope
  names that are not features, such as `main` or `chore`.
- **If you use `buildWorkGraph` or the server's types**, `WorkGraph`, `WorkGraphSummary` and `WorkGraphResponse` gained
  required fields, and the list of rules gained `layout`, `release` and `chosen`.

## To 0.7.0-alpha.0

No entry is marked "Breaking" in the [CHANGELOG](../CHANGELOG.md#070-alpha0---2026-12-17). Two things are worth doing or
checking.

- **Delete `.indaba/traces` if a credential may be in them.** Earlier releases redacted streamed output a chunk at a
  time, so a credential cut in two could be stored. Traces already written are not rewritten. Change any credential that
  may have been exposed.
- **If you embed the engine** and pass it a `redact` function, `StepOutput` and `StepThought` now carry whole, redacted
  lines, so they no longer match a runner's chunks and arrive later. A line longer than 64 KiB is left out with a marker.

## To 0.6.0-alpha.0

One entry is marked "Breaking" in the [CHANGELOG](../CHANGELOG.md#060-alpha0---2026-12-14). `indaba quick` with one agent
now writes the agent's reply to standard output, between the step states. If a script reads that output, expect the reply
in it. A debate's output is unchanged.

## To 0.5.0-alpha.0

Five entries are marked "Breaking" in the [CHANGELOG](../CHANGELOG.md#050-alpha0---2026-12-09), each with its before and after. In short:

- **A role's `model` for `acp` and `openclaw`** is now chosen through the agent's model option; an agent that does not list it makes the runner unavailable. Remove the `model` or write a value the agent lists.
- **A permission level written on a debate step** now reaches every participant, and `validate`, `plan` and `run` refuse a level a participant's runner cannot hold (for example `read` with `codex`). Choose a runner that holds it, or remove the level.
- **A participant refused a permission** now fails instead of counting as a proposal, unless the step is at `full`.
- **A step at `read`** fails only if the commit, branch, staged files or a listed path differ afterwards; outside a git repository nothing checks it, and `plan` says so.
- **`gen_ai.request.model`**, described next.

**`gen_ai.request.model` now means the model asked for.** On an agent call's span it held the model the tool reported
(or the one asked for when it reported none). It now holds the model the workflow asked for, and the new
`gen_ai.response.model` holds the model the tool says it ran; each is absent when unknown. `indaba.cost.usd` is still
priced as the model that ran. If a cost report or dashboard groups by `gen_ai.request.model`, group by
`gen_ai.response.model` instead, falling back to `gen_ai.request.model` for traces written before. An embedder calling
`Tracer.recordUsage` no longer gets the model attribute from it: call `Tracer.recordModels` too.

## To 0.4.0-alpha.0

**Why.** Indaba named the programs it started (git, an agent, the command interpreter) without a folder and started them in
your project folder or a task worktree. On Windows, a `git.exe`, an agent program, `cmd.exe`, `taskkill` or `rundll32.exe`
placed in that folder ran instead of the installed one, with your rights and outside the limits of a step's `permissions`.
Such a file could come with a cloned repository or be written by an agent during a run. On any system, an empty, relative or
project folder in `PATH` (such as the `node_modules/.bin` that `npx` and `pnpm` add) could do the same. This is
[GHSA-jr4h-2hj5-vwwx](https://github.com/yaotzin1/indaba/security/advisories/GHSA-jr4h-2hj5-vwwx), high severity, and it affects
`0.1.0-alpha.0` to `0.3.0-alpha.0`.

**What changed, and what to do:**

| Before | After | You |
| :--- | :--- | :--- |
| A program in the project's `node_modules/.bin`, or in a project folder named in `PATH`, was found by name | A program named without a folder is looked up in the folders `PATH` names in full, outside the project | Write the program's path, or run it through `npm`, `pnpm` or `npx` |
| An agent's `PATH` could hold empty or relative entries and the project's `node_modules/.bin` | Those entries are removed | Run an agent's command through `npm`, `pnpm` or `npx`, or by its path |
| The `claude` and `codex` presets of `acp` used the project's copy of the adapter, its `.npmrc` and its pinned Node | They start in an empty folder under `.indaba` in your home folder | Write `command` for a pinned or local copy |

**Still yours to guard.** The command lines of a `shell` step follow the shell's own rules: on Windows set
`NoDefaultCurrentDirectoryInExePath` to `1` (Indaba now passes it on) so `cmd.exe` does not look in the current folder. A
folder of the project that you put in `PATH` yourself still reaches agents. The program that opens a browser on Linux and
macOS is whatever `PATH` gives.

## To 0.3.0-alpha.0

**Why.** Two ways in which the text of a prompt could run as commands on your machine:

- a prompt could reach the shell runner, on any system, through a role whose runner is `shell`, or `shell` later in a list
  of runners ([GHSA-rc7p-v7fw-49h2](https://github.com/yaotzin1/indaba/security/advisories/GHSA-rc7p-v7fw-49h2));
- on Windows, with `node-pty` loaded, a runner pointed at a `.cmd` or `.bat` file passed the prompt through the command
  interpreter ([GHSA-2hqx-qhpc-rfr7](https://github.com/yaotzin1/indaba/security/advisories/GHSA-2hqx-qhpc-rfr7)).

Both are high severity and affect `0.1.0-alpha.0` to `0.2.0-alpha.0`.

**What to do:**

- `validate`, `plan` and `run` now refuse a step that would send an agent's prompt to the shell runner. Check a file by
  looking for `shell` under `roles`, and for `shell` after the first name in a step's `runner` list.
- Point a runner at a native executable, not a `.cmd` or `.bat` file, and do not wrap one in `cmd /c`.
- If you ran a workflow of that shape, or pointed a runner at such a file, treat the text of its prompts as possibly run on
  your machine.

## To 0.2.0-alpha.0

- **Host processes are contained.** An agent or `shell` command receives an allowlist of environment variables (the basics,
  its provider's prefixes, `passEnv` and the request's `env`), not all of `process.env`. If an agent needs another variable,
  name it. The `shell` runner never gets a provider key.
- **Temporary files** go to `<working directory>/.indaba/tmp`, removed after each call.
- **`claude-code` cannot start its own subagents** unless the embedder sets `allowSubagents: true`.
- **Bare `indaba` on a terminal opens Home** instead of printing a usage error. Without a terminal, or with
  `INDABA_NO_TUI=1`, it is unchanged.
- A step in a worktree can no longer delete or move a branch or tag of the repository.

## From 0.1.0-alpha.x

Install the newest preview rather than stepping through each one. `@indaba/server` and the dashboard install with `indaba`
(`npx -p indaba@next -p @indaba/server@next indaba ui` for the web view).

## Reporting a security problem

Report it privately through GitHub's "Report a vulnerability" under the repository's Security tab, as the
[security policy](https://github.com/yaotzin1/indaba/blob/main/SECURITY.md) says; do not open a public issue for it.
