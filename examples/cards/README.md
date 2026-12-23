# Deckbuilder game

```delight
uncommon attack Behind the Smoke {
  costs 1 energy
  deal 7 damage, 10 when upgraded
  if it has Haze, draw 2 cards
}

bad status Haze {
  its hits deal 25 percent less damage
  at the end of its turn, 1 Haze wears off
}

enemy Robber Bee {
  has 20 to 24 health

  first turn, Raid

  move Raid {
    deal 7 damage
    next turn, Raid 40 percent of the time, otherwise Feast
  }
```

These lines are from **The Last Hive**, a small card game for one player. Winter is
coming, and a beekeeper carries the last living hive to a warm valley. On the way are
fights, rests, shops and events. Every fight is played with cards, and the deck grows.

The game is written in a small language (a DSL) for games of this one kind.
[Delight](../../README.md) checks it and turns it into JSON. An *implementor*, a game
engine for some platform, reads that JSON and plays it.

A card in the program reads like the card in your hand. That is on purpose: the words
on the card are made from the same lines as its effect, so the two cannot disagree.

| Read | |
|---|---|
| [beekeeper](beekeeper.delight) | the heroes, the order of a turn, the levels of difficulty |
| [attacks](attacks.delight), [skills](skills.delight), [habits](habits.delight) | the 37 cards |
| [words](words.delight) | the 6 statuses and 3 keywords that cards use |
| [insects](insects.delight), [beasts](beasts.delight), [queen](queen.delight) | 8 enemies and the boss |
| [keepsakes](keepsakes.delight) | 12 things to carry, each of which bends a rule |
| [road](road.delight), [events](events.delight) | the run: stops, rewards, rests, shops, events |
| [deckbuilder/](deckbuilder/README.md) | the language: its spec, grammar and checks |
| [by-hand/](by-hand/journey.ts) | the same game in TypeScript, with tests |
| [beekeeper.json](beekeeper.json) | what an implementor reads |

## Next to the code

By hand, a card can be short too. This is the first one above, from
[cards.ts](by-hand/cards.ts):

```ts
card('Behind the Smoke', 'uncommon', 'attack', 1, [deal([7, 10]), ifItHas('Haze', draw(2))]),
```

It is short because an engine stands behind it. This is one small part, a single hit,
from [fight.ts](by-hand/engine/fight.ts):

```ts
hit(attacker: Fighter, target: Fighter, amount: number): void {
  const damage = changed(amount, [
    ...this.#changes('damage dealt', attacker),
    ...(attacker === this.player ? [] : this.#changes('damage by enemies', this.player)),
    ...this.#changes('damage taken', target),
  ]);
  const guarded = Math.min(target.guard, damage);
  target.guard -= guarded;
  this.change(target, 'health', guarded - damage);
  if (target.health > 0) this.#happens(target, 'hit', attacker);
}
```

