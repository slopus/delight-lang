# AI agents

```delight
agent Reviewer {
  goal "Find what would go wrong for a passenger."

  thinks with Atlas
  works inside Library
  may change nothing

  can read code
  can compare a branch

  follows "House rules"
  remembers past decisions

  reports verdict, approved or needs changes
  reports problems, as a list

  stops after 5 dollars
  stops after 1 hour
}
```

This is one of four AI agents that look after the booking site of a ferry company.
A Coordinator takes requests and hands out the work. Coders change the site, a
Reviewer looks for mistakes, a Researcher finds things out. A person agrees before
anything reaches passengers.

Such a team runs for days, spends money and can do harm. So the interesting part is
not what the agents are told. It is what they may do, who has to agree, and what
happens when something breaks. The language says that in sentences, for the people
who answer for the team as well as for those who build it.

Read the program in this order. Each file tells one story.

| | |
|---|---|
| [agents](agents.delight), [advisers](advisers.delight) | who the agents are |
| [work](work.delight) | what sets them to work |
| [tools](tools.delight), [releases](releases.delight) | what they can do, inside and outside |
| [people](people.delight), [safety](safety.delight) | who decides, and how far trust goes |
| [knowledge](knowledge.delight), [models](models.delight) | what they are told, remember and think with |
| [recovery](recovery.delight) | what happens when something breaks |
| [scenarios](scenarios.delight) | how we know that it works |

The language itself is in [team/](team/README.md): its spec, grammar and checks.
What an implementor reads is [agents.json](agents.json). The same team in
TypeScript is in [by-hand/](by-hand/team.ts).

## The language next to code

Releasing is the most dangerous thing this team does:

```delight
tool merge and release {
  about "Put a branch in front of passengers."
  changes the outside world
  needs approval by Mia

  takes branch
  gives version

  if interrupted {
    ask Mia whether it happened
    if it did not, repeat
    if nobody answers, do not repeat
  }
}
```

By hand, the definition is about as long:

```ts
mergeAndRelease: tool({
  name: 'merge and release',
  about: 'Put a branch in front of passengers.',
  changes: 'outside',
  needs: () => [{ approvalBy: mia }],
  takes: { branch: 'text' },
  gives: { version: 'text' },
  ifInterrupted: { askWhether: mia },
  run: async ({ branch }) => ({ version: await services.release(branch) }),
}),
```

But this only means something because an engine stands behind it. Here is the part
for the interruption, from [abilities.ts](by-hand/engine/abilities.ts):

```ts
} else if (typeof recovery === 'object') {
  const question = `The system restarted. Did this happen? ${tool.name} ${JSON.stringify(input)}`;
  const { yes, silent } = await askYesNo(engine, `${key}/happened`, recovery.askWhether, question);
  if (yes) return { happened: true, note: 'It is done, but its result was lost.' };
  if (silent) return { failed: 'Nobody could say whether it happened. It was not repeated.' };
}
return await (tool.changes === 'nothing' ? retry(world, policies.toolRetry, once) : once());
```

And behind that is a journal that knows a release had begun, a question that passes
from Mia to Omar after 4 hours, and a clock that a restart does not set back.

## Measured

<!-- measure -->
| | Lines | Tokens |
|---|---:|---:|
| In Delight | 398 | 1331 |
| By hand, in TypeScript | 1142 | 11196 |
| **By hand / Delight** | **2.9x** | **8.4x** |
| The DSL's definition, written once | 1031 | 9592 |
<!-- /measure -->

Tokens are the fairer number: the program is written one fact per line, with room
to breathe, so lines say little.

Where the hand-written tokens are:

| By hand | Lines | Tokens | Against Delight, in tokens |
|---|---:|---:|---:|
| The engine and the scenario player: [engine/](by-hand/engine/), [evaluate.ts](by-hand/evaluate.ts) | 702 | 7675 | |
| The ferry team itself | 440 | 3521 | 2.6x |

So about two thirds of the code is machinery that any team of agents needs, and a
good library could provide most of it. **Against such a library the language is
2.6 times smaller, not 10, and hardly shorter in lines.** Some of the rest is also
work the language does not do: the `run` line of each of the 11 tools.

The hand-written code runs. The Delight program does not run by itself: it needs an
implementor, much like that engine, which is written once and then serves every team
described in the language.

To see that the JSON is enough, we wrote a throwaway implementor of 118 lines. It
reads the JSON, supplies the `run` of each tool, and hands everything to the engine
above. In all five scenarios the models were sent exactly the same prompts in the
same order as by the hand-written team. So were they in 400 runs with random models,
people and planned restarts, with the same releases, messages, files and time.

