import { type EffectName, effects } from '../effects.ts';
import { match, pickups, type PickupName, SQUARE } from '../harbour.ts';
import { heroes } from '../heroes.ts';
import { feel } from '../tuning.ts';
import { chance } from './chance.ts';
import type { Ability, Around, Deed, Effect, GameMap, Mode } from './content.ts';
import { BODY, dot, Grid, length, minus, mm, near, nearLine, part, plus, type Point, round, towards } from './space.ts';

const STEPS_A_SECOND = 20;
export const steps = (seconds: number) => Math.round(seconds * STEPS_A_SECOND);

const TAKE = 1000;
const PULL_STOPS = 1000;
const PASSES = 2 * BODY;
const WIDTH = 0.5;
/** How many of its last places are kept of each hero. */
const PAST = steps(feel.lookBack);

export type Team = 0 | 1;
export const other = (team: Team): Team => (team === 0 ? 1 : 0);

/** What a player asks for in one step. */
export interface Command {
  walk: Point | null;
  ability: number | null;
  aim: Point;
  friend: number | null;
  /** How many steps ago the player saw the enemies as they are on the screen. */
  back: number;
}
export const NOTHING: Command = { walk: null, ability: null, aim: { x: 0, y: 0 }, friend: null, back: 0 };

export interface Has {
  since: number;
  until: number;
  times: number;
  shield: number;
}

export interface Hero extends Point {
  id: number;
  team: Team;
  name: string;
  health: number;
  alive: boolean;
  backAt: number;
  effects: Partial<Record<EffectName, Has>>;
  ready: number[];
  winds: (Omit<Command, 'walk'> & { ability: number; acts: number }) | null;
  motion: { way: Point; gone: number; of: number; dash: { ability: number; back: number; passed: number[] } | null } | null;
  past: Point[];
}

/** Something on its way or in its place because of an ability. */
interface Thing extends Point {
  by: number;
  ability: number;
  back: number;
}
export interface Flying extends Thing {
  from: Point;
  way: Point;
  gone: number;
  hit: number[];
}
export interface Landing extends Thing {
  at: number;
}
export interface Lying extends Thing {
  since: number;
  until: number;
}

export interface State {
  step: number;
  pause: number;
  clock: number;
  points: [number, number];
  rounds: [number, number];
  winner: Team | null;
  seed: number;
  heroes: Hero[];
  flying: Flying[];
  landing: Landing[];
  lying: Lying[];
  pickups: (Point & { name: PickupName; ready: number })[];
  held: (Point & { by: Team | null; team: Team | null; count: number })[];
  carried: (Point & { home: Point; by: number | null; backAt: number | null })[];
}

/** Something that happens to a hero in this step. */
interface Blow {
  to: Hero;
  by: Hero | null;
  from: Point;
  does: Deed[];
}

export class Game {
  readonly mode: Mode;
  readonly map: GameMap;
  readonly grid: Grid;
  readonly homes: Point[][];
  state: State;
  #blows: Blow[] = [];

  constructor(mode: Mode, map: GameMap, state: State) {
    this.mode = mode;
    this.map = map;
    this.grid = new Grid(map.rows, mm(SQUARE));
    this.homes = match.teams.map((team) => this.grid.places(team.home));
    this.state = state;
  }

  static start(mode: Mode, maps: GameMap[], seed: number, teams: string[][]): Game {
    const [n, next] = chance(seed);
    const players = teams.flatMap((names, team) => names.map((name) => ({ name, team: team as Team })));
    const game = new Game(mode, maps[Math.floor(n * maps.length)]!, {
      step: 0,
      pause: 0,
      clock: 0,
      points: [0, 0],
      rounds: [0, 0],
      winner: null,
      seed: next,
      heroes: players.map(({ name, team }, id) => ({
        id, team, name, x: 0, y: 0, health: 0, alive: true, backAt: 0, effects: {}, ready: [], winds: null, motion: null, past: [],
      })),
      flying: [],
      landing: [],
      lying: [],
      pickups: [],
      held: [],
      carried: [],
    });
    game.#newRound();
    return game;
  }

