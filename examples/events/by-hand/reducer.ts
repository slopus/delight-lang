import { type Change, type Entry, FLAT, type FlatEvent, type Id, type State, type Tables } from './model.ts';

/** The state after an entry of the journal. It was accepted, so nothing is checked. */
export function reduce(state: State, entry: Entry): State {
  const { event } = entry;
  if (event.type === 'undone' || event.type === 'redone') {
    const { change, previous } = state.done[event.entry]!;
    return event.type === 'undone'
      ? write(state, reverse(change), previous)
      : write(state, change, setAll(change, event.entry));
  }
  const change = changeOf(state, event);
  const done = { entry: { ...entry, event }, change, previous: settersOf(state, change) };
  return { ...write(state, change, setAll(change, entry.id)), done: { ...state.done, [entry.id]: done } };
}

/** What an event, an undo or a redo changes. */
export function changeFor(state: State, { event }: Entry): Change | undefined {
  if (event.type === 'undone') {
    const done = state.done[event.entry];
    return done && reverse(done.change);
  }
  return event.type === 'redone' ? state.done[event.entry]?.change : changeOf(state, event);
}

function changeOf(state: State, event: FlatEvent): Change {
  switch (event.type) {
    case 'flatRenamed':
      return set(state, 'flat', FLAT, { name: event.name });
    case 'booksClosed':
      return set(state, 'flat', FLAT, { firstOpenDay: event.firstOpenDay });
    case 'personAdded':
      return { table: 'people', id: event.id, before: null, after: { name: event.name, movedOut: false } };
    case 'personRenamed':
      return set(state, 'people', event.id, { name: event.name });
    case 'personMovedOut':
      return set(state, 'people', event.id, { movedOut: true });
    case 'personCameBack':
      return set(state, 'people', event.id, { movedOut: false });
    case 'costAdded': {
      const { type, id, ...cost } = event;
      return { table: 'costs', id, before: null, after: cost };
    }
    case 'costCorrected':
      return set(state, 'costs', event.id, event.changes);
    case 'costRemoved':
      return { table: 'costs', id: event.id, before: { ...state.costs[event.id] }, after: null };
    case 'repaymentAdded': {
      const { type, id, ...repayment } = event;
      return { table: 'repayments', id, before: null, after: repayment };
    }
    case 'repaymentRemoved':
      return { table: 'repayments', id: event.id, before: { ...state.repayments[event.id] }, after: null };
  }
}

function set<T extends keyof Tables>(state: State, table: T, id: Id, after: Partial<Tables[T][Id]>): Change {
  const row = state[table][id] as Record<string, unknown> | undefined;
  const before = Object.fromEntries(Object.keys(after).map((part) => [part, row?.[part]]));
  return { table, id, before, after: after as Record<string, unknown> };
}

const reverse = (change: Change): Change => ({ ...change, before: change.after, after: change.before });

const keysOf = ({ table, id, before, after }: Change) =>
  Object.keys(after ?? before ?? {}).map((part) => `${table}/${id}/${part}`);

export const settersOf = (state: State, change: Change) =>
  Object.fromEntries(keysOf(change).map((key) => [key, state.setBy[key]]));

const setAll = (change: Change, by: Id) => Object.fromEntries(keysOf(change).map((key) => [key, by]));

function write(state: State, { table, id, after }: Change, setBy: State['setBy']): State {
  const { [id]: row, ...others } = state[table] as Record<Id, object>;
  const rows = after === null ? others : { ...state[table], [id]: { ...row, ...after } };
  return { ...state, [table]: rows, setBy: { ...state.setBy, ...setBy } };
}
