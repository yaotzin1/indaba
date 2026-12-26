import { type BoardFileRecord, emptyRun, type Logger, type RunRecord } from '@indaba/engine';
import { h, type RenderOptions, render } from './ink/adapter.js';
import { App, type AppResult } from './ink/app.js';

export interface DashboardOptions {
  readonly source: AsyncIterable<RunRecord>;
  /** The run's board records; without them the board pane says there is no board. */
  readonly board?: AsyncIterable<BoardFileRecord>;
  /** The screen started the run, so quitting asks what to do with it. */
  readonly attached: boolean;
  readonly ascii: boolean;
  readonly color: boolean;
  readonly stdout: NodeJS.WritableStream;
  readonly stdin: NodeJS.ReadableStream;
  readonly flushMs?: number;
  readonly logger?: Logger;
  /** Draw on the terminal's alternate screen, so the scrollback is left as it was. Default true. */
  readonly alternateScreen?: boolean;
  /** The time, for the durations of what is running. Default: the system clock. */
  readonly clock?: () => Date;
}

/**
 * Draws the dashboard until the person quits. Always gives the terminal back (raw mode off, cursor shown) before it
 * returns or throws, so a failure in the screen never leaves the person with a broken terminal, and never touches
 * the run it is showing.
 */
export async function runDashboard(options: DashboardOptions): Promise<AppResult> {
  let result: AppResult | undefined;
  const renderOptions: RenderOptions = {
    stdout: options.stdout,
    stdin: options.stdin,
    // Ctrl+C is a key of the screen's own (it asks what to do with a run it started), and the console is left alone
    exitOnCtrlC: false,
    patchConsole: false,
    // The caller only gets here with a terminal to draw on. Ink's own guess treats a variable named CI as "no screen" and
    // would then write only the last frame, even to a person sitting at a TTY in a container or a CI shell.
    interactive: true,
    alternateScreen: options.alternateScreen !== false,
  };
  const instance = render(
    h(App, {
      source: options.source,
      ...(options.board === undefined ? {} : { board: options.board }),
      attached: options.attached,
      ...(options.clock === undefined ? {} : { clock: options.clock }),
      ascii: options.ascii,
      color: options.color,
      ...(options.flushMs === undefined ? {} : { flushMs: options.flushMs }),
      ...(options.logger === undefined ? {} : { logger: options.logger }),
      onFinish: (finished) => {
        result = finished;
      },
    }),
    renderOptions,
  );
  try {
    await instance.waitUntilExit();
  } finally {
    instance.unmount();
  }
  // Ink ended without the app saying why (the terminal went away, say): that is a plain close of an empty screen
  return result ?? { quit: 'close', run: emptyRun() };
}
