# Specification: which program a name means

> **Status**: Implemented
> **Stage entry**: 1
> **Semver impact**: major (below 1.0: the next minor)

---

## 1. The problem

A runner names its program (`git`, `claude`, `npx`) and Indaba starts it with the project folder, or a task worktree, as
the working directory. Which file that name meant depended on the operating system, on that folder and on how `PATH` had
been set up, so two runs of one workflow could start different programs. A person who runs Indaba wants the program
installed for them, whatever the folder they work on holds.

## 2. User stories

- **US-01.** As a person who runs Indaba, I know that the programs it starts are the installed ones, not files of the
  project I run it on.
- **US-02.** As a workflow author, I can still name a program by its path, and my `shell` steps use the project's own
  tools as before.

## 3. Acceptance criteria

- [x] AC-01 A program named without a folder is looked up in the folders `PATH` names in full. An empty or relative
  entry, and on Windows one without a drive or server, is passed over. The working directory is not searched.
- [x] AC-02 A `PATH` entry inside the project of the folder a program starts in is passed over, also when a link leads
  there. The project is the outermost repository around that folder, for a task worktree that of the project that holds
  it, and without a repository the folder itself. The home folder, a folder that contains it and a whole drive are never a project.
- [x] AC-03 A name written with a folder is used as written. On Windows `cmd.exe` and the other programs of Windows are
  taken from its system folder.
- [x] AC-04 A program that is not found fails as before (`Cannot start "<name>": ENOENT.`); the name is never handed to
  the operating system to search for.
- [x] AC-05 The `claude` and `codex` presets of `acp`, which start through `npx`, start in an empty folder made for the
  call under `.indaba` in the home folder and removed after it, with the project's entries taken out of their `PATH`. The agent is told the step's working
  directory when its session opens. A command the author wrote starts in the working directory.
- [x] AC-06 `NoDefaultCurrentDirectoryInExePath`, when set, is passed to every child process. Indaba does not set it.
- [x] AC-07 The readiness report counts a program only where a start would find it.
- [x] AC-08 Outside Windows a program receives the path it was found at as its own name.
- [x] AC-09 The `PATH` given to an agent program or a protocol agent lacks the entries not written in full (AC-01) and the
  project's `node_modules/.bin`. Other entries stay, those of the project included. A `shell` step's `PATH` is
  unchanged.
- [x] AC-10 Outside Windows no agent is given an empty `PATH`: the system's own folders stand for nothing left.

## 4. Non-goals

- The command lines of `shell` steps: the shell looks programs up by its own rules, with `PATH` as it is.
- What a started program starts in turn, beyond AC-09: a project folder the person added to `PATH` stays for the
  agent.
- Settings `npm` hands down to its own children when Indaba itself was started through `npx`.
- The program that opens a browser outside Windows: it starts in `/`, and `PATH` decides.
- A home folder set to a folder inside the project, as some containers do: nothing is then passed over for it.
- Pinning or verifying the programs found.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the only program of that name is inside the project | not found, as in AC-04 |
| the empty folder of an `npx` preset cannot be made | the runner could not run |
| it cannot be removed afterwards | the outcome of the call stands |
| the run is cancelled or times out | as before; the folder is removed |

## 6. Security and data handling

The project folder is untrusted: it may be a clone, and an agent may write to it during a run. `PATH` is the person's
configuration. No value of a variable is logged or put in a message.

## 7. Where it lives

`@indaba/engine` (git, the readiness probe), `@indaba/runners` (the spawners, the environment, `acp`) and `indaba`
(the two programs of Windows it starts). The lookup is infrastructure; the engine and the runners each hold it, because
neither may import the other and the core reads no file.

## 8. Clarifications

Confirmed by the maintainer on 2026-11-30:

- **C-01.** Project folders on `PATH` are ignored (the recommendation). The cost: a program installed in the project is
  not found by name; write its path.
- **C-02.** The `npx` presets start outside the project, after a run showing the agent still works.
- **C-03.** The variable is passed on when the person set it, and is not set for them.
- **C-04.** Decided while implementing C-01: what counts as the project (AC-02). Excluding the home folder keeps what a
  person installs there. Refined after review: the outermost repository, so that a submodule does not narrow it.
- **C-05.** Confirmed by the maintainer after review: agents lose empty, relative and package-binary entries (AC-09),
  not every entry of the project, so that their own commands still find an activated environment.

## Artifacts not written

- `research.md`: nothing was researched beyond the reviews recorded in `review.md`.
- `data-model.md`: the feature adds no data model.
- `events.md`: the feature emits no event and adds no span.
