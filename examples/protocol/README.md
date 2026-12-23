# Network protocol

```delight
message edit {
  1 based on version is a whole number
  2 position is a whole number
  3 removed characters is a whole number
  4 added text is text, at most 2000 characters

  every one arrives, in order
  at most 20 per second
  is sent before others
}

message cursor {
  1 position is a whole number
  2 selected characters is a whole number, optional

  only the latest matters
  at most 10 per second
}
```

People write one document together and see each other's cursors. These are two of the
messages between their app and the server, in a small language for network protocols.
[Delight](../../README.md) checks it and turns it into JSON. An *implementor* reads the JSON
and makes the client and the server.

| Read | |
|---|---|
| [document.delight](document.delight) | the stages of a connection: who may say what, and when |
| [requests.delight](requests.delight) | what the client asks, and what comes back |
| [messages.delight](messages.delight) | what each side says without waiting for an answer |
| [connection.delight](connection.delight) | when the connection is lost, or misused, and the numbers on the wire |
| [protocol/](protocol/README.md) | the language: its spec, grammar and checks |
| [by-hand/](by-hand) | the same protocol in TypeScript, with tests |
| [document.json](document.json), [document.yaml](document.yaml) | what an implementor reads |

## When the network drops

```delight
when the connection is lost {
  client tries again {
    after 1 second, doubling up to 30 seconds
    up to 50 percent sooner, at random
    at most 20 times
  }

  both sides continue where they stopped {
    within 5 minutes
    with at most 1000 messages waiting
  }

  otherwise, both sides start over
}
```

Edits made in the meantime wait, and each arrives once, in order. Of the cursor only the last
position is sent. Reactions are left out. If it takes too long, the app gets back the edits
that may not have arrived.