  // ---- One step ----

  step(commands: Command[]): void {
    const { state } = this;
    if (state.winner !== null) return;
    state.step++;
    if (state.pause > 0) {
      state.pause--;
      return;
    }
    state.clock++;
    this.#return();
    this.play(commands);
    this.#defeat();
    this.#take();
    this.#score();
    for (const hero of state.heroes) hero.past = [{ x: hero.x, y: hero.y }, ...hero.past].slice(0, PAST);
  }

  /** What heroes do in one step. A player's own device does this too, before it hears from the server. */
  play(commands: Command[]): void {
    this.#effects();
    for (const hero of this.#living()) this.#begin(hero, commands[hero.id]!);
    this.#move(commands);
    for (const hero of this.#living()) if (hero.winds?.acts === this.state.step) this.#act(hero, hero.winds);
    this.#fly();
    this.#land();
    this.#lie();
    this.#change();
  }

  #return(): void {
    for (const hero of this.state.heroes) {
      if (hero.alive || hero.backAt !== this.state.step) continue;
      this.#goHome(hero);
      this.#give(hero, this.mode.comesBackWith);
    }
  }

  #effects(): void {
    const { step } = this.state;
    for (const hero of this.#living()) {
      for (const [name, has] of this.#timed(hero)) if (has.until < step) delete hero.effects[name];
      for (const [name, { since, times }] of this.#timed(hero)) {
        const { everySecond }: Effect = effects[name];
        if (!everySecond || (step - since) % STEPS_A_SECOND !== 0) continue;
        const does = Object.entries(everySecond).map(([what, amount]) => ({ do: what as 'damage' | 'heal', amount: amount * times }));
        this.#blows.push({ to: hero, by: null, from: hero, does });
      }
    }
  }

  #begin(hero: Hero, { ability: index, aim, friend, back }: Command): void {
    const { step } = this.state;
    const ability = index === null ? undefined : this.sheet(hero).abilities[index];
    if (index === null || !ability || hero.winds || hero.motion || step < hero.ready[index]!) return;
    const has = this.active(hero);
    if (has.some((e) => e.noAbilities) || (ability.reach?.how === 'dash' && has.some((e) => e.noMoving))) return;
    if (ability.reach?.how === 'choose a friend') {
      const chosen = this.state.heroes.find((h) => h.id === friend);
      if (!chosen?.alive || chosen === hero || chosen.team !== hero.team) return;
      if (!near(hero, chosen, mm(ability.reach.metres)) || !this.grid.free(hero, chosen)) return;
    }
    hero.ready[index] = step + steps(ability.cooldown);
    this.#end(hero, (e) => e.endsOnAbility);
    hero.winds = { ability: index, aim, friend, back: ability.screen === 'yours' ? Math.min(back, PAST) : 0, acts: step + steps(ability.windsUp ?? 0) };
  }

