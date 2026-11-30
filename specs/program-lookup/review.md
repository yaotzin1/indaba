# Self-review: which program a name means

> **Status**: reviewed on 2026-11-30. Linux and macOS are not yet run.

See [`.agents/rules/review.md`](../../.agents/rules/review.md).

## 1. Boundary and layering

The core is untouched. The lookup is in `@indaba/engine` and, a second time, in `@indaba/runners`; a test in the CLI
package holds the two to the same answers. The architecture and layers tests pass. No built-in gets access a plugin
lacks: a plugin's command goes through the same spawners.

## 2. Determinism and failure isolation

The lookup reads the file system and the environment it is given, at every start, and keeps nothing. A program not
found fails that start only. The folder of an `npx` preset has one owner, which removes it after success, failure,
timeout and abort; one that cannot be made is a runner that could not run.

## 3. Public surface and semver

Breaking, a minor below 1.0, recorded in `CHANGELOG.md` and `api-surface.md`. No export, workflow field, CLI option,
event or span attribute is added. `BASELINE_ENV_NAMES` holds one more name.

## 4. Security

No shell is involved; arguments stay an array. Messages carry the program name and an error code only. The folder of an
`npx` preset is made under the home folder, because `npm` reads the folders above the one it starts in.

## 5. Observability and honest numbers

No token, cost or duration is touched, and no span or attribute is added.

## 6. Dependencies and packaging

None added; `package.json` files are unchanged.

## 7. Verification

On Windows, Node 22 (`VITEST_MAX_WORKERS=6`):

```
pnpm qa
 Test Files  218 passed (218)
      Tests  4185 passed | 4 skipped (4189)
Statements   : 96.98% ( 15679/16167 )
Branches     : 92.68% ( 12795/13805 )
Functions    : 96.84% ( 3443/3555 )
Lines        : 97.19% ( 15043/15477 )

pnpm e2e
 Test Files  16 passed | 1 skipped (17)
      Tests  48 passed | 1 skipped (49)

pnpm smoke                           6 packages packed and audited
pnpm audit --audit-level low         No known vulnerabilities found
node scripts/check-workflow.mjs      workflow.ai.yml matches the repository
node scripts/security-audit.mjs      no findings
node --test scripts/*.test.mjs       100 pass, 0 fail
```

By hand: with harmless stand-in programs in a project folder, `git`, the `claude-code` runner and the `shell` runner no
longer start them; the installed `claude`, `agy`, `git` and `cmd.exe` start with `--version`, in a pseudo-terminal and
on pipes. The `claude` preset of `acp` read a file of a throwaway project from the empty folder and answered. Windows
does not start `npx.cmd`, so for that run the same `npm` entry point was started with `node`.

Two independent reviews by a second agent. The first found gaps in the first version (project folders on `PATH`, the
`npx` presets, entries without a drive, the spelling of `PATH`, the variable). The second found: the `npx` folder under
a shared temporary directory, the name a program receives, a linked home folder, nested repositories, a repository at a
drive's root, the cost of the lookup, errors making the folder and a readiness mismatch. Each was fixed, with a test
that failed first where this system can show it; the name a program receives differs only outside Windows. The fixes of
the second review were not reviewed again.

## Known gaps

- **Programs that are scripts search their own `PATH`.** An agent installed through `npm` on Linux or macOS starts
  `node` from its `PATH`, which Indaba passes on unchanged (except to the `npx` presets). With an empty, relative or
  project entry ahead of the real interpreter, a file of the project runs. Open: whether agent programs should receive a
  `PATH` without the project's entries; the cost is that the agent's own commands would not find the project's tools by
  name.
- `shell` command lines follow the shell's own rules.
- The browser opener outside Windows, and a home folder set inside the project (spec, non-goals).
- A program passed over for being in the project is reported only as not found, or another copy is used without a word.
- Away from the project, an `npx` preset ignores a Node version the project pins, and a relative path in a variable such
  as `NODE_EXTRA_CA_CERTS` is read from the empty folder. A killed Indaba can leave the folder behind.
- The `codex` preset was not run. A repository at a drive's root has no test.
- Linux and macOS: only CI will show them.