The program does not mention confirmations, sequence numbers or buffers. The language
[promises](protocol/README.md#what-a-program-can-count-on) those once, for every program.

## Next to the code

`cursor` is about as short by hand, in [protocol.ts](by-hand/protocol.ts):

```ts
cursor: {
  number: 13,
  body: record({ position: field(1, wholeNumber), selectedCharacters: optional(2, wholeNumber) }),
  arrives: 'latest',
  perSecond: 10,
},
```

But `arrives: 'latest'` only means something because an engine stands behind it. These are some
of the places in [session.ts](by-hand/session.ts) that make it true:

```ts
// The program sends one: it replaces the one before.
this.#latest.set(keyOf(name, body), { frame: loose, name, sentAt: null });

// It goes out when the limit has room.
for (const latest of this.#latest.values()) {
  if (latest.sentAt !== null || !this.#take(latest.name)) continue;
  latest.frame = { ...latest.frame, place: ++this.#lastLoose };
  latest.sentAt = Date.now();
  this.#connection.send(latest.frame);
}

// The other side drops one that is older than what it has.
if (place <= (this.#newest.get(key) ?? 0)) return;
this.#newest.set(key, place);
```

It is also sent again until it is confirmed, sent again on a new connection, and forgotten when
the stage changes.

## Measured

<!-- measure -->
| | Lines | Tokens |
|---|---:|---:|
| In Delight | 200 | 820 |
| By hand, in TypeScript | 1180 | 11284 |
| **By hand / Delight** | **5.9x** | **13.8x** |
| The DSL's definition, written once | 425 | 4199 |
<!-- /measure -->

**Most of that difference is an engine, not the language.** This is where the tokens by hand are:

| By hand | Lines | Tokens | Against Delight, in tokens |
|---|---:|---:|---:|
| The engine: [codec.ts](by-hand/codec.ts), [connection.ts](by-hand/connection.ts), [session.ts](by-hand/session.ts), [client.ts](by-hand/client.ts), [server.ts](by-hand/server.ts) | 1025 | 9739 | |
| This protocol: [protocol.ts](by-hand/protocol.ts) | 155 | 1545 | 1.9x |

The engine is 86% of the code. It reads the tables in `protocol.ts`, much as an implementor
reads the JSON, and another protocol could use nearly all of it. **Once you have such an engine, the
language is 1.9 times smaller, not ten.**

The code by hand runs. The Delight program needs an implementor, which is about as large as that
engine. It is written once for each platform, and then serves every protocol in this language.

## Why it is simpler

- **It says what a message needs, not how.** `every one arrives, in order`, `only the latest
  matters` and `some may be lost` each stand for a way to number, keep, resend and drop.
- **A limit says what to do at the limit.** At 20 per second an edit waits, a cursor is replaced
  and a reaction is left out. That follows from the promise, so nobody writes it.
- **Stages replace flags.** There is no `isSignedIn` to test before each message.
- **It can be read by someone who does not write TypeScript**, such as whoever builds the client for
  another platform. This may matter more than the size.

## What the checks catch

TypeScript accepts all of these:

| Mistake | Code |
|---|---|
| A request that says nothing about its answer, or about how it can fail | `no-answer`, `no-errors` |
| A message or request that no stage allows | `never-sent`, `never-asked` |
| A stage that nothing leads to, or that cannot be left | `unreachable`, `dead-end` |
| A number used twice, or used again after `is no longer used` | `number-reused` |
| Trying again for ever, without waiting, or all at the same moment | `no-limit`, `no-wait`, `no-jitter` |
| An answer in parts that can flood a slow reader | `no-pause` |
| A client that may send without a limit, or text of any length | `no-rate`, `no-size` |
| Two sides that can both end a stage, and so end up in different ones | `two-deciders` |
| A stage that changes with a message that may be lost | `uncertain-stage` |
| A broken rule that nobody decided about | `no-reaction` |

Every check is data in [dsl.yaml](protocol/dsl.yaml), and is tested in
[diagnostics.test.ts](diagnostics.test.ts). The checks cannot add up or follow a path. They do not
see a text that is larger than a whole message may be, or two stages that lead only to each other. The spec
[lists what they miss](protocol/README.md#what-the-checks-cannot-see).

## What an implementor still has to write

- **The engine**, once for each platform: bytes, confirmations, stages, limits, reconnecting.
- **The link**: a WebSocket or something like it. The code by hand stops at the same place.
- **What the app does**: checking a token, merging edits, storing the document. The protocol carries
  `based on version`, and does not say how two edits at one place are merged.

To see whether the JSON is enough, a second author wrote a throwaway interpreter from only the
[spec](protocol/README.md) and the JSON. It has 727 lines and 8,246 tokens, and knows no name
from this program. Then we connected it to the code by hand, each as client and as server.

- **On a steady link**, all four pairs got the same 100 random sessions, with cuts and long outages.
  The programs on both sides were told the same things, at the same hundredth of a second.
  Only the order among different kinds of events within one such moment was not compared.
- **On a link that loses 15%, repeats 10% and reorders**, in 100 more sessions, no edit arrived twice or
  out of order in any pair, and neither side thought the other had broken the rules.

This took several rounds. The second author found 32 places where the first spec was unclear. We settled
those in the spec, and changed both implementations to match. The interpreter does not support a
server that asks. The language allows one, but this program has none.

## Best practices

**1. Name the promise, not the mechanism.** People know whether each edit must arrive. They
should not have to choose an acknowledgement scheme. There are three promises here, and each settles
buffering, resending, limits and reconnecting together.

**2. Put the engine in the spec, and be exact.** A line such as `only the latest matters` is short because
[the spec](protocol/README.md#what-a-program-can-count-on) is long. What the program leaves out has to be
written somewhere, once.

**3. Let a second author build it from the spec alone.** That is how we learned that nobody had said which
stage a message belongs to while the stage is changing. Reading the spec again had not shown it.

**4. Remove what cannot work, instead of checking it.** A stage could first end with
`after 10 seconds -> any stage`. Two clocks never agree, so time can only close the connection.
Now the line is `closes after 10 seconds in this stage`, and the mistake cannot be written.

**5. Ask for the decision people forget.** A request must list its errors or say `cannot fail`. All six
broken rules must be named. A default would hide the question.

**6. Give what must never change its own place.** Names can be improved at any time. Numbers cannot, so
`numbers on the wire` is one list, and `number 16 is no longer used` keeps a retired number taken.

**7. Let strangers read it.** Three readers saw only the program. They asked whether `after 10 minutes` meant
idle time, and where `start over` leads. They took `goes last` for the order at closing time, so it became
`is sent after others`. Some still guess at that line.

## When not to use a DSL here

- **Requests and answers are all you need.** Use HTTP, and describe it with
  [`delight/api`](../../dsl/api/README.md).
- **You only need typed messages.** Protocol Buffers has numbered fields and generators for many
  languages. It says nothing about stages or promises, and you may not need those.
- **One team writes both sides in one language.** A table such as `protocol.ts` and one good engine are
  nearly as short, and they run.
- **You must match an existing protocol.** This language fixes its own bytes, so it cannot describe
  MQTT or someone else's format.
