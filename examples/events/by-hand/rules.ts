import { type Change, type Cost, type Entry, FLAT, type Id, type Repayment, type State } from './model.ts';
import { changeFor, reduce, settersOf } from './reducer.ts';
import { balances } from './totals.ts';

const DAY = 24 * 60 * 60_000;
const REMOVED = 'Someone removed this';
const CHANGED_SINCE = 'This was changed or used since';

/** Why an entry cannot be written in the journal, or `null` when it can. */
export function refusal(state: State, entry: Entry): string | null {
  const { event } = entry;
  const undoing = event.type === 'undone' || event.type === 'redone';
  const change = changeFor(state, entry);
  if (!change) return REMOVED;
  if (undoing) {
    const { entry: original } = state.done[event.entry]!;
    if (original.event.type === 'booksClosed') return 'Closed books stay closed';
    if (original.event.type === 'personMovedOut') return 'They can come back instead';
    if (original.by !== entry.by) return 'Only whoever did this can undo it';
    if (entry.at - original.at > 7 * DAY) return 'It is too late to undo this';
  }

  const { table, id } = change;
  if (change.before !== null && !state[table][id]) return REMOVED;
  if (undoing && changedSince(state, event, change)) return CHANGED_SINCE;

  const next = reduce(state, entry);
  if (mentions(next, change).some((person) => !next.people[person])) return REMOVED;
  if (table === 'costs' && next.costs[id]?.sharedBy.length === 0) return REMOVED;
  if (event.type === 'booksClosed') {
    const { firstOpenDay } = state.flat[FLAT]!;
    const later = firstOpenDay === null || event.firstOpenDay > firstOpenDay;
    if (!later || event.firstOpenDay > entry.today) return 'Choose a later day, up to today';
  }
  if (table === 'costs' || table === 'repayments') {
    const broken = brokenBy(next[table][id]) ?? closed(state, state[table][id]?.day) ?? closed(state, next[table][id]?.day);
    if (broken) return broken;
  }
  const balance = balances(next);
  const unsettled = Object.entries(next.people).some(([person, { movedOut }]) => movedOut && balance.get(person) !== 0);
  return unsettled ? 'Whoever moved out must have a balance of 0' : null;
}

function changedSince(state: State, event: { type: 'undone' | 'redone'; entry: Id }, change: Change): boolean {
  const { previous } = state.done[event.entry]!;
  const setters = Object.entries(settersOf(state, change));
  if (setters.some(([key, by]) => by !== (event.type === 'undone' ? event.entry : previous[key]))) return true;
  const removesPerson = change.table === 'people' && change.after === null;
  return removesPerson && [...Object.values(state.costs), ...Object.values(state.repayments)].some((row) => peopleIn(row).includes(change.id));
}

function mentions(state: State, { table, id }: Change): Id[] {
  const row = table === 'costs' || table === 'repayments' ? state[table][id] : undefined;
  return row ? peopleIn(row) : [];
}

const peopleIn = (row: Cost | Repayment) => [row.paidBy, ...('sharedBy' in row ? row.sharedBy : [row.paidTo])];

function brokenBy(row: Cost | Repayment | undefined): string | null {
  if (!row) return null;
  if (row.amount <= 0) return 'Enter an amount above 0';
  return 'paidTo' in row && row.paidBy === row.paidTo ? 'Choose two different people' : null;
}

function closed(state: State, day: string | undefined): string | null {
  const { firstOpenDay } = state.flat[FLAT]!;
  return day !== undefined && firstOpenDay !== null && day < firstOpenDay ? 'The books are closed for that day' : null;
}
