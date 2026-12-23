# Actors

```delight
on bid from the website, with bidder, amount {
  ...
  when status is not open, answer not open
  when bidder is the leading bidder, answer already leading
  when amount is below lowest bid, answer too low

  ask the bidder to set money aside {
    on set aside {
      send outbid to the leading bidder
      price becomes amount
      leading bidder becomes bidder
      when closing time is within 2 minutes {
        closing time becomes 2 minutes from now
      }
      send news to every screen watching the lot
      answer leading
    }
    on refused, answer over your limit
    on no answer in 2 seconds {
      send release to the bidder
      answer try again
    }
  }
}
```

This is how one lot in an online auction takes a bid. The auction is written in a
small language (a DSL) for **actors**: independent things that each own what they
remember, do one thing at a time and talk only by messages.

An auction suits them. Thousands of lots are open at once, and each must take its bids
one after the other, or two people are told they are leading. With one actor for each
lot, nothing has to be locked. Two bids for one lot wait in line, and two lots never
wait for each other.

[Delight](../../README.md) checks the program and turns it into JSON. An *implementor*
reads the JSON and runs the auction.

| Read | |
|---|---|
| [lots.delight](lots.delight) | one lot, from opening until the hammer falls |
| [bidders.delight](bidders.delight) | one person, and the money they have set aside |
| [invoices.delight](invoices.delight) | collecting the money |
| [sales.delight](sales.delight), [screens.delight](screens.delight) | a sale with its lots; an open web page |
| [usual.delight](usual.delight) | failing, mailboxes and sleep, once for all of them |
| [outside.delight](outside.delight), [values.delight](values.delight) | the bank, the phone, the staff; what the values are |
| [actors/](actors/README.md) | the language: its spec, grammar and checks |
| [by-hand/](by-hand) | the same auction in TypeScript, with its own actor runtime and tests |
| [lots.json](lots.json) | what an implementor reads |

## Where the language stops

This is the most important choice in the example. A language for behaviour can slide,
one useful feature at a time, into a poor programming language. This one draws a line:

- **Changes and conditions are in the program.** `price becomes amount`, `when amount
  is below lowest bid`. Someone from the auction house can check them.
- **Calculation is a named rule.** The program says that a rule exists, what it is
  worked out from, and in a comment what it means. The implementor writes it:

```delight
/// The opening price, and after the first bid one step above the price. The
/// house has a table of steps.
lowest bid is money, worked out from opening price, price
```

There is no `+`, no loop and no variable, so there is no place to begin a formula. The
one exception is `goes up by 1`, because counting is part of the story.

The test for a line: **would the auctioneer talk about it?** "The price becomes the
amount" passes. "Round up to the next step in the table" is the bookkeeper's business,
and gets a name.

The auction needs five rules. Each is a short function without side effects, which is
the easiest kind of code to write and to test.

## Next to the code

Collecting the money:

```delight
at next try {
  ask the bank to take payment {
    on taken {
      status becomes paid
      send release to the leading bidder
      send result to the sale
    }
    on declined {
      times declined goes up by 1
      when times declined is below 3 {
        next try becomes 1 day from now
      }
      otherwise {
        status becomes unpaid
        send release to the leading bidder
        send result to the sale
      }
    }
    on no answer in 30 seconds {
      send help needed to the staff
      next try becomes 1 hour from now
    }
  }
}
```

The same in [by-hand/invoice.ts](by-hand/invoice.ts):

```ts
async collect(): Promise<void> {
  const { state, env } = this;
  const totalDue = env.rules.totalDue(state.price);
  const reply = await within(30_000, env.bank.takePayment(this.key, state.leadingBidder, totalDue));
  if (reply === 'taken') {
    this.settle('paid');
  } else if (reply === 'declined') {
    state.timesDeclined++;
    if (state.timesDeclined < 3) this.alarm('collect', Date.now() + 24 * HOUR);
    else this.settle('unpaid');
  } else {
    this.tell(() => env.staff.helpNeeded(Invoice.kind, this.key));
    this.alarm('collect', Date.now() + HOUR);
  }
}

private settle(status: Status): void {
  this.state.status = status;
  this.send(Bidder, this.state.leadingBidder, 'release', { lot: this.key });
  this.sendResult();
}

private sendResult(): void {
  const { sale, status, price } = this.state;
  this.send(Sale, sale, 'result', { lot: this.key, status, price });
}
```

The two are close in size, and that is no accident: on top of a good actor library,
code is already short. What the DSL adds here is that an auctioneer can read it, and
that a forgotten "on no answer" is an error.

## Measured

<!-- measure -->
| | Lines | Tokens |
|---|---:|---:|
| In Delight | 278 | 1136 |
| By hand, in TypeScript | 552 | 5440 |
| **By hand / Delight** | **2.0x** | **4.8x** |
| The DSL's definition, written once | 438 | 4519 |
<!-- /measure -->

Tokens are the fairer number. The program has one idea on each line, so it has many
short lines.

Read the 4.8x with care:

- **More than half of the code by hand is generic.** [runtime.ts](by-hand/runtime.ts)
  is 3,138 of the 5,440 tokens (58%): mailboxes, saving, trying again, timers, sleep and
  groups. A library such as Akka or Orleans provides that. **Without it the ratio is
  2.0x.**
