import { PermissionLevel, type QuickRunRequest, quickWorkflow } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { parseWorkflow, quickWorkflowText, WorkflowDocument, WorkflowParser } from '../src/index.js';

/** specs/quick-run, slice 2 (T-09): the text of a quick run parses, and reads back as the document it came from. */

function built(overrides: Partial<QuickRunRequest>): Readonly<Record<string, unknown>> {
  const result = quickWorkflow({
    stepId: 'quick-1',
    goal: 'Is it ready?',
    agents: [{ runner: 'claude-code' }],
    files: [],
    level: PermissionLevel.Read,
    write: [],
    ...overrides,
  });
  if (!('document' in result)) {
    throw new Error(`problems: ${JSON.stringify(result.problems)}`);
  }
  return result.document;
}

const HOSTILE = [
  'plain',
  'a: b',
  '- item',
  '# not a comment',
  'it\'s "quoted"',
  'yes',
  'null',
  '123',
  '{ flow: map }',
  '[1, 2]',
  '&anchor *alias',
  '!tag value',
  '|\n  block',
  'line one\nline two\n\n  indented',
  '%directive',
  '---',
  '...',
  ' leading and trailing ',
  'tab\there',
  'ünïcödé ✓',
];

describe('quickWorkflowText (AC-04, AC-07)', () => {
  it('starts with the supported version and reads back as the document', () => {
    const document = built({
      agents: [
        { runner: 'codex', model: 'gpt-x' },
        { runner: 'openclaw', model: 'b' },
      ],
    });
    const text = quickWorkflowText(document);
    expect(text.startsWith(`version: "${WorkflowParser.SUPPORTED_VERSION}"\n`)).toBe(true);
    const back = WorkflowDocument.parse(text).get([]);
    expect(back).toEqual({ version: WorkflowParser.SUPPORTED_VERSION, ...document });
  });

  it('parses as a debate step at read with every participant', () => {
    const workflow = parseWorkflow(
      quickWorkflowText(
        built({ agents: [{ runner: 'a', model: 'x' }, { runner: 'b' }], timeoutSeconds: 60 }),
      ),
    );
    const step = workflow.steps[0];
    expect(workflow.steps).toHaveLength(1);
    expect(step?.id).toBe('quick-1');
    expect(step?.consensusWith).toEqual(['agent2']);
    expect(step?.permissions?.level).toBe('read');
  });

  it('parses an edit step with its write globs and input files', () => {
    const workflow = parseWorkflow(
      quickWorkflowText(built({ level: PermissionLevel.Edit, write: ['src/**'], files: ['a.md'] })),
    );
    expect(workflow.steps[0]?.permissions?.fsWrite).toEqual(['src/**']);
  });

  it.each(HOSTILE)('keeps a hostile goal, model and path whole: %j', (value) => {
    const document = built({
      goal: value.trim() === '' ? `x${value}` : value,
      agents: [{ runner: 'openrouter', model: `m:${value.replace(/\s/g, '_')}` }],
      files: [`docs/${value.replace(/[\s/]/g, '_')}.md`],
    });
    const text = quickWorkflowText(document);
    expect(WorkflowDocument.parse(text).get([])).toEqual({
      version: WorkflowParser.SUPPORTED_VERSION,
      ...document,
    });
    expect(() => parseWorkflow(text)).not.toThrow();
  });
});
