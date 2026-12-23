# The desktop's data sync, as a reducer

What Happy's desktop app does to stay the same as the server, in 160 lines of
Delight. They say what is Happy's: what is read, which events change it, what is
sent. How it is done, such as merging streamed text or finding out that an event
was missed, is in a [library](library), written once.

```
(state, input) → state, effects
```

An input is an action of a view, an event of the feed, or the end of an effect.
An effect is a request, a timer, or stopping one. The reducer does nothing
itself, so it can be tested without a network, a clock or a UI.

```delight
opened sessions(agentId) of agents {
  context: api.usage.AgentContextUsage? = null from api.events.AgentContextUpdated

  read overview = api.agents.getAgentBootstrap(agentId) {
    agents <- agent
    agents <- subagents
    processes
    context
    transcript <- pending
  }

  timeline transcript: api.messages.Message in api.messages.Run {
    pages history(before) = api.messages.getMessages(agentId, before, limit: 100)
    delta api.events.MessageDelta
    …
    streams message => message.role == "agent"
    running run => run.status == "running"

    action send(id: String, text: String, mode: api.common.MessageMode) => {
      id, role: "user", createdAt: now, content: [{ type: "text", text }], …
    }
    write post = api.agents.sendMessage(agentId, id, text, mode, delivery: "queue")
  }
}
```

## The program

| File | What |
|---|---|
| [sync.delight](sync.delight) | What is read first, the config and the profile |
| [catalog.delight](catalog.delight) | Projects, workspaces, bots, tasks, agents, questions and processes |
| [sessions.delight](sessions.delight) | Conversations: messages, runs, drafts, and what one sends |

Types, endpoints and events come from [the API spec](../api.delight), so every
name and type is checked, and a mistake is reported at its line:

```
sessions.delight:29: Property 'pendng' does not exist on type 'AgentBootstrapResponse'. Did you mean 'pending'?
```

## The language

| Declaration | What the library does for it |
|---|---|
| `feed` | Follows the events. Reads everything first, and again when the server lost its journal. |
| `value` | One value, read again when an event says that it changed. |
| `resource` | Things with a version. An older copy never replaces a newer one; an update that does not follow the one held has it read again. `nested` ones go into tables of their own. `missed` says what to read when it cannot be read alone. |
| `table` | Values by key. `beside` a resource, reading one brings the other; `newest` lets it go only forward. |
| `opened` | What a view opens: read then, current while someone looks, read again if something was missed meanwhile. |
| `saved` | A field that is typed here. It is saved when typing pauses, and what comes from elsewhere does not replace what is being typed. |
| `timeline` | Messages in runs: streamed text put together, gaps found and read, older pages, messages that wait, and those one sends: at once on screen, one at a time to the server, sent again or discarded when refused. |
| `read` | A read by itself. |
| `state`, `on`, `view` | The program's own state, code for an event, and what a view asks. |

`agents <- subagents` puts that field of an answer into `agents`; alone, `context`
is the field of the same name. An event that comes during a read is applied again
after its answer when the answer has a cursor, and otherwise has it asked again
if it may be out of date. No program has to say so.

What no declaration can say belongs in the library, as TypeScript, with a name
in the language. There is one `opened` for a program so far.

| Library | What |
|---|---|
| [runtime.ts](library/runtime.ts) | The reducer: reads, writes, timers, replaying events |
| [resources.ts](library/resources.ts) | `resource` and `table` |
| [feed.ts](library/feed.ts) | `feed` and `value` |
| [opened.ts](library/opened.ts) | `opened`, `timeline` and `saved` |
| [streamed.ts](library/streamed.ts) | One message as its text streams in |

[reducer/](reducer) defines the language, and [generator/](generator) makes the
TypeScript that gives the library what a program declares.

## Use

```sh
npm run sync                        # generated/sync.ts from the program
node --test happy/sync/test/*.test.ts
RUNS=20000 node --test happy/sync/test/simulation.test.ts
```

```ts
const sync = connect(server);       // connect.ts; `server` asks and listens
sync.subscribe((state) => render(transcript(state, agentId)));
sync.act({ type: 'send', agentId, id, text, mode });
```

## How it is tested

- **The desktop's own model.** `happy-desktop/proofs` has a Lean model of
  streaming messages. All 391 of its traces give the same state here after
  every event, and so do its 200 cases of which version of an agent wins.
- **A bad network.** A simulated server works while events and answers are
  late, repeated, lost or refused, and the journal is lost. When things are
  quiet, the client must have exactly what the server has. `npm test` runs 304
  such sessions; 448,000 have passed.
- **Step by step**, for what the simulation meets too rarely.
- **Mistakes on purpose.** 41 were put into the program and the library, one at a
  time. The 14 of names and types were reported at their line, and tests failed
  for 26 of the other 27. The last changes a time that nothing reads.

## Size

Lines without blanks and comments:

| | Lines | |
|---|---:|---|
| The program (`*.delight`) | 160 | Happy's |
| The library | 790 | for any program |
| The generator | 621 | for any program |
| The language (`reducer/`) | 257 | for any program |

The first version had all of the logic in Delight: 668 lines, and 1,091 for the
rest. The total did not shrink. What did is what one writes and reads to change
what Happy syncs, and a rule such as how to find a missed event cannot be left
out or written differently in two places.

The desktop does this in `connectHappyAgent.ts`, about 9,000 lines that also do
much more, so the two sizes cannot be compared.

## What is not in it

Nothing in Happy uses this yet. The desktop also has: reactions, stickers and
forwards; attachments; placeholders for messages it cannot read; a window around
an old message; reading ahead; changing the mode of a conversation; answering
questions, stopping runs, and making or changing tasks, projects and workspaces;
terminals, files and secrets; the profiles of others; health checks; a stored
copy for a fast start; and the cloud's own events, such as channels.
