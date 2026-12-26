import { OpenAiCompatibleRunner, OpenRouterRunner } from '../../src/index.js';

const fetchOf = (usage: Record<string, unknown>) => async (): Promise<Response> =>
  new Response(
    [
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' } }] })}`,
      `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 3, completion_tokens: 2, ...usage } })}`,
      'data: [DONE]',
      '',
    ].join('\n\n'),
    { status: 200 },
  );

const request = { prompt: 'p', workdir: '.', model: 'm/x' };

export async function openRouterCost(usage: Record<string, unknown>): Promise<number | undefined> {
  const runner = new OpenRouterRunner({ apiKey: 'unit-key', fetch: fetchOf(usage) });
  return (await runner.run(request)).reportedCostUsd;
}

export async function compatibleCost(usage: Record<string, unknown>): Promise<number | undefined> {
  const runner = new OpenAiCompatibleRunner({
    name: 'local',
    apiKey: 'unit-key',
    baseUrl: 'http://127.0.0.1:1/v1',
    fetch: fetchOf(usage),
  });
  return (await runner.run(request)).reportedCostUsd;
}
