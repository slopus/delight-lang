import { Bidder } from './bidder.ts';
import { Invoice } from './invoice.ts';
import { Lot } from './lot.ts';
import { type Outside, usual } from './outside.ts';
import { type Store, System } from './runtime.ts';
import { Sale } from './sale.ts';
import { Screen } from './screen.ts';

export function startAuction(env: Outside, store: Store): System<Outside> {
  return new System({
    env,
    store,
    kinds: [Lot, Bidder, Invoice, Sale, Screen],
    usual,
    onGiveUp: (kind, key) => env.staff.helpNeeded(kind, key),
  });
}
