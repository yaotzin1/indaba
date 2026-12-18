# Specification: a debate stops when a participant cannot run (`debate-participant-failed`)

> **Status**: Draft (2026-12-18); implemented with the change that adds this file.
> **Stage entry**: 1
> **Semver impact**: major, a minor below 1.0, because the outcomes of a debate gain a member and a debate that
> went on now stops.

## 1. The problem

A participant whose runner failed was recorded as an ordinary `CRITIQUE` holding the whole error. The debate went on
although agreement could not be reached, ended as `max_rounds_exceeded`, which hides the cause, and the error, with its
paths and stack traces, was put into the prompts of the other participants.

## 2. User stories

- **US-01.** As a person running a debate, I am told at once which participant could not run and why.
- **US-02.** As a person paying for a debate, I do not pay for rounds that cannot reach agreement.

## 3. Acceptance criteria

- [ ] AC-01 A participant's turn that fails is tried once more, at once. A second try that succeeds is the participant's
  message, and nothing else changes.
- [ ] AC-02 A turn that fails twice is recorded as a message of that participant which says that it could not take part
  and gives one line of the error: its last line that is not empty, cut to 300 characters.
- [ ] AC-03 When the quorum cannot be reached by the participants that have not failed in this round, the debate stops at
  once with the outcome `participant_failed`: no later participant is called. Under `consensus` one failed participant
  is enough; under `majority` the debate goes on while more than half of all participants can still agree.
- [ ] AC-04 A failed message is never an agreement and never counts for repetition detection.
- [ ] AC-05 A debate that was cancelled is not retried.
- [ ] AC-06 A step whose debate ends as `participant_failed` does not ask its arbiter and records no ruling. Its message
  names each failed participant with its line.
- [ ] AC-07 The full error stays out of the transcript, the board and every prompt.

## 4. Non-goals

- Asking a person to repair the problem and continue is a later feature.
- Telling errors that a retry can fix from those it cannot.

## 5. Behaviour on failure

The step ends as any other debate without a result does.

## 6. Security and data handling

The line that is kept is untrusted text. It is redacted and cleaned where other messages are.

## 7. Where it lives

`@indaba/core`: the message, the participant and the consensus arbiter. `@indaba/engine`: the debate step.

## Artifacts not written

- `plan.md`: the change is small.
- `tasks.md`: section 3 is the list of work.
- `data-model.md`: one optional field on a message.
- `events.md`: the existing attribute `indaba.consensus.outcome` carries the new value.
- `research.md`: no dependency is added.
