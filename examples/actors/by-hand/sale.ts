import { Lot } from './lot.ts';
import type { LotResult, Outside, Status, Totals } from './outside.ts';
import { Actor } from './runtime.ts';

interface SaleState {
  lots: Record<string, { status: Status; price: number }>;
}

/** One sale, with all its lots. */
export class Sale extends Actor<SaleState, Outside> {
  static readonly kind = 'sale';
  static readonly reliable = ['addLot', 'result'];

  protected initial(): SaleState {
    return { lots: {} };
  }

  addLot({ lot, openingPrice, closingTime }: { lot: string; openingPrice: number; closingTime: number }): void {
    if (this.state.lots[lot]) return;
    this.state.lots[lot] = { status: 'open', price: 0 };
    this.send(Lot, lot, 'opening', { sale: this.key, openingPrice, closingTime });
  }

  result({ lot, status, price }: LotResult): void {
    this.state.lots[lot] = { status, price };
  }

  tally(): Totals {
    return this.env.rules.totals(Object.values(this.state.lots));
  }
}
