import { byShow } from './codes.ts';
import { companies } from './companies.ts';
import { customers } from './customers.ts';
import { type Backend, MINUTE } from './engine/promises.ts';
import { mail } from './mail.ts';
import { orders } from './orders.ts';
import { payments } from './payments.ts';
import { seats } from './seats.ts';
import { shows } from './shows.ts';
import { suggestions } from './suggestions.ts';
import { tickets } from './tickets.ts';

/** Sells concert tickets in Europe and America. */
export const encore: Backend = {
  services: [shows, seats, orders, payments, tickets, customers, mail, suggestions],
  companies,
  line: {
    offer: 'hold seats',
    key: byShow,
    turns: 5_000,
    turnMs: 10 * MINUTE,
    until: 'buy tickets',
    say: (place) => `You are in line. Your place is ${place}.`,
  },
  // Everything else never stops.
  overload: {
    stop: [['list every show', 'find shows'], ['change my details', 'add a show'], ['open show page']],
    say: 'We are very busy. Try again in a minute.',
  },
  versions: { startPercent: 1, doubleEveryMs: 10 * MINUTE, backAfterMs: 2 * MINUTE },
};
