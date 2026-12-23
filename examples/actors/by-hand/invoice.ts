import { Bidder } from './bidder.ts';
import type { Outside, Status } from './outside.ts';
import { Actor, within } from './runtime.ts';
import { Sale } from './sale.ts';

const HOUR = 60 * 60_000;

interface InvoiceState {
  sale: string;
  leadingBidder: string;
  price: number;
  status: Status;
  timesDeclined: number;
}

/** Collects the money for one lot that was sold; its key is the lot's. */
export class Invoice extends Actor<InvoiceState, Outside> {
  static readonly kind = 'invoice';
  static readonly reliable = ['winningBid'];

  protected initial(): InvoiceState {
    return { sale: '', leadingBidder: '', price: 0, status: 'sold', timesDeclined: 0 };
  }

  winningBid(sold: { sale: string; leadingBidder: string; price: number }): void {
    Object.assign(this.state, sold);
    this.alarm('collect', Date.now());
    this.sendResult();
    this.tell(() => this.env.phone.wonNotice(sold.leadingBidder, this.key, sold.price));
  }

  async collect(): Promise<void> {
    const { state, env } = this;
    const totalDue = env.rules.totalDue(state.price);
    const reply = await within(30_000, env.bank.takePayment(this.key, state.leadingBidder, totalDue));
    if (reply === 'taken') {
      this.settle('paid');
    } else if (reply === 'declined') {
      state.timesDeclined++;
      if (state.timesDeclined < 3) this.alarm('collect', Date.now() + 24 * HOUR);
      else this.settle('unpaid');
    } else {
      this.tell(() => env.staff.helpNeeded(Invoice.kind, this.key));
      this.alarm('collect', Date.now() + HOUR);
    }
  }

  private settle(status: Status): void {
    this.state.status = status;
    this.send(Bidder, this.state.leadingBidder, 'release', { lot: this.key });
    this.sendResult();
  }

  private sendResult(): void {
    const { sale, status, price } = this.state;
    this.send(Sale, sale, 'result', { lot: this.key, status, price });
  }
}
