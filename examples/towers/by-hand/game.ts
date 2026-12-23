// The game without pictures. It moves in steps of 1/20 of a second and counts in whole
// numbers, so the same seed and the same moves always give the same game.

import type {
  Ability,
  AbilityName,
  Damage,
  DifficultyName,
  EffectName,
  Enemy,
  EnemyName,
  Level,
  TowerName,
  TowerStats,
  Upgrade,
} from './content.ts';
import { ENEMIES } from './enemies.ts';
import { along, distance, type Field, key, middle, near, type Point, readMap, SQUARE, type Way } from './map.ts';
import { ABILITIES, DIFFICULTIES, EFFECTS, RULES, STARS } from './rules.ts';
import { TOWERS } from './towers.ts';

const STEPS = 20;
const steps = (seconds: number) => Math.round(seconds * STEPS);

interface Landed {
  effect: EffectName;
  layers: number;
  left: number;
  age: number;
}

export interface Foe {
  id: number;
  kind: Enemy;
  way: Way;
  gone: number;
  at: Point;
  /** In hundredths, like `full`. */
  health: number;
  full: number;
  age: number;
  effects: Landed[];
}

export interface Built {
  kind: TowerName;
  name: string;
  x: number;
  y: number;
  at: Point;
  stats: TowerStats;
  upgrades: Upgrade[];
  spent: number;
  wait: number;
}

export class Game {
  money: number;
  lives: number;
  state: 'playing' | 'won' | 'lost' = 'playing';
  stars = 0;
  /** The wave that runs, or comes next. */
  wave = 0;
  running = false;
  /** Steps until the next wave, or since this one began. */
  wait = steps(RULES.firstWave);
  waveAge = 0;
  readonly foes: Foe[] = [];
  readonly towers: Built[] = [];
  readonly recharge: Record<AbilityName, number> = { flare: 0, coldSnap: 0, allHands: 0 };
  readonly field: Field;
  random: number;

  readonly #level: Level;
  readonly #difficulty: (typeof DIFFICULTIES)[DifficultyName];
  #faster = { times: 1, left: 0 };
  #nextId = 1;

  constructor(level: Level, difficulty: DifficultyName, seed: number) {
    this.#level = level;
    this.#difficulty = DIFFICULTIES[difficulty];
    this.field = readMap(level.map);
    this.money = level.money;
    this.lives = this.#difficulty.lives;
    this.random = seed;
  }

  // What the player does, between two steps. Each says whether it was possible.

  build(kind: TowerName, x: number, y: number): boolean {
    const place = this.field.places.get(key(x, y));
    if (!place || place.blocked || this.#towerAt(x, y) || !this.#level.towers.includes(kind)) return false;
    const { name, cost, stats, upgrades } = TOWERS[kind];
    if (!this.#pay(cost)) return false;
    this.towers.push({ kind, name, x, y, at: middle(x, y), stats, upgrades, spent: cost, wait: 0 });
    return true;
  }

  upgrade(x: number, y: number, name: string): boolean {
    const tower = this.#towerAt(x, y);
    const next = tower?.upgrades.find((u) => u.name === name);
    if (!tower || !next || !this.#pay(next.cost)) return false;
    tower.name = name;
    tower.stats = { ...tower.stats, ...next.changes };
    tower.upgrades = next.upgrades ?? [];
    tower.spent += next.cost;
    return true;
  }

  sell(x: number, y: number): boolean {
    const tower = this.#towerAt(x, y);
    if (!tower || this.state !== 'playing') return false;
    this.towers.splice(this.towers.indexOf(tower), 1);
    this.money += Math.floor((tower.spent * RULES.sellPercent) / 100);
    return true;
  }

  clear(x: number, y: number): boolean {
    const place = this.field.places.get(key(x, y));
    if (!place?.blocked || !this.#pay(RULES.clearCost)) return false;
    place.blocked = false;
    return true;
  }

  callWave(): boolean {
    if (this.running || this.state !== 'playing') return false;
    this.money += Math.floor(this.wait / STEPS) * RULES.earlyMoney;
    this.wait = 0;
    return true;
  }

  /** `x` and `y` are the square, for an ability that needs a spot. */
  use(name: AbilityName, x = 0, y = 0): boolean {
    if (this.recharge[name] > 0 || this.state !== 'playing') return false;
    const { ready, radius, damage, leaves, faster }: Ability = ABILITIES[name];
    this.recharge[name] = steps(ready);
    if (faster) this.#faster = { times: faster.times, left: steps(faster.for) };
    const spot = middle(x, y);
    const hit = this.foes.filter((foe) => radius === undefined || near(foe.at, spot, radius));
    for (const foe of hit) this.#hit(foe, damage, leaves && { effect: leaves });
    return true;
  }

  #pay(cost: number): boolean {
    if (this.state !== 'playing' || this.money < cost) return false;
    this.money -= cost;
    return true;
  }

  #towerAt(x: number, y: number): Built | undefined {
    return this.towers.find((t) => t.x === x && t.y === y);
  }

  // What happens in one step.

  step(): void {
    if (this.state !== 'playing') return;
    for (const name of Object.keys(this.recharge) as AbilityName[]) {
      this.recharge[name] = Math.max(0, this.recharge[name] - 1);
    }
    this.#startWave();
    this.#enter();
    this.#wearEffects();
    this.#healAndCall();
    this.#move();
    if (this.state !== 'playing') return;
    this.#fire();
    this.#endWave();
  }

  #startWave(): void {
    if (this.running) return;
    this.wait = Math.max(0, this.wait - 1);
    if (this.wait > 0) return;
    this.running = true;
    this.waveAge = 0;
  }

  #enter(): void {
    if (!this.running) return;
    for (const { enemy, from, at } of this.#level.waves[this.wave]!.groups) {
      if (at.some((second) => steps(second) === this.waveAge)) this.#add(enemy, from);
    }
    this.waveAge++;
  }

