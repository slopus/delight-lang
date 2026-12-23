# Multiplayer arena game

```delight
hero Bellamy {
  says "Cover your ears."

  has 260 health
  moves 4.7 metres a second

  ability The Great Bell {
    cooldown 35 seconds
    winds up for 0.8 seconds
    you stand still while it winds up

    enemies within 7 metres {
      take 30 damage
      are Dazed for 1.2 seconds
    }

    may start a moment later
    if they dodged on their screen, it misses
  }
```

These lines (three more abilities are left out) are from **Lantern Night**, a small game for two teams of three. The fog is in,
the lamps are out, and two quays of the same harbour both say that it is their turn to light
them. Everyone plays at the same time, over the network, and sees the harbour from above.

The game is written in a small language (a DSL) for games of this one kind.
[Delight](../../README.md) checks it and turns it into JSON. An *implementor*, a game engine
for some platform, reads that JSON and runs the game: on a server, and on each player's device.

Such a game is two hard things at once: a game, and its networking. The program is only about
the first. Of the second it says how the game should *feel*, as the last two lines above do.
Nowhere does it say how that is done.

| Read | |
|---|---|
| [wick](wick.delight), [marla](marla.delight), [pip](pip.delight), [brine](brine.delight), [hush](hush.delight), [bellamy](bellamy.delight) | the 6 heroes, with 4 abilities each |
| [effects](effects.delight) | the 12 things that can happen to a hero for a while |
| [modes](modes.delight), [maps](maps.delight) | 2 games to play, and 2 places to play them |
| [sight](sight.delight) | who knows what |
| [feel](feel.delight) | what matters on a bad connection |
| [players](players.delight) | how strangers become a match, and what happens when one leaves |
| [lanterns](lanterns.delight) | the match itself, and what lies around to pick up |
| [arena/](arena/README.md) | the language: its spec, grammar and checks |
| [by-hand/](by-hand/heroes.ts) | the same game in TypeScript, with tests |
| [lanterns.json](lanterns.json) | what an implementor reads |

## Next to the code

By hand, a hero can be written as data too. This is the same ability, from
[heroes.ts](by-hand/heroes.ts):

```ts
{
  name: 'The Great Bell',
  cooldown: 35,
  windsUp: 0.8,
  standsStill: true,
  enemies: { within: 7, does: [damage(30), give('Dazed', 1.2)] },
  starts: 'a moment later',
  screen: 'theirs',
},
```

That is short because an engine stands behind it. Here is what one line of
[feel](feel.delight) stands for:

```delight
must react at once {
  your own steps
}
```

The device may not wait for the server, so it plays ahead. When the server's word arrives, it
starts again from there and repeats what the server had not seen. This is the heart of it, from
[client.ts](by-hand/engine/client.ts):

```ts
this.#commands = this.#commands.filter((c) => c.step > view.step);
for (const command of this.#commands) this.#play(command);
if (!before) return;
const mistake = plus(this.#mistake, minus(before, this.#ahead.hero(this.#id)));
this.#mistake = length(mistake) <= mm(feel.slideUpTo) ? mistake : { x: 0, y: 0 };
```

The language's spec [promises that](arena/README.md#how-it-feels), and everything it needs, once,
for every game.

## Measured

<!-- measure -->
| | Lines | Tokens |
|---|---:|---:|
| In Delight | 507 | 2052 |
| By hand, in TypeScript | 1374 | 16090 |
| **By hand / Delight** | **2.7x** | **7.8x** |
| The DSL's definition, written once | 1158 | 9957 |
<!-- /measure -->

Tokens are the fairer number. The program puts one fact on a line, so it has many short lines.

| By hand | Lines | Tokens | Against Delight, in tokens |
|---|---:|---:|---:|
| The engine: [engine/](by-hand/engine/) | 1028 | 13894 | |
| Lantern Night itself | 346 | 2196 | 1.1x |

