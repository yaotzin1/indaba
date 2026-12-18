# UX Specification: Graph side pane (`work-graph-feature-rules`, slice 3b)

This document specifies the single side pane of the Graph screen for a person who is not a developer,
covering acceptance criteria AC-14 through AC-18 of `spec.md`.

## 1. Layout of the one side pane

Above `.work-layout`, a summary strip always states both the active period and the active grouping in plain
words, followed by `.work-toolbar` (`Show panel` when the pane is hidden, `Find a feature or a file`,
`Back to the overview` when focused, and `Show as list` / `Show as picture`). Below that toolbar,
`.work-layout` places the main view (`minmax(0, 1fr)`, holding either the radial picture or `WorkList`)
beside **one** `<aside>` side pane (`clamp(340px, 26vw, 440px)`).

- **Placement and hiding (AC-14):** The pane opens by default on the right in both picture and list views.
  On screens wider than `1000px` it stays sticky (`max-height: calc(100vh - 120px); overflow-y: auto`) so
  that scrolling the pane never pushes the graph off screen, whereas on narrower screens it stacks above the
  graph. `Move to left` and `Move to right` swap the column order and save `'left' | 'right'` in
  `localStorage` (`indaba.graph.paneSide`). `Hide panel` collapses `.work-layout` to one column until the
  person presses `Show panel`.
- **Inspecting a graph circle without a second sidebar:** The permanent empty `Details` column disappears.
  Clicking a circle on the graph renders an `Inspected on graph` card inside this same pane with
  `Close details` (alongside `Open` / `Close` and `Focus on this` where applicable). If the pane is hidden
  when a circle is clicked, only that card appears in the side slot with `Close details` and `Show panel`.
- **Top-to-bottom order inside `<aside>`:**
  1. **Pane bar:** The header shows the title `Organise graph`, the side switch (`Move to left` or
     `Move to right`), and `Hide panel`.
  2. **Effect banner:** A `role="status"` notice announces the result of the latest rule or grouping change
     and offers `Dismiss`.
  3. **Inspected on graph:** This card appears only while a graph circle is active, and inspecting `Unsorted`
     adds `Pick unsorted items` to jump straight to Step 1 below.
  4. **Period section (`Time period`):** This block stays open at the top because it holds six compact choices
     (plus two date inputs when `Between two dates` is chosen).
  5. **Grouping section (`How features are grouped`):** A `<details open>` block holds the five grouping
     choices and the shared-change checkbox.
  6. **Own-rules section (`Your own rules`):** A `<details open>` block holds one three-step form
     (`1. Tick what belongs together`, `2. Selected ({n})`, `3. Name the feature`) and `Saved rules ({n})`.

### Changes of 2026-12-18 (AC-19 to AC-23), which replace the text above and below where they differ

- The pane ends at the bottom of the window. Its body scrolls, and none of its lists scrolls on its own.
- `3. Name the feature` (the input, the next-step sentence and `Save rule`) has a place of a fixed height below the
  body, whether or not something is ticked. With nothing ticked it shows the idle help. The sentence then reads
  `{n} selected. Next: type a name under Feature name, then press Save rule.`, and once the name is valid
  `Next: press Save rule.` followed by the preview sentence.
- The effect banner stays at the top of the screen while the pane is scrolled.
- Dashed lines show for the hovered, focused or selected circle, and `Show all dashed lines` shows them all.

## 2. Period control (AC-18)

`Time period` presents a single-choice radio pill group in this order: `All time` (default), `Last 7 days`,
`Last 30 days`, `Last 90 days`, `Last year`, and `Between two dates`.

