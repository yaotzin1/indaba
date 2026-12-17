import { buildWorkGraph, summarizeWorkGraph, type WorkGraphSummary } from '@indaba/core';
import { cachedWorkHistory, NotAWorkRepository, openWorkRepository } from '@indaba/engine';

/** The work graph of a folder for the web view. The server only asks; git runs here. */
export async function workGraphOf(
  directory: string,
): Promise<{ readonly state: 'ok' | 'not_git_repository'; readonly graph?: WorkGraphSummary }> {
  try {
    const repository = await openWorkRepository(directory);
    const { history } = await cachedWorkHistory(repository);
    return {
      state: 'ok',
      graph: summarizeWorkGraph(buildWorkGraph(history, { project: repository.project })),
    };
  } catch (error) {
    if (error instanceof NotAWorkRepository) {
      return { state: 'not_git_repository' };
    }
    throw error;
  }
}
