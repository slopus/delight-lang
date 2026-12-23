# example/process

A process that takes days, passes through many hands and must finish even when
machines restart. [The move of a household](../README.md) is a full program in it.

```delight
use "./process"

/// Adopting a dog.
process adoption

begins with a request from family {
  gives email
  gives visit day, a date
}

goes through {
  get to know each other
}
```

A program is one process, split over files by topic. The name after `process` only
says what a file is about. Files that import each other use each other's names as
they are.

## Rules of the whole language

- **The order of the page is the order of the work.** Only `at the same time` and
  `all at the same time` change that.
- **A name** is one or more words with one space between them. It ends at the end
  of its line, a comma, a quote or a brace.
- **A fact** is something that is known about this case, such as `moving day`. The
  request and the steps give facts. Each is given in one place only, and everything
  after it can use it by name.
- **Words in quotes** are what people read. `{moving day}` puts a fact in. How a date
  or an amount is written is up to the implementor.
- **Time** is `10 minutes`, `2 hours`, `3 days` or `1 year`. Days and years follow the
  calendar and the clocks of `times are in "Europe/London"`, so 3 days after 10:00 is
  10:00, also when the clocks change.
- **A line belongs to its block** and may come in any order there. A line that may
  be given once is reported as `duplicate` when it is given twice.

In the AST a time is `{ count, unit }`, with `unit` one of `minute`, `hour`, `day`,
`year`. Text is a list of strings and `{ kind: insert, fact }`.

## What every process does

The program does not say these things, because every process wants them.

1. **Everything is done once.** What was done, asked, answered and told is written
   in a journal first. After a restart the process goes on from there. Nobody is asked
   again, and no message is sent again.
2. **Time goes on during a restart.** A reminder that was due is sent as soon as
   possible, once.
3. **A decision stays decided.** `only if` looks at the fact once, when the work gets
   there.
4. **Only the one who is asked can answer.** After `turn to` or `the work goes to`, the
   answer of the one before no longer counts. An answer that lacks something it
   should give, or gives it in another form, is not accepted.
5. **News that comes early counts.** When the deposit is paid before the process waits for
   it, it does not wait. News that arrives after the process has ended is written down
   and changes nothing.
6. **What was begun at a service is finished**, also when the process ends in the
   meantime. Only then is it known whether there is something to undo.

## The whole

```delight
goes through {
  agree on a price
  book everything
}

then, with no way back {
  move the home
}

if it ends early {
  when cancelled, tell customer "Your move is cancelled."

  then undo what was done, latest first
  if an undo fails or takes 3 days, the work goes to planner
}

if it is not over 1 year after moving day, tell manager "It is still open."
```

| Line | Meaning | In the AST |
|---|---|---|
| `begins with a request from` | Who begins it, and the facts they give. | `begins: { by, facts }` |
| `goes through` | The stages, in order. Until the last of them is done, the process can end early. | `goesThrough.stages` |
| `then, with no way back` | The stages after that. They can only go forward: nobody can cancel, and nothing is undone. | `noWayBack.stages` |
| `when X, tell ...` | One reason for ending early, and who hears about it. It is told before the undoing begins. | `endsEarly.reasons` |
| `then undo what was done, latest first` | One after the other, by when each was finished. | `endsEarly.undo` |
| `if an undo fails or takes ...` | Who does it then. The others wait for it. | `endsEarly.stuck: { after, goesTo }` |
| `if it is not over ... after` | Says so once, at the end of that day. The process goes on. | `notOver` |

Whoever did a step undoes it. A service is told which of its earlier answers to undo.

## Stages and jobs

```delight
stage book everything
if not done 10 days before moving day, end as out of time

job settle a claim, with no way back
for one item
```

Both hold everything below them, up to the next stage or job.

- **A stage** is a part of the process and is done once. Its deadline (`deadline`) is
  the end of that day. A stage that is reached too late ends the process at once.
- **A job** is a process inside the process. It is done where another line says so:
  `first store the goods, then go on`, or `do settle a claim`. `for one` names what it
  is about. The facts of a job `for one` are known only inside it, so ten claims have
  ten amounts.
- **`, with no way back`** must be written on the stages listed there, and on jobs that only
  they use. In the AST these have the kinds `finalStage` and `finalJob`.

## The work

### `step`

```delight
step book the crew {
  done by planning board
  gives crew
  to undo, release the crew
  if it fails, the work goes to planner
}
```

