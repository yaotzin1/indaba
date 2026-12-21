# API surface contract: assistant-model-picker

## Semver classification

**minor** (below 1.0), with one changed default: the web panel is no longer off when `assistant.yml` is absent and a model
is detected.

## Public symbols added

| Export (package, module) | Kind | Signature |
| :--- | :--- | :--- |
| `@indaba/core` `DetectedModel` | interface | `{ readonly id: string; readonly label: string; readonly kind: 'agent' \| 'service'; readonly runner: string; readonly where: string; readonly model?: string; readonly needsModel: boolean }` |
| `@indaba/core` `UnavailableModel` | interface | `{ readonly label: string; readonly reason: string }` |
| `@indaba/engine` `MachineFacts` | interface | `{ readonly programs: readonly string[]; readonly scriptOnly: readonly string[]; readonly openRouterKey: boolean; readonly endpoints: readonly { readonly name: string; readonly model?: string }[] }` |
| `@indaba/engine` `detectModels` | function | `(facts: MachineFacts) => { readonly choices: readonly DetectedChoice[]; readonly unavailable: readonly UnavailableModel[] }` |
| `@indaba/engine` `DetectedChoice` | interface | `{ readonly id: string; readonly label: string; readonly kind: 'agent' \| 'service'; readonly runner: string; readonly model?: string; readonly needsModel: boolean }` |
| `@indaba/engine` `isModelName` | function | `(value: string) => boolean` |
| `@indaba/engine` `addProfiles` | function | `(text: string \| undefined, profiles: readonly AssistantProfile[]) => { readonly text: string; readonly added: readonly string[] } \| { readonly problems: readonly string[] }` |
| `@indaba/engine` `AssistantSessionOptions.env` | option | `readonly env?: Readonly<Record<string, string>>` |
| `@indaba/runners` `resolveProgram`, `withoutProjectPath` | functions | existing, now exported |
| `@indaba/runners` `openAiCompatibleEndpointNames` | function | `(env) => string[]` |

The ids are `found:claude`, `found:openrouter` and `found:endpoint:<name>`; a `:` is in no profile name. A choice with the
runner and model of a file profile is left out. A saved profile is named after its id with `-` for `:`, and a second model of
the same service gets a number.

## Public symbols changed

| Name | Before | After | Impact |
| :--- | :--- | :--- | :--- |
| `AssistantProfilesResponse` | `profiles`, `problems` | adds optional `detected?: readonly DetectedModel[]` and `unavailable?: readonly UnavailableModel[]` | minor |
| `StartAssistantRequest` | | adds optional `model?: string`, accepted only for a detected choice | minor |

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| CLI | `indaba settings assistant [--plain]` | new |

## Defaults introduced or changed

| Option | Old default | New default |
| :--- | :--- | :--- |
| assistant without `assistant.yml` | off | detected models are offered, none preselected |

`AntigravityRunner` of `@indaba/runners` now implements `ToolFreeCapable` (minor). A `withoutTools` run of it may still
search the web.
