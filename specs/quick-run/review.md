# Self-review: quick run

> **Status**: slice 1 (read means read) reviewed on 2026-11-30; slice 2 (the builder) on 2026-12-04, in its own
> section at the end. Slice 3 is not built or reviewed.

See [`.agents/rules/review.md`](../../.agents/rules/review.md).

## 1. Boundary and layering

`@indaba/core` changes only the explanation (`workflow/explain.ts`), with no import added. The fingerprint is in
`@indaba/engine` (`workspace/read-baseline.ts`) and runs git through the existing `Git` wrapper. The web editor reads
the participants' runners from the document it already holds. The architecture and layers tests pass.

## 2. Determinism and failure isolation

No clock or randomness decides anything: the fingerprint compares what the disk and git report, and orders paths by
name. A repository that cannot be read fails the step before an agent is called; an error while reading afterwards
fails the step, not the run. Retries stay bounded. A retry is held to what the failed attempt changed only while that
path stays as the attempt left it.

## 3. Public surface and semver

Breaking, a minor below 1.0, recorded in `CHANGELOG.md`: a level on a debate step now applies, a debate participant
refused a permission with no reply now fails, and a `read` step is judged by what changed (and runs, unchecked, outside
git). Added to `@indaba/engine`: `ReadBaseline`,
`StepExecutor.baseline`, an optional third parameter of `StepExecutor.validate`, `StepRunOptions.baseline`,
`uncheckedReadSteps`. No workflow field, CLI option, event or span attribute name is added; the
`indaba.permissions.*` attributes also appear on a debate participant's span.

## 4. Security

Git is started with an argument array in the step's working directory and is given other directories with `-C`.
`core.fsmonitor` is switched off for these commands. Inside a nested repository only listing commands run. No link is
followed out of the project. File content is hashed in memory and never kept or printed; messages carry path names
only, and pass the redaction. Hashing stops at 256 MiB for one fingerprint. The number of files listed is not bounded.

## 5. Observability and honest numbers

No token, cost or duration is touched. A debate participant's span records the level, mode and scope that applied to
its runner; the step span keeps what it recorded before. A `read` step that nothing checks is said by `plan` and at the
start of a run, and is not recorded in the trace (no attribute is added in this slice).

## 6. Dependencies and packaging

No dependency added; `package.json` files are unchanged.

## 7. Verification

On Windows, Node 22, with the final code of the slice and `main` at `0.4.0-alpha.0` merged in
(`VITEST_MAX_WORKERS=6`):

```
pnpm qa
 Test Files  220 passed (220)
      Tests  4274 passed | 5 skipped (4279)
Statements   : 96.91% ( 15943/16450 )
Branches     : 92.64% ( 13004/14037 )
Functions    : 96.84% ( 3496/3610 )
Lines        : 97.13% ( 15300/15751 )

pnpm e2e
 Test Files  16 passed | 1 skipped (17)
      Tests  48 passed | 1 skipped (49)

node scripts/check-workflow.mjs      workflow.ai.yml matches the repository
node scripts/security-audit.mjs      no findings
node --test scripts/*.test.mjs       100 pass, 0 fail
```

An earlier run, made while a second process was loading the machine, had two parallel-steps tests exceed the 30 s
limit; both passed in the run above.

An independent review by a second agent found defects in the first version of the fingerprint (a retry held to changes
others had made, read errors ending the run, ignored files of nested repositories counted, changes inside them missed,
a link followed out of the project, a refusal passing outside git, the editor offering a level a participant cannot
hold). Each was fixed with a test that failed first. The fixes were not reviewed a second time.

The refused participant (AC-17, C-12) and the merge of `main` were reviewed by a second agent on 2026-11-30: no
blocking defect. It found that a reply was dropped when only the error output held the refusal (fixed with a test that
failed first; this fix was not reviewed again), a missing breaking label and out-of-date version statements (corrected),
and the agent step gap under "Known gaps". It ran git for the `read` check under the new program lookup, in a
sub-folder and in a nested repository with stand-in `git.exe` files in `PATH`: the installed git was used.

## Known gaps

- With a pseudo-terminal the two output streams are one, so a reply that follows a refusal notice does not begin with a
  reply keyword and the participant fails. Whether `agy` prints both in one call is not known.
- An **agent** step at `read` looked for the refusal in the standard output only, as before this slice: with the notice
  only on the error output, no declared output and exit 0, the step passed, though `workflow-format` says it fails
  (found by review, reproduced with a stand-in process). Fixed on its own (track `fix`, 2026-12-04): either output
  counts, and what the step did still decides.
