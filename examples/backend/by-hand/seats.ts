import { byShow } from './codes.ts';
import { follow, MINUTE, offer, SECOND, type Service } from './engine/promises.ts';
import { Refusal, type Rows } from './engine/world.ts';
import { showAdded } from './news.ts';

interface Plan {
  seats: string[];
  price: number;
}

interface Basket {
  show: string;
  customer: string;
  seats: string[];
  sold: boolean;
}

const planOf = (rows: Rows, show: string) => rows.get<Plan>('seating plans', show) ?? { seats: [], price: 0 };

function basketOf(rows: Rows, basket: string): Basket {
  const found = rows.get<Basket>('baskets', basket);
  if (!found) throw new Refusal('Your time is up. Pick your seats again.');
  return found;
}

const own = (rows: Rows, { basket }: { basket?: string }, person: string) =>
  (rows.get<Basket>('baskets', basket!)?.customer ?? person) === person;

export const listFreeSeats = offer<{ show: string }, { freeSeats: string[]; price: number }>(
  'list free seats',
  { for: { everyone: true, services: ['Shows'] }, oldMs: 2 * SECOND, withinMs: SECOND / 2, percent: 99.9 },
  (ctx, { show }) =>
    ctx.read((rows) => {
      const { seats, price } = planOf(rows, show);
      const taken = new Set([...rows.all<Basket>('baskets')].flatMap(([, b]) => b.seats));
      return { freeSeats: seats.filter((s) => !taken.has(s)), price };
    }),
);

const holdSeats = offer<{ show: string; basket: string; seats: string[] }, {}>(
  'hold seats',
  {
    for: { people: 'customers' },
    once: 'basket',
    withinMs: 2 * SECOND,
    percent: 99.95,
    rate: { atMost: 10, perMs: MINUTE },
    after: {
      ms: 8 * MINUTE,
      offer: 'let seats go',
      unless: (rows, { basket }) => rows.get<Basket>('baskets', basket)?.sold ?? false,
    },
  },
  (ctx, { show, basket, seats }) =>
    ctx.change((tx) => {
      const known = new Set(planOf(tx, show).seats);
      if (!seats.every((s) => known.has(s))) throw new Refusal('There is no such seat.');
      tx.put('baskets', basket, { show, customer: ctx.person!.id, seats, sold: false } satisfies Basket);
      return {};
    }),
);

const letSeatsGo = offer<{ basket: string }, {}>(
  'let seats go',
  { for: { people: 'customers' }, own, withinMs: SECOND, percent: 99.95 },
  (ctx, { basket }) =>
    ctx.change((tx) => {
      if (tx.get<Basket>('baskets', basket)?.sold) throw new Refusal('You have bought these seats.');
      tx.delete('baskets', basket);
      return {};
    }),
);

export const seeBasket = offer<{ basket: string }, { show: string; seats: string[]; totalPrice: number }>(
  'see basket',
  { for: { people: 'customers', services: ['Orders'] }, own, oldMs: 0, withinMs: SECOND, percent: 99.95 },
  (ctx, { basket }) =>
    ctx.read((rows) => {
      const { show, seats } = basketOf(rows, basket);
      return { show, seats, totalPrice: seats.length * planOf(rows, show).price };
    }),
);

export const sellSeats = offer<{ basket: string }, {}>(
  'sell seats',
  { for: { services: ['Orders'] }, once: 'basket', withinMs: SECOND, percent: 99.95, undoneBy: 'return seats to basket' },
  (ctx, { basket }) =>
    ctx.change((tx) => {
      tx.put('baskets', basket, { ...basketOf(tx, basket), sold: true });
      return {};
    }),
);

const returnSeatsToBasket = offer<{ basket: string }, {}>(
  'return seats to basket',
  { for: { services: ['Orders'] }, withinMs: SECOND, percent: 99.95 },
  (ctx, { basket }) =>
    ctx.change((tx) => {
      const found = tx.get<Basket>('baskets', basket);
      if (found) tx.put('baskets', basket, { ...found, sold: false });
      return {};
    }),
);

export const seats: Service = {
  name: 'Seats',
  place: byShow,
  survives: 'a region',
  check(rows) {
    const taken = new Set<string>();
    const had = new Map<string, number>();
    for (const [, { customer, seats }] of rows.all<Basket>('baskets')) {
      for (const seat of seats) {
        if (taken.has(seat)) throw new Refusal('Someone was faster. Pick other seats.');
        taken.add(seat);
      }
      had.set(customer, (had.get(customer) ?? 0) + seats.length);
      if (had.get(customer)! > 6) throw new Refusal('You can have 6 seats for a show.');
    }
  },
  offers: [listFreeSeats, holdSeats, letSeatsGo, seeBasket, sellSeats, returnSeatsToBasket],
  follows: [
    follow(showAdded, (ctx, { show, seats, price }) =>
      ctx.change((tx) => tx.put('seating plans', show, { seats, price } satisfies Plan)),
    ),
  ],
};
