import { Chance, type Odds } from './chance.ts';
import { type Card, canUpgrade, type Copy, type Keepsake, nameOf, type Rarity } from './content.ts';
import { type Asking, type Enemy, Fight, type Fighter, type Question } from './fight.ts';
import { type Change, changed, type Changing } from './rules.ts';

export interface HeroSheet {
  name: string;
  says: string;
  health: number;
  coins: number;
  carries: Keepsake;
  deck: [number, Card][];
}

export interface Level {
  name: string;
  addsTo?: Level;
  changes: Change[];
  adds: Card[];
}

export type FightKind = 'easy fight' | 'fight' | 'hard fight' | 'last fight';
export type Place = FightKind | 'event' | 'rest' | 'shop';

type Step = (run: Run) => Asking<void>;
export interface Choice {
  words: string;
  costs?: number;
  gives: Step[];
}
export interface Event {
  name: string;
  says: string;
  choices: Choice[];
}

export interface Game {
  cards: Card[];
  keepsakes: Keepsake[];
  road: Place[][];
  fights: Record<FightKind, Enemy[][]>;
  rewards: Record<Exclude<FightKind, 'last fight'>, Step[]>;
  odds: Odds<Rarity>;
  rest: Choice[];
  shop: { cards: { count: number; rarity: Rarity; price: [number, number] }[]; keepsakes: { count: number; price: [number, number] }; removal: number };
  events: Event[];
}

const labels = (options: string[]) => options.map((label) => ({ label }));

/** One journey. It asks a question whenever the player has something to decide. */
export class Run {
  readonly player: Fighter;
  readonly deck: Copy[];
  readonly keepsakes: Keepsake[];
  readonly level: { rules: []; changes: Change[] };
  readonly chance: Chance;
  coins: number;
  stop = 0;
  fight: Fight | null = null;
  readonly #game: Game;
  readonly #cards: Map<string, Card>;
  #events: Event[] = [];
  #resting = false;

  constructor(game: Game, hero: HeroSheet, level: Level, seed: number) {
    const levels: Level[] = [];
    for (let l: Level | undefined = level; l; l = l.addsTo) levels.unshift(l);
    this.#game = game;
    this.#cards = new Map(game.cards.map((card) => [card.name, card]));
    this.chance = new Chance(seed);
    this.player = { name: hero.name, health: hero.health, full: hero.health, guard: 0, statuses: new Map() };
    this.coins = hero.coins;
    this.keepsakes = [hero.carries];
    this.level = { rules: [], changes: levels.flatMap((l) => l.changes) };
    this.deck = hero.deck.flatMap(([n, card]) => Array.from({ length: n }, () => ({ card, upgraded: false })));
    this.deck.push(...levels.flatMap((l) => l.adds).map((card) => ({ card, upgraded: false })));
  }

  /** Whether the player reached the end of the road. */
  *play(): Asking<boolean> {
    for (const places of this.#game.road) {
      const place = places.length === 1 ? places[0]! : places[yield { ask: 'road', options: labels(places) }]!;
      yield* this.#visit(place);
      if (this.player.health === 0) return false;
      this.stop++;
    }
    return true;
  }

  *#visit(place: Place): Asking<void> {
    if (place === 'event') {
      if (!this.#events.length) this.#events = [...this.#game.events];
      const [event] = this.#events.splice(this.chance.below(this.#events.length), 1);
      yield* this.#choose(event!.choices, event!.says);
    } else if (place === 'rest') {
      this.#resting = true;
      yield* this.#choose(this.#game.rest);
      this.#resting = false;
    } else if (place === 'shop') {
      yield* this.#shop();
    } else {
      const won = yield* this.fightAgainst(this.chance.pick(this.#game.fights[place]));
      if (won && place !== 'last fight') yield* this.#all(this.#game.rewards[place]);
    }
  }

  *#choose(all: Choice[], says?: string): Asking<void> {
    const choices = all.filter((choice) => (choice.costs ?? 0) <= this.coins);
    const choice = choices[yield { ask: 'choice', options: labels(choices.map((c) => c.words)), says }]!;
    this.coins -= choice.costs ?? 0;
    yield* this.#all(choice.gives);
  }

  *#all(steps: Step[]): Asking<void> {
    for (const step of steps) if (this.player.health > 0) yield* step(this);
  }

  // ---- What rewards and events do ----

