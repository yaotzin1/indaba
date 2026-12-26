# Data model (screen state only; nothing is persisted)

| State | New field | Meaning |
| :--- | :--- | :--- |
| `HomeState` | `stateFilter`, `workflowFilter`, `search`, `searching` | Filters of the runs; `selected` indexes what they leave |
| `UiState` | `chosen` | A key was pressed, so the default step no longer follows the run |
| `UiState` | `attempt` | The attempt shown; undefined is the default of `attemptsOf` |
| `UiState` | `wrap`, `search`, `searching`, `match` | Output viewer |
| `UiState` | `costScroll` | Offset of the cost panel |
| `ManageList`, `Picking` | `stateFilter`, `project`, `tag` | Workflow filters |
| `ManageList` | `checked` | Ids chosen for a bulk edit, at most 50, visible entries only |
| `FlowState` | kind `again` | The question before a run is started again |
| `ManageState` | kind `bulkEdit` | The project or tags being typed for the checked entries |
