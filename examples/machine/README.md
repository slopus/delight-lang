# State machines

A small language for statecharts, which are state machines whose states can hold
other states, and one real program in it: a one-to-one video call. It covers
ringing, joining, reconnecting, mute, camera, screen sharing, and a phone call
that arrives in the middle of it all.

A state machine says which situations exist, and what leads from one to another.
Whatever is not written cannot happen. A video call needs that, because it is
easy to end up with the camera on after hanging up, or two calls ringing at once.

| | |
|---|---|
| [call.delight](call.delight) | the call, in the language |
| [machine/](machine/README.md) | the language: its spec, grammar and checks |
| [call.json](call.json), [call.yaml](call.yaml) | what an implementor reads |
| [by-hand/](by-hand/call.ts) | the same call in TypeScript |

A program names three kinds of work and leaves them to the app: an **effect** is
done at one moment, an **activity** goes on while a state is active, and a **task**
takes time and ends as `ok` or `failed`.

## An excerpt

The connection drops. Try to rejoin, waiting longer each time, and give up after
30 seconds:

```delight
state connected { on linkLost -> reconnecting }
state reconnecting {
  run rejoinRoom(callId) retry 5 every 1s up to 8s {
    ok -> connected
    failed -> ended(peer, reason: .lost)
  }
  after 30s -> ended(peer, reason: .lost)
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
link was lost. The DSL has no such line to forget: a timer belongs to its state.

## Measured

<!-- measure -->
| | Lines | Tokens |
|---|---:|---:|
| In Delight | 130 | 769 |
| By hand, in TypeScript | 291 | 2309 |
| **By hand / Delight** | **2.2x** | **3.0x** |
| The DSL's definition, written once | 275 | 2698 |
<!-- /measure -->

Tokens are the fairer number, since long lines cannot hide them.

This is about three times, not ten. There are two reasons:

- **The code by hand is good.** It already uses a union of states, not flags,
  so it is close to the machine it implements.
- **Most of the program is facts.** Nineteen events, fifteen effects, activities
  and tasks, and some forty transitions have to be said in any language. A DSL
  removes the wiring between facts, not the facts.

About a fifth of the code by hand (51 lines, 419 tokens) is generic:
[scope.ts](by-hand/scope.ts), which cancels timers and tasks and starts and stops
activities. Without it the ratio is 2.5x in tokens.

The two sides are not equal in one more way. **The TypeScript runs. The DSL needs
an implementor**, which is written once and then serves every machine.

## Why it is simpler

- **Leaving is written once.** `while sendCamera` starts and stops the camera.
  By hand, `activitiesOf` works out from the whole state what should be on.
- **Nesting shares ways out.** `on hangUp` is written once on `inCall` and holds
  in everything inside it.
- **Regions stay apart.** Muting while reconnecting needs no thought. By hand,
  each handler has to know which other parts to leave alone.
- **History is two words.** `back to active` restores mute, camera and sharing
  after a phone call.
- **It reads like the design.** Someone who does not program can check it.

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

TypeScript finds a misspelled state or a missing argument in good code by hand,
and so do the checks here. These it does not find, because the code is valid:

| Mistake | Code |
|---|---|
| A state that nothing leads to | `unreachable` |
| A state with no way out, that does not say so | `dead-end` |
| An event declared that no state handles | `unhandled` |
| A task whose failure nobody thought about | `outcome` |
| Waiting for inner states to finish that never do | `never-done` |
| Handling an event twice in one state, so the second is never taken | `ambiguous` |
| Jumping into the middle of another state | `unresolved` |

They are declared as data in [dsl.yaml](machine/dsl.yaml), and every one is tested
in [diagnostics.test.ts](diagnostics.test.ts).

Some mistakes are out of their reach. The checks do not follow a path, so two
states that lead only to each other count as reachable. They do not compare types
either, where TypeScript does better. The
[spec](machine/README.md#what-the-checks-cannot-see) has the whole list.

## What an implementor still writes

- **Once, for every machine:** an interpreter or a generator that keeps the
  active states, delivers events, and handles timers, tasks, retries and history.
  A throwaway interpreter made to test this example took 75 dense lines (1,882
  tokens). Together with the program that is more than the call by hand, so for a
  single machine the DSL saves no code. The gain comes with the next machine.
- **For each program:** the fifteen effects, activities and tasks, such as opening
  the camera. The code by hand needs the same ones, as its `Phone` interface.
- **The screen:** what each state looks like.

That interpreter and the code by hand were given the same 120,000 random steps:
events, waits and failing tasks. They asked the phone for the same things after
every step. In 30 steps they stopped two independent activities in a different
order; the spec now fixes that order.

## Best practices

**1. Make the invalid impossible to write, then check the rest.** A machine cannot
start in a `final` state, and a `final` state has no place for `on`. That is
grammar, so it needs no check and no message.

**2. Tie everything that lasts to what it lasts for.** There is no "stop" and no
"cancel" in the language:

```delight
state ringing(callId: String) {
  while ringback
  after 45s do cancelInvite(callId) -> ended(peer, reason: .noAnswer)
}
```

Look for pairs such as start and stop or open and close in your domain, and give
the pair one word.

**3. Put data where it is valid.** `ringing(callId: String)` has a call ID and
`inviting` has none, so nobody can use one too early. One big context with
optional fields brings the flags back.

**4. Ask for the unhappy path.** `run` needs both `ok` and `failed`. When people
often forget something, make leaving it out an error.

**5. Let people say "on purpose".** A state without a way out is usually a
mistake, and sometimes it is right, when an outer state leads out. `stays` says
so. One word in the source is better than a warning everyone learns to ignore.

**6. Name the work, do not describe it.** `effect logCall(peer: User, reason: Ending)`
has a name and types and nothing else. As soon as a DSL can say how, it becomes a
programming language with worse tools. Conditions stop at one comparison for the
same reason.

**7. Limit what a name can reach.** A transition can name a state inside its own,
next to it, or further out, never one inside another state. That keeps the inside
of a state free to change, and catches wrong targets without any special check.

**8. Decide the order, and write it down.** What happens first, `exit` or `do`?
Who sees an event first? Two implementors will differ unless the
[spec](machine/README.md#what-happens-in-order) says. A second implementation is
the quickest way to find what it forgot.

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
