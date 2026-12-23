import { byBasket } from './codes.ts';
import { chargeCard, refundCard } from './companies.ts';
import { DAY, offer, SECOND, type Service } from './engine/promises.ts';

export const takePayment = offer<{ basket: string; totalPrice: number; card: string }, { charge: string }>(
  'take payment',
  {
    for: { services: ['Orders'] },
    once: 'basket',
    withinMs: 10 * SECOND,
    percent: 99.9,
    needs: { 'charge a card': { refuse: 'Your bank does not answer. Try again.' } },
    undoneBy: 'give money back',
  },
  async (ctx, { basket, totalPrice, card }) => {
    const { charge } = await ctx.ask(chargeCard, { card, totalPrice, basket });
    return ctx.change((tx) => {
      tx.put('payments', basket, { totalPrice, charge });
      return { charge };
    });
  },
);

const giveMoneyBack = offer<{ basket: string }, {}>(
  'give money back',
  {
    for: { services: ['Orders'] },
    withinMs: SECOND,
    percent: 99.9,
    needs: { 'refund a card': { keepTryingMs: 7 * DAY } },
  },
  (ctx, { basket }) =>
    ctx.change((tx) => {
      tx.delete('payments', basket);
      tx.afterwards(refundCard, { basket });
      return {};
    }),
);

export const payments: Service = {
  name: 'Payments',
  place: byBasket,
  survives: 'a region',
  offers: [takePayment, giveMoneyBack],
  follows: [],
};
