import { statuses, type StatusName } from '../words.ts';
import type { Chance, Odds } from './chance.ts';
import { type Copy, costOf, has, nameOf } from './content.ts';
import { at, changed, type Changing, type Context, type Effect, type Rule, type Rules, type Thing, type When } from './rules.ts';

export interface Fighter {
  name: string;
  health: number;
  full: number;
  guard: number;
  statuses: Map<StatusName, number>;
}

export interface Move<M extends string = string> {
  does: Effect[];
  next: M | Odds<M>;
}

export interface Enemy<M extends string = string> {
  name: string;
  health: readonly [number, number];
  first: M | Odds<M>;
  /** What it does next once it has less than this part of its health, in percent. */
  below?: { percent: number; move: M };
  moves: Record<M, Move<M>>;
}

export const enemy = <M extends string>(it: Enemy<M>): Enemy => it as unknown as Enemy;

export interface Foe extends Fighter {
  enemy: Enemy;
  /** The move everyone can see it plans. */
  plan: string;
  changedPlan: boolean;
}

export interface Option {
  label: string;
}
export interface Question {
  ask: 'play' | 'road' | 'choice' | 'card' | 'keep a card' | 'shop';
  options: Option[];
  /** What the player reads above the options. */
  says?: string;
}
/** Something that asks the player questions; each answer is the number of an option. */
export type Asking<T> = Generator<Question, T, number>;

export interface Play extends Option {
  copy?: Copy;
  target?: Foe;
}

/** What a fight takes from the run, and leaves behind in it. */
export interface Hero {
  player: Fighter;
  coins: number;
  deck: Copy[];
  keepsakes: Rules[];
  level: Rules;
}

const HAND = 10;
const ENEMIES = 4;

export class Fight {
  readonly chance: Chance;
  readonly player: Fighter;
  readonly foes: Foe[] = [];
  readonly hand: Copy[] = [];
  readonly discardPile: Copy[] = [];
  /** The next card to draw is the last one. */
  readonly drawPile: Copy[];
  readonly habits: Copy[] = [];
  energy = 0;
  readonly #hero: Hero;
  readonly #cards: (name: string) => Copy['card'];
  readonly #played = new Map<string, number>();
  readonly #wentBelow = new Set<Foe>();

  constructor(hero: Hero, enemies: Enemy[], chance: Chance, cards: (name: string) => Copy['card']) {
    this.#hero = hero;
    this.#cards = cards;
    this.chance = chance;
    this.player = hero.player;
    this.player.guard = 0;
    this.player.statuses.clear();
    const pile = [...hero.deck];
    chance.shuffle(pile);
    this.drawPile = [...pile.filter((copy) => !has(copy, 'Ready')), ...pile.filter((copy) => has(copy, 'Ready'))];
    for (const it of enemies) this.call(1, it);
  }

  get alive(): Foe[] {
    return this.foes.filter((foe) => foe.health > 0);
  }

  get attackPlanned(): boolean {
    return this.alive.some((foe) => foe.enemy.moves[foe.plan]!.does.some((effect) => effect.attacks));
  }