That has limits. It is not a second engine, and it does not read everything. It
begins requests itself, so it skips the triggers and their secret, and it does not
check what a scenario may cost. Three facts are fixed in the engine instead of read:
that progress is saved after every step, that harmless calls run again after a
restart, and that an agent goes on after any report.

## Why it is simpler

- **One word carries a policy.** `changes the outside world` decides whether a
  failure is tried again, what a restart does, which agents may hold the tool and
  what Cautious work asks for. In code these are four places that must agree.
- **Nothing is said about how.** No journal keys, promises, races or timers.
- **Everyone can check it.** Mia can read the file that says when Mia is asked. Five
  readers who had never seen the language, AI models without its manual, helped to
  get there. The fifth answered ten questions about the program correctly, such as
  what happens when nobody answers.

## What the checks catch

TypeScript catches a misspelled tool too. These it accepts, and Delight reports:

| Mistake | Code |
|---|---|
| A Reviewer that `may change nothing` is given `merge and release` | `tool-too-strong` |
| An agent directs one that may do more than it may itself | `helper-too-strong` |
| A tool changes the outside world and nobody said who must agree | `no-approval-rule` |
| Mia passes a question on to someone who may not say yes to it | `cannot-approve` |
| Nobody said what to do when a release is cut off halfway | `no-recovery` |
| The tool that looks whether something happened changes something itself | `find-changes` |
| An agent that never stops, or directs others without end | `no-limit`, `no-depth` |
| A web call that anyone can make | `unsigned` |
| Instructions that no agent follows | `unused` |
| A way to start work that no scenario tries | `untested` |

All of them, with the place they are reported at, are in
[diagnostics.test.ts](diagnostics.test.ts).

## What an implementor still has to write

- The loop: prompts, tool calls, reports, helpers at work side by side.
- The journal, and going on from it after a restart.
- Approvals, reviews, silence, limits, guards and summaries, as the
  [spec](team/README.md) describes them.
- Workplaces. The code here checks paths; a real one needs a sandbox of the
  operating system around `run the tests`.
- The connections: model providers, channels, the clock, web calls.
- For each tool, the code that does it.

## Best practices

**1. Write the program first, then the grammar.** We began with a grammar. It covered
everything on paper, in lines such as `lost: check findPull(branch)` that nobody
would enjoy reading. We threw it away, wrote these files as we wished they looked,
and then made a grammar that fits them.

**2. Let readers who know nothing test it.** They find what an author cannot see. Our
first `asks Mia after 40 dollars`, `asks Mia` and `asks Quick "..."` used one verb
for an approval, a question and a model. The most useful find was in recovery:
`if silent for 8 hours, the answer is no` read as if silence could release the site
twice. Now the page says it: `if nobody answers, do not repeat`.

**3. Find the one word that much depends on.** Here it is what a call can change:
`nothing`, `files`, `the outside world`. Agents, tools, modes and approvals all use
that scale, so the checks can compare them. Without it, "a child may not do more than
its parent" cannot even be written down.

**4. Make people say the dangerous thing aloud.** Leaving out an approval is an error.
Leaving it out on purpose is a line: `needs no approval unless the mode asks`.
Someone will read that line in a review. Use defaults for what is harmless, such as
`effort`.

**5. Say how rules add up, once.** A tool asks for a review and the mode asks for an
approval: which one wins? Here all of them must be met, and no line cancels another.
Our first readers could not tell. The words now say it: a mode `also needs`, and a
tool `needs no approval unless the mode asks`.

**6. Keep advice and rules apart.** `says "Release only what the reviewer approved."`
asks a model nicely. `needs approval by Mia` is enforced. They must not look alike,
or people will trust the first as they trust the second.

**7. Say what counts as success in the same language.** A scenario uses the names of
the team: `must merge and release, exactly once`. A renamed tool breaks its scenario
when it is checked, not when it runs, and a new kind of start without a scenario is
reported.

### When not to use a language here

- **For one agent with three tools.** A library and thirty lines of code are simpler.
- **While you are still finding out what works.** Prompts and tools change daily then.
  Write the language when the rules have settled and other people must agree to them.
- **For what a tool does, or for work in fixed steps.** Those are programs. Write them
  as code, or in a language for workflows, and give them to an agent as one tool.
- **When nobody will write the implementor,** or when it would serve only one team.
