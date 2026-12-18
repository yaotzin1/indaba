# Specification: the work graph index (`work-graph-index`, `WG-1`)

> **Status**: Implemented (2026-12-17); the bound of commits is not yet measured.
> **Stage entry**: 1
> **Semver impact**: minor (a new command and new exports).
> **Epic**: [`work-graph-epic`](../work-graph-epic/spec.md).

---

## 1. The problem

The links between files and features exist only implicitly in git history. Nothing turns them into a model that a
person or a view can query.

## 2. User stories

- **US-01.** As a person with any git repository, I run `indaba graph` and read its features, their files and the files
  that change together.
- **US-02.** As a person about to edit, I run `indaba graph --file <path>` and read which features changed the file and
  which files often change with it.
- **US-03.** As a developer embedding Indaba, I build the same model from a list of commit records.

## 3. Acceptance criteria

- [x] AC-01 Nodes are the project, features, files and commits. Links are `project has feature`, `feature has commit`,
  `commit changed file` (recorded unless the membership is guessed) and `file changes with file` (guessed, with its count).
- [x] AC-02 Each commit belongs to exactly one feature, chosen by the first rule that applies: (1) an `Indaba-Feature:`
  trailer; (2) a `specs/<name>/` directory, when the commit changes files under exactly one (names starting with `_` do
  not count); (3) a project folder (`layout`) detected by `Auto` from the repository's live paths, when one module holds
  strictly more than half of the commit's paths that lie in modules (claimed merge commits skip this rule; see
  [`work-graph-feature-rules`](../work-graph-feature-rules/spec.md)); (4) the branch of a merge commit that brought it
  in, walking first parents, where the innermost merge wins and the group is named from the merged branch name in the
  subject, unless `work-graph-feature-rules` excludes that name (integration lines, releases, housekeeping names and the
  `merge <short-id>` fallback fall through to the next rule); (5) a ticket id in the subject (`ABC-123` or `#123`),
  where a trailing `(#n)` added by a squash merge is ignored; (6) the scope of a conventional commit subject, unless
  `work-graph-feature-rules` excludes that scope; (7) otherwise `unsorted`. Rule 1 is recorded and rules 2 to 6 are
  guesses. The rule is stored with each commit, because one feature can gather commits by different rules.
- [x] AC-03 A renamed file is one node under its newest path, with its earlier paths listed.
- [x] AC-04 A commit that changes more than 50 files adds no `changes with` link (a reformatting commit would link
  everything to everything). The commit is still listed, and the answer says how many were left out of the links.
- [x] AC-05 The same commits give the same model, with ties broken by commit order and then by name.
- [x] AC-06 `--json` prints the model with a version number; `--file`, `--feature`, `--since` and `--until` narrow it.
- [x] AC-07 A directory that is not a git repository exits 2 with one sentence that says so. A repository with no commit
  gives an empty graph and exits 0. A shallow clone is read, and the model says that history is missing. A merge
  commit's files are its difference to the first parent.
- [x] AC-08 The cache holds the raw commit records, not the grouped graph. It is keyed by the head commit, the shallow
  file (found with `git rev-parse --git-path shallow`), the replace refs, the commit bound and the version of the
  extraction and of the grouping rules. It is written atomically. A cache that git tracks is ignored, and a record that
  fails a strict schema discards the whole cache. `.indaba/` and `.indaba/graph/` must be real directories and not
  links, and Indaba creates `.indaba/graph/.gitignore` holding `*` if none exists.
- [x] AC-09 Git is run with an argument array and without a shell, with `--no-ext-diff`, `--no-textconv`,
  `--no-show-signature`, `-c core.fsmonitor=false` and `GIT_NO_LAZY_FETCH=1`, so that a repository's configuration
  starts no program and nothing is fetched. A partial clone is always refused with one sentence.
- [x] AC-10 No e-mail address and no author name is read.
- [x] AC-11 A repository over the bound of commits (C-02) is read newest first up to the bound, and the model says where
  it stopped. Git's output is read as a stream with a byte limit, and reaching it cuts the history at the last whole
  commit and says so.

## 4. Non-goals

- No picture (`WG-2`), no runs, costs or decisions (`WG-4`), no analysis of file contents.
- No renaming, merging or splitting of guessed features by hand in this slice.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| git is not installed or exits non-zero | exit 1 with one fixed sentence; git's error text is shown sanitized |
| the command is cancelled | git is stopped and no partial cache is written |
| the cache is damaged, old or tracked by git | it is ignored and rebuilt |
| `.indaba/graph` is a link or cannot be written | the graph is built without a cache and one warning is printed |
| a path holds control characters | it is shown sanitized and kept exact in JSON |

## 6. Security and data handling

Commit subjects, trailers and paths are untrusted text. They are never run, never built into a command, and are
sanitized before a terminal shows them. A path given to `--file` is resolved against the repository and refused if it
leaves it. The cache holds subjects and paths, and an arbitrary repository need not ignore `.indaba/`, which is why
AC-08 writes a `.gitignore` inside it. A file that came with an archive cannot be authenticated, so the cache is
never treated as a record of anything git does not show.

## 7. Where it lives

`@indaba/core`: the model, the grouping rules and the queries, as pure functions over commit records.
`@indaba/engine`: reading git into commit records, and the cache. `indaba`: the command.

## 8. Clarifications (proposed, not yet confirmed)

| # | Question | Proposed answer |
| :--- | :--- | :--- |
| C-01 | The order of the grouping rules | As in AC-02. |
| C-04 | Which git version honours `GIT_NO_LAZY_FETCH` | To be confirmed in the plan by a test; not yet verified. |
| C-02 | The bound of commits | 20,000, to be confirmed by measurement in the plan. |
| C-03 | The bound of files per commit for `changes with` | 50. |

## Artifacts not written

- `data-model.md`: the shapes are in `api-surface.md`.
- `events.md`: the command runs no workflow and adds no span.
- `research.md`: no dependency is added.
