# `journal`: what can happen, and what follows from it

A journal keeps everything that happened, in order. What is known now is worked out
from it. A program says which things there are, what can happen to them, and what must
always hold. How it is stored and sent is up to whoever implements it.

Definition: [dsl.yaml](dsl.yaml), grammar: [journal.ohm](journal.ohm). A complete
program: [flat.delight](../flat.delight) and the files it imports. A small one:

```delight
use "./journal"

journal shopping

an item {
  name is text
}

event item added {
  adds an item
  written as "{who} wanted {name}"
}

event item renamed {
  changes the name of an item
  written as "{who} meant {name}"
}

undo and redo {
  only if it was not changed or used since
    or refuse "This was changed since"
}

while an event is being sent {
  show it at once, marked "Sending"
  it counts from when it arrives
  it replaces only the parts it changes
  after 1 day, give up and say "This was not saved"
}
```

A program may be split over files that import each other. They share all names.

## Names

The name of a thing is one word. Other names are one or more words on one line, with one
space between them. Do not use `is`, `are`, `was`, `of`, `and`, `at` or `them` inside the
name of a part or a total: they end it.

## What is known

| Line | Meaning |
|---|---|
| `the flat { ... }` | There is one, from the beginning, and always. |
| `name is text, at first "Our flat"` | A part of it, and what it is before any event. `none` is allowed. |
| `a cost { ... }` | There are any number of these, at first none. |
| `amount is money` | A part. Also `text`, `a number` and `a day`. |
| `paid by is a person` | The part is one person. |
| `shared by is at least one person` | One person or several, in order, each once. |
| `can be marked as moved out` | A mark, at first off. |

The order in which things were added is part of what is known.

## What must always hold

These stand inside a thing, after its parts. An event, an undo or a redo that would break
one is refused, and the person sees the words after `or refuse`.

| Line | Meaning |
|---|---|
| `amount is always above 0` | Or `below`. Looked at after a change to this thing. |
| `paid by and paid to are always different` | The same. |
| `fixed when day, old or new, is before first open day of the flat` | The thing cannot be added, changed or removed. Its day before the change counts, and so does its day after it. While the limit is `none`, nothing is fixed. |
| `while moved out, balance is always 0` | Looked at after **every** event, for every person with that mark. |

## What can happen

| Line | Meaning |
|---|---|
| `adds a cost` | The event brings every part of it, and a new ID. Marks are off. |
| `changes any part of a cost` | The event brings one or more parts. The others stay as they are. |
| `changes the name of a person` | The event brings that part. |
| `moves first open day of the flat to a later day, up to today` | The same, for a day. It must be later than before, and not after the day on which the event arrives. |
| `marks a person as moved out`, `unmarks a person as moved out` | Sets a mark, or takes it away. |
| `removes a cost` | It is no longer known. The journal still has it. |
| `written as "{who} added {title}"` | What the journal shows. `{who}` is who did it. The rest are parts of the thing after the event, or before it when it was removed. A part that is a person shows the first part of that person, the name. |
| `cannot be undone "..."` | Neither undone nor redone, and why. |
| `when saved, tell the person who was paid` | Work outside, which is only named. |
| `when undone, tell them it was a mistake` | The work that makes up for it. |

An event changes one thing. That is what makes undo exact.

**Work outside** is done once, when the journal takes the event. It is done again for a
redo. It is never done when the journal is read again.

## What holds for every event

A program says these once, in any file.

```delight
undo and redo {
  only what you did yourself
    or refuse "Only whoever did this can undo it"

  only within 7 days
    or refuse "It is too late to undo this"

  only if it was not changed or used since
    or refuse "This was changed or used since"
}

an event about something removed {
  refuse "Someone removed this"
}

while an event is being sent {
  show it at once, marked "Sending"
  it counts from when it arrives
  it replaces only the parts it changes
  after 30 days, give up and say "This was not saved"
}
```

- **An undo is an event too.** It gives the parts that an event changed what they were
  before it. The undone event stays in the journal and is shown as undone.
- **`changed since`** means that a later event set one of the same parts. One that was
  itself undone does not count. A redo needs the parts to be as the undo left them.
