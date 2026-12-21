# API surface: assistant-goal-first

| Where | Addition | Shape |
| :--- | :--- | :--- |
| `@indaba/core` | `newWorkflowText` | `(name: string) => string` |
| `@indaba/core` | `isWorkflowName` | `(name: string) => boolean` |
| `@indaba/core` | `CreateWorkflowRequest` | `{ readonly name: string; readonly text: string }` |
| `@indaba/core` | `CreateWorkflowResponse` | `{ readonly workflow: WorkflowSummary; readonly contentHash: string; readonly problems: readonly WorkflowProblem[] }` |
| `@indaba/server` | `WorkflowStore.create?` | `(request: CreateWorkflowRequest) => Promise<CreateWorkflowResponse>` |
| `@indaba/server` | `POST /api/v1/workflows/new` | 201 with the response; 409 `exists`, 422 `bad_name`, 413 `too_large`, 500 `not_saved`, 404 without `create` |
| `@indaba/server` | contract version | `1.11.0` |

No CLI option, workflow field, span or event changes. All additions are optional or new: minor.

The page adds the address `/workflows/new`. `@indaba/web` is private, so its components are no public surface.