  /** Whether the player won. */
  *run(): Asking<boolean> {
    this.#happens(this.player, 'start of fight');
    while (!this.#over) {
      this.energy += this.#changed('energy gained', 3);
      this.draw(this.#changed('cards drawn', 5));
      this.#happens(this.player, 'start of turn');
      this.#played.clear();
      while (!this.#over) {
        const plays = this.plays();
        const play = plays[yield { ask: 'play', options: plays }]!;
        if (!play.copy) break;
        this.#play(play.copy, play.target);
      }
      if (this.#over) break;
      this.#endOfTurn();
      this.energy = 0;
      for (const foe of this.foes) foe.guard = 0;
      for (const foe of this.alive) if (!this.#over) this.#takeTurn(foe);
      if (!this.#changes('guard kept', this.player).length) this.player.guard = 0;
    }
    if (this.player.health > 0) this.#happens(this.player, 'end of fight');
    this.player.statuses.clear();
    this.player.guard = 0;
    return this.player.health > 0;
  }

  plays(): Play[] {
    const plays = this.hand.flatMap((copy): Play[] => {
      const cost = costOf(copy);
      if (cost === null || cost > this.energy) return [];
      const aimed = copy.card.rules.some((rule) => rule.when === 'played' && rule.aimed);
      if (!aimed) return [{ label: nameOf(copy), copy }];
      return this.alive.map((target) => ({ label: `${nameOf(copy)} on ${target.name} ${this.foes.indexOf(target) + 1}`, copy, target }));
    });
    return [...plays, { label: 'End your turn' }];
  }

  // ---- What effects do ----

  canGoOn(self: Fighter): boolean {
    return this.player.health > 0 && self.health > 0;
  }

  count(whose: Fighter, thing: Thing): number {
    if (thing === 'health' || thing === 'guard') return whose[thing];
    if (thing === 'energy') return this.energy;
    if (thing === 'coins') return this.#hero.coins;
    return whose.statuses.get(thing) ?? 0;
  }

  change(whose: Fighter, thing: Thing, by: number): void {
    const n = Math.max(0, this.count(whose, thing) + by);
    if (thing === 'guard') whose.guard = n;
    else if (thing === 'energy') this.energy = n;
    else if (thing === 'coins') this.#hero.coins = n;
    else if (thing === 'health') this.#setHealth(whose, Math.min(n, whose.full));
    else if (n > 0) whose.statuses.set(thing, n);
    else whose.statuses.delete(thing);
  }

  cleanse(whose: Fighter): void {
    for (const status of [...whose.statuses.keys()]) if (!statuses[status].good) whose.statuses.delete(status);
  }

  hit(attacker: Fighter, target: Fighter, amount: number): void {
    const damage = changed(amount, [
      ...this.#changes('damage dealt', attacker),
      ...(attacker === this.player ? [] : this.#changes('damage by enemies', this.player)),
      ...this.#changes('damage taken', target),
    ]);
    const guarded = Math.min(target.guard, damage);
    target.guard -= guarded;
    this.change(target, 'health', guarded - damage);
    if (target.health > 0) this.#happens(target, 'hit', attacker);
  }

  draw(n: number): void {
    for (let i = 0; i < n && this.hand.length < HAND; i++) {
      if (!this.drawPile.length) {
        this.drawPile.push(...this.discardPile.splice(0));
        this.chance.shuffle(this.drawPile);
      }
      const copy = this.drawPile.pop();
      if (!copy) return;
      this.hand.push(copy);
    }
  }

  add(n: number, name: string, to: 'hand' | 'discard pile' | 'draw pile'): void {
    for (let i = 0; i < n; i++) {
      const copy = { card: this.#cards(name), upgraded: false };
      if (to === 'draw pile') this.drawPile.splice(this.chance.below(this.drawPile.length + 1), 0, copy);
      else if (to === 'hand' && this.hand.length < HAND) this.hand.push(copy);
      else this.discardPile.push(copy);
    }
  }

  call(n: number, enemy: Enemy): void {
    for (let i = 0; i < n && this.alive.length < ENEMIES; i++) {
      const health = changed(this.chance.between(enemy.health), this.#changes('health of enemies', this.player));
      const plan = this.#pick(enemy.first);
      this.foes.push({ name: enemy.name, enemy, health, full: health, guard: 0, statuses: new Map(), plan, changedPlan: false });
    }
  }

  // ---- The turn ----

  get #over(): boolean {
    return this.player.health === 0 || this.alive.length === 0;
  }

  #play(copy: Copy, target?: Foe): void {
    const { card, upgraded } = copy;
    this.energy -= costOf(copy)!;
    this.hand.splice(this.hand.indexOf(copy), 1);
    this.#run(card.rules.filter((rule) => rule.when === 'played'), { self: this.player, target, upgraded });
    for (const type of [card.type, 'card']) this.#played.set(type, (this.#played.get(type) ?? 0) + 1);
    this.#happens(this.player, { play: card.type, every: 1 });
    if (card.type === 'habit') this.habits.push(copy);
    else if (!has(copy, 'Once')) this.discardPile.push(copy);
  }

  #endOfTurn(): void {
    this.#happens(this.player, 'end of turn');
    for (const copy of this.hand.splice(0)) {
      this.#run(copy.card.rules.filter((rule) => rule.when === 'held'), { self: this.player, upgraded: copy.upgraded });
      if (!has(copy, 'Fleeting')) this.discardPile.push(copy);
    }
  }

  #takeTurn(foe: Foe): void {
    this.#happens(foe, 'start of turn');
    if (!this.canGoOn(foe)) return;
    foe.changedPlan = false;
    const move = foe.enemy.moves[foe.plan]!;
    for (const effect of move.does) if (this.canGoOn(foe)) effect.run({ fight: this, self: foe, target: this.player, upgraded: false });
    if (!this.canGoOn(foe)) return;
    if (!foe.changedPlan) foe.plan = this.#pick(move.next);
    this.#happens(foe, 'end of turn');
  }

  #pick(next: string | Odds<string>): string {
    return typeof next === 'string' ? next : this.chance.weighted(next);
  }

  #setHealth(whose: Fighter, health: number): void {
    const was = whose.health;
    whose.health = health;
    if (whose === this.player) return;
    const foe = whose as Foe;
    const { below } = foe.enemy;
    if (health === 0 && was > 0) this.#happens(this.player, 'enemy defeated');
    else if (below && !this.#wentBelow.has(foe) && health * 100 < foe.full * below.percent) {
      this.#wentBelow.add(foe);
      foe.plan = below.move;
      foe.changedPlan = true;
    }
  }

  // ---- Rules that wait, and changes ----

  /** Everything with rules that `whose` has now: statuses, then habits, then keepsakes. */
  #sources(whose: Fighter): { rules: Rules; upgraded: boolean; count: number }[] {
    const own = [...whose.statuses].map(([name, count]) => ({ rules: statuses[name], upgraded: false, count }));
    if (whose !== this.player) return own;
    return [
      ...own,
      ...this.habits.map(({ card, upgraded }) => ({ rules: card, upgraded, count: 1 })),
      ...this.#hero.keepsakes.map((rules) => ({ rules, upgraded: false, count: 1 })),
    ];
  }

