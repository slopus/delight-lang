# A distributed backend

```delight
offers hold seats {
  for customers

  takes show, basket, seats
  refuses unknown seat "There is no such seat."
  succeeds once for each basket

  at most 10 times a minute for each customer
  answers within 2 seconds, 99.95 percent of the time

  after 8 minutes, let seats go, unless sold
}

follows show added {
  to put its seats on sale
}
```

These lines are from **Encore**, a backend that sells concert tickets in Europe and
America. Most days are quiet. When a big show goes on sale, half a million people come
at once.

Encore runs on many machines, and any of them can be slow or gone. The program does
not mention one. It says what each service owns, what it promises, what it needs, and
what people get when a promise cannot be kept. It is written in a small language (a
DSL). [Delight](../../README.md) checks it and turns it into JSON. An *implementor*, a
program written once, reads that JSON and keeps the promises.

| Read | |
|---|---|
| [encore](encore.delight) | regions, people, and how a new version arrives |
| [shows](shows.delight), [seats](seats.delight), [tickets](tickets.delight) | what is on, who has which seat, and the door |
| [orders](orders.delight), [payments](payments.delight) | buying: the seats and the money, or neither |
| [customers](customers.delight), [mail](mail.delight), [suggestions](suggestions.delight) | personal data, and what happens after a sale |
| [companies](companies.delight) | the bank and the mail company |
| [rush](rush.delight) | the waiting line, and what stops first |
| [words](words.delight) | the words that services share |
| [backend/](backend/README.md) | the language: its spec, grammar and checks |
| [by-hand/](by-hand/encore.ts) | the same backend in TypeScript, with tests |
| [encore.json](encore.json) | what an implementor reads |

## Next to the code

Buying takes the money and the seats, or neither:

```delight
all or nothing {
  needs Payments to take payment
  needs Seats to sell seats

  if one fails, undo all
  without an answer, refuse "Not sold. If you paid, you get it back."
}
```

By hand, this needs a record of what has begun, in case the machine stops halfway.
This is about a third of that code, from [context.ts](by-hand/engine/context.ts):

```ts
try {
  for (const [step, args] of steps) await this.#send(step, args, undefined, attempt);
  return await this.change((tx) => {
    const begun = tx.get<Begun>('all or nothing', id);
    if (begun?.attempt !== attempt || begun.undoing) throw new NoAnswer();
    tx.delete('all or nothing', id);
    tx.delete('tasks', `undo ${id}`);
    return finish(tx);
  });
} catch (e) {
  const { value: done } = await database.change(this.place, (rows) => {
    const begun = rows.get<Begun>('all or nothing', id);
    if (begun?.attempt === attempt) {
      rows.put('all or nothing', id, { attempt, undoing: true });
      rows.put('tasks', `undo ${id}`, { ...rows.get<Task>('tasks', `undo ${id}`)!, due: Date.now() });
    }
    return rows.get<{ value: R }>('done', this.#work.id!);
  });
  if (done) return done.value;
  throw e instanceof NoAnswer ? new Refusal(refuse) : e;
}
```

Each line is there because of something that went wrong: a payment that arrives after
its refund, two machines that both undo, a repeat that comes when all is done.

## How much simpler

<!-- measure -->
| | Lines | Tokens |
|---|---:|---:|
| In Delight | 427 | 1677 |
| By hand, in TypeScript | 1241 | 13335 |
| **By hand / Delight** | **2.9x** | **8.0x** |
| The DSL's definition, written once | 833 | 7175 |
<!-- /measure -->

Tokens are the fairer number, since the program puts one idea on a line.

| By hand | Lines | Tokens | Against Delight, in tokens |
|---|---:|---:|---:|
| Generic machinery: [engine/](by-hand/engine/) | 768 | 8923 | |
| Encore itself | 473 | 4412 | 2.6x |

- **Two thirds of the code is generic.** Asking again, doing things once, undoing,
  delivering news, the waiting line and new versions would be the same for any
  backend. **Against a library that did all of this, the language is 2.6 times
  smaller, not 8 or 10.**
- **The code does a little more than the program.** The bodies of its 22 offers and
  followers, such as how free seats are found, are 1,473 tokens. The program only names
  what they do, and an implementor needs them too.
- **The code runs, and the DSL does not.** It needs an implementor, which is written
  once and then runs every backend in this language.
- **Both lean on a database** that copies data between regions and changes related
  records together. The code by hand has only an interface for it, and the tests have
  one in memory. The hardest networking is inside that database.

