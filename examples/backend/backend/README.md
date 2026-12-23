# `backend`: services and what they promise

A backend that runs on many machines, said as promises: what each service owns, what
it offers, what it needs, and what happens when something is slow or gone. A program
never mentions a connection, a retry, a queue or a machine. How the promises are kept
is up to the implementor. What holds for every backend is promised
[here](#what-every-backend-does), once.

Definition: [dsl.yaml](dsl.yaml), grammar: [backend.ohm](backend.ohm). A complete
program: [encore.delight](../encore.delight).

```delight
use "./backend"

backend library

service Loans

owns the loans {
  one record for each book
  refers to reader

  all kept together
  lives in Europe
  survives the loss of a data centre
}

offers borrow {
  for readers

  takes book
  succeeds once for each book

  answers within 1 second, 99.9 percent of the time
}
```

A program may be split over files that `import` each other. They share all names. A
file has at most one service, at its top. Names of services, companies and regions
begin with a capital. All others are one or more words in small letters.

## What every backend does

A program does not say these things, and an implementor does all of them.

**Asking and answering**

1. A request goes to any machine of the service, and to another one when there is no
   answer. This may repeat a request. That is safe, because every offer looks,
   `succeeds once`, or is `safe to repeat`.
2. `succeeds once for each basket`: a repeat gets the first answer. A refusal is not a
   success, so it may be tried again. What was undone may succeed again.
3. A refusal goes back through every service to the person, with its own words. It is
   an answer. "Without an answer" means that none came in time, or that the service
   had too much to do. What was asked may still have happened.
4. An answer within the time of the offer counts, whatever was tried to get it. The
   goals for speed and for how often are the same line, and are measured together.

**Who may ask**

5. Only those after `for`. `everyone` needs no sign-in. Who asks is proven, for people
   by signing in and for services by the network. Anyone else is refused.
6. The person a request began with goes along with it. `only their own basket` is
   checked by the service whose record of the basket refers to a customer, also when
   another service asks for that person.

**Data**

7. Only its owner reads or changes data. Others ask.
8. What is kept together changes alone and as a whole. A record, the news about it and
   the mark that it succeeded are kept in one change, or not at all.
9. `never more than` is checked in that same change. The second one is refused.
10. After `survives the loss of`, nothing that was answered is lost, and the service
    goes on. After a larger loss it waits until the place is back.
11. A word that is `of` another leads to it: the code of a basket has the code of its
    show in it. So what takes a basket finds what is kept together for its show.
12. `may be 1 minute old` allows a copy. The age of an answer is that of its oldest
    part. A part with an age of its own, and one used `without an answer`, do not count.
13. Personal data is only handled in the region of its person. A service that asks for
    it runs there. A secret is passed on, and never written anywhere.

**All or nothing**

14. The steps are taken in the order they are written. When one is refused or gives no
    answer, every step is undone by what it is `undone by`, the last first. That
    includes the one that failed, since it may have happened.
15. This finishes, one way or the other, also when the machine that began it stops.
    Undoing is tried until it works.
16. An undone try is over: a late request that belongs to it does nothing. The next try
    is a new one, for companies too, and an undo of the old one does not touch it.
17. A repeat that arrives when all is done gets the answer, and begins nothing.
18. When what a time waits for is undone, the time starts again. After a failed sale a
    basket is held for another 8 minutes.

**News**

19. `every follower acts on it once`: each follower gets it, however long that takes,
    and what it changes happens once.
20. `in order for each show`: a follower gets the next news about a show after it has
    acted on the last.
21. A follower that needs something and may `keep trying` does so for that time. Then
    the team is called. It is also called when anything that nobody waits for is refused.

**A rush**

22. The fuller a service is, the more it stops, in the order of the program. What is
    offered to services stops with the offer it is needed for. What is never stopped
    waits its turn.
23. Those over `at most 10 times a minute` see the words for people turned away. A
    repeat does not count.
24. In a waiting line, asking again keeps the place. Who comes back after their turn
    joins at the end. A turn ends early only when what follows `until they` succeeds.

**New versions**

25. A promise is broken when a new version keeps the goals of an offer less often than
    it says. When that goes on for the time given, everyone goes back to the version
    before, and the team is called.

## Declarations

### `service`, and `owns the`

`owns the <name> { ... }` says what data the service has. The first four are needed.

| Line | Meaning |
|---|---|
| `one record for each show` | What a record is found by. |
| `kept together for each show`, `all kept together` | What changes as one. Bigger is simpler, smaller is faster. All data of one service that an offer changes at once must be kept together in the same way. |
| `lives in the region of the show`, `lives in Europe` | Where it is. |
| `survives the loss of a machine`, `... a data centre`, `... a region` | The largest loss that costs nothing. |
| `refers to show, customer, seats` | Codes of things that others may own. |
| `holds artist, city` | Facts that are kept nowhere else. |
| `never leaves the region` | Needed for personal data. |
| `never more than 6 seats for a customer in one show` | What nobody may ever see, with `{ say "..." }` for who is refused. The thing counted is the record itself (`basket`) or a list in it (`seats`). `in one` names what the data is kept together for. |

### `offers`

| Line | Meaning |
|---|---|
| `for everyone`, `for customers`, `for Orders` | Who may ask. One line for each. |
| `for customers, only their own basket` | See promise 6. |
| `takes show, seats`, `gives basket` | What goes in and comes out. |
| `refuses basket gone "..."` | A reason to say no, and its words. |
| `may be 1 minute old`, `always up to date` | It only looks. The oldest an answer can be. |
| `never older than what the customer has already seen` | Nothing they saw disappears again. |
| `succeeds once for each basket` | It changes something, and a repeat does not. |
| `safe to repeat` | It changes something, and doing it twice is the same as once. |
| `at most 10 times a minute for each customer` | Fairness. |
| `answers within 1 second, 99.9 percent of the time` | The goal. |
| `never leaves the region` | Needed when it takes or gives personal data. |
| `after 8 minutes, let seats go, unless sold` | Another offer of this service, done by itself after that time. |
| `undone by return seats to basket` | The offer of this service that undoes it. It must be `safe to repeat`. |
| `announces show added` | News that goes out when it succeeds. |
| `ends on 1 March 2027 "..."` | From the start of that day (UTC), all it says is this. |

### `needs`

`needs Seats to list free seats { ... }`, inside an offer or a `follows`.

| Line | Meaning |
|---|---|
| `may be 1 hour old` | How old the answer may be. Without it, as old as the offer's own. |
| `without an answer, refuse "..."` | The offer is refused with these words. |
| `without an answer, use the last one, up to 5 minutes old` | When there is none, the offer gives no answer. |
| `without an answer, leave it out` | The offer answers without it. |
| `without an answer, keep trying for 7 days, then call the team` | When nobody waits: in `follows`, or after `afterwards needs`. |

`afterwards needs ...` happens after the offer has answered.

`all or nothing { ... }` holds several `needs` lines without a block, then
`if one fails, undo all` and `without an answer, refuse "..."`.

### `news` and `follows`

| Line | Meaning |
|---|---|
| `tells show, seats` | What is in it. |
| `every follower acts on it once`, `may get lost` | One of these is needed. |
| `in order for each show` | See promise 20. |

`follows show added { ... }` holds `to <what it does>`, in free words, and may have
`needs` and `announces`.

### The rest

| Declaration | Meaning |
|---|---|
| `company Bank { ... }` | Someone else's service: `we sign in with the secret named "BANK_KEY"`, and what it `offers`. |
| `regions`, `people who sign in` | Their names. |
| `every new version { ... }` | `starts with 1 percent of requests`, `doubles every 10 minutes`, `goes back if promises are broken for 2 minutes`. |
| `waiting line for hold seats { ... }` | `one line for each show`, `first come, first served`, `5000 customers in each line have a turn at once`, `a turn lasts 10 minutes, or until they buy tickets`, `people in line see "..."` with `{place}` in it. |
| `when there is too much to do { ... }` | `first stop`, any number of `then stop`, `never stop`, and `people turned away see "..."`. Every offer for people has its place here. |

### Words

What services tell each other, by kind: `codes`, `codes with a region`, `text`,
`money`, `times`, `yes or no`, `lists`, `personal` (text about a person) and `secret`
(text). `basket, of a show` is promise 11. A list has `each a seat`, or
`each with ticket, seat`.

## AST

Every key is always present. Times are milliseconds. A program over several files has
one block for each, with `null` or `[]` where the file says nothing.

```ts
type Backend = {
  kind: "backend";
  service: Service | null;
  regions: { kind: "region"; name: string }[];
  people: { kind: "person"; name: string }[];
  versions: { kind: "versions"; startPercent: number; doubleEveryMs: number; backAfterMs: number } | null;
  companies: { kind: "company"; name: string; doc: string | null; secret: string; offers: Offer[] }[];
  lines: {
    kind: "line"; offer: string; doc: string | null; each: string; order: "first come";
    turns: number; turnMs: number; until: string; say: string;
  }[];
  overload: {
    kind: "overload"; stop: { kind: "stop"; offers: Ranked[] }[]; never: Ranked[]; say: string;
  } | null;
  words: { kind: "words"; doc: string | null; words: Word[] }[];
}
type Ranked = { kind: "ranked"; offer: string }

type Service = {
  kind: "service"; name: string;
  stores: Store[]; offers: Offer[]; news: News[]; follows: Follow[];
}

type Store = {
  kind: "store"; name: string; doc: string | null; key: string;
  refers: { kind: "refer"; name: string }[];
  holds: { kind: "hold"; name: string }[];
  together: { kind: "together"; each: string | null };         // null: all
  lives: { kind: "lives"; region: string | null; regionOf: string | null };   // one of them
  staysInRegion: boolean;
  survives: "a machine" | "a data centre" | "a region";
  nevers: { kind: "never"; moreThan: number; what: string; for: string; in: string | null; say: string | null }[];
}

type Offer = {
  kind: "offer"; name: string; doc: string | null;
  for: { kind: "caller"; type: "everyone" | "people" | "service"; who: string; onlyOwn: string | null }[];
  takes: { kind: "input"; name: string }[];
  gives: { kind: "output"; name: string }[];
  refuses: { kind: "refusal"; name: string; say: string }[];
  oldMs: number | null;                                        // 0: always up to date; null: it changes something
  notOlderThanSeenBy: string | null;
  staysInRegion: boolean;
  once: { kind: "once"; each: string } | null;
  safeToRepeat: boolean;
  rates: { kind: "rate"; atMost: number; per: "second" | "minute" | "hour" | "day"; each: string }[];
  answersMs: number; percent: number;
  timers: { kind: "timer"; afterMs: number; offer: string; unless: string | null }[];
  undoneBy: { kind: "undo"; offer: string } | null;
  announces: { kind: "announce"; news: string }[];
  needs: Need[];
  allOrNothing: {
    kind: "allOrNothing"; steps: { kind: "step"; service: string; offer: string }[]; undo: true; say: string;
  } | null;
  ends: { kind: "ends"; day: number; month: string; year: number; say: string } | null;
}

type Need = {
  kind: "need"; service: string; offer: string; afterwards: boolean;
  oldMs: number | null;                                        // null: as old as the offer's own
  without: {
    kind: "plan"; do: "refuse" | "use the last one" | "leave it out" | "keep trying";
    say: string | null; oldMs: number | null; tryMs: number | null;
  };
}

type News = {
  kind: "news"; name: string; doc: string | null;
  tells: { kind: "told"; name: string }[];
  delivery: "once" | "may get lost";
  inOrder: { kind: "order"; each: string } | null;
}

type Follow = {
  kind: "follow"; news: string; doc: string | null; to: string | null;
  announces: { kind: "announce"; news: string }[]; needs: Need[];
}

type Word = {
  kind: "word"; name: string;
  type: "code" | "text" | "money" | "time" | "yes or no" | "list" | "list of records" | "personal" | "secret";
  hasRegion: boolean; of: string | null;
  each: { kind: "element"; name: string }[];
}
```

## Diagnostics

All are errors, except where it says so.

| Code | When |
|---|---|
| `syntax` | The text does not match the grammar. |
| `not-offered` | A service or company does not offer what is needed of it. |
| `not-allowed` | It does, but not to this service. |
| `circle` | Services need each other in a circle, also through several files. |
| `needs-plan` | Nothing says what happens without an answer. |
| `waits-too-long` | `keep trying` while somebody waits. |
| `nobody-waits` | A refusal, or another plan, where nobody waits for the answer. |
| `too-fast`, `too-sure` | An offer that is refused without an answer promises to be faster, or to work more often, than what it needs. |
| `too-fresh` | An answer is to be fresher than what it is made from. |
| `needs-goal` | An offer does not say how fast it is. |
| `needs-repeat` | It does not say whether it looks, succeeds once or is safe to repeat. |
| `looks-or-changes` | It says more than one of these. |
| `needs-callers` | Nobody may use it. |
| `not-ours` | An offer of a company says whom it is for. |
| `cannot-undo` | A step of `all or nothing` does not say what undoes it. |
| `undo-repeats` | What undoes something is not `safe to repeat`. |
| `not-yes-or-no` | `unless` is followed by something else. |
| `ends-soon` (warning) | Something needs an offer that has an end date. |
| `two-owners` | Two services own the same data, or hold the same fact. |
| `needs-promise` | Data lacks one of its four lines, or news does not say whether it may get lost. |
| `needs-in-one` | `never more than` without `in one`, where only a part is kept together. |
| `no-region` | Something is to be in the region of what has none. |
| `leaves-region` | Personal data may leave its region: by where it is kept, by an offer or in the news. |
| `keeps-secret`, `tells-secret`, `copied` | A secret is kept, or given to others. Data about a person is referred to instead of asked for. |
| `nobody-follows` (warning), `never-announced` | News without a follower, or that nothing announces. |
| `needs-secret` | A company without a way to sign in. |
| `needs-rank`, `ranked-twice` | An offer for people has no place in a rush, or two. |
| `no-line` | A line for each of something that the offer does not take. |
| `needs-part` | A line is missing from a block that needs all of them. |
| `duplicate`, `unresolved`, `wrong-kind` | A name or line is there twice, means nothing here, or means something else. |
| `unused` (warning) | A word that nothing uses, or an offer for services that none needs. |

### What the checks cannot see

- They compare a promise with each thing it depends on, not with all of them together.
  Three needs of 5 seconds each may take 15.
- They do not follow data. A name copied into a field called `city` looks like a city.
- They do not know whether a service has a plan for the `never more than` of another.
- Whether the promises can be kept at all. No check knows how far America is.