- **`used since`** means that undoing would take away something that another thing names,
  such as a person who paid for a cost. Counting in a total is not using.
- The first two conditions may be left out. The third may not, because undo would then
  have no single meaning. The 7 days count from the event, for a redo too.
- **An event about something removed** changes it, or names it in one of its parts. The
  same words are used when `at least one` person turns out to be none.

## What is refused, in order

The first that applies is what the person sees:

1. the thing, or the event to undo, is not there: `an event about something removed`
2. for an undo or redo: `cannot be undone`, not yours, too late, changed or used since
3. it names something that is not there: `an event about something removed`
4. the day is not later, or is after today
5. what must always hold for this thing, from top to bottom
6. what must always hold `while` something is marked

A device checks this at once, on what it knows. **The journal decides**, on what it knows
when the event arrives.

## Several people, late events and repeated ones

1. There is one journal. An event has its place when it arrives there, not when someone
   did it on a phone. That is also its time for undo and for the past.
2. Every event has an ID. One that arrives twice counts once, and does its work once.
3. A device shows what the journal says, and on top of it its own events that are still
   being sent, in order. It works those out again after everything that arrives. One that
   no longer fits is not shown.
4. A device may receive the journal late, twice or out of order. It waits for the ones in
   between.
5. An accepted event is never refused later. Reading the journal checks nothing.

## The past, snapshots and old events

- **Any moment** in the past is what the events up to then say.
- **`snapshot after every 200 events`, `snapshot after books closed`** say when to keep
  what is known, so that reading is quick. A snapshot never changes the answer, and
  can be thrown away.
- **`new events are version 3`**. An event is stored as it was written, with its version.
- **`up to version 2 { ... }`** says how to read those of version 2 and before. The
  newest block that applies comes first, and then the older ones.

| Line | Meaning |
|---|---|
| `cost added was called bill added` | An event had another name. |
| `title of a cost was called label` | A part had another name, in every event that has it. |
| `a cost did not say shared by it meant every person not moved out at the time` | An event that adds a cost lacks this part. It is every person known at that place in the journal. Also `it meant "Other"` or a number. |

## What follows

```delight
total balance of each person {
  plus the amount of every cost paid by them
  minus their share of every cost
}

rule share of a cost {
  gives money for each person
  worked out from amount, shared by
}
```

- A **total** adds up parts of things, for all or for each person. This is the only
  calculation in the language.
- A **rule** is any other calculation. It has a name, what it gives, and what it is worked
  out from. The comment says what it does, and the implementor writes it.
- A rule of a thing sees only parts of that thing. A total adds up parts and those rules.
  Other rules see only totals. So nothing can be worked out from itself.
- They are never stored in the journal, and no event brings one.

## AST

Every key is always present. Times are milliseconds. A block is a list, one for each file.

