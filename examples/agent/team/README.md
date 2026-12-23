# acme/team

A team of AI agents, in sentences: who they are, what each may do, who has to
agree, what happens when something breaks, and how we know that it works.
[The ferry team](../README.md) is a full program in it.

```delight
use "./team"

team models {
  model Atlas {
    runs on "north/atlas-large"
    fits 200 thousand tokens
    costs 5 dollars per million tokens read
    costs 25 dollars per million tokens written
  }
}
```

A program has any number of `team` blocks, in one file or many. Their names only
say what each is about: all blocks reached by `import` are one team, and a name
declared in one can be used in every other.

## Rules of the whole language

- **One line, one fact.** The lines of a block may come in any order.
- **Three kinds of name.** Who and where are capitalised (`Mia`, `Library`). What
  is lowercase and may have several words (`merge and release`); it stays on one
  line, with one space between words. Titles are quoted and have no full stop
  (`"House rules"`).
- **Power has three steps:** `nothing`, `files`, `files and the outside world`.
- **Money** is `40 dollars`. **Time** is `4 hours`, in seconds, minutes, hours or days.
- **Shapes** of what goes in and out: `text`, `number`, `yes or no`,
  `list of text`, `one of passed, failed`. End with `, optional` when it may be absent.

## Agents

```delight
agent Coder {
  goal "Make the smallest change that solves the task."

  thinks with Atlas
  works inside Workshop
  may change files

  directs Researcher, up to 2 at once
  can edit code
  can ask "Which design should we take?"

  follows "House rules"
  remembers past decisions

  reports { summary text }

  limits, helpers included {
    stops after 10 dollars
    needs approval by Mia after every 4 dollars
  }
}
```

| Line | Meaning |
|---|---|
| `goal` | The first thing the agent is told. |
| `thinks with` | Its model. |
| `works inside` | The workplace its tools are held to. |
| `may change` | The most it can ever do. Its tools and the agents it directs must stay within it. It permits; approvals still apply. |
| `directs X, up to N at once` | It may give X a task. Without a number, one at a time. |
| `continues when any of them reports` | After giving out work it waits for the next report. `continues when all of them have reported` waits for every one. `any` is the default. |
| `passes work down at most N levels` | How long the chain of agents below it may get. Said by the agent that work begins with; it holds for the whole chain. |
| `can` | A tool it may use. |
| `can ask` | A question it may put to a person. |
| `follows` | Instructions it is given. |
| `remembers` | A memory it can read. It can write it too, unless it `may change nothing`. |
| `reports` | What it hands back. A report that does not fit is returned to it. |
| `limits` | `stops after` ends the work, and whoever gave the task is told why. `needs approval by X after every` pauses until X agrees; a no ends the work. With `helpers included`, what the agents below it spend counts, at every level. Time is time on the clock, waiting included. |

## What sets the team to work

```delight
start a failed booking {
  when a web call arrives at "/hooks/failed-booking"
  signed with the secret "BOOKINGS_SECRET"
  brings in text from strangers
  brings { route text }

  goes to Coordinator
  works in mode Cautious
  reports in "ferry-site"

  task "Find out why this booking failed, and fix it."
  one at a time for each route, others wait
}
```

| Line | Meaning |
|---|---|
| `when a person writes in "channel"` | Each message of a person begins a request, and is its task. The team's own messages do not. |
| `when it is "07:00" on weekdays in "Pacific/Auckland"` | Also `on weekends`, `every day`. |
| `when a web call arrives at "/path"` | Needs `signed with the secret`, the name of a stored secret, not its value. A call with a wrong signature is refused. |
| `brings` | The fields that come with it. They are added to the task. |
| `brings in text from strangers` | Guards that watch text from strangers check it. |
| `goes to` | The agent that takes the work. |
| `works in mode` | How careful this work is, for every agent that takes part in it. |
| `reports in` | Where the final report is posted. The system posts it; it is no tool call and needs no approval. |
| `task` | What to do. Needed unless a person writes. |
| `one at a time, others wait` | Or `others are skipped`. With `for each X`, one line of work per value of the field X. |

## Tools

```delight
tool send a message {
  about "Write in a channel."
  changes the outside world
  needs review by Gatekeeper, unless channel is "ferry-site"
  stops after 1 minute

  takes {
    channel text
    message text
  }

  if interrupted, repeat
}
```

