# Durable workflows

```delight
step book the crew {
  done by planning board
  gives crew
  to undo, release the crew
  if it fails, the work goes to planner
}

tell customer "We hold {moving day} for you. Please pay the deposit of {deposit}."

wait for deposit paid {
  to undo, pay the deposit back
    unless it ends in the last 7 days before moving day

  after 3 days, remind customer
  after 4 more days, end as not paid
}
```

These lines are from the process of a moving company. A move takes weeks or months. It passes
through the hands of a surveyor, a planner, a crew, a bank and the council. People forget
to answer, customers change the day, and the computers restart many times before it is over.

Such a process is called a durable workflow. This one is written in a small language
(a DSL) that someone in the office can read and correct. [Delight](../../README.md)
checks it and turns it into JSON. An *implementor* reads the JSON and runs the process.

Read the program in the order of the work.

| | |
|---|---|
| [move](move.delight) | the whole: what a move goes through, and how it can end early |
| [price](price.delight), [booking](booking.delight), [moving](moving.delight), [settling](settling.delight) | the stages, from the first visit to the last bill |
| [storage](storage.delight), [claims](claims.delight) | jobs that are done only when needed: no keys yet, something broke |
| [customer](customer.delight) | what a customer can see, ask, change and cancel |
| [people](people.delight) | who takes part, and who may approve what |
| [record](record.delight) | what is kept, and how the process itself has changed |

The language is in [process/](process/README.md): its spec, grammar and checks. What an
implementor reads is [move.json](move.json). The same process in TypeScript is in
[by-hand/](by-hand/move.ts).

## Next to the code

A high price needs approval:

```delight
ask for approval of price {
  from manager
  if refused, back to set the price

  after 1 day, turn to owner
  after 2 more days, end as no offer
}
```

By hand, on top of an engine, from [price.ts](by-hand/price.ts):

```ts
do await setThePrice(flow);
while (move.price! > 5000 && !(await approved(flow)));

async function approved(flow: Flow): Promise<boolean> {
  const decision = await flow.ask('approve the price', manager, () => `Do you approve this price? ${pounds(factsOf(flow).price)}`, {
    gives: { yes: 'yesNo' },
    patience: [
      { after: days(1), turnTo: owner },
      { after: days(2), end: 'no offer' },
    ],
  });
  return decision!.yes;
}
```

This looks simple because the engine does the hard part. Here is the piece that asks
a service, from [flow.ts](by-hand/engine/flow.ts), a little shortened:

