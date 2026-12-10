# API surface: tui-workflows

> **Status**: stage 3, the contract implementation is written against. **Semver impact**: minor below 1.0: everything is added
> and optional. Nothing existing changes: Home without a registry control behaves byte for byte as it does today.

## `@indaba/engine` (re-exports only)

The wire types of the registry, from `@indaba/core`, so `@indaba/tui` imports one package (epic rule R-02):

```ts
export type {
  RegistryAddRootRequest, RegistryAddRootResponse, RegistryAnnotateRequest, RegistryCopyRequest,
  RegistryCopyResponse, RegistryEntryView, RegistryListResponse, RegistryResolveRootRequest,
  RegistryResolveRootResponse, RegistryRootView, RegistryScanReportView, RegistryScanResponse,
} from '@indaba/core';
```

## `@indaba/tui`

```ts
/** What the screen needs of the registry's control; `indaba` satisfies it with the one `indaba ui` uses. */
export interface RegistryControlPort {
  list(): Promise<RegistryListResponse>;
  scan(): Promise<RegistryScanResponse>;
  annotate(id: string, request: RegistryAnnotateRequest): Promise<RegistryEntryView>;
  copy(id: string, request: RegistryCopyRequest): Promise<RegistryCopyResponse>;
  remove(id: string): Promise<void>;
  resolveRoot(request: RegistryResolveRootRequest): Promise<RegistryResolveRootResponse>;
  addRoot(request: RegistryAddRootRequest): Promise<RegistryAddRootResponse>;
}

/** An `Error` named `RegistryControlError` with a string `code`, recognised by name and shape like `RunControlError`. */
export interface RegistryControlRefusal extends Error {
  readonly code: string;
}
export function isRegistryControlError(error: unknown): error is RegistryControlRefusal;

/** Starting values, the web view's (C-04). */
export const MAX_ENTRY_TEXT = 120;
export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 40;
export const MAX_FOLDER_LENGTH = 1024;
export const COPY_NAME: RegExp;

/** What the component does once for a state; the state is pure, the doing is not. */
export type ManageEffect =
  | { readonly type: 'list' }
  | { readonly type: 'scan' }
  | { readonly type: 'annotate'; readonly id: string; readonly request: RegistryAnnotateRequest }
  | { readonly type: 'copy'; readonly id: string; readonly request: RegistryCopyRequest }
  | { readonly type: 'remove'; readonly id: string }
  | { readonly type: 'resolveRoot'; readonly request: RegistryResolveRootRequest }
  | { readonly type: 'addRoot'; readonly request: RegistryAddRootRequest };

export type ManageState = /* a union discriminated by `kind`, every member carrying `seq` and `effect` */
  | ManageList      // 'list': entries, roots, truncated, loading, error, filter, editing, showHidden, selected, notice
  | ManageEdit      // 'edit': the entry, three text fields, the field in focus, a problem line
  | ManageCopyTo    // 'copyTo': the entry, the roots, the selected root, then the optional name
  | ManageCopied    // 'copied': the new entry's name and the `toReview` lines
  | ManageAddPath   // 'addPath': the typed path
  | ManageAddAsk    // 'addAsk': what the path resolved to; `y` adds
  | ManageRemoveAsk // 'removeAsk': the entry; `y` removes
  | ManageBusy      // 'busy': the call in flight and its words

export type ManageEvent =
  | { readonly press: KeyName }
  | { readonly listed: RegistryListResponse }
  | { readonly scanned: RegistryScanResponse }
  | { readonly annotated: RegistryEntryView }
  | { readonly copied: RegistryCopyResponse }
  | { readonly removed: true }
  | { readonly resolved: RegistryResolveRootResponse }
  | { readonly rootAdded: RegistryAddRootResponse }
  | { readonly refused: RegistryControlRefusal }
  | { readonly threw: string };

export interface ManageStep {
  /** undefined closes the screen and gives Home back. */
  readonly state: ManageState | undefined;
}

export function openManage(): ManageList;
export function reduceManage(state: ManageState, event: ManageEvent): ManageStep;
export function visibleRegistryEntries(state: ManageList): readonly RegistryEntryView[];
export function buildManageScreen(state: ManageState, layout: Layout, options: { readonly ascii: boolean }): Screen;
```

Changed, all additive:

- `HomeOptions.workflows?: RegistryControlPort`; `HomeState.manage: ManageState | undefined`; `HomeContext.canManage?: boolean`.
- `HomeEvent` gains `{ readonly manage: ManageEvent }`.
- `KeyDef.id` gains `'workflows'` and `KeyDef.needs` gains `'workflows'`: `{ id: 'workflows', keys: 'w', label: 'manage the workflow list', needs: 'workflows' }`; `shippedKeys` takes `workflows?: boolean`. A Home without the port shows exactly the key line it shows today.

## `indaba` (the command line)

```ts
// tui-loader.ts
export interface TuiHomeOptions { /* + */ readonly workflows?: RegistryControlPort; }
// home.ts
export interface HomeSettings { /* + */ readonly registry?: UiRegistryControl; }
export function homeRegistryControl(control: UiRegistryControl, environment: Environment): RegistryControlPort;
```

No CLI option, no environment variable, no event, no span attribute, no workflow field. One `info` record per action from
`@indaba/tui` (logger `tui.workflows`): `{ action: 'annotate'|'copy'|'remove'|'scan'|'addRoot', id?, rootId? }`, ids only (AC-05).

## Checks

- [x] Every type in a new public signature is public or marked `@internal`
- [x] No `@indaba/tui` import of the CLI or of `@indaba/server`
