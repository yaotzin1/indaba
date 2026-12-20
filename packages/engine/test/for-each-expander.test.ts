import { defineStep, type ExpansionContext } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { ForEachExpander } from '../src/engine/for-each-expander.js';

const template = defineStep({
  id: 'build',
  forEach: 'items',
  dependsOn: ['plan'],
  goal: 'Build ${{ item.name }}',
  outputs: ['out/${{ item.id }}.txt'],
});

function contextOf(text: string | undefined, extra: Partial<ExpansionContext> = {}): ExpansionContext {
  return {
    workflow: {
      version: '1.0',
      name: 'w',
      artifacts: { items: 'items.json' },
      roles: {},
      steps: [template],
      mcpServers: {},
      defaultMcpPolicy: 'inherit',
    } as unknown as ExpansionContext['workflow'],
    readArtifact: async (key) => (key === 'items' ? text : undefined),
    maxSteps: 8,
    existingIds: new Set(['plan', 'build']),
    previous: [],
    signal: new AbortController().signal,
    ...extra,
  };
}

const expand = (context: ExpansionContext) => new ForEachExpander().expand(template, context);

describe('ForEachExpander', () => {
  it('does not expand a step without for_each', async () => {
    expect(await new ForEachExpander().expand(defineStep({ id: 'x' }), contextOf('[]'))).toBeNull();
  });

  it('creates one instance per item from JSON', async () => {
    const result = await expand(contextOf('[{"id":"a","name":"Alpha"},{"id":"b","name":"Beta"}]'));
    expect(result?.steps.map((s) => [s.id, s.goal, s.outputs])).toEqual([
      ['build-a', 'Build Alpha', ['out/a.txt']],
      ['build-b', 'Build Beta', ['out/b.txt']],
    ]);
  });

  it('reads YAML too', async () => {
    const result = await expand(contextOf('- id: a\n  name: Alpha\n'));
    expect(result?.steps.map((s) => s.id)).toEqual(['build-a']);
  });

  it('accepts an empty list', async () => {
    expect((await expand(contextOf('[]')))?.steps).toEqual([]);
  });

  it('fails naming the artifact when the list is missing', async () => {
    await expect(expand(contextOf(undefined))).rejects.toThrow(/"items".*missing/);
  });

  it('fails when the text is not JSON or YAML', async () => {
    await expect(expand(contextOf('a: [b'))).rejects.toThrow(/neither valid JSON nor valid YAML/);
  });

  it('fails when a rule is broken, naming the artifact and the rule', async () => {
    await expect(expand(contextOf('[{"id":"a"}]'))).rejects.toThrow(/"items".*no field "name"/);
    await expect(expand(contextOf('[{"id":"a","name":"x"},{"id":"a","name":"y"}]'))).rejects.toThrow(
      /used twice/,
    );
  });

  it('fails when the list is longer than the cap', async () => {
    await expect(
      expand(contextOf('[{"id":"a","name":"x"},{"id":"b","name":"y"}]', { maxSteps: 1 })),
    ).rejects.toThrow(/at most 1/);
  });

  it('fails when an instance id is taken by another step, such as a-b-c from two templates', async () => {
    const context = contextOf('[{"id":"a","name":"x"}]', {
      existingIds: new Set(['plan', 'build', 'build-a']),
    });
    await expect(expand(context)).rejects.toThrow(/"build-a" is already a step/);
  });

  it('does not count its own earlier instances as taken on a second expansion', async () => {
    const earlier = defineStep({ id: 'build-a' });
    const context = contextOf('[{"id":"a","name":"x"}]', {
      existingIds: new Set(['plan', 'build', 'build-a']),
      previous: [{ step: earlier, status: 'COMPLETED' as never }],
    });
    expect((await expand(context))?.steps.map((s) => s.id)).toEqual(['build-a']);
  });
});
