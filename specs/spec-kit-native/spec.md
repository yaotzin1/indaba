# Specification: Native Indaba Spec Kit support (`spec-kit-native`)

> **Status**: Draft, stage 1. Nothing is implemented.
> **Semver impact**: minor (provisional; each slice confirms its own).
> **Builds on**: [`spec-ratchet-epic`](../spec-ratchet-epic/spec.md), [`frozen-guard`](../frozen-guard/spec.md),
> [`path-ownership`](../path-ownership/spec.md), [`step-fanout`](../step-fanout/spec.md), the work graph, and the
> `indaba-spec-kit` repository (`SPECIFICATION.md` v0.1).

## 1. The problem

A person who changes an application built without specifications cannot see what a change touches. The kit records
services, wire contracts, invariants and changes in the repository, although Indaba reads none of them.

## 2. Decision that this changes

On 2026-12-24 the maintainer decided that Indaba supports the kit natively. This replaces C-01 and the first non-goal
of `spec-ratchet-epic` ("no Indaba specification DSL"). The kit stays plain files that work without Indaba.

The maintainer also decided that this support is free of charge, and that Indaba generates the skeleton a person fills
in, as GitHub Spec Kit does.

The Indaba Spec Kit is an option. Indaba keeps working with any other specification kit or with none.

## 3. Slices

| Slice | Outcome |
| :--- | :--- |
| SK-G Generate | `indaba spec init` writes the skeleton, and `indaba spec new <track> <id>` writes the files of one change, ready to fill in. |
| SK-1 Read | Indaba reads `.isk/topology.yml`, each `SPEC.md` and each active change, and reports what is invalid. |
| SK-2 Graph | Indaba shows services, contracts, invariants and changes as one graph, and answers "what does this change affect?" |
| SK-3 Enforce | A step gets its write scope, its context and its frozen files from the change and the topology. |
| SK-4 Distributed | A service in another repository is followed through a pinned contract snapshot. |
| SK-0 Adopt | An existing application gets a first topology, ledger and tests (the day after vibe coding). |

## 4. Acceptance criteria

- [ ] AC-01. A repository without `.isk/` behaves as it does today.
- [ ] AC-02. Reading is deterministic, confined to the workspace root and starts no process.
- [ ] AC-03. The graph has an edge for each `provides`, `consumes`, `touches`, `supersedes` and declared dependency.
- [ ] AC-04. For an active change, Indaba lists the affected invariants, services and consumers of each touched contract.
- [ ] AC-05. A vendored contract whose SHA-256 differs from the pinned value fails the check.
- [ ] AC-06. Text from a specification is shown and injected as data, redacted, and never widens a permission.

- [ ] AC-07. `indaba spec init` writes `.isk/topology.yml`, a service `SPEC.md` and `changes/active/` from templates inside
  the package, without a network call or a model call.
- [ ] AC-08. `indaba spec new <bugfix|delta|contract|feature> <id>` writes the files of that track with their headings and
  a short instruction for each.
- [ ] AC-09. Neither command overwrites an existing file. Both say what they wrote and what to fill in next.
- [ ] AC-10. An untouched skeleton fails the check and names each place still to be filled in.

- [ ] AC-11. No command, gate or view requires the kit. A workflow that uses another specification kit runs unchanged.

## 5. Gaps in the kit that must be closed first

- A change has no field for depending on another change or specification (`depends_on`).
- `scripts/check-specs.mjs` does not check `may_import` layer rules.
- It does not check `source_ref` and `sha256` of a vendored contract.

## 6. Open questions

- C-01. Does Indaba check layer imports itself, which needs per-language parsing, or does it run a tool the project names?
- C-02. Which dependencies are declared by a person and which are derived from `touches` and contracts?
- C-03. Is the graph a new view or a mode of the work graph?
- C-04. Answered on 2026-12-24: the support for the kit is free of charge.
- C-05. Do the templates live in the kit repository and get copied into the package, or does Indaba own them?

## Artifacts not written

- `plan.md`: the open questions of section 6 are answered before stage 3.
- `tasks.md`: each slice writes its own tasks at stage 4.
- `data-model.md`: the files are those of the kit specification, and each slice records its own values.
- `research.md`: no runtime dependency is proposed yet.
- `events.md`: no event or span is proposed yet.
