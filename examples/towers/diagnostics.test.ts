// Every mistake is reported with its code where it was made. A case changes a
// small game that has no mistakes, and gives each line where one is expected
// with its column and code; nothing else may be reported.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { compile } from '../../src/index.ts';

const file = join(import.meta.dirname, 'test.delight');

/** A small game with no mistakes, by topic. */
const parts = {
  game: `
title "Small"
play these maps in order {
  Here
}
legend {
  A to Z are entrances
  * is the goal
  # is the path
  + is a place to build
}
every map {
  starts with 20 lives
  gives 15 seconds to build before the first wave
  gives 10 seconds to build after each cleared wave
  one beat of a wave is 0.5 seconds
}`,
  map: `
map Here {
  A##+
  ++#*
}
starts with 100 money
can be built here {
  Post
}`,
  wave: `
wave "One" {
  |o...o...o.| Imp from A
}`,
  tower: `
tower Post {
  costs 10 money
  reaches 3 squares
  fires every second
  hits one enemy
  deals 5 iron
  aims at random
}`,
  enemy: `
enemy Imp {
  has 10 health
  moves 1 square a second
  pays 1 money
}`,
  damage: `
damage is iron`,
  pictures: `
pictures {
  Post "post"
  Imp "imp"
}`,
};
type Part = keyof typeof parts;

/** In `part`, `to` instead of `from`. */
type Edit = [part: Part, from: string, to: string];
/** A line of the changed game, and what is reported there, such as `9:unresolved`. */
type Mark = [line: string, found: string];

function check(edits: Edit[], marks: Mark[], more = ''): void {
  const changed: Record<Part, string> = { ...parts };
  for (const [part, from, to] of edits) {
    assert.ok(changed[part].includes(from), from);
    changed[part] = changed[part].replace(from, to);
  }
  const source = `use "./defense"\ndefense test\n${Object.values(changed).join('\n')}\n${more}\n`;
  const lines = source.split('\n').map((l) => l.trim());
  const expected = marks.map(([line, found]) => {
    assert.equal(lines.filter((l) => l === line).length, 1, `one line \`${line}\``);
    return `${lines.indexOf(line) + 1}:${found}`;
  });
  const actual = compile(source, { file }).diagnostics.map(
    (d) => `${d.range.start.line}:${d.range.start.column}:${d.severity === 'warning' ? 'warning-' : ''}${d.code}`,
  );
  assert.deepEqual(actual.sort(), expected.sort(), source);
}

test('a game with no mistakes', () => {
  check([], []);
  check([['wave', ' from A', '']], []);
  check([['enemy', 'pays 1 money', 'pays 1 money\n  calls 1 Imp every 9 seconds']], []);
  check([], [], 'difficulty Hard {\n  enemies have 200 percent of their health\n}');
});

test('syntax', () => {
  check([['wave', 'o...o...o.', 'o...x...o.']], [['|o...x...o.| Imp from A', '3:syntax']]);
  check([['tower', 'one enemy', 'two enemies']], [['hits two enemies', '8:syntax']]);
  check([['map', 'A##+', 'A##£']], [['A##£', '6:syntax']]);
  check([['enemy', 'moves 1 square', 'moves 1.25 squares']], [['moves 1.25 squares a second', '12:syntax']]);
});

test('what a map is drawn with', () => {
  check([['map', 'A##+', 'A##~']], [['A##~', '6:not-in-legend']]);
  check([['map', 'A##+', 'A# +']], [['A# +', '5:not-in-legend']]);
  check([['map', '++#*', '++##']], [['map Here {', '5:no-goal']]);
  check([['map', '++#*', '*+#*']], [['*+#*', '6:duplicate']]);
  check([['map', '++#*', '+A#*']], [['+A#*', '4:duplicate']]);
  check([['map', 'A##+', '###+'], ['wave', ' from A', '']], [['map Here {', '5:no-entrance']]);
  check([['wave', 'from A', 'from B']], [['|o...o...o.| Imp from B', '25:no-entrance']]);
  check([['game', '# is the path', '# is a place to build']], [['A to Z are entrances', '3:incomplete']]);
  check([['game', '+ is a place to build', '# looks like "mud"']], [['# looks like "mud"', '3:duplicate'], ['A to Z are entrances', '3:incomplete'], ['A##+', '6:not-in-legend'], ['++#*', '3:not-in-legend'], ['++#*', '4:not-in-legend']]);
});

