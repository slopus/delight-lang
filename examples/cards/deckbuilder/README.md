# `deckbuilder`: single-player card battles

A language for one kind of game: a player with a deck of cards meets one fight after
another, and the deck grows on the way. A program says which cards, enemies and
places there are. How such a game is played is promised [here](#how-every-game-is-played),
once.

Definition: [dsl.yaml](dsl.yaml), grammar: [deckbuilder.ohm](deckbuilder.ohm). A
complete program: [beekeeper.delight](../beekeeper.delight).

```delight
use "./deckbuilder"

deckbuilder small

hero Ada {
  has 40 health
  starts with 9 Poke
}

starting attack Poke {
  costs 1 energy
  deal 6 damage, 9 when upgraded
  apply 1 Chill
}

bad status Chill {
  its hits deal 25 percent less damage
  at the end of its turn, 1 Chill wears off
}
```

A program may be split over files that `import` each other. They share all names.

**Names** have a capital at the start of each word: `Wax Wall`. Little words inside a
name stay small: `an a and at by for from in of on the to with`. This is how a name is
told from the words of the language, so `gian 5 guard` is a mistake and not a card.
Cards, statuses, keywords, enemies, keepsakes and heroes share one set of names.

**Whole phrases**, such as `at the start of your turn`, are written with one space
between words.

## Cards

```delight
uncommon attack Behind the Smoke {
  costs 1 energy
  deal 7 damage, 10 when upgraded
  if it has Haze, draw 2 cards
}
```

A card is `starting`, `common`, `uncommon`, `rare` or `special`, and an `attack`, a
`skill` or a `habit`. A `burden` is a card that nobody wants. It has no rarity.

| Card | How the player gets it |
|---|---|
| `starting` | A hero starts with it. |
| `common`, `uncommon`, `rare` | After fights and in shops. |
| `special`, `burden` | Only from what names it: a card, a move, an event or a level. |

| Line | Meaning |
|---|---|
| `costs 1 energy, 0 when upgraded` | What it costs to play. |
| `cannot be played` | It has no cost, and stays in the hand. |
| an [effect](#effects) | What it does when it is played. |
| `if ..., EFFECT` | The effect happens only if this is so when its turn comes. |
| `when upgraded, also EFFECT` | A line that only the upgraded card has. |
| `Once` | A [keyword](#statuses-and-keywords). `Once, unless upgraded` is lost by the upgrade, `when upgraded, also Once` is gained by it. |
| `does nothing` | Said by a burden that is only in the way. |

`, 10 when upgraded` replaces the first number of its line. `, 3 times when upgraded`
replaces the number of times.

After `if`: `it has Haze`, `it has at least 3 Haze`, `you have at least 10
guard`, `any enemy plans to attack`, or `this defeats it`, which is so if the
chosen enemy is defeated by the time the line is reached.

A **habit** stays for the rest of the fight. Only a habit can have lines that wait, and
[changes](#changes).

**The printed text** is the program's own lines: `when.line`, `if.line` and `line` in
the AST, in this order, joined by commas. Before the upgrade the part after the last
comma is left out where `upgrades` is true; afterwards its number takes the place of
the old one. A card shows its rules, then its changes, then its keywords. So a card
cannot say one thing and do another.

```json
{
  "kind": "card", "name": "Behind the Smoke", "doc": null, "type": "attack", "rarity": "uncommon",
  "cost": { "kind": "cost", "energy": 1, "energyUpgraded": 1, "upgrades": false, "line": "costs 1 energy" },
  "keywords": [],
  "rules": [
    {
      "kind": "rule",
      "when": { "kind": "moment", "what": "this is played", "line": null },
      "if": null,
      "do": [
        {
          "kind": "deal", "amount": 7, "amountUpgraded": 10, "times": 1, "timesUpgraded": 1,
          "each": null, "to": "opponent", "upgrades": true, "line": "deal 7 damage, 10 when upgraded"
        }
      ],
      "upgradedOnly": false
    }
  ],
  "changes": [], "doesNothing": false
}
```

(The second rule is left out here.) A keyword on a card is
`{kind: "has", keyword, before, upgraded, upgrades}`: whether the card has it before
and after the upgrade. A burden's `rarity` is `null`. `energy` is `null` when the card
cannot be played.

## Effects

| Line | AST |
|---|---|
| `deal 6 damage` | `{kind: "deal", amount, times, each, to}`: a [hit](#hits) |
| `apply 2 Haze` | `{kind: "apply", amount, status, times, each, to}` |
| `gain 5 guard`, `lose 2 health` | `{kind: "gain" or "lose", who, amount, of, status, each}`. `of` is `health`, `guard`, `energy`, `coins` or `status`. |
| `heal 5 health` | `{kind: "heal", who, amount, each}`, up to full health |
| `lose all Pollen` | `{kind: "lose all", who, of, status}` |
| `lose every bad status` | `{kind: "lose bad statuses"}` |
| `1 Haze wears off` | `{kind: "wears off", amount, status}` |
| `draw 2 cards` | `{kind: "draw", amount, each}` |
| `add 1 Burr to your hand`, `... to your discard pile` | `{kind: "add", amount, card, into}` |
| `shuffle 2 Burr into your draw pile` | the same, with `into: "draw pile"`: each card goes to a random place |
| `call 2 Drone` | `{kind: "call", amount, enemy}`, for moves of enemies |

Each also has `line`, `upgrades`, and `amountUpgraded` or `timesUpgraded` next to every
number an upgrade could change. They repeat the number when it does not.

**To whom.** On a card, `deal` and `apply` are for one enemy that the player chooses:
`to` is `opponent`. `to all enemies`, `to a random enemy` (picked anew each time) and `to
the attacker` say something else. A move is always for the player. `gain`, `lose` and
`heal` are for whoever acts, `who: "self"`. `it loses all guard` has `who: "it"`: on a card
that is the chosen enemy, and in a status whoever has it. `the attacker loses 2 health` and, in a move, `everyone on its side
gains 2 Fury` name others: `attacker` and `side`. A side includes the one who acts.

**How often.** `deal 4 damage 2 times` is two hits. `deal 2 damage for each Sting on
it` is one hit, of 2 times as much as there is Sting. `on it` is about the chosen enemy
(`whose: "target"`), `you have` about the player (`whose: "self"`). In a status, `for
each Sting` is about whoever has it (`self`).

## Statuses and keywords

```delight
bad status Sting {
  at the start of its turn {
    it loses 1 health for each Sting
    1 Sting wears off
  }
}

keyword Once {
  after you play this {
    it is gone until the next fight
  }
}
```

A **status** is a number that you or an enemy have, such as 3 Sting. It is `good` or
`bad` for whoever has it. A status with no number left is gone. Its lines are
[moments](#when-things-happen) and [changes](#changes). `does nothing until a card uses
it` says that only cards ask for it.

A **keyword** is a word on a card with a rule behind it. There are three rules: `after
you play this { it is gone until the next fight }`, the same after `if you still hold
this at the end of your turn`, and `this starts every fight on top of your draw pile`.
In the AST they are `goneWhenPlayed`, `goneWhenHeld` and `startsOnTop`.

## When things happen

| Line | `when` | In |
|---|---|---|
| `at the start of your turn`, `... end ...` | `{what: "turn", edge: "start"}` | habits, keepsakes |
| `whenever you play a skill` (or `an attack`, `a habit`, `a card`) | `{what: "play", type: "skill", every: 1}` | habits, keepsakes |
| `every 3rd attack you play in a turn` | `{what: "play", type: "attack", every: 3}`: the 3rd, the 6th and so on | habits, keepsakes |
| `whenever you are hit` | `{what: "hit"}` | habits, keepsakes |
| `whenever an enemy is defeated` | `{what: "enemy defeated"}` | habits, keepsakes |
| `at the start of every fight`, `... end ...` | `{what: "fight", edge: "start"}` | keepsakes |
| `if you still hold this at the end of your turn` | `{what: "still held"}` | cards |
| `at the start of its turn`, `whenever it is hit` | `{what: "turn"}`, `{what: "hit"}` | statuses |

One effect follows a comma. Several stand in braces. A condition may come first, as in
`at the start of your turn, if you have at least 3 Pollen, draw 1 card`: the rule's `if`.

## Changes

These are not effects. They hold as long as their habit, status, keepsake or level is
there. The AST is `{kind: "change", what, amount, amountUpgraded, unit, direction, each}`;
`unit` is `points` or `percent`, and `direction` is `more` or `less`.

| Line | `what` | In |
|---|---|---|
| `your hits deal 2 more damage`, `its hits deal 25 percent less damage` | `damage dealt` | habits, keepsakes, statuses |
| `hits deal 50 percent more damage to it` | `damage taken` | statuses |
| `draw 1 more card every turn` | `cards drawn` | habits, keepsakes |
| `gain 1 more energy every turn` | `energy gained` | habits, keepsakes |
| `keep your guard every turn` | `guard is kept` | habits, keepsakes |
| `enemy hits deal 15 percent more damage` | `damage by enemies` | keepsakes, levels |
| `enemies have 10 percent more health` | `health of enemies` | keepsakes, levels |
| `rests heal 25 percent less health` | `healing at rests` | keepsakes, levels |
| `shops cost 25 percent less` | `prices in shops` | keepsakes, levels |
| `choose from 1 more card after every fight` | `cards to choose from` | keepsakes |

## Enemies

```delight
enemy Bear Cub {
  has 58 to 64 health

  first turn, Sniff
  the first time below 50 percent health, plan Bawl instead

  move Swipe {
    deal 12 damage
    next turn, Swipe 50 percent of the time, otherwise Maul
  }
}
```

(Its other moves are left out.) The player always sees the move an enemy plans. After
a move, `next turn` says which one follows. There may be several chances, tried in
order, and `otherwise` has the rest: `Swipe 50 percent of the time, Maul 20 percent of
the time, otherwise Sniff`. A move that rests says `does nothing`. A `boss` is an enemy
that a game may show in its own way.

`first` and each move's `next` have `picks`: `{kind: "pick", move, percent}`. `percent`
is 100 for a single move and `null` for `otherwise`. `below` is a list of
`{percent, move}`.

## Heroes, turns and levels

A **hero** has `health` and `coins`, `carries` keepsakes, and `starts with` cards.

**`every turn`** lists what happens, in order. `everything at the start of your turn` is
the moment of the lines that begin so, and the same for the end. Each step is
`{kind: "step", do, amount}`.

**`every fight`** holds the limits: cards in the hand, enemies that stand there, and
whether a fraction is rounded `down` or `up`.

A **level** of difficulty has changes and cards that are added to the first deck.
`, adds to Early Frost` takes over everything that level has. `changes nothing` says
that an empty level is meant.

A **keepsake** is with the player for the whole run. It has moments and changes. A
`starting` one is carried by a hero, a `special` one comes from an event, and any other
can be found or bought.

## The run

| Declaration | Meaning |
|---|---|
| `the road { ... }` | The stops, in order. At `a fight or a shop` the player picks one. |
| `easy fights`, `fights`, `hard fights`, `last fights` | Who can be there: one group on each line. |
| `after a fight { ... }` | What the player gets: coins, one card out of several, a random keepsake. |
| `each card to choose from is { ... }` | How often each rarity is offered. |
| `every rest { ... }` | The choices at a rest. |
| `every shop { ... }` | What a shop sells, and for how much. |
| `event ... { ... }` | What the player reads, and the choices. |

A choice may cost coins. It is there only for a player who has them. What it gives,
in order: `heal`, `lose ... health`, `gain ... coins`, `upgrade 1 card`, `remove 1 card`,
`add 1 Burr to your deck`, `find Pressed Flower`, `find a random keepsake`, `fight Paper
Wasp, Paper Wasp`, `nothing happens`, or a chance: `60 percent of the time { ... }
otherwise { ... }`.

## How every game is played

A program does not say these things, and an implementor does all of them.

### Hits

1. Every `deal` is a hit, or several. A hit's damage is its number, plus and minus every
   fixed change, then times every percentage, rounded once at the end, and never below 0.
   So with 3 Fury and Haze, 6 damage is (6 + 3) × 0.75 = 6. Percentages multiply. All
   other numbers with changes are worked out the same way.
2. A change that says `for each` counts what its owner has at that moment.
3. Guard takes damage first, and is used up by it. The rest is lost as health. Losing
   health in any other way goes past guard and is no hit.
4. Whoever is hit answers with `whenever ... hit`, also when guard took it all. This
   happens after each single hit.
5. An effect whose number is 0, as `for each` of nothing, does not happen.

### Order

6. Lines happen from top to bottom, and what has begun is finished. After a card or an
   enemy's turn, the fight is won if no enemy is left.
7. Whoever is at 0 health is defeated at once: it does nothing more, and nothing more is
   done to it. If that is the player, the run is lost, whatever else would happen.
8. `whenever an enemy is defeated` happens at that moment, inside of what defeated it.
9. When several things wait for the same moment, statuses come first, then habits, then
   keepsakes, each in the order the player got them. Cards still held come last, from
   left to right.
10. A played card is paid for and leaves the hand, then its lines happen, then `whenever
    you play`, and only then does it go to the discard pile, to the habits, or away.
11. An enemy's turn: the start of its turn, its move, picking the next one, the end of its
    turn. Only enemies that stood there when the enemies' turns began have one.
12. The first time an enemy is under the health of a `first time below` line, its plan
    changes at once. If that happens during its move, that plan is kept.

### Cards

13. A fight begins with a shuffled copy of the deck. Cards with `startsOnTop` are then put
    on top. When the draw pile is empty, the discard pile is shuffled and takes its place.
14. With a full hand, no card is drawn, and a card added to the hand goes to the discard
    pile.
15. Cards that come up during a fight are not upgraded and are gone after it, and so are
    guard, statuses and habits. Health and coins stay.
16. A card is upgraded at most once. A card that nothing would change is not offered.

### The run

17. A called enemy stands on the right, if there is room.
18. An event is not met again before every other one was. Cards offered together differ,
    and so do the cards on one shelf of a shop. A random keepsake is one the player does
    not have; when none is left, nothing is found.
19. A shop sells each thing once, and removes one card. A fight in an event has no other
    reward than what the event says.
20. The level `adds to` comes first, then its own lines.

### Chance

21. A run is made from a seed. The same seed and the same decisions give the same run, on
    every device. All chance comes from one row of numbers: mulberry32, started with the
    seed. `below(n)` is the next number, from 0 up to 1, times `n`, rounded down.
22. One of a list is item `below(length)`. `10 to 16` is `10 + below(7)`. A chance is
    `below(100) < percent`; several share one number. A single possibility
    without `percent of the time` takes no number. A shuffle goes from the last card to
    the second and swaps card `i` with card `below(i + 1)`; the last card is on top. A
    card shuffled into a pile goes to place `below(size + 1)`, counted from the bottom.
23. Numbers are taken when something is decided: an event or a group on arrival, the
    shuffle, then for each enemy its health and its first move. After a fight, for each
    card its rarity and then the card. In a shop, for each thing which one and then its
    price, first the cards and then the keepsakes.
24. Lists are in the order of the program: the files in the order in which they were
    first imported, and each file from top to bottom.

## Diagnostics

Errors, unless marked.

| Code | Meaning |
|---|---|
| `syntax` | A line the language does not have. |
| `duplicate` | A name, a move, a step, a choice or a keyword that is there twice. |
| `unresolved`, `wrong-kind` | A name nobody declared, or one of something else, such as `apply 1 Wax Wall`. |
| `unexplained` | A word on a card that no `keyword` explains. |
| `nobody-gets` | A card or a keepsake that no player can ever get, or a rarity that is never offered. |
| `no-such-card` | A chance for a rarity that no card has. |
| `never-applied` | A status that nothing gives to anyone. |
| `unused` | A keyword on no card. |
| `never-met` | An enemy in no fight, or fights on no road. |
| `never-used` | A move that nothing leads to. |
| `nothing-there`, `no-reward` | A stop with nothing described behind it, or a fight without `after a fight`. |
| `no-effect` | A card, status, keyword, keepsake, move, level or choice that does nothing and does not say so, a waiting status that no card uses, or a 0. |
| `does-something` | `does nothing`, next to something it does. |
| `needs-cost`, `needs-health`, `needs-cards`, `needs-words`, `needs-step`, `needs-limit` | Something that has to be said. |
| `same-upgraded` | An upgrade that changes nothing. |
| `no-upgrades` | An upgrade on something that is never upgraded. |
| `only-habits` | An attack, skill or burden with a line that waits. It would be gone by then. |
| `stuck` | An enemy without a first move, or a move with nothing after it. |
| `no-chance` | A chance that is not from 1 to 99 percent. |
| `no-way-out` | An event in which every choice costs coins. |
| `to-whom` | A line about someone who is not there: an attacker without a hit, or a chosen enemy where nobody chose. |
| `wrong-place` | A line in a thing where it can mean nothing, such as `draw 1 card` in a move. |
| `say-heal` | `gain 5 health` instead of `heal 5 health`. |
| `helps-them` | Warning: a good status, given to the other side. |

**What is not checked.** The checks see each line and each name, but do not add, compare
two different numbers or follow a path. So they do not notice chances that add up to more
than 100 percent, a range such as `9 to 5`, moves that lead only to each other and
can never be reached, levels that add to each other in a circle, a group with more
enemies than fit, or `an event` on the road of a game without events.
