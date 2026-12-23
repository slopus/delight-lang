export type Id = string;
/** `2026-03-31`, so that days compare as text. */
export type Day = string;
export type Cents = number;

export interface Flat {
  name: string;
  firstOpenDay: Day | null;
}

export interface Person {
  name: string;
  movedOut: boolean;
}

export interface Cost {
  title: string;
  amount: Cents;
  day: Day;
  paidBy: Id;
  sharedBy: [Id, ...Id[]];
}

export interface Repayment {
  amount: Cents;
  day: Day;
  paidBy: Id;
  paidTo: Id;
}

export type FlatEvent =
  | { type: 'flatRenamed'; name: string }
  | { type: 'booksClosed'; firstOpenDay: Day }
  | { type: 'personAdded'; id: Id; name: string }
  | { type: 'personRenamed'; id: Id; name: string }
  | { type: 'personMovedOut'; id: Id }
  | { type: 'personCameBack'; id: Id }
  | ({ type: 'costAdded'; id: Id } & Cost)
  | { type: 'costCorrected'; id: Id; changes: Partial<Cost> }
  | { type: 'costRemoved'; id: Id }
  | ({ type: 'repaymentAdded'; id: Id } & Repayment)
  | { type: 'repaymentRemoved'; id: Id };

export type JournalEvent = FlatEvent | { type: 'undone'; entry: Id } | { type: 'redone'; entry: Id };

/** An event in its place in the journal. */
export interface Entry<E = JournalEvent> {
  id: Id;
  by: string;
  /** When it arrived, and which day that was in the flat. */
  at: number;
  today: Day;
  event: E;
}

export interface Tables {
  flat: Record<Id, Flat>;
  people: Record<Id, Person>;
  costs: Record<Id, Cost>;
  repayments: Record<Id, Repayment>;
}

type Row = Record<string, unknown>;

/** Every event sets some parts of one thing. `null`: there is no such thing. */
export interface Change {
  table: keyof Tables;
  id: Id;
  before: Row | null;
  after: Row | null;
}

export interface Done {
  entry: Entry<FlatEvent>;
  change: Change;
  /** Which entry had last set each part before this one. */
  previous: Record<string, Id | undefined>;
}

export interface State extends Tables {
  /** Which entry last set each part of each thing. */
  setBy: Record<string, Id | undefined>;
  done: Record<Id, Done>;
}

export const FLAT = 'flat';

export const empty: State = {
  flat: { [FLAT]: { name: 'Our flat', firstOpenDay: null } },
  people: {},
  costs: {},
  repayments: {},
  setBy: {},
  done: {},
};
