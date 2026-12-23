# The desktop's data sync, as a reducer

What Happy's desktop app does to stay the same as the server, written in Delight
with all of its logic: which events change what, how text streams in, what is
read again when something was missed, and what happens to a message one sends.

```
(state, input) → state, effects
```

An input is an action of a view, an event of the feed, or the end of an effect.
An effect is a request, a timer, or stopping one. The reducer does nothing
itself, so it can be tested without a network, a clock or a UI.

```delight
/// A message sent shows at once, and one at a time goes to the server.
action send(agentId: String, id: String, text: String, mode: api.common.MessageMode) in sessions[agentId] as s {
  …
  s.messages[id] = { ...unknown(null), message, sending: { error: null } }
  start post(agentId, id, text, mode)
}

on api.events.MessageDelta(e) in sessions[e.agentId] as s {
  let held = s.messages[e.messageId] ?? unknown(e.runId)
  if held.status != "live" {
    return
  }
  let next = append(held, e, now)
  s.messages[e.messageId] = next
  if held.dirtySince == null and next.dirtySince != null {
    start missing(e.agentId, e.messageId)
  }
}

/// Text is missing and no whole copy brought it: history has it.
timer missing(agentId: String, messageId: String) after grace in sessions[agentId] as s {
  let held = s.messages[messageId]
  if held?.status == "live" and held.dirtySince != null {
    refresh(agentId)
  }
}
```

## The program

| File | What |
|---|---|
| [sync.delight](sync.delight) | The connection, the first read, and reading everything again when the server lost its journal |
| [catalog.delight](catalog.delight) | Projects, workspaces, bots, tasks, agents, questions and processes, each with a version |
| [sessions.delight](sessions.delight) | Open conversations: history, messages, runs, sending, drafts |
| [messages.delight](messages.delight) | One message while it streams |

Types, endpoints and events come from [the API spec](../api.delight): an event
handler knows what its event carries, and a `read` what its endpoint answers.

## What the language does for you

[reducer/](reducer) is the definition of the language, and
[generator/](generator) makes TypeScript of it. These rules are written once,
in [generator/runtime.ts](generator/runtime.ts), and hold for every program:

- **`resource`**: an update that does not follow the version held means one was
  missed, so the resource is read again. An older copy never replaces a newer one,
  and resources inside others go into tables of their own.
- **`read`**: asked for twice, it runs once more after it ends and not twice at
  once. With `replay`, events that came while it ran are applied after its
  answer, so an answer never takes away what is newer. When events were lost
  meanwhile, the answer is not used and it is read again.
- **`write … per x`**: one at a time for each `x`, in order.
- **`in table[key] as s`**: the handler only runs when the entry is there.
- **`fn`** is pure: it cannot read state or change it.
- Nothing is changed in place, and what did not change stays the same object, so
  a view can compare by identity.

A mistake is reported at its line of the program:

```
sessions.delight:245: `api.events.MessageDelete` is not declared …; did you mean `api.events.MessageDeleted`?
sessions.delight:144: Property 'more' does not exist on type 'MessageHistoryResponse'.
```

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
  quiet, the client must have exactly what the server has. `npm test` runs 303
  such sessions; 224,000 have passed.
- **Mistakes on purpose.** 26 mistakes were put into the program, one at a time.
  The checker reported all 11 of names and types; tests failed for 14 of the 15 in
  the logic. The other changes a time that nothing reads.

The simulation found mistakes that reading did not: a late answer that put
messages in another order, an exit of a process lost because it came while the
overview was read, a message a run took that the client had never heard of.

## Size

Lines without blanks and comments:

| | Lines |
|---|---:|
| The program (`*.delight`) | 668 |
| The code generated from it, without the API's types | 1,103 |
| The language (`reducer/`) | 283 |
| The generator and its runtime | 808 |

For this one program, the language costs more than it saves: 1,759 lines with
all of it. It pays from the second reducer on, or when the same program is to
run on another platform, which needs a generator and a runtime for it.

The desktop does this in `connectHappyAgent.ts`, about 9,000 lines that also do
much more, so the two sizes cannot be compared.

## What is not in it

Nothing in Happy uses this yet. The desktop also has: reactions, stickers and
forwards; attachments; placeholders for messages it cannot read; a window around
an old message; reading ahead; changing the mode of a conversation; answering
questions, stopping runs, and making or changing tasks, projects and workspaces;
terminals, files and secrets; the profiles of others; health checks; a stored
copy for a fast start; and the cloud's own events, such as channels.
