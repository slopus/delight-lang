# `machine`: statecharts

The states something can be in, and what moves it from one to another. A
program names the work it needs, such as playing a tone. How that is done is up
to whoever implements it from the AST.

Definition: [dsl.yaml](dsl.yaml), grammar: [machine.ohm](machine.ohm). A
complete program: [call.delight](../call.delight).

```delight
use "./machine"

machine door {
  state closed {
    on push -> open
    on lock -> locked
  }

  state open {
    meanwhile, shine the light
    after 10 seconds -> closed
  }

  state locked {
    knows code

    on push, beep
    on unlock -> closed
  }

  hears from the visitor {
    push
    lock, with code
    unlock
  }

  can do {
    beep
  }

  can do meanwhile {
    shine the light
  }

  a code is text
}
```

## Names

A name is one or more words with one space between them, on one line: `hang up`,
`in call`. A name after `->`, `when`, `unless`, `a` or `an`, or of a detail, ends before
the words `as`, `is`, `or` and `has`, so those names cannot contain them.

A program may be split over files that `import` each other. A name then means
what this file declares, or else what an imported file declares at its top.

## The shape

In this order, each of them optional:

| Declaration | Meaning |
|---|---|
| `state name { ... }` | A state. Exactly one of the states of a machine is active, and the first one written is where it starts. One file of a program has them. |
| `in any other state { ... }` | `on` and `when` lines for every state that does not handle the event itself. |
| `part name { ... }` | States that are active together with those of other parts. A state uses it by its name. |
| the words | What the machine hears, can do and knows. See [below](#the-words). |

## Inside a state

| Line | Meaning |
|---|---|
| `knows person, call id` | The values it holds. They are filled in by name, see [Values](#values). |
| `knows reason, one of { ... }` | A value that each `->` to this state gives with `as`. |
| `at the start, <work>` | Done when the state is entered. |
| `meanwhile, <work>` | Started on entry, and stopped on leaving. |
| `at the end, <work>` | Done when the state is left, whichever way. |
| `at the end unless answered or declined, <work>` | The same, but not when one of these events is why. |
| `try to <work>` | Started on entry, and given up on leaving. `on success` and `on failure` follow it, in that order. |
| `at the same time, try to { ... }` | Several at once. `on success` is when all have succeeded, `on failure` when the first one fails for good. |
| `at the same time { ... }` | The parts that are active while this state is. |
| `on <event>` | When this event arrives. |
| `when speed is below 150 <unit>` | When a new measurement arrives and this holds. Also `above`, `at least` and `at most`. |
| `after 45 seconds` | When the state has been active this long. |
| `stays` | Nothing in this state leads out of it, on purpose. |
| `state name { ... }` | A state inside this one. One of them is active while this one is, at first the first. |

A state has inner states or parts, not both.

A try can be repeated. `at most 4 tries` counts the first one. The time is what
passes between a failure and the next try, and `doubling up to` makes it twice as
long after each:

```delight
try to enter the room {
  at most 6 tries
  1 second apart, doubling up to 8 seconds
}
```

After `on`, `when` and `after` comes one of these:

| Form | Meaning |
|---|---|
| `on dial -> inviting` | Goes to a state, afresh. |
| `on phone call ends -> back to sending` | Goes to it as it was when last left, with everything inside it. The first time, afresh. |
| `on hang up -> ended as hung up` | Goes to it, and gives the value it is `one of`. |
| `on invited, turn the new call down` | Does some work and stays. |
| `on decline { ... }` | Work, one per line, and then perhaps a `->`. |

A target is a state inside this one, next to it, or next to something around it.
A state inside some other state cannot be named.

## The words

| Declaration | Meaning |
|---|---|
| `hears from <whom> { ... }` | Events. `with` lists the values one brings. |
| `measures { speed, in <unit> }` | A number that is reported again and again. |
| `can do { ... }` | Work done at one moment, without an answer: `at the start`, `at the end`, and after `on`, `when` and `after`. |
| `can do meanwhile { ... }` | Work that goes on until it is stopped. |
| `can try to { ... }` | Work that takes time and ends well or badly. `giving` names the value a success brings. |
| `a person has { ... }` | A value with parts, each `text` or `number`. |
| `a call id is text` | A value. |

`with` after work lists the values it needs.

## Values

Nobody passes values along. They are found by name:

- **When something happens**, the values at hand are those of the event or the
  success, and then those known by the state it happens in and by every state
  around it. What the event brings goes first, so in a call, `turn the other
  caller away` gets the ID of the call that just came in.
- **Work** gets the values it is declared `with`, from those at hand.
- **A state that is entered** gets the values it `knows`, from those at hand, and
  sees those of the states around it. `-> back to` keeps the values it had.
- `at the start`, `meanwhile`, `at the end` and `try to` have what the
  state knows and what the states around it know.

## What happens, in order

1. An event goes to the innermost active states first, part by part in the order
   listed. When one of them handles it, the states around them do not see it. `in
   any other state` comes last. An event nobody handles is dropped. So is a
   measurement that fits no `when`.
2. In a state, the first `on` or `when` that fits is taken.
3. Its work is done. With a `->`, states are left up to the level where the target
   is, and the target is entered. This applies to a state that leads to itself,
   too.
4. States are left from the inside out, the last part first. Tries and times are
   given up, `meanwhile` work stops in reverse order, then `at the end` work
   is done.
5. States are entered from the outside in, the first part first: `at the start`,
   `meanwhile`, `after`, `try to`, then what is inside.

## AST

Every key is always present. Times are milliseconds. A program over several
files has one block for each, and names in one may be declared in another.

```ts
type Machine = {
  kind: "machine";
  initial: Initial | null; states: State[];        // null and [] in a file without states
  otherwise: (On | When)[];                        // `in any other state`
  parts: Part[];
  events: Word<"event">[]; effects: Word<"effect">[]; activities: Word<"activity">[];
  tasks: (Word<"task"> & { giving: ValueUse | null })[];
  measures: { kind: "measure"; name: string; unit: string }[];
  values: Value[];
}
type Initial = { kind: "initial"; state: string }
type Part = { kind: "part"; name: string; doc: string | null; initial: Initial; states: State[] }

type State = {
  kind: "state"; name: string; doc: string | null;
  knows: ValueUse[];
  reason: { kind: "reason"; name: string; cases: { kind: "case"; name: string }[] } | null;
  stays: boolean;
  start: { kind: "start"; do: Do }[];
  end: { kind: "end"; unless: { kind: "eventUse"; name: string }[]; do: Do }[];
  meanwhile: { kind: "meanwhile"; activity: string }[];
  attempt: Attempt | null;
  on: On[]; when: When[]; after: (Then & { kind: "after"; ms: number })[];
  parts: { kind: "partUse"; name: string }[];
  initial: Initial | null; states: State[];        // null and [] without inner states
}

type Attempt = { kind: "attempt"; try: Try[]; success: Then; failure: Then }
type Try = {
  kind: "try"; task: string;
  times: number;                                   // the first one included; 1 without `at most`
  waitMs: number; maxWaitMs: number;               // equal unless `doubling`
}
type On = Then & { kind: "on"; event: string }
type When = Then & {
  kind: "when"; measure: string;
  is: "below" | "above" | "at least" | "at most"; value: number; unit: string;
}

type Then = { do: Do[]; to: Goto | null }          // to: null stays here
type Do = { kind: "do"; effect: string }
type Goto = {
  kind: "goto"; state: string; back: boolean;
  as: { kind: "as"; case: string } | null;
}

type Word<K> = { kind: K; name: string; with: ValueUse[] }
type ValueUse = { kind: "valueUse"; name: string }
type Value = {
  kind: "value"; name: string; type: "thing" | "text" | "number";
  details: { kind: "detail"; name: string; type: "text" | "number" }[];   // of a thing
}
```

## Diagnostics

| Code | Severity | When |
|---|---|---|
| `syntax` | error | The text does not match the grammar. |
| `unreachable` | error | No `->` names a state and it is not where its level starts, or no state uses a part. |
| `dead-end` | error | A state without inner states or parts has no `->` and does not say `stays`. |
| `outcome` | error | A `try` does not say what follows both `on success` and `on failure`. |
| `ambiguous` | error | A state handles an event twice, so the second is never taken; or several imported files declare a name. |
| `reason` | error | A `->` gives no `as` to a state that needs one, or gives one to a state that does not. |
| `unit` | error | A `when` uses another unit than the one measured in. |
| `mixed` | error | A state has both inner states and parts. |
| `unresolved` | error | A name is not declared, or a target is inside another state. |
| `wrong-kind` | error | A name is something else, such as a value after `->`. |
| `duplicate` | error | A name is declared twice in one place, or a line is given twice that a state can have once. |
| `unhandled` | warning | No state handles an event, or looks at a measure. |
| `unused` | warning | Work, a value or a reason is declared and never used. |

### What the checks cannot see

The check language looks at one node, or at who refers to a name. It does not
follow a path of transitions, so these are not reported:

- **Missing values.** A state knows a call ID, and some way in does not bring one.
  An implementor should refuse the program: it can follow every `->` and compare
  names.
- **Islands.** Two states that lead only to each other count as reachable. So does
  a state that leads only to itself.
- **Loops with no way out.** Any `->` counts as a way out, even one back to the
  same state.
- **A wrong `stays`.** Nothing checks that something around it leads out.
- **Reasons of another state.** `as` must name a declared reason, not one of the
  state it goes to.
- **Overlapping `when` lines**, or a gap between them. In the call the gap is on
  purpose.
- **Missed events.** `unhandled` means no state handles an event. That one state
  ignores it may be right or wrong, and only a person can tell.
