import type { InputProblemView, WorkflowInputView } from '@indaba/core';
import { type FormEvent, createElement as h, type ReactElement } from 'react';
import { messages } from '../messages.js';

/** What a person typed or picked, by input name. A field that was not touched has no entry. */
export type RawInputs = Readonly<Record<string, string>>;

/**
 * The answers as a start carries them: one list of lines for each input a person filled. A field left untouched, or
 * emptied again, is left out, so the input keeps its default (specs/tui-run-inputs, AC-11, AC-12).
 */
export function inputValues(
  inputs: readonly WorkflowInputView[],
  raw: RawInputs,
): Record<string, readonly string[]> {
  return Object.fromEntries(
    inputs.flatMap((input): [string, readonly string[]][] => {
      const text = Object.hasOwn(raw, input.name) ? (raw[input.name] ?? '') : '';
      if (text.trim() === '') {
        return [];
      }
      const lines = input.list ? text.split('\n').filter((line) => line.trim() !== '') : [text];
      // A choice the file no longer offers is not on the screen, so it is not sent either.
      const offered = input.type === 'choice' ? input.choices : undefined;
      const kept = offered === undefined ? lines : lines.filter((line) => offered.includes(line));
      return kept.length === 0 ? [] : [[input.name, kept]];
    }),
  );
}

const shownDefault = (input: WorkflowInputView): string =>
  Array.isArray(input.default) ? input.default.join(', ') : String(input.default);

function control(
  input: WorkflowInputView,
  value: string,
  onChange: (value: string) => void,
  describedBy: string,
): ReactElement {
  const common = {
    id: `input-${input.name}`,
    name: input.name,
    'aria-describedby': describedBy,
    onChange: (event: { readonly target: { readonly value: string } }) => onChange(event.target.value),
  };
  const choices = input.type === 'boolean' ? ['true', 'false'] : input.choices;
  if (input.type === 'choice' && input.list) {
    return h(
      'select',
      {
        ...common,
        multiple: true,
        value: value === '' ? [] : value.split('\n'),
        onChange: (event: { readonly target: HTMLSelectElement }) =>
          onChange([...event.target.selectedOptions].map((option) => option.value).join('\n')),
      },
      ...(input.choices ?? []).map((choice) => h('option', { key: choice, value: choice }, choice)),
    );
  }
  if (choices !== undefined) {
    return h(
      'select',
      { ...common, value },
      h(
        'option',
        { value: '' },
        input.hasDefault ? messages.actions.inputKeep(shownDefault(input)) : messages.actions.inputChoose,
      ),
      ...choices.map((choice) => h('option', { key: choice, value: choice }, choice)),
    );
  }
  const placeholder = input.hasDefault ? shownDefault(input) : undefined;
  if (input.list || input.limits.multiline === true) {
    return h('textarea', { ...common, value, rows: 4, placeholder });
  }
  return h('input', {
    ...common,
    type: 'text',
    value,
    placeholder,
    ...(input.type === 'number' ? { inputMode: 'decimal' as const } : {}),
  });
}

export interface InputsFormProps {
  readonly title: string;
  readonly inputs: readonly WorkflowInputView[];
  readonly values: RawInputs;
  readonly problems: readonly InputProblemView[];
  readonly onChange: (name: string, value: string) => void;
  readonly onSubmit: () => void;
  readonly onBack: () => void;
}

/** One field for every declared input, chosen by its type, before a run starts (specs/tui-run-inputs, AC-03). */
export function InputsForm(props: InputsFormProps): ReactElement {
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    props.onSubmit();
  };
  return h(
    'form',
    { className: 'run-inputs', onSubmit: submit, noValidate: true },
    h('h3', { tabIndex: -1, 'data-autofocus': 'inputs' }, props.title),
    h('p', { className: 'muted' }, messages.actions.inputsLead),
    // a refusal that belongs to no field on the page is still said
    ...props.problems
      .filter((p) => !props.inputs.some((input) => input.name === p.input))
      .map((p) => h('p', { key: p.input, className: 'run-input-problem', role: 'alert' }, p.message)),
    ...props.inputs.map((input) => {
      const problem = props.problems.find((p) => p.input === input.name);
      const hintId = `hint-${input.name}`;
      const problemId = `problem-${input.name}`;
      const hints = [
        input.description,
        input.list && input.type !== 'choice' ? messages.actions.inputOnePerLine : '',
        input.hasDefault ? messages.actions.inputDefault(shownDefault(input)) : messages.actions.inputNeeded,
      ].filter((hint) => hint !== '');
      return h(
        'div',
        { key: input.name, className: 'run-input' },
        h('label', { htmlFor: `input-${input.name}` }, input.name),
        h('p', { id: hintId, className: 'muted small' }, hints.join(' ')),
        control(
          input,
          Object.hasOwn(props.values, input.name) ? (props.values[input.name] ?? '') : '',
          (value) => props.onChange(input.name, value),
          problem === undefined ? hintId : `${hintId} ${problemId}`,
        ),
        problem === undefined
          ? null
          : h('p', { id: problemId, className: 'run-input-problem', role: 'alert' }, problem.message),
      );
    }),
    h(
      'div',
      { className: 'dialog-actions' },
      h('button', { type: 'submit', className: 'primary' }, messages.actions.inputsContinue),
      h('button', { type: 'button', onClick: props.onBack }, messages.actions.back),
    ),
  );
}
