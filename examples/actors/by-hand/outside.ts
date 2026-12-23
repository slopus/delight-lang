import type { Policy } from './runtime.ts';

export type Status = 'waiting' | 'open' | 'passed' | 'sold' | 'paid' | 'unpaid';

export interface LotNews {
  lot: string;
  status: Status;
  price: number;
  closingTime: number;
}

export interface LotResult {
  lot: string;
  status: Status;
  price: number;
}

export interface Totals {
  lotsStillOpen: number;
  totalPaid: number;
}

/** What the auction needs from outside. */
export interface Outside {
  website: { show(screen: string, news: LotNews): void };
  phone: {
    outbidNotice(bidder: string, timesOutbid: number): void;
    wonNotice(bidder: string, lot: string, price: number): void;
  };
  bank: {
    /** Takes the money once for each lot, however often it is asked. */
    takePayment(lot: string, bidder: string, totalDue: number): Promise<'taken' | 'declined'>;
  };
  staff: { helpNeeded(kind: string, key: string): void };
  rules: {
    /** The opening price, and after the first bid one step above the price. */
    lowestBid(openingPrice: number, price: number): number;
    /** The limit, less the pledges for all other lots. */
    moneyLeft(limit: number, pledges: Record<string, number>, lot: string): number;
    /** The price and the buyer's premium. */
    totalDue(price: number): number;
    totals(lots: { status: Status; price: number }[]): Totals;
  };
}

export const usual: Policy = {
  restarts: { times: 5, withinMs: 60_000 },
  mailbox: { max: 1000, full: 'refuse' },
  sleepAfterMs: 10 * 60_000,
};
