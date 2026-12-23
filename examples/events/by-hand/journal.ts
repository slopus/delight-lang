import { type Day, empty, type Entry, type Id, type Repayment, type State } from './model.ts';
import { reduce } from './reducer.ts';
import { refusal } from './rules.ts';
import { read, type Stored, type Written } from './versions.ts';

/** The work outside that events lead to. */
export interface Outside {
  sendBalances(state: State): void;
  sendStatement(state: State, person: Id): void;
  tellPaid(repayment: Repayment): void;
  tellPaidByMistake(repayment: Repayment): void;
  tellRepaymentRemoved(repayment: Repayment): void;
  tellRepaymentBack(repayment: Repayment): void;
}

export type Sent = { id: Id; by: string } & Written;
export type Answer = { saved: number } | { refused: string };

interface Snapshot {
  count: number;
  state: State;
}

const SNAPSHOT_EVERY = 200;

/** The one journal of a flat. It decides what is written, and in which order. */
export class Journal {
  readonly entries: Stored[] = [];
  readonly snapshots: Snapshot[] = [{ count: 0, state: empty }];
  state = empty;
  private readonly places = new Map<Id, number>();
  private readonly outside: Outside;

  constructor(outside: Outside, stored: Stored[] = []) {
    this.outside = outside;
    for (const entry of stored) this.append(entry, reduce(this.state, read(this.state, entry)));
  }

  record(sent: Sent, now: { at: number; today: Day }): Answer {
    const known = this.places.get(sent.id);
    if (known !== undefined) return { saved: known };
    const stored = { ...sent, ...now };
    const before = this.state;
    const entry = read(before, stored);
    const refused = refusal(before, entry);
    if (refused !== null) return { refused };
    const place = this.append(stored, reduce(before, entry));
    this.work(entry, before);
    return { saved: place };
  }

  /** What was known at a moment in the past. */
  at(time: number): State {
    const next = this.entries.findIndex((entry) => entry.at > time);
    const count = next < 0 ? this.entries.length : next;
    const from = this.snapshots.findLast((snapshot) => snapshot.count <= count)!;
    return this.entries.slice(from.count, count).reduce((state, entry) => reduce(state, read(state, entry)), from.state);
  }

  private append(entry: Stored, state: State): number {
    const count = this.entries.push(entry);
    this.places.set(entry.id, count - 1);
    this.state = state;
    if (count % SNAPSHOT_EVERY === 0 || entry.event.type === 'booksClosed') this.snapshots.push({ count, state });
    return count - 1;
  }

  private work({ event }: Entry, before: State): void {
    const { outside, state } = this;
    const undone = event.type === 'undone';
    const cause = event.type === 'undone' || event.type === 'redone' ? state.done[event.entry]!.entry.event : event;
    switch (cause.type) {
      case 'booksClosed':
        return outside.sendBalances(state);
      case 'personMovedOut':
        return outside.sendStatement(state, cause.id);
      case 'repaymentAdded':
        return undone ? outside.tellPaidByMistake(cause) : outside.tellPaid(cause);
      case 'repaymentRemoved': {
        const repayment = (undone ? state : before).repayments[cause.id]!;
        return undone ? outside.tellRepaymentBack(repayment) : outside.tellRepaymentRemoved(repayment);
      }
    }
  }
}
