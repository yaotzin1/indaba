# The work graph

The work graph shows which features changed which files. Indaba builds it from the git history of a folder, so it also
covers the work that was done before you started using Indaba.

![The work graph of the Indaba repository: the project in the middle, features around it, an arc on the outside for the files of each feature, and the side pane with its View tab](assets/work-graph-overview.png)

## Open it

```bash
cd your-project
indaba graph --open
```

The command starts the web view on the Graph screen. It needs the package `@indaba/server`, and it serves until you
press Ctrl+C. The **Graph** link in the header of [`indaba ui`](web-view.md) opens the same screen.

The folder has to be a git repository. A repository cloned without its file contents (a partial clone) is refused,
because reading it could download from its remote.

## Read the picture

The header is one row. It holds the title **Graph**, three counts for the period you chose (commits, files and
packages), the search box and **Show as list**. Point at a count to read what it counts. A package is taken from the
folders of a feature's files: `packages/core/...` belongs to `core`, any other file belongs to its first folder, and a
feature takes the package that holds most of its files.

- The project sits in the middle.
- The features sit on the inner ring, ordered clockwise by the date of their first change, where a larger node indicates that the feature changed more files.
- The outer ring is one arc per feature, as long as the number of files that the feature changed. Single files are not drawn until you select a feature, zoom in to 160 percent or more, or open or focus a node. **Show as list** always has every file.
- Every name reads from left to right, whatever its place on the circle.
- Dashed curves join features that often change together. They are drawn for the circle that you point at, focus with the keyboard or select. Tick **Show all dashed lines** in the **View** tab of the side pane to see every one.
- A dashed node with a `?` represents a feature that Indaba guessed — for example from a folder under `specs/`, a project folder or the scope of a commit message — whereas a solid node was recorded in the commit itself with an `Indaba-Feature:` trailer.
- Groups hold what does not fit in the drawing budget: smaller features, files that many features changed, and commits that no rule could assign (`unsorted`). A group has a muted fill and a dashed border, and its count is in its name. A mode of colouring never colours a group.
- Selecting a node washes its wedge, lights the line to the project and steps the other nodes back to 45 percent, so that they stay readable and selectable.
- The **View** tab says how the commits are grouped. With `Auto` it reads, for example, `Auto grouping: 6 packages, such as core and engine, hold 212 of 240 files, not counting docs, tests and tooling folders. Other rules also apply.` When `Auto` found no clear set of folders, the sentence says why.

### Colour the picture

**Color by** in the **View** tab has three modes, and the browser remembers your choice.

| Mode | What the colour means |
| :--- | :--- |
| **Package** | The package of the feature, in one of eight colours. This is the default |
| **Activity / Hotspots** | The feature's commits in the period against the most active feature, in five steps from pale to deep |
| **Recorded vs Guessed** | One colour for a feature recorded in a commit, another for a guess |

A guessed feature keeps its dashed outline in every mode, so no meaning rests on colour alone. When every feature is
equally active they share one step, and a feature without a commit in the period takes the lowest step.

### The legend and the controls

The legend is one line at the bottom left. Its **?** button opens the keyboard keys, and Escape closes them and puts the
focus back on the button. The bar at the bottom right shows the zoom in percent and has the buttons to zoom in and out,
turn left and right, and **Show the whole graph**.

## Explore it

Select a node to read its commits, files and dates. Selecting a feature draws its files. **Open** spreads the files of
one feature around it, and **Focus on this** shows one node with its neighbours.

![One feature selected: its wedge is washed, its files are drawn, dashed curves lead to the features it changes with, and its details are in the Inspect section of the pane](assets/work-graph-feature.png)

Scroll or use `+` and `-` to zoom, drag the picture to move it, and press `0` to reset it. To bring another part of the wheel
into view without moving the picture, turn it with `[` and `]`, with Shift and the scroll wheel, or with the two turn
buttons. A search also turns the wheel towards what it found. The arrow keys move between
nodes and Enter selects one. The search box finds a feature or a file by name, and **Show as list** gives the same
content as tables.

![The work graph in the light theme, with the one-row header, the legend and the zoom bar](assets/work-graph-light.png)

## The side pane