The program never says that guard is used up first, or that a defeated enemy does not
hit back. The language's spec
[promises it once](deckbuilder/README.md#how-every-game-is-played), for every game.

## Measured

<!-- measure -->
| | Lines | Tokens |
|---|---:|---:|
| In Delight | 593 | 2335 |
| By hand, in TypeScript | 1042 | 12808 |
| **By hand / Delight** | **1.8x** | **5.5x** |
| The DSL's definition, written once | 1304 | 10341 |
<!-- /measure -->

Tokens are the fairer number. The program puts one fact on a line, so it has many
short lines.

| By hand | Lines | Tokens | Against Delight, in tokens |
|---|---:|---:|---:|
| The engine: [engine/](by-hand/engine/) | 739 | 9212 | |
| The Last Hive itself | 303 | 3596 | 1.5x |

- **It is 5.5 times smaller, not 10.** Most of this game is facts: 37 cards, 9
  enemies, prices and chances. Any language has to state them.
- **Most of the code by hand is an engine for deckbuilders**, 72% of the tokens. If a
  library supplied it, the game in Delight would be 1.5 times smaller, and longer in
  lines. Only chance from a seed, 399 tokens, is so general that any library has it.
- **The code runs, and the DSL does not.** It needs an implementor, which is written
  once and then plays every game in this language.

So size is not the main gain here. The gain is who can write it, and what is checked.

## Can a designer add a card?

That was the test of this language. Five readers, AI models told to be game designers
who do not program, each got the program without the spec. We asked for three cards and
an enemy, and gave what they wrote to the checker.

| | Cards accepted | Enemy accepted |
|---|---|---|
| The last reader, on the final wording | 3 of 3 | yes, and an implementor played all four |
| All five, on their drafts | 12 of 15 | 5 of 5 |

- Three cards used lines the language did not have. Two were good ideas, and the
  language has them now: `it loses all guard`, and a condition after a moment, as in `at
  the start of your turn, if you have at least 3 Pollen, draw 1 card`.
- The third is still an error: `for each enemy that has Haze`.
- One reader was also asked for a status and a keepsake. Both were errors: `it gains no
  guard`, and `whenever you gain Pollen`.
- The first four read drafts, and some phrases changed after them. The first two read
  before there was a grammar. We put their lines into the later wording to check them.
- One accepted card and one enemy named the status that was an error. We checked them with
  a valid status of that name.

Recombining what is there works at once. A new kind of effect needs a change to the
language and to its implementors. That is the limit of any such language.

## Why it is simpler

- **One line is the rule, the text and the upgrade.** `deal 7 damage, 10 when upgraded`
  is what happens, what the card says, and how both change.
- **A status is explained where it is defined.** `Haze` says when it acts and when it
  wears off. Every card can then just name it.
- **An enemy is a list of moves.** Each says what comes next, so the plan that players
  see needs no code.

## What the checks catch

All of these are valid TypeScript, and an error here:

| Mistake | Code |
|---|---|
| A card that no player can ever get | `nobody-gets` |
| A status that nothing applies | `never-applied` |
| An upgrade that changes nothing | `same-upgraded` |
| A card, move or keepsake that does nothing and does not say so | `no-effect` |
| An enemy with no next move | `stuck` |
| A move that nothing leads to, an enemy in no fight | `never-used`, `never-met` |
| A keyword on a card that nothing explains | `unexplained` |
| An attack that waits for something, though it is gone once played | `only-habits` |
| "The attacker", where nobody attacked | `to-whom` |
| An event that a player without coins cannot leave | `no-way-out` |

Each is tested in [diagnostics.test.ts](diagnostics.test.ts). The checks do not add or
follow paths. They miss chances that add up to more than 100 percent, and moves that
only lead to each other. They cannot tell whether a card is too strong.

## What an implementor still has to write

- **The engine**, once: the 24 promises in the spec. A throwaway one that knows the game
  only from the JSON took 300 dense lines, 6,488 tokens.
- **The screen**: cards, animations, sound. The JSON has the words of each line.
- **Saving a run**, and finding good numbers for the cards.

We let the throwaway engine and the code by hand play the same 5,000 seeds, with random
decisions, both heroes and all levels. Each run began with a few random extra cards and a
keepsake, and half of them with 400 health, so that rare things and late fights came up.
That was 29,865 fights and 731,790 decisions.
Before each one, both had the same health, statuses, plans, hands, piles and coins. The
printed text of every card, before and after its upgrade, was the same too.

On the way this found two mistakes. The shop by hand crashed when a card was bought. And
the JSON left out `add 1 Burr to your deck` in events, which no check had noticed.

## Best practices

**1. Let the printed words be the program.** Players already read `Deal 7 damage`.
Start from the sentence on the card, and make the grammar fit it. The AST keeps each
line's text next to its meaning, so nobody writes a description by hand.

**2. Fix the order of things in the spec.** Two people who know card games will not agree
whether Haze counts before Fury. The spec says: fixed changes first, then percentages,
rounded once. The program shows only the order a designer may want to change, in `every
turn`.

**3. Make chance part of the language.** "Random" is not enough to repeat a run. The spec
names the generator, and says when a number is taken and for what. That is what let two
engines be compared at all.

**4. Tell names from words by their looks.** Names have capitals: `Wax Wall`. So `gian 5
guard` is an error at once, and not a keyword called "gian". Names of several words need
no quotes.

**5. Ask what can never happen.** The most useful checks follow from one question: can a
player ever meet this? It covers cards, statuses, enemies, moves and fights.

**6. Make "nothing" something one says.** `does nothing` and `nothing happens` look
superfluous. They tell a resting bear from a move somebody forgot to finish.

**7. Test with writing, not only with reading.** Our readers understood nearly every line.
Asking them to write showed what they expected to be able to say, and two of those lines
are now in the language.

### When not to use a DSL here

- **Your cards are all different.** If every card brings a new mechanism, each one changes
  the language. Write them in code, until the same mechanisms return.
- **It is one small game by programmers.** With the engine by hand, cards in TypeScript are
  nearly as short. The DSL pays off with designers, many cards, or a second platform.
- **It is another kind of game.** Two players, a board or real time need other promises,
  not more words.
