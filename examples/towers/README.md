# Tower defense game

```delight
map The Pier {
  ~~~~~~~~~~~~~~~~~~~~~~
  ~~~~  +      ~~~~~~~~~
  A#######  +  ~~~~~~~~~
  ~   +  #     ~~~~~~~~~
  ~  +   #  +  +  ~~~~~~
  ~      ##########  ~~~
  ~~  %    +  +   #  ~~~
  ~~~~     %   +  #####*
  ~~~~~~~~         ~~~~~
  ~~~~~~~~~~~~~~~~~~~~~~
}

wave "Something quick" {
  |o...o...o.|..o...o...|..........| Wisp
  |..........|..........|o.o.o.o.o.| Skimmer
}

tower Lamp {
  costs 60 money
  reaches 3 squares
  fires every 0.6 seconds
  hits one enemy
  deals 9 light
  aims at whoever is closest to the goal
}
```

These lines are from **Keep the Light**, a small game about a lighthouse and the fog
that wants it dark. Enemies walk from `A` along the path `#` to the goal `*`. The player
builds towers on `+`. In a wave, every `o` is one enemy, and time goes from left to right:
five slow Wisps, and then five quick Skimmers that overtake them.

The game is written in a small language (a DSL) for one kind of game, tower defense.
[Delight](../../README.md) checks the program and turns it into JSON. An *implementor*, such
as a game engine, reads that JSON and plays it.

| Read | |
|---|---|
| [game.delight](game.delight) | the rules: money, lives, stars, difficulty, and what map characters mean |
| [pier.delight](pier.delight), [fishmarket.delight](fishmarket.delight), [breakwater.delight](breakwater.delight) | the three maps, with their 20 waves |
| [lights.delight](lights.delight), [harbour.delight](harbour.delight) | the seven towers and their upgrades |
| [enemies.delight](enemies.delight) | the nine enemies and the boss |
| [effects.delight](effects.delight) | chill, frost and fire, and the player's own abilities |
| [art.delight](art.delight) | the names of pictures and sounds |
| [defense/](defense/README.md) | the language: its spec, grammar and checks |
| [by-hand/](by-hand/game.ts) | the same game in TypeScript, without graphics, with tests |
| [game.json](game.json) | what an implementor reads |

## Next to the code

The wave above, by hand, from [levels.ts](by-hand/levels.ts):

```ts
{
  name: 'Something quick',
  lasts: 15,
  groups: [come('wisp', 'A', [0], 5, 2), come('skimmer', 'A', [10], 5, 1)],
},
```

This is good code, and it is shorter. `come` takes the times of the first enemy, how many
come, and the seconds between them. To see that the Skimmers start when the Wisps have all
come in, a reader has to calculate. In the drawing they see it.

