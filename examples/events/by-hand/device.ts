import type { Answer, Sent } from './journal.ts';
import { type Day, empty, type Entry, type Id, type JournalEvent, type State } from './model.ts';
import { changeFor, reduce } from './reducer.ts';
import { refusal } from './rules.ts';
import { read, type Stored } from './versions.ts';

const GIVE_UP_AFTER = 30 * 24 * 60 * 60_000;

export interface View {
  state: State;
  /** Things to mark as `Sending`. */
  sending: Set<Id>;
}

/** One person's phone: what the journal says, and on top of it what is still on its way. */
export class Device {
  readonly notices: string[] = [];
  private saved: State = empty;
  private count = 0;
  /** Entries that arrived before one that comes first. */
  private readonly early = new Map<number, Stored>();
  private waiting: Entry[] = [];
  private readonly by: string;
  private readonly send: (sent: Sent) => Promise<Answer>;
  private readonly clock: () => { at: number; today: Day };

  constructor(by: string, send: (sent: Sent) => Promise<Answer>, clock: () => { at: number; today: Day }) {
    this.by = by;
    this.send = send;
    this.clock = clock;
  }

  /** Shows an event at once, or says why it cannot happen. */
  do(event: JournalEvent, id: Id = crypto.randomUUID()): string | null {
    const entry = { id, by: this.by, ...this.clock(), event };
    const refused = refusal(this.view().state, entry);
    if (refused === null) this.waiting.push(entry);
    return refused;
  }

  view(): View {
    const sending = new Set<Id>();
    let state = this.saved;
    for (const entry of this.waiting) {
      if (refusal(state, entry) !== null) continue;
      sending.add(changeFor(state, entry)!.id);
      state = reduce(state, entry);
    }
    return { state, sending };
  }

  /** Takes an entry of the journal. They may come late, twice or in any order. */
  receive(place: number, stored: Stored): void {
    if (place >= this.count) this.early.set(place, stored);
    for (let next = this.early.get(this.count); next; next = this.early.get(this.count)) {
      this.early.delete(this.count++);
      this.saved = reduce(this.saved, read(this.saved, next));
      this.drop(next.id);
    }
  }

  /** Sends what is waiting, in order. Call it again when the connection is back. */
  async sync(): Promise<void> {
    for (const { id, by, at, event } of [...this.waiting]) {
      if (this.clock().at - at > GIVE_UP_AFTER) {
        this.drop(id);
        this.notices.push('This was not saved');
        continue;
      }
      const answer = await this.send({ id, by, version: 3, event }).catch(() => null);
      if (answer === null) return;
      if ('refused' in answer) {
        this.drop(id);
        this.notices.push(answer.refused);
      }
    }
  }

  private drop(id: Id): void {
    this.waiting = this.waiting.filter((entry) => entry.id !== id);
  }
}