- **Most of the code by hand is an engine for games of this kind**, 86% of the tokens. If a library
  supplied it, Lantern Night in Delight would be about as long as in TypeScript: 1.1 times
  smaller in tokens, and longer in lines. A list of heroes is facts, and any language has to state them.
- **Some of the engine is general.** Geometry and chance from a seed are 1,652 tokens. A library would
  have them for any game.
- **The code runs, and the DSL does not.** It needs an implementor, which is written once and then runs
  every game in this language.

So the gain is not in the length of a hero. It is in who can write one, in what is checked, and in
networking that nobody has to think of while designing.

## Can a designer add a hero?

That was the test of this language. Four readers, AI models told to be game designers who do not
program, each read the program without the spec. Each then wrote a new hero.

| Reader | Hero | Accepted by the checker |
|---|---|---|
| First, on a draft | a moth keeper | not checked: we changed much of the wording after it |
| Second, on nearly the final wording | [a postmistress](#a-hero-by-a-reader) | yes, once two phrases that we changed later were updated in it |
| Third, on nearly the final wording | a beekeeper, with an effect of her own | yes, as written |
| Fourth, on nearly the final wording | a chestnut seller, whose burns add up | yes, as written |

The second engine described [below](#what-an-implementor-still-has-to-write), which had never heard of them,
then played the last three for 20 matches each. All of their abilities were used.

We also asked the fourth reader what happens in ten situations, such as who is hurt if two screens differ.
Nine answers were right. In the tenth, the reader knew that burning adds up, but guessed that each burn
keeps its own time. The spec says that they share the longer one. Whether a wall stops a bell was a right
answer, but at only 65 percent.

What the readers misread, and what changed:

- `your aim counts` and `their dodge counts` said too little: "both always seem to count". They became
  `if it hit on your screen, it hits` and `if they dodged on their screen, it misses`.
- `reacts at once` could be about the enemy. It became `starts the moment you press`.
- `given again, ...` had no subject, and `loses 4 health` next to `takes 15 damage` looked like two
  different things. Now there is one word for each thing.
- The rule for taking a lamp hung together from half-sentences. It is now a block of its own.
- Two readers thought that a bell is heard through walls. It is not. The key of the maps now says `a wall that
  nothing goes through`.
- Whether an enemy at a lamp stops the three seconds or sets them back is still a guess for every reader. It is a
  promise of the spec, like most such details, and a designer has to look it up once.
- Three of the four would leave out `starts the moment you press`, and write only the exception. We kept it. How an
  ability feels is the one thing nobody notices is missing until the connection is bad.

### A hero by a reader

```delight
ability Heavy Parcel {
  cooldown 11 seconds
  winds up for 0.3 seconds

  throw a parcel 9 metres
  it flies at 16 metres a second
  the first enemy hit {
    takes 15 damage
    is Laden for 4 seconds
    is pushed 3 metres away
  }

  starts the moment you press
  if they dodged on their screen, it misses
}
```

`Laden` was only ever meant for whoever carries the ember. As it also shows them to all enemies, the parcel
finds people who hide. We had not thought of that.

## Why it is simpler

- **An ability is told in the order a player meets it**: how often, how it starts, where it goes, what it
  does, how it feels. So every hero's page can be skimmed in the same way.
- **An effect is explained once**, with what happens if it is given again. Every ability can then just name it.
- **Networking is a wish.** Two lines in an ability choose between showing it at once or waiting, and between
  looking back in time or not. A designer can answer both without knowing that those are the questions.
- **Secrecy is a list of who knows what.** That nothing else is ever sent is a promise of the spec. That
  is also what makes looking through walls impossible, whatever a player does to their device.

## What the checks catch

All of these are valid TypeScript, and an error here:

| Mistake | Code |
|---|---|
| An ability that does nothing, or a throw that does nothing to whom it hits | `no-effect` |
| An effect that nothing causes | `never-given` |
| An effect given without saying for how long | `no-end` |
| A stun that enemies could renew for ever by taking turns | `never-free` |
| An ability that does not say how it feels | `feel-not-said` |
| `the first enemy hit`, where nothing was thrown | `who-is-it` |
| Everyone is told where a hidden hero is | `hidden-shown` |
| A player's own device decides who gets hurt, which invites cheats | `own-judge` |
| A mode in which nobody can score, or win | `cannot-win` |
| A round that may never end | `no-end` |
| A pickup on no map, a team without a home | `nowhere`, `no-home` |

Each is tested in [diagnostics.test.ts](diagnostics.test.ts). The checks do not count, compare two numbers
or follow a way across a map. They miss a lamp that nobody can walk to, and `look back at most` being too short for the
slowest connection allowed. They cannot tell whether a hero is too strong.

## What an implementor still has to write

- **The engine**, once: the 52 rules in the spec. A throwaway one, for the rules of the game but without
  networking, took 437 lines and 9,013 tokens.
- **The server and the device**: messages, the clock, playing ahead, looking back. By hand that is
  3,322 tokens, with who sees what.
- **The screen**, sound and controls. How bots think: ours is simple, 859 tokens.
- **Good numbers.** We chose these to be plausible. Nobody has balanced this game.

**We compared two engines.** Another AI model got only the spec and the JSON, and wrote the throwaway one.
Then both played the same 1,200 matches, partly with simple players and partly with random commands: 6.2 million
steps and 11,653 defeats. After every step both had the same places, health, effects, cooldowns,
things in the air, lamps and points. In every third step we also compared who sees what. And 4,141
groups of waiting players gave the same matches.

It was not so at first. On the way we found:

- Two mistakes in the code by hand. It looked back in time for abilities where the dodge should count. And
  friends too many for one team lent their long wait to others.
- Three places where the spec could be read in two ways, about rounding and about which enemy is hit
  first. We took the other engine's reading each time, and the spec now says it.
- A hole in a rule: a line exactly along the edge between two walls went through them. We corrected the rule and
  both engines.
- Over the simulated network, that `look back at most 0.25 seconds` was too short. A signal of 0.15
  seconds there and back, and others shown 0.1 seconds late, need 0.35. The program says that now.

The other implementor also listed about fifty places where the first draft of the spec made it guess. The answers
are in the rules now. **Networking was built once, not twice.** Only the code by hand has it. Its tests cover delay, changing
delay, 5% of all messages lost, and players who leave and come back.

## Best practices

**1. Ask for the wish, and promise the means.** `must be fair above all { who scores }` is something a designer
knows. Prediction, correction and looking back in time are what follows. The spec turns one into the other, so
the program stays true when a better technique comes along.

**2. Make people state what they would forget.** Every ability has to say how it starts and whose screen is right.
A default would be shorter. But this is a decision, and on a good connection nobody sees that it was never made.

**3. Say what is known, not what is secret.** `sight` lists who knows what, and anything not listed is told to
nobody. A list of secrets would leak whatever it forgot.

**4. Say what one step of time is, and the order within it.** Ours is 0.05 seconds, in ten parts. All blows of a
step land together, so that two heroes can defeat each other, and no player has an advantage from being first
in a list. We tested that by swapping the teams.

**5. Make every number exact.** Places are whole millimetres, and the spec says how to round. The device, the
server and any second engine then agree. Without it, playing ahead would be wrong a little all the time.

**6. Write the page in the order in which it is lived.** Readers could add a hero because all pages have the same
shape: a blank line between when, what and feel.

**7. Draw what is seen.** A map is a picture made of letters. A list of walls would be data that nobody can check
by looking.

**8. Let someone else build it from the spec alone.** Tests by the author share the author's assumptions. The other
engine did not, and disagreed in all of the first 40 matches.

### When not to use a DSL here

- **Your game is about one new mechanism.** Time travel or building walls would change the language, its spec and
  every engine. Write it in code until you know what stays.
- **You have one small game, and programmers design it.** With the engine by hand, a hero in TypeScript is about as
  short. The DSL pays off with designers, many heroes, or a second platform.
- **It is another kind of game.** Hundreds of players, a world without rounds, or a fight where every frame counts
  need other promises about the network, not more words.
