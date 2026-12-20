import { roleOf, stepOf, WorkflowValidationError } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { parseWorkflow, workflowJsonSchema } from '../src/index.js';

// specs/context-selection, AC-01 and AC-02: the `context` block on roles and steps.

function problemsOf(yaml: string): string {
  try {
    parseWorkflow(yaml);
  } catch (error) {
    if (error instanceof WorkflowValidationError) {
      return error.problems.join('\n');
    }
    throw error;
  }
  throw new Error('Expected a validation error.');
}

const HEAD = `version: "1.0"
name: t
artifacts:
  spec: specs/a/SPEC.md
roles:
  writer: {runner: openrouter, model: m}
`;

const stepWith = (context: string, extra = ''): string =>
  `${HEAD}steps:
  - id: s
    role: writer
    goal: g
${extra}    context:
${context
  .split('\n')
  .map((line) => `      ${line}`)
  .join('\n')}
`;

describe('context on a step', () => {
  it('reads all three keys', () => {
    const w = parseWorkflow(
      stepWith('files: [a.md, "b/c.md#rules"]\ninline_artifacts: true\nmax_bytes: 4096'),
    );
    expect(stepOf(w, 's').context).toEqual({
      files: ['a.md', 'b/c.md#rules'],
      inlineArtifacts: true,
      maxBytes: 4096,
    });
  });

  it('leaves the keys it does not write absent, so a role can fill them', () => {
    const w = parseWorkflow(stepWith('files: [a.md]'));
    expect(stepOf(w, 's').context).toEqual({ files: ['a.md'] });
  });

  it('is absent when the step writes none, and a workflow without context is unchanged', () => {
    const w = parseWorkflow(`${HEAD}steps:\n  - {id: s, role: writer, goal: g}\n`);
    expect(stepOf(w, 's').context).toBeUndefined();
    expect(roleOf(w, 'writer').context).toBeUndefined();
  });

  it('takes an empty mapping as a context with every key inherited', () => {
    const w = parseWorkflow(`${HEAD}steps:\n  - {id: s, role: writer, goal: g, context: {}}\n`);
    expect(stepOf(w, 's').context).toEqual({});
  });

  it('interpolates an artifact in a file path', () => {
    const w = parseWorkflow(stepWith('files: ["${{ artifacts.spec }}#invariants"]'));
    expect(stepOf(w, 's').context?.files).toEqual(['specs/a/SPEC.md#invariants']);
  });

  it('is allowed on a debate step', () => {
    const w = parseWorkflow(`${HEAD}  judge: {runner: openrouter, model: m}
steps:
  - id: d
    role: writer
    consensus_with: [judge]
    goal: g
    context: {files: [a.md]}
`);
    expect(stepOf(w, 'd').context?.files).toEqual(['a.md']);
  });

  it('refuses a key it does not know, naming the path', () => {
    expect(problemsOf(stepWith('file: [a.md]'))).toContain(
      '$.steps[0].context.file is not a context setting',
    );
  });

  it.each([
    ['255', false],
    ['256', true],
    ['1048576', true],
    ['1048577', false],
    ['"big"', false],
    ['1.5', false],
    ['0', false],
    ['-1', false],
  ])('max_bytes %s is %s', (value, ok) => {
    const yaml = stepWith(`max_bytes: ${value}`);
    if (ok) {
      expect(stepOf(parseWorkflow(yaml), 's').context?.maxBytes).toBe(Number(value));
    } else {
      expect(problemsOf(yaml)).toContain('max_bytes must be a whole number from 256 to 1048576');
    }
  });

  it('refuses a files value that is not a list of strings', () => {
    expect(problemsOf(stepWith('files: a.md'))).toContain('files must be a list of strings');
    expect(problemsOf(stepWith('files: [1]'))).toContain('files[0] must be a string');
  });

  it.each([
    ['""', 'must be a project-relative file path'],
    ['"../x.md"', 'must be a project-relative file path'],
    ['"/etc/passwd"', 'must be a project-relative file path'],
    ['"#only-slug"', 'must be a project-relative file path'],
    ['"a.md#"', 'has an empty #heading-slug'],
  ])('refuses the path %s', (entry, message) => {
    expect(problemsOf(stepWith(`files: [${entry}]`))).toContain(message);
  });

  it('refuses inline_artifacts that is not a boolean', () => {
    expect(problemsOf(stepWith('inline_artifacts: "yes"'))).toContain(
      'inline_artifacts must be true or false',
    );
  });

  it('refuses a context that is not a mapping', () => {
    expect(problemsOf(`${HEAD}steps:\n  - {id: s, role: writer, goal: g, context: nope}\n`)).toContain(
      '$.steps[0].context must be a mapping',
    );
    expect(problemsOf(`${HEAD}steps:\n  - {id: s, role: writer, goal: g, context: [a]}\n`)).toContain(
      '$.steps[0].context must be a mapping',
    );
  });
});

describe('context and shell (AC-01)', () => {
  it('refuses it on a step that runs the shell runner, naming the step path', () => {
    const yaml = `${HEAD}steps:
  - id: s
    runner: shell
    commands: [echo hi]
    context: {files: [a.md]}
`;
    expect(problemsOf(yaml)).toContain('$.steps[0].context is not allowed on a shell step');
  });

  it('refuses it on a shell role', () => {
    const yaml = `version: "1.0"
name: t
roles:
  sh: {runner: shell, context: {files: [a.md]}}
steps:
  - {id: s, role: sh, commands: [echo hi]}
`;
    expect(problemsOf(yaml)).toContain('$.roles.sh.context is not allowed on a shell role');
  });

  it('refuses it on a step whose role runs the shell', () => {
    const yaml = `version: "1.0"
name: t
roles:
  sh: {runner: shell}
steps:
  - {id: s, role: sh, commands: [echo hi], context: {files: [a.md]}}
`;
    expect(problemsOf(yaml)).toContain('step "s".context is not allowed: its role "sh" runs shell commands');
  });
});

