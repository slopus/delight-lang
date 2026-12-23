import { sight } from '../tuning.ts';
import type { Flying, Game, Hero, State } from './game.ts';
import { mm, near, type Point } from './space.ts';

/** What a player knows of another hero. */
export type Seen = Pick<Hero, 'id' | 'x' | 'y' | 'health' | 'effects'> & { winds: { ability: number; acts: number } | null };

/** Something that flies, will land or lies there. Where it came from may be hidden. */
export type SeenThing = Point & { by: number; ability: number };

/** Everything a player's device is sent, and all that it may know. */
export interface View {
  step: number;
  // Everyone knows these.
  map: string;
  mode: string;
  points: State['points'];
  rounds: State['rounds'];
  winner: State['winner'];
  pause: number;
  clock: number;
  players: (Pick<Hero, 'id' | 'team' | 'name' | 'alive'>)[];
  held: (Point & { by: State['winner'] })[];
  carried: State['carried'];
  pickups: (Point & { name: string; there: boolean })[];
  you: Hero;
  friends: (Seen & { backAt: number })[];
  enemies: Seen[];
  yourFlying: Flying[];
  flying: SeenThing[];
  landing: SeenThing[];
  lying: SeenThing[];
}

/** Whether the team of `hero` sees this place. */
function seesPlace(game: Game, hero: Hero, place: Point): boolean {
  const within = mm(game.grid.at(place) === '~' ? sight.inMist : sight.within);
  return game.state.heroes.some((h) => h.alive && h.team === hero.team && near(h, place, within) && game.grid.free(h, place));
}

function seesHero(game: Game, hero: Hero, enemy: Hero): boolean {
  if (!enemy.alive) return false;
  const seen = game.active(enemy).map((e) => e.seen);
  return seen.includes('always') || (!seen.includes('never') && seesPlace(game, hero, enemy));
}

const seen = ({ id, x, y, health, effects, winds }: Hero): Seen => ({
  id, x, y, health, effects, winds: winds && { ability: winds.ability, acts: winds.acts },
});

export function viewOf(game: Game, id: number): View {
  const { state } = game;
  const you = game.hero(id);
  const others = state.heroes.filter((h) => h !== you);
  const shown = (things: SeenThing[]): SeenThing[] =>
    things
      .filter((t) => game.hero(t.by).team === you.team || seesPlace(game, you, t))
      .map(({ x, y, by, ability }) => ({ x, y, by, ability }));
  // Who carries something is known to all, but not where an unseen enemy carries it.
  const known = (carrier: Hero) => carrier.team === you.team || seesHero(game, you, carrier);
  return structuredClone({
    step: state.step,
    map: game.map.name,
    mode: game.mode.name,
    points: state.points,
    rounds: state.rounds,
    winner: state.winner,
    pause: state.pause,
    clock: state.clock,
    players: state.heroes.map(({ id, team, name, alive }) => ({ id, team, name, alive })),
    held: state.held.map(({ x, y, by }) => ({ x, y, by })),
    carried: state.carried.map((c) => (c.by === null || known(game.hero(c.by)) ? c : { ...c, x: c.home.x, y: c.home.y })),
    pickups: state.pickups.map(({ name, x, y, ready }) => ({ name, x, y, there: ready <= state.step })),
    you: { ...you, past: [] },
    friends: others.filter((h) => h.team === you.team).map((h) => ({ ...seen(h), backAt: h.backAt })),
    enemies: others.filter((h) => h.team !== you.team && seesHero(game, you, h)).map(seen),
    yourFlying: state.flying.filter((t) => t.by === id),
    flying: shown(state.flying),
    landing: shown(state.landing),
    lying: shown(state.lying),
  });
}
