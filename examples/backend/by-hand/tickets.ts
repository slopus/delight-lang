import { byShow } from './codes.ts';
import { follow, MINUTE, offer, SECOND, type Service } from './engine/promises.ts';
import { Refusal } from './engine/world.ts';
import { orderPlaced, ticketsReady } from './news.ts';

interface Ticket {
  show: string;
  seat: string;
  customer: string;
  timeUsed: number | null;
}

const seeMyTickets = offer<{ show: string }, { tickets: { ticket: string; seat: string }[] }>(
  'see my tickets',
  { for: { people: 'customers' }, oldMs: MINUTE, neverOlderThanSeen: true, withinMs: SECOND, percent: 99.9 },
  async (ctx) => ({
    tickets: await ctx.read((rows) =>
      [...rows.all<Ticket>('tickets')]
        .filter(([, t]) => t.customer === ctx.person!.id)
        .map(([ticket, { seat }]) => ({ ticket, seat })),
    ),
  }),
);

const checkIn = offer<{ show: string; ticket: string; scan: string }, { seat: string }>(
  'check in',
  { for: { people: 'door staff' }, once: 'scan', withinMs: SECOND, percent: 99.99 },
  (ctx, { ticket }) =>
    ctx.change((tx) => {
      const found = tx.get<Ticket>('tickets', ticket);
      if (!found) throw new Refusal('This ticket is not for this show.');
      if (found.timeUsed !== null) throw new Refusal('This ticket was already used.');
      tx.put('tickets', ticket, { ...found, timeUsed: Date.now() });
      return { seat: found.seat };
    }),
);

export const tickets: Service = {
  name: 'Tickets',
  place: byShow,
  survives: 'a region',
  check(rows) {
    const seats = [...rows.all<Ticket>('tickets')].map(([, t]) => t.seat);
    if (new Set(seats).size < seats.length) throw new Refusal('Two tickets for one seat');
  },
  offers: [seeMyTickets, checkIn],
  follows: [
    follow(orderPlaced, (ctx, { order, show, seats, customer }) =>
      ctx.change((tx) => {
        for (const seat of seats) {
          tx.put('tickets', `${order}/${seat}`, { show, seat, customer, timeUsed: null } satisfies Ticket);
        }
        tx.announce(ticketsReady, order, { order, customer });
      }),
    ),
  ],
};
