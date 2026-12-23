// A small network, a database, a bank and a postbox in memory. Messages take time, get lost,
// arrive twice, and regions lose sight of each other. The tests use it.

import { Caller } from './engine/caller.ts';
import { ServiceMachine } from './engine/machine.ts';
import type { Backend } from './engine/promises.ts';
import { Rollout } from './engine/rollout.ts';
import type { Args, Database, Machine, Network, Person, Place, Region, Reply, Request, Rows, Seen, World } from './engine/world.ts';

type Tables = Map<string, Map<string, unknown>>;
type Write = [table: string, key: string, value: unknown];

interface Stored {
  place: Place;
  version: number;
  tables: Tables;
  copy: { version: number; tables: Tables };
  /** Changes on their way to the copy. */
  coming: { at: number; writes: Write[] }[];
}

const REGIONS: Region[] = ['Europe', 'America'];

function put(tables: Tables, [table, key, value]: Write): void {
  const rows = tables.get(table) ?? new Map<string, unknown>();
  tables.set(table, rows);
  if (value === undefined) rows.delete(key);
  else rows.set(key, value);
}

export class FakeWorld {
  /** How often a message, or the word that the database is done, gets lost. */
  loses = 0;
  repeats = 0;
  slowest = 10;
  copyLag = 500;
  readonly down = new Set<string>();
  cut = false;
  readonly stored = new Map<string, Stored>();
  readonly calls: string[] = [];
  /** Every message, and where it was read. */
  readonly messages: { text: string; region: Region }[] = [];
  readonly keeps = { messages: false };
  readonly charges = new Map<string, { amount: number; card: string; refunded: boolean }>();
  readonly emails: string[] = [];
  bankTakes = 100;
  readonly #cancelled = new Set<string>();
  readonly #sent = new Set<string>();
  readonly #machines: (Machine & { service: string; receive(from: string | null, request: Request): Promise<Reply>; stop(): void })[] = [];
  readonly #backend: Backend;
  readonly #rollouts: ReturnType<typeof setInterval>[] = [];
  #seed: number;

  constructor(backend: Backend, seed = 1) {
    this.#backend = backend;
    this.#seed = seed;
    for (const region of REGIONS) {
      for (const service of backend.services) for (const n of [1, 2]) this.add(service.name, region, 1, `${n}`);
      const company = { region, version: 1, stop() {} };
      this.#machines.push({ ...company, service: 'Bank', address: `Bank/${region}`, receive: (_, r) => this.#bank(r) });
      this.#machines.push({ ...company, service: 'Postbox', address: `Postbox/${region}`, receive: (_, r) => this.#postbox(r) });
    }
  }

  random(): number {
    this.#seed = (this.#seed * 48271) % 2147483647;
    return this.#seed / 2147483647;
  }

