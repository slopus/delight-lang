import { byCustomer } from './codes.ts';
import { MINUTE, offer, SECOND, type Service } from './engine/promises.ts';

interface Customer {
  name: string;
  email: string;
}

const changeMyDetails = offer<Customer, {}>(
  'change my details',
  { for: { people: 'customers' }, staysInRegion: true, withinMs: 2 * SECOND, percent: 99.9 },
  (ctx, { name, email }) =>
    ctx.change((tx) => {
      tx.put('customers', ctx.person!.id, { name, email } satisfies Customer);
      return {};
    }),
);

export const findAddress = offer<{ customer: string }, Customer>(
  'find address',
  { for: { services: ['Mail'] }, staysInRegion: true, oldMs: MINUTE, withinMs: SECOND, percent: 99.9 },
  (ctx, { customer }) => ctx.read((rows) => rows.get<Customer>('customers', customer)!),
);

export const customers: Service = {
  name: 'Customers',
  place: byCustomer,
  survives: 'a data centre',
  offers: [changeMyDetails, findAddress],
  follows: [],
};
