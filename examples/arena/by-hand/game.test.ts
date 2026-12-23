import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bot } from './engine/bot.ts';
import { chance } from './engine/chance.ts';
import { type Command, Game, NOTHING, steps } from './engine/game.ts';
import { gather, type Waiting } from './engine/gathering.ts';
import { viewOf } from './engine/sight.ts';
import type { Point } from './engine/space.ts';
import { maps, modes } from './harbour.ts';
import { heroes } from './heroes.ts';

const [lamps, ember] = modes as [(typeof modes)[0], (typeof modes)[0]];
const market = [maps[0]!];
const yard = [maps[1]!];

/** Two heroes, and more if they are named, in the middle of a field without walls. */
function duel(a: string, b: string, places: [number, number][] = [[20, 17], [26, 17]], mode = lamps, map = yard) {
  const game = Game.start(mode, map, 1, [[a], [b]]);
  game.state.pause = 0;
  game.state.heroes.forEach((hero, i) => put(hero, places[i]!));
  const play = (n: number, ...commands: Partial<Command>[]) => {
    for (let i = 0; i < n; i++) game.step(game.state.heroes.map((_, id) => ({ ...NOTHING, ...(i === 0 || commands[id]?.walk ? commands[id] : {}), ...(i > 0 ? { ability: null } : {}) })));
  };
  const use = (index: number, aim: Point = game.state.heroes[1]!, more: Partial<Command> = {}) => ({ ability: index, aim: { x: aim.x, y: aim.y }, ...more });
  return { game, state: game.state, a: game.state.heroes[0]!, b: game.state.heroes[1]!, play, use };
}

function put(hero: { x: number; y: number; past: Point[] }, [x, y]: [number, number]) {
  Object.assign(hero, { x: x * 1000, y: y * 1000 });
  hero.past = hero.past.map(() => ({ x: hero.x, y: hero.y }));
}

function names(seed: number): string[][] {
  let n: number;
  return [0, 1].map(() => {
    const left = heroes.map((h) => h.name);
    return [0, 1, 2].map(() => {
      [n, seed] = chance(seed);
      return left.splice(Math.floor(n * left.length), 1)[0]!;
    });
  });
}

const byBots = (game: Game) => game.state.heroes.map((h) => bot(game, viewOf(game, h.id)));

test('a spark flies, hits the first enemy and stops there', () => {
  const { a, b, play, use, state } = duel('Wick', 'Pip');
  play(1, use(0));
  assert.equal(state.flying[0]!.x, a.x + 1000);
  assert.equal(b.health, 190);
  play(5);
  assert.equal(b.health, 168);
  assert.equal(state.flying.length, 0);
  // Not ready yet, and nothing is lost by trying.
  play(1, use(0));
  assert.equal(state.flying.length, 0);
  assert.equal(a.ready[0], 1 + steps(0.6));
});

test('walls stop walking, throwing and seeing', () => {
  const { game, state, a, b, play, use } = duel('Wick', 'Pip', [[13, 13], [17, 7]]);
  put(a, [13, 8]);
  assert.deepEqual(viewOf(game, 0).enemies, []);
  play(1, use(0));
  play(20);
  assert.equal(b.health, 190);
  assert.equal(state.flying.length, 0);
  put(a, [7, 7]);
  play(60, { walk: { x: 1, y: 0 } });
  assert.equal(a.x, 13500);
  play(20, { walk: { x: 1, y: 1 } });
  assert.equal(a.x, 13500);
  assert.ok(a.y > 7000);
});

test('burning adds up three times, and hurts every second', () => {
  const { b, play, use, a, state } = duel('Wick', 'Old Marla');
  play(1, use(1));
  assert.equal(a.winds?.acts, state.step + 4);
  play(14);
  assert.equal(b.health, 325);
  assert.equal(b.effects.Burning!.times, 1);
  play(61);
  assert.equal(b.health, 313);
  assert.deepEqual(b.effects, {});
});

test('a push and a pull end where they should', () => {
  const { a, b, play, use } = duel('Old Marla', 'Pip', [[20, 17], [22, 17]]);
  play(1, use(1));
  play(6);
  assert.deepEqual([b.x, b.health], [27000, 180]);
  play(1, use(2));
  play(24);
  assert.equal(b.x, a.x + 1000);
});

