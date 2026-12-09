# Tasks: telemetry-epic

> Stage 4. The epic's own tasks are the order between features; each feature's tasks are in its own `tasks.md`.
> `[ ]` open, `[x]` done.

- [ ] E-01 `telemetry-model` complete (its T-01 to T-10), merged. The two views start only after this.
- [ ] E-02 `telemetry-tui` complete, merged. May run beside E-03.
- [ ] E-03 `telemetry-web` complete, merged. May run beside E-02.
- [ ] E-04 `telemetry-history` complete, merged; it needs E-01, E-02 and E-03.
- [ ] E-05 After each merge: `specs/DEPENDENCY_MAP.md` status of the feature, the epic's section 5 diagram if the order
  changed, and `review.md` of the feature (the seven answers, honestly; "pending self-review" until then).
- [ ] E-06 After E-04: one manual check on a real run, in the dashboard (`indaba quick --tui` with two agents) and in
  `indaba ui`, reading the same run's telemetry in both and comparing the totals with the run's own header. Say in the
  report what was and was not seen.
