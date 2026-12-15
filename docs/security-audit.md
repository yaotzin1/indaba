# Auditing many repositories and an infrastructure for security weaknesses

This page shows how to use Indaba to audit an organisation that has many repositories (the example has 100) and a network infrastructure, using agents that only read. It describes a method that two agents debated, a workflow that audits one repository, a script that starts that workflow for each repository, and a run on a real open source repository, with its cost and its limits. Like [Spending less: experiments](cost-experiments.md), it describes something to try on your own setup. It is an aid to a human audit and it does not certify anything, because an agent can miss a flaw and can report one that is not there.

Three cautions come first.

- **Audit only what you are authorised to audit.** Reading the source code of your own organisation's repositories needs the same permission as any other use of that code. Anything that touches a network (a scan, a probe, a login attempt) needs written authorisation from someone with authority over the assets, and that is not something a workflow can grant. Indaba does not scan anything on its own, and this page does not tell you how to scan.
- **The code goes to the agent you choose.** A run sends the files an agent reads to that agent's provider. Do not run it on a repository whose code may not leave your machine, unless the agent is one you already trust with it (or a local model).
- **A report that finds little does not show that a repository is secure.** The last section lists what this method cannot see.

## How the method was made: agents from two vendors debated it

The method below was not written by one agent. On 2026-12-15 a debate workflow gave agents this question: design a method to audit 100 repositories and a network infrastructure with Indaba, given what Indaba can and cannot do. The goal told them that a workflow runs against one project directory with no loop over repositories, that there is no spending ceiling, and that a run's cost is known only after it ran. All agents ran at permission level `read`. The debate ran twice.