- Relative choices count backwards from today across inclusive calendar days and display concrete
  `YYYY-MM-DD` bounds in the summary strip above the graph. Choosing `Between two dates` reveals two
  `<input type="date">` fields (`From date` and `To date`, both inclusive, seeded with the last 30 days or
  the project's newest range). If `From date` falls after `To date`, an inline alert appears while the
  previous valid graph remains drawn.
- Changing the period updates the radial picture, `WorkList`, feature/file/commit counts, node details, and
  the unsorted lists in `Your own rules`, while reusing whole-history folder detection from
  `workGraphBetween`. When a project has commits although the chosen period holds none, the pane remains open
  and the main stage offers `Show all time`.

## 3. Selection and unselection (AC-15, AC-16)

`Your own rules` replaces the two earlier forms with one selection state, one visible tray, and one save
action so that a person never wonders which list or button to use.

- **How to select (Step 1):** A segmented switch selects `Unsorted ({n})` (the default whenever unsorted
  items exist; otherwise `All folders ({n})`) or `All folders ({n})`. `Filter list` narrows the visible rows
  and offers `Clear filter` when non-empty. `Unsorted` groups full-row `<label>` checkboxes under
  `Unsorted folders ({n})`, `Unsorted files ({n})`, and `Unsorted changes ({n})` (formatted
  `{YYYY-MM-DD} — {subject} ({7-char id})`). `All folders` lists every project folder with its current
  feature muted beside it. Clicking anywhere on a row ticks or unticks its checkbox.
- **Always-visible selection and unselection (Step 2):** Directly below the scrollable list
  (`max-height: 15rem`) sits a fixed box titled `2. Selected ({n})` that `Filter list` never filters and
  list scrolling never hides. Every ticked item appears there as `{kind}: {label}` with its own `Remove`
  button (`aria-label="Unselect {label}"`), alongside one `Clear all` button in the Step 2 header.
- **Preventing hidden selections:** Filtering Step 1 or switching between `Unsorted` and `All folders` keeps
  every selected item visible in Step 2 with its `Remove` button. Collapsing `Your own rules`, pressing
  `Hide panel`, or choosing `Releases` clears any unapplied selection to `0` immediately so that nothing
  stays selected inside a closed or inactive section. Clicking circles on the graph inspects them without
  altering ticked checkboxes.

## 4. How the effect of a choice is shown (AC-17)

- **Always drawn:** Every feature with at least one hand-made rule (`rules.chosen > 0`) takes priority on the
  inner ring of `layoutWorkGraph` ahead of automatic ranking so that it is always drawn as a solid recorded
  circle (without `?`) rather than folded into `Other features`.
- **Highlighted in place:** Saving a rule exits any narrow `focus` on another node and resets zoom/pan if the
  target feature lies off screen. The target feature circle and its primary links—and its row in
  `Show as list`—receive a `4px` `--brand` highlight ring, `--brand-wash` fill, and an `Updated` text badge
  so that meaning never relies on colour alone. With `prefers-reduced-motion: no-preference`, the ring pulses
  once; the highlight clears when dismissed or when another node or rule is chosen.
- **Plain delta sentence:** The effect banner compares the summary before and after the change and states how
  many commits and files moved (using singular nouns for `1`), or explains why zero moved in the active
  period.

## 5. Every label and help sentence

| Area | Control or state | Exact label | Exact help, status, empty or validation sentence (singular nouns for `1`) |
| :--- | :--- | :--- | :--- |
| Screen strip | Period summary | *(status line)* | `Showing all time: {commits} commits (saved sets of changes) across {files} files.` / `Showing {periodLabel} ({start} to {end}): {commits} commits across {files} files.` |
| Screen strip | Grouping summary | *(status line)* | Displays the active sentence from `messages.work.grouping` in both picture and list views. |
| Pane bar | Pane chrome | `Organise graph` | Buttons: `Move to left` / `Move to right`, `Hide panel`, and in `.work-toolbar` when hidden: `Show panel`. |
| Inspected | Node card | `Inspected on graph` | Buttons: `Open` / `Close`, `Focus on this` / `Back to the overview`, `Close details`, and on `Unsorted`: `Pick unsorted items`. Canvas hint: `Click any circle to read its details, or move with the arrow keys and press Enter.` |
| Period | Section & radios | `Time period` | Help: `Show only changes saved during this time.` Choices: `All time`, `Last 7 days`, `Last 30 days`, `Last 90 days`, `Last year`, `Between two dates`. |
| Period | Custom dates | `From date`, `To date` | Alert: `Choose a start date that is on or before the end date.` Empty stage: `No changes in this period` — `No changes were saved between {start} and {end}. Pick a wider period or show everything.` Button: `Show all time`. |
| Grouping | Section & lead | `How features are grouped` | Help: `Choose how Indaba turns project history into feature circles. Your own rules override every choice except Releases.` |
| Grouping | Radio choices | `Auto`, `Specs`, `Folders`, `Packages`, `Releases` | `Auto`: `Combines change notes and project folders, such as {a} and {b} (recommended).` (`0`: `Uses change notes and folder names; no main folders stood out yet.`) `Specs`: `Makes one feature per folder under specs/, such as {a} and {b}.` (`0`: `This project has no specs/ folders.`) `Folders`: `Makes one feature per main folder, such as {a} and {b}.` (`0`: `This project has no main folders yet.`) `Packages`: `Makes one feature per package folder, such as {a} and {b}.` (`0`: `This project has no package folders.`) `Releases`: `Makes one group per tagged version, such as {a} and {b}.` (`0`: `This project has no tagged versions yet.`) |
| Grouping | Shared checkbox | `Count a change that touches several features in each of them` | Help: `When unticked, each change goes to the single feature that holds most of its files.` |
| Own rules | Section & lead | `Your own rules` | Help: `Put folders, files or single changes into a feature you name. Indaba remembers your rules on this computer.` (`Releases` notice: `Your own rules are paused while grouping by Releases. Switch grouping above to use them.`) |
| Step 1 | Source & filter | `1. Tick what belongs together` | Help: `Tick one or more rows below. Folder and file rules also catch future changes, whereas a single-change rule moves only that one change.` Tabs: `Unsorted ({n})`, `All folders ({n})`. Filter label: `Filter list` (placeholder `Type part of a folder, file or change…`), button `Clear filter`. |
| Step 1 | Group headings | `Unsorted folders ({n})`, `Unsorted files ({n})`, `Unsorted changes ({n})` | Badges: `folder`, `file`, `single change` (and in `All folders`, `currently in {feature}`). Empty unsorted: `Everything in this period already belongs to a feature. Switch to All folders to reorganise folders.` Empty filter: `Nothing matches "{query}".` |
| Step 2 | Selection tray | `2. Selected ({n})` | Empty (`n = 0`): `Nothing is selected yet. Tick at least one folder, file or change in step 1.` Header button (`n > 0`): `Clear all`. Row button: `Remove`. |
| Step 3 | Destination | `3. Name the feature` | Input label: `Feature name` (placeholder `New or existing name, such as Billing`). Chip row label when features exist: `Existing features:`. |
| Step 3 | Button & preview | `Save rule` | Idle help: `Tick items in step 1 and enter a feature name to see what Save rule will do.` Live preview (new): `Save rule will create "{feature}", move matching changes into it, and highlight it on the graph.` Live preview (existing): `Save rule will move matching changes into "{feature}" and highlight it on the graph.` |
| Step 3 | Validation alerts | *(inline `role="alert"`)* | Bad name: `Enter a feature name of 1 to 80 characters other than "unsorted".` Empty selection: `Tick at least one folder, file or change in step 1 first.` Limit: `You reached the limit of 500 saved rules; undo an older rule first.` |
| Saved rules | List & undo | `Saved rules ({n})` | Help: `Undo any rule to return its changes to automatic grouping.` Empty: `You have not saved any rules yet.` Row: `{kind} {target} → {feature}`, button `Undo`. |
| Effects | Status banner | *(top of pane, `Dismiss`)* | Moved: `Updated "{feature}": {f} files (from {c} changes) moved into it.` Zero in period: `Saved rule for "{feature}". Zero commits moved in this period; choose All time to check older changes.` Zero overall: `Saved rule for "{feature}", although zero commits moved because another rule claimed those changes.` Undone: `Undid rule for {target}: {c} commits and {f} files left "{feature}".` Grouping switched: `Now grouping by {mode}: showing {features} features and {unsorted} unsorted commits.` Saving / storage: `Updating the graph…` / `The saved rules file could not be read, so Auto grouping is used.` / `Your change applies now, although it could not be saved to disk.` / `The graph could not be updated. Try again.` |
