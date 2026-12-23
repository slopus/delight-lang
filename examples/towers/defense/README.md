# Defense: a language for tower defense games

A game in this language is a set of files that begin with `defense <name>` and import
each other. Every file sees the names of the others. It does not matter which line is in
which file, with one exception: a map and its waves are in the same file, one map to a
file.

Names of things, such as `Ice House`, have capitals. The language's own words do not.
The definition is in [defense.ohm](defense.ohm) and [dsl.yaml](dsl.yaml).

- [The map](#the-map) · [Waves](#waves) · [Towers](#towers) · [Enemies](#enemies) ·
  [Effects and abilities](#effects-and-abilities) · [The game](#the-game) ·
  [Pictures and sounds](#pictures-and-sounds)
- [What happens in a step](#what-happens-in-a-step): time, order, rounding and chance
- [AST](#ast) · [Diagnostics](#diagnostics)

## The map

```delight
map Fishmarket {
  ~~ A ~~~~~~~~~~~~~~~~~
  ~  #  +     %   ~~~~~~
  ~ +#####  +     ~~~~~~
```

The drawing is the map: one character is one square, and one line is one row. Column 0 is
the first character of a row, and row 0 is the first line. The game's `legend` says what
each character is.

| Legend | A square |
|---|---|
| `A to Z are entrances` | where enemies come in; a wave names it with `from A` |
| `* is the goal` | where they want to go; one for each map |
| `# is the path` | where they walk |
| `+ is a place to build` | room for one tower |
| `% is a blocked place to build, 50 money to clear` | the same, after someone pays to clear it |
| `~ looks like "water"` | nothing happens here; the words are for whoever draws it |
| `a space looks like "bare ground"` | the same, for squares left empty |

Letters and `*` always have this meaning. The other characters are free to choose, from
`# + % : ^ ~ , ; = - _ & $ @ ! ? '` and the space. A row starts and ends with a character
that shows, because editors remove spaces at the end of a line.

**The way.** Enemies walk along the shortest way over path squares, from the middle of
one square to the middle of the next: up, down, left or right, never diagonally. From a
square with two ways of the same length they take the first of up, right, down, left.
They do not walk over another entrance. What flies goes in a straight line from the middle
of the entrance to the middle of the goal.

A map also has:

| Line | Meaning |
|---|---|
| `starts with 150 money` | what the player has at first |
| `can be built here { Lamp ... }` | the towers on offer |

## Waves

```delight
wave "Something quick" {
  |o...o...o.|..o...o...|..........| Wisp
  |..........|..........|o.o.o.o.o.| Skimmer
}
```

Read a line like music. Each character between the bars is one beat, and `o` is one enemy
that comes in on that beat. A `.` is a beat with nobody. The `|` takes no time. It stands
after every 10 beats, so that they need not be counted. Lines under each other happen at
the same time. The first beat is the start of the wave.

`from B` at the end of a line is the entrance. Without it, enemies come from every
entrance of the map, one from each for every `o`, in the order of the alphabet.

A wave lasts as long as its longest line, silent beats included. Waves are played in the
order written.

## Towers

| Line | Meaning | Without it |
|---|---|---|
| `about "..."` | words for the player | none |
| `costs 60 money` | the price | an error |
| `reaches 3 squares` | how far from the middle of the tower it can hit | an error |
| `fires every 0.6 seconds` | the time from one shot to the next | an error |
| `hits ...` | whom a shot hits, see below | an error |
| `deals 9 light` | damage to each of them | none |
| `leaves Chill` | an effect on each of them | none |
| `leaves Daze, with a chance of 1 in 3` | the same, by chance, for each of them separately | always |
| `aims at ...` | whom it picks, see below | an error, unless it `hits everything in reach` |
| `ignores armour` | armour takes nothing off | armour counts |
| `cannot hit what flies` | it does not aim at them, and its shots pass them by | it can |

| `hits` | Whom |
|---|---|
| `one enemy` | the target |
| `everything within 1 square of the target` | the target, and all around it |
| `everything in reach` | all within reach of the tower |
| `everything in a line through the target` | all within reach who are at most half a square beside the line from the tower through the target, on the target's side of the tower |
| `3 enemies, each within 2 squares of the last` | the target, then the enemy closest to it that was not hit yet, and so on from there, also out of reach |

| `aims at` | The target, out of those in reach |
|---|---|
| `whoever is closest to the goal` | the shortest way left |
| `whoever is farthest from the goal` | the longest way left |
| `whoever has the most health` | the most health now |
| `whoever is closest to the tower` | the shortest distance |
| `random` | any of them |

**Upgrades.** `upgrade` inside a tower can be bought once the tower stands, and one inside
an upgrade once that upgrade is bought. `or upgrade` beside it is the other choice: whoever
takes one can no longer have the other. An upgrade keeps everything it does not mention,
and replaces what it does. `leaves Frost` therefore replaces `leaves Chill`.

## Enemies

| Line | Meaning | Without it |
|---|---|---|
| `about "..."` | words for the player | none |
| `has 30 health` | the damage it takes | an error |
| `armour takes 4 off each hit` | damage of a hit is less by this, but never below 1 | 0 |
| `moves 1.2 squares a second` | its speed | an error |
| `resists cold by 50 percent` | so much less damage of this kind | the full damage |
| `weak to light by 50 percent` | so much more damage of this kind | the full damage |
| `immune to sound` | no damage of this kind; the same as resisting 100 percent | |
| `flies straight to the goal` | it does not follow the path | it walks |
| `cannot be aimed at, except in reach of Searchlight` | it hides, see below | everyone sees it |
| `cannot be slowed or stopped` | effects land, but do not hold it up | they do |
| `splits into 3 Wisps when it dies` | they go on from where it was | |
| `calls 2 Wisps every 6 seconds` | they appear where it is | |
| `heals others within 2 squares by 6 health every second` | never above their full health, and never itself | |
| `pays 5 money` | to the player, when it dies | an error |
| `takes 2 lives` | from the player, when it reaches the goal | 1 |

A `boss` is an enemy that the screen can make a fuss about. Nothing else is different.

**Hiding.** An enemy that hides is seen while it is in reach of one of the towers named,
with any upgrade, and only then. When it is seen, every tower can aim at it. When it is
not, no tower can aim at it and no shot jumps to it. Shots that hit an area, a line or
everything in reach still hit it, and so do abilities.

Several of something is its name with an `s`: `3 Wisps`. One is `a Wisp` or `1 Wisp`.

## Effects and abilities

An `effect` stays on an enemy after a hit.

| Line | Meaning |
|---|---|
| `slows by 35 percent` | it moves so much slower |
| `stops the enemy` | it does not move; it can still heal and call |
| `deals 4 fire every second` | damage; it is no hit, so armour does not count, but resistance does |
| `lasts 2 seconds after the last hit` | a new hit starts the time again |
| `does not stack` | a new hit does nothing else |
| `stacks, up to 3 at once` | each new hit adds a layer; two layers slow or hurt twice as much |

**Different effects do not add up in speed.** The one that slows most counts, with all its
layers. Damage of different effects does add up.

An `ability` is what the player does without a tower. Every map has all of them, ready
at the start.

| Line | Meaning |
|---|---|
| `ready again after 40 seconds` | the wait after each use |
| `hits everything within 1.5 squares of a spot` | the player picks a square, and its middle is the spot |
| `hits everything on the map` | |
| `deals ...`, `leaves ...` | as for towers; armour counts |
| `makes every tower fire 2 times as fast, for 8 seconds` | |

`damage is light, fire, sound, cold or iron` names the kinds of damage.

## The game

| Line | Meaning | Without it |
|---|---|---|
| `title "..."` | | |
| `money is called "oil"` | the word on the screen | none |
| `lives are called "flames"` | the word on the screen | none |
| `play these maps in order { ... }` | a map can be played once the one before it is won; each is a game of its own | an error |
| `every map { ... }` | lives, time to build, and the length of a beat | an error |
| `clearing a wave pays 5 percent interest, at most 40 money` | on the money there is, before the next line pays | none |
| `clearing a wave pays 30 money` | also written `also pays`, after another such line | 0 |
| `calling a wave early pays 2 money for each second left to build` | only whole seconds count | 0 |
| `selling a tower pays back 70 percent of all it cost` | upgrades included | 0 |
| `stars { 2 stars for keeping at least 60 percent of the lives }` | the most stars that apply, after winning | none |
| `difficulty Wild { ... }` | the player picks one, see below | |

A `difficulty` changes the health of enemies, the money they pay when they die (no other
money), and the lives at the start. What it does not mention stays. `is the normal game`
says that it changes nothing. Stars go by the lives at the start of this difficulty.

A wave is cleared when it is over and no enemy is left, whether they died or reached the
goal. The map is won when its last wave is cleared with at least one life left, and
lost at 0 lives.

## Pictures and sounds

`pictures { Lamp "brass-lamp" }` and `sounds { Lamp fires "soft-tick" }` give names, never
files. A tower fires, an enemy dies, a wave begins, a life is lost, the game is won or lost.
An upgrade without a picture looks like what it was before, and always sounds like its tower.

## What happens in a step

The same program, seed and moves give the same game everywhere. For this, an implementor
follows this section to the letter.

**Numbers.** One step is **1/20 of a second**. Every time in a program has at most one
decimal, so it is a whole number of steps. All counting is in whole numbers:

- Distance: 20,000 units to a square. The middle of the square in column *c* and row *r* is
  at (20,000 *c*, 20,000 *r*), so columns go right and rows go down. An enemy moves *speed ×
  10 × (100 − slow percent)* units in a step: a Wisp moves 1,200 units. Layers never slow by
  more than 100 percent.
- Health: hundredths. Full health is *health × health percent of the difficulty*. Damage
  takes *amount × (100 − resists + weak)* hundredths, after armour. Healing gives back the
  health it says on every difficulty.
- Something is **within** a distance when the straight line between the two middles is not
  longer than it. Compare squares of the lengths, so that nothing is rounded.
- The length of a flight is the straight line, rounded down to a unit. An enemy that has
  gone *g* units of a flight of length *n* from *a* to *b* is at *a + (b − a) × g ÷ n*, for
  x and y, rounded down (towards −∞). Walkers are on whole units by themselves.
- In a line: with *t* the vector from tower to target, *e* from tower to enemy, and |t|
  rounded down to a unit, the enemy is hit when *e·t ≥ 0* and *|eₓtᵧ − eᵧtₓ| ≤ 10,000 ×
  |t|*. If the target stands exactly on the tower, everyone in reach is hit.
- Money is rounded down whenever a percentage is taken, for each enemy by itself.

**Chance.** The seed is a whole number from 1 to 2,147,483,646. For each random number, seed
becomes *seed × 48,271 mod 2,147,483,647*. A pick out of *n* is *seed mod n*, counting from
0, oldest enemy first. A chance of *a* in *b* holds when *seed mod b < a*. `aims at random`
draws one number for each shot, even when there is one enemy. A `leaves` without a chance
(`1` of `1` in the AST) draws none, and neither does a hit that kills.

**Between steps** the player may build, upgrade, sell, clear, use an ability or call the
next wave. Each takes effect at once, in the order given.

- An ability needs a square of the map as its spot. Whom it hits is settled before any of
  them is hurt, and they are hurt oldest first. Faster firing used again replaces what is
  left.
- A tower can fire in the first step after it is built. An upgrade does not change how long
  it still waits.
- A wave can be called only while none is running. The pause is then 0, and the wave begins
  in the next step. Calling again before that pays nothing.
- What clearing a square cost is no part of the tower's cost, and the square stays clear.
- Once the map is won or lost, nothing is possible and a step does nothing.

**In a step**, in this order. "Oldest first" is the order in which enemies appeared.

1. **Abilities.** Each wait gets one step shorter.
2. **The pause.** If no wave runs, the pause gets one step shorter. When it is over, the
   wave begins in this same step, which is step 0 of the wave.
3. **Coming in.** Enemies whose beat is now come in, line by line from the top.
4. **Effects.** For each enemy, oldest first, and each effect on it, in the order they first
   landed: it gets one step older and has one step less to last. When its age is a whole
   number of seconds, it deals its damage. A new hit does not change the age.
5. **Healing and calling.** For each enemy, oldest first, including those that appeared in
   parts 3 and 4: it gets one step older. When its age is a whole number of its periods, it
   heals, and then calls. Those called in this part begin to age in the next step.
6. **Moving.** For each enemy, oldest first, including those just called. Once it has moved,
   its effects with no time left are gone: `lasts 4 seconds` holds for 80 moves, and burns
   four times. One that reaches the goal is gone and takes its lives, but never below 0. At
   0 lives the map is lost at once, and nothing more happens.
7. **Firing.** For each tower, in the order they were built: its wait gets one step shorter,
   or 2 while towers fire 2 times as fast, but not below 0. At 0 it looks for a target: an
   enemy in reach that is seen and that it can hit. This also goes for a tower that `hits
   everything in reach`. If there is one, it fires and waits its full time again. If not, it
   stays ready. Whom a shot hits is settled before any of them is hurt. They are then hurt
   oldest first, or in the order of the jumps. The time left of faster firing then gets one
   step shorter, so 8 seconds are exactly 160 steps.
8. **The end of a wave.** When the wave has lasted its full time and no enemy is left, it is
   cleared. A wave of 10 seconds has steps 0 to 199, and can end in step 199. Then come
   interest, then money, then the pause, or the end of the map.

**A hit** deals its damage first. If the enemy still lives, the effect lands. **An enemy
that dies** is gone at once and pays. What it splits into appears at the same place, on the
same way, as the youngest enemies. **Ties** in aiming and jumping go to the oldest.

## AST

Every key is always present. A file has one block, with `null` and `[]` for what it does
not declare. An implementor puts the blocks together: a list is the lists of all files, and
of the other values in `game` the one that is not `null` counts. When all are `null`, the
"Without it" of the tables above holds.

```ts
type Defense = {
  kind: "defense";
  game: Game;                      // the lines of "The game" in this file
  level: Level;                    // the map in this file, and its waves
  damage: { kind: "damage"; name: string }[];
  effects: Effect[]; abilities: Ability[]; enemies: Enemy[]; towers: Tower[];
  pictures: { kind: "picture"; of: string; name: string }[];
  sounds: ({ kind: "sound"; when: "fires" | "dies"; of: string; name: string }
    | { kind: "moment"; when: "wave begins" | "life lost" | "game won" | "game lost"; name: string })[];
}

type Game = {
  kind: "game"; title: string | null; money: string | null; lives: string | null;
  maps: { kind: "mapUse"; name: string }[];
  rules: {
    kind: "rules"; lives: number;
    firstWaveSeconds: number; betweenWavesSeconds: number; beatSeconds: number;
  } | null;
  waveMoney: number | null; interestPercent: number | null; interestMost: number | null;
  earlyMoney: number | null; sellPercent: number | null;
  stars: { kind: "star"; stars: number; livesPercent: number }[];    // winning is 0 percent
  difficulties: {
    kind: "difficulty"; name: string; healthPercent: number; payPercent: number;
    lives: number | null;                                            // null: as `every map` says
  }[];
  legend: {
    kind: "mark"; mark: string;                                      // "A to Z" for entrances
    is: "entrance" | "goal" | "path" | "place" | "blocked place" | "scenery";
    clearMoney: number | null; looks: string | null;
  }[];
}

type Level = {
  kind: "level";
  map: { kind: "map"; name: string; rows: { kind: "row"; squares: Square[] }[] } | null;
  money: number | null;
  offers: { kind: "towerUse"; name: string }[];
  waves: { kind: "wave"; name: string; doc: string | null; lines: Line[] }[];
}
type Square = string                                                 // a character of the legend
  | { kind: "entrance"; name: string } | { kind: "goal"; mark: "*" }
type Line = {
  kind: "line"; enemy: string; from: string | null;                  // null: every entrance
  bars: { kind: "bar"; beats: string }[];                            // "o...o...o."
}

type Deals = { kind: "deals"; amount: number; damage: string }
type Leaves = { kind: "leaves"; effect: string; chance: number; of: number }   // 1 of 1: always

type Tower = {
  kind: "tower"; name: string; about: string | null; money: number;
  reach: number; seconds: number;
  hits: { kind: "hits"; shape: "one" | "around" | "reach" | "line" | "chain";
    squares: number | null; count: number | null };                  // around, chain; one, chain
  deals: Deals | null; leaves: Leaves | null;
  aims: "closest to goal" | "farthest from goal" | "most health" | "closest to tower" | "random" | null;
  ignoresArmour: boolean; onlyGround: boolean;
  upgrades: Upgrade[];                                                // a choice
}
/** Like a tower, with null for everything that stays as it was. */
type Upgrade = { [K in keyof Tower]: Tower[K] | null } & { kind: "upgrade"; name: string; money: number; upgrades: Upgrade[] }

type Enemy = {
  kind: "enemy"; name: string; boss: boolean; about: string | null;
  health: number; armour: number; speed: number; flies: boolean;
  seenBy: { kind: "towerUse"; name: string }[];                       // [] does not hide
  against: { kind: "against"; how: "resists" | "weak"; damage: string; percent: number }[];
  steady: boolean;
  splits: { kind: "splits"; count: number; enemy: string } | null;
  calls: { kind: "calls"; count: number; enemy: string; seconds: number } | null;
  heals: { kind: "heals"; squares: number; health: number; seconds: number } | null;
  money: number; lives: number;
}
type Effect = {
  kind: "effect"; name: string; slowsPercent: number; stops: boolean; deals: Deals | null;
  seconds: number; layers: number;                                    // 1: does not stack
}
type Ability = {
  kind: "ability"; name: string; about: string | null; readySeconds: number;
  hits: { kind: "hits"; shape: "spot" | "map"; squares: number | null } | null;
  deals: Deals | null; leaves: Leaves | null;
  faster: { kind: "faster"; times: number; seconds: number } | null;
}
```

## Diagnostics

| Code | Severity | When |
|---|---|---|
| `syntax` | error | The text does not match the grammar. |
| `not-in-legend` | error | A map uses a character that the legend does not have. |
| `no-goal` | error | A map has no `*`. |
| `no-entrance` | error | A map has no letter, or a wave comes `from` a letter that its map does not have. |
| `no-waves` | error | A map has no waves. |
| `no-map` | error | A file has waves, money or towers on offer, and no map. |
| `never-played` | error | No game plays a map. |
| `never-built` | error | No map offers a tower. |
| `leads-nowhere` | error | An upgrade costs money and changes nothing. |
| `harmless` | error | A tower, an effect or an ability does nothing. |
| `needless-aim` | error | A tower that `hits everything in reach` also aims. |
| `other-way` | error | A flying enemy splits into or calls a walking one, or the other way round. It would have no way to follow. |
| `bar-length` | error | A bar does not have 10 beats. |
| `empty-line` | error | A line of a wave has no `o`, or a wave has no lines. |
| `incomplete` | error | A line that must be there is missing. The message says which. |
| `percent` | error | A percentage that cannot be above 100 is. |
| `zero` | error | A number that cannot be 0 is. |
| `unresolved` | error | A tower, enemy, effect, map or kind of damage is not declared, such as a wave of an enemy that does not exist. |
| `wrong-kind` | error | A name is something else, such as a tower in a wave. |
| `duplicate` | error | A name is declared twice, a line is given twice, or a map has two goals. A tower, an upgrade and an enemy may not share a name. |
| `never-comes` | warning | An enemy is in no wave, and nothing splits into it or calls it. |
| `no-picture` | warning | A tower or an enemy has no picture. |
| `unused` | warning | Nothing leaves an effect, or no tower and no ability deals a kind of damage. |

### What the checks cannot see

The check language looks at one thing at a time, or at who refers to a name. It does not
see where characters stand, count, or compare two numbers. So these are not reported:

- **A hole in the path.** A `#` is missing, and enemies cannot reach the goal. An
  implementor finds it when it looks for the way, and should refuse the map.
- **Rows of different lengths**, or a path that touches itself and makes a shortcut.
- **An enemy that no tower can hurt.** If no map offers any tower that lets an enemy be aimed at, that is
  `never-built`. But nothing sees that every tower on one map deals only sound,
  or cannot hit what flies, and that a wave there is immune to sound, or flies.
- **Lines of a wave with different numbers of bars.** They are allowed: a short line is
  silent at the end.
- **The same line of the game, picture or sound in two files**, such as two titles. In one
  file it is a `duplicate`.
- **A tower nobody can afford**, a wave nobody can survive, or an upgrade that makes
  things worse. That is balance, and only playing shows it.
- **An endless game**: an enemy that splits into itself, or two that split into each other.
