# Events and reducers

```delight
a cost {
  title is text
  amount is money
  day is a day
  paid by is a person
  shared by is at least one person

  amount is always above 0
    or refuse "Enter an amount above 0"

  fixed when day, old or new, is before first open day of the flat
    or refuse "The books are closed for that day"
}

event cost corrected {
  changes any part of a cost
  written as "{who} corrected {title}"
}

total balance of each person {
  plus the amount of every cost paid by them
  minus their share of every cost
  plus the amount of every repayment paid by them
  minus the amount of every repayment paid to them
}
```

People who share a flat share costs. This is how they keep track: who paid for what, and who
owes whom. Everything that happens is an **event** in a journal, and nothing is ever
rubbed out. What is known now, such as a balance, is worked out from the events.

It is written in a small language (a DSL) for state of this kind. A programmer may know the
idea as Redux or as event sourcing. The function that takes what is known and one event, and
gives what is known next, is called a **reducer**. [Delight](../../README.md) checks the
program and turns it into JSON. An *implementor* reads the JSON and runs the app's state.

Money suits events. People ask why a balance is what it is, phones are offline in the shop,
and two people correct the same cost at once.

| Read | |
|---|---|
| [flat.delight](flat.delight) | the flat, closing the books, undo, and events that are still being sent |
| [people.delight](people.delight) | who lives here |
| [costs.delight](costs.delight), [repayments.delight](repayments.delight) | what was paid |
| [totals.delight](totals.delight) | what follows from it |
| [keeping.delight](keeping.delight) | snapshots, and how to read events from older versions |
| [journal/](journal/README.md) | the language: its spec, grammar and checks |
| [by-hand/](by-hand) | the same in TypeScript, without a library, with tests |
| [flat.json](flat.json) | what an implementor reads |

## Values, a reducer, a journal or a machine

