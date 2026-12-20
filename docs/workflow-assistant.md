# The workflow assistant

The assistant of `indaba ui` helps you change the workflow you have open by talking about it. You describe what you
want in words, and it proposes changes to the draft that you can read, accept or discard. It is optional, it is off
until you give it a profile, and it never saves a file, starts a run or changes a file on its own.

## Turn it on

The assistant needs at least one profile in `assistant.yml`, a file in the `indaba` folder of your user configuration
folder (the folder that `indaba ui` already uses for the folders you confirmed). The file lives outside every project,
so a project that arrives from somewhere else cannot carry a profile. Without a profile the panel says that the
assistant is off and how to turn it on.

```yaml
profiles:
  - name: local-claude
    kind: agent
    runner: acp
    agent: claude
  - name: cheap-service
    kind: service
    runner: openrouter
    model: google/gemini-2.5-flash
```

- A profile of kind `agent` is an agent you already use, started through its runner. The `agent` key names a preset
  or gives a `command` list for the `acp` runner.
- A profile of kind `service` is a model on a service, started through its runner with the `model` you name. The key of
  the service comes from the environment as for every runner, and `assistant.yml` has no place for it. A key that looks
  like a credential (`token`, `password`, `api_key` and similar) is a problem, and the message names the key without
  repeating its value.
- Names are letters, digits, `_` and `-`. A file with a problem turns the assistant off and the panel lists the
  problems.

Removing the profiles turns the assistant off again. A `assistant` section in a project's `indaba.config` is refused.

## Open the panel

Open a workflow in the editor and choose **Open the assistant**. The panel is available in the form, the graph and the
source view.

1. Choose a profile.
2. Choose whether to send the documentation pack: the workflow format, the catalog of runners and guards, the
   schema and two example workflows. **Show what the documentation pack holds** shows exactly that text.
3. Add documents if you want the assistant to read them: paste text with a name, or name a file of the project by its
   path. A path that leaves the project, a link that points outside it, a folder, a binary file and a very large file are refused.
4. Read where the content goes and confirm it. The panel names the agent or service, and says that your messages, the
   text of the draft, the pack and the documents you listed are sent there. A local agent needs the confirmation too.
   Changing the profile, the pack or the documents asks again.

## What the assistant answers

Each answer is one of four things.

- **A proposal.** A summary and a list of changes in plain words, each with the reason the assistant gives. The panel
  shows the draft as it would look, line by line, and lists any problem the result would have. A proposal that does
  not make a valid workflow cannot be accepted.
- **A question.** At most five per request, each with options, what each option leads to, a recommendation and what
  happens if you do not choose. You pick an option or answer in your own words.
- **An explanation.** Text only, nothing changes.
- **A refusal**, with the reason.

Every answer shows its tokens and cost when the tool reported them, and the word *unknown* when it did not.

## Accepting changes

You can accept all changes except the high-impact ones, accept the ones you ticked, or discard the proposal. The
accepted changes are applied to the draft through the same path as an edit in the form, so you can undo them and nothing
is saved until you save.

A change is **high-impact** when it changes what an agent may do or reach: its permission level, an MCP server, a
command that will run, the runner of a step, a guard that is removed or weakened, who decides a debate, or how a step is
isolated. High-impact changes are never part of accept all. Each is listed with the reason it counts, and you accept it
by itself. A change to `full` access says in words that the step's agent can change anything and run anything and nobody
approves it. Where a proposal adds a guard, the panel says what that guard checks and what it does not.

## What stays private

- The assistant runs at the `read` level, in an empty temporary folder, so it can read what you sent and nothing else.
- The server keeps no draft. The page sends the text of the draft with every request, and an accepted proposal comes
  back as edits for the page to apply.
- Indaba does not store the conversation. **Forget this conversation** ends the session and removes its temporary folder.
- Calls can be cancelled. A cancelled or failed call leaves the draft untouched and the panel says why.
- Logs and spans hold counts and the kind of profile, never text of a message, a document or a draft.

## Limits

The context sent in one request is limited, and a request over the limit is refused before it is sent. The pack is cut
to fit by leaving out the examples and then the schema, and the panel says which parts were left out. At most eight
sessions are open at a time.
