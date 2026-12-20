import {
  defineStep,
  McpPolicy,
  type StepDefinition,
  type WorkflowDefinition,
  WorkflowValidationError,
} from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { canonicalJson, digestOf, LiveGraph } from '../src/engine/live-graph.js';

const step = (
  id: string,
  dependsOn: readonly string[] = [],
  extra: Partial<StepDefinition> = {},
): StepDefinition => defineStep({ id, dependsOn, ...extra });

function graphOf(...steps: StepDefinition[]): LiveGraph {
  const workflow: WorkflowDefinition = {
    version: '1.0',
    name: 'live',
    artifacts: {},
    roles: {},
    steps,
    mcpServers: {},
    defaultMcpPolicy: McpPolicy.Optional,
  };
  return new LiveGraph(workflow);
}

const none = new Set<string>();

describe('canonicalJson and digestOf', () => {
  it('sorts keys, drops undefined and writes no white space', () => {
    expect(canonicalJson({ b: 1, a: [true, null, 'x'], c: undefined })).toBe('{"a":[true,null,"x"],"b":1}');
  });

  it('gives the same digest for the same value in any key order', () => {
    expect(digestOf({ a: 1, b: 2 })).toBe(digestOf({ b: 2, a: 1 }));
    expect(digestOf({ a: 1 })).not.toBe(digestOf({ a: 2 }));
    expect(digestOf({ a: 1 })).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('LiveGraph', () => {
  it('shows the declared steps in order before any expansion', () => {
    const graph = graphOf(step('plan'), step('build', ['plan']), step('ship', ['build']));
    expect(graph.order().map((s) => s.id)).toEqual(['plan', 'build', 'ship']);
    expect(graph.workflow.steps).toHaveLength(3);
    expect(graph.addedBy('build')).toEqual([]);
    expect(graph.has('ship')).toBe(true);
    expect(graph.has('nope')).toBe(false);
  });

  it('adds steps and makes the dependants of the expanded step wait for each of them', () => {
    const graph = graphOf(step('plan'), step('build', ['plan']), step('ship', ['build']));
    const result = graph.expand('build', [step('build-a', ['plan']), step('build-b', ['plan'])], 8, none);
    expect(result).toEqual({ ids: ['build-a', 'build-b'], kept: [], removed: [] });
    const ship = graph.workflow.steps.find((s) => s.id === 'ship');
    expect(ship?.dependsOn).toEqual(['build', 'build-a', 'build-b']);
    expect(
      graph
        .order()
        .map((s) => s.id)
        .indexOf('ship'),
    ).toBeGreaterThan(
      graph
        .order()
        .map((s) => s.id)
        .indexOf('build-b'),
    );
    expect(graph.addedBy('build')).toEqual(['build-a', 'build-b']);
    expect([...graph.ids()].sort()).toEqual(['build', 'build-a', 'build-b', 'plan', 'ship']);
  });

  it('is seen through the workflow value held before the expansion', () => {
    const graph = graphOf(step('plan'), step('build', ['plan']));
    const held = graph.workflow;
    graph.expand('build', [step('build-a', ['plan'])], 8, none);
    expect(held.steps.map((s) => s.id)).toContain('build-a');
  });

  it('adds nothing for an empty expansion and still records it', () => {
    const graph = graphOf(step('plan'), step('build', ['plan']), step('ship', ['build']));
    expect(graph.expand('build', [], 8, none).ids).toEqual([]);
    expect(graph.workflow.steps.find((s) => s.id === 'ship')?.dependsOn).toEqual(['build']);
  });

  it.each([
    ['too many steps', [step('a'), step('b'), step('c')], 2, 'at most 2'],
    ['an id that is taken', [step('plan')], 8, 'already a step'],
    ['the same id twice', [step('a'), step('a')], 8, 'already a step'],
    ['an id with a slash', [step('a/b')], 8, 'must be 1 to 64'],
    ['an id over 64 characters', [step('x'.repeat(65))], 8, 'must be 1 to 64'],
    ['an unknown dependency', [step('a', ['ghost'])], 8, 'not a step of the run'],
  ])('refuses %s and changes nothing', (_name, steps, max, message) => {
    const graph = graphOf(step('plan'), step('build', ['plan']));
    expect(() => graph.expand('build', steps, max, none)).toThrow(WorkflowValidationError);
    try {
      graph.expand('build', steps, max, none);
    } catch (error) {
      expect(String(error instanceof WorkflowValidationError ? error.problems.join('\n') : error)).toContain(
        message,
      );
    }
    expect(graph.workflow.steps).toHaveLength(2);
    expect(graph.addedBy('build')).toEqual([]);
  });

  it('refuses a cycle and leaves the graph as it was', () => {
    const graph = graphOf(step('plan'), step('build', ['plan']), step('ship', ['build']));
    expect(() => graph.expand('build', [step('a', ['ship'])], 8, none)).toThrow(WorkflowValidationError);
    expect(graph.workflow.steps).toHaveLength(3);
    expect(graph.workflow.steps.find((s) => s.id === 'ship')?.dependsOn).toEqual(['build']);
  });

  it('keeps an unchanged step that is named, replaces a changed one and drops one that is gone', () => {
    const graph = graphOf(step('plan'), step('build', ['plan']), step('ship', ['build']));
    graph.expand(
      'build',
      [
        step('build-a', ['plan'], { goal: 'one' }),
        step('build-b', ['plan'], { goal: 'two' }),
        step('build-c', ['plan']),
      ],
      8,
      none,
    );
    const again = graph.expand(
      'build',
      [
        step('build-a', ['plan'], { goal: 'one' }),
        step('build-b', ['plan'], { goal: 'changed' }),
        step('build-d', ['plan']),
      ],
      8,
      new Set(['build-a', 'build-b']),
    );
    expect(again).toEqual({
      ids: ['build-a', 'build-b', 'build-d'],
      kept: ['build-a'],
      removed: ['build-c'],
    });
    expect(graph.workflow.steps.find((s) => s.id === 'build-b')?.goal).toBe('changed');
    expect(graph.has('build-c')).toBe(false);
    expect(graph.workflow.steps.find((s) => s.id === 'ship')?.dependsOn).toEqual([
      'build',
      'build-a',
      'build-b',
      'build-d',
    ]);
  });

  it('does not keep a step that is not named even when it is unchanged', () => {
    const graph = graphOf(step('plan'), step('build', ['plan']));
    graph.expand('build', [step('build-a', ['plan'])], 8, none);
    expect(graph.expand('build', [step('build-a', ['plan'])], 8, none).kept).toEqual([]);
  });

  it('does not count its own earlier steps as taken when it expands again', () => {
    const graph = graphOf(step('plan'), step('build', ['plan']));
    graph.expand('build', [step('build-a', ['plan'])], 8, none);
    expect(() => graph.expand('build', [step('build-a', ['plan'])], 8, none)).not.toThrow();
  });
});
