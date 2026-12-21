import { isWorkflowName } from '@indaba/core';
import { type FormEvent, createElement as h, type ReactElement, useState } from 'react';
import { messages } from '../messages.js';
import { SourceScreen, type SourceScreenProps } from './SourceScreen.js';

const m = messages.newWorkflow;

export type NewWorkflowProps = Omit<SourceScreenProps, 'workflowId' | 'draft'>;

/** A workflow from a goal (specs/assistant-goal-first): first its name, then the editor of a draft that is no file yet. */
export function NewWorkflow(props: NewWorkflowProps): ReactElement {
  const [typed, setTyped] = useState('');
  const [name, setName] = useState<string | undefined>(undefined);
  const [refused, setRefused] = useState(false);
  if (name !== undefined) {
    return h(SourceScreen, { ...props, workflowId: '', draft: { name } });
  }
  const start = (event: FormEvent): void => {
    event.preventDefault();
    if (isWorkflowName(typed.trim())) {
      setName(typed.trim());
    } else {
      setRefused(true);
    }
  };
  return h(
    'div',
    null,
    h('h2', { id: 'page-title' }, m.title),
    h(
      'form',
      { className: 'panel new-workflow', onSubmit: start },
      h('p', null, m.lead),
      h('label', { htmlFor: 'new-workflow-name' }, m.name),
      h('input', {
        id: 'new-workflow-name',
        type: 'text',
        value: typed,
        spellCheck: false,
        autoComplete: 'off',
        autoFocus: true,
        'aria-describedby': 'new-workflow-help',
        onChange: (event: { readonly target: { readonly value: string } }) => {
          setTyped(event.target.value);
          setRefused(false);
        },
      }),
      h('p', { id: 'new-workflow-help', className: 'muted small' }, m.nameHelp),
      refused ? h('p', { className: 'save-status fail', role: 'alert' }, m.badName) : null,
      h('button', { type: 'submit', className: 'primary', disabled: typed.trim() === '' }, m.start),
    ),
  );
}