- **Open before release: `antigravity` at `read` in a debate gives no answer.** On 2026-11-30 (Windows, `agy` 1.5.20),
  in a throwaway repository with uncommitted changes.
  - A real debate with `claude-code` 2.1.332, both at `read`: `claude-code` in plan mode answered each of its four rounds
    with the reply keyword and changed nothing. `antigravity` ran into the 600 s limit in round 1 and returned an empty
    reply with exit 0 in rounds 2 to 4, so the debate ended `escalated`.
  - Its logs show two causes. In round 1 it was still waiting for a configured MCP server and never sent the prompt. In
    plan mode it asked to run a shell command, was refused because a headless run cannot ask, and ended the turn.
  - Then, with that MCP server off, the same second-participant prompt once each way. In plan mode (what `read` passes)
    it asked for the shell command, was refused, and ended after 48 s with only its own permission message. With no
    level it asked for the same command, which was not refused but failed in its sandbox, and then answered with the
    reply keyword (290 s).
  - So read mode causes the missing answer. This is one call each way, agreeing with the three plan-mode rounds. Until
    this slice a debate participant got no level, so a debate that writes `level: read` with an `antigravity`
    participant can stop reaching an end where it did. No shipped example does that.
  - Decided (C-12): such a participant now fails with a fixed reason. It still gives no answer. `agy` suggests an allow
    rule under `permissions.allow` in its `settings.json`; whether one lets plan mode run the command was not tried.
  - **Tried 2026-12-04** (Windows, `agy` 1.5.24, `agy --mode plan -p`, a throwaway repository with an uncommitted
    change, a prompt that asks it to run `git diff --stat` and answer). Without a rule for that command it printed
    nothing on its standard output, its refusal on the error output, and exited 0 after 15 s. With
    `command(git diff --stat)` added to `permissions.allow` of `~/.gemini/antigravity-cli/settings.json`, it ran the
    command and answered with the reply keyword after 24 s. So an exact-command rule is enough in plan mode; other
    forms of rule were not tried, and the message does not say which command was refused. `agy` was run directly, not
    through `AntigravityRunner` (its environment and its pseudo-terminal or piped mode were not part of it). Windows only.
    The maintainer's settings were restored afterwards. One prompt each way: no claim beyond that.
- The `codex` preset of `acp` has never been run: no Codex login on the development machine (recorded 2026-12-04).
- The read check itself was not exercised by that run: an escalated debate is not validated.
- A debate still counts an empty reply with exit 0 and no recognised refusal as a proposal (as before this slice). A
  runner that cannot recognise a refusal is not named in a warning for a debate step.
- The span of a refused participant's call ends as the agent's exit status says, `ok`; the failure shows in the debate.
- A plugin that replaced the `diff_within_scope` guard is not consulted for the check `read` adds in a repository.
- A `--discussion-dir` or log folder inside the project that git does not ignore still fails a `read` step, as before.
- The terminal UI and web view start flows do not say that a `read` step outside git is unchecked; the run's output
  does.
- Linux and macOS: only CI will show them.

## Slice 2: the builder (2026-12-04)

1. **Boundary.** `quickWorkflow` and `parseQuickAgent` are in `@indaba/core/workflow/quick.ts`, pure, importing only
   the model; the architecture test passes. `quickWorkflowText` is in `@indaba/engine` beside `WorkflowDocument`, the
   only writer of workflow text. Neither names a concrete runner except `shell` and `acp`, which the spec refuses by
   name (AC-09, C-10); whether a runner exists is left to the command, which has the registry.
2. **Determinism.** No clock, randomness or environment: the step id is given. Every problem is returned, in a fixed
   order (plan section 4), so a front end shows them all at once.
3. **Surface.** Added, a minor: in `@indaba/core` `quickWorkflow`, `parseQuickAgent`, `QUICK_WORKFLOW_NAME`,
   `QUICK_DEBATE_INSTRUCTION` and five types; in `@indaba/engine` `quickWorkflowText`. `api-surface.md` was changed
   before the code, when C-10 was revised (the maintainer, 2026-12-04): `ModelIgnoring` and `isModelIgnoring` dropped,
   `acp_agent` and the two constants added. CHANGELOG under Added.
4. **Security.** The goal, models and paths reach the text only through `WorkflowDocument`, which checks every edit by
   reading it back; 20 hostile values (YAML keywords, flow and block syntax, anchors, tags, directives, document
   markers, newlines, tabs, non-ASCII) round-trip unchanged and parse. A goal or a file holding `${{` is refused, as the
   format has no escape. A runner or a model that is empty, starts with `-`, or holds whitespace or a control character
   is refused, so an agent program cannot take it for an option or split it.
5. **Observability.** Nothing is emitted; problems are codes, and the sentences are the command's (slice 3).
6. **Dependencies.** None added.
7. **Verification.** `pnpm qa`: 222 files, 4328 tests passed, coverage 96.93 / 92.67 / 96.88 / 97.15; `quick.ts`
   100 / 98.36 / 100 / 100, `quick-text.ts` 100 / 75 / 100 / 100 (the unreached branch is a document without a string
   name, which `quickWorkflow` never makes). The core tests were seen failing before the code; the engine tests were
   written before `quickWorkflowText` but first run after it.