test('two heroes can defeat each other in the same step', () => {
  const { a, b, play, use, state } = duel('Hush', 'Hush', [[20, 17], [21, 17]], ember);
  a.health = b.health = 27;
  play(1, use(0), use(0, a));
  assert.deepEqual([a.alive, b.alive], [false, false]);
  play(steps(8) - 1);
  assert.equal(a.alive, false);
  play(1);
  assert.deepEqual([a.alive, b.alive, a.health], [true, true, 200]);
  assert.ok(a.effects.Fresh);
  assert.equal(state.winner, null);
});

test('the order of the teams does not matter', () => {
  // On a map that is the same from both sides, swapped teams play the mirrored match.
  const width = 27 * 2000;
  for (let seed = 1; seed <= 12; seed++) {
    const [left, right] = names(seed) as [string[], string[]];
    const mode = modes[seed % 2]!;
    const one = Game.start(mode, [maps[seed % 3 ? 0 : 1]!], seed, [left, right]);
    const two = Game.start(mode, [maps[seed % 3 ? 0 : 1]!], seed, [right, left]);
    let dice = seed;
    const random = (n: number) => {
      const [value, next] = chance(dice);
      dice = next;
      return Math.floor(value * n);
    };
    for (let i = 0; i < 3000 && one.state.winner === null; i++) {
      const commands: Command[] = one.state.heroes.map((h) => ({
        walk: { x: random(21) - (h.team ? 14 : 6), y: random(21) - 10 },
        ability: random(4) ? null : random(4),
        aim: { x: random(width), y: random(28000) },
        friend: random(6),
        back: random(6),
      }));
      const swap = (id: number) => (id + 3) % 6;
      const mirrored = one.state.heroes.map((_, id) => {
        const { walk, aim, friend, ...rest } = commands[swap(id)]!;
        return { ...rest, walk: { x: -walk!.x, y: walk!.y }, aim: { x: width - aim.x, y: aim.y }, friend: swap(friend!) };
      });
      one.step(commands);
      two.step(mirrored);
      const all = (game: Game, swapped: boolean) =>
        game.state.heroes.map((_, id) => game.state.heroes[swapped ? swap(id) : id]!).map((h) => [swapped ? width - h.x : h.x, h.y, h.health, h.alive, h.ready]);
      assert.deepEqual(all(two, true), all(one, false), `seed ${seed}, step ${i}`);
      assert.deepEqual(two.state.points.toReversed(), one.state.points);
    }
  }
});

test('lamps are taken alone, and give a point every second', () => {
  const { state, a, b, play } = duel('Wick', 'Pip', [[27, 23], [40, 3]]);
  const lamp = state.held.find((h) => h.x === 27000)!;
  play(59);
  assert.equal(lamp.by, null);
  play(1);
  assert.equal(lamp.by, 0);
  play(20);
  assert.equal(state.points[0], 2);
  put(b, [28, 23]);
  play(100);
  assert.equal(lamp.by, 0);
  put(a, [3, 13]);
  play(60);
  assert.equal(lamp.by, 1);
});

test('the ember is carried home, and dropped by the defeated', () => {
  const { game, state, a, play } = duel('Pip', 'Wick', [[27, 13], [40, 24]], ember, market);
  const thing = state.carried[0]!;
  play(1);
  assert.equal(thing.by, 0);
  assert.deepEqual(viewOf(game, 1).enemies.map((e) => e.id), [0]);
  a.health = 0;
  play(1);
  assert.deepEqual([thing.by, thing.x], [null, 27000]);
  play(steps(8));
  put(a, [27, 13]);
  play(1);
  put(a, [3, 13]);
  play(1);
  assert.deepEqual([state.points, thing.by, thing.x], [[1, 0], null, 27000]);
});

test('looking back finds an enemy where it was', () => {
  for (const [back, health] of [[0, 260], [4, 242]] as const) {
    const { b, play, use } = duel('Bellamy', 'Bellamy', [[20, 17], [25, 17]]);
    play(1);
    put(b, [25, 17]);
    // It has just walked out of the line.
    b.y = 19000;
    play(1, use(0, { x: 25000, y: 17000 }, { back }));
    assert.equal(b.health, health);
  }
});

