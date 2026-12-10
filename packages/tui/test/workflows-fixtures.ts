import type {
  RegistryEntryView,
  RegistryListResponse,
  RegistryRootView,
  RegistryScanResponse,
} from '@indaba/engine';
import type { RegistryControlPort, RegistryControlRefusal } from '../src/workflows-flow.js';

export const ROOT: RegistryRootView = {
  id: 'a'.repeat(16),
  name: 'app',
  folder: '/work/app',
  readable: true,
};
export const OTHER_ROOT: RegistryRootView = {
  id: 'b'.repeat(16),
  name: 'lib',
  folder: '/work/lib',
  readable: true,
};

export function entry(over: Partial<RegistryEntryView> = {}): RegistryEntryView {
  return {
    id: '1'.repeat(16),
    name: 'review',
    project: 'app',
    tags: [],
    hidden: false,
    path: 'review.workflow.ai.yml',
    rootId: ROOT.id,
    origin: 'scanned',
    validation: { state: 'valid' },
    removable: false,
    ...over,
  };
}

export const listing = (
  entries: readonly RegistryEntryView[],
  roots: readonly RegistryRootView[] = [ROOT, OTHER_ROOT],
): RegistryListResponse => ({ entries, roots, truncated: false });

export function refusal(code: string, message = 'refused'): RegistryControlRefusal {
  return Object.assign(new Error(message), { name: 'RegistryControlError', code });
}

export const scanReport = (over: Partial<RegistryScanResponse['reports'][number]> = {}) => ({
  rootId: ROOT.id,
  found: 3,
  added: 1,
  changed: 0,
  moved: 0,
  missing: 0,
  invalid: 0,
  truncated: false,
  recovered: false,
  ...over,
});

export interface FakeRegistry extends RegistryControlPort {
  readonly calls: string[];
  entries: RegistryEntryView[];
  fail: Error | undefined;
}

/** A port that records each call as text and answers from `entries`; `fail` makes the next call reject. */
export function fakeRegistry(entries: readonly RegistryEntryView[] = [entry()]): FakeRegistry {
  const fake: FakeRegistry = {
    calls: [],
    entries: [...entries],
    fail: undefined,
    list: async () => {
      fake.calls.push('list');
      return listing(fake.entries);
    },
    scan: async () => {
      fake.calls.push('scan');
      return { reports: [scanReport()] };
    },
    annotate: async (id, request) => {
      fake.calls.push(`annotate ${id} ${JSON.stringify(request)}`);
      if (fake.fail !== undefined) {
        throw fake.fail;
      }
      const found = fake.entries.find((e) => e.id === id) ?? entry();
      const next = {
        ...found,
        ...(request.hidden === undefined ? {} : { hidden: request.hidden }),
        ...(typeof request.name === 'string' ? { name: request.name } : {}),
      };
      fake.entries = fake.entries.map((e) => (e.id === id ? next : e));
      return next;
    },
    copy: async (id, request) => {
      fake.calls.push(`copy ${id} ${JSON.stringify(request)}`);
      return {
        entry: entry({ id: '2'.repeat(16), name: request.name ?? 'review-copy' }),
        toReview: ['the project name'],
      };
    },
    remove: async (id) => {
      fake.calls.push(`remove ${id}`);
      fake.entries = fake.entries.filter((e) => e.id !== id);
    },
    resolveRoot: async (request) => {
      fake.calls.push(`resolveRoot ${request.path}`);
      return {
        folder: `/resolved/${request.path}`,
        name: request.path,
        alreadyCovered: false,
        found: 2,
        atLeast: false,
      };
    },
    addRoot: async (request) => {
      fake.calls.push(`addRoot ${request.folder}`);
      return {
        root: { id: 'c'.repeat(16), name: 'extra', folder: request.folder, readable: true },
        alreadyCovered: false,
        report: scanReport({ found: 2, added: 2 }),
      };
    },
  };
  return fake;
}