- **Two Claude Code agents** (roles `security_architect` and `skeptic`, model `sonnet`) agreed after 2 rounds and 4 calls. The runner reported 0.0578, 0.0663, 0.0623 and 0.0642 USD, which is 0.2506 USD in total.
- **The same two plus Antigravity** (role `independent`, a different vendor, with the CLI's default model) agreed after 3 rounds. The runner reported 0.0652, 0.0686, 0.0681, 0.0757, 0.0791 and 0.0790 USD for the six Claude Code calls, which is 0.4357 USD. The three Antigravity calls report no cost, so their cost is unknown.

Each round changed the answer in ways that are worth knowing, because each one is a mistake an agent made on its own:

- **"Verified" was too weak a word.** A command that checks that a quoted line exists proves that the text exists. It does not prove that the flaw can be exploited. The method therefore grades each finding (see the table below).
- **A re-check command that an agent wrote is an attack path.** A repository's own text can steer an agent, so an agent writes no executable proof. A re-check uses a pre-approved template whose arguments are validated paths, and it runs in a disposable container with no network, no secrets and limits on CPU, memory and time.
- **A cap on a run does not cap money.** Indaba has no spending ceiling, so a timeout bounds time and scope only, and a run that the timeout stopped has an unknown cost and is recorded as incomplete. The driver records each run's cost as it ends, holds the next one when a cost runs well above the pilot's, and runs oversized repositories one at a time. A limit can still be overshot by the runs in flight.
- **Recall was never measured.** The method includes a seeded repository with planted flaws. A good score on it is recall for the classes that were planted and says nothing about the others.
- **Severity must not be the agent's opinion.** A fixed rule table sets it, and a departure from the table is logged with its reason.
- **Whatever lives outside a single repository is missed.** Organisation settings, branch protection, shared libraries and CI secrets stored outside the repository need a step of their own, or the report must say they were not covered.
- **Antigravity's contribution: a transcript is stored automatically, so masking a secret afterwards is too late.** Indaba keeps every debate's transcript, and an agent that can read `.git` can quote a secret from the history. The setup should clone at a pinned commit into a throwaway workspace, scan the history and the working tree for secrets, delete `.git`, mask what remains, and only then start an agent. Masking relies on patterns, so an unmatched secret can still reach a transcript, and restricting who can read transcripts is the backstop. The example workflow below does none of this; add it before you audit a repository that holds real secrets.
- **Network exports carry secrets too.** Firewall and device configurations hold keys and community strings, so they are masked before any agent reads them. The agents also agreed that passive discovery needs the same signed scope as active scanning, and that a repository whose deployment status is unknown is ranked as exposed, not last.

## The method

For each repository, in this order, so that a run cut short still gives something useful:

1. Take an inventory: the languages, the CI files, the dependencies and the entry points.
2. Look for secrets, including the git history.
3. Check the dependencies for known vulnerabilities.
4. Review the CI and release configuration: workflow permissions, unpinned actions and publishing steps.
5. Review the infrastructure-as-code and container files.
6. Have agents review authentication, input handling and trust boundaries, ordered by what the earlier steps found.

Steps 1 to 5 are mostly commands that give the same answer every time, and they are best run as [shell steps](workflow-format.md#shell-steps) with the scanners your organisation already uses (the tool differs by ecosystem, so Indaba does not choose one). Step 6 needs judgement, so it is where the agents work. The example workflow below contains only step 6, because it needs no installed scanner, and its goal also points the agents at the CI and release files; add shell steps for the rest. The reasoning for putting deterministic work first is in [Code-driven execution and MCP](code-driven-execution.md): a command costs no tokens and answers the same way every time.

A finding is **graded**, and a report shows the grade of each one. These are the states the three-agent debate settled on:

| Grade | What it means |
| :--- | :--- |
| `claimed` | An agent says so and gives a file, the quoted lines and a reason. A command has checked that the quote is in the file at the pinned commit, which proves the text exists and nothing more |
| `proven-static` | A deterministic check passed: a scanner rule fired, a syntax-tree check matched or a call path was confirmed. The pattern exists and is reachable, which is still not a demonstration that it can be exploited |
| `proven-dynamic` | A pre-approved test harness triggered the flaw in a disposable container with no network and no secrets |
| `unverified` | An agent suspects it and cannot quote it. It is listed separately and never dropped silently |
| `rejected` | A reviewer showed it to be wrong. It is kept with the reason, because a high rejection rate for one agent or one kind of finding points at a weak step |

Agreement between agents is not a grade. A secret is reported as "found, owner to verify and rotate", and a secret in the git history counts as exposed until it is rotated, because testing whether a found credential still works is using it.

## The workflow for one repository

[`examples/security-audit.workflow.ai.yml`](../examples/security-audit.workflow.ai.yml) is a [review debate](workflow-format.md#pattern-a-review-debate) between three roles. The `attacker` looks for what could be abused, the `defender` checks that each finding is real and looks for what is missing, and the `independent` reviewer, which runs on Antigravity, checks every finding afresh and looks for what both of the others missed. A reviewer from another vendor is the point of the third role: the two Claude Code agents can share a blind spot. All three run with `permissions: { level: "read" }`. If you have no Antigravity, delete the `independent` role and its name in `consensus_with`.

The goal asks for the proof the method needs. A finding counts only with a file path, the exact lines quoted from the file, why the quoted code is a weakness, and a severity with one sentence of reasoning. A suspicion that cannot be quoted goes in a separate `Unverified` list. `AGREEMENT:` means "I accept the other reviewer's findings as the audit's result", and not "the repository is secure".

Two things about the `read` level on `claude-code` are worth knowing: the agent is put in its plan mode, and Indaba checks after the step that nothing changed, not while the agent works. `indaba validate` says so in a warning.

Run it against a clone:

```bash
git clone --depth 1 https://github.com/<owner>/<repository>.git ../some-clone
indaba run examples/security-audit.workflow.ai.yml --workdir ../some-clone -v
```

The debate's transcript is written to `.indaba/artifacts/audit_debate.transcript.md` in the clone, and `-v` prints the cost of each call.

## Many repositories: one run each, started by a script

A workflow runs against one project directory, and Indaba has no loop over repositories. [`examples/security-audit/audit-all.mjs`](../examples/security-audit/audit-all.mjs) is that loop. It shallow-clones each repository of a list (or of an organisation, through the GitHub CLI), runs the workflow in the clone, copies the transcript to one folder and adds a row to `summary.md`.

```bash
node examples/security-audit/audit-all.mjs --list repos.txt --out audits --limit 3 --dry-run
node examples/security-audit/audit-all.mjs --list repos.txt --out audits --limit 3 --indaba-js <path to Indaba's bin.js>
```

- `repos.txt` has one `owner/name` per line. A name that does not match that pattern stops the script before anything is cloned.
- `--limit` defaults to 3 on purpose. The debate recommended starting with three varied repositories and one seeded repository with planted flaws, reading the cost and the false positives, then running 10, then the rest, with a person deciding after each batch. The script skips a repository that already has a transcript, so each call carries on where the last stopped.
- Put the repositories that face the internet or hold secrets first in the list, so that a stopped audit has covered the riskiest ones. The order of `--org` is the order the GitHub CLI returns, which is not a risk order.
- The script starts every program with an argument array and no shell. `--indaba-js` exists because on Windows an npm `.cmd` shim cannot be started without a shell.
- It runs one repository at a time. That is slow and it bounds the spend per call of the script; run several scripts only when you have read the cost of the first batch.

The script's name checks, its dry run and its clone, transcript and summary handling were tested with a stand-in for `indaba`, and the workflow itself was run on the real repository below. The script has not been run against an organisation.

## What was proven on a real repository

The repository is [`yaotzin1/apsw-gridwright`](https://github.com/yaotzin1/apsw-gridwright), an open source data grid for TypeScript (858 tracked files at the commit audited, `ad74a6a`). It is the maintainer's own, so no authorisation question arose. The workflow ran three times on the same clone on 2026-12-15, with a build of Indaba's `main` after `0.6.0-alpha.0`. The first two runs had two Claude Code agents (model `sonnet`), and the third added Antigravity.

| Run | Reviewers | Rounds and calls | Reported cost | Findings |
| :--- | :--- | :--- | :--- | :--- |
| 1 | attacker, defender | 4 rounds, 8 calls | 0.7654 USD | 3 |
| 2 | attacker, defender (same files, run again) | 3 rounds, 6 calls | 0.5702 USD | 5 |
| 3 | attacker, defender, independent (Antigravity) | 4 rounds, 8 calls from the two Claude agents | 0.8935 USD, and the Antigravity calls report no cost, so the total is unknown | 6 |

The costs are what the runner reported for the Claude Code calls. If each of 100 repositories cost as much as one of these runs, the Claude Code calls of the audit would cost between about 57 and 89 USD, but that is an extrapolation from one repository with a sizeable CI configuration: other repositories will cost more or less, and the only way to learn the cost of yours is the first small batch.

**The runs disagreed.** Run 1 and run 2 used the same workflow on the same files and settled on different lists. Run 1 had three findings, all in the release workflow. Run 2 kept two of them, dropped the third, and added a missing `permissions:` block in `ci.yml`, a bench script that passes its whole environment to a subprocess and the `NPM_TOKEN` fallback that run 1 had left out. This is observed variance on one repository, and it does not bound how much results differ. It is the reason the method asks for a second pass on the riskiest repositories and for reports that say what ran.

The third run's six findings, with the quoted lines checked afterwards by a command against the clone:

| # | Severity | Where | What the agents said |
| :--- | :--- | :--- | :--- |
| 1 | Medium | `.github/workflows/release.yml:28-39` | `actions/checkout@v4`, `actions/setup-node@v4` and `npm install -g npm@^11.15.0` are mutable tags and a floating range, in the job that publishes to npm |
| 2 | Medium | `.github/workflows/release.yml:20-93` | `npm ci` and `npm run verify` run, install scripts included, while `id-token: write` is active. `pages.yml:35` uses `npm ci --ignore-scripts` |
| 3 | Low | `scripts/security-audit.mjs:20` and `:136` | The repository's own scanner lists its source directories and treats only `src/` as a package, so `site/`, `bench/` and the published `packages/` workspaces escape its package rules. Found only by the Antigravity reviewer |
| 4 | Low | `.github/workflows/ci.yml:120` | `npm install --no-save @mui/material@^7` installs a range outside the lockfile |
| 5 | Low | `examples/playground/mock-api.js:159` | `Object.assign(row, change.row, ...)` with parsed JSON lets a request change the prototype of one record in the development mock server. Found only by the Antigravity reviewer |
| 6 | Low | `.github/workflows/release.yml:100` | `NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}` is a long-lived fallback beside trusted publishing, a weakness only if that secret exists |

Findings 3 and 5 came only from the third reviewer, and neither Claude Code reviewer had listed them in any of the three runs. One run each is too little to say that a reviewer from another vendor finds more in general, but it is what this repository showed. Run 3 also moved items to `Unverified` that the others had put in the list: whether the default `GITHUB_TOKEN` is writable, the `npm-publish` environment's reviewers and whether tags are limited to `main` all live in repository settings, which the files do not show.

**The grade of every finding is `claimed` with its quote located, and no more.** Each quoted line was found at its cited place with a command (`release.yml:39` is `run: npm install -g npm@^11.15.0`, line 100 is the `NODE_AUTH_TOKEN` line, `security-audit.mjs:20` and `:136` are the two quoted lines, `mock-api.js:159` is the `Object.assign` line and `ci.yml:120` is the `npm install --no-save` line). One behaviour was reproduced separately, with plain Node and none of the repository's code: `Object.assign` of a parsed JSON object with a `__proto__` key does replace the prototype of the target, and `Object.prototype` itself is not changed. The mock server was not run, so finding 5 is not reproduced as an attack. The reasoning that goes with each quote (that a retagged action could use the publishing token, for example) is the agents' own.

**What happened with Antigravity.** Its first reply of the debate is stored in the transcript as a stream of raw events with an empty response, labelled `PROPOSAL` and not `CRITIQUE`: it read seven files, was refused permission to read `.npmrc`, and finished without writing its findings. From the second round it replied in text and took part fully. The transcript shows what the tool did, so nothing was changed or worked around. The Antigravity calls also report no cost, and Indaba shows that as unknown, not as zero.

What these runs do **not** show:

- **Recall is unmeasured.** No repository with planted flaws was audited, so nothing here says how many real flaws the agents miss.
- **Variance is bounded by nothing.** Two runs of the same workflow differed, and a third run with another reviewer differed again.
- **Some files were not read.** Run 1 listed `scripts/build-demo.mjs`, `.npmrc` and the dev server's path handling as not examined, and the Antigravity agent was refused `.npmrc`.
- **The deterministic steps were not run.** There was no secret scan, dependency audit or static analysis, so the findings are about CI, release and a few scripts, which is where an agent reading files is useful, and say nothing about vulnerable dependencies.
- **The transcripts hold the repository's code.** They are in `.indaba/artifacts/` of the clone and are not published.

## The network infrastructure

Indaba can help with the review of what you can export and read: firewall rules, the infrastructure-as-code files, cloud configuration exports and an inventory of hosts. The same debate shape fits: put the exports in a folder, run the workflow against it with a goal that names the file types, and keep the quoting rule, so that each finding points at a line of an export. This page did not run that review, so nothing about it is proven here.

Anything beyond reading belongs to people. A scan or probe of a live host needs written authorisation from someone with authority over the assets, provider consent for cloud and third-party hosts, a list of the hosts allowed, a rate limit, a contact who can stop it and a log of what was touched. Exploitation, guessing credentials and denial of service are out. If your organisation does authorise a scan, run its tool as a shell step whose command line you wrote, never one that an agent composed.

## What this audit cannot see

The debate listed these, and each report should state which of them applied:

- **Live state.** The audit reads a snapshot. It cannot show drift from the exported configuration, a host nobody listed, runtime configuration, traffic, or people and process.
- **A transcript is a copy of what the agents read.** It holds quoted code, and sometimes a secret that the masking missed, so restrict who can read the transcripts and keep references, not excerpts, in the summary you share.
- **Anything outside one repository.** Organisation settings, branch protection, the environment rules a workflow relies on, shared libraries and CI secrets held outside the repository are missed unless a step covers them, or the report says that they were not covered.
- **Coverage gaps.** A failed run, an unsupported language or a file too large for an agent's context leaves a hole. List the failed, skipped and incomplete runs beside the findings.
- **A clean result.** "No findings" means that these agents found none in what they read. It does not mean the repository is secure.
- **The totals.** Lead each report with the worst finding of each repository, because an average hides the one critical repository, and a long list of located findings can measure what the tools cover more than how safe the code is.
- **Cost.** It is known only after a run, and Indaba has no spending ceiling, so start with the small batch.

## Reproduce it

1. Read [Spending less: experiments](cost-experiments.md#how-to-run-an-experiment) and decide which agent and model you can afford.
2. Run the workflow on one repository you own, as above, and check each quoted line yourself.
3. Add shell steps for the scanners your organisation already uses, in front of the agents.
4. Audit a seeded repository, to learn how many planted flaws the agents find.
5. Start the script with `--limit 3`, read the cost in `summary.md` and the transcripts, and only then raise the limit.
