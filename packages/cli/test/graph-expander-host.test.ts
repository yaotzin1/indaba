import { AdjudicatorRegistry, type GraphExpander, noopLogger, SimpleEventDispatcher } from '@indaba/core';
import { GuardRegistry } from '@indaba/engine';
import { RunnerRegistry } from '@indaba/runners';
import { describe, expect, it } from 'vitest';
import { RegistryPluginHost } from '../src/index.js';

// specs/step-fanout, AC-08: a plugin registers a graph expander through the host, as it registers a runner or a guard.

const expander = (name: string): GraphExpander => ({ name, expand: async () => null });

function host(): RegistryPluginHost {
  return new RegistryPluginHost(
    new RunnerRegistry(),
    GuardRegistry.withDefaults(),
    new SimpleEventDispatcher(),
    new AdjudicatorRegistry(),
    noopLogger,
  );
}

describe('registerGraphExpander', () => {
  it('has none until a plugin registers one', () => {
    expect(host().registeredGraphExpanders()).toEqual([]);
  });

  it('keeps every expander in registration order', () => {
    const h = host();
    h.registerGraphExpander(expander('first'));
    h.registerGraphExpander(expander('second'));
    expect(h.registeredGraphExpanders().map((e) => e.name)).toEqual(['first', 'second']);
  });
});
