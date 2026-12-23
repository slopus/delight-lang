import type { Cost, Entry, Id, JournalEvent, State } from './model.ts';

type CostV2 = Omit<Cost, 'sharedBy'>;
type CostV1 = Omit<CostV2, 'title'> & { label: string };

type EventV2 = Exclude<JournalEvent, { type: 'costAdded' }> | ({ type: 'costAdded'; id: Id } & CostV2);
type EventV1 =
  | Exclude<EventV2, { type: 'costAdded' | 'costCorrected' }>
  | ({ type: 'billAdded'; id: Id } & CostV1)
  | { type: 'costCorrected'; id: Id; changes: Partial<CostV1> };

/** An event as it was written, by whichever version of the app. */
export type Written =
  | { version: 3; event: JournalEvent }
  | { version: 2; event: EventV2 }
  | { version: 1; event: EventV1 };

export type Stored = Omit<Entry, 'event'> & Written;

/** Reads an event in the words of today. `state` is what was known when it arrived. */
export function read(state: State, { version, event, ...entry }: Stored): Entry {
  if (version === 3) return { ...entry, event };
  const second = version === 1 ? fromV1(event) : event;
  if (second.type !== 'costAdded') return { ...entry, event: second };
  const sharedBy = Object.keys(state.people).filter((id) => !state.people[id]!.movedOut) as Cost['sharedBy'];
  return { ...entry, event: { ...second, sharedBy } };
}

function fromV1(event: EventV1): EventV2 {
  if (event.type === 'billAdded') {
    const { label, ...cost } = event;
    return { ...cost, type: 'costAdded', title: label };
  }
  if (event.type !== 'costCorrected') return event;
  const { label, ...changes } = event.changes;
  return { ...event, changes: label === undefined ? changes : { ...changes, title: label } };
}
