import { byCustomer } from './codes.ts';
import { sendEmail } from './companies.ts';
import { findAddress } from './customers.ts';
import { DAY, follow, type Service } from './engine/promises.ts';
import { ticketsReady } from './news.ts';

export const mail: Service = {
  name: 'Mail',
  place: byCustomer,
  survives: 'a data centre',
  offers: [],
  follows: [
    follow(
      ticketsReady,
      async (ctx, { order, customer }) => {
        const { name, email } = await ctx.ask(findAddress, { customer });
        await ctx.ask(sendEmail, { order, name, email });
        await ctx.change((tx) => tx.put('sent emails', order, { customer }));
      },
      { needs: { 'find address': { keepTryingMs: DAY }, 'send an email': { keepTryingMs: DAY } }, staysInRegion: true },
    ),
  ],
};
