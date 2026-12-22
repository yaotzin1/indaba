# Specification: Workflow presets (`indaba init`)

> **Status**: Draft
> **Stage entry**: 1; the decisions in section 8 await the maintainer's confirmation.
> **Semver impact**: minor below 1.0 (provisional; confirmed in [`api-surface.md`](api-surface.md)).

---

## 1. The problem

A new user has to write `workflow.ai.yml` from nothing before Indaba does anything for them. They need a working workflow
that fits their project, which they can read and then edit by hand or with the assistant.

A preset that does not ship with the engine is untrusted code, because it can define runners, commands, permissions, guards
and agent prompts.

## 2. User stories

- **US-01.** As a new user, I run `indaba init` and get a workflow that fits my project's stack and installed runners.
- **US-02.** As a user, I import a preset from a URL and see what it will do before anything is written.
- **US-03.** As a team lead, I publish one command that fetches exactly the preset I reviewed.
- **US-04.** As a maintainer, I learn before a release that a preset now behaves differently.

## 3. Acceptance criteria

- [ ] AC-01. `indaba init` offers three or four built-in presets (candidates: `pr-review`, `fix-and-test`, `spec-to-code`)
  and installs them without a network.
- [ ] AC-02. `init` writes `workflows/<name>.workflow.ai.yml` under the project root and prints
  `indaba run workflows/<name>.workflow.ai.yml`.
- [ ] AC-03. `init` detects the stack and fills in the test and build commands. When it cannot, it asks, and it never writes a
  guessed command.
- [ ] AC-04. A preset names roles. When the default runner of a role is not installed, `init` offers an installed one.
- [ ] AC-05. A workflow may declare `engine: ">=0.8"`, an engine version range. An engine outside the range refuses the file and
  names both the installed and the required version before it reports any other problem.
- [ ] AC-06. Every built-in and catalog preset declares `engine` with a lower bound, and it gets an upper bound when a release is
  known to break it. A test defines how a pre-release such as `0.8.0-alpha.0` matches a range.
- [ ] AC-07. `init --from <url>` accepts HTTPS only, including every redirect, and rejects a file over 1 MiB.
- [ ] AC-08. `--sha256 <hash>` is compared with the raw downloaded bytes, and a mismatch writes nothing. The review always shows
  the computed hash.
- [ ] AC-09. The import downloads, checks the hash, checks `engine`, validates, shows the review and only then writes.
- [ ] AC-10. The review lists what the engine derives from the file: runners, shell commands, permission levels, network access,
  guards, `mcp_servers`, agent prompts and every file the commands expect. Items that run commands, widen permissions or weaken
  guards come first.
- [ ] AC-11. The review ends in one explicit yes or no for the whole file.
- [ ] AC-12. An existing file is not overwritten without an explicit diff and a confirmation.
- [ ] AC-13. On every release, CI runs `validate` and `plan --explain --json` for each built-in and catalog preset whose `engine`
  includes that release, in a clean environment with fixed flags and inputs. A difference from the stored snapshot fails the
  job until a maintainer updates the snapshot. A preset whose range excludes the release is reported.

## 4. Non-goals

- A preset ships no scripts and no other files.
- Importing never runs the workflow or an install script, and it never changes the `assistant` settings.
- This feature changes no default, including the CLI's default file `.indaba/workflow.ai.yml`.
- A dedicated website is out of scope until there is a community.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the download fails or times out | nothing is written and the command exits non-zero |
| the hash, the `engine` range or `validate` fails | nothing is written and the reason is printed |
| the person answers no or cancels | nothing is written |
| there is no interactive terminal for `--from` | the command fails, and `--sha256` does not replace the review |
| the target file exists | the diff is shown and the file is kept unless the person confirms |

## 6. Security and data handling

- The downloaded bytes, including prompts, names and commands, are untrusted. Text is sanitized before it is printed.
- A redirect must not leave HTTPS. The API surface has to decide whether private and loopback addresses are refused.
- No secret is sent with the download.

## 7. Where it lives

The CLI owns `init`, the download and the prompts. The `engine` field belongs to the parser in `@indaba/engine` and to the
workflow model in `@indaba/core`. The review reuses the summary that `indaba ui` and the terminal app show before a first run,
extended with agent prompts and guards.

The rollout has four phases: built-in presets, `--from <url>`, a catalog in a public GitHub repository that accepts pull
requests, and later a website that reads the same index.

## 8. Clarifications

These decisions come from a design discussion and a role-based critique (security, engine, new user, sceptic) run by a single
model. The critique was not a debate between independent agents, and the maintainer has not confirmed C-03 to C-06.

- **C-01. The field is named `engine`.** The name `requires` is already the run-readiness list.
- **C-02. New files go to `workflows/`.** That folder holds what people work on, while `.indaba/` holds runtime state.
  Today `indaba ui` creates a new file in the project root, although `specs/web-app-editing-core` records `<root>/workflows/`.
  The UI is aligned in the same release.
- **C-03. One decision for the whole file.** Per-item acceptance is meaningless when a rejected item has to abort the import.
- **C-04. A preset is a single file.** This keeps the review and the hash complete.
- **C-05. An older engine ignores `engine`.** The parser accepts an unknown top-level key, so the field protects only from the
  release that adds it, and `--from` ships in that release or later.
- **C-06. The review is built from the parsed workflow.** `plan --explain` leaves out goals and command text.

Open questions:

- Should a team be able to run `--from` non-interactively with `--sha256` and an explicit flag?
- Should the import record the source URL and hash, so that an update can show a diff?

## Artifacts not written

- `plan.md`: stage 3 follows the maintainer's confirmation of section 8.
- `tasks.md`: stage 4 follows the maintainer's confirmation of section 8.
- `research.md`: the draft relies on no external fact.
- `data-model.md`: the only stored addition is the `engine` field, which AC-05 describes.
- `events.md`: the draft adds no event and no span.
