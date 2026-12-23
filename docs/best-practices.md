# Making a language people enjoy

These are the lessons from the examples in [examples/](../examples). Each example is a
small language for one domain, a program written in it, and the same thing written by hand
in TypeScript, with tests. The two were compared, and the programs were given to readers
who had never seen the language (AI models without its manual).

- [Is it ten times simpler?](#is-it-ten-times-simpler)
- [Which kind of language do you need?](#which-kind-of-language-do-you-need)
- [How to make one](#how-to-make-one)
- [Words](#words)
- [What to leave out, and what to insist on](#what-to-leave-out-and-what-to-insist-on)
- [The spec](#the-spec)
- [When not to make a language](#when-not-to-make-a-language)

If you are not sure that you need one, start with [when not to](#when-not-to-make-a-language).

## Is it ten times simpler?

Sometimes, if you count everything that has to be written by hand. Much less, if a good
library already does the hard part.

| Example | By hand ÷ Delight, in tokens | With the engine as a library |
|---|---:|---:|
| [Network protocol](../examples/protocol) | 13.8x | 1.9x |
| [Messenger](../examples/chat) | 13.1x | 2.2x |
| [App UI](../examples/ui) | 8.7x | 6.9x |
| [AI agents](../examples/agent) | 8.4x | 2.6x |
| [Distributed backend](../examples/backend) | 8.0x | 2.6x |
| [Multiplayer arena](../examples/arena) | 7.8x | 1.1x |
| [Events and reducers](../examples/events) | 7.3x | 5.4x |
| [Durable workflows](../examples/workflow) | 7.0x | 2.8x |
| [Deckbuilder](../examples/cards) | 5.5x | 1.5x |
| [Actors](../examples/actors) | 4.8x | 2.0x |
| [State machines](../examples/machine) | 3.1x | 2.5x |
| [Tower defense](../examples/towers) | 2.7x | 1.2x |

The second column leaves out the code by hand that another program of the same kind could
use again. Each example's README says which files those are.

Three things explain the numbers:

- **The mechanism disappears, the facts stay.** Resending, ordering, retrying and
  cancelling can be promised once by the language. Thirty-seven cards are thirty-seven
  cards in any language.
- **The narrower the domain, the more can be promised.** The messenger's language knows
  that nobody wants a message sent twice. A language for any state cannot assume that.
- **The code by hand runs, and the program needs an implementor.** For one program on one
  platform, writing the implementor costs about as much as it saves. It pays off with the
  second program or the second platform.

So size is a poor reason on its own. These are better ones: people who do not write code can
read the rules and change them, mistakes that a type checker accepts are reported, and every
platform follows the same document.

## Which kind of language do you need?

Ask what people in the domain talk about.

| They talk about | Describe | Example |
|---|---|---|
| what is on the screen | things, lists, pages and forms | [ui](../examples/ui) |
| what is going on right now, and what may happen next | states | [machine](../examples/machine) |
| what happened, what follows from it, and who can undo it | events in a journal | [events](../examples/events) |
| a plan that takes weeks, and who does each step | steps, waiting, and how to undo them | [workflow](../examples/workflow) |
| many things that live side by side and send messages | actors | [actors](../examples/actors) |
| who decides, who may do what, and what it may cost | agents, tools and approvals | [agent](../examples/agent) |
| what two sides may say to each other, and when | messages and stages | [protocol](../examples/protocol) |
| services on many machines, and what they promise each other | promises, needs, and plans for failure | [backend](../examples/backend) |
| devices that must agree, also after being offline | changes, and who wins | [chat](../examples/chat) |
| content that designers keep adding | the content itself, as they would print or draw it | [cards](../examples/cards), [towers](../examples/towers), [arena](../examples/arena) |

### Plain values, a reducer, a journal or a state machine

Ask in this order:

1. Are the values **independent**, and every combination valid? Use plain values, such as for
   two checkboxes.
2. Does what an event means **depend on what is going on**, or must something stop when that
   ends? Use a state machine, such as for a call or a login.
3. Otherwise use a reducer: an event means **the same whenever it arrives**, and the data is what
   matters, such as in a cart.
4. Will someone ask **how it came to be**, take back one step, or change it offline? Then also
   keep the events, in a journal.

You have outgrown plain values when you write `if (isA && !isB && !isC)`. You have outgrown a
reducer when it begins with a `switch` on `state.status`.

They combine. While someone photographs a receipt, a machine knows whether the camera is on. When
they press Save, the machine ends, and the journal gets one event: a cost was added.
[events](../examples/events/README.md#values-a-reducer-a-journal-or-a-machine) and
[machine](../examples/machine/README.md#flags-a-reducer-or-a-machine) show each choice in one
app.

### A workflow, a state machine, actors or an agent

- There is a **plan with an end**, it takes longer than a computer stays on, and people do much of
  the work: a workflow, such as for moving house or an insurance claim.
- There is no plan, only **situations**: a state machine.
- **Many things live at once**, each with its own memory, and none of them ends: actors, such as
  for auctions or rooms.
- **Nobody can write down the steps** beforehand, because the next one takes judgement: an agent.

When most arrows of a workflow go back, it is a state machine. When a state machine is a line of
states that each wait for one person, it is a workflow. A step of a workflow can be done by an
agent, and an agent can start a workflow once the steps are known.

## How to make one

**1. Write the program first.** Take a real case and write it in a text file, in the words
you wish you could use. Change it until it is a pleasure to read. Only then write a grammar
that accepts it. Two examples began with the grammar, and both were thrown away:

```
on hangUp do cancelInvite(callId) -> ended(peer, reason: .hungUp)
```

became

```
on hang up -> ended as hung up
```

**2. Give it to someone who has not seen it.** Give them the program without the spec. Ask
what it does and which lines they had to guess. Every example changed because of this. Models
are useful readers here, since each new one has truly never seen the language.

**3. Ask them to write.** Reading shows which words are unclear. Writing shows which words
are missing. In the games, readers added cards, enemies, maps and heroes, and some of the lines they
invented are in the language now.

**4. Build it a second time from the spec alone.** Let someone who cannot see your code write
a throwaway implementor from the spec and the JSON. Give both the same random steps, and
compare after each. For the network protocol this found 32 places where the spec was
unclear, after its authors thought it was finished.

## Words

**Name things and promises, not widgets and mechanisms.** `only the latest matters` is
something anyone can decide. A buffer that is overwritten is one way to do it, and belongs to
the implementor.

**Ask for the wish.** In the arena game, `starts the moment you press` and `if they dodged on
their screen, it misses` choose how the network behaves. A game designer can answer both without
knowing any networking.

**Put one idea on a line, with the most important word first.** The left edge alone should
tell what a block covers:

```
loading "Loading your list"
failed "Your list did not load"
empty "Nothing to buy"
```

**Answer who, whose, since when and how many.** Readers stop where one of these is open:

| It said | Readers asked | Now it says |
|---|---|---|
| `edit a message` | whose? | `edit their own message` |
| `photo files for 30 days` | since when? | `pictures for 30 days after you last open them` |
| `try again up to 3 times` | three in all, or four? | `at most 4 tries` |
| `after 3 days`, then `after 7 days` | day 7, or day 10? | `after 3 days`, then `after 4 more days` |
| `has 4 armour` | four what? | `armour takes 4 off each hit` |
| `aims at the first` | the first to arrive? | `aims at whoever is closest to the goal` |

**Use one verb for one meaning.** `asks` once stood for an approval, a question and a model.

**Say what a phrase does.** `arrives at least once` is a term to look up. `is never lost or
repeated` is a promise.

**Use whole phrases for decisions, and leave names free.** `the latest wins` is one fixed
phrase in the grammar. Names may have several words, such as `someone's cursor`, and need no
quotes. The price is a list of reserved words: where `at` can follow a name, no name can have
`at` in it. [Writing a definition](definitions.md#grammar) shows how.

**If people draw it on paper, let them draw it in the file.** A map is a picture and a wave is
a rhythm:

```
wave "Something quick" {
  |o...o...o.|..o...o...|..........| Wisp
  |..........|..........|o.o.o.o.o.| Skimmer
}
```

**If the words are already printed somewhere, use those.** `deal 7 damage, 10 when upgraded`
is the rule and the text on the card, so the two cannot disagree.

**Split a large program by topic.** Tell the story first, and put lists of words last. A file
about one thing needs no braces around it.

## What to leave out, and what to insist on

**Promise what every program would repeat.** For each line, ask whether any program would say
the opposite. If none would, it belongs in the spec. If some would, it is a decision, and
belongs in the program.

**Make people answer what they forget.** What is shown while it loads? What if nobody answers?
What if it fails, or fills up, or happens twice? Leaving these out is an error in these
languages, and not a silent default.

**Give failure its place in the grammar.** In the backend's language, `needs Seats to see basket`
alone is an error. The plan for when there is no answer stands right under it, chosen from a few
that have names: refuse, use the last answer, leave it out, keep trying.

**Put the way back next to the way forward.** `to undo, release the crew` is a line of the step that
books the crew. In a list at the end, someone would forget to add to it. Look for such pairs: start
and stop, book and release, send and take back.

**Turn facts into promises that can be compared.** `answers within 2 seconds` tells a reader
something. It pays off again when a check holds it against the 5 seconds of what it depends on.

**Let them say "on purpose".** `without asking`, `cannot fail`, `does nothing` and `stays`
look superfluous. They tell a decision from something forgotten.

**List what is allowed, not what is forbidden.** The arena game says who knows what, and
anything not listed is told to nobody. A list of secrets would leak whatever it forgot.

**Say the dangerous thing aloud.** `needs no approval unless the mode asks` is a line that
someone will see in a review. Keep defaults for what is harmless.

**Keep advice and rules apart.** `says "Release only what the reviewer approved."` asks a
model nicely. `needs approval by Mia` is enforced. They must not look alike.

**Remove what cannot work.** It is better that a mistake cannot be written than that it is
reported. `meanwhile, play the ringtone` ends with its state, so there is no "stop" to forget.
Use a check, and not the grammar, when the mistake deserves an explanation: a syntax error can only
say what it expected, and it hides everything else that is wrong in its block.

**Turn a problem you cannot check into a stricter rule that you can.** Checks do not follow
paths, so they cannot find a circle of actors waiting for each other. The rule "whoever is
asked may not ask" rules out every circle, and is easy to explain.

**Put a rule on the thing, not on each event.** `amount is always above 0` stands once, in `a cost`.
It holds for adding, correcting and undoing, and for the event someone adds next year.

**Decide where the language stops.** Allow the one calculation the program is about, such as
adding up a balance. Give every other calculation a name, and
let the implementor supply it: `lowest bid is money, worked out from opening price, price`. When you want `if` and loops, that part is code. Write it as code.

## The spec

The program is short because the spec is long. Whatever a program leaves out must be written
there, once.

- **Be exact about order and time.** What happens first when a state ends? Does a fixed
  change count before a percentage? Two implementors will differ unless the spec says.
- **Be exact about chance.** Name the generator, and say when a number is taken and for what.
- **Say once how rules add up.** If a tool asks for a review and the mode for an approval,
  are both needed?
- **List what the checks cannot see**, so that nobody relies on them for it.

Then read the spec against the code, sentence by sentence. In the backend, `only their own basket`
was in the spec, but by hand a stranger who repeated a request got someone else's order. All
tests passed. The sentence found it.

[Writing a definition](definitions.md) explains how the grammar, the AST and the checks are
made.

## When not to make a language

- **There is one small program on one platform.** The implementor costs more than it saves.
- **A library you like already says it well**, and only programmers read it.
- **The rules still change every day.** Write code until they settle, then write them down.
- **Every case is different.** If each new card needs a new kind of effect, each one changes
  the grammar, the spec and every implementor.
- **The interesting part is calculation**, or exact control of how something looks.
- **Nobody will write the implementor.**
