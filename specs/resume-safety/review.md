# Review: Resume safety

> **Status**: reviewed on 2027-01-02 by the author and by a separate agent that had not seen the work being written.
> The fixes made after that review are covered by the author's tests and were not reviewed a second time.

## Independent security review

| # | Finding | Severity | Outcome |
| :-- | :--- | :--- | :--- |
| 1 | A partial record of a run's changes was sealed, and removing the markers that said so made a verified resume restore less | High | Fixed: the seal holds whether every change was kept. Tested |
| 2 | A guard baseline was checked when the resume was assessed and read again later without a check | High | Fixed: the digest is compared on load, the digest of a new baseline is taken from what was written, and a resumed run does not use a file already present for its task id. Tested |
| 3 | The list of restored files missed renames and names with spaces or unusual characters, and depended on git settings | Medium | Fixed: git reads the list, and patches are written without renames and with fixed prefixes. Tested |
| 4 | Declared artifacts, and the workflow of steps that did not complete, are not sealed | Medium | Declared outputs of completed steps fixed and tested. The workflow of unfinished steps is **open** by design |
| 5 | A seal matched in a copy of the project, and does not expire | Medium-low | Copies fixed and tested. A second resume of a run is now said in the plan (a warning, not a refusal). Tested |
| 6 | An unusable key disabled verification without saying why | Low | Fixed: the key is written whole, and the command says what is wrong. Tested |
| 7 | A link planted during a run could redirect the write of the seal | Low | Fixed; not reproduced and not tested |

The review found no fault in which steps a retry runs again for a plain graph. It did not exercise retries together with
parallel steps, ownership or `for_each` (the author has since added a test of a side branch under `--parallel 2`), and it did not test Windows, the dashboard or the server.

## Self-review

- The retry rule and the two refusals change behaviour, so `CHANGELOG.md` marks both as breaking.
- A kept step keeps a result made before the retry (AC-02). This is a decision of the maintainer.
- A caller of the engine without a sealer gets no check; the command line always gives one.
- `indaba ui` starts runs through the command line, so they are sealed. Resume from the page is `resume-run` R2 and is not
  part of this change.