```ts
type Block = (Thing | Event | Undo | Removed | Sending | Total | Rule | Snapshot | Version | UpTo)[]

type Thing = {
  kind: "thing"; name: string; doc: string | null;
  single: boolean;                                  // `the flat`
  parts: Part[]; laws: Law[];
  needs: Needs[];                                   // for the checks only
}
type Part = {
  kind: "part"; name: string;
  type: "text" | "number" | "money" | "day" | "mark" | "one" | "several";
  of: string | null;                                // the thing, for `one` and `several`
  first: string | number | false | { kind: "none" } | null;  // null: the event brings it
}
type Law =
  | { kind: "limit"; part: string; is: "above" | "below"; than: number; refuse: string }
  | { kind: "different"; parts: { kind: "partUse"; name: string }[]; refuse: string }
  | { kind: "fixed"; part: string; before: { kind: "partOf"; part: string; thing: Owner }; refuse: string }
  | { kind: "whileMarked"; mark: string; total: string; equals: number; refuse: string }

type Event = {
  kind: "event"; name: string; doc: string | null;
  change: Change;
  written: (string | { kind: "show"; part: string })[];
  final: string | null;                             // why it cannot be undone
  saved: Work | null; undone: Work | null;
}
type Change =
  | { kind: "adds"; thing: Owner }
  | { kind: "removes"; thing: Owner; needs: Needs }
  | { kind: "changesAny"; thing: Owner }
  | { kind: "changes"; thing: Owner; part: string }
  | { kind: "movesLater"; thing: Owner; part: string; refuse: string }
  | { kind: "marks"; thing: Owner; part: string; to: boolean }
type Owner = { kind: "owner"; name: string; single: boolean }
type Work = { kind: "work"; name: string }
type Needs = { kind: "needs"; rule: string }

type Undo = {
  kind: "always"; rule: "undo";
  own: { kind: "own"; refuse: string } | null;
  within: { kind: "within"; ms: number; refuse: string } | null;
  since: string;                                    // the words of the refusal
}
type Removed = { kind: "always"; rule: "removed"; refuse: string }
type Sending = { kind: "always"; rule: "sending"; mark: string; giveUpAfterMs: number; giveUp: string }

type Total = { kind: "total"; name: string; doc: string | null; each: string | null; terms: Term[] }
type Term =
  | { kind: "sum"; sign: "plus" | "minus"; part: string; thing: string; by: string | null }
  | { kind: "share"; sign: "plus" | "minus"; rule: string; thing: string }
type Rule = {
  kind: "rule"; name: string; doc: string | null; thing: string | null;
  gives: { kind: "moneyForEach"; thing: string } | { kind: "list"; thing: string; without: string | null };
  from: { kind: "partInput" | "totalInput"; name: string }[];
}

type Snapshot = { kind: "snapshot"; everyEvents: number | null; after: string | null }
type Version = { kind: "always"; rule: "version"; version: number }
type UpTo = { kind: "upTo"; version: number; reads: Old[]; needs: Needs }
type Old =
  | { kind: "eventCalled"; event: string; was: string }
  | { kind: "partCalled"; part: string; thing: string; was: string }
  | { kind: "missing"; thing: string; part: string;
      meant: string | number | { kind: "everyAtTheTime"; thing: string; unless: string | null } }
```

## Diagnostics

| Code | Severity | When |
|---|---|---|
| `syntax` | error | The text does not match the grammar. |
| `changes-nothing` | error | An event does not say what it changes. |
| `never-added` | error | No event adds a thing, so there is never one. |
| `never-changed` | error | A part that has a value at first, or a mark, is changed by no event. A rule about it could never be broken. |
| `always-broken` | error | A part must be different from itself. |
| `circular` | error | A value is worked out from itself, or could be: a rule of a thing uses more than its parts, a total uses a total, or a rule of totals uses another rule. |
| `undo-forgotten` | error | An event does work outside, and says neither what to do `when undone` nor that it `cannot be undone`. |
| `never-undone` | error | An event that cannot be undone says what to do `when undone`. |
| `no-undo-rule`, `no-sending-rule` | error | The program has a `the` thing and does not say it anywhere. |
| `no-removed-rule` | error | Something can be removed, and nothing says what an event about it does. |
| `no-version` | error | Old versions are described, and the new one is not named. |
| `one-or-many` | error | `a` for what there is one of, or `the` for what there are many of. |
| `only-one` | error | A part, total or rule treats what there is one of as many. |
| `a-mark`, `not-a-mark`, `not-a-day`, `not-a-number`, `not-one`, `not-a-balance` | error | A part or total is of another type than the line needs. |
| `not-its-rule` | error | `their share of every cost` names a rule of another thing. |
| `unresolved`, `wrong-kind` | error | A name is not declared, or is something else. |
| `duplicate` | error | A name is declared twice, a rule that is said once is said twice, or an old name of an event is a name today. |
| `same-claim` | warning | Two events do the same to the same part, so nobody knows which one happened. |
| `never-used` | warning | A part is shown, checked and added up nowhere. |

### What the checks cannot see

The checks do not count, and they do not compare the numbers of two rules. So these are
not reported:

- **A rule that cannot be broken because of its numbers**, or two rules that contradict
  each other, such as above 10 and below 5.
- **`changes any part` next to `changes the name`** of the same thing. They overlap.
- **An old version that is newer than the new one**, or a name that old events never had.
- **A missing `undo and redo` in a program without a `the` thing.** The small program above
  has them, but nothing would ask for them.
- **A part that the event `adds` and nothing uses except a person reading the data.** That
  is why `never-used` is only a warning.
