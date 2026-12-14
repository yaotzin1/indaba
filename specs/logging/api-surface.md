# API surface: Logging

> **Status**: Implemented, except the server rows (with `specs/web-app`). **Semver impact**: minor (below 1.0). Additive:
> no existing type, option or default changes; `createLogger` returns a subtype of what it returned (`Logger & LogSinkRegistry`).

## Public symbols added

| Name | Kind | Package |
| :--- | :--- | :--- |
| `LogLevel` | type | `@indaba/core` |
| `LogRecord`, `LogSink`, `Logger`, `LoggerOptions` | interfaces | `@indaba/core` |
| `createLogger(options)`, `noopLogger` | function, constant | `@indaba/core` |
| `FileLogSink` | class | `@indaba/engine` |
| `LogContext`, `Logger.child(context)` | interface, method (adds `runId`, `taskId`, `stepId`, `traceId`) | `@indaba/core` |
| `FileLogSink`, `GelfLogSink`, `HttpJsonLogSink` | classes | `@indaba/engine` |
| `--log-level <level>`, `--log-dir <dir>` | CLI options on every command | `indaba` |
| `INDABA_LOG_LEVEL` | environment variable | `indaba` |
| `logging:` section (`level`, `sinks`, `maxFileBytes`, `maxFiles`, `folder`) | project configuration, `indaba.config` | `indaba` |
| `indaba report [run]` | CLI command (second step) | `indaba` |
| `LOGGING_SETTINGS`, `LOGGING_DEFAULTS`, `SettingDescription` | constants, type: the one description the parser and every UI use | `@indaba/core` |
| Settings screen for logging | web page (with the actions step) and terminal dashboard | `@indaba/web`, `@indaba/tui` |
| `PUT /api/v1/settings/logging`, `GET /api/v1/settings/logging` | HTTP, with the actions step of `specs/web-app` | `@indaba/server` |
| `logger?: Logger` | option on the engine, the runners and `ServerOptions` | each package |
| `logEngineEvents(events, logger)`, `EventSource` | function, interface: engine events into log records (AC-22) | `@indaba/engine` |
| `Logger`, `LogRecord`, `LogSink`, `LogLevel`, `LogContext`, `LogFields`, `createLogger`, `noopLogger` | re-exports of `@indaba/core` (AC-23) | `@indaba/engine` |
| `PluginHost.logger?` | the command's logger, for plugins (optional so an existing host still type-checks) | `@indaba/core` |
| `CreateEngineOptions.logger?` | wires the logger to the events and the plugin host | `indaba` |
| `WatchOptions.logger?` | the dashboard's log | `@indaba/tui` |
| `Plugin.logSinks?`, `PluginHost.registerLogSink?(sink)` | extension point (optional so an existing host type-checks) | `@indaba/core` |
| `LogSinkRegistry` (`addSink`), returned with the logger by `createLogger` | interface | `@indaba/core` |
| `createRedactor(options)`, `RedactorOptions`, `secretValuesOf`, `REDACTED` | the redaction (T-06) | `@indaba/core` |
| `defaultLoggingSettings()`, `loggingSettingsToConfig(settings)` | the defaults; settings to the `logging:` mapping, defaults left out | `@indaba/core` |
| `RemoteLogSink`, `RemoteLogSinkOptions`, `RemoteLogTrouble`, `RemoteLogDelivery`, `DEFAULT_RETRY_DELAY_MS` | the queue every remote sink shares | `@indaba/engine` |
| `GelfLogSinkOptions`, `HttpJsonLogSinkOptions`, `toGelf`, `gelfDatagrams`, `parseCollectorAddress`, `CollectorAddress`, `authorizationOf` | remote sinks | `@indaba/engine` |
| `PROJECT_CONFIG_FILE`, `PROJECT_CONFIG_SECTIONS`, `ProjectConfig`, `readProjectConfig`, `parseProjectConfig`, `writeLoggingConfig` | `indaba.config` | `@indaba/engine` |
| the settings description (`LOGGING_SETTINGS`, `LOGGING_DEFAULTS`, `resolveLoggingSettings`, ...) | re-exports of `@indaba/core` | `@indaba/engine` |
| `LoggingProcessSpawner`, `LoggingStreamingSpawner`, `loggingFetch`, `DefaultRunnerOptions.logger` | the runners' records (T-09) | `@indaba/runners` |
| `ServerOptions.loggingSettings`, `LoggingSettingsBackend`, `LoggingSettingsState`, `MAX_BODY_BYTES`, `originAllowed`; `GET`/`PUT /api/v1/settings/logging`, `POST .../check`, `POST .../test` | the one resource the server writes (T-12) | `@indaba/server` |
| `LoggingSettingsResponse`, `LoggingSettingsRequest`, `LoggingSettingsCheckResponse`, `SinkTestRequest`, `SinkTestResponse`, `SINK_DEFAULTS`, `ApiError.problems?` | the shapes of that resource | `@indaba/core` |
| `CreateEngineOptions.logSinks` | where a plugin's sinks join | `indaba` |
| `indaba settings [-w dir] [--plain] [--ascii]` | CLI command: print, or open the Settings screen | `indaba` |
| `editLoggingSettings(options)`, `SettingsOptions`, `SettingsActions`, `SettingsResult`, and the pure state (`reduceSettings`, `initialSettingsUi`, `buildSettingsScreen`, `rowsOf`, `draftOf`, `checkSettingsDraft`, `isDirty`, `selectedSinkSettings`, their types) | the terminal Settings screen (T-13) | `@indaba/tui` |