test('what belongs to a map', () => {
  check([['wave', parts.wave, '']], [['map Here {', '5:no-waves'], ['enemy Imp {', '7:warning-never-comes']]);
  check([['map', 'starts with 100 money', '']], [['map Here {', '5:incomplete']]);
  check([['map', 'can be built here {\n  Post\n}', '']], [['map Here {', '5:incomplete'], ['tower Post {', '7:never-built']]);
});

test('waves', () => {
  check([['wave', 'Imp', 'Ghost']], [['|o...o...o.| Ghost from A', '16:unresolved'], ['enemy Imp {', '7:warning-never-comes']]);
  check([['wave', 'Imp', 'Post']], [['|o...o...o.| Post from A', '16:wrong-kind'], ['enemy Imp {', '7:warning-never-comes']]);
  check([['wave', 'o...o...o.', 'o...o...']], [['|o...o...| Imp from A', '4:bar-length']]);
  check([['wave', 'o...o...o.', '..........']], [['|..........| Imp from A', '3:empty-line']]);
  check([], [['wave "Two" {', '6:empty-line']], 'wave "Two" {\n}');
});

test('names', () => {
  check([['map', '  Post\n', '  Post\n  Tent\n']], [['Tent', '3:unresolved']]);
  check([['game', '  Here\n', '  There\n']], [['There', '3:unresolved'], ['map Here {', '5:never-played']]);
  check([['tower', '5 iron', '5 gold']], [['deals 5 gold', '11:unresolved'], ['damage is iron', '11:warning-unused']]);
  check([['tower', 'deals 5 iron', 'leaves Fear']], [['leaves Fear', '10:unresolved'], ['damage is iron', '11:warning-unused']]);
  check([['enemy', 'enemy Imp', 'enemy Post']], [['enemy Post {', '7:duplicate'], ['enemy Post {', '7:warning-never-comes'], ['enemy Post {', '7:warning-no-picture'], ['|o...o...o.| Imp from A', '16:unresolved'], ['Imp "imp"', '3:unresolved']]);
  check([['enemy', 'pays 1 money', 'pays 1 money\n  resists iron by 10 percent\n  weak to iron by 10 percent']], [['weak to iron by 10 percent', '11:duplicate']]);
  check([['pictures', 'Imp "imp"', 'Post "imp"']], [['Post "imp"', '3:duplicate'], ['enemy Imp {', '7:warning-no-picture']]);
  check([], [['Imp fires "pop"', '3:wrong-kind'], ['Post dies "crash"', '3:wrong-kind']], 'sounds {\n  Imp fires "pop"\n  Post dies "crash"\n}');
});

test('towers', () => {
  check([['map', '  Post\n', '  Post\n  Tent\n'], ['tower', 'tower Post {', 'tower Tent {\n}\ntower Post {']], [
    ['tower Tent {', '7:incomplete'],
    ['tower Tent {', '7:incomplete'],
    ['tower Tent {', '7:incomplete'],
    ['tower Tent {', '7:incomplete'],
    ['tower Tent {', '7:harmless'],
    ['tower Tent {', '7:warning-no-picture'],
  ]);
  check([['tower', '  deals 5 iron\n', '']], [['tower Post {', '7:harmless'], ['damage is iron', '11:warning-unused']]);
  check([['tower', '  aims at random\n', '']], [['tower Post {', '7:incomplete']]);
  check([['tower', 'one enemy', 'everything in reach']], [['aims at random', '11:needless-aim']]);
  check([['tower', 'every second', 'every 0 seconds']], [['fires every 0 seconds', '15:zero']]);
  check([['tower', 'aims at random\n', 'aims at random\n  upgrade Tall Post {\n    costs 5 money\n  }\n']], [['upgrade Tall Post {', '11:leads-nowhere']]);
  check([['tower', 'aims at random\n', 'aims at random\n  upgrade Tall Post {\n    reaches 5 squares\n  }\n']], [['upgrade Tall Post {', '11:incomplete']]);
  check([['tower', 'aims at random', 'aims at random\n  aims at whoever is closest to the goal']], [['aims at whoever is closest to the goal', '11:duplicate']]);
});