**Review debate (2026-12-04).** An Indaba debate of `claude-code` and `antigravity` at `read` over this diff agreed
on five findings in two rounds; each was checked and fixed: `quickWorkflowText` wrote `steps` before `roles` (the
empty `steps` of `WorkflowDocument.create`; a test now checks the order and failed without the fix); a timeout was not
checked (now `bad_timeout`, 1 to 86400 and whole); C1, format and separator characters passed in a runner or model (now
refused); the hostile round-trip now covers a debate of three and `write` globs; T-07 no longer claims AC-11, whose
check of the files is the command's.

**Known gaps of slice 2.** The instruction a debate's goal ends with is fixed English; whether real agents reach an end
with it is for T-16. The level a runner can hold, and whether a runner is registered, are checked by the command, not
here.

## Slice 3: the command (2026-12-04)

`indaba quick` lives in `indaba` only (`packages/cli/src/quick.ts` and the end of `main.ts`); no export of `@indaba/core`,
`@indaba/engine` or `@indaba/runners` changes. The workflow is the builder's text, parsed by the real parser, and the run
goes through the functions of `run` (inputs, permission gate, readiness, engine, exit code); `Parsed` gained an optional
`text` so those functions can take a workflow that comes from no file. No dependency is added.

**Security.** The goal, models and paths reach YAML only through `WorkflowDocument`, the terminal only through
`printableText`, `oneLine` or `quoteValue`, and no shell at all. `--file`, `--goal-file` and `--save` are confined to
the project by `resolveInputs` (through links); `--save` writes with `wx`. The goal file is read through one handle,
never more than `MAX_WORKFLOW_BYTES`, and where it really is is checked again after the read. Git is asked with
argument arrays, `core.fsmonitor=false` and `GIT_OPTIONAL_LOCKS=0`; a clean filter the repository configures can still
run, as it does for any `git status` there.

**Independent review (2026-12-04).** A read-only review of the diff found seven points; each was checked and fixed, with
a test: `--tui` wrote its file before the checks that can still refuse (now the terminal, the dashboard package and the
full-access question come first, and a refused run leaves nothing); `--save` made the preview report its own file as an
uncommitted change (the state is now read first); `--tui` did not print the transcript's path (it does after the
dashboard closes); the "runs it again" hint ignored `-w` (now relative to where the command was typed, with `-w`);
unknown runners came in a second round of errors and a bad goal file also said "no goal" (now one round, one message);
the AI playbook left out exit 1; the preview's heading now says that the files are listed after the goal.

**Verification.** `pnpm qa` (Biome, `tsc` strict, Vitest with coverage above the floor), the node gates, 41 tests of the
command through `main` with plugin runners, and 4 end to end with the built CLI.

**T-16, with the real agents (2026-12-04, with the maintainer's agreement).** On Windows, from this repository at a
clean commit: `indaba quick` with `--agent claude-code --agent antigravity` (each on its own default model), two
`--file`s and `--timeout 600`, asking whether the known gaps below were complete. The preview showed the folder, the
commit, no uncommitted changes and the full text; the debate reached agreement after 3 rounds, the step passed the
`read` check, the run ended `COMPLETED` (exit 0) and the transcript's path was printed. `antigravity` answered in plan
mode without being refused. In round 2 `claude-code` withdrew one of its own claims (git's optional locks, which `Git`
already turns off), and `antigravity` followed the correction. The agreed points were checked against the code and
fixed: a repository git cannot read was reported as "not a git repository" (now said as it is); the goal file was
measured and read in separate calls (now one handle, a bounded read, and its place checked again); the comment and this
review overstated what `core.fsmonitor=false` prevents (corrected above); `--timeout` took `0x10` and `1e2` (now only
digits). One debate, one machine: no claim beyond it.

**Known gaps of slice 3.**

- `--tui` is tested with a fake child and dashboard; the real dashboard was not opened.
- The `.indaba/quick/` folder is written without the confinement `--save` has, like Indaba's other `.indaba/` writes.
- The preview shows the goal and the instruction Indaba adds; the role header and the list of files the engine frames
  them with are described, not reproduced.

## Slice 4: the reply is printed (2026-12-12)

- **Scope.** `indaba` only. `quick` with one agent passes its output to the screen; `run` and `quick` print streamed
  output through one printer that redacts it.
- **Security.** Agent output is untrusted: it passes the terminal filter and then the redaction, held per step until a
  line or a private key block ends. The buffer is bounded (64 KiB a step).
- **Independent review.** It reproduced three leaks in the first version: a control sequence inside a credential (the
  filter ran after redaction), a token on the cut of a long line, and a private key block redacted line by line. It also
  found the reply's last line printed after the call's cost and model lines, and held text lost when a runner threw. All
  are fixed and have tests, except the token on the cut, which has no test of its own.
- **Semver.** Breaking, a minor below 1.0: the default output of a one-agent `quick` changed. Recorded in `CHANGELOG.md`.
- **Known gaps.** The `--tui` dashboard and the web view read trace records that are redacted a chunk at a time, so a
  credential split across two chunks is shown there (as before this slice). A value that holds a line break, or a line
  over 64 KiB with no space, can be missed. Not tried with a real agent CLI: what each writes to its output besides the answer is not measured.
  A debate's calls do not reach the terminal at any verbosity (as before this slice).

