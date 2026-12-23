# `actors`: things that own what they remember

An actor is one independent thing, such as one lot in an auction. Only it can
change what it remembers. It does one thing at a time, and it talks to others only
by messages. A program says which kinds of actor there are and what each does with
a message. How they run, and on which machines, is up to whoever implements it.

Definition: [dsl.yaml](dsl.yaml), grammar: [actors.ohm](actors.ohm). A complete
program: [lots.delight](../lots.delight) and the files it imports. The smallest one:

```delight
use "./actors"

actors doors {
  one door for each address

  remembers {
    times opened, at first 0
  }

  on open from the visitor {
    can answer welcome

    times opened goes up by 1
    answer welcome
  }

  if it fails, give up

  mailbox {
    at most 10 messages
    when full, refuse new ones
  }

  sleeps after 1 minute without a message
}

actors words {
  address is text
  times opened is a number

  outside visitor {
  }
}
```

## Names

A name is one or more words on one line, with one space between them. Actors,
outsiders, values and the cases of a value share one list of names, over all files
that import each other.

A name that has more words after it on its line ends before `for`, `is`, `becomes`,
`goes`, `to` or `from`, so do not use these inside names.

`the leading bidder` is a bidder: **the last word says which kind of actor it is.**

## A kind of actor

A block describes one kind of actor, or the usual rules, or outsiders and values.