| Line | Meaning | In the AST |
|---|---|---|
| `done by` | A person, who is asked to do it and says when it is done, or a service, which is called. | `by` |
| `gives X` | A fact that is known when the step is done. It is text, or `, in pounds`, `, a date`, `, yes or no`, `, as a list` (of text). | `gives: [{ name, shape }]` |
| `to undo, ...` | What to do if the process ends early. | `undo: { do, unless }` |
| `unless it ends in the last 7 days before X` | It is not undone when the process ended 7 days before X or later. The day of the ending counts, not that of the undoing. | `undo.unless` |
| `nothing to undo` | Says so on purpose. | `undo: { do: null }` |
| `if it fails, the work goes to` | For a service: who does the work after the last try. | `ifItFails` |
| `after ...` | For a person: see [Waiting](#waiting). | `patience` |

**`the work goes to planner`** means that the planner now has to do this step, or say
what became of it, and give what it gives. The process waits, and then goes on as usual.

### Asking, approving, telling, waiting

| Line | Meaning | Kind |
|---|---|---|
| `ask customer "..."` | A question. The answer `gives` facts, or decides: `on yes, ...` and `on no, ...`. | `question` |
| `ask for approval of price` | `from` says who decides. A yes goes on. `if refused, ...` says what a no does, whoever says it. The question names the fact and shows it. | `approval` |
| `tell customer "..."` | A message. Nobody has to answer. | `tell` |
| `wait for deposit paid` | Waits for news that someone `can report`. It can have `to undo`, done by whoever reported it. | `waitFor` |
| `wait until "09:00", 2 days before moving day` | Waits for a moment. One that has passed is not waited for. When the date changes, so does the moment. | `waitUntil` |
| `at the same time { }` | All of it begins at once. It goes on when all is done. | `together` |
| `only if permit needed { }` | A fact that is yes or no. Or `price is above 5000 pounds`, `is below`. `otherwise { }` may follow. | `onlyIf` |
| `for each item in damaged items { }` | `do` a job for each, `all at the same time` or `one after another`. It goes on when all are done. | `forEach` |
| `every 7 days, until keys received { }` | The first time is after 7 days. News ends it at once, but a round that has begun is finished. After `at most 26 times`, one more 7 days pass, and then someone else has the work: they say when it can go on. News still ends it. | `every` |

### Waiting

```delight
after 3 days, remind customer
after 4 more days, remind customer
after 7 more days, end as declined
```

The first line counts from the start. A line with `more` counts from the line before,
so this one ends after 14 days. All but the last are in `patience.nudges`, the last is
`patience.last`.

| After some time | |
|---|---|
| `remind X` | Sends the question again. |
| `turn to X` | For approvals: now X decides, in place of the one before. |

| How it goes on, `then` | | Allowed |
|---|---|---|
| `the work goes to X` | X has to do it or answer. | after silence, not for approvals |
| `end as X` | The process ends early, for this reason. | where there is a way back |
| `go on` | | on a yes or no |
| `go on without an answer` | What it gives stays unknown. A list is empty then. | after silence |
| `end this job` | The rest of this job is left out. | in a job |
| `back to X` | An earlier step of this stage or job is done again, and all that follows it. | |
| `first X, then go on` | Does the job X. | |
| `count it as approved`, `count it as refused` | | for approvals, after silence |

## What a customer can do

```delight
let customer see {
  during get ready "Everything is booked for {moving day}."
}

let customer ask "Who comes to my home?" {
  answer "{crew}, with this truck: {truck}."
  if we do not know yet, answer "We are still booking your crew and truck."
}

let customer change moving day {
  until 14 days before moving day
  to a day at least 21 days from now

  do these again if already done, then undo the old ones {
    book the crew
    book the truck
  }
  tell customer "Your move is now on {moving day}."

  if a service cannot do one of them {
    undo the new ones and keep the old ones
    tell customer "That day is not possible."
  }
}
```

| Line | Meaning | In the AST |
|---|---|---|
| `let X see` | What the page says during a stage or job. The innermost one that is going on counts. | `sees.during` |
| `let X ask` | A question that is always answered at once. | `asks` |
| `let X change` | A fact of the request that may change. The new one holds from then on. | `changes` |
| `let X cancel` | Ends the process early. | `cancels` |
| `until ... before` | The last day on which it is possible. That day counts, before the change. | `until` |
| `do these again if already done` | With the new fact. The old ones are undone when all the new ones have worked, latest first. | `again` |
| `if a service cannot do one of them` | After its tries. Nobody takes over the work. The old fact stays. | `fails` |

One change is made at a time, while the process goes on. A second one is not accepted
until the first is over. While one of the steps to do again is going on, the change
counts as not possible. A process that ends finishes the change first, and tells
nobody about it.

## Who takes part

```delight
person manager {
  reached at "manager@larchmoves.example"
  answers in the office app
  may approve price
}

service council {
  at most 5 tries
  1 hour apart
  not safe to ask twice
  if unsure whether it worked, ask planner
}
```

| Line | Meaning | In the AST |
|---|---|---|
| `reached at` | An address, or a fact of the request. | `reachedAt: { address, fact }` |
| `answers on the web`, `answers in the office app` | Without it, a person can only be told things. | `answersOn` |
| `may approve` | A fact this person may decide on. | `mayApprove` |
| `can report` | News that only this person or service can bring. | `canReport` |
| `at most 5 tries`, `1 hour apart` | The first is one of the 5. | `tries`, `apart` |
| `safe to ask twice` | The same request with the same ID is done once. After a restart or a lost answer it is asked again. | `safeToAskTwice` |
| `not safe to ask twice` | It is tried again only when it surely did not work. | |
| `if unsure whether it worked, ask` | This person finds out. If it worked, they give what it gives. If not, the next try follows. | `ifUnsure` |

## The record

```delight
keep for 7 years after the end {
  what was done, by whom and when
  what was asked and answered
  every message
}

forget 1 year after the end, also inside messages and answers {
  name
  email
}

change of 1 March 2026 {
  because "Customers forgot to ask the council for a permit."

  added get a parking permit
  those already under way do it too, unless they are past it
}
```

The program describes the process as it is now. A `change of` says how it differs from
before, for cases that began earlier.

| Line | Those already under way |
|---|---|
| `added X`, `do it too, unless they are past it` | They do X, unless something that comes after X has begun. |
| `added X`, `skip it` | Only new cases do X. |
| `dropped X`, `skip it` | X is no longer in the program. Who has not finished it goes on without it. What it gave is ignored. |
| `renamed X`, `now called Y` | What was written down for X counts for Y. |

A change of the times, the words or the people needs no entry. It holds at once, also for
those under way.

## Diagnostics

| Code | Reported when |
|---|---|
| `waits-forever` | A person is asked, or news is waited for, and nothing says what happens in silence. Reminders alone do not end the waiting. An `every` has no `at most`. |
| `no-failure` | A service does a step, or a change does steps again, and nothing says what happens when it fails. |
| `person-or-service` | A step has both `after` and `if it fails`. |
| `which-time` | The first `after` has `more`, or a later one does not. |
| `no-undo` | There is still a way back, and a step or `wait for` does not say how it is undone. |
| `never-undone` | There is no way back, so `to undo` is never used. |
| `no-way-back` | Something ends the process where there is no way back, or uses a job with no way back where there still is one. |
| `cannot-redo` | A change does a step again that cannot be undone. |
| `cannot-answer` | Someone is asked, or gets work, and has no line `answers ...`. |
| `may-not-approve` | Someone is asked for an approval without `may approve`. |
| `nobody-reports` | The process waits for news that nobody can report. |
| `leads-nowhere` | Only one of `on yes` and `on no`, an answer nothing depends on, no `if refused`. |
| `circle` | A job does itself, directly or through other jobs, so it never ends. |
| `wrong-outcome` | An outcome that makes no sense there, such as `go on` after a refusal. |
| `answer-missing` | It goes on without an answer that gives more than lists. |
| `early` | A fact is used before the step that gives it, or `back to` goes forward. |
| `skipped` | A fact comes from a branch or a job that may not have been done. |
| `maybe-unknown` | Something people can see or read at any time uses a fact that is not known from the start. |
| `not-a-date`, `not-a-number`, `not-yes-or-no`, `not-a-list`, `unit`, `not-a-time` | A fact or a time of another form than needed, or an amount in another unit. |
| `no-reason` | It ends for a reason that `if it ends early` does not have. |
| `no-limit` | A change or a cancellation has no `until`. |
| `not-theirs` | A change of a fact that the request does not give. |
| `asks-twice` | A service does not say whether it is safe to ask twice, or who knows. |
| `under-way` | A step was added or dropped, and nothing says what older cases do. |
| `incomplete` | A block lacks a line that it needs. |
| `duplicate`, `unresolved`, `wrong-kind`, `arguments` | A name is taken, unknown or of another kind. A job `for one` is used without `for each`, or the other way round. |
| `unused` (warning) | A stage, job, reason, person, service or piece of news that nothing uses. |

### What the checks cannot see

- **They do not add up times.** A stage with a deadline of 10 days and a wait of 14
  days inside is accepted. At run time the deadline wins.
- **They do not follow a path from file to file.** In one file, a fact must be given
  before it is used. A fact from another file is accepted, unless it comes from a
  branch or a job there.
- **They do not see endless rounds.** A price that is refused again and again goes back
  again and again. Only a deadline of the stage ends that.
- **They do not read words.** A message may promise what the process does not do.
