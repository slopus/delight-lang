import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bot } from './engine/bot.ts';
import { chance } from './engine/chance.ts';
import { Client, type Input } from './engine/client.ts';
import { Game } from './engine/game.ts';
import type { Match } from './engine/gathering.ts';
import { type Asking, Server, type Telling } from './engine/server.ts';
import type { View } from './engine/sight.ts';
import { length, minus } from './engine/space.ts';
import { maps, modes } from './harbour.ts';

const STEP = 0.05;

/** A connection that takes `delay` seconds each way, up to `jitter` more, and loses some messages. */
class Wire<T> {
  readonly #on: { arrives: number; text: string }[] = [];
  readonly #random: () => number;
  readonly #delay: number;
  readonly #jitter: number;
  readonly #loss: number;

  constructor(random: () => number, { delay, jitter, loss }: { delay: number; jitter: number; loss: number }) {
    this.#random = random;
    [this.#delay, this.#jitter, this.#loss] = [delay, jitter, loss];
  }

  send(message: T, now: number): void {
    if (this.#random() < this.#loss) return;
    this.#on.push({ arrives: now + this.#delay + this.#random() * this.#jitter, text: JSON.stringify(message) });
  }

  receive(now: number): T[] {
    const here = this.#on.filter((m) => m.arrives <= now).sort((a, b) => a.arrives - b.arrives);
    for (const m of here) this.#on.splice(this.#on.indexOf(m), 1);
    return here.map((m) => JSON.parse(m.text) as T);
  }
}

const people = (mode: string, ...teams: (string | null)[][]): Match => ({
  mode,
  teams: teams.map((team, t) => team.map((id, i) => ({ id, hero: [['Wick', 'Old Marla', 'Doctor Brine'], ['Pip', 'Hush', 'Bellamy']][t]![i]! }))),
});

/** A match over wires. Everyone plays what `play` says from what stands on their own screen. */
function online(match: Match, seed: number, line: { delay: number; jitter: number; loss: number }, play?: (view: View, client: Client) => Input) {
  let state = seed;
  const random = () => {
    const [n, next] = chance(state);
    state = next;
    return n;
  };
  const server = new Server(match, seed, 0);
  const seats = match.teams.flat().map((seat, id) => ({
    here: seat.id !== null,
    client: new Client(id),
    up: new Wire<Asking>(random, line),
    down: new Wire<Telling>(random, line),
  }));
  const local = new Game(server.game.mode, server.game.map, structuredClone(server.game.state));
  const standard = (view: View): Input => bot(local, view);
  let now = 0;
  const step = (each?: () => void) => {
    now += STEP;
    seats.forEach((seat, id) => {
      for (const message of seat.up.receive(now)) server.hear(id, message, now);
    });
    server.tick(now);
    seats.forEach((seat, id) => {
      if (!seat.here) return;
      seat.down.send(server.tell(id), now);
      for (const message of seat.down.receive(now)) seat.client.hear(message);
      const screen = seat.client.screen();
      const input = screen ? (play ?? standard)(screen.told, seat.client) : { walk: null, ability: null, aim: { x: 0, y: 0 }, friend: null };
      seat.up.send(seat.client.tick(input), now);
    });
    each?.();
  };
  return { server, seats, step, now: () => now };
}

const good = { delay: 0.03, jitter: 0, loss: 0 };
const bad = { delay: 0.07, jitter: 0.03, loss: 0.05 };

test('a match is played over a bad connection, to the end', () => {
  for (const mode of modes) {
    const { server, step } = online(people(mode.name, ['a', 'b', 'c'], ['d', 'e', null]), 5, bad);
    for (let i = 0; i < 20 * 60 * 30 && server.game.state.winner === null; i++) step();
    assert.notEqual(server.game.state.winner, null);
  }
});

test('own steps show at once, and the server agrees with them', () => {
  const walking = (): Input => ({ walk: { x: 1, y: 0 }, ability: null, aim: { x: 0, y: 0 }, friend: null });
  const standing = (): Input => ({ ...walking(), walk: null });
  let walk = false;
  const { server, seats, step } = online(people(modes[0]!.name, ['a', null, null], [null, null, null]), 3, { ...bad, loss: 0 }, () => (walk ? walking() : standing()));
  for (let i = 0; i < 130; i++) step();
  const you = () => seats[0]!.client.screen()!.you;
  const [before, onServer] = [you().x, server.game.state.heroes[0]!.x];
  walk = true;
  step();
  assert.equal(you().x, before + 250);
  assert.equal(server.game.state.heroes[0]!.x, onServer);
  for (let i = 0; i < 10; i++) step();
  walk = false;
  for (let i = 0; i < 20; i++) step();
  assert.equal(you().x, before + 11 * 250);
  assert.equal(server.game.state.heroes[0]!.x, you().x);
});

test('mistakes on a screen are few, and slide away', () => {
  for (const [line, most] of [[good, 0.02], [bad, 0.08]] as const) {
    const { server, seats, step } = online(people(modes[1]!.name, ['a', 'b', 'c'], ['d', 'e', 'f']), 9, line);
    let [jumps, shown] = [0, 0];
    const last = new Map<number, { x: number; y: number }>();
    for (let i = 0; i < 3000 && server.game.state.winner === null; i++) {
      step(() => {
        seats.forEach(({ client }, id) => {
          const screen = client.screen();
          if (!screen) return;
          const before = last.get(id);
          last.set(id, { x: screen.you.x, y: screen.you.y });
          if (!before || !screen.told.you.alive) return;
          shown++;
          // Nothing in the game is faster than 1.2 metres in a step.
          if (length(minus(screen.you, before)) > 1700) jumps++;
        });
      });
    }
    assert.ok(shown > 5000);
    assert.ok(jumps / shown < most, `${jumps} of ${shown}`);
  }
});

test('an ability that starts when you press shows before the server has heard of it, another does not', () => {
  for (const [ability, at] of [[2, 'once'], [3, 'later']] as const) {
    let press = false;
    const { server, seats, step } = online(people(modes[0]!.name, ['a', null, null], [null, null, null]), 3, { ...bad, loss: 0 }, () => ({
      walk: null, ability: press ? ability : null, aim: { x: 20_000, y: 13_000 }, friend: null,
    }));
    for (let i = 0; i < 130; i++) step();
    press = true;
    step();
    press = false;
    const began = () => seats[0]!.client.screen()!.you.ready[ability]! > 0;
    assert.equal(server.game.state.heroes[0]!.ready[ability], 0);
    assert.equal(began(), at === 'once');
    for (let i = 0; i < 12; i++) step();
    assert.ok(began());
  }
});

test('what hits on the screen of the one who aims, hits', () => {
  // The enemy walks up and down. The player strikes the line on which the enemy is on the screen.
  const strike = (line: typeof good, compensated: boolean) => {
    const { server, step } = online(people(modes[0]!.name, ['a', null, null], ['d', null, null]), 3, line, (view, client) => {
      if (view.you.id === 3) return { walk: { x: 0, y: Math.floor(view.step / 12) % 2 ? 1 : -1 }, ability: null, aim: { x: 0, y: 0 }, friend: null };
      const enemy = client.screen()!.others.find((h) => h.id === 3);
      return { walk: null, ability: enemy ? 0 : null, aim: enemy ?? { x: 0, y: 0 }, friend: null };
    });
    const { heroes } = server.game.state;
    heroes[0]!.name = 'Bellamy';
    let [strikes, hits] = [0, 0];
    for (let i = 0; i < 900; i++) {
      const hold = (id: number, x: number) => {
        const h = heroes[id]!;
        h.x = x;
        h.past = h.past.map((p) => ({ ...p, x }));
      };
      // On open ground, seven metres apart, with everybody else out of the way.
      if (i === 101) for (const [id, y] of [[0, 17_000], [3, 17_000]] as const) Object.assign(heroes[id]!, { y, past: heroes[id]!.past.map((p) => ({ ...p, y })) });
      if (i > 100) [hold(0, 22_000), hold(3, 29_500)];
      for (const id of [1, 2, 4, 5]) Object.assign(heroes[id]!, { alive: false, backAt: 1e9 });
      if (!compensated) for (const h of heroes) h.past = h.past.map(() => ({ x: h.x, y: h.y }));
      const [ready, health] = [heroes[0]!.ready[0]!, heroes[3]!.health];
      step();
      if (heroes[0]!.ready[0]! > ready && i > 200) {
        strikes++;
        if (heroes[3]!.health < health) hits++;
      }
      heroes[3]!.health = 190;
    }
    assert.ok(strikes > 20, `${strikes} strikes`);
    return hits / strikes;
  };
  const late = { delay: 0.07, jitter: 0, loss: 0 };
  assert.ok(strike(late, true) > 0.95);
  assert.ok(strike(late, false) < 0.8);
});

test('who leaves stands still, then a bot plays, and they can come back', () => {
  const { server, seats, step } = online(people(modes[0]!.name, ['a', 'b', null], ['d', null, null]), 7, good, () => ({
    walk: { x: 0, y: -1 }, ability: null, aim: { x: 0, y: 0 }, friend: null,
  }));
  for (let i = 0; i < 110; i++) step();
  const hero = server.game.state.heroes[0]!;
  seats[0]!.here = false;
  for (let i = 0; i < 65; i++) step();
  const { x, y } = hero;
  for (let i = 0; i < 100; i++) step();
  assert.deepEqual([hero.x, hero.y], [x, y]);
  for (let i = 0; i < 200; i++) step();
  assert.notDeepEqual([hero.x, hero.y], [x, y]);
  // A device that starts anew is all it takes.
  seats[0]!.client = new Client(0);
  seats[0]!.here = true;
  for (let i = 0; i < 100; i++) step();
  const screen = seats[0]!.client.screen()!;
  assert.ok(length(minus(screen.you, hero)) < 1500);
  assert.equal(server.game.state.winner, null);
});

test('a team that everyone has left loses, and a team of bots does not', () => {
  const { server, seats, step } = online(people(modes[0]!.name, ['a', 'b', null], [null, null, null]), 7, good);
  for (let i = 0; i < 100; i++) step();
  seats[0]!.here = false;
  for (let i = 0; i < 100; i++) step();
  seats[1]!.here = false;
  for (let i = 0; i < 655; i++) step();
  assert.equal(server.game.state.winner, null);
  for (let i = 0; i < 10; i++) step();
  assert.equal(server.game.state.winner, 1);
});

test('maps are the same from both sides', () => {
  for (const { rows } of maps) {
    assert.equal(new Set(rows.map((r) => r.length)).size, 1);
    for (const row of rows) assert.equal([...row].reverse().join('').replaceAll('S', 'n').replaceAll('N', 'S').replaceAll('n', 'N'), row);
  }
});