How should an app manage its state? [The machine example](../machine/README.md#flags-a-reducer-or-a-machine)
gives a rule for choosing between flags, a reducer and a machine. We agree with it, and add one
step, because a reducer and a journal are not the same choice. Ask in this order:

> 1. Are the values **independent**, each valid with all the others? Use **plain values**.
> 2. Does what an event means **depend on what is going on**, or must something stop when
>    that ends? Use a **machine**.
> 3. Otherwise, use a **reducer**: every event means the same whenever it arrives.
> 4. Will someone ask **how it came to be**, take back one step, or change it offline?
>    Then also keep the events: a **journal**.

**Plain values: the settings of this app.** Dark mode and sounds.

```ts
settings.dark = true;
```

A reducer would add an event type, a case and a dispatch for each switch, and say nothing
more. A machine would need four states for two switches.

**A reducer: the filter above the list of costs.** Choosing a person also goes back to page
one, so the values belong together.

```ts
case 'personChosen': return { ...filter, person: event.person, page: 1 };
```

As plain values, the next button that sets the person forgets the page. As a journal, every
tap would be kept for ever, and nobody will ask why the filter was on page three.

**A journal: the costs.** `cost corrected` means the same on Monday and on Friday.

As a machine, a cost would have one state, `there`, that handles everything. As a reducer
without a journal, "why do I owe 40 more than yesterday?" has no answer.

**A machine: photographing a receipt.** The camera is on, then the picture is read, then the
person checks the amount.

```delight
state reading {
  try to read the receipt
  on success -> checking
  on failure -> typing it in
  on cancel -> closed
}
```

In a reducer, the answer of a reading that was cancelled still arrives and fills in the form,
unless someone remembered to compare. In a machine it has nowhere to arrive.

**They meet at one event.** When the person presses Save, the machine ends and the journal gets
`cost added`. What came before was a situation. What comes after is a fact. That is also a
good test for an event: it is a fact, in the past tense, that someone would tell someone else.

## Where the language stops

Reducers are where state meets calculation, so the line matters. This language allows three
things:

- **Changes** put values in place: `adds a cost`, `changes the name of a person`. An event
  brings the new value. It never says "add 5 to it", so there is no formula in a change.
- **Totals** add up: `plus the amount of every cost paid by them`. That is the one calculation
  inside the language.
- **Rules** are everything else. The program names a rule and what it is worked out from:

```delight
/// Equal parts for those who share it. When some cents are left over,
/// those named first pay one more each.
rule share of a cost {
  gives money for each person
  worked out from amount, shared by
}
```

[The actors example](../actors/README.md#where-the-language-stops) has only named rules. Here
sums are in the language, for a reason: **the balance is what the program is about.** Behind a
name, nobody in the flat could check that repayments count. Its test still works: would the
people it is about say it? "What you paid, minus your share" passes. Handing out the odd
cents does not.

## Next to the code

Undo, for every event there is:

```delight
undo and redo {
  only what you did yourself
    or refuse "Only whoever did this can undo it"

  only within 7 days
    or refuse "It is too late to undo this"

  only if it was not changed or used since
    or refuse "This was changed or used since"
}
```

By hand the first two are two lines. The third needs to know, for each part of each thing,
which event set it last, and which one had set it before. From [rules.ts](by-hand/rules.ts):

```ts
function changedSince(state: State, event: { type: 'undone' | 'redone'; entry: Id }, change: Change): boolean {
  const { previous } = state.done[event.entry]!;
  const setters = Object.entries(settersOf(state, change));
  if (setters.some(([key, by]) => by !== (event.type === 'undone' ? event.entry : previous[key]))) return true;
  const removesPerson = change.table === 'people' && change.after === null;
  return removesPerson && [...Object.values(state.costs), ...Object.values(state.repayments)].some((row) => peopleIn(row).includes(change.id));
}
```

And [reducer.ts](by-hand/reducer.ts) has to keep those notes with every event:

```ts
const change = changeOf(state, event);
const done = { entry: { ...entry, event }, change, previous: settersOf(state, change) };
return { ...write(state, change, setAll(change, entry.id)), done: { ...state.done, [entry.id]: done } };
```

The last two lines of `changedSince` are easy to forget. Without it, someone undoes adding a person who has
already paid for something, and the cost belongs to nobody.

## Measured

<!-- measure -->
| | Lines | Tokens |
|---|---:|---:|
| In Delight | 153 | 641 |
| By hand, in TypeScript | 430 | 4662 |
| **By hand / Delight** | **2.8x** | **7.3x** |
| The DSL's definition, written once | 392 | 4410 |
<!-- /measure -->

Tokens are the fairer number: the program has one idea on each line, and a name of three
words counts as three tokens.

Read the ratio with care:

- **About a quarter of the code by hand is generic**: 1,182 of the 4,662 tokens (114 of 430 lines). It is most of
  [journal.ts](by-hand/journal.ts) (order, repeats, snapshots, the past) and all of
  [device.ts](by-hand/device.ts) (events on their way). A library for event sourcing and sync
  would provide it. **Without it the ratio is 5.4x.**
- **The code by hand is good.** Every event becomes a small `Change` with a before and an
  after, so undo is written once and not eleven times.
- **The rest is facts.** Eleven events, eleven refusals and what each thing is have to be said in
  any language.
- **The TypeScript runs, and the DSL does not.** The DSL needs an implementor, which is
  written once and then runs every program in this language.

## Why it is simpler

- **An event says what it changes, and that is all.** What it carries, how it is undone, how
  it combines with another correction and whether two events clash all follow from `changes any part of a
  cost`.
- **Rules belong to things, not to events.** `amount is always above 0` is written once. It
  holds for adding, correcting, undoing and redoing, and for the event someone adds next year.
- **Late, repeated and offline are promised once**, in the
  [spec](journal/README.md#several-people-late-events-and-repeated-ones). The program only
  decides what people see.
- **Nothing is stored twice.** There is no word for "also update the balance".
- **Old events take a few lines.** By hand, each old version needs its own types.

## What the checks catch

TypeScript finds a misspelled event in good code by hand, and so do the checks here. These it
accepts:

| Mistake | Code |
|---|---|
| An event that changes nothing | `changes-nothing` |
| Something known that no event ever changes, so that a rule about it can never be broken | `never-changed` |
| A thing that no event adds | `never-added` |
| Something known that nothing uses | `never-used` |
| A value worked out from itself | `circular` |
| An event that sends a message, and no plan for when it is undone | `undo-forgotten` |
| Two events that claim the same change | `same-claim` |
| An old name for an event that is a name today, so that old pages are misread | `duplicate` |
| No decision about undo, removed things or events on their way | `no-undo-rule`, `no-removed-rule`, `no-sending-rule` |

They are declared as data in [dsl.yaml](journal/dsl.yaml), and each is tested in
[diagnostics.test.ts](diagnostics.test.ts).

Some mistakes are out of reach. The checks do not compare numbers, so a rule that contradicts
another is not found. The [spec](journal/README.md#what-the-checks-cannot-see) has the list.

## What an implementor still writes

- **Once, for every program:** the reducer, the refusals, undo, reading old events, storage, and
  the way between devices.
- **For each program:** the two rules, `share` and `way to settle`, and the six pieces of work
  outside, such as sending everyone their balance.
- **The screens**, and checking that what arrives from a network has the right shape. The code
  by hand leaves that out too.

To prove that the JSON is enough, we wrote a throwaway interpreter of 110 lines (2,668
tokens) that reads only [flat.json](flat.json). It covers everything except storage, snapshots
and devices, and borrows the two rules. It and the code by hand were given the same 30,000
random steps: events of all three versions, corrections to things that are gone, undo and redo.
After every step both had refused with the same words, or knew the same and owed the same. Over
each journal they had asked for the same work, in the same order.

That interpreter is more than half the size of the code by hand. So for one program the DSL
saves no code. It pays off with the second one, or when the same rules must hold on a server, an
iPhone and an Android phone.

## Best practices

**1. Put rules on things, not on events.** `amount is always above 0` stands in `a cost`. Written
at `cost added`, it would be needed again at `cost corrected`, and nobody would think of undo and
redo. In the thing, a rule cannot miss an event.

**2. Let an event say what changed, not how.** `changes the name of a person` is enough to
apply it, undo it, merge it and notice a clash. A free piece of code would have to be written
once for each.

**3. Allow the one calculation the program is about, and name the rest.** Sums are visible.
Odd cents are a rule with a name.

**4. Make circles impossible to write.** Delight has a check that finds circles. Here
none is needed. Rules of a thing see its parts, totals see those, and other rules see totals. Three layers are easy to explain, and
nothing in them can depend on itself. The price is that a rule cannot use another rule, even where
that would be harmless.

**5. Ask what happens when an event is taken back.** A message cannot be unsent. An event that
sends one must say what to do `when undone`, or that it `cannot be undone`, and why.

**6. Say what people see when the answer is no.** Every refusal stands next to its rule, as
the words someone reads. Beside the rule, it is easy to see when the words are unclear:
`What did it cost?` was friendly, but no answer to someone who typed 0.

**7. Test the words on people who do not know them.** Four AI readers, each new to the language,
explained drafts of the program without the spec. `locked while day is before` left them unsure
whether a cost could be moved *into* closed days, so now it says `old or new`. `only when
everything later still holds` was read in two ways, and became `not changed or used since`.
`it counts from when it arrives` alone did not tell them what happens to two corrections at
once, so there is a line for it.

**8. Compare two implementations.** Random steps through both showed what the spec had not
said: which refusal comes first, and who shares an old cost when nobody lives there any more.

### When not to use a DSL here

- **There is one app and one team.** A reducer in TypeScript with these tests is good, and
  shorter than an implementor.
- **Nobody asks about the past.** Then store what is known now, and skip the journal. Events
  are kept for ever, and so is every mistake in their design.
- **People must be forgettable.** A journal that never rubs out needs a plan for deleting
  someone's data, such as keeping names outside it. This example does not have one.
- **The changes are calculations**, such as merging text that two people type. Use an
  algorithm made for that.
- **What an event means depends on the situation.** That is a [machine](../machine/README.md).