  *fightAgainst(enemies: Enemy[]): Asking<boolean> {
    this.fight = new Fight(this, enemies, this.chance, (name) => this.#cards.get(name)!);
    const won = yield* this.fight.run();
    this.fight = null;
    return won;
  }

  heal(n: number, percent = false): void {
    const changes = this.#resting ? this.#changes('healing at rests') : [];
    const healed = percent ? changed(this.player.full, [{ percent: n - 100 }, ...changes]) : changed(n, changes);
    this.player.health = Math.min(this.player.full, this.player.health + healed);
  }

  *pickCards(n: number, fits: (copy: Copy) => boolean, act: (copy: Copy) => void): Asking<void> {
    for (let i = 0; i < n; i++) {
      const copies = this.deck.filter(fits);
      if (!copies.length) return;
      act(copies[yield { ask: 'card', options: labels(copies.map(nameOf)) }]!);
    }
  }

  upgradeCards(n: number): Asking<void> {
    return this.pickCards(n, canUpgrade, (copy) => (copy.upgraded = true));
  }

  removeCards(n: number): Asking<void> {
    return this.pickCards(n, () => true, (copy) => this.deck.splice(this.deck.indexOf(copy), 1));
  }

  *offerCards(n: number): Asking<void> {
    const offered: Card[] = [];
    for (let i = 0; i < changed(n, this.#changes('cards offered')); i++) {
      const rarity = this.chance.weighted(this.#game.odds);
      const left = this.#game.cards.filter((card) => card.rarity === rarity && !offered.includes(card));
      if (left.length) offered.push(this.chance.pick(left));
    }
    const card = offered[yield { ask: 'keep a card', options: labels([...offered.map((c) => c.name), 'None']) }];
    if (card) this.deck.push({ card, upgraded: false });
  }

  findKeepsake(): void {
    const left = this.#unowned();
    if (left.length) this.keepsakes.push(this.chance.pick(left));
  }

  // ---- The shop ----

  *#shop(): Asking<void> {
    const { shop, cards } = this.#game;
    const goods: { name: string; price: number; buy: Step }[] = [];
    const stock = <T extends { name: string }>(count: number, from: T[], price: [number, number], buy: (item: T) => Step) => {
      const left = [...from];
      for (let i = 0; i < count && left.length; i++) {
        const [item] = left.splice(this.chance.below(left.length), 1);
        goods.push({ name: item!.name, price: this.chance.between(price), buy: buy(item!) });
      }
    };
    for (const { count, rarity, price } of shop.cards) {
      stock(count, cards.filter((card) => card.rarity === rarity), price, receiving);
    }
    stock(shop.keepsakes.count, this.#unowned(), shop.keepsakes.price, finding);
    goods.push({ name: 'Remove a card', price: shop.removal, buy: removing(1) });
    for (;;) {
      const priced = goods.map((good) => ({ good, price: changed(good.price, this.#changes('prices')) })).filter((g) => g.price <= this.coins);
      const options = labels([...priced.map(({ good, price }) => `${good.name} for ${price}`), 'Leave']);
      const bought = priced[yield { ask: 'shop', options }];
      if (!bought) return;
      this.coins -= bought.price;
      goods.splice(goods.indexOf(bought.good), 1);
      yield* bought.good.buy(this);
    }
  }

  #unowned(): Keepsake[] {
    return this.#game.keepsakes.filter((it) => it.rarity === 'normal' && !this.keepsakes.includes(it));
  }

  #changes(what: Changing): { points?: number; percent?: number }[] {
    return [...this.keepsakes, this.level]
      .flatMap((it) => it.changes)
      .filter((change) => change.what === what)
      .map(({ points, percent }) => ({ points: points as number | undefined, percent }));
  }
}

/** Plays a run to its end with `answer` making every decision. */
export function playOut(run: Run, answer: (question: Question, run: Run) => number): boolean {
  const asking = run.play();
  let step = asking.next();
  while (!step.done) step = asking.next(answer(step.value, run));
  return step.value;
}

// ---- Steps ----

export const healing = (n: number): Step => function* (run) { run.heal(n); };
export const healingPercent = (n: number): Step => function* (run) { run.heal(n, true); };
export const losingHealth = (n: number): Step => function* (run) { run.player.health = Math.max(0, run.player.health - n); };
export const coins = (n: number | [number, number]): Step => function* (run) { run.coins += typeof n === 'number' ? n : run.chance.between(n); };
export const upgrading = (n: number): Step => (run) => run.upgradeCards(n);
export const removing = (n: number): Step => (run) => run.removeCards(n);
export const offering = (n: number): Step => (run) => run.offerCards(n);
export const receiving = (card: Card): Step => function* (run) { run.deck.push({ card, upgraded: false }); };
export const randomKeepsake: Step = function* (run) { run.findKeepsake(); };
export const finding = (it: Keepsake): Step => function* (run) { run.keepsakes.push(it); };
export const fighting = (...enemies: Enemy[]): Step => function* (run) { yield* run.fightAgainst(enemies); };
export const nothing: Step = function* () {};
export const perhaps = (percent: number, then: Step[], otherwise: Step[]): Step =>
  function* (run) {
    for (const step of run.chance.below(100) < percent ? then : otherwise) yield* step(run);
  };
