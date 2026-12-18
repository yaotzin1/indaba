import {
  buildWorkGraph,
  DEFAULT_WORK_SETTINGS,
  summarizeWorkGraph,
  type WorkGraphSummary,
  type WorkSettings,
  workGraphBetween,
} from '@indaba/core';
import {
  cachedWorkHistory,
  NotAWorkRepository,
  openWorkRepository,
  readWorkSettings,
  writeWorkSettings,
} from '@indaba/engine';
import type { UiWorkSettingsBackend } from './server-loader.js';

/** The work graph of a folder for the web view. The server only asks; git runs here. */
export async function workGraphOf(
  directory: string,
  settings: WorkSettings,
  period: { readonly since?: number; readonly until?: number } = {},
): Promise<{ readonly state: 'ok' | 'not_git_repository'; readonly graph?: WorkGraphSummary }> {
  try {
    const repository = await openWorkRepository(directory);
    const { history } = await cachedWorkHistory(repository);
    const whole = buildWorkGraph(history, { project: repository.project, settings });
    const graph =
      period.since === undefined && period.until === undefined
        ? whole
        : workGraphBetween(whole, period.since, period.until);
    return { state: 'ok', graph: summarizeWorkGraph(graph) };
  } catch (error) {
    if (error instanceof NotAWorkRepository) {
      return { state: 'not_git_repository' };
    }
    throw error;
  }
}

/** The saved grouping of a folder for the web view. The server only asks; the file is read and written here. */
export const workSettingsBackend: UiWorkSettingsBackend = {
  async read(directory) {
    try {
      return await readWorkSettings(await openWorkRepository(directory));
    } catch (error) {
      if (error instanceof NotAWorkRepository) {
        return { settings: DEFAULT_WORK_SETTINGS, state: 'none' };
      }
      throw error;
    }
  },
  async write(directory, settings) {
    try {
      const repository = await openWorkRepository(directory);
      return (await writeWorkSettings(repository, settings)) ? 'saved' : 'unsaved';
    } catch (error) {
      if (error instanceof NotAWorkRepository) {
        return 'not_git_repository';
      }
      throw error;
    }
  },
};