  #happens(self: Fighter, what: When, attacker?: Fighter): void {
    const fits = ({ when }: Rule): boolean => {
      if (typeof when === 'string' || typeof what === 'string') return when === what;
      return (when.play === 'card' || when.play === what.play) && this.#played.get(when.play)! % when.every === 0;
    };
    for (const { rules, upgraded } of this.#sources(self)) this.#run(rules.rules.filter(fits), { self, attacker, upgraded });
  }

  #run(rules: Rule[], context: Omit<Context, 'fight'>): void {
    for (const rule of rules) {
      if (rule.upgradedOnly && !context.upgraded) continue;
      if (this.canGoOn(context.self)) rule.run({ fight: this, ...context });
    }
  }

  #changes(what: Changing, whose: Fighter): { points?: number; percent?: number }[] {
    const sources = [...this.#sources(whose), ...(whose === this.player ? [{ rules: this.#hero.level, upgraded: false, count: 1 }] : [])];
    return sources.flatMap(({ rules, upgraded, count }) =>
      rules.changes
        .filter((change) => change.what === what)
        .map(({ points, percent }) => ({ points: points === undefined ? undefined : at(points, upgraded) * count, percent })),
    );
  }

  #changed(what: Changing, n: number): number {
    return changed(n, this.#changes(what, this.player));
  }
}