```ts
// @indaba/core
export type LogLevel = 'error' | 'warn' | 'info' | 'debug';
export interface LogRecord {
  readonly time: string;                      // ISO 8601, from the injected clock
  readonly level: LogLevel;
  readonly component: string;                 // 'engine.worktree', 'server.http'
  readonly message: string;                   // a constant sentence; never untrusted text
  readonly fields?: Readonly<Record<string, string | number | boolean>>;
}
export interface LogContext { readonly runId?: string; readonly taskId?: string; readonly stepId?: string; readonly traceId?: string; }
// LogRecord also carries `context?: LogContext` and `pid: number` (injected, so core reads no process)
export interface LogSink {
  readonly level?: LogLevel;                  // a sink's own minimum, at or above the logger's
  write(record: LogRecord): void;             // must not throw, must not block; one that does is dropped
  flush?(): Promise<void>;                    // called once when the command ends
}
export interface Logger {
  error(component: string, message: string, fields?: LogRecord['fields']): void;
  warn(component: string, message: string, fields?: LogRecord['fields']): void;
  info(component: string, message: string, fields?: LogRecord['fields']): void;
  debug(component: string, message: string, fields?: LogRecord['fields']): void;
  child(context: LogContext): Logger;         // same sinks and level, every record gets this context
}
export interface LoggerOptions {
  readonly sinks: readonly LogSink[];
  readonly clock: () => Date;
  readonly level?: LogLevel;                  // default 'info'
  readonly redact?: (text: string) => string; // applied to the message and every string field
}
export function createLogger(options: LoggerOptions): Logger;
export const noopLogger: Logger;
```

## Compatibility

Every `logger` option is optional and defaults to `noopLogger`, so an embedder who passes nothing sees no change. No
default, field meaning, event or span attribute changes. The new file lives under the gitignored `.indaba/`.

## Streamed output (spec section 9; implemented)

| Change | Kind | Semver |
| :--- | :--- | :--- |
| `createStreamRedactor(redact, { maxHeld? })`, `StreamRedactor`, `StreamRedactorOptions` in `@indaba/core` | new export | minor |
| The text and chunking of `StepOutput` and `StepThought` events | behaviour: redacted, filtered, released in whole lines, a line over 64 KiB left out | minor below 1.0, stated in the CHANGELOG |
| The text of `output` and `thought` records in `events.jsonl` | behaviour; the record shape is unchanged | patch |
| `createRedactor` also replaces each line of a value that holds line breaks | behaviour | patch |
| The process runner holds error output until standard output is between lines | behaviour | patch |
