import { randomUUID } from 'node:crypto';

import { byShow } from './codes.ts';
import { offer, SECOND, type Service } from './engine/promises.ts';
import { orderPlaced } from './news.ts';
import { takePayment } from './payments.ts';
import { seeBasket, sellSeats } from './seats.ts';

interface Order {
  order: string;
  show: string;
  customer: string;
  seats: string[];
}

const buyTickets = offer<{ basket: string; card: string }, { order: string }>(
  'buy tickets',
  {
    for: { people: 'customers' },
    own: (rows, { basket }, person) => (rows.get<Order>('orders', basket!)?.customer ?? person) === person,
    once: 'basket',
    withinMs: 20 * SECOND,
    percent: 99.5,
    needs: { 'see basket': { refuse: 'We cannot sell right now. Try again.' } },
    allOrNothing: { steps: ['take payment', 'sell seats'], refuse: 'Not sold. If you paid, you get it back.' },
  },
  async (ctx, { basket, card }) => {
    const { show, seats, totalPrice } = await ctx.ask(seeBasket, { basket });
    return ctx.allOrNothing(
      [
        [takePayment, { basket, totalPrice, card }],
        [sellSeats, { basket }],
      ],
      (tx) => {
        const order = randomUUID();
        const customer = ctx.person!.id;
        tx.put('orders', basket, { order, show, customer, seats } satisfies Order);
        tx.announce(orderPlaced, order, { order, show, seats, customer });
        return { order };
      },
    );
  },
);

export const orders: Service = {
  name: 'Orders',
  place: byShow,
  survives: 'a region',
  offers: [buyTickets],
  follows: [],
};
