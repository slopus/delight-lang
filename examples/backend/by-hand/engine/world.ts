export type Region = 'Europe' | 'America';
export type Loss = 'a machine' | 'a data centre' | 'a region';

/** What is kept together: a change to it happens whole and alone. */
export interface Place {
  service: string;
  key: string;
  region: Region;
  survives: Loss;
}

export interface Rows {
  get<T>(table: string, key: string): T | undefined;
  /** In the order they were first put. */
  all<T>(table: string): Iterable<[string, T]>;
  put(table: string, key: string, value: unknown): void;
  delete(table: string, key: string): void;
}

export interface Seen<T> {
  value: T;
  version: number;
  asOf: number;
}

/** A database that copies each place as far as `survives` asks. It fails when it cannot be reached. */
export interface Database {
  /** Keeps every change, or none when `work` throws. */
  change<T>(place: Place, work: (rows: Rows) => T): Promise<Seen<T>>;
  /** Reads the copy near `region`, which may be behind, or the newest state. */
  read<T>(place: Place, region: Region | 'newest', work: (rows: Rows) => T): Promise<Seen<T>>;
  /** Places of a service with rows in `tasks` whose `due` has come. */
  due(service: string, now: number): Promise<Place[]>;
}

export interface Machine {
  address: string;
  region: Region;
  version: number;
}

/** Messages may be slow, arrive twice or get lost; then the answer never comes, or an error does. */
export interface Network {
  machines(service: string): Machine[];
  ask(address: string, request: Request): Promise<Reply>;
}

export interface Request {
  what: string;
  args: Args;
  /** The same for each time that this is tried. */
  id?: string;
  attempt: number;
  /** What the person signed in with. It goes along with everything done for them. */
  token?: string | undefined;
  /** The secret, for a company. */
  key?: string | undefined;
  rank: number;
  maxAge: number;
  /** The newest version of each place that the person has seen. */
  seen: Record<string, number>;
}

export type Reply = { value: Args; asOf: number; seen: Record<string, number> } | { refused: string } | { busy: true };

export type Args = Record<string, any>;

export interface Person {
  kind: 'customers' | 'door staff' | 'promoters';
  id: string;
}

export interface World {
  database: Database;
  network: Network;
  signedIn(token: string): Person | null;
  secret(name: string): string;
  callTheTeam(problem: string): void;
}

/** A "no", in words for the person who asked. */
export class Refusal extends Error {}
/** No answer in time. What was asked may have happened. */
export class NoAnswer extends Error {}
/** Too much to do. */
export class Busy extends NoAnswer {}
