# Self-review: work-graph-screen-redesign

> **Status**: reviewed 2026-12-22 by the implementing agent alone. No independent reviewer ran.

Stages run: implement (T-01 to T-09), verify and review. Specify, plan and tasks were written beforehand. No separate
clarify or analyze pass ran, and no second agent reviewed the change.

1. **Boundary and layering.** `labelPlacement` and `fileArcs` are pure functions in `@indaba/core` with no import from
   `node:` or another package, and the web page draws from them without a rule of its own. The browser storage lives in
   `view-settings.ts`. The derivation of a feature's package is in the page, not in the core.
2. **Determinism and failure isolation.** Arcs, colours and the package of a feature depend only on the summary, with
   ties broken by name. A stored colour mode that is not one of the three falls back to Package, and blocked storage
   only means the choice is forgotten.
3. **Public surface and semver.** `@indaba/core` gains the two exports and the types `WorkFileArc` and
   `WorkLabelPlacement`. `api-surface.md` lists the function signatures and was not changed; it does not list the two
   type names, which only describe the return values. The HTTP resource, the CLI, the workflow file, events and spans do
   not change. This is a minor below 1.0. T-01 found that nothing had to be cut: the summary carries commits per feature
   for Activity, and the grouping choices already offer Specs and Releases. Features have no package field, so the page
   derives it from file paths (spec C-02 records this).
4. **Security.** Names from the repository are still drawn as React text, in `title` and in `aria-label`, never as
   HTML or a link. The new storage keys hold fixed words and a boolean. The security audit reported no findings.
5. **Observability and honest numbers.** Counts are the summary's own. The 160 percent zoom for single files and the 45
   percent dimming are design values, not measurements (C-04). The packages count is derived from paths, and the tooltip
   says so.
6. **Dependencies and packaging.** No dependency is added.
7. **Verification.** See the verification section below. Known gaps and deviations:
   - **A real-browser check was made only once, at 1378 by 1022 pixels.** The built web view was served by `indaba ui`
     on a local clone of this repository (254 commits) and captured with headless Chrome in the dark and the light
     theme, with and without a feature selected. The picture, header, legend, zoom bar, tabs, arcs and wedge rendered,
     and no label ran upside down. Other widths, the keyboard path in a browser, whether the pane needs no scroll at
     1,080 px (AC-12; the Group features by list scrolls inside the tab at this size) and whether every label clears
     its node were not checked. The pane's title row wraps its two buttons at this width.
   - The three images `docs/assets/work-graph-overview.png`, `work-graph-feature.png` and `work-graph-light.png` were
     replaced by those captures. Their references are in `docs/work-graph.md` and the README; the landing page and tiles
     of the site do not embed them.
   - The arcs are laid around the circle in the angular order of their features and start at the first feature's
     angle, so an arc does not sit exactly behind its feature once the file counts differ. No line joins them.
   - Arcs and "Changed together" curves apply to features; folded groups have no arc.
   - "Changed together" between features is derived from the files' partners (`with`), at most five per feature, and is
     drawn only for the feature pointed at or selected unless **Show all dashed lines** is on.
   - The inspector is a section below the tab panel, not above it, and the Inspect tab alternative (C-03) was not used.
   - The Rules panel stays mounted while the View tab shows, so what was ticked is kept; the old behaviour of
     forgetting it on closing the section is gone, and the docs say so.
   - Old tests for hovering and the file dots were rewritten because the behaviour changed on purpose.

## Verification

- `pnpm lint` and `pnpm typecheck` pass. `pnpm vitest run packages/web packages/core` passed (1391 tests).
- A full `pnpm qa` on this machine failed twice (26, then 75 failures) only in tests that start real git worktrees or
  child processes (`packages/engine`, `packages/cli/test/graph.test.ts`, `inputs-cli.test.ts`, one runner stall test),
  with timeouts, while dozens of other node processes ran on the machine. Run alone with three workers, six files still
  failed with the same kinds of timeouts. None of these files touch the changed code, but a clean full `pnpm qa` was not
  obtained here, so CI is the evidence that is still missing.
- `node scripts/check-workflow.mjs`, `security-audit.mjs --source`, `build-site.mjs --check`, `build-site.mjs`,
  `sync-agent-docs.mjs --check`, `validate-skills.mjs` and `sync-claude-skills.mjs --check` pass.