test('hidden heroes are seen by nobody, unless something shows them', () => {
  const { game, b, play } = duel('Wick', 'Hush', [[20, 17], [24, 17]]);
  assert.equal(viewOf(game, 0).enemies.length, 1);
  play(1, {}, { ability: 1 });
  play(6);
  assert.ok(b.effects.Hidden);
  assert.equal(viewOf(game, 0).enemies.length, 0);
  b.effects.Lit = { since: 0, until: 1000, times: 1, shield: 0 };
  assert.equal(viewOf(game, 0).enemies.length, 1);
});

test('nothing hidden is ever sent: changing it changes nothing that arrives', () => {
  let hidden = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const game = Game.start(modes[seed % 2]!, maps, seed, names(seed));
    for (let i = 0; i < 2400 && game.state.winner === null; i++) {
      game.step(byBots(game));
      if (i % 7) continue;
      for (const you of game.state.heroes) {
        const view = viewOf(game, you.id);
        for (const enemy of game.state.heroes) {
          if (enemy.team === you.team || !enemy.alive || view.enemies.some((e) => e.id === enemy.id)) continue;
          const before = structuredClone(enemy);
          Object.assign(enemy, { health: 1, ready: [9, 9, 9, 9], motion: null, winds: { ability: 1, acts: 0, aim: { x: 1, y: 2 }, friend: null, back: 0 } });
          enemy.effects.Hidden = { since: 0, until: 1e9, times: 1, shield: 0 };
          enemy.x = you.x;
          assert.deepEqual(viewOf(game, you.id), view);
          Object.assign(enemy, before);
          hidden++;
        }
      }
    }
  }
  assert.ok(hidden > 2000);
});

test('whole matches of bots end, both modes and both maps, and either team can win', () => {
  const wins = [0, 0];
  const played = new Set<string>();
  for (let seed = 1; seed <= 12; seed++) {
    const game = Game.start(modes[seed % 2]!, maps, seed, names(seed));
    for (let i = 0; i < 20 * 60 * 30 && game.state.winner === null; i++) {
      game.step(byBots(game));
      for (const h of game.state.heroes) {
        assert.ok(h.health >= 0 && h.health <= game.sheet(h).health && Number.isInteger(h.x) && Number.isInteger(h.y));
        assert.notEqual(game.grid.at(h), '#');
      }
    }
    assert.notEqual(game.state.winner, null, `seed ${seed} does not end`);
    wins[game.state.winner!]!++;
    played.add(`${game.mode.name} ${game.map.name}`);
  }
  assert.equal(played.size, 4);
  assert.ok(wins[0]! > 1 && wins[1]! > 1, `${wins}`);
});

test('who plays with whom', () => {
  const one = (id: string, more: Partial<Waiting> = {}): Waiting => ({ id, mode: lamps.name, skill: 1000, signal: 0.05, since: 0, friends: null, hero: 'Wick', ...more });
  const ids = (now: number, ...waiting: Waiting[]) => gather(waiting, now).map((m) => m.teams.map((t) => t.map((s) => s.id)));

  assert.deepEqual(ids(1, ...'abcdef'.split('').map((id) => one(id))), [[['a', 'c', 'e'], ['b', 'd', 'f']]]);
  assert.deepEqual(ids(1, ...'abcde'.split('').map((id) => one(id))), []);
  // After 45 seconds bots fill the empty places, and nobody plays the same hero as a friend.
  const [match] = gather([one('a'), one('b'), one('c')], 45);
  assert.deepEqual(match!.teams.map((t) => t.map((s) => s.id)), [['a', 'c', null], ['b', null, null]]);
  for (const team of match!.teams) assert.equal(new Set(team.map((s) => s.hero)).size, 3);
  // Friends stay together.
  assert.deepEqual(ids(1, one('a'), one('b', { friends: 'x' }), one('c', { friends: 'x' }), one('d', { friends: 'x' }), one('e'), one('f')), [[['a', 'e', 'f'], ['b', 'c', 'd']]]);
  // Skill, which is wider after a wait, the mode and the signal.
  const five = 'abcde'.split('').map((id) => one(id));
  assert.equal(ids(9, ...five, one('f', { skill: 1140 })).length, 0);
  assert.equal(ids(10, ...five, one('f', { skill: 1140, since: 5 })).length, 1);
  assert.equal(ids(9, ...five, one('f', { mode: ember.name })).length, 0);
  assert.equal(ids(9, ...five, one('f', { signal: 0.2 })).length, 0);
});