describe('context on a role (AC-02)', () => {
  it("reads the role's block and leaves the step's absent", () => {
    const w = parseWorkflow(`version: "1.0"
name: t
roles:
  writer: {runner: openrouter, model: m, context: {files: [r.md], max_bytes: 512}}
steps:
  - {id: s, role: writer, goal: g}
`);
    expect(roleOf(w, 'writer').context).toEqual({ files: ['r.md'], maxBytes: 512 });
    expect(stepOf(w, 's').context).toBeUndefined();
  });

  it('refuses a bad key or value in a role, naming the role path', () => {
    const yaml = `version: "1.0"
name: t
roles:
  writer: {runner: openrouter, model: m, context: {max_bytes: 1}}
steps:
  - {id: s, role: writer, goal: g}
`;
    expect(problemsOf(yaml)).toContain('$.roles.writer.context.max_bytes must be a whole number');
  });

  it('refuses an item placeholder in a role, which has no item', () => {
    const yaml = `version: "1.0"
name: t
roles:
  writer: {runner: openrouter, model: m, context: {files: ["d/\${{ item.id }}.md"]}}
steps:
  - {id: s, role: writer, goal: g}
`;
    expect(problemsOf(yaml)).toContain('a role cannot use');
  });
});

describe('context in a template (specs/step-fanout)', () => {
  const template = (field: string): string => `version: "1.0"
name: t
artifacts:
  items: items.json
roles:
  writer: {runner: openrouter, model: m}
steps:
  - {id: plan, role: writer, goal: p}
  - id: build
    role: writer
    goal: b
    for_each: items
    depends_on: [plan]
    context: {files: ["d/\${{ item.${field} }}.md"]}
`;

  it('allows any item field in a context path, since a read is confined and capped', () => {
    expect(stepOf(parseWorkflow(template('doc')), 'build').context?.files).toEqual(['d/${{ item.doc }}.md']);
  });

  it('refuses an item placeholder in a step that is not a template', () => {
    const yaml = `${HEAD}steps:\n  - {id: s, role: writer, goal: g, context: {files: ["d/\${{ item.id }}.md"]}}\n`;
    expect(problemsOf(yaml)).toContain('item');
  });
});

describe('the editor schema (AC-09)', () => {
  type Schema = {
    readonly anyOf?: readonly Schema[];
    readonly properties?: Readonly<Record<string, Schema>>;
    readonly additionalProperties?: boolean | Schema;
    readonly items?: Schema;
  };
  /** The object alternative of a nullable schema. */
  const objectOf = (schema: Schema | undefined): Schema | undefined =>
    schema?.properties !== undefined
      ? schema
      : schema?.anyOf?.find((entry) => entry.properties !== undefined);
  const root = workflowJsonSchema() as unknown as Schema;
  const rolesObject = root.properties?.['roles']?.anyOf?.find(
    (entry) => entry.additionalProperties !== undefined,
  );
  const stepsArray = root.properties?.['steps']?.anyOf?.find((entry) => entry.items !== undefined);

  it.each([
    [
      'a role',
      (): Schema | undefined =>
        (rolesObject?.additionalProperties as Schema | undefined)?.properties?.['context'],
    ],
    ['a step', (): Schema | undefined => stepsArray?.items?.properties?.['context']],
  ])('describes context on %s, with its three keys and no other', (_name, find) => {
    const object = objectOf(find());
    expect(Object.keys(object?.properties ?? {}).sort()).toEqual(['files', 'inline_artifacts', 'max_bytes']);
    expect(object?.additionalProperties).toBe(false);
  });
});

describe('the editor document (AC-09)', () => {
  const TEXT = `# the flow
version: "1.0"
name: demo
roles:
  coder:
    runner: openrouter   # an API runner
    model: m
steps:
  # the review
  - id: review    # keep me
    role: coder
    goal: Review it.
`;

  it('adds, reads back and removes context on a step and a role, keeping every comment', async () => {
    const { WorkflowDocument } = await import('../src/index.js');
    const doc = WorkflowDocument.parse(TEXT);
    doc.set(['steps', 0, 'context'], { files: ['rules/a.md#x'], max_bytes: 1024 });
    doc.set(['roles', 'coder', 'context'], { inline_artifacts: true });
    const text = doc.toString();
    for (const comment of ['# the flow', '# an API runner', '# the review', '# keep me']) {
      expect(text).toContain(comment);
    }
    const w = parseWorkflow(text);
    expect(stepOf(w, 'review').context).toEqual({ files: ['rules/a.md#x'], maxBytes: 1024 });
    expect(roleOf(w, 'coder').context).toEqual({ inlineArtifacts: true });
    expect(doc.problems()).toEqual([]);
    doc.remove(['steps', 0, 'context']);
    expect(parseWorkflow(doc.toString()).steps[0]?.context).toBeUndefined();
    expect(doc.toString()).toContain('# keep me');
  });

  it('reports a bad context value as a problem with its path', async () => {
    const { WorkflowDocument } = await import('../src/index.js');
    const doc = WorkflowDocument.parse(TEXT);
    doc.set(['steps', 0, 'context'], { max_bytes: 5 });
    expect(JSON.stringify(doc.problems())).toContain('context.max_bytes');
  });
});
