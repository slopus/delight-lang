import { type Entry, FLAT, type FlatEvent, type Id, type State } from './model.ts';

/** What the journal says about an event, given what was known before and after it. */
export function line({ by, event }: Entry<FlatEvent>, before: State, after: State): string {
  const nameOf = (id: Id) => after.people[id]?.name ?? '';
  switch (event.type) {
    case 'flatRenamed':
      return `${by} named the flat ${event.name}`;
    case 'booksClosed':
      return `${by} closed the books before ${after.flat[FLAT]!.firstOpenDay}`;
    case 'personAdded':
      return `${by} added ${event.name}`;
    case 'personRenamed':
      return `${by} changed a name to ${event.name}`;
    case 'personMovedOut':
      return `${by} marked ${nameOf(event.id)} as moved out`;
    case 'personCameBack':
      return `${by} marked ${nameOf(event.id)} as back`;
    case 'costAdded':
      return `${by} added ${event.title}`;
    case 'costCorrected':
      return `${by} corrected ${after.costs[event.id]!.title}`;
    case 'costRemoved':
      return `${by} removed ${before.costs[event.id]!.title}`;
    case 'repaymentAdded':
      return `${nameOf(event.paidBy)} paid ${nameOf(event.paidTo)} back`;
    case 'repaymentRemoved': {
      const { paidBy, paidTo } = before.repayments[event.id]!;
      return `${by} removed what ${nameOf(paidBy)} paid ${nameOf(paidTo)}`;
    }
  }
}