One pane beside the graph, called **Organise graph**, has two tabs. **View** holds the period, **Color by**, **Group
features by** and **Show all dashed lines**, and **Rules** holds your own rules. The tabs work with the arrow keys, and
a tab that is longer than the window scrolls inside itself while the header stays. The pane is open when you arrive.
**Move to left** and **Move to right** change its side, and the browser remembers the side. **Hide panel** gives the
graph the whole width, and **Show panel** brings the pane back.

A circle that you click is described in the same pane, in the **Inspect** section below the tabs. It names the feature,
says whether it is recorded or guessed, and gives its commits and files, **Focus on this**, the list of changed files
(50 at first, and **Show more** adds the next 50) and **Often changed with**. **Close details** returns to the tab.

## Show one period

Under **Time period**, pick **All** (all time), **7d**, **30d**, **90d**, **1y**, or **Date range**, which opens the two dates. The
picture, the list and the counts then show only the changes of those days, counted in UTC with both ends included. The
**View** tab says which period you see. The grouping stays the one of the whole history, so a period does not
move changes between features. When a period holds no change, **Show all time** takes you back.

## Choose how to group

In the **View** tab, under **Group features by**, pick one of five ways. A way that your project cannot use, such as **Specs** without a `specs/` folder, says so under its name. Each way has a line under it that names
examples from your own project. The picture changes as soon as Indaba has saved your choice.

| Choice | What a feature is |
| :--- | :--- |
| **Auto (recommended)** | What each commit says and where its files are. This is the default |
| **Specs** | One folder under `specs/` |
| **Folders** | One main folder of the project |
| **Packages** | One folder that has a package file, such as `package.json` |
| **Releases** | One git tag, holding the commits since the tag before it. Commits after the newest tag are `unreleased` |

The box **Count a change that touches several features in each of them** changes what happens to such a commit.
Without it, the commit counts in one feature, the one that holds most of its files. With it, the commit counts in every
feature it touches, and each feature gets only its own files. A commit that names its feature, or that you gave to a
feature yourself, still counts in that one only.

## Sort by hand

Open the **Rules** tab of the pane when Indaba's guess is not what you mean. You do not have to write a file or a
pattern. It takes three steps.

1. **Tick what belongs together.** **Unsorted** lists the folders, files and single changes that belong to no feature,
   and **All folders** lists every folder with the feature it is in now. **Filter list** narrows the rows.
2. **Check what is selected.** Everything you ticked stays listed here, whatever the filter shows. **Remove** unticks
   one item and **Clear all** unticks them all. What you ticked stays while you look at the **View** tab, and hiding the pane clears it.
3. **Name the feature.** Type a name or pick an existing one, and press **Save rule**. A rule for a file or a folder
   also applies to later commits, whereas a rule for a single change applies to that change only. The name box,
   a sentence saying what to do next and **Save rule** are always at the bottom of the pane, below the list, which
   scrolls above them.

After a save, the feature is drawn on the inner ring, ringed and marked **Updated**, and a sentence says how many
files moved into it and from how many changes. A feature that you made is always drawn, even when it holds no commit in the period you see.

A folder or file rule moves only the files that match it, and the other files of a commit stay where they were, so
one commit can then count in two features. The whole commit follows the rule when more than half of its files match,
unless you count a commit in each feature it touches. A rule moves nothing when a commit's trailer or your choice for
that commit already decided it, and the sentence then says so. Under `Auto`, folder and file rules also leave merge commits
of a named branch where they are.

**Undo.** Every rule is listed under **Saved rules**. Press **Undo** next to it to take it back.

When two choices meet, a choice for a commit wins over one for a file, and a choice for a file wins over one for its
folder. These choices do not apply while you group by **Releases**.

A few limits apply. You can keep up to 500 rules, and the list shows the 200 newest unsorted commits. A choice names a
path as it was when the commit was made, so it does not follow a file that you rename later.

