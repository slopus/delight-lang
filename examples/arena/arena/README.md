# `arena`: team games of heroes, over the network

A language for one kind of game: two small teams of heroes with abilities, in real time,
seen from above. A program says who the heroes are, what they can do, what a match is
about, and how the game should feel when the connection is bad. How such a game runs, and
how its networking works, is promised [here](#how-every-game-runs), once.

Definition: [dsl.yaml](dsl.yaml), grammar: [arena.ohm](arena.ohm). A complete program:
[lanterns.delight](../lanterns.delight).

A program may be split over files that `import` each other. They share all names.

**Names** have a capital at the start of each word: `Oil Bottle`. Little words inside a name
stay small: `an a and at by for from in of on the to with`. That tells a name from the words
of the language.

**Whole phrases**, such as `the first enemy hit`, are written with one space between words.

**Units.** On the page: metres, seconds, minutes. In the AST: metres and milliseconds.
Every time is a multiple of 0.05 seconds, which is one [step](#one-step-of-time).

## Heroes and abilities

```delight
hero Old Marla {
  says "Nobody crosses for free."

  has 340 health
  moves 4.4 metres a second

  ability Boat Hook {
    cooldown 12 seconds
    winds up for 0.3 seconds

    throw a hook 10 metres
    it flies at 16 metres a second
    the first enemy hit {
      takes 15 damage
      is pulled 6 metres closer
    }

    starts the moment you press
    if they dodged on their screen, it misses
  }
}
```

An ability is told in the order in which a player meets it: how often, how it starts, where
it goes, what it does, and how it feels.

| Line | AST | Meaning |
|---|---|---|
| `cooldown 12 seconds` | `cooldown` | It can begin again so long after it last began. |
| `winds up for 0.3 seconds` | `windsUp`, else 0 | It acts so long after it began. Everyone who sees the hero sees this. |
| `you stand still while it winds up` | `standsStill` | |

**Where it goes**, at most one line: `reach` is `{how, what, metres, time}`, else `null`.
`what` is only for pictures and sounds.

| Line | `how` | Meaning |
|---|---|---|
| `throw a hook 10 metres` | `throw` | It flies straight, for that far. `it flies at 16 metres a second` is `speed`. |
| `lob a pot up to 8 metres` | `lob` | It flies over walls to the spot you aim at. `it lands after 0.4 seconds` is `lands`. |
| `swing an oar 3 metres in front` | `swing` | Everything in the half circle before you, at once. |
| `send a ring 8 metres in a line` | `send` | Everything on a straight line, at once. |
| `dash 5 metres in 0.2 seconds` | `dash` | You go there yourself. |
| `choose a friend up to 9 metres away` | `choose` | A friend, never yourself. |

What is thrown or sent is half a metre wide, unless a line says `it is 1.5 metres wide`
(`width`).

**Who it is for.** `against` is what happens to enemies, `for` what happens to your own side.
Both are lists of `{who, within, does}`.

| `who` | In | Meaning |
|---|---|---|
| `the first enemy hit`, `every enemy hit` | `against`, with `throw`, `swing`, `send` | The first one stops what was thrown. |
| `every enemy you pass` | `against`, with `dash` | Once in each dash. |
| `enemies` | `against`, `enemies within 4 metres` | Around you, or around where it lands. |
| `you and friends`, `friends` | `for`, `... within 5 metres` | The same. |
| `that friend`, `you` | `for` | The friend you chose, and yourself. |

**What it does**, `does`: one thing after `who`, or several in braces.

| Line | AST |
|---|---|
| `takes 15 damage` | `{kind: "damage", amount}` |
| `heals 40 health` | `{kind: "heal", amount}`, up to full health |
| `is Burning for 3 seconds` | `{kind: "give", effect, time}` |
| `loses every bad effect` | `{kind: "cleanse"}` |
| `is pushed 5 metres away`, `is pulled 6 metres closer` | `{kind: "push", metres}`, `{kind: "pull", metres}` |

**What stays there.** `put a kettle here for 6 seconds { every second { ... } }` is one of
`puts`: `{what, where, time, every, against, for}`. `here` is where you are, `there` is where
something you lobbed lands. Its first turn comes after one `every`, its last at the end.

**How it feels.** Every ability says how it starts, and every ability that does something to
enemies says whose screen is right when two screens differ.

| Line | AST |
|---|---|
| `starts the moment you press` | `starts: "at once"` |
| `may start a moment later` | `starts: "a moment later"` |
| `if it hit on your screen, it hits` | `screen: "yours"` |
| `if they dodged on their screen, it misses` | `screen: "theirs"` |

`screen` is `null` where no enemy is concerned. [Below](#how-it-feels) is what an implementor
does about each.

## Effects

```delight
good effect Hidden {
  enemies do not see them
  ends when they use an ability
  ends when they take damage
  if given again, the longer time counts
}
```

Something a hero has for a while. It is `good` or `bad` for whoever has it. All its lines are
about that hero.

| Line | AST |
|---|---|
| `takes 4 damage every second`, `heals 6 health every second` | `everySecond: [{do, amount}]` |
| `moves 30 percent slower`, `deals 20 percent more damage`, `takes 15 percent more damage` | `changes: [{what, percent, direction}]`; `what` is `speed`, `damage dealt` or `damage taken`, `direction` is `more` or `less` |
| `takes no damage` | `noDamage` |
| `cannot move`, `cannot use abilities` | `noMoving`, `noAbilities` |
| `a shield takes the next 60 damage` | `shield`, else 0 |
| `enemies always see them`, `enemies do not see them` | `seen`: `always`, `never`, else `as usual` |
| `ends when they use an ability`, `ends when they take damage` | `endsOnAbility`, `endsOnDamage` |

**If given again**, `again` is `{what, most}`:

| Line | `what` | Meaning |
|---|---|---|
| `it adds up, at most 3 times` | `adds up` | It counts once more, and lasts for the longer of both times. |
| `the longer time counts` | `longer time` | Nothing else changes. |
| `it starts over` | `starts over` | The new time counts, the shield is full again, and so is the wait for `every second`. |
| `nothing changes` | `nothing` | The first one runs out as if nothing had happened. |

## Modes, matches and pickups

A **mode** is about one thing on the map, its `take`.

| Lines | `take` | |
|---|---|---|
| `to take a Lamp { stand within 3 metres for 3 seconds }` | `by: "standing"`, `within`, `time` | The team holds it. `with no enemy there` is `noEnemy`. |
| `to take the Ember { walk over it }` | `by: "walking"` | The hero carries it. |

| Line | AST |
|---|---|
| `it stays yours until they take it`, `it is yours only while you stand there` | `kept`: `until they take it`, `while you stand there` |
| `whoever carries it is Laden` | `carrierHas: [{effect}]`: they have it, once, as long as they carry; nothing else ends it |
| `dropped in a defeat, it goes back after 10 seconds` | `goesBack` |
| `score 1 point every second for each Lamp you hold` | `scores: [{points, when: "every second", thing}]` |
| `score 1 point when you bring the Ember home` | `scores: [{points, when: "brought home", thing}]` |
| `the first team with 100 points wins the round` | `pointsToWin` |
| `the first team with 2 rounds wins the match` | `roundsToWin` |
| `after 4 minutes, the team with more points wins the round` | `timeLimit` |
| `if points are equal then, the next point wins` | `ifEqual` |
| `come back 6 seconds after a defeat` | `comesBack` |
| `come back Fresh for 2 seconds` | `comesBackWith: [{effect, time}]` |

`every match` says who plays: `teams`, `size` of each, `sameHeroTwice` in a team,
`mapByChance`, `roundBeginsAfter`.

A **pickup** lies on the map: `does` is what happens to `whoever takes it`, `again` is when
another one is there.

## Maps

`on every map` says how wide a square is (`metres`) and what each letter stands for: `means` is
`{letter, is, name}`, and `is` is `open` (`open ground`), `wall` (`a wall that nothing goes
through`), `mist`, `home` (of the team `name`) or `thing` (the pickup `name`, or what a mode is about). A `map` is drawn in rows, each a list of
letters. Whatever is outside is wall, and so is what is missing at the end of a short row. A dot
cannot be a letter. A thing that the mode is not about is not there.

## Who knows what

| Block | AST, in `sight` |
|---|---|
| `you see an enemy { ... }` | `sees: {within, throughWalls, inMist}` |
| `you also see every enemy your friends see` | `shared` |
| `everyone knows`, `enemies who see you know`, `your team always knows`, `only you know` | `everyone`, `seers`, `team`, `you`: each has `know: [{what}]` |

Whatever stands in none of the four lists is told to nobody but the player it is about.

## How it should feel

| Block | AST, in `feel` |
|---|---|
| `must react at once`, `must be fair above all`, `may arrive late` | `atOnce`, `fair`, `late`: each has `wishes: [{what, by}]` |
| `when your screen decides a hit { look back at most 0.25 seconds }` | `lookBack.most` |
| `when your screen was wrong { ... }` | `wrong: {slideUpTo, jumpBeyond}` |

## Players who wait, and players who go

| Line | AST, in `players` |
|---|---|
| `chose the same mode` | `together.sameMode` |
| `have a signal there and back within 0.15 seconds` | `together.signal` |
| `have a skill at most 100 apart` | `together.skillApart` |
| `every 10 seconds of waiting, 50 further apart` | `together.wider: {every, by}` |
| `friends who wait together stay on one team` | `friendsStayTogether` |
| `after 45 seconds of waiting, bots fill the empty places` | `botsAfter` |
| `when a player is gone { ... }` | `gone: {noticedAfter, standsStill, botAfter, canComeBack}` |
| `when a whole team is gone { after another 30 seconds, ... }` | `teamGone` |

In every table, a line that is not there is `null`, `false` or `[]`, unless said otherwise.

# How every game runs

A program does not say these things, and an implementor does all of them.

## One step of time

1. Time goes in **steps of 0.05 seconds**, 20 in a second. The server counts them. A time of
   `t` milliseconds is `t / 50` steps.
2. Only the server decides. In every step it takes one **command** from each player: a
   direction to walk in or none, an ability to begin or none, a spot aimed at, a friend chosen
   or none, and how many steps to [look back](#how-it-feels).
3. In one step things happen in this order. Each part is done for all heroes before the next
   begins:
   1. **Return.** Defeated heroes whose time has come stand at home.
   2. **Effects** end, then do what they do `every second`.
   3. **Begin.** Heroes begin abilities.
   4. **Move.** Heroes dash, are pushed, or walk.
   5. **Act.** Abilities that are wound up act. Without `winds up` that is the step in which
      they began.
   6. **Fly.** What was thrown flies on and hits, what was lobbed lands, what lies there has
      its turn.
   7. **Change.** Everything that happens to heroes, gathered since 2, [happens at
      once](#what-happens-to-a-hero).
   8. **Defeat.** Who has no health left is defeated.
   9. **Take.** Pickups, and what the mode is about.
   10. **Score**, and the end of a round or of the match.
4. So **the order of players never matters** in a fight: two heroes can defeat each other in the
   same step. "In the order of players" below means the first team first, and each team in its
   order. It decides only which of two equally near enemies was hit first.
5. When a round begins, every hero is at home with full health, no ability to wait for and no
   effects, points are 0, nothing flies or lies there from before, and everything on the map is in
   its place, held by nobody. That is so from the start of the match, and from the step in which the
   last round ended. Then come `roundBeginsAfter` steps in which nothing happens. The step after them
   is the first of the round.

## Space

6. Places are whole **millimetres**, x to the right and y down, from the corner of the map. So are
   distances: one in metres is times 1000 and rounded. To compare, the distance between two places
   is exact, and equal is near enough. A place on the edge of two squares belongs to the right or
   the lower one. Rounding is to the nearest
   whole number, and halves go away from 0, so that nobody has an advantage from their side of the
   map.
7. To go a distance `d` in the direction `(x, y)` is `(x * d / l, y * d / l)`, where `l` is the
   square root of `x * x + y * y`, in double precision, each then rounded. That is a **way**. What
   takes several steps has gone `x * n / of` and `y * n / of` of its way, each rounded, after `n` of
   `of` parts.
8. All distances are between the middles of heroes. A hero's body is a circle with a radius of
   500, and to walls a square with sides of 1000. Heroes do not block each other.
9. A hero goes first in x and then in y, each time as far as its square overlaps no wall. So it
   slides along walls.
10. **Nothing reaches through a wall.** A place reaches another if the straight line between them
    does not cross the inside of the walls. Walls side by side are one wall: a line may touch a wall,
    but not run between two that share an edge. This is needed for each hit, for being `within` some metres, for choosing a friend and for seeing.
    What was lobbed flies over walls. A lamp or a pickup only asks for the distance.
11. A home square's middle is where a hero stands at the start: the first hero of a team on the
    first of its squares, counted in rows from the top and in each from the left, and so on, and
    around again if there are more heroes.

## Abilities

12. A hero can begin an ability if it is not defeated, winding up, dashing or being pushed, has no
    effect with `cannot use abilities`, the ability is ready, a `dash` is not for someone who
    `cannot move`, and a chosen friend is a living one, within reach. Otherwise nothing happens, and
    nothing is lost.
13. When it begins in step `t`, it is ready again in step `t + cooldown`, effects that end when an
    ability is used end, and it acts in step `t + windsUp`. The spot, the friend and the look back
    are those of the command that began it. Whether the friend is still near is not asked again; one
    who has been defeated gets nothing.
14. The direction of an ability is from the hero, when it acts, to the spot. If they are the same,
    it is to the right.
15. While it winds up a hero walks, unless a line says otherwise. An effect with `cannot use
    abilities` ends a winding up, and defeat does. A push does not. Someone who cannot move when a
    dash acts does not dash, and the ability does nothing. The cooldown goes on all the same.
16. A **walk** goes `speed / 20` in one step, times every percentage, rounded once. A walk needs a direction, no
    dash or push, and no effect with `cannot move`.
17. A **dash** begins to move in the next step, and replaces a push. It goes its way (rule 7) in
    equal parts, one in each step. What a wall takes away is lost. When all heroes have moved, enemies
    within 1000 of the line gone in this step were passed. The new place must reach them.
18. What is **thrown** starts from the hero, and flies in the step in which it was thrown for the
    first time. It goes its way in parts too: after `k` steps `k * speed` of `20 * d`, with speed and
    distance in millimetres, and never more than all. It hits enemies whose middle is within half its width plus 500 of the line it
    flew in this step, if the place before this step reaches them. `every enemy hit` is hit once by
    each throw. The first enemy is the one furthest back along the line of this step. It ends when it has hit
    the first enemy, has gone its way, or its line of this step crosses a wall. In that last step it still
    hits. If several are equally far along, the order of players decides.
19. A **swing** hits enemies within its distance that are not behind the hero: the direction to them
    and that of the swing are at most a right angle apart. The first is the nearest.
20. What is **sent** hits enemies within half its width plus 500 of the line. The first is the one
    furthest back along the line.
21. What is **lobbed** comes down on the spot, or in its direction as far as it goes, `lands` steps
    after the ability acted. Lines with `within` happen there and then, and `there` is that place.
    All other lines happen when the ability acts. With any other `how`, or none, `within` is around the
    hero, when the ability acts.
22. What was **put** in step `t` has its turn in the steps `t + every`, `t + 2 * every` and so on up
    to `t + time`. Then it is gone.
23. All of this goes on when its hero is defeated.

## What happens to a hero

24. **Damage** is its number, times the percentages of whoever deals it, times those of whoever takes
    it, rounded once. Percentages multiply: 30 percent slower is times 70, over 100. `every second`
    damage is dealt by nobody, and is multiplied by how often its effect counts before anything else.
    What counts is who has which effects now, in part 7. All of it is worked out before anything changes.
25. The damage of one step is added up. If it is more than 0, effects that end when damage is taken
    end, then shields take it, in the order in which the program declares them. A shield that is used
    up ends its effect. The rest is lost, the healing of this step is added, and the sum is at most
    full health. So healing in the same step can save a hero, whose health is never below 0 for longer.
    With `takes no damage` there is none, so nothing ends either.
26. Then `loses every bad effect` happens, and then effects are given. If one step gives an effect several
    times, it is given once, with the longest time; if it `adds up`, it counts each time.
27. An effect given in step `t` for `n` steps is there at once, and ends in part 2 of step `t + n + 1`.
    `every second` is every 20 steps after `t`, and only `it starts over` begins that count anew. If it has added up, it counts so many times: its
    damage and healing and its percentages. Each time it counts once more brings one more full shield.
28. An effect with `cannot move` ends a dash as soon as it is given.
29. A **push** goes away from where the hero who did it is now, or from the middle of what lies or
    landed there. A **pull** goes towards it, and stops 1000 before it: the distance, rounded, less
    1000. In the same place there is neither. The ways of several in one step are added. A push takes as
    many steps as its length in whole metres, at least 1: the length is rounded to millimetres, and then
    to metres. It moves like a dash from the next step on, and replaces any dash or push.
30. Who is **defeated** loses all effects, and what they were doing. They return `comesBack` after that
    step, at home, with full health, and are given `comesBackWith` in part 1 of that step. The
    cooldowns go on.

## The mode

31. What lies there is taken by the nearest living hero within 1000. If several are equally near,
    chance decides. First a dropped thing whose time is over goes back to its place, then pickups are
    taken, in rows from the top and in each from the left, and then what is carried. What a pickup
    does happens immediately. It is taken even if it is of no use, and by someone who carries something
    too. Another one is there in part 9 of the step `again` later.
32. A thing to stand by counts the steps in which living heroes of one team are `within`, the thing is
    not theirs, and no enemy is there. When there are enough, the team holds it. Anything else sets
    the count back to 0. Two friends are not faster. Without `noEnemy`, the team that came first goes
    on, and nobody counts if both came at once.
33. A defeated hero drops what it carries where it stands. A thing is home when the middle of its
    carrier is on a home square of the team, in part 10. Then it is back in its place, and can be
    taken again from the next step on.
34. `every second` is step 20, 40 and so on of the round. Points are given before anyone wins, so both teams
    can get some in the same step.
35. A round ends when a team has enough points or the time is over, and one team has more points
    than the other. While they are equal it goes on.

## What is hidden stays hidden

36. A player's device gets only what the player may know. **What is hidden is never sent**, so no
    changed program can show it.
37. A team sees an enemy that is not defeated if a living hero of the team is near enough and reaches
    them. If the enemy stands on mist, `inMist` counts instead of `within`. Without `shared`, only the player's own hero
    counts. An effect with `enemies always see them` wins over everything, then one with `enemies do
    not see them`.
38. What flies, will land or lies there because of an ability is shown to the hero's team, and to those
    who would see an enemy in its place. What is lobbed is shown where it will land. What belongs to the map (pickups,
    lamps, a thing that was dropped) is known to all.

## How it feels

39. **What reacts at once** is worked out on the player's own device with these same rules, without
    waiting: their steps, and abilities that `start the moment you press`. When the server's word
    arrives, the device starts from there and goes through the commands again that the server had not
    seen. It never does so for what `must be fair`: that is shown when the server says so.
40. An ability that `may start a moment later` is shown when the server says that it began.
41. So a device is ahead of the server, by as much as a command needs to arrive. A command says for which
    step it is. One that comes too late is not used: the hero walks on as before, and begins nothing.
    Each message repeats the last commands, so that a lost message does no harm.
42. **What may arrive late** is shown that much in the past, between two messages that have arrived, so
    that others move smoothly.
43. **`if it hit on your screen, it hits`**: the server looks back. It asks where enemies were in the step
    that the player saw when they began the ability, at most `lookBack.most` before now, and goes on
    looking back that far for as long as anything of the ability lasts. It does so to find out whom it
    reaches, among enemies who are alive now. Friends, and the direction of a push, are never looked for
    in the past. Looking back 0 steps is where they are
    in this part of the step; 1 is the end of the step before. A hero who has just returned was at
    home all the time.
44. **`if they dodged on their screen, it misses`**: the server asks where enemies are now. That is what
    they see on their own screen.
45. **When your screen was wrong**, a mistake up to `slideUpTo` metres is hidden by sliding to the right
    place. Beyond it the hero jumps there.

## Waiting and leaving

46. The one who has waited longest comes first, with their friends. The others are asked in the order in
    which they came, and join, with their friends, if a team has room for all of them and each fits
    everyone who is already in. They go to the team with fewer players, to the first if both have as many,
    or to the other if there is no room. If no match can begin so, the next one is tried as the first.
    Friends do not have to fit each other: the match is in the mode of the first one. More friends than a
    team has places do not play.
    Two fit if they chose the same mode and their skills are near enough; how near is widened by the
    longer of their waits, for each whole `every`. Whoever has a longer signal than `signal` does not
    play.
47. With all places filled, or once the first of them has waited for `botsAfter`, the match begins.
48. In the order in which they joined, each player gets the hero they asked for. If a friend has it, they get the first one, in the order of the program,
    that nobody in the team has. Bots choose after them, in the same way.
49. A player is **gone** after `noticedAfter` without a message, and comes back with the next one. Until
    they are noticed, their hero goes on as in rule 41. A bot plays with the same commands, and knows no
    more than the player would. What a bot is good at is up to the implementor.
50. When every player of a team is gone, for `teamGone`, the other team wins. A team of bots only is never
    gone.

## Chance

51. Every match has a seed. All chance comes from it, with a generator called mulberry32. In whole numbers of
    32 bits: add `0x6d2b79f5` to the seed `s`, and keep that as the new seed; `t = (s ^ s >>> 15) * (1 | s)`;
    `t = t + (t ^ t >>> 7) * (61 | t) ^ t`; the next number is `(t ^ t >>> 14) / 2 ** 32`, without a sign. `below(n)` is the next
    number, from 0 up to 1, times `n`, rounded down. The map is item `below(maps)`, taken first and only
    with `mapByChance`; else it is the first. One of several equally near heroes is item `below(length)`,
    in the order of players; a single one takes no number.
52. Lists are in the order of the output's `blocks`, and in each from top to bottom.

# Diagnostics

Errors, unless marked.

| Code | Meaning |
|---|---|
| `syntax` | A line the language does not have. |
| `duplicate` | A name, a line or a block that is there twice, such as an effect that is both always and never seen. |
| `unresolved`, `wrong-kind` | A name nobody declared, or one of something else. |
| `no-effect` | An ability, an effect, a pickup or a line that does nothing. |
| `never-given` | An effect that nothing causes. |
| `no-end` | An effect given without a time, or a round that may never end. |
| `never-free` | A hero could be kept from doing anything for ever: an effect with `cannot use abilities` that lasts longer when given again, or that lies on the ground. |
| `feel-not-said` | An ability that does not say how it starts, or whose screen is right. |
| `hits-nobody` | It says whose screen is right, but does nothing to enemies. |
| `who-is-it` | A line about someone who is not there, such as `the first enemy hit` where nothing was thrown. |
| `wrong-place` | A line that can mean nothing here, such as `it lands after` for what is thrown. |
| `needs-flight` | Something thrown without a speed, or lobbed without a time to land. |
| `hidden-shown` | Enemies would be told what is hidden from them. |
| `own-judge` | A player's own device would decide what must be fair. |
| `not-possible` | Something others do is to be shown before it arrives. |
| `cannot-win` | A mode in which nobody scores, wins a round or wins the match. |
| `nowhere` | A pickup, or what a mode is about, that no letter stands for; or a letter on no map. |
| `no-home` | A team without a home on the maps. |
| `no-use` | A thing on the maps that is no pickup, and that no mode is about. |
| `unknown-square` | A letter on a map that stands for nothing. |
| `between-steps` | A time that is not a whole number of steps. |
| `needs-look-back` | `your screen` decides a hit, and nothing says how far back. |
| `needs-again` | An effect that does not say what happens if it is given again. |
| `needs-kept`, `needs-return`, `needs-teams`, `needs-size`, `needs-distance`, `needs-time`, `needs-health`, `needs-speed`, `needs-cooldown` | Something that has to be said. |
| `helps-them` | Warning: a good effect or healing, for enemies. |

**What is not checked.** The checks see each line and each name, but do not count, compare two numbers or
follow a path. So they do not notice a program without `every match`, maps with rows of different lengths, a map on
which one of the letters is missing, a place nobody can walk to, more players than heroes, or an effect
that is given again before it ends. They cannot tell whether a hero is too strong.
