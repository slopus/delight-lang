import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Level, TowerName } from './content.ts';
import { Game } from './game.ts';
import { LEVELS } from './levels.ts';
import { readMap, SQUARE } from './map.ts';
import { play } from './player.test.ts';

/** A straight street, 9 squares from A to the goal, with every tower on offer. */
const street = (groups: Level['waves'][number]['groups'], money = 5000): Level => ({
  name: 'Street',
  map: '+++++++++%\nA########*\n++++++++++',
  money,
  towers: ['lamp', 'mirror', 'searchlight', 'bell', 'iceHouse', 'harpoon', 'firePot'],
  waves: [{ name: 'One', lasts: 5, groups }],
});
const one = (enemy: Level['waves'][number]['groups'][number]['enemy'], at = [0]) => [{ enemy, from: 'A', at }];

/** A game whose wave has begun. */
function begun(level: Level): Game {
  const game = new Game(level, 'rough', 1);
  game.callWave();
  game.step();
  return game;
}
const run = (game: Game, seconds: number) => {
  for (let i = 0; i < seconds * 20; i++) game.step();
};
const build = (game: Game, ...towers: TowerName[]) =>
  towers.forEach((kind, i) => assert.ok(game.build(kind, 2 * i + 1, 0)));

test('a simple player wins every map, and not on the hardest', () => {
  const results = LEVELS.map((_, i) => play(i, 'rough', 7));
  assert.deepEqual(results.map((g) => g.state), ['won', 'won', 'won']);
  assert.deepEqual(results.map((g) => g.stars), [3, 3, 2]);
  assert.equal(play(2, 'wild', 7).state, 'lost');
});

test('the same seed gives the same game, another one does not', () => {
  const end = (seed: number) => {
    const { money, lives, random } = play(1, 'rough', seed);
    return { money, lives, random };
  };
  assert.deepEqual(end(3), end(3));
  assert.notDeepEqual(end(3), end(4));
});

test('three maps with 20 waves, each with a way from every entrance', () => {
  assert.equal(LEVELS.flatMap((l) => l.waves).length, 20);
  const lengths = LEVELS.map((l) => [...readMap(l.map).ways.values()].map((w) => w.walk.length / SQUARE));
  assert.deepEqual(lengths, [[26], [22, 25], [44, 7]]);
  assert.throws(() => readMap('A# #*'), /no way from A/);
});

test('walking and flying to the goal', () => {
  const game = begun(street(one('wisp')));
  assert.equal(game.foes[0]!.gone, 1200);
  run(game, 7.4);
  assert.equal(game.lives, 20);
  run(game, 0.1);
  assert.equal(game.lives, 19);
  assert.equal(game.state, 'won');
});

test('money: building, upgrading, selling, clearing and calling', () => {
  const game = new Game(street(one('wisp'), 200), 'rough', 1);
  assert.equal(game.build('lamp', 0, 1), false, 'not on the path');
  assert.ok(game.build('lamp', 0, 0));
  assert.equal(game.build('bell', 0, 0), false, 'taken');
  assert.equal(game.upgrade(0, 0, 'Great Lamp'), false, 'comes after Bright Lamp');
  assert.ok(game.upgrade(0, 0, 'Bright Lamp'));
  assert.equal(game.upgrade(0, 0, 'Quick Lamp'), false, 'the other choice');
  assert.equal(game.money, 80);
  assert.equal(game.build('lamp', 9, 0), false, 'blocked');
  assert.ok(game.clear(9, 0));
  assert.equal(game.build('lamp', 9, 0), false, 'too expensive');
  assert.ok(game.sell(0, 0));
  assert.equal(game.money, 30 + 84);
  assert.ok(game.build('lamp', 9, 0));
  run(game, 1);
  game.callWave();
  assert.equal(game.money, 54 + 14 * 2);
});

test('a cleared wave pays interest, then its money', () => {
  const game = begun(street(one('wisp'), 460));
  build(game, 'lamp');
  run(game, 5);
  assert.equal(game.state, 'won');
  assert.equal(game.money, 435 + 21 + 30);
});

