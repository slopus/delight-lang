# Messenger

```delight
muted chats {
  for 1 hour, 8 hours, 7 days or until turned back on
  still notify about a mention
  still notify about a reply to you
  the app icon counts nothing else
}

to send a message {
  works offline, waits up to 1 day
  failed "Not sent"
}

message photo {
  photo is a picture
  caption is text, optional, at most 1000 characters

  the sender can edit caption
  preview "Photo"
  preview with caption "Photo: {caption}"
}
```

These lines are from **Porch**, a messenger with direct chats, groups and channels
that works offline. They are written in a small language (a DSL) for the state of
messaging apps: what a device keeps, shows and changes, and how several devices stay
in agreement. [Delight](../../README.md) checks the program and turns it into JSON.
An *implementor*, a program for iOS, Android or the web, reads that JSON and does it.

| Read | |
|---|---|
| [porch.delight](porch.delight) | the chat list, unread messages, what notifies, muting, drafts |
| [people.delight](people.delight) | the kinds of chat, and who can do what in them |
| [messages.delight](messages.delight) | what people send, deleted and disappearing messages |
| [changes.delight](changes.delight), [running.delight](running.delight) | what people do: offline, when it fails, and when two clash |
| [device.delight](device.delight) | what stays on the device, and for how long |
| [messenger/](messenger/README.md) | the language: its spec, grammar and checks |
| [by-hand/](by-hand/messenger.ts) | the same state layer in TypeScript, with tests |
| [porch.json](porch.json) | what an implementor reads |

## Next to the code

Sending a message takes these lines in the program:

```delight
to send a message {
  works offline, waits up to 1 day
  failed "Not sent"
}
```

By hand, the same promise is spread over a queue, its retries, a time limit and an
undo. This is about half of it, from [messenger.ts](by-hand/messenger.ts):

```ts
async #flush(chatId: string): Promise<void> {
  if (this.#busy.has(chatId)) return;
  this.#busy.add(chatId);
  try {
    for (let change; this.#connected && (change = this.#next(chatId)); ) {
      change.status = 'sending';
      change.tried = true;
      const { id, at, act } = change;
      try {
        const answer = await this.#server.send({ id, chatId, at, act });
        if ('n' in answer) Object.assign(change, { status: 'accepted', n: answer.n });
        else this.#fail(change);
        this.#waits.delete(chatId);
        this.#update();
      } catch {
        change.status = 'waiting';
        this.#later(chatId, () => this.#flush(chatId));
        return;
      }
    }
  } finally {
    this.#busy.delete(chatId);
  }
}

/** The next change to send. What was done to a message that failed waits with it. */
#next(chatId: string): Pending | undefined {
  const failed = this.#failed();
  return this.#state.pending.find((p) => p.chatId === chatId && p.status === 'waiting' && !failed.has(messageOf(p)));
}
```