  #move(commands: Command[]): void {
    const dashes: { hero: Hero; before: Point }[] = [];
    for (const hero of this.#living()) {
      const before = { x: hero.x, y: hero.y };
      const { motion } = hero;
      if (motion) {
        motion.gone++;
        const way = minus(part(motion.way, motion.gone, motion.of), part(motion.way, motion.gone - 1, motion.of));
        Object.assign(hero, this.grid.slide(hero, way));
        if (motion.dash) dashes.push({ hero, before });
      } else {
        const { walk } = commands[hero.id]!;
        if (!walk || (!walk.x && !walk.y) || this.active(hero).some((e) => e.noMoving)) continue;
        if (hero.winds && this.#ability(hero, hero.winds.ability).standsStill) continue;
        const [times, over] = this.#factor(hero, 'speed');
        Object.assign(hero, this.grid.slide(hero, towards(walk, round((mm(this.sheet(hero).speed) * times) / (STEPS_A_SECOND * over)))));
      }
    }
    for (const { hero, before } of dashes) {
      const { ability, back, passed } = hero.motion!.dash!;
      const { hit } = this.#ability(hero, ability);
      if (hit) {
        const enemies = this.#enemies(hero, hero, back, (at) => nearLine(at, before, hero, PASSES)).filter((e) => !passed.includes(e.hero.id));
        passed.push(...enemies.map((e) => e.hero.id));
        this.#strike(enemies, hero, hero, hit.does);
      }
    }
    for (const hero of this.#living()) if (hero.motion && hero.motion.gone === hero.motion.of) hero.motion = null;
  }

  #act(hero: Hero, { ability: index, aim, friend, back }: NonNullable<Hero['winds']>): void {
    hero.winds = null;
    const ability = this.#ability(hero, index);
    const { reach, hit, puts } = ability;
    if (reach?.how === 'dash' && this.active(hero).some((e) => e.noMoving)) return;
    const to = minus(aim, hero);
    const direction = to.x || to.y ? to : { x: 1, y: 0 };
    const thing = { by: hero.id, ability: index, back, x: hero.x, y: hero.y };
    if (reach?.how === 'throw') {
      this.state.flying.push({ ...thing, from: { x: hero.x, y: hero.y }, way: towards(direction, mm(reach.metres)), gone: 0, hit: [] });
    } else if (reach?.how === 'lob') {
      const spot = near(aim, hero, mm(reach.metres)) ? aim : plus(hero, towards(direction, mm(reach.metres)));
      this.state.landing.push({ ...thing, x: spot.x, y: spot.y, at: this.state.step + steps(reach.lands) });
    } else if (reach?.how === 'dash') {
      hero.motion = { way: towards(direction, mm(reach.metres)), gone: 0, of: steps(reach.seconds), dash: { ability: index, back, passed: [] } };
    } else if (reach?.how === 'swing' && hit) {
      const enemies = this.#enemies(hero, hero, back, (at) => near(at, hero, mm(reach.metres)) && dot(direction, minus(at, hero)) >= 0);
      this.#strike(enemies, hero, hero, hit.does);
    } else if (reach?.how === 'send' && hit) {
      const end = plus(hero, towards(direction, mm(reach.metres)));
      this.#strike(this.#enemies(hero, hero, back, (at) => nearLine(at, hero, end, mm(WIDTH) / 2 + BODY)), hero, hero, hit.does);
    }
    if (reach?.how !== 'lob') {
      this.#around(hero, hero, back, ability);
      if (puts) this.#put(thing, puts.seconds);
    }
    if (ability.you) this.#blows.push({ to: hero, by: hero, from: hero, does: ability.you });
    const chosen = this.state.heroes.find((h) => h.id === friend);
    if (ability.friend && chosen?.alive) this.#blows.push({ to: chosen, by: hero, from: hero, does: ability.friend });
  }

