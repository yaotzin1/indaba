import { describe, expect, it } from 'vitest';
import {
  defineStep,
  instanceId,
  instantiate,
  itemFieldsIn,
  templateErrors,
  validateItems,
} from '../src/index.js';

describe('validateItems', () => {
  it('accepts a list of maps with unique valid ids', () => {
    const result = validateItems([{ id: 'sorting', name: 'Sorting' }, { id: 'filtering' }], ['id']);
    expect('items' in result && result.items.map((item) => item['id'])).toEqual(['sorting', 'filtering']);
  });

  it('accepts an empty list', () => {
    expect(validateItems([], [])).toEqual({ items: [] });
  });

  it.each([
    ['not an array', { id: 'a' }, 'array'],
    ['an item that is not a map', ['a'], 'must be a map'],
    ['a field that is not a string', [{ id: 'a', n: 1 }], 'must be a string'],
    ['a missing id', [{ name: 'a' }], '"id" must be'],
    ['an id with a capital letter', [{ id: 'Sorting' }], '"id" must be'],
    ['an id with a wildcard', [{ id: '**' }], '"id" must be'],
    ['a duplicate id', [{ id: 'a' }, { id: 'a' }], 'used twice'],
    ['a missing placeholder field', [{ id: 'a' }], 'no field "name"'],
  ])('refuses %s', (_name, value, message) => {
    const result = validateItems(value, ['name']);
    expect('errors' in result && result.errors.join('\n')).toContain(message);
  });

  it('refuses more items than the cap', () => {
    const result = validateItems([{ id: 'a' }, { id: 'b' }, { id: 'c' }], [], 2);
    expect('errors' in result && result.errors[0]).toContain('at most 2');
  });

  it('applies a default cap of 8', () => {
    const nine = Array.from({ length: 9 }, (_, i) => ({ id: `p${i}` }));
    expect('errors' in validateItems(nine, [])).toBe(true);
  });
});

describe('instanceId', () => {
  it('joins the template and the item id', () => {
    expect(instanceId('build', { id: 'sorting' }, new Set())).toEqual({ id: 'build-sorting' });
  });

  it('refuses an id that is taken, such as a-b-c from two templates', () => {
    expect(instanceId('a', { id: 'b-c' }, new Set(['a-b-c']))).toHaveProperty('error');
  });

  it('refuses an id longer than 64 characters', () => {
    const result = instanceId('t'.repeat(30), { id: 'x'.repeat(40) }, new Set());
    expect('error' in result && result.error).toContain('64');
  });
});

describe('templateErrors and itemFieldsIn', () => {
  it('lists the fields a string refers to once each', () => {
    expect(itemFieldsIn('${{ item.id }} ${{item.name}} ${{ item.id }}')).toEqual(['id', 'name']);
  });

  it('allows item.id in a write scope and a guard path', () => {
    const step = defineStep({
      id: 'build',
      permissions: { fsRead: [], fsWrite: ['services/${{ item.id }}/**'], terminal: 'allow' },
      guards: [{ type: 'diff_within_scope', paths: ['services/${{ item.id }}/**'] }],
    });
    expect(templateErrors(step)).toEqual([]);
  });

  it('refuses another field in a write scope or a guard path', () => {
    const step = defineStep({
      id: 'build',
      permissions: { fsRead: [], fsWrite: ['${{ item.scope }}'], terminal: 'allow' },
      guards: [{ type: 'diff_within_scope', paths: ['${{ item.dir }}/**'] }],
    });
    const messages = templateErrors(step).join('\n');
    expect(messages).toContain('item.scope');
    expect(messages).toContain('permissions.fs.write');
    expect(messages).toContain('item.dir');
    expect(messages).toContain('guards.paths');
  });
});

describe('instantiate', () => {
  const template = defineStep({
    id: 'build',
    forEach: 'plan_items',
    dependsOn: ['plan'],
    goal: 'Build ${{ item.name }}',
    inputArtifacts: ['specs/${{ item.id }}.md'],
    outputs: ['out/${{ item.id }}.txt'],
    touches: ['src/${{ item.id }}/**'],
    permissions: { fsRead: [], fsWrite: ['src/${{ item.id }}/**'], terminal: 'allow' },
    guards: [{ type: 'diff_within_scope', paths: ['src/${{ item.id }}/**'] }],
  });

  it('fills the item into every templated field and drops for_each', () => {
    const step = instantiate(template, { id: 'sorting', name: 'Sorting' }, 'build-sorting');
    expect(step).toMatchObject({
      id: 'build-sorting',
      goal: 'Build Sorting',
      inputArtifacts: ['specs/sorting.md'],
      outputs: ['out/sorting.txt'],
      touches: ['src/sorting/**'],
      dependsOn: ['plan'],
    });
    expect(step.permissions?.fsWrite).toEqual(['src/sorting/**']);
    expect(step.guards[0]?.paths).toEqual(['src/sorting/**']);
    expect(step.forEach).toBeUndefined();
  });

  it('never fills an item field into a scope other than id', () => {
    const tricky = defineStep({
      id: 't',
      permissions: { fsRead: [], fsWrite: ['${{ item.scope }}'], terminal: 'allow' },
    });
    const step = instantiate(tricky, { id: 'a', scope: '**' }, 't-a');
    expect(step.permissions?.fsWrite).toEqual(['${{ item.scope }}']);
  });
});