Every line there prevents a bug that people know: a message sent twice, two messages
in the wrong order, a message that waits forever. The program does not mention them,
because no messenger wants them. The language's spec
[promises them once](messenger/README.md#what-every-messenger-does), for every
program.

## How much simpler

<!-- measure -->
| | Lines | Tokens |
|---|---:|---:|
| In Delight | 219 | 776 |
| By hand, in TypeScript | 947 | 10204 |
| **By hand / Delight** | **4.3x** | **13.1x** |
| The DSL's definition, written once | 743 | 5626 |
<!-- /measure -->

Tokens are the fairer number. The program puts one idea on a line, so its lines are
many and short.

- **The ratio is this large because the language knows one domain.** Its spec makes 26
  promises, such as "an ID is done once" and "read marks only move forward". Most of
  the code by hand keeps those promises. Very little of it is about Porch.
- **Some of the code is generic.** Fetching missed updates, sending in order, trying
  again and joining pages of history take about 1,500 tokens, 15% of the total. A sync
  library could provide them. Without them the ratio is 11.2x.
- **With an engine for messengers, it would be about 2x.** Most of the code by hand is
  such an engine. If a library supplied all of it, what is left is roughly
  [rules.ts](by-hand/rules.ts): the limits, rights and words, as in the program. It
  has 1,701 tokens, 2.2 times the program.
- **The code runs, and the DSL does not.** It needs an implementor, which is written
  once and then runs every messenger in this language.

## Why it is simpler

- **The program holds decisions, not mechanisms.** How long to wait is a decision.
  How to wait is not.
- **Each decision is in one place.** By hand, muting touches notifications, the
  number on the icon, the return of archived chats and a timer. In the program it is
  one block.
- **There are no IDs, versions or clocks.** `the latest wins` stands for a time on
  every change, a comparison wherever it is applied, and the same result in every
  order of arrival.

## What the checks catch

All of these are valid TypeScript, and an error here:

| Mistake | Code |
|---|---|
| A change that says nothing about being offline, or about failing | `needs-offline`, `needs-failed` |
| A kind of message with no short form for the chat list and notifications | `needs-preview` |
| A short form that shows a caption which may be missing | `maybe-missing` |
| Something that nobody has the right to do, or a right that nothing describes | `nobody-can`, `undescribed` |
| A group that its members cannot leave | `cannot-leave` |
| Two devices that can clash, and no rule for who wins | `needs-winner` |
| Two rules for the same clash | `duplicate` |
| `the first wins` for a change that waits offline and would nearly always lose | `first-offline` |
| Voice messages that stay on the device forever because nobody thought of it | `kept-forever` |
| "Ana is typing" that never ends | `never-ends` |
| A new kind of chat, and no word on whether it notifies | `needs-notify` |

Each is tested in [diagnostics.test.ts](diagnostics.test.ts). The checks do not
compare numbers, and they cannot tell whether a decision is wise.

## What an implementor still has to write

- **The engine**, once: the spec's 26 promises. We wrote a throwaway one that knows
  Porch only from `porch.json`. It is 244 dense lines, 7,704 tokens. It passes the
  23 tests written for the code by hand. We also gave both the same 24,000 random
  steps on four devices, with lost connections, lost answers and updates in any
  order. After each step they showed the same chats, gaps, notifications and icon
  numbers, and had sent the same requests.
- **The server.** It numbers changes, does each ID once and refuses what is not
  allowed. The tests use one in memory.
- **The edges**: storage on the device, the network, notifications of the system.
- **The screens.** A language such as [ui](../ui/README.md) can describe those.

That engine is about three quarters of the code by hand, and a production one would be
larger. For a single app on a single platform, the DSL saves little work. It pays off
with the second platform, where every device must follow the same rules, and with each
rule that changes after that.

## Best practices

**1. Promise once what every program would repeat.** The first question for each
line was: would any messenger say the opposite? Nobody wants a message sent twice, so
that is in the spec. Some do want archived chats to stay archived, so that is in the
program.

**2. Make the people who forget say it.** A messenger fails in the cases nobody
mentioned. So `to send a message` without a word about being offline is an error, and
`forever` is allowed but has to be written.

**3. Name the outcome, not the method.** `the latest wins` is something a product
manager can decide. "Last-writer-wins register with a client timestamp" is one way to
get it, and belongs to the implementor.

**4. Ask who, whose and since when.** Four readers who had never seen the language
went through drafts of this program. `edit a message` left them asking whose, and
became `edit their own message`. `photo files for 30 days` left them asking since when,
and became `pictures for 30 days after you last open them`. `the app icon counts only
those` was read as a rule for all chats, and became `counts nothing else`.

**5. Let whole phrases be the syntax.** `archived chats come back with a new message`
is one fixed phrase in the grammar. A setting such as `archive: autoReturn` is
shorter, but has to be looked up. Fixed phrases suit decisions with two or three
answers. Names and numbers stay free.

**6. Write rights as a ladder.** `members can`, `admins can also`, `owners can also`:
each step says only what it adds. Repeating a right from a lower step is an error, so
the ladder stays short and true.

**7. Put a failure next to what fails.** The words `"Not sent"` stand with sending.
Whoever adds a change sees at once that it needs them.

**8. Test the spec with a second implementation.** Pages of history that are still
loading while changes arrive, or an answer that arrives after the update it is about,
are easy to leave out of a spec. Two implementations that must agree after every
random step show what it left open. Here they found one: a page of history that is
ahead of the updates. The code by hand showed its newest message twice, and passed
all its tests.

### When not to use a DSL here

- **Chat is a small part of your app.** Comments under an article need no offline
  queue. Use a chat service or library, with its settings.
- **You need another model.** This language assumes a server that puts changes in
  order. End-to-end encrypted groups without one, or documents that several people
  write in at once, need different promises, not more words.
- **The state is not a messenger's.** For lists, forms and caches of any app, use a
  general language such as [`delight/store`](../../dsl/store/README.md). It says less
  per line, and fits more.
- **You have one platform and are still finding the product.** Change the code until
  the rules settle, then write them down.