```ts
const asked = this.#run.find(attempt, 'begun');
if (!asked) await this.#run.write({ key: attempt, what: 'begun' });
const id = `${this.#run.id}/${service.ifUnsure ? attempt : key}`;
unsure = asked !== undefined;
if (!asked || !service.ifUnsure) {
  try {
    const given = await this.#run.world.call({ id, service: service.name, what, facts: { ...facts }, undoes });
    return await this.#run.write({ key, what: 'done', by: service.name, facts: given, id });
  } catch (e) {
    unsure = !(e instanceof Refused);
  }
}
```

After a restart the journal may say that the council was asked for a permit, but not what it
answered. Did it work? The program has two lines for that: `not safe to ask twice` and `if unsure whether
it worked, ask planner`.

## How much simpler

<!-- measure -->
| | Lines | Tokens |
|---|---:|---:|
| In Delight | 351 | 1539 |
| By hand, in TypeScript | 1018 | 10764 |
| **By hand / Delight** | **2.9x** | **7.0x** |
| The DSL's definition, written once | 729 | 9216 |
<!-- /measure -->

Tokens are the fairer number. The program puts one idea on a line, so its lines are
many and short.

| By hand | Lines | Tokens | Against Delight, in tokens |
|---|---:|---:|---:|
| The engine: [engine/](by-hand/engine/flow.ts) | 565 | 6396 | |
| The move itself | 453 | 4368 | 2.8x |

- **It is 7 times, not 10.** Most of the program is facts: who does what, how
  long to wait, what to say. Any language has to say those.
- **If a library supplied the whole engine, it would be 2.8 times.** The engine is 59% of the code by
  hand. Products for durable workflows provide much of it, not all: the journal, timers and retries. Reminders, handing work over,
  approvals and changes halfway would still be yours to write.
- **The code by hand runs. The DSL does not.** It needs an implementor, which is
  written once and then runs every process in this language. Ours is about as large as
  the engine, so for a single process the DSL saves no code.

## Why it is simpler

- **What is undone stands next to what is done.** Nobody keeps a list of what to
  undo. By hand, the engine collects it while the work runs, and collects it again after a restart.
- **Waiting always has an end.** `after 3 days, remind customer` and what follows
  read like a note on a desk. By hand each is a timer that must survive a restart.
- **Facts have names, and nobody passes them on.** `{crew}` is the crew that is booked
  now, also after the day was changed.
- **The people who do the work can check it.** Four readers who had never seen the language,
  AI models without its manual, read drafts of this program. The fourth answered ten
  questions correctly, such as whether a customer who cancels 5 days before the move gets the
  deposit back.

## What the checks catch

TypeScript accepts all of these, and Delight reports them:

| Mistake | Code |
|---|---|
| Someone is asked, and nothing says what happens if they never answer | `waits-forever` |
| A step that does not say how it is undone, while a later one may still fail | `no-undo` |
| Ending the process where there is no way back | `no-way-back` |
| `{crew}` in a message that is sent before the crew is booked | `early` |
| A fact from a branch that may not have been taken | `skipped` |
| A status page that shows a fact nobody knows yet | `maybe-unknown` |
| A question to someone who has no way to answer | `cannot-answer` |
| An approval by someone who may not give it, also when it is passed on | `may-not-approve` |
| Waiting for news that nobody can report | `nobody-reports` |
| `on yes` without `on no` | `leads-nowhere` |
| A service that may be asked twice after a restart, and nobody thought about it | `asks-twice` |
| A new step, and no word about the moves already under way | `under-way` |

Each is tested in [diagnostics.test.ts](diagnostics.test.ts). The checks do not add up
times, so a deadline that is shorter than the waiting inside it is not reported. The
[spec](process/README.md#what-the-checks-cannot-see) lists what else they cannot see.

## What an implementor still has to write

- **The engine**, once: the journal, going on after a restart, timers, retries, undoing,
  and changes halfway.
- **The connections:** e-mail, the web page, the office app, and one call for each step
  that a service does.
- **The form of words:** how a date or an amount looks, and in which language.

To see that the JSON is enough, we wrote a throwaway one that knows the move only from
`move.json`: 366 dense lines, 6,917 tokens. It shares only the calendar with the code by hand,
works in another way, and gives the same results. We ran both through 4,000 random moves, with silent people,
failing services, lost answers, new days and cancellations. They sent the same messages at the
same minute and asked services for the same things. In 1,787 of these moves, several things
were finished in the same moment and undone later. The program gives those no order, so there we compared
what was done and said, and not when.

Then we ran each move again on both, with a restart at a random point, and compared what the
services did with the run without one. It was the same in all but one move, where the
planner never answered during the undoing, and that open order decided what was still waiting. We left
out 1,453 of the 8,000 runs, because the planner had been asked whether something worked, and
that may rightly change what follows.

It does not read everything. What is kept and forgotten, and what happens to moves that
began with an older process, were tested only in the code by hand.

## A workflow, a state machine, actors or an agent?

| Use | When | Such as |
|---|---|---|
| **A workflow** | There is a plan with a beginning and an end. It takes longer than a computer stays on, and other people do most of the work. | a move, an adoption, an insurance claim, a mortgage |
| [**A state machine**](../machine/README.md) | There is no plan, only situations. What happens next depends on what someone does now, and much of it is over in seconds. | a call, a player, a login |
| [**Actors**](../actors/README.md) | Many things live at the same time, each with its own memory, and send each other messages. None of them ends. | auctions, rooms, accounts |
| [**An AI agent**](../agent/README.md) | Nobody can write down the steps before. The next one depends on judgement. | finding out why a booking failed |

They work together. A step of a workflow can be `done by` an agent, and an agent can start a
workflow when the steps are known. When you draw a workflow and most arrows go
back, it is a state machine. When a state machine has a line of states that each wait for
one person, it is a workflow.

## Best practices

**1. Put the way back next to the way forward.** `to undo, release the crew` is a line of
the step that books the crew. In a list at the end, someone would forget to add to it. Look for
pairs in your domain, and write them in one place.

**2. Make silence a case.** People forget to say what happens when nobody answers. So
leaving it out is an error, and reminders alone do not count. In our first draft, a quote
that nobody in the office approved told the customer "Thank you for asking us". A reader
saw it because the line was there.

**3. Mark the point of no return.** `then, with no way back` splits the process in two.
Before it every step must say how it is undone, or `nothing to undo`. After it nothing may
end the process. One line gives the checks something to check.

**4. Ask the hard question in plain words.** "Is this operation idempotent?" gets no answer in an
office. `safe to ask twice` does. If it is not safe, the next line says whom to ask.

**5. Count time in one way, and show it.** `after 3 days` and then `after 7 days` can mean day
7 or day 10. With `after 4 more days` nobody has to guess, and a check asks for the
word `more`.

**6. Say who "it" is.** Readers stumbled over short words. `but not in the last 7 days` left open
whether the day of cancelling counts or the day of the refund, and became `unless it ends in the
last 7 days`. `final stage` was read as "the last one", and became `, with no way back`.
`if any of them fails` seemed to clash with `the work goes to planner`, and became `if a
service cannot do one of them`.

**7. Let the program describe today, and list how it changed.** Old cases go on under new
rules. `added get a parking permit` with `those already under way do it too, unless they
are past it` is a decision the office must make, so it is in the file, with its reason.

**8. Compare two implementations, with restarts.** The code by hand passed all of its tests.
Then it had to agree with a second one. It turned out that after a restart
while a move was ending, it could forget to release the crew, or book a new day for a move that was
over. Both are fixed, and have a test now.

### When not to use a DSL here

- **It is over in a few seconds.** A function and a database transaction are enough.
- **Only developers read it, and there is one process.** Use a library for durable workflows and write
  plain code. You keep loops, types and a debugger.
- **The work is mostly calculation.** This language compares a fact with a number and no more.
  Put the calculation in a service, and let a step ask it.
- **Every case is different.** If the office decides each time what comes next, a list of
  tasks serves them better than a process they have to get around.
