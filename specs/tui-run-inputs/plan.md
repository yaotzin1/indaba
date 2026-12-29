# Plan: `tui-run-inputs`

## Order of one start

A person answers the inputs, then reads the readiness report, then confirms (C-02). The command line checks the values
in `start`, after it parses the file and before it saves a confirmation or writes the run copy.

## Command line (`run-control`)

- A summary of a valid workflow carries `describeInputs` when the file declares inputs. Descriptions and string
  defaults are sanitised.
- `start` calls `resolveInputs` with the workflow's root. A problem refuses the start with `inputs_invalid`.
- The child receives `--input name=value` once for each line. More than 200 lines or 30000 characters are refused.

## Terminal Home

- The flow gets an `inputs` state that holds the pure form of `inputs-form.ts`.
- The declarations and the answers travel with `checking`, `readiness`, `requesting`, `confirming` and `fullAccess`,
  and are dropped with the flow.
- A refusal asks only the refused inputs again, with the earlier answer kept in the line. A refused input that the form
  does not know reopens the picker, because the file changed.
- `openStart`, which the workflow list uses, knows only an id. It lists the workflows first and continues with the one
  that has the id.

## Server and web page

- `POST /runs` checks the shape and the bounds of `inputs`; the command line alone checks the values.
- The Run panel gets an `inputs` view before `checking`. Only a field the person changed is sent.
- An `inputs_invalid` answer returns to that view with the values kept and a sentence under each refused field.