## Why it is simpler

- **A promise replaces its mechanism.** `succeeds once for each basket` stands for a
  key, a stored answer, a check before and another inside the change, and a number for
  each try. The [spec](backend/README.md#what-every-backend-does) says it once.
- **Failure has one place.** What happens without Seats stands under `needs Seats`.
- **Promises can be compared.** In code, a time limit is a number in a call. Here it is
  a fact about an offer, so a check sees that another offer promises too much.

## What the checks catch

All of these are valid TypeScript, and an error here (a warning where it says so):

| Mistake | Code |
|---|---|
| A service needs something that nobody offers, or that is not for it | `not-offered`, `not-allowed` |
| Services need each other in a circle | `circle` |
| Nothing says what happens when a service is slow or gone | `needs-plan` |
| An answer within 1 second that waits for one that may take 2 | `too-fast` |
| 99.9 percent, on top of 99 | `too-sure` |
| An answer that is fresher than what it is made from | `too-fresh` |
| Something that changes data, and does not say what a repeat does | `needs-repeat` |
| A payment in an `all or nothing` that nothing can undo | `cannot-undo` |
| Two services that own the same data | `two-owners` |
| "One basket for a seat", promised where no change could guard it | `needs-in-one` |
| An email address in the news, or kept outside its region | `leaves-region` |
| A card number that is kept | `keeps-secret` |
| News that nobody follows (a warning) | `nobody-follows` |
| An offer that nobody ranked for a rush | `needs-rank` |

Each is tested in [diagnostics.test.ts](diagnostics.test.ts). The checks compare a
promise with each thing it depends on, but do not add up several. They cannot tell
whether a promise can be kept at all.

## What an implementor still has to write

- **The engine**, once: the spec's 25 promises.
- **What each offer does inside.** `find shows` promises an age and a speed. Which
  shows it finds is code.
- **The edges**: the database, the network, signing in, the bank's real interface.

The code by hand was tested on a small simulated network that delays, drops and
repeats messages, cuts regions off from each other and stops machines. In the 300
random runs we tried, everyone who paid had their seats, and nobody paid twice.

To see whether the JSON is enough, we wrote a throwaway implementor of 103 lines, 2,129
tokens. It takes every promise from `encore.json`, and the engine and the bodies of the
offers from the code by hand. It passes the same tests. Then both got the same 10,000
random steps on a bad network. They gave the same answers and ended with the same data,
charges, emails and calls to the team.

That shows that the JSON says what the engine needs. It is not a second engine, so it
does not show that the spec is complete.

## Best practices

**1. Say what people get, and let mechanisms follow.** The language has no word for
retry, cache, queue or replica. It has `may be 1 minute old`, `every follower acts on
it once` and `survives the loss of a region`. A ticket seller can decide those.

**2. Make failure part of the grammar of needing.** `needs Seats to see basket` alone
is an error. The person who writes it is the one who knows what a buyer should see.

**3. Offer few plans, each with a name.** Refuse, use the last answer, leave it out,
keep trying: four plans covered all of Encore. A free choice of time limits and
fallbacks would be code again.

**4. Turn facts into promises that can be compared.** `answers within 2 seconds` is
useful to a reader. It pays off again when a check holds it against the 5 seconds of
the bank.

**5. Name what is kept together, not how it is split.** `kept together for each show`
says what can be guarded. So the check can refuse "one basket for a seat" where the
seats of a show are not in one place.

**6. Promise the hard cases in the spec, not in the program.** What does
`succeeds once` do with a repeat, or after a refusal? All five readers of our drafts
asked. The answer is the same for every backend, so the spec gives it.

**7. Let cold readers find the false sentence.** A draft said "You have not paid" when
the bank gave no answer. A reader saw that this can be untrue. Now it says "If you
paid, you get it back."

**8. Read the spec against the code.** The spec says that only the owner of a basket
may buy it. By hand, a stranger who repeated the request got the order of someone else,
and all tests passed. The sentence found it.

### When not to use a DSL here

- **One service and one database are enough.** Most backends are like this. A function
  call needs no plan for failure.
- **You have a platform that does this already**, and one team that knows it. Its
  settings and a review may do.
- **The hard part is inside the services.** Prices, search and seating plans are code.
  This language only says what surrounds them.
- **You cannot build or get the engine.** Without one the program is a careful
  document. The checks still help, but nothing keeps the promises.