**Where it is saved.** Indaba saves the grouping and your choices in `.indaba/graph/settings.json` inside the project,
on your computer only, and [`indaba graph`](cli.md#graph) uses them too. If that file is damaged, or was added to git,
Indaba uses `Auto` and says so. If the file cannot be written, your choice applies until you stop the server.

## How `Auto` identifies features

With `Auto`, a commit that you gave to a feature yourself goes there. Otherwise rule 1 below decides. If it does not
apply, your choices for files and folders take their files, and the first of rules 2 to 7 that applies places the rest:

1. **The `Indaba-Feature:` trailer** in the commit message records the feature directly and draws it as a solid node.
2. **A `specs/<name>/` folder** assigns the commit to `<name>` when the commit changes files under that one specification folder (folder names starting with `_` are ignored).
3. **A project folder** (`project folder` in the web view, `layout` in the terminal) assigns the commit when `Auto` found a clear set of modules in the repository and one module holds strictly more than half of the commit's files that lie in modules.
4. **A merged branch** assigns the commits brought in by a merge commit (`Merge pull request #… from owner/<branch>` or `Merge branch '<branch>'`), where an inner merge wins over an outer one and non-feature branch names fall through. Indaba first removes `refs/heads/`, `refs/remotes/` and a remote name such as `origin/`, so `origin/develop` is read as `develop`.
5. **A ticket identifier** in the commit subject (`ABC-123` or `#123`) groups commits by that ticket, while ignoring a trailing `(#123)` pull request number added by a squash merge.
6. **A conventional commit scope** (`feat(billing): …`) assigns the commit to its scope, unless the scope names housekeeping, a branch or a release.
7. **`unsorted`** collects every commit that none of the rules above could name.

The `Indaba-Feature:` trailer, your own choices and release tags count as recorded; rules 2 through 6 are guesses and show which rule matched. When different rules produce the same feature name, Indaba combines their commits into a single feature.

To detect project folders, `Auto` inspects the live files at `HEAD` (ignoring hidden paths, documentation, specs, tests, examples, fixtures, scripts, build outputs and dependency folders) and tries four folder tiers in order:

1. **Packages** (`packages`): Indaba selects every folder below the root that directly contains a package or project manifest (`package.json`, `composer.json`, `go.mod`, `Cargo.toml`, `pyproject.toml`, `pom.xml`, `build.gradle`, `build.gradle.kts` or `*.csproj`).
2. **Module folders** (`containers`): Indaba selects the child folders of container directories such as `packages/`, `apps/`, `modules/`, `services/`, `libs/`, `plugins/`, `components/`, `features/`, `domains/`, `bundles/`, `crates/` or `addons/` whose own path has at most four segments, except `services` and `components` anywhere below `src/`, `app/` or `lib/`.
3. **Source folders** (`source-folders`): Indaba selects the child folders of top-level `src/`, `app/` and `lib/` directories, descending automatically while such a root contains only a single subfolder and no file.
4. **Top-level folders** (`top-folders`): Indaba selects the folders directly under the repository root.

In the `source-folders` and `top-folders` tiers, Indaba skips folder names that usually organize code by role rather than by product area (such as `controllers`, `models`, `views`, `utils`, `common`, `shared`, `core`, `config`, `services`, `components`, `hooks`, `pages` and `styles`). A candidate folder needs at least 3 considered files to count as a module, and a smaller one gives its files to the enclosing module. The first tier wins that has at least 2 modules (3 for top-level folders) holding at least half of the considered files. The last two tiers are also rejected when one module holds more than four fifths of the considered files.

## Work with git so the graph is right

You can get a clean, accurate work graph without configuring Indaba by following five habits in git.

### Use the `Indaba-Feature:` trailer for certainty

Add an `Indaba-Feature:` trailer at the end of a commit message, after a blank line, whenever you want Indaba to record the feature without guessing:

```text
feat: add the CSV export button

Indaba-Feature: report-export
```

The trailer overrides every other rule, so it is the right tool when one commit touches several packages, updates shared configuration, or carries a housekeeping scope such as `chore` or `docs` on behalf of a specific feature. Use the exact same feature name across related commits so that Indaba gathers them into one solid node.

### Keep one folder per feature under `specs/`

When you practice spec-driven development, place each feature's specification in `specs/<name>/` (folders starting with `_`, such as `specs/_template/`, do not count). Any commit that changes files in `specs/report-export/` and in no other `specs/` folder is assigned to `report-export`, even when that commit also edits code across multiple modules. If a commit touches two different `specs/<name>/` folders at once, Indaba skips this rule, so you should split the commit by feature or add an `Indaba-Feature:` trailer.

### Name branches after features

When you merge work with a merge commit (`git merge --no-ff` or a standard GitHub merge commit), Indaba reads the branch name from the merge subject. Give the branch a name that identifies the feature (for example `report-export` or `feat/report-export`) rather than a generic branch name.

Indaba automatically skips branch names that describe an integration line, a release or routine maintenance — including `main`, `master`, `develop`, `dev`, `trunk`, `next`, `staging`, `prod`, `docs`, `ci`, `deps`, `chore`, `test`, version tags such as `v1.2` or `2.0.x`, prefixes such as `release/`, `hotfix/`, `version/`, `dependabot/` or `renovate/`, and fallback `merge <id>` subjects — so those commits fall through to tickets, scopes or `unsorted` instead of creating a bogus `main` or `release` feature. Squash merges do not record a second parent in git history and their trailing `(#123)` pull request number is ignored, so repositories that squash-merge pull requests should identify features through `Indaba-Feature:` trailers, `specs/<name>/` folders, project folders, ticket ids in the subject or conventional commit scopes.

### Put the feature in the commit scope

In conventional commits (`feat(report-export): add the CSV button`), write the feature or module name inside the parentheses rather than the kind of work. Indaba ignores scopes that describe a kind of change, a branch or a release — including `release`, `releases`, `docs`, `doc`, `ci`, `cd`, `deps`, `deps-dev`, `dependencies`, `build`, `chore`, `test`, `tests`, `lint`, `style`, `config`, `main`, `master`, version numbers such as `v1.4.5`, and prefixes such as `release/` or `dependabot/` — and lets those commits fall through to `unsorted`. By contrast, names coming from `Indaba-Feature:`, `specs/<name>/` or a detected project folder are always accepted as written.

### Keep one feature per commit

Keep each commit focused on a single feature. Unless you choose to count it in each, a commit belongs to one feature in the graph, and commits that change at most 50 files also link their files together as files that change with one another.

When a commit has no trailer and touches no single `specs/<name>/` folder, the project-folder rule assigns the commit only if one detected module holds strictly more than half of the commit's files that lie in modules (test files inside a module vote for that module too). An even split between two modules has no majority and falls through to later rules, whereas an uneven commit that touches three files in `billing` and one file in `auth` assigns all four files to `billing`. Splitting unrelated edits into separate commits — or adding `Indaba-Feature:` when a single feature genuinely spans modules — keeps file ownership and co-change links honest.

## The same answers in a terminal

[`indaba graph`](cli.md#graph) prints the same grouping sentence, the features, the history of one file or the files of one feature, and it can print the full model as JSON.

## Limits

- The picture draws the largest features and a few files of each, whereas **Show as list** and [`indaba graph`](cli.md#graph) list all of them.
- A very long history is read newest first up to 20,000 commits (or a byte limit on git's output), and the screen states where it stopped.
- A commit that changes more than 50 files is still counted in its feature, although Indaba adds no "changes with" links from it so that a wide formatting commit does not connect every file to every other file.
- Unless you count it in each, a commit that spans two or more modules lists all of its changed files under the one feature that won the commit.
- A monolith whose directories group code by kind of file rather than by product area (such as `app/Http` and `app/Models`) has no clear module folders, so commits without trailers, specs, feature merges, tickets or feature scopes remain `unsorted`.
- The skipped non-feature folder names (such as `services`, `components`, `jobs`, `events` or `pages`) apply in `src/`, `app/`, `lib/` and top-level folders, where they can hide a real product area that shares one of those names.
- Sample or playground directories that are not on the ignored list, such as `demo/` or `sandbox/`, can become modules when they hold at least 3 considered files.
- A very small package with at least 3 considered files can fill the second module slot that lets a folder tier qualify.
- Project folders are detected from the files that exist at `HEAD`, so older commits in a module that was later deleted or renamed fall through to the later rules.
- A top-level folder named `unsorted` collides with the reserved `unsorted` bucket because its full relative path is the same word.
- Indaba keeps the raw history it read in `.indaba/graph/` inside the repository and sends nothing anywhere.