test('armour, resistance, and at least 1 damage', () => {
  const hit = (enemy: 'barnacle' | 'barge' | 'hush' | 'lurker', tower: TowerName) => {
    const game = begun(street(one(enemy)));
    build(game, tower);
    game.step();
    const foe = game.foes[0]!;
    return (foe.full - foe.health) / 100;
  };
  assert.equal(hit('barnacle', 'lamp'), 5);
  assert.equal(hit('barnacle', 'iceHouse'), 0.5);
  assert.equal(hit('barge', 'lamp'), 2.1);
  assert.equal(hit('barge', 'harpoon'), 60);
  assert.equal(hit('hush', 'bell'), 0);
  assert.equal(hit('lurker', 'lamp'), 0);
  assert.equal(hit('lurker', 'searchlight'), 13.5);
});

test('effects: chill does not stack, frost does, and the boss does not mind', () => {
  const speed = (game: Game) => {
    const before = game.foes[0]!.gone;
    game.step();
    return game.foes[0]!.gone - before;
  };
  const chilled = begun(street(one('barge')));
  build(chilled, 'iceHouse');
  run(chilled, 3);
  assert.equal(speed(chilled), 500 * 0.65);

  const frozen = begun(street(one('barge')));
  build(frozen, 'iceHouse');
  frozen.upgrade(1, 0, 'Deep Cellar');
  run(frozen, 3);
  assert.equal(speed(frozen), 500 * 0.4);
  assert.ok(frozen.use('coldSnap'));
  assert.equal(speed(frozen), 0);
  assert.equal(frozen.use('coldSnap'), false, 'not ready');

  const boss = begun(street(one('undertow')));
  boss.use('coldSnap');
  assert.equal(speed(boss), 500);
});

test('burning takes its time, and armour does not help', () => {
  const game = begun(street(one('barge')));
  build(game, 'firePot');
  game.step();
  game.sell(1, 0);
  const { full } = game.foes[0]!;
  run(game, 5);
  assert.equal(full - game.foes[0]!.health, 100 + 4 * 400);
});

test('who splits, calls and heals', () => {
  const murk = begun(street(one('murk')));
  murk.use('flare', 0, 1);
  assert.deepEqual(murk.foes.map((f) => f.kind.name), ['Wisp', 'Wisp', 'Wisp']);
  assert.equal(murk.foes[0]!.gone, 900);

  const boss = begun(street(one('undertow')));
  run(boss, 6);
  assert.deepEqual(boss.foes.map((f) => f.kind.name), ['The Undertow', 'Wisp', 'Wisp']);

  const pair = begun(street([...one('barge'), ...one('drifter')]));
  pair.use('flare', 0, 1);
  const hurt = pair.foes.map((f) => f.health);
  run(pair, 1);
  assert.deepEqual(pair.foes.map((f, i) => f.health - hurt[i]!), [600, 0]);
});

test('shots: an area, a line and a chain', () => {
  const hurt = (tower: TowerName, at: [number, number]) => {
    const game = begun(street(one('barge', [0, 2, 4])));
    run(game, 4);
    game.build(tower, ...at);
    game.step();
    return game.foes.map((f) => f.health < f.full);
  };
  // They are 1 square apart, and the first is beside the tower.
  assert.deepEqual(hurt('bell', [2, 0]), [true, true, false]);
  assert.deepEqual(hurt('mirror', [2, 0]), [true, true, true]);
  assert.deepEqual(hurt('searchlight', [2, 0]), [true, false, false]);
});

test('what flies is out of reach for a bell', () => {
  const game = begun(street(one('gullShade')));
  build(game, 'bell');
  run(game, 1);
  assert.equal(game.foes[0]!.health, game.foes[0]!.full);
});

test('towers fire twice as fast for 8 seconds', () => {
  const shots = (fast: boolean) => {
    const game = begun(street(one('undertow')));
    build(game, 'harpoon');
    if (fast) game.use('allHands');
    run(game, 7.6);
    return (game.foes[0]!.full - game.foes[0]!.health) / 6000;
  };
  assert.equal(shots(false), 4);
  assert.equal(shots(true), 7);
});
