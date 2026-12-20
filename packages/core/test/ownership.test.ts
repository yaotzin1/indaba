import { describe, expect, it } from 'vitest';
import {
  BoardKind,
  buildDigest,
  ENGINE_ONLY_KINDS,
  MAX_REQUESTS_PER_CALL,
  mayRoleChangePath,
  ownerOf,
  ownershipIntentInstruction,
  parseContestDecision,
  parseIntent,
  parseOwnerAnswer,
  RunBoard,
  roleOwnsPath,
} from '../src/index.js';

const clock = { now: () => new Date(Date.UTC(2026, 11, 19, 12, 0, 0)) };

describe('owned-path matching (workflow/ownership)', () => {
  const owners = {
    core: ['src/core/**', 'src/shared/types.ts'],
    contracts: ['contracts/', 'api/*.proto'],
  };

  it('matches concrete files against globs, folders, and literal paths in declaration order', () => {
    expect(ownerOf('src/core/engine.ts', owners)).toBe('core');
    expect(ownerOf('src/core/sub/file.ts', owners)).toBe('core');
    expect(ownerOf('./src/shared/types.ts', owners)).toBe('core');
    expect(ownerOf('src\\core\\win.ts', owners)).toBe('core');
    expect(ownerOf('contracts/orders.yaml', owners)).toBe('contracts');
    expect(ownerOf('api/orders.proto', owners)).toBe('contracts');
    // Does not falsely match non-matching glob extension on a concrete file.
    expect(ownerOf('api/readme.md', owners)).toBeUndefined();
    expect(ownerOf('src/plugins/sort.ts', owners)).toBeUndefined();
  });

  it('matches glob and directory intents using shared overlap rules', () => {
    expect(ownerOf('src/core/', owners)).toBe('core');
    expect(ownerOf('src/core/*.ts', owners)).toBe('core');
    expect(ownerOf('api/', owners)).toBe('contracts');
    expect(ownerOf('src/plugins/**', owners)).toBeUndefined();
  });

  it('rejects absolute, empty, and traversal paths', () => {
    expect(ownerOf('', owners)).toBeUndefined();
    expect(ownerOf('/etc/passwd', owners)).toBeUndefined();
    expect(ownerOf('../src/core/a.ts', owners)).toBeUndefined();
    expect(ownerOf('src/core/../other.ts', owners)).toBeUndefined();
    expect(ownerOf('C:/src/core/a.ts', owners)).toBeUndefined();
  });

  it('checks roleOwnsPath and mayRoleChangePath including overlapping owners', () => {
    const overlapping = {
      core: ['src/core/**'],
      lead: ['src/core/public/**'],
    };
    expect(roleOwnsPath('core', 'src/core/public/api.ts', overlapping)).toBe(true);
    expect(roleOwnsPath('lead', 'src/core/public/api.ts', overlapping)).toBe(true);
    expect(roleOwnsPath('plugin', 'src/core/public/api.ts', overlapping)).toBe(false);
    expect(roleOwnsPath(undefined, 'src/core/public/api.ts', overlapping)).toBe(false);

    expect(mayRoleChangePath('core', 'src/core/public/api.ts', overlapping)).toBe(true);
    expect(mayRoleChangePath('lead', 'src/core/public/api.ts', overlapping)).toBe(true);
    expect(mayRoleChangePath('plugin', 'src/core/public/api.ts', overlapping)).toBe(false);
    expect(mayRoleChangePath('plugin', 'src/plugins/sort.ts', overlapping)).toBe(true);
  });
});

describe('parseIntent REQUEST lines (mesh/intent)', () => {
  it('ignores REQUEST lines when owners are not provided', () => {
    const parsed = parseIntent('plugin', 'INTENT src/plugins/a.ts\nREQUEST core: export Hook type');
    expect(parsed.intent.paths).toEqual(['src/plugins/a.ts']);
    expect(parsed.intent.requests).toBeUndefined();
    expect(parsed.ignored).toBe(1);
    expect(parsed.ignoredRequests).toBeUndefined();
  });

  it('parses valid REQUEST lines, ignores unknown or self owners, and enforces the 5-request cap', () => {
    const lines = [
      'INTENT src/plugins/a.ts',
      'REQUEST core: add hook 1',
      'REQUEST core: add hook 2',
      'REQUEST contracts: add field 3',
      'REQUEST core: add hook 4',
      'REQUEST core: add hook 5',
      'REQUEST core: overflow 6',
      'REQUEST unknown: should ignore',
      'REQUEST plugin: self request ignored',
      'REQUEST core:   ',
    ].join('\n');
    const parsed = parseIntent('plugin-step', lines, {
      owners: ['core', 'contracts', 'plugin'],
      stepRole: 'plugin',
    });
    expect(parsed.intent.requests).toHaveLength(MAX_REQUESTS_PER_CALL);
    expect(parsed.intent.requests?.[0]).toEqual({ owner: 'core', text: 'add hook 1' });
    expect(parsed.intent.requests?.[2]).toEqual({ owner: 'contracts', text: 'add field 3' });
    expect(parsed.ignoredRequests).toBe(4);
    expect(parsed.ignored).toBe(4);
  });
});