  #fly(): void {
    this.state.flying = this.state.flying.filter((thing) => {
      const by = this.hero(thing.by);
      const { reach, hit } = this.#ability(by, thing.ability);
      if (reach?.how !== 'throw' || !hit) return false;
      const whole = STEPS_A_SECOND * mm(reach.metres);
      const flown = Math.min(whole, ++thing.gone * mm(reach.speed));
      const before = { x: thing.x, y: thing.y };
      const now = plus(thing.from, part(thing.way, flown, whole));
      Object.assign(thing, now);
      const wide = mm(reach.width ?? WIDTH) / 2 + BODY;
      let enemies = this.#enemies(by, before, thing.back, (at) => nearLine(at, before, now, wide)).filter((e) => !thing.hit.includes(e.hero.id));
      if (hit.who === 'first') {
        const along = enemies.map((e) => dot(minus(now, before), minus(e.at, before)));
        enemies = enemies.slice(along.indexOf(Math.min(...along))).slice(0, 1);
      }
      thing.hit.push(...enemies.map((e) => e.hero.id));
      this.#strike(enemies, by, by, hit.does);
      return flown < whole && this.grid.free(before, now) && !(hit.who === 'first' && enemies.length);
    });
  }

  #land(): void {
    this.state.landing = this.state.landing.filter((thing) => {
      if (thing.at > this.state.step) return true;
      const by = this.hero(thing.by);
      const ability = this.#ability(by, thing.ability);
      this.#around(by, thing, thing.back, ability);
      if (ability.puts) this.#put(thing, ability.puts.seconds);
      return false;
    });
  }

  #put({ by, ability, back, x, y }: Thing, seconds: number): void {
    const { step } = this.state;
    this.state.lying.push({ by, ability, back, x, y, since: step, until: step + steps(seconds) });
  }

  #lie(): void {
    const { step } = this.state;
    this.state.lying = this.state.lying.filter((thing) => {
      const by = this.hero(thing.by);
      const { puts } = this.#ability(by, thing.ability);
      if (!puts) return false;
      if (step > thing.since && (step - thing.since) % steps(puts.every) === 0) this.#around(by, thing, thing.back, puts);
      return step < thing.until;
    });
  }

  // ---- What happens to heroes ----

  #enemies(by: Hero, from: Point, back: number, reached: (at: Point) => boolean): { hero: Hero; at: Point }[] {
    return this.#living()
      .filter((hero) => hero.team !== by.team)
      .map((hero) => ({ hero, at: back ? hero.past[back - 1]! : hero }))
      .filter(({ at }) => reached(at) && this.grid.free(from, at));
  }

  #strike(enemies: { hero: Hero }[], by: Hero, from: Point, does: Deed[]): void {
    for (const { hero } of enemies) this.#blows.push({ to: hero, by, from, does });
  }

  #around(by: Hero, from: Point, back: number, { enemies, youAndFriends }: { enemies?: Around; youAndFriends?: Around }): void {
    if (enemies) this.#strike(this.#enemies(by, from, back, (at) => near(at, from, mm(enemies.within))), by, from, enemies.does);
    if (!youAndFriends) return;
    for (const hero of this.#living()) {
      if (hero.team !== by.team || !near(hero, from, mm(youAndFriends.within)) || !this.grid.free(from, hero)) continue;
      this.#blows.push({ to: hero, by, from, does: youAndFriends.does });
    }
  }

  /** Everything that was gathered happens at once, so that the order of players does not matter. */
  #change(): void {
    const blows = this.#blows.map((blow) => ({ ...blow, damage: this.#damage(blow) }));
    this.#blows = [];
    for (const hero of this.#living()) {
      const own = blows.filter((b) => b.to === hero);
      const does = own.flatMap((b) => b.does);
      const heals = does.reduce((sum, d) => sum + (d.do === 'heal' ? d.amount : 0), 0);
      const lost = this.#shielded(hero, own.reduce((sum, b) => sum + b.damage, 0));
      hero.health = Math.min(this.sheet(hero).health, hero.health - lost + heals);
      if (does.some((d) => d.do === 'cleanse')) this.#end(hero, (e) => !e.good);
      this.#give(hero, does);
      if (hero.health > 0) this.#push(hero, own);
    }
  }

  #damage({ to, by, does }: Blow): number {
    if (this.active(to).some((e) => e.noDamage)) return 0;
    let sum = 0;
    for (const deed of does) {
      if (deed.do !== 'damage') continue;
      const [dealt, dealtOver] = by ? this.#factor(by, 'damageDealt') : [1, 1];
      const [taken, takenOver] = this.#factor(to, 'damageTaken');
      sum += round((deed.amount * dealt * taken) / (dealtOver * takenOver));
    }
    return sum;
  }

  /** What is left of this damage after shields. */
  #shielded(hero: Hero, damage: number): number {
    if (damage === 0) return 0;
    this.#end(hero, (e) => e.endsOnDamage);
    for (const [name, has] of this.#timed(hero)) {
      if (!has.shield) continue;
      const taken = Math.min(has.shield, damage);
      has.shield -= taken;
      damage -= taken;
      if (!has.shield) delete hero.effects[name];
    }
    return damage;
  }

  #give(hero: Hero, does: Deed[]): void {
    const { step } = this.state;
    const given = new Map<EffectName, { until: number; times: number }>();
    for (const deed of does) {
      if (deed.do !== 'give') continue;
      const { until, times } = given.get(deed.effect) ?? { until: 0, times: 0 };
      given.set(deed.effect, { until: Math.max(until, step + steps(deed.seconds)), times: times + 1 });
    }
    for (const [name, { until, times }] of given) {
      const { again, shield = 0 }: Effect = effects[name];
      const has = hero.effects[name];
      const most = typeof again === 'object' ? again.addsUpTo : 1;
      if (!has || again === 'starts over') {
        const counts = Math.min(most, times);
        hero.effects[name] = { since: step, until, times: counts, shield: shield * counts };
      } else if (again !== 'nothing') {
        const counts = Math.min(most, has.times + (most > 1 ? times : 0));
        hero.effects[name] = { ...has, until: Math.max(has.until, until), times: counts, shield: has.shield + shield * (counts - has.times) };
      }
    }
    if (hero.motion?.dash && this.active(hero).some((e) => e.noMoving)) hero.motion = null;
    if (this.active(hero).some((e) => e.noAbilities)) hero.winds = null;
  }

  #push(hero: Hero, blows: Blow[]): void {
    let way: Point = { x: 0, y: 0 };
    for (const { from, does } of blows) {
      const away = minus(hero, from);
      if (!away.x && !away.y) continue;
      for (const deed of does) {
        if (deed.do === 'push') way = plus(way, towards(away, mm(deed.metres)));
        if (deed.do === 'pull') way = plus(way, towards(minus(from, hero), Math.max(0, Math.min(mm(deed.metres), round(length(away)) - PULL_STOPS))));
      }
    }
    if (way.x || way.y) hero.motion = { way, gone: 0, of: Math.max(1, round(round(length(way)) / 1000)), dash: null };
  }

  // ---- What the match is about ----

  #defeat(): void {
    const { step, carried } = this.state;
    const { take, comesBackAfter } = this.mode;
    for (const hero of this.#living()) {
      if (hero.health > 0) continue;
      Object.assign(hero, { health: 0, alive: false, backAt: step + steps(comesBackAfter), effects: {}, winds: null, motion: null });
      for (const thing of carried) {
        if (thing.by !== hero.id || take.how !== 'carry') continue;
        Object.assign(thing, { by: null, x: hero.x, y: hero.y, backAt: step + steps(take.goesBackAfter) });
      }
    }
  }

  #take(): void {
    const { step } = this.state;
    for (const thing of this.state.carried) if (thing.backAt === step) this.#putBack(thing);
    for (const pickup of this.state.pickups) {
      if (step < pickup.ready) continue;
      const hero = this.#nearest(pickup);
      if (!hero) continue;
      pickup.ready = step + steps(pickups[pickup.name].again);
      this.#blows.push({ to: hero, by: null, from: pickup, does: pickups[pickup.name].does });
      this.#change();
    }
    for (const thing of this.state.carried) {
      if (thing.by === null) Object.assign(thing, { by: this.#nearest(thing)?.id ?? null });
      if (thing.by === null) continue;
      const { x, y } = this.hero(thing.by);
      Object.assign(thing, { x, y, backAt: null });
    }
    for (const thing of this.state.held) this.#hold(thing);
  }

  #hold(thing: State['held'][number]): void {
    const { take } = this.mode;
    if (take.how !== 'stand') return;
    const teams = new Set(this.#living().filter((h) => near(h, thing, mm(take.within))).map((h) => h.team));
    const [team] = teams;
    if (teams.size !== 1 || team === thing.by) {
      Object.assign(thing, { team: null, count: 0 });
      return;
    }
    Object.assign(thing, { team, count: thing.team === team ? thing.count + 1 : 1 });
    if (thing.count >= steps(take.seconds)) Object.assign(thing, { by: team, team: null, count: 0 });
  }

  /** The nearest living hero who can take something here. If several are equally near, chance decides. */
  #nearest(at: Point): Hero | undefined {
    const distance = (h: Hero) => dot(minus(h, at), minus(h, at));
    const close = this.#living().filter((h) => near(h, at, TAKE));
    const nearest = close.filter((h) => distance(h) === Math.min(...close.map(distance)));
    if (nearest.length < 2) return nearest[0];
    const [n, next] = chance(this.state.seed);
    this.state.seed = next;
    return nearest[Math.floor(n * nearest.length)];
  }

  #score(): void {
    const { state, mode } = this;
    for (const thing of state.carried) {
      if (thing.by === null) continue;
      const { team } = this.hero(thing.by);
      if (this.grid.at(thing) !== match.teams[team]!.home) continue;
      state.points[team] += mode.points;
      this.#putBack(thing);
    }
    if (state.clock % STEPS_A_SECOND === 0) for (const { by } of state.held) if (by !== null) state.points[by] += mode.points;
    const [a, b] = state.points;
    if (a === b || (Math.max(a, b) < mode.pointsToWin && state.clock < steps(mode.timeLimit))) return;
    const winner = a > b ? 0 : 1;
    state.rounds[winner]++;
    if (state.rounds[winner] >= mode.roundsToWin) state.winner = winner;
    else this.#newRound();
  }

  #putBack(thing: State['carried'][number]): void {
    Object.assign(thing, { ...thing.home, by: null, backAt: null });
  }

  #newRound(): void {
    const { take } = this.mode;
    const things = this.grid.places(take.thing);
    const lying = Object.entries(pickups).flatMap(([name, { letter }]) => this.grid.places(letter).map((at) => ({ ...at, name: name as PickupName, ready: 0 })));
    for (const hero of this.state.heroes) {
      this.#goHome(hero);
      hero.ready = this.sheet(hero).abilities.map(() => 0);
    }
    Object.assign(this.state, {
      pause: steps(match.roundBeginsAfter),
      clock: 0,
      points: [0, 0],
      flying: [],
      landing: [],
      lying: [],
      pickups: lying.sort((a, b) => a.y - b.y || a.x - b.x),
      held: take.how === 'stand' ? things.map((at) => ({ ...at, by: null, team: null, count: 0 })) : [],
      carried: take.how === 'carry' ? things.map((at) => ({ ...at, home: at, by: null, backAt: null })) : [],
    });
  }

  #goHome(hero: Hero): void {
    const homes = this.homes[hero.team]!;
    const home = homes[this.state.heroes.filter((h) => h.team === hero.team).indexOf(hero) % homes.length]!;
    Object.assign(hero, { ...home, health: this.sheet(hero).health, alive: true, effects: {}, winds: null, motion: null });
    hero.past = Array.from({ length: PAST }, () => home);
  }

  // ---- What a hero is and has ----

  hero(id: number): Hero {
    return this.state.heroes.find((h) => h.id === id)!;
  }

  sheet(hero: Hero) {
    return heroes.find((h) => h.name === hero.name)!;
  }

  /** Every effect this hero has now, as often as it counts. */
  active(hero: Hero): Effect[] {
    const { take } = this.mode;
    const timed = this.#timed(hero).flatMap(([name, { times }]) => Array.from({ length: times }, () => effects[name]));
    return take.how === 'carry' && this.state.carried.some((c) => c.by === hero.id) ? [...timed, effects[take.carrierHas]] : timed;
  }

  #living(): Hero[] {
    return this.state.heroes.filter((h) => h.alive);
  }

  #ability(hero: Hero, index: number): Ability {
    return this.sheet(hero).abilities[index]!;
  }

  #timed(hero: Hero): [EffectName, Has][] {
    return Object.entries(hero.effects) as [EffectName, Has][];
  }

  #end(hero: Hero, which: (effect: Effect) => boolean | undefined): void {
    for (const [name] of this.#timed(hero)) if (which(effects[name])) delete hero.effects[name];
  }

  /** Percentages multiply: this over that. */
  #factor(hero: Hero, what: 'speed' | 'damageDealt' | 'damageTaken'): [number, number] {
    const percents = this.active(hero).flatMap((e) => e[what] ?? []);
    return [percents.reduce((n, p) => n * (100 + p), 1), 100 ** percents.length];
  }
}