  #add(name: EnemyName, from: string): void {
    const kind = ENEMIES[name];
    const { walk, fly } = this.field.ways.get(from)!;
    this.#spawn(name, kind.flies ? fly : walk, 0);
  }

  #spawn(name: EnemyName, way: Way, gone: number): void {
    const kind = ENEMIES[name];
    const full = kind.health * this.#difficulty.health;
    this.foes.push({ id: this.#nextId++, kind, way, gone, at: along(way, gone), health: full, full, age: 0, effects: [] });
  }

  #wearEffects(): void {
    for (const foe of [...this.foes]) {
      for (const landed of foe.effects) {
        const { burns } = EFFECTS[landed.effect];
        landed.age++;
        landed.left--;
        if (burns && landed.age % STEPS === 0) this.#hurt(foe, burns.amount * landed.layers, burns.kind);
        if (foe.health <= 0) break;
      }
    }
  }

  #healAndCall(): void {
    for (const foe of [...this.foes]) {
      foe.age++;
      const { heals, calls } = foe.kind;
      if (heals && foe.age % steps(heals.every) === 0) {
        for (const other of this.foes) {
          if (other === foe || !near(other.at, foe.at, heals.radius)) continue;
          other.health = Math.min(other.full, other.health + heals.health * 100);
        }
      }
      if (calls && foe.age % steps(calls.every) === 0) {
        for (let i = 0; i < calls.count; i++) this.#spawn(calls.enemy, foe.way, foe.gone);
      }
    }
  }

  #move(): void {
    for (const foe of [...this.foes]) {
      foe.gone += Math.round(foe.kind.speed * 10) * (100 - this.#slowed(foe));
      foe.at = along(foe.way, Math.min(foe.gone, foe.way.length));
      foe.effects = foe.effects.filter((landed) => landed.left > 0);
      if (foe.gone < foe.way.length) continue;
      this.#remove(foe);
      this.lives = Math.max(0, this.lives - (foe.kind.lives ?? 1));
      if (this.lives > 0) continue;
      this.state = 'lost';
      return;
    }
  }

  /** By how many percent: the strongest counts, they do not add up. */
  #slowed(foe: Foe): number {
    if (foe.kind.steady) return 0;
    const slows = foe.effects.map(({ effect, layers }) => {
      const { stops, slows = 0 } = EFFECTS[effect];
      return stops ? 100 : slows * layers;
    });
    return Math.min(100, Math.max(0, ...slows));
  }

  #fire(): void {
    const speed = this.#faster.left > 0 ? this.#faster.times : 1;
    this.#faster.left--;
    for (const tower of this.towers) {
      tower.wait = Math.max(0, tower.wait - speed);
      if (tower.wait > 0) continue;
      const targets = this.#targets(tower);
      if (targets.length === 0) continue;
      tower.wait = steps(tower.stats.every);
      const { damage, leaves, ignoresArmour } = tower.stats;
      for (const foe of targets) this.#hit(foe, damage, leaves, ignoresArmour);
    }
  }

  /** Everyone a shot hits. They are chosen before anyone is hurt. */
  #targets({ at, stats: { reach, hits, aim, onlyGround } }: Built): Foe[] {
    const can = this.foes.filter((foe) => !(onlyGround && foe.kind.flies));
    const seen = can.filter((foe) => this.#seen(foe));
    const inReach = seen.filter((foe) => near(foe.at, at, reach));
    if (inReach.length === 0) return [];
    if (hits.shape === 'reach') return can.filter((foe) => near(foe.at, at, reach));

    const target = this.#aim(inReach, aim, at);
    switch (hits.shape) {
      case 'one':
        return [target];
      case 'around':
        return can.filter((foe) => near(foe.at, target.at, hits.radius));
      case 'line': {
        const [dx, dy] = [target.at.x - at.x, target.at.y - at.y];
        const length = distance(target.at, at);
        return can.filter((foe) => {
          const [x, y] = [foe.at.x - at.x, foe.at.y - at.y];
          const beside = Math.abs(x * dy - y * dx);
          return near(foe.at, at, reach) && x * dx + y * dy >= 0 && beside <= (SQUARE / 2) * length;
        });
      }
      case 'chain': {
        const chain = [target];
        while (chain.length < hits.count) {
          const last = chain.at(-1)!;
          const [next] = seen
            .filter((foe) => !chain.includes(foe) && near(foe.at, last.at, hits.jump))
            .sort((a, b) => apart(a.at, last.at) - apart(b.at, last.at));
          if (!next) break;
          chain.push(next);
        }
        return chain;
      }
    }
  }

  #seen(foe: Foe): boolean {
    const { hidesUntil } = foe.kind;
    return !hidesUntil || this.towers.some((t) => hidesUntil.includes(t.kind) && near(foe.at, t.at, t.stats.reach));
  }

  /** Whoever came in earlier wins a tie: sorting keeps their order. */
  #aim(foes: Foe[], aim: TowerStats['aim'], from: Point): Foe {
    if (aim === 'random') return foes[this.#roll(foes.length)]!;
    const left = (foe: Foe) => foe.way.length - foe.gone;
    const by = {
      first: left,
      last: (foe: Foe) => -left(foe),
      strongest: (foe: Foe) => -foe.health,
      nearest: (foe: Foe) => apart(foe.at, from),
    }[aim];
    return foes.toSorted((a, b) => by(a) - by(b))[0]!;
  }

  #hit(foe: Foe, damage?: Damage, leaves?: TowerStats['leaves'], ignoresArmour = false): void {
    if (damage) {
      const armour = ignoresArmour ? 0 : (foe.kind.armour ?? 0);
      this.#hurt(foe, Math.max(1, damage.amount - armour), damage.kind);
    }
    if (!leaves || foe.health <= 0) return;
    const { effect, chance } = leaves;
    if (chance && this.#roll(chance.of) >= chance.hits) return;
    const { lasts, layers } = EFFECTS[effect];
    const landed = foe.effects.find((l) => l.effect === effect);
    if (landed) {
      landed.left = steps(lasts);
      landed.layers = Math.min(layers, landed.layers + 1);
    } else {
      foe.effects.push({ effect, layers: 1, left: steps(lasts), age: 0 });
    }
  }

  #hurt(foe: Foe, amount: number, kind: Damage['kind']): void {
    foe.health -= amount * (100 + (foe.kind.against?.[kind] ?? 0));
    if (foe.health > 0) return;
    this.#remove(foe);
    this.money += Math.floor((foe.kind.pays * this.#difficulty.pay) / 100);
    const { splits } = foe.kind;
    for (let i = 0; i < (splits?.count ?? 0); i++) this.#spawn(splits!.into, foe.way, foe.gone);
  }

  #remove(foe: Foe): void {
    this.foes.splice(this.foes.indexOf(foe), 1);
  }

  #endWave(): void {
    const { waves } = this.#level;
    if (!this.running || this.foes.length > 0 || this.waveAge < steps(waves[this.wave]!.lasts)) return;
    this.running = false;
    this.money += Math.min(RULES.interest.most, Math.floor((this.money * RULES.interest.percent) / 100));
    this.money += RULES.waveMoney;
    this.wave++;
    if (this.wave < waves.length) {
      this.wait = steps(RULES.betweenWaves);
      return;
    }
    this.state = 'won';
    const kept = (this.lives * 100) / this.#difficulty.lives;
    this.stars = Math.max(...STARS.filter((s) => kept >= s.lives).map((s) => s.stars));
  }

  /** The next random number, below `n`. */
  #roll(n: number): number {
    this.random = (this.random * 48_271) % 2_147_483_647;
    return this.random % n;
  }
}

const apart = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