describe('parseOwnerAnswer, parseContestDecision, and ownershipIntentInstruction', () => {
  it('parses well-formed rejections with REJECT and INSTEAD', () => {
    const answer = parseOwnerAnswer(
      'REJECT: Core does not expose internal state.\nINSTEAD: Register a callback via registerHook().',
    );
    expect(answer).toEqual({
      kind: 'rejected',
      reason: 'Core does not expose internal state.',
      instead: 'Register a callback via registerHook().',
    });
  });

  it('treats missing INSTEAD, missing REJECT, empty values, or blank replies as unreadable', () => {
    expect(parseOwnerAnswer('')).toEqual({ kind: 'unreadable' });
    expect(parseOwnerAnswer('   \n  ')).toEqual({ kind: 'unreadable' });
    expect(parseOwnerAnswer('REJECT: no alternative given')).toEqual({ kind: 'unreadable' });
    expect(parseOwnerAnswer('INSTEAD: do something else')).toEqual({ kind: 'unreadable' });
    expect(parseOwnerAnswer('REJECT:\nINSTEAD: valid')).toEqual({ kind: 'unreadable' });
    expect(parseOwnerAnswer('REJECT: valid\nINSTEAD:   ')).toEqual({ kind: 'unreadable' });
  });

  it('treats non-empty non-rejection text as changed', () => {
    expect(parseOwnerAnswer('Added export Hook to src/core/hooks.ts.')).toEqual({ kind: 'changed' });
  });

  it('parses CONTEST lines and defaults other replies to accepting the rejection', () => {
    expect(parseContestDecision('ACCEPT')).toEqual({ contest: false });
    expect(parseContestDecision('CONTEST:   ')).toEqual({ contest: false });
    expect(parseContestDecision('CONTEST: registerHook is private and cannot be imported.')).toEqual({
      contest: true,
      reason: 'registerHook is private and cannot be imported.',
    });
  });

  it('builds owned-paths intent instruction excluding the step own role', () => {
    const text = ownershipIntentInstruction({ core: ['src/core/**'], contracts: ['api/*.proto'] }, 'core');
    expect(text).toContain('contracts owns: api/*.proto');
    expect(text).not.toContain('core owns:');
    expect(text).toContain('REQUEST <owner role>:');
    expect(ownershipIntentInstruction({ core: ['src/core/**'] }, 'core')).toBe('');
  });
});

describe('RunBoard engine-only ownership kinds (AC-16)', () => {
  it('always records engine-only entries even after the board hits maxEntries, and excludes them from digests', () => {
    const board = new RunBoard({
      traceId: 'trace-1',
      workflow: 'wf',
      clock,
      limits: { maxEntries: 1 },
    });
    expect(
      board.post({
        stepId: 'a',
        attempt: 1,
        source: 'agent',
        sender: 'a',
        kind: BoardKind.Note,
        text: 'agent note 1',
      }),
    ).toBeDefined();
    // Second agent note hits the entry cap.
    expect(
      board.post({
        stepId: 'a',
        attempt: 1,
        source: 'agent',
        sender: 'a',
        kind: BoardKind.Note,
        text: 'agent note 2',
      }),
    ).toBeUndefined();
    expect(board.isFull()).toBe(true);

    // Engine-written change_request and request_answer still succeed past the cap.
    const req = board.post({
      stepId: 'a',
      attempt: 1,
      source: 'engine',
      sender: 'a',
      kind: BoardKind.ChangeRequest,
      text: 'to core: add hook',
    });
    const ans = board.post({
      stepId: 'a',
      attempt: 1,
      source: 'engine',
      sender: 'core',
      kind: BoardKind.RequestAnswer,
      text: '#3 core -> accepted: added hook',
    });
    expect(req).toBeDefined();
    expect(ans).toBeDefined();

    // Agent source cannot post engine-only kinds.
    expect(
      board.post({
        stepId: 'a',
        attempt: 1,
        source: 'agent',
        sender: 'a',
        kind: BoardKind.ChangeRequest,
        text: 'forged request',
      }),
    ).toBeUndefined();

    board.settle({ stepId: 'a', attempt: 1, outcome: 'accepted' });

    // Digest never includes change_request or request_answer even if requested.
    const digest = buildDigest(board, {
      forStep: 'b',
      steps: ['a'],
      kinds: [BoardKind.Note, ...ENGINE_ONLY_KINDS],
      maxChars: 4000,
    });
    expect(digest.text).toContain('agent note 1');
    expect(digest.text).not.toContain('add hook');
    expect(digest.text).not.toContain('accepted');

    // Replay preserves both fullness and engine-only entries.
    const replayed = RunBoard.replay(board.records(), {
      traceId: 'trace-1',
      workflow: 'wf',
      clock,
      limits: { maxEntries: 1 },
    });
    expect(replayed.isFull()).toBe(true);
    expect(replayed.entries({ kinds: [BoardKind.ChangeRequest, BoardKind.RequestAnswer] })).toHaveLength(2);
  });
});