test('enemies', () => {
  check([['enemy', '  has 10 health\n', '']], [['enemy Imp {', '7:incomplete']]);
  check([['enemy', '  moves 1 square a second\n', '']], [['enemy Imp {', '7:incomplete']]);
  check([['enemy', '  pays 1 money\n', '']], [['enemy Imp {', '7:incomplete']]);
  check([['enemy', 'has 10 health', 'has 0 health']], [['has 0 health', '7:zero']]);
  check([['enemy', 'pays 1 money', 'pays 1 money\n  resists iron by 150 percent']], [['resists iron by 150 percent', '19:percent']]);
  check([['enemy', 'pays 1 money', 'pays 1 money\n  cannot be aimed at, except in reach of Lantern']], [['cannot be aimed at, except in reach of Lantern', '42:unresolved']]);
  // Declared after the wave uses it, and only half of it flies.
  const gnat = 'enemy Gnat {\n  has 1 health\n  moves 2 squares a second\n  flies straight to the goal\n  pays 2 money\n}\npictures {\n  Gnat "gnat"\n}';
  check([['enemy', 'pays 1 money', 'pays 1 money\n  splits into 2 Gnats when it dies']], [['splits into 2 Gnats when it dies', '17:other-way']], gnat);
  check([['enemy', 'pays 1 money', 'pays 1 money\n  calls a Gnat every 2 seconds']], [['calls a Gnat every 2 seconds', '11:other-way']], gnat);
  check([['wave', 'Imp', 'Gnat']], [['splits into an Imp when it dies', '18:other-way']], gnat.replace('pays 2 money', 'pays 2 money\n  splits into an Imp when it dies'));
});

test('effects and abilities', () => {
  const leaves: Edit = ['tower', 'deals 5 iron', 'deals 5 iron\n  leaves Fear'];
  const lasts = '  lasts 2 seconds after the last hit\n';
  check([leaves], [], `effect Fear {\n  stops the enemy\n${lasts}  does not stack\n}`);
  check([leaves], [['effect Fear {', '8:harmless']], `effect Fear {\n${lasts}  does not stack\n}`);
  check([leaves], [['effect Fear {', '8:incomplete'], ['effect Fear {', '8:incomplete']], 'effect Fear {\n  stops the enemy\n}');
  check([leaves], [['slows by 120 percent', '12:percent']], `effect Fear {\n  slows by 120 percent\n${lasts}  does not stack\n}`);
  check([], [['effect Fear {', '8:warning-unused']], `effect Fear {\n  stops the enemy\n${lasts}  does not stack\n}`);
  check([], [['ability Shout {', '9:harmless']], 'ability Shout {\n  ready again after 9 seconds\n}');
  check([], [['ability Shout {', '9:incomplete'], ['ability Shout {', '9:incomplete']], 'ability Shout {\n  deals 5 iron\n}');
});

test('the game', () => {
  check([['game', '  starts with 20 lives\n', '']], [['every map {', '1:incomplete']]);
  check([['game', '  one beat of a wave is 0.5 seconds\n', '']], [['every map {', '1:incomplete']]);
  check([['game', 'title "Small"', 'title "Small"\ntitle "Big"']], [['title "Big"', '7:duplicate']]);
  check([], [['2 stars for keeping at least 110 percent of the lives', '32:percent']], 'stars {\n  1 star for winning\n  2 stars for keeping at least 110 percent of the lives\n}');
});

test('waves belong to the file of their map', () => {
  const small = Object.values(parts).join('\n').replace('defense test', '');
  const read = () => `use "./defense"\nimport "test.delight"\ndefense other\nwave "Two" {\n  |o.........| Imp\n}\n`;
  const found = compile(`use "./defense"\nimport "other.delight"\ndefense test\n${small}\n`, { file, read }).diagnostics;
  assert.deepEqual(found.map((d) => `${d.file}:${d.range.start.line}:${d.range.start.column}:${d.code}`), ['other.delight:4:1:no-map']);
});
