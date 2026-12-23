# Tasks: Run details redesign

- [x] T-01. Read what the trace keeps per command (C-03) on real runs of this repository, and record it in `plan.md`.
- [x] T-02. Pure helpers with tests: `attemptsOf` (which attempt is shown), `commandRows`, `costShares` (unknown has no bar),
  `failurePolicySentence`, `visibleOutput` (AC-10 to AC-14, AC-16, AC-17).
- [x] T-03. `OutputViewer`: search, wrap, copy, expand, keyboard, the cut at 5,000 lines (AC-12, AC-13).
- [x] T-04. The header and its actions through the existing actions (AC-01 to AC-04).
- [x] T-05. The graph: collapse, height, labels, selection in both directions (AC-05 to AC-08).
- [x] T-06. The inspector: tabs, command table, policy line (AC-09 to AC-11, AC-14).
- [x] T-07. The sticky sidebar, the collapsible steps and the cost card (AC-15 to AC-17).
- [x] T-08. Themes, keyboard, a real-browser check (AC-18). Done in Chrome on the demo run: light and dark, 1280, 760 and 420 px, tabs, search, **Expand**, the sticky column. **Not done in a browser:** a long failing run with several tries and a partial cost (jsdom tests only); see `review.md` section 7.
- [x] T-09. Docs page, CHANGELOG, `node scripts/build-site.mjs --check`, `pnpm qa`, the node gates.
- [x] T-10. Follow-up: `RunnerView.label` (C-03), **Run again** rename and title, no Budget row test, screenshots retaken without the pointer.
