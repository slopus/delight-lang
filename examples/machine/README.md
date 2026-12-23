# State machines

```delight
state calling {
  knows person

  try to send the invitation
  on success -> ringing
  on failure -> ended as failed

  on hang up -> ended as hung up
}

state ringing {
  knows person, call id
  meanwhile, play the ringback tone

  on answered -> in call
  on declined -> ended as declined
  on hang up -> ended as hung up
  after 45 seconds -> ended as no answer

  at the end unless answered or declined, cancel the invitation
}
```

This is part of a video call, in a small language for state machines. A state
machine says which situations exist, and what leads from one to another. Whatever
is not written cannot happen. A call needs that, because it is easy to end up with
the camera on after hanging up, or with two calls ringing at once.

| | |
|---|---|
| [call.delight](call.delight) | the call, from dialling to hanging up |
| [talking.delight](talking.delight) | what goes on side by side while two people talk |
| [phone.delight](phone.delight) | the words: what a call hears, and what it can ask for |
| [machine/](machine/README.md) | the language: its spec, grammar and checks |
| [call.json](call.json), [call.yaml](call.yaml) | what an implementor reads |
| [by-hand/](by-hand/call.ts) | the same call in TypeScript |

## Next to the code

The connection drops. Try to get back, waiting longer each time, and give up after
30 seconds:

```delight
state reconnecting {
  try to get back into the room {
    at most 6 tries
    1 second apart, doubling up to 8 seconds
  }
  on success -> connected
  on failure -> ended as lost
  after 30 seconds -> ended as lost
}
```

By hand, this is a function, a branch where events arrive, a flag, and a scope
that cancels the timer and the request:

```ts
function reconnect({ callId, peer }: LiveState): void {
  updateLive({ reconnecting: true });
  const lost = () => enterEnded(peer, 'lost');
  link.run(
    (signal) => phone.rejoinRoom(callId, signal),
    () => {
      link.end();
      updateLive({ reconnecting: false });
    },
    lost,
    { times: 5, waitMs: 1_000, maxWaitMs: 8_000 },
  );
  link.after(30_000, lost);
}

// where events arrive:
if (event.type === 'linkLost') {
  if (!live.reconnecting) reconnect(live);
  return;
}
```

If `link.end()` is missing, a call that recovered still ends 30 seconds after the
link was lost. The DSL has no such line to forget: a time limit belongs to its
state.

## Measured

<!-- measure -->
| | Lines | Tokens |
|---|---:|---:|
| In Delight | 202 | 746 |
| By hand, in TypeScript | 286 | 2302 |
| **By hand / Delight** | **1.4x** | **3.1x** |
| The DSL's definition, written once | 309 | 3067 |
<!-- /measure -->

Tokens are the fairer number. The program is written to be read, with one idea per
line and room between groups, so it has many short lines. A name of three words
also counts as three tokens.

This is about three times, not ten. There are two reasons:

- **The code by hand is good.** It already uses a union of states, not flags,
  so it is close to the machine it implements.
- **Most of the program is facts.** Eighteen events, sixteen pieces of work and
  thirty-nine transitions have to be said in any language. A DSL removes the wiring
  between facts, not the facts.

About a fifth of the code by hand (49 lines, 410 tokens) is generic:
[scope.ts](by-hand/scope.ts), which cancels timers and tasks and starts and stops
activities. Without it the ratio is 2.5x in tokens.

The two sides are not equal in one more way. **The TypeScript runs. The DSL needs
an implementor**, which is written once and then serves every machine.

## Why it is simpler

- **Leaving is written once.** `meanwhile, send the camera picture` starts and stops
  the camera. By hand, `activitiesOf` works out from the whole state what should be
  on.
- **Nesting shares ways out.** `on hang up` is written once in `in call` and holds in
  everything inside it.
- **Parts stay apart.** Muting while reconnecting needs no thought. By hand, each
  handler has to know which other parts to leave alone.
- **Memory is two words.** `back to sending` restores the microphone, the camera and
  sharing after a phone call.
- **Nobody passes values along.** A state knows a person and a call ID, and they
  arrive by name.

## Flags, a reducer or a machine

**Flags.** Most calls start as `isRinging`, `isConnected`, `isReconnecting`,
`isOnHold`, `isMuted`, `isSharing`. Six flags make 64 combinations, and most of
them mean nothing: ringing and on hold, reconnecting but not connected. Every
handler has to keep them apart, and nothing says when one is missed.

**A reducer** is a function from a state and an event to the next state. It puts
all changes in one place and is easy to test. It does not say which events make
sense when, and time is outside it: timers, requests and their cancellation live
elsewhere, and have to be kept in step with the state. The example
`examples/events` is about reducers.

