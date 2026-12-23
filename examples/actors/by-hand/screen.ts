import { Lot } from './lot.ts';
import type { LotNews, Outside } from './outside.ts';
import { Actor, type Policy } from './runtime.ts';

/** One open page of the website, on which someone watches lots. */
export class Screen extends Actor<null, Outside> {
  static readonly kind = 'screen';
  static readonly policy: Partial<Policy> = {
    restarts: { times: 0, withinMs: 0 },
    mailbox: { max: 10, full: 'drop oldest' },
  };

  protected initial(): null {
    return null;
  }

  watch({ lot }: { lot: string }): void {
    this.subscribe(`lot/${lot}`);
    this.send(Lot, lot, 'newsWanted', { screen: this.key });
  }

  leave({ lot }: { lot: string }): void {
    this.unsubscribe(`lot/${lot}`);
  }

  news(news: LotNews): void {
    this.tell(() => this.env.website.show(this.key, news));
  }
}
