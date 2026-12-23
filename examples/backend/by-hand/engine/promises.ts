import type { Context } from './context.ts';
import type { Args, Loss, Person, Region, Rows } from './world.ts';

export const SECOND = 1_000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export type Plan = { oldMs?: number } & (
  | { refuse: string }
  | { lastUpToMs: number }
  | { leaveOut: true }
  | { keepTryingMs: number }
);

export interface Promises {
  for: { everyone?: true; people?: Person['kind']; services?: string[] };
  /** Whether what is asked about is the person's own. */
  own?: (rows: Rows, args: Args, person: string) => boolean;
  /** For what only looks: how old the answer may be. */
  oldMs?: number;
  neverOlderThanSeen?: true;
  /** For what changes something: succeeds once for each value of this. */
  once?: string;
  staysInRegion?: true;
  withinMs: number;
  percent: number;
  rate?: { atMost: number; perMs: number };
  after?: { ms: number; offer: string; unless: (rows: Rows, args: Args) => boolean };
  undoneBy?: string;
  needs?: Record<string, Plan>;
  allOrNothing?: { steps: string[]; refuse: string };
  ends?: { at: number; say: string };
}

export interface Offer<A extends Args = any, R extends Args = any> extends Promises {
  name: string;
  run(ctx: Context, args: A): Promise<R>;
}

export const offer = <A extends Args, R extends Args>(
  name: string,
  promises: Promises,
  run: Offer<A, R>['run'],
): Offer<A, R> => ({ name, ...promises, run });

export interface News<T extends Args = any> {
  name: string;
  /** Followers get the news of one of these in order. */
  inOrderFor?: string;
  tells?: T;
}

export interface Follow<T extends Args = any> {
  news: News<T>;
  needs?: Record<string, Plan>;
  staysInRegion?: true;
  run(ctx: Context, told: T): Promise<unknown>;
}

export const follow = <T extends Args>(
  news: News<T>,
  run: Follow<T>['run'],
  more: Pick<Follow, 'needs' | 'staysInRegion'> = {},
): Follow<T> => ({ news, run, ...more });

export interface Service {
  name: string;
  /** What its data is kept together for, and where that lives. */
  place(args: Args): { key: string; region: Region };
  survives: Loss;
  /** Throws when the data breaks a promise. It runs before a change is kept. */
  check?(rows: Rows): void;
  offers: Offer[];
  follows: Follow[];
}

export interface CompanyOffer<A extends Args = any, R extends Args = any> {
  name: string;
  once: string;
  staysInRegion?: true;
  withinMs: number;
  gives?: (args: A) => R;
}

export interface Company {
  name: string;
  secret: string;
  offers: CompanyOffer[];
}

export interface WaitingLine {
  offer: string;
  key: (args: Args) => { key: string; region: Region };
  turns: number;
  turnMs: number;
  until: string;
  say: (place: number) => string;
}

export interface Backend {
  services: Service[];
  companies: Company[];
  line: WaitingLine;
  overload: { stop: string[][]; say: string };
  versions: { startPercent: number; doubleEveryMs: number; backAfterMs: number };
}