**A machine** makes the situation come first. An event means something only in a
state that handles it, and timers, tasks and activities end with their state.

The rule:

> - Do the values change **independently**, each valid with all the others? Use
>   plain values, such as two checkboxes.
> - Does every event mean **the same thing whenever** it arrives, and is the data
>   what matters? Use a reducer, such as for a cart, a document or a list of
>   messages.
> - Does what an event means **depend on what is going on**, or must something
>   stop when that ends? Use a machine, such as for a call, a payment, a login or
>   a player.

A sign that you have outgrown flags: you write `if (isA && !isB && !isC)`. A sign
that you have outgrown a reducer: it starts with a `switch` on `state.status`, or
an effect has to ask whether its answer is still wanted.

They work together. In this program the machine decides whether there is a call,
and a reducer could keep its chat messages.

## What the checks catch

TypeScript finds a misspelled state in good code by hand, and so do the checks
here. These it does not find, because the code is valid:

| Mistake | Code |
|---|---|
| A state that nothing leads to, or a part no state uses | `unreachable` |
| A state with no way out, that does not say so | `dead-end` |
| An event that no state handles | `unhandled` |
| A try whose failure nobody thought about | `outcome` |
| Handling an event twice in one state, so the second is never taken | `ambiguous` |
| Comparing a speed in one unit with a limit in another | `unit` |
| Jumping into the middle of another state | `unresolved` |

They are declared as data in [dsl.yaml](machine/dsl.yaml), and every one is tested
in [diagnostics.test.ts](diagnostics.test.ts).

Some mistakes are out of their reach, because the checks do not follow a path. Two
states that lead only to each other count as reachable. A state may know a value
that one of the ways in does not bring, which TypeScript would find. The
[spec](machine/README.md#what-the-checks-cannot-see) has the whole list.

## What an implementor still writes

- **Once, for every machine:** an interpreter or a generator that keeps the active
  states, delivers events, finds values by name, and handles time limits, tries and
  memory. A throwaway interpreter made to test this example took 78 dense lines
  (1,949 tokens). Together with the program that is more than the call by hand, so
  for a single machine the DSL saves no code. The gain comes with the next machine.
- **For each program:** the sixteen pieces of work, such as opening the camera. The
  code by hand needs them too, as its `Phone` interface.
- **The screen:** what each state looks like.

That interpreter and the code by hand were given the same 120,000 random steps:
events, waits and failing tries. They asked the phone for the same things in the
same order after every step.

## Best practices

**1. Write the program before the grammar.** This language had a first version that
was exact and hard to read:

```
on hangUp do cancelInvite(callId) -> ended(peer, reason: .hungUp)
```

The second one began as a text file that was a pleasure to read. The grammar came
after, and had to fit it.

**2. Let someone read it who has never seen it.** Give them only the program and ask
what it does. Four readers did this here. They found that `try again up to 3 times`
can mean three or four, so it became `at most 4 tries`. They found one phrase used
for two different callers, so now one is `decline the call` and the other `turn the
other caller away`.

**3. Do not pass along what is already known.** `ringing` knows a call ID, so
`cancel the invitation` needs no argument. What the work needs is written once, in
[phone.delight](phone.delight). In the AST every name is there.

**4. Tie everything that lasts to what it lasts for.** There is no "stop" and no
"cancel the timer" in the language. `meanwhile` and `after` end with their state.
Look for pairs such as start and stop or open and close in your domain, and give the
pair one word.

**5. Name parts instead of nesting them.** `at the same time { connection media }`
fits on a screen, and each part is read on its own. Written in place, they would be
seven levels deep.

**6. Tell the story first, and put the words last.** A reader wants to know what
happens in a call before seeing a list of its eighteen events.

**7. Ask for the unhappy path, and let people say "on purpose".** `try to` needs both
`on success` and `on failure`. A state without a way out has to say `stays`. When
people often forget something, make leaving it out an error, with a word for when it
is right.

**8. Decide the order, and write it down.** What happens first, leaving a state or
the work of the transition? Two implementors will differ unless the
[spec](machine/README.md#what-happens-in-order) says. A second implementation is the
quickest way to find what it forgot.

## When not to use a DSL here

- **There is one small machine.** Three states and no timers are a union type and
  a `switch`.
- **There is one platform, and a library you like.** A statechart library such as
  XState has nesting, history and timers, and it runs. A DSL is worth it when
  several platforms share the machine, when people who do not write code read it,
  or when you want your own checks.
- **The work is mostly calculation.** If the interesting part is inside the
  effects, the machine around them says little.
- **The states are data.** When users define their own workflows, store them in a
  database, not in source files.
