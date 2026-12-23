import type { Ability } from './content.ts';
import { type Command, type Game, type Hero, NOTHING } from './game.ts';
import type { View } from './sight.ts';
import { length, minus, mm, near, type Point } from './space.ts';

/** How near an ability needs its enemy, in metres. */
function range({ reach, enemies, youAndFriends }: Ability): number {
  return reach?.metres ?? enemies?.within ?? youAndFriends?.within ?? 6;
}

/** The first step of a shortest way along the squares of the map. */
function way({ grid }: Game, from: Point, to: Point): Point {
  const square = (p: Point) => ({ x: Math.floor(p.x / grid.size), y: Math.floor(p.y / grid.size) });
  const key = (p: Point) => `${p.x} ${p.y}`;
  const [start, end] = [square(from), square(to)];
  // From the end to the start, so that what was found last is the next square.
  const next = new Map<string, Point>([[key(end), to]]);
  const queue = [end];
  for (const p of queue) {
    if (key(p) === key(start)) return minus(next.get(key(p))!, from);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const q = { x: p.x + dx, y: p.y + dy };
      if (grid.wall(q.x, q.y) || next.has(key(q))) continue;
      next.set(key(q), { x: (p.x + 0.5) * grid.size, y: (p.y + 0.5) * grid.size });
      queue.push(q);
    }
  }
  return minus(to, from);
}

function goal(game: Game, { you, held, carried, pickups }: View): Point {
  const nearest = (places: Point[]) => places.toSorted((a, b) => length(minus(a, you)) - length(minus(b, you)))[0];
  const tea = pickups.filter((p) => p.there && p.name === 'Hot Tea');
  const home = game.homes[you.team]![0]!;
  if (you.health * 2 < game.sheet(you).health && tea.length) return nearest(tea)!;
  return nearest(held.filter((h) => h.by !== you.team)) ?? carried.map((c) => (c.by === you.id ? home : c))[0] ?? nearest(held) ?? home;
}

/** A simple player: goes for what the mode is about, and uses what is ready on whoever is near. It knows only its view. */
export function bot(game: Game, view: View): Command {
  const { you, enemies, friends, step } = view;
  if (!you.alive || view.pause) return NOTHING;
  const to = goal(game, view);
  const hurt = friends.filter((f) => f.health > 0).toSorted((a, b) => a.health - b.health)[0];
  const enemy = enemies.toSorted((a, b) => length(minus(a, you)) - length(minus(b, you)))[0];
  const useful = (ability: Ability, i: number) =>
    step + 1 >= you.ready[i]! && (ability.friend ? hurt && near(you, hurt, mm(range(ability))) : enemy && near(you, enemy, mm(range(ability))) && game.grid.free(you, enemy));
  const ability = game.sheet(you as Hero).abilities.findLastIndex(useful);
  const there = near(you, to, mm(1));
  return { walk: there ? null : way(game, you, to), ability: ability < 0 ? null : ability, aim: enemy ?? to, friend: hurt?.id ?? null, back: 0 };
}