- **The rest is mostly facts.** Five kinds of actor, fourteen messages and what each one
  does have to be said in any language.
- **The TypeScript runs, and the DSL does not.** The DSL needs an implementor, which is
  written once and then runs every program in this language.
- **The runtime by hand is small on purpose.** It runs in one process. The DSL also
  promises that it does not matter which machine an actor is on, and keeping that
  promise takes far more code, in a library or in an implementor.

## Why it is simpler

- **What goes with a message is said once**, where it is understood. `send result to the
  sale` appears four times, and nobody repeats the lot, the status and the price.
- **A message takes effect as a whole.** The [spec](actors/README.md#what-a-program-can-count-on)
  promises that a failure halfway changes nothing and sends nothing. By hand, that is
  the most delicate part of the runtime.
- **A time is something to remember.** `closing time becomes 2 minutes from now` also
  moves the timer. By hand these are two steps, and a lot that forgets the second closes
  early.
- **Failing is decided in one place.** [usual.delight](usual.delight) holds for every
  kind, and a screen that differs says so itself.

## What the checks catch

TypeScript finds a misspelled message in good code by hand, and so do the checks here.
These it accepts:

| Mistake | Code |
|---|---|
| A message that nobody sends | `never-sent` |
| A kind of actor that no message reaches, so that there is never one | `never-reached` |
| Asking without a plan for silence | `no-time-limit` |
| Two kinds that could wait for each other's answer for ever | `waits-in-turn` |
| Sending a message and ignoring that it is answered | `must-ask` |
| Declaring an answer and never giving it | `never-given` |
| No decision about failing, a full mailbox or sleep | `no-failure-rule`, `no-mailbox`, `no-sleep` |
| A mailbox that may drop what must never be lost | `can-be-dropped` |

They are declared as data in [dsl.yaml](actors/dsl.yaml), and each is tested in
[diagnostics.test.ts](diagnostics.test.ts).

Some mistakes are out of reach, because the checks do not follow a path through the
program. A message can carry a value that its sender does not know, which TypeScript
would find. The [spec](actors/README.md#what-the-checks-cannot-see) has the list.

## What an implementor still writes

- **Once, for every program:** a runtime that keeps the nine promises of the spec, and an
  interpreter or generator on top. A real one would build on an actor library.
- **For each program:** the five rules, and the connections to the website, the phone, the
  bank and the staff.

To prove that the JSON is enough, we wrote a throwaway interpreter of 110 lines (2,223
tokens) on top of the runtime by hand. It and the auction by hand were given the same
60,000 random steps: bids, waits, failures to save, restarts, and a bank that declines
or stays silent. After each step both had given the same answers and sent the same
things to the outside. Both use the same runtime, so this proves the program and its
JSON, not the runtime, which has [its own tests](by-hand/runtime.test.ts).

That interpreter is about as large as the auction by hand without its runtime. So for
one program the DSL saves no code. It pays off with the second program, or when people
who do not write code have to agree on the rules.

## Best practices

**1. Decide where the language stops, and make it impossible to go on.** Let the program
say what changes and when, and give every calculation a name: `lowest bid is money,
worked out from opening price, price`. A rule that is only advice will be broken, so the
grammar has no arithmetic at all.

**2. Promise the hard things in the spec.** "A message takes effect as a whole" is one
sentence there, and holds for every line of every program. The program only says where it
wants more, with `is never lost or repeated`.

**3. Make people answer the questions they forget.** What if nobody answers? What if it
fails? What if the mailbox is full? Each is an error until it is answered. Give the
answers a common place, so that asking does not cost six lines for each kind.

**4. Turn a problem you cannot check into one you can.** Two actors that wait for each
other are hard to find, because the checks do not follow paths. So a kind says at its top
whom it asks, and whoever is asked may not ask. This is stricter than needed, easy to
explain, and rules out every circle.

**5. Leave out what the program must not know.** Nothing in the language names a machine,
an address or a process. Nobody has to be told not to depend on them.

**6. Let names carry meaning.** `the leading bidder` is a bidder, because its last word
says so. That made type notes unnecessary, and a check keeps it true.

**7. Say what a phrase does, not what it is called.** Five AI readers, each new to the
language, explained drafts of this program without the spec. `arrives at least once` left
them guessing about repeats, so the promise became stronger and its words became `is never
lost or repeated`. `can wait for the bidder` sounded like patience. Now it is `other
messages wait while it asks the bidder`.

**8. Let the readers test the program, not only the words.** The first one noticed that a
late, repeated `outbid` could release money for a newer bid. That was a fault in the
auction, and it was visible because the program could be read.

### When not to use a DSL here

- **You have one system, one team and an actor library you like.** Then the honest gain is
  2x in size, and the implementor costs more than that.
- **The work is mostly calculation**, such as pricing or matching. Nearly everything would
  be a named rule, and the program would say little.
- **Nothing is shared or long-lived.** A request that reads a database and answers needs
  no actor.
- **One change must cover many things at once**, such as moving money between two accounts.
  A database transaction says that better than messages.
- **You start wanting `+` and loops.** Then those lines are code. Write them as code, and
  give them a name here.