  add(name: string, region: Region, version: number, id: string, broken = () => false): void {
    const service = this.#backend.services.find((s) => s.name === name)!;
    const machine = new ServiceMachine(this.#backend, this.#world(name, region), service, region);
    const receive = async (from: string | null, request: Request) => {
      if (broken()) throw new Error('broken');
      return machine.receive(from, request);
    };
    this.#machines.push({ service: name, address: `${name}/${region}/${id}`, region, version, receive, stop: () => machine.stop() });
  }

  /** Someone's device. It remembers what the person has seen. */
  person(token: string, region: Region = token.includes('US-') ? 'America' : 'Europe') {
    const world = this.#world(null, region);
    const rollout = new Rollout(this.#backend, world);
    const caller = new Caller(this.#backend, world, rollout);
    this.#rollouts.push(setInterval(() => void rollout.update().catch(() => {}), 10_000));
    const seen: Record<string, number> = {};
    return async (name: string, args: Args = {}): Promise<Args> => {
      const answer = await caller.ask({ name }, { args, token, near: region, seen: { ...seen } });
      for (const [where, version] of Object.entries(answer.seen)) seen[where] = Math.max(seen[where] ?? 0, version);
      return answer.value;
    };
  }

  /** As another service, or as nobody. */
  as(service: string | null, name: string, args: Args): Promise<Args> {
    const world = this.#world(service, 'Europe');
    return new Caller(this.#backend, world, new Rollout(this.#backend, world)).ask({ name }, { args, near: 'Europe' }).then((a) => a.value);
  }

  stop(): void {
    for (const m of this.#machines) m.stop();
    this.#rollouts.forEach(clearInterval);
  }

  rows<T>(service: string, table: string): [string, T][] {
    return [...this.stored.values()]
      .filter((s) => s.place.service === service)
      .flatMap((s) => [...((s.tables.get(table) ?? new Map()) as Map<string, T>)]);
  }

  #world(service: string | null, region: Region): World {
    return {
      database: this.#database(region),
      network: this.#network(service, region),
      signedIn: (token): Person | null => {
        const [kind, id] = token.split(':');
        return id ? { kind: kind as Person['kind'], id } : null;
      },
      secret: (name) => `value of ${name}`,
      callTheTeam: (problem) => void this.calls.push(problem),
    };
  }

  #wait(far: boolean): Promise<void> {
    return new Promise((done) => setTimeout(done, 1 + this.random() * this.slowest + (far ? 40 : 0)));
  }

  #network(service: string | null, region: Region): Network {
    return {
      machines: (name) => this.#machines.filter((m) => m.service === name),
      ask: async (address, request) => {
        const machine = this.#machines.find((m) => m.address === address)!;
        const lost = () =>
          this.random() < this.loses || this.down.has(region) || this.down.has(machine.region) || this.down.has(address) ||
          (this.cut && region !== machine.region);
        const never = new Promise<never>(() => {});
        await this.#wait(region !== machine.region);
        if (lost()) return never;
        if (this.keeps.messages) this.messages.push({ text: JSON.stringify(request), region: machine.region });
        if (this.random() < this.repeats) {
          void this.#wait(true).then(() => machine.receive(service, structuredClone(request))).catch(() => {});
        }
        const reply = await machine.receive(service, structuredClone(request));
        await this.#wait(region !== machine.region);
        return lost() ? never : structuredClone(reply);
      },
    };
  }

  #database(from: Region): Database {
    const at = async (place: Place): Promise<Stored> => {
      const gone = this.down.has(place.region);
      await this.#wait(from !== place.region);
      if (this.down.has(from)) return new Promise(() => {});
      if (gone && place.survives !== 'a region') throw new Error('unreachable');
      if (this.cut && from !== place.region) throw new Error('unreachable');
      const key = `${place.service}/${place.key}`;
      const stored = this.stored.get(key) ?? { place, version: 0, tables: new Map(), copy: { version: 0, tables: new Map() }, coming: [] };
      this.stored.set(key, stored);
      return stored;
    };
    const rowsOf = (tables: Tables, writes: Write[]): Rows => {
      const mine = new Map<string, Map<string, unknown>>();
      const write = (table: string, key: string, value: unknown) => {
        const plain = value === undefined ? undefined : structuredClone(value);
        writes.push([table, key, plain]);
        put(mine, [table, key, plain]);
        if (plain === undefined) mine.get(table)!.set(key, undefined);
      };
      return {
        get: <T>(table: string, key: string) => {
          const own = mine.get(table);
          return structuredClone(own?.has(key) ? own.get(key) : tables.get(table)?.get(key)) as T | undefined;
        },
        *all<T>(table: string): Generator<[string, T]> {
          const own = mine.get(table);
          for (const [key, value] of tables.get(table) ?? []) if (!own?.has(key)) yield [key, value as T];
          for (const [key, value] of [...(own ?? [])]) if (value !== undefined) yield [key, value as T];
        },
        put: write,
        delete: (table, key) => write(table, key, undefined),
      };
    };
    return {
      change: async <T>(place: Place, work: (rows: Rows) => T): Promise<Seen<T>> => {
        const stored = await at(place);
        const writes: Write[] = [];
        const value = work(rowsOf(stored.tables, writes));
        for (const w of writes) put(stored.tables, w);
        stored.version++;
        stored.coming.push({ at: Date.now() + this.copyLag, writes });
        if (this.random() < this.loses) throw new Error('the connection broke');
        return { value, version: stored.version, asOf: Date.now() };
      },
      read: async <T>(place: Place, region: Region | 'newest', work: (rows: Rows) => T): Promise<Seen<T>> => {
        const stored = await at(place);
        if (region === 'newest') return { value: work(rowsOf(stored.tables, [])), version: stored.version, asOf: Date.now() };
        while (stored.coming[0] && stored.coming[0].at <= Date.now()) {
          for (const w of stored.coming.shift()!.writes) put(stored.copy.tables, structuredClone(w));
          stored.copy.version++;
        }
        return { value: work(rowsOf(stored.copy.tables, [])), version: stored.copy.version, asOf: Date.now() - this.copyLag };
      },
      due: async (service, now) =>
        this.down.has(from)
          ? []
          : [...this.stored.values()]
              .filter((s) => s.place.service === service)
              .filter((s) => ([...(s.tables.get('tasks')?.values() ?? [])] as { due: number }[]).some((t) => t.due <= now))
              .map((s) => s.place),
    };
  }

  async #bank({ what, args, id, key }: Request): Promise<Reply> {
    if (key !== 'value of BANK_KEY') return { refused: 'Who are you?' };
    await new Promise((done) => setTimeout(done, this.bankTakes));
    const charge = this.charges.get(id!);
    if (what === 'refund a card') {
      if (charge) charge.refunded = true;
      else this.#cancelled.add(id!);
      return { value: {}, asOf: Infinity, seen: {} };
    }
    if (args['card'] === 'empty') return { refused: 'Your bank said no. Try another card.' };
    if (this.#cancelled.has(id!)) return { refused: 'Called off' };
    if (!charge) this.charges.set(id!, { amount: args['totalPrice'], card: args['card'], refunded: false });
    return { value: { charge: `charge ${id}` }, asOf: Infinity, seen: {} };
  }

  async #postbox({ args, id, key }: Request): Promise<Reply> {
    if (key !== 'value of POSTBOX_KEY') return { refused: 'Who are you?' };
    if (!this.#sent.has(id!)) this.emails.push(args['email']);
    this.#sent.add(id!);
    return { value: {}, asOf: Infinity, seen: {} };
  }
}