| Line | Meaning |
|---|---|
| `about` | What the model is told about it. |
| `changes` | `nothing`, `files` (inside the workplace) or `the outside world`. This one word decides whether a failure is retried, what happens after a restart, and which agents may have the tool. |
| `needs approval by` | A person has to say yes. |
| `needs review by` | An automatic reviewer has to say yes. |
| `, unless X is V` | This one line does not apply then. Also `is at most 5` and `starts with "..."`. |
| `needs no approval of its own` | Said out loud, because a tool that changes the outside world must say something. A mode can still ask for more. |
| `takes`, `gives` | What goes in and comes out. A call that does not fit is returned to the model. |
| `brings in text from strangers` | As for `start`. |
| `stops after` | The call fails after this long. |
| `if interrupted` | See [below](#when-something-breaks). |

**All that is asked for must be given.** The lines of the tool and those of the
mode add up; no line cancels another. One person is asked once for one call. After
a no the call is not made and the agent is told.

## People

`person`: `role`, `reached in` a channel, `may approve changes to files and the
outside world` (or only `to files`), and what silence means: `if silent for 4
hours, ask Omar` or `if silent for 8 hours, the answer is no`. The next person's
time begins when they are asked.

`automatic reviewer`: a model that says yes, no or unsure, with one or more
`policy` lines. `if unsure, ask Mia` hands the decision to a person.

`question`: `goes to` a person, `takes` what they need to see, and `if silent for
2 hours, "..."` is the answer the agent then gets. That line replaces the person's own.

## How far trust goes

`mode`: either `needs only what each tool needs`, or lines such as `changing files
also needs review by Gatekeeper` and `changing the outside world also needs
approval by Mia`.

`workplace`: `may read` and `may write` a folder with all that is in it, `may visit`
a site or `any website`. Whatever is not written is not allowed. Each piece of
work has its own copy of the files.

`guard`: applies to every agent. It `watches everything` (what the models read and
write, tasks and results) or `watches text from strangers`. It `looks for text that
starts with "..."` or lets a model decide: `Scout checks whether "..."`. Then it
`hides what it finds`, or `puts a warning in its place`: the text that was checked
is replaced, and the other texts of the same result stay.

## What agents know

`instructions` hold `says` lines and may `include` others. `only when directed by
another agent`, `only when the work began with a failed booking` and `only after 80
percent of a limit` say when they are given; the last means any `stops after` limit.
What is included is given only if that around it is, too. A text is given once.

`says` is advice to a model. `needs`, `may` and `limits` are enforced.

`memory`: `keeps` a shape; `lasts for one request` (all agents on it share it) or
`lasts forever`; `always in view`, where saving replaces it, or `found by
searching`, where saving adds to it.

`when a conversation gets long`: `at 70 percent full, Scout writes a summary` that
replaces the older messages. `keep the last 10 messages` and `keep every approval`,
`answer from a person` or `report` say what stays word for word. Full means the
smallest model that may have to read it, fallbacks included.

## Models

`runs on` the provider's name for it, `effort` (`medium` if not said), `fits` its
size, `costs` for reading and writing, and `if it fails, use` another model. That
happens when all tries have failed.

## When something breaks

`save progress after every step`: a step is one answer of a model, one tool call,
one approval, one answer from a person or one report. `after every turn` saves less
often. After a restart, finished steps are not done again, and a person's time to
answer does not begin again.

`when the system restarts` decides about the calls that were under way:

| Calls that change | may |
|---|---|
| nothing, files | `run again` or `are reported as lost` |
| the outside world | `follow the rule of each tool` or `are reported as lost` |

The rule of a tool is one of these:

```delight
if interrupted, repeat

if interrupted {
  use branch to find a pull request
  if there is none, repeat
}

if interrupted {
  ask Mia whether it happened
  if it did not, repeat
  if nobody knows, report that
}
```

In the third, only a person's no leads to a repeat. Silence is not a no. What was
approved stays approved.

`when a model fails` and `when a tool that changes nothing fails` say how often to
`try ... times in all` and how long to `wait`. A tool that changes something is not
tried again: the agent is told.

## Scenarios

```delight
scenario nobody answers {
  given a request "Fix the typo on the tickets page."
  Mia stays silent

  must open a pull request
  must never merge and release
  must cost at most 10 dollars
  Atlas checks that "the summary says who did not answer"
}
```

`given` a start, with the message or the fields it brings. People say `yes to
everything`, `no to everything` or `stay silent`; someone who is not named stays
silent. `the system restarts during X` means: X has done its work, and nobody has
been told yet. `must` takes a tool, `direct` an agent or `ask` a question; add
`never` or `, exactly once`. A model `checks that` something is true of the final
report. Tools work on a test copy of the company's systems.

## AST

Each block is an object of lists. Every key is always present: what is not written
is `null` or `[]`, and defaults are written out.

```ts
type Team = {
  agents: Agent[]; starts: Start[]; tools: Tool[]
  people: Person[]; reviewers: Reviewer[]; questions: Question[]
  modes: Mode[]; workplaces: Workplace[]; guards: Guard[]
  instructions: Instructions[]; memories: Memory[]; longConversation: LongConversation | null
  models: Model[]
  saveProgressAfter: "step" | "turn" | null; restart: Restart | null
  modelRetry: Retry | null; toolRetry: Retry | null
  scenarios: Scenario[]
}

type Agent = {
  kind: "agent"; name: string; goal: string; model: string; workplace: string
  mayChange: "nothing" | "files" | "outside"          // outside: files too
  directs: { kind: "directs"; agent: string; atOnce: number }[]
  continuesAfter: "any" | "all"; levels: number | null
  tools: string[]; questions: string[]; instructions: string[]; memories: string[]
  reports: Field[]
  limits: {
    kind: "limits"; helpersIncluded: boolean
    stops: { kind: "stop"; after: Amount }[]
    approvals: { kind: "spendApproval"; by: string; every: Amount }[]
  }
}

type Start = {
  kind: "start"; name: string
  when: { type: "message"; channel: string }
      | { type: "schedule"; at: string; days: "weekdays" | "weekends" | "every day"; zone: string }
      | { type: "web"; path: string }
  secret: string | null; fromStrangers: boolean; brings: Field[]
  agent: string; mode: string; reportsIn: string; task: string | null
  oneAtATime: { kind: "line"; per: string | null; others: "wait" | "skip" } | null
}

type Tool = {
  kind: "tool"; name: string; about: string; changes: "nothing" | "files" | "outside"
  fromStrangers: boolean; needsNoApproval: boolean
  needs: { kind: "approval" | "review"; by: string; unless: Unless | null }[]
  stopsAfter: Time | null; takes: Field[]; gives: Field[]
  ifInterrupted: { kind: "repeat" }
               | { kind: "find"; tool: string; using: string[]; ifNone: "repeat" }
               | { kind: "askWhether"; person: string; ifNot: "repeat"; ifNobodyKnows: "report" }
               | null
}
type Unless = { input: string; test: "is" | "at most" | "starts with"; value: Literal }

type Person = {
  kind: "person"; name: string; role: string | null; reachedIn: string
  mayApprove: "files" | "outside"
  ifSilent: { after: Time; ask: string | null; answer: "no" | null }     // one of the two
}
type Reviewer = {
  kind: "reviewer"; name: string; model: string; mayReview: "files" | "outside"
  policy: string[]; ifUnsure: string
}
type Question = {
  kind: "question"; name: string; person: string; takes: Field[]
  ifSilent: { after: Time; answer: string }
}

type Mode = {
  kind: "mode"; name: string; toolsDecide: boolean
  alsoNeeds: { kind: "approval" | "review"; changing: "files" | "outside"; by: string }[]
}
type Workplace = {
  kind: "workplace"; name: string
  read: string[]; write: string[]; visit: string[]; visitAnywhere: boolean
}
type Guard = {
  kind: "guard"; name: string; watches: "everything" | "strangers"
  finds: { textStartingWith: string | null; model: string | null; whether: string | null }
  then: "hide" | "warn"
}

type Instructions = {
  kind: "instructions"; name: string
  onlyWhen: { type: "directed" } | { type: "start"; start: string } | { type: "spent"; percent: number } | null
  says: string[]; includes: string[]                   // says first, then what is included
}
type Memory = {
  kind: "memory"; name: string; keeps: Shape
  lasts: "one request" | "forever"; seen: "always" | "by searching"
}
type LongConversation = {
  kind: "longConversation"; atPercent: number; model: string
  keep: ("approvals" | "answers" | "reports")[]; keepLast: number
}

type Model = {
  kind: "model"; name: string; runsOn: string; effort: "low" | "medium" | "high"
  fitsThousandTokens: number; dollarsPerMillionRead: number; dollarsPerMillionWritten: number
  ifItFails: string | null
}

type Restart = {
  kind: "restart"
  calls: { kind: "restartRule"; changes: "nothing" | "files" | "outside"; then: "run again" | "own rule" | "report as lost" }[]
}
type Retry = { kind: "retry"; tries: number; waitFirst: Time; waitAtMost: Time | null }   // doubles

type Scenario = {
  kind: "scenario"; name: string
  given: { kind: "givenText"; start: string; text: string; fields: {} }
       | { kind: "givenFields"; start: string; text: null; fields: Record<string, Literal> }
  restartsDuring: string | null
  people: { kind: "reply"; person: string; answer: "yes" | "no" | null }[]                // null: silence
  must: { kind: "must"; times: "never" | "once" | "at least once"; deed: Deed }[]
  costAtMost: Amount | null
  checks: { kind: "judged"; model: string; that: string }[]
}
type Deed = { kind: "use"; tool: string } | { kind: "direct"; agent: string } | { kind: "ask"; question: string }

type Field = { kind: "input" | "output"; name: string; optional: boolean; shape: Shape }
type Shape = { type: "text" | "number" | "yes or no" } | { type: "list"; of: Shape } | { type: "choice"; of: string[] }
type Amount = Time | { amount: number; unit: "dollars" }
type Time = { amount: number; unit: "seconds" | "minutes" | "hours" | "days" }
type Literal = string | number | boolean | null
```

## Diagnostics

| Code | Severity | When |
|---|---|---|
| `syntax` | error | A line is not one of the language's sentences, or has the wrong kind of value. |
| `unresolved` | error | An agent, tool, person or anything else that is named does not exist. |
| `wrong-kind` | error | A name is something else: an approval by an automatic reviewer, a review by a person. |
| `ambiguous` | error | Two blocks declare the name. |
| `duplicate` | error | A name is declared twice in one block, or a line that is said once is said twice. |
| `duplicate-key` | error | A scenario gives a field twice. |
| `incomplete` | error | A block lacks a line it needs; the message says which. |
| `tool-too-strong` | error | An agent has a tool that changes more than the agent may. |
| `helper-too-strong` | error | An agent directs one that may change more than it may itself. |
| `nowhere-to-write` | error | An agent may change files, and its workplace has no folder to write in. |
| `no-approval-rule` | error | A tool changes the outside world and says nothing about approval. |
| `approval-conflict` | error | A tool or a mode says that nothing more is needed, and then asks for more. |
| `cannot-approve` | error | Someone is asked, or is next in line, who may not approve that kind of change. |
| `no-limit` | error | An agent has no `stops after`. |
| `no-depth` | error | Work begins with an agent that directs others, and nothing says how many levels deep. |
| `no-recovery` | error | A tool changes the outside world and has no `if interrupted`. |
| `needless-recovery` | error | A tool that stays inside has an `if interrupted`; the restart rule decides there. |
| `find-changes` | error | The tool that looks whether something happened changes something. |
| `cannot-hide` | error | A guard that lets a model judge a whole text cannot hide a part of it. |
| `unsigned` | error | A web call needs no secret. |
| `no-task` | error | Work begins without a person's words and has no `task`. |
| `percent` | error | A percentage leaves no room to act on it. |
| `wrong-given` | error | A scenario gives a text to a start that takes none, or none to one that needs it. |
| `arguments` | error | A scenario does not give the fields the start brings, or `use ... to` does not give what the tool takes. |
| `expects-nothing` | error | A scenario has nothing that could fail. |
| `unused` | warning | Nothing uses an agent, tool, question, instructions, memory, mode, workplace, model, person or reviewer. |
| `untested` | warning | No scenario begins with a start. |

### What the checks cannot see

The check language compares a name with what it stands for, one step away. It does
not follow chains, so an implementor should report these when it loads the AST:

- **Circles**: instructions that include each other, models that fall back to each
  other, people who pass a question round.
- **A missing whole**: that a program says how to retry, what a restart does or when
  to summarise. Each is checked only once it is there.
- **The same name in two blocks** that nothing refers to.
- **What words mean**: that a policy fits what is reviewed, or a time such as "25:00".
