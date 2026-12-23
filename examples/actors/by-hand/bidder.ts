import type { Outside } from './outside.ts';
import { Actor } from './runtime.ts';

interface BidderState {
  limit: number;
  pledges: Record<string, number>;
}

/** One person who bids. Money set aside for one lot cannot be bid on another. */
export class Bidder extends Actor<BidderState, Outside> {
  static readonly kind = 'bidder';
  static readonly reliable = ['register', 'outbid', 'release'];

  private timesOutbid = 0;

  protected initial(): BidderState {
    return { limit: 0, pledges: {} };
  }

  register({ limit }: { limit: number }): void {
    this.state.limit = limit;
  }

  setMoneyAside({ lot, amount }: { lot: string; amount: number }): 'set aside' | 'refused' {
    const { limit, pledges } = this.state;
    if (amount > this.env.rules.moneyLeft(limit, pledges, lot)) return 'refused';
    pledges[lot] = amount;
    return 'set aside';
  }

  outbid({ lot }: { lot: string }): void {
    delete this.state.pledges[lot];
    if (this.timesOutbid === 0) this.alarm('notify', Date.now() + 10_000, { saved: false });
    this.timesOutbid++;
  }

  release({ lot }: { lot: string }): void {
    delete this.state.pledges[lot];
  }

  notify(): void {
    const { timesOutbid } = this;
    this.tell(() => this.env.phone.outbidNotice(this.key, timesOutbid));
    this.timesOutbid = 0;
  }
}
