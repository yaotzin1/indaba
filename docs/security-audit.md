# Auditing many repositories and an infrastructure for security weaknesses

This page shows how to use Indaba to audit an organisation that has many repositories (the example has 100) and a network infrastructure, using agents that only read. It describes a method that two agents debated, a workflow that audits one repository, a script that starts that workflow for each repository, and a run on a real open source repository, with its cost and its limits. Like [Spending less: experiments](cost-experiments.md), it describes something to try on your own setup. It is an aid to a human audit and it does not certify anything, because an agent can miss a flaw and can report one that is not there.

Three cautions come first.

- **Audit only what you are authorised to audit.** Reading the source code of your own organisation's repositories needs the same permission as any other use of that code. Anything that touches a network (a scan, a probe, a login attempt) needs written authorisation from someone with authority over the assets, and that is not something a workflow can grant. Indaba does not scan anything on its own, and this page does not tell you how to scan.
- **The code goes to the agent you choose.** A run sends the files an agent reads to that agent's provider. Do not run it on a repository whose code may not leave your machine, unless the agent is one you already trust with it (or a local model).
- **A report that finds little does not show that a repository is secure.** The last section lists what this method cannot see.

## How the method was made: two agents debated it

The method below was not written by one agent. On 2026-12-15 a debate workflow gave two Claude Code agents (role names `security_architect` and `skeptic`, model `sonnet`, both at permission level `read`) this question: design a method to audit 100 repositories and a network infrastructure with Indaba, given what Indaba can and cannot do. The goal told them that a workflow runs against one project directory with no loop over repositories, that there is no spending ceiling, and that a run's cost is known only after it ran.

The debate reached agreement after 2 rounds and 4 agent calls. The runner reported a cost of 0.0578, 0.0663, 0.0623 and 0.0642 USD for those calls, which is 0.2506 USD in total. The skeptic changed the architect's first answer in ways that are worth knowing, because each one is a mistake a single agent made:

- **"Verified" was too weak a word.** A command that checks that a quoted line exists proves that the text exists. It does not prove that the flaw can be exploited. The method therefore grades each finding (see the table below) and never uses a bare "verified".
- **A re-check command that an agent wrote is an attack path.** A repository's own text can steer an agent, so a re-check must use a fixed template whose arguments are validated paths inside the repository, with no leading dash and no shell characters.
- **A cap on a run does not cap money.** The architect proposed a per-run spending cap, and the skeptic and then the architect dropped it: Indaba has no spending ceiling, so a timeout bounds time and scope only, and a run that the timeout stopped has an unknown cost and is recorded as incomplete.
- **Recall was never measured.** The first answer measured false positives only. The method now includes a seeded repository with planted flaws, and the report must say "found X of Y planted flaws" without implying anything about flaws of other kinds.
- **Severity must not be the agent's opinion.** A fixed rule table sets it, and a departure from the table is logged with its reason.
- **Whatever lives outside a single repository is missed.** Organisation settings, branch protection, shared libraries and CI secrets stored outside the repository need a step of their own, or the report must say they were not covered.

## The method

For each repository, in this order, so that a run cut short still gives something useful:

1. Take an inventory: the languages, the CI files, the dependencies and the entry points.
2. Look for secrets, including the git history.
3. Check the dependencies for known vulnerabilities.
4. Review the CI and release configuration: workflow permissions, unpinned actions and publishing steps.
5. Review the infrastructure-as-code and container files.
6. Have agents review authentication, input handling and trust boundaries, ordered by what the earlier steps found.