The Lamp's six lines are about as long by hand. The difference is below them. `hits one
enemy` and `aims at whoever is closest to the goal` need code that finds, compares and hurts.
A small part of it, from [game.ts](by-hand/game.ts):

```ts
/** Everyone a shot hits. They are chosen before anyone is hurt. */
#targets({ at, stats: { reach, hits, aim, onlyGround } }: Built): Foe[] {
  const can = this.foes.filter((foe) => !(onlyGround && foe.kind.flies));
  const seen = can.filter((foe) => this.#seen(foe));
  const inReach = seen.filter((foe) => near(foe.at, at, reach));
  if (inReach.length === 0) return [];
  if (hits.shape === 'reach') return can.filter((foe) => near(foe.at, at, reach));

  const target = this.#aim(inReach, aim, at);
  switch (hits.shape) {
    case 'one':
      return [target];
    case 'around':
      return can.filter((foe) => near(foe.at, target.at, hits.radius));
```

## How much simpler

<!-- measure -->
| | Lines | Tokens |
|---|---:|---:|
| In Delight | 529 | 3100 |
| By hand, in TypeScript | 1018 | 8282 |
| **By hand / Delight** | **1.9x** | **2.7x** |
| The DSL's definition, written once | 785 | 7835 |
<!-- /measure -->

- **The drawings make the tokens look worse than they are.** The measure counts every
  character of a map or a wave as a token: 1,558 of the program's 3,100 tokens are drawings.
  By hand, a whole map is one string and counts as one token.
- **More than half of the code by hand is an engine.** [game.ts](by-hand/game.ts) and
  [map.ts](by-hand/map.ts) have 4,541 tokens, 55% of the total. They move, aim, hit and find
  the way, and would serve any tower defense game. The rest is content.
- **With such an engine as a library, the DSL is hardly smaller: 1.2x.** The content by hand
  has 3,741 tokens. A tower has a price, a reach and a rate in any language. What the DSL
  adds then is not size. It is that the content can be read, drawn and checked by people
  who do not program.
- **The code runs, and the DSL does not.** It needs an implementor, which is written once
  and then plays every game in this language.

## Why it is simpler

- **The drawing is the data.** Nobody keeps a picture of the level next to a list of
  coordinates.
- **Rhythm can be seen.** A dense line is a dense wave. Lines above each other show who comes
  together, and gaps show where the player can breathe.
- **There are no mechanisms.** How enemies find the way, what happens when a frozen enemy is
  hit again, and what comes first in a step are in the
  [spec](defense/README.md#what-happens-in-a-step), once for every game.
- **Upgrades say only what changes.** `or upgrade` says that it is a choice.

Three AI agents who had never seen the language were asked to extend the game with nothing but its
files: draw a new map, write two waves, and add a tower and an enemy. None had the spec.

| Writer | Map, waves and tower | What went wrong |
|---|---|---|
| first | valid | nothing of theirs; a check of ours refused `.` as ground, and ground is now a space |
| second | valid at the first try | nothing |
| third, a smaller model | valid | wrote `calls 1 Wisp`, which the grammar did not take; now it does |

Each wrote in the language as it was then, and its wording changed a little between them.
In all three maps, both ways led to the goal.

## What the checks catch

All of these are valid TypeScript when content is data, and an error here:

| Mistake | Code |
|---|---|
| A map character that the legend does not have | `not-in-legend` |
| A map without a goal, an entrance or waves | `no-goal`, `no-entrance`, `no-waves` |
| A wave from an entrance that its map does not have | `no-entrance` |
| A bar with 9 beats, so that everything after it comes early | `bar-length` |
| A tower that no map offers, a map that no game plays | `never-built`, `never-played` |
| An upgrade that costs money and changes nothing | `leads-nowhere` |
| A tower, an effect or an ability that does nothing | `harmless` |
| A flying enemy that splits into walking ones, which would have no way to follow | `other-way` |
| An effect that does not say what a second hit does | `incomplete` |

A wave of an enemy that does not exist is an error in both: `unresolved` here, a type error
there. Every mistake is tested in [diagnostics.test.ts](diagnostics.test.ts).

**The checks do not see where things stand.** They look at one thing at a time, or at who
refers to a name. So they do not find a hole in the path. An implementor does, when it looks
for the way, and should refuse the map. They also do not find a map where no tower can
hurt an enemy of its waves, such as one with only bells against what is immune to sound.
The [spec](defense/README.md#what-the-checks-cannot-see) has the whole list.

## What an implementor still writes

- **Once, for every game:** the engine. A throwaway interpreter was written from the spec and
  the JSON alone, by someone who never saw the code by hand. It has 5,759 tokens in 422
  lines. Together with the program that is more than the game by hand, so for one game the
  DSL saves no code. The gain comes with the next game and the next map.
- **The screen, the sound and the controls.** The program has only the names of pictures and
  sounds.
- **Balance.** Nothing here knows whether a wave is fair. A
  [simple automatic player](by-hand/player.test.ts) wins all three maps on Rough and
  loses the last one on Wild.

That interpreter and the code by hand then played the same 3,000 random games, 11.9
million steps with 81,000 successful moves. After each step and each move everything was
compared: money, lives, the random number, every enemy's place, health and effects, every
tower. In the end there was no difference. The first runs found one thing the spec had
forgotten, where the middle of a square is, and one slip in the code by hand. When the spec
changed after that, we changed the interpreter with it, in a few lines: the middle of a
square, the moment an effect ends, and some names in the JSON.

## Best practices

**1. If people draw it on paper, let them draw it in the file.** A map is a picture and a
wave is a rhythm. Both are plain characters here, and need no editor. Keep the
drawing exact: one character is one square, one beat is half a second.

**2. Make the drawing hard to get wrong.** A bar has 10 beats, and a check counts them. The
characters have one legend for all maps, so `+` never changes its meaning. Empty ground is a
space, because with dots the path was lost in noise.

**3. Test writing, not only reading.** A language for designers is good when a stranger can
add to it. Give someone the program without the spec, ask for a new level, and run the
checks on what they write.

**4. Let the words answer the question that players ask.** `has 4 armour` left readers asking
"four what?". `armour takes 4 off each hit` does not. `aims at the first` could mean first
to arrive, and became `aims at whoever is closest to the goal`. Two `upgrade` blocks side by
side could both be bought, until the second one said `or upgrade`.

**5. Ask for the case that people forget.** Every effect has to say `does not stack` or
`stacks, up to 3 at once`. Leaving it out is an error, not a default.

**6. In a language about time, the order is part of the meaning.** The
[spec](defense/README.md#what-happens-in-a-step) gives the length of a step, eight parts in
order, whole numbers instead of fractions, and the formula for chance. Otherwise two
implementations are two games.

**7. Have the spec implemented by someone who cannot see your code.** They listed 20 open
questions. Most had one natural answer, and they guessed it. The spec now gives them all.

**8. Know one kind of game well.** There is no way to write a platform game in this language.
That is why `hits 3 enemies, each within 2 squares of the last` can be a single line.

## When not to use a DSL here

- **You make one game, and programmers make its levels.** Typed data and a small helper such
  as `come` are nearly as short, and they run.
- **The fun is in rules nobody has had before.** A new kind of shot needs a change to the
  grammar, the spec and every implementor. While you are still searching for the game, write
  code.
- **Levels are large.** Beyond a screen of characters, a visual editor is better. It can
  write this format.
- **Levels are made by players or by chance.** Then they belong in a database or a generator.