| Line | Meaning |
|---|---|
| `one lot for each lot number` | The kind, and the key that finds one. There is one actor for each key, created by the first message to it. |
| `remembers { ... }` | What survives sleep, failure and a restart of everything. |
| `remembers while awake { ... }` | What is forgotten in all three cases. |
| `price, at first 0` | A value it remembers, and what it is before it is set. |
| `pledge for each lot` | One value for each lot. |
| `other messages wait while it asks the bidder` | It may `ask` a bidder. Nothing else can be asked. |
| `can be watching a lot` | A group: the screens that watch a lot. One screen may watch several. |
| `on bid from the website, with bidder, amount { ... }` | A message, and what comes with it. `from the website` means that it comes from outside. |
| `at closing time { ... }` | What it does when the clock reaches a time that it remembers. |
| `if it fails`, `mailbox`, `sleeps` | See [Failing](#failing). |

At the top of a message, before what is done:

| Line | Meaning |
|---|---|
| `is never lost or repeated` | See [What a program can count on](#what-a-program-can-count-on). |
| `can answer too low, with lowest bid` | An answer, and what comes with it. |

## What it does

| Line | Meaning |
|---|---|
| `price becomes amount` | Changes what it remembers. Also `becomes 0`, `now`, `nobody` and `2 minutes from now`. |
| `times declined goes up by 1` | Adds to a number. |
| `remember sale, price` | Keeps what came with the message, under the same name. |
| `status for the lot becomes open` | Changes the value for one lot. `remember` and `forget` take `for the lot` too. |
| `forget pledge for the lot` | Makes it what it was at first. |
| `send outbid to the leading bidder` | Sends, and goes on at once. To `nobody`, nothing is sent. |
| `send news to every screen watching the lot` | Sends to a whole group. |
| `start watching the lot`, `stop watching the lot` | Joins and leaves a group. |
| `ask the bidder to set money aside { ... }` | Sends, and waits for the answer. Then does what stands after `on <answer>`, or after `on no answer in 2 seconds`. |
| `answer leading` | Answers, and **ends the message**. Lines below it are not reached. |
| `when price is below 50, ...` | A condition: `is`, `is not`, `is below`, `is above`, `is within 2 minutes`. |
| `otherwise ...` | When the condition just above did not hold. |

After `when`, `otherwise` and `on` comes one line after a comma, or several in braces.
`is within 2 minutes` holds for every time up to two minutes from now, past ones
included.

This is all there is. There are no sums, no loops and no variables. Anything that has
to be worked out is a **named rule**, see [Values](#values).

### Which values

Nobody lists the values where a message is sent. They are found by name:

- A name means what came with the message or the answer. Failing that, it is what
  the actor remembers. Failing that, it is the actor's own key, by the name of its
  kind (`lot`) or of the key (`lot number`).
- A message carries what its `on` line says `with`, and an answer what its `can
  answer` line says. The values are those at the moment of the `send` or `answer`.
- `the sale` is found in the same way. When the actor knows no sale, it is the sale
  whose key the actor knows: `the invoice`, for a lot, is the one for this lot.

## Failing

These three are said by each kind, or once for all in a block with only these lines.
A kind that says one itself replaces that one only.

```delight
if it fails {
  undo the message and try it again
  at most 5 times in 1 minute
  after that {
    send help needed to the staff
    give up
  }
}

mailbox {
  at most 1000 messages
  when full, refuse new ones
}

sleeps after 10 minutes without a message
```

- **Trying again** starts from what was remembered before the message. What is only
  remembered while awake is lost.
- **`give up`** stops this one actor until a person lets it go on. Others are not
  affected. `if it fails, give up` does so at the first failure, silently.
- **Telling someone** is a message like any other, to a kind or an outsider. That is
  how a parent hears of it: the language has no other notion of a parent. An outsider
  also learns which actor sent a message.
- **A full mailbox** refuses new messages or `drop the oldest`. Whoever asked gets no
  answer.
- **Sleep** frees memory. A message or a time wakes it.

## Outsiders

`outside bank { ... }` is something that is not an actor of this program. The lines in
it are the messages it understands, with their answers in braces. Whoever implements
the program connects them.

## Values

| Line | Meaning |
|---|---|
| `price is money` | Also `text`, `a number` and `a time`. |
| `leading bidder is a bidder` | An actor, or `nobody`. |
| `status is one of { ... }` | One of these. |
| `total due is money, worked out from price` | A rule. The implementor writes it, and it is worked out each time it is read. |

A rule gets only the values it names. One that is remembered `for each lot` comes
whole, for every lot. The comment above a rule says what it does.

## What a program can count on

1. An actor handles one message or time at a time. While it asks someone, everything
   else waits, its own times too. Times that are due go before messages.
2. A message takes effect as a whole. What it changes is saved and what it sends goes
   out only when it has been handled. When it fails, neither happens. An `ask` is the
   exception: it goes out at once, so it may be asked again.
3. Messages from one actor to another arrive in the order they go out. An `ask` goes
   out at once, so before what the same message sends.
4. A message arrives at most once, and may be lost when a mailbox is full or a machine
   stops.
5. One that `is never lost or repeated` is saved together with what its sender
   changed. It is handled once, whatever fails. It does not count as filling a
   mailbox, and waits when its actor has given up.
6. A remembered time is kept like the rest. It comes once each time it is set, late
   when nothing was running then. Setting it again moves it.
7. A message to an outsider goes out once, or is lost. An `ask` may go out again, so
   an outsider must handle a repeated one, as the bank in the example does.
8. A group forgets an actor that gave up, but not one that sleeps. Groups are not
   saved: after a restart of everything, members join again.
9. There is one actor for a key, wherever it runs. The program cannot ask where, and
   no message fails because an actor is somewhere else. It takes longer, or gets no
   answer.

## AST

Every key is always present. Times are milliseconds. A program has one block for each
file, and names in one may be declared in another.

```ts
type Block = { actor: Actor | null; usual: Usual | null; outside: Outside[]; values: Value[] }

type Actor = {
  kind: "actor"; name: string; key: string;
  waitsFor: { kind: "waits"; name: string }[];
  groups: { kind: "group"; name: string; of: string }[];
  saved: Memory[]; awake: Memory[];
  hears: Message[];
  timers: { kind: "timer"; at: string; do: Line[] }[];
  failure: Failure | AsUsual; mailbox: Mailbox | AsUsual; sleeps: Sleeps | AsUsual;
}
type Memory = {
  kind: "memory"; name: string;
  each: { kind: "each"; name: string } | null;
  first: Operand | null;                             // null: not set
}
type AsUsual = { kind: "asUsual"; rule: "failure" | "mailbox" | "sleeps" }
type Usual = { kind: "usual"; failure: Failure | null; mailbox: Mailbox | null; sleeps: Sleeps | null }
type Failure = { kind: "failure"; restarts: number; withinMs: number; then: Send[] }  // 0: give up
type Mailbox = { kind: "mailbox"; max: number; full: "refuse" | "drop oldest" }
type Sleeps = { kind: "sleeps"; afterMs: number }

type Message = {
  kind: "message"; name: string; doc: string | null;
  from: string | null;                               // an outsider
  exactlyOnce: boolean;                              // `is never lost or repeated`
  with: Given[]; answers: { kind: "answer"; name: string; with: Given[] }[];
  do: Line[];                                        // [] for an outsider's
}
type Given = { kind: "given"; name: string }

type Line = Send | Ask | When
  | { kind: "reply"; answer: string }                // ends the message
  | { kind: "becomes"; name: string; for: The | null; value: Operand }
  | { kind: "goesUp"; name: string; for: The | null; by: number }
  | { kind: "remember"; values: { kind: "kept"; name: string; for: The | null }[] }
  | { kind: "forget"; name: string; for: The | null }
  | { kind: "join" | "leave"; group: string; about: The }
type Send = { kind: "send"; message: string; of: string; to: One | Members }  // `of`: the kind sent to
type Ask = {
  kind: "ask"; message: string; of: string; to: One;
  answers: { kind: "onAnswer"; answer: string; with: Given[]; do: Line[] }[];
  silence: { kind: "silence"; afterMs: number; do: Line[] };
}
type When = { kind: "when"; if: Condition; do: Line[]; otherwise: Line[] }
type Condition =
  | { kind: "condition"; left: Use; is: "same" | "not" | "below" | "above"; right: Operand }
  | { kind: "condition"; left: Use; is: "within"; right: { kind: "duration"; ms: number } }

type One = { kind: "one"; name: string; of: string }
type Members = { kind: "group members"; group: string; of: string; about: The }
type The = { kind: "the"; name: string; of: string } // `the leading bidder`, of kind bidder
type Operand = number | Use | { kind: "nobody" } | { kind: "fromNow"; ms: number }  // 0: now
type Use = { kind: "use"; name: string; for: The | null }

type Outside = { kind: "outside"; name: string; doc: string | null; hears: Message[] }
type Value = {
  kind: "value"; name: string; doc: string | null;
  type: "text" | "number" | "money" | "time" | "actor" | "one of";
  of: string | null;                                 // the kind of an actor
  lastWord: string | null;                           // of the name, for an actor
  cases: { kind: "case"; name: string }[];
  workedOutFrom: { kind: "input"; name: string }[];  // [] unless a rule
}
```

## Diagnostics

| Code | Severity | When |
|---|---|---|
| `syntax` | error | The text does not match the grammar. |
| `not-understood` | error | A message goes to a kind that does not understand it. |
| `never-sent` | error | Nobody sends a message, and it does not come `from` outside. |
| `never-reached` | error | No message goes to a kind of actor, so there is never one. Or nobody uses an outsider. |
| `no-answer` | error | An `ask` for a message that has no answers. |
| `must-ask` | error | A `send` of a message that is answered. |
| `answers` | error | An `ask` handles more or fewer answers than there are. |
| `no-time-limit` | error | An `ask` does not say what follows `on no answer in` some time. |
| `never-given` | error | A message declares an answer and never gives it. |
| `undeclared-wait` | error | An `ask` to a kind that the top does not name. |
| `waits-in-turn` | error | An actor asks a kind that asks others itself. |
| `answered-or-saved` | error | A message is answered and `is never lost or repeated`. |
| `no-failure-rule`, `no-mailbox`, `no-sleep` | error | Neither the kind nor the usual rules say it. |
| `can-be-dropped` | error | A mailbox drops the oldest, and one of the messages is never lost. |
| `group` | error | A group is named with another kind than it is about. |
| `nobody-joins` | error | Nothing starts being in a group. |
| `for-each` | error | `for the lot` is missing, or is too much. |
| `not-a-time` | error | `at` names something that is not a time. |
| `last-word` | error | The name of an actor value does not end in its kind. |
| `unresolved` | error | A name is not declared. |
| `wrong-kind` | error | A name is something else here, such as a value that this actor does not know. |
| `duplicate` | error | A name is declared twice in one place, or a line is given twice that can be there once. |
| `unused` | warning | A value, a case, a group or a wait is declared and never used. |

### What the checks cannot see

The check language looks at one node, or at who refers to a name. It does not follow
paths and does not compare types. So these are not reported:

- **Values the sender does not have.** A message is `with size`, and the sender knows
  no size. An implementor should refuse the program.
- **A way through without an answer.** `never-given` means that no line gives an
  answer. When some way through ends without one, whoever asked gets no answer.
- **Longer circles.** `waits-in-turn` is stricter than it must be: whoever is asked may
  not ask at all. That rules out every circle, and some harmless chains with it.
- **Islands.** Two kinds that only send to each other count as reached.
- **Mixed types**, such as a price compared with a name.
- **Lines after an `answer`**, which are never reached.
