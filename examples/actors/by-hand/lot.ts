import { Bidder } from './bidder.ts';
import { Invoice } from './invoice.ts';
import type { LotNews, Outside, Status } from './outside.ts';
import { Actor } from './runtime.ts';
import { Sale } from './sale.ts';
import { Screen } from './screen.ts';

const EXTENSION = 2 * 60_000;

interface LotState {
  sale: string;
  openingPrice: number;
  closingTime: number;
  status: Status;
  price: number;
  leadingBidder: string | null;
}

export type BidAnswer =
  | { answer: 'leading' | 'already leading' | 'over your limit' | 'not open' | 'try again' }
  | { answer: 'too low'; lowestBid: number };

/** One lot, from opening until the hammer falls. */
export class Lot extends Actor<LotState, Outside> {
  static readonly kind = 'lot';
  static readonly reliable = ['opening'];

  protected initial(): LotState {
    return { sale: '', openingPrice: 0, closingTime: 0, status: 'waiting', price: 0, leadingBidder: null };
  }

  opening({ sale, openingPrice, closingTime }: { sale: string; openingPrice: number; closingTime: number }): void {
    Object.assign(this.state, { sale, openingPrice, closingTime, status: 'open' });
    this.alarm('close', closingTime);
    this.publishNews();
  }

  async bid({ bidder, amount }: { bidder: string; amount: number }): Promise<BidAnswer> {
    const { state } = this;
    if (state.status !== 'open') return { answer: 'not open' };
    if (bidder === state.leadingBidder) return { answer: 'already leading' };
    const lowestBid = this.env.rules.lowestBid(state.openingPrice, state.price);
    if (amount < lowestBid) return { answer: 'too low', lowestBid };

    const reply = await this.ask(Bidder, bidder, 'setMoneyAside', { lot: this.key, amount }, 2_000);
    if (reply === 'refused') return { answer: 'over your limit' };
    if (reply === undefined) {
      // It may have been set aside after all.
      this.send(Bidder, bidder, 'release', { lot: this.key });
      return { answer: 'try again' };
    }

    if (state.leadingBidder !== null) this.send(Bidder, state.leadingBidder, 'outbid', { lot: this.key });
    state.price = amount;
    state.leadingBidder = bidder;
    if (state.closingTime <= Date.now() + EXTENSION) {
      state.closingTime = Date.now() + EXTENSION;
      this.alarm('close', state.closingTime);
    }
    this.publishNews();
    return { answer: 'leading' };
  }

  close(): void {
    const { state } = this;
    if (state.leadingBidder === null) {
      state.status = 'passed';
      this.send(Sale, state.sale, 'result', { lot: this.key, status: state.status, price: state.price });
    } else {
      state.status = 'sold';
      this.send(Invoice, this.key, 'winningBid', {
        sale: state.sale,
        leadingBidder: state.leadingBidder,
        price: state.price,
      });
    }
    this.publishNews();
  }

  newsWanted({ screen }: { screen: string }): void {
    this.send(Screen, screen, 'news', this.news());
  }

  private news(): LotNews {
    const { status, price, closingTime } = this.state;
    return { lot: this.key, status, price, closingTime };
  }

  private publishNews(): void {
    this.publish(`lot/${this.key}`, Screen, 'news', this.news());
  }
}
