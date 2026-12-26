# API surface: tui-redesign

Classification: **breaking under 0.x, so the next minor**, labelled as such in the changelog.

## `@indaba/tui`

| Change | Kind |
| :--- | :--- |
| `alternateScreen?: boolean` on `HomeOptions`, `DashboardOptions`, `WatchOptions`, `SettingsOptions`, `CollectInputsOptions` | added option |
| The default of `alternateScreen` is true | **changed default** |
| `clock?: () => Date` on `HomeOptions`, `DashboardOptions`, `WatchOptions` | added option |
| `HomeState`: `stateFilter`, `workflowFilter`, `search`, `searching` | **added required members** |
| `UiState`: `chosen`, `attempt`, `wrap`, `search`, `searching`, `match`, `costScroll`; `panel` gains `'cost'` | **added required members, union member** |
| `UiContext`: `defaultSelected`, `attempts`, `shownAttempt`, `matchRows`, `costLines` | added optional members |
| `Layout`: `framed`, `stripRows`, `dialogWidth`, `dialogRows`; widths are inner widths | **added members, changed meaning** |
| `computeLayout` options `listRatio`, `maxListWidth`, `stripRows` | added options |
| `FlowState` kind `again`; picking has `stateFilter`, `project`, `tag`, `want` | **union member, added members** |
| `ManageState` kind `bulkEdit`, `ManageEffect` type `bulk`, `ManageEvent` `bulked`, `ManageStep.start` | **union members**, added member |
| Key ids `again`, `state`, `flow`, `search`, `clear` and `KeyDef.short` | **union members, added required member** |
| `Screen.strip` | added optional member |
| `DASHBOARD_PROPORTIONS`, `HOME_PROPORTIONS`, `WORKFLOW_PROPORTIONS`, `STRIP_MIN_ROWS` | added exports |

## `@indaba/engine`

The plain trace output draws `√` and `×` where it drew `✔` and `✖`. No type changes.

## Unchanged

The command line, the workflow file format, events, span attributes and dependencies.
