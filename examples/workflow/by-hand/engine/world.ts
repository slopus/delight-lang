import type { Facts } from './shapes.ts';

/** One line of the journal. It is only ever added to, until the facts of a person are forgotten. */
export interface Entry {
  key: string;
  what: 'begun' | 'failed' | 'done' | 'told';
  at: number;
  by?: string;
  facts?: Facts;
  text?: string;
  /** Which call or answer did it, so that exactly this can be undone. */
  id?: string;
  /** Steps that a change did again. */
  redone?: Entry[];
}

export interface Journal {
  read(): Promise<Entry[]>;
  append(entry: Entry): Promise<void>;
  replace(entries: Entry[]): Promise<void>;
}

export interface Call {
  id: string;
  service: string;
  what: string;
  facts: Facts;
  undoes?: string | undefined;
}

export interface World {
  now(): number;
  journal: Journal;
  /** Sends a message once, however often it is given the same ID. */
  send(message: { id: string; to: string; text: string }): Promise<void>;
  /** Throws `Refused` when it surely did not happen. After any other error nobody knows. */
  call(call: Call): Promise<Facts>;
}

export class Refused extends Error {}