Steps 1 to 5 are mostly commands that give the same answer every time, and they are best run as [shell steps](workflow-format.md#shell-steps) with the scanners your organisation already uses (the tool differs by ecosystem, so Indaba does not choose one). Step 6 needs judgement, so it is where the agents work. The example workflow below contains only step 6, because it needs no installed scanner, and its goal also points the agents at the CI and release files; add shell steps for the rest. The reasoning for putting deterministic work first is in [Code-driven execution and MCP](code-driven-execution.md): a command costs no tokens and answers the same way every time.

A finding is **graded**, and a report shows the grade of each one:

| Grade | What it means |
| :--- | :--- |
| `located` | The file and the quoted lines exist, and a command (not an agent) checked that the quote is in the file |
| `reproduced` | A test or a command failed or passed as the finding predicted, run in a copy with no network and no real credentials |
| `sandbox-exploited` | The weakness was exploited in a disposable copy, never against production |
| `unverified` | An agent suspects it and cannot quote it. It is listed separately and never dropped silently |

Agreement between agents is not a grade. A secret is reported as "found, unvalidated" and rotation is recommended, because testing whether a found credential still works is using it.

## The workflow for one repository

[`examples/security-audit.workflow.ai.yml`](../examples/security-audit.workflow.ai.yml) is a [review debate](workflow-format.md#pattern-a-review-debate) between an `attacker` and a `defender`. The two roles name the two sides of the work: the attacker looks for what could be abused, and the defender checks that each finding is real and looks for what is missing. Both run with `permissions: { level: "read" }`.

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

The repository is [`yaotzin1/apsw-gridwright`](https://github.com/yaotzin1/apsw-gridwright), an open source data grid for TypeScript (858 tracked files at the commit audited, `ad74a6a`). It is the maintainer's own, so no authorisation question arose. The run used a build of Indaba's `main` after `0.6.0-alpha.0`, the `claude-code` runner and the model `sonnet` for both roles.

The debate reached agreement after 4 rounds and 8 agent calls. The runner reported 0.1552, 0.0924, 0.0959, 0.0857, 0.0890, 0.0732, 0.0946 and 0.0794 USD, which is 0.7654 USD in total. Those are the figures the runner reported for that one run. If each of 100 repositories cost as much, the audit would cost about 77 USD, but that is an extrapolation from one repository that happens to have a sizeable CI configuration: other repositories will cost more or less, and the only way to learn the cost of yours is the first small batch.

The agents settled on three findings:

| # | Severity | Where | What the agents said |
| :--- | :--- | :--- | :--- |
| 1 | Medium | `.github/workflows/release.yml:39` | `npm install -g npm@^11.15.0` uses a floating range in the job that holds `id-token: write` and `environment: npm-publish`, so a bad npm 11.x release would run with the publishing token. The reason for npm 11 is documented, so the weakness is the range |
| 2 | Low | `.github/workflows/release.yml:41` | `npm ci` runs install scripts in that job, while `pages.yml:35` uses `npm ci --ignore-scripts`. The release job also runs `npm run verify`, so `--ignore-scripts` only narrows the exposure and the change would need testing |
| 3 | Low | `.github/workflows/release.yml:28` | Actions are pinned by a mutable tag (`actions/checkout@v4`, `actions/setup-node@v4`) in a job that holds `id-token: write`. The workflow-level `id-token: write` at line 20 is a related least-privilege note |

The debate also removed findings, which is the point of having two agents. The attacker first listed six. The defender showed that the `NPM_TOKEN` fallback is documented as conditional and that a compatibility install in `ci.yml` runs in a job with no publishing credentials, and both agents agreed that a missing branch check on tag pushes cannot be quoted as a weakness, because it depends on the environment's protection rules, which are not in the repository. That one stayed in the `Unverified` list. The attacker also checked the CSV and Excel exporters for formula and markup injection and found them guarded, so those were reported as "checked, no finding".

**The grade of all three findings is `located`, and no more.** After the run, each quoted line was checked against the clone with a command, and every one was there: `release.yml:39` is `run: npm install -g npm@^11.15.0`, line 41 is `- run: npm ci`, lines 28 and 29 are the two `@v4` actions, line 20 is `id-token: write`, line 26 is `environment: npm-publish`, and `pages.yml:35` is `- run: npm ci --ignore-scripts`. No finding was reproduced or exploited, and the judgements that go with the quotes (that a retagged action could use the token, for example) are the agents' own.

What this run does **not** show:

- **Recall is unmeasured.** No repository with planted flaws was audited, so nothing here says how many real flaws the agents miss.
- **Variance is unmeasured.** The audit was run once. Running the same repository twice would show how much the agents' answers differ.
- **Part of the repository was not read.** The agents listed `scripts/build-demo.mjs`, `.npmrc` and the dev server's path handling as not examined.
- **The deterministic steps were not run.** There was no secret scan, dependency audit or static analysis, so the three findings are about CI and release configuration, which is where an agent reading files is useful, and say nothing about vulnerable dependencies.

## The network infrastructure

Indaba can help with the review of what you can export and read: firewall rules, the infrastructure-as-code files, cloud configuration exports and an inventory of hosts. The same debate shape fits: put the exports in a folder, run the workflow against it with a goal that names the file types, and keep the quoting rule, so that each finding points at a line of an export. This page did not run that review, so nothing about it is proven here.

Anything beyond reading belongs to people. A scan or probe of a live host needs written authorisation from someone with authority over the assets, provider consent for cloud and third-party hosts, a list of the hosts allowed, a rate limit, a contact who can stop it and a log of what was touched. Exploitation, guessing credentials and denial of service are out. If your organisation does authorise a scan, run its tool as a shell step whose command line you wrote, never one that an agent composed.

## What this audit cannot see

The debate listed these, and each report should state which of them applied:

- **Live state.** The audit reads a snapshot. It cannot show drift from the exported configuration, a host nobody listed, runtime configuration, traffic, or people and process.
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
