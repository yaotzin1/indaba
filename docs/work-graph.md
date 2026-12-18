# The work graph

The work graph shows which features changed which files. Indaba builds it from the git history of a folder, so it also
covers the work that was done before you started using Indaba.

![The work graph of the Indaba repository: the project in the middle, features around it and files on the outside](assets/work-graph-overview.png)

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

- The project is in the middle.
- The features are on the inner ring, ordered clockwise by the date of their first change. A larger node changed more
  files.
- The files are on the outside, each under the feature that changed it most often. A dashed line shows that another
  feature changed the same file.
- A dashed node with a `?` is a feature that Indaba guessed, for example from the folder of a spec or the scope of a
  commit message. A solid node was recorded in the commit itself.
- Groups hold what does not fit: smaller features, files that many features changed, and commits that no rule could
  assign (`unsorted`).

## Explore it

Select a node to read its commits, files and dates. **Open** spreads the files of one feature around it, and **Focus on
this** shows one node with its neighbours.

![One feature opened, with its files spread around it and its details in a side panel](assets/work-graph-feature.png)

Scroll or use `+` and `-` to zoom, drag the picture to move it, and press `0` to reset it. The arrow keys move between
nodes and Enter selects one. The search box finds a feature or a file by name, and **Show as list** gives the same
content as tables.

![The work graph in the light theme](assets/work-graph-light.png)

## Make the features exact

Add an `Indaba-Feature:` trailer to a commit message, and Indaba records the feature without guessing:

```text
feat: add the export button

Indaba-Feature: report-export
```

Without the trailer, Indaba tries the folder under `specs/`, the merge commit, a ticket number and the scope of the
message, in that order.

## The same answers in a terminal

[`indaba graph`](cli.md#graph) prints the features, the history of one file or the files of one feature, and it can
print JSON.

## Limits

- The picture draws the largest features and a few files of each; the list and the terminal have all of them.
- A very long history is read up to a limit, and the screen says where it stopped.
- Indaba keeps the history it read in `.indaba/graph/` of the folder. Nothing is sent anywhere.
