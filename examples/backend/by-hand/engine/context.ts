import type { Answer, Caller, Question } from './caller.ts';
import type { Backend, CompanyOffer, News, Offer, Plan, Service } from './promises.ts';
import { type Args, NoAnswer, type Person, type Place, Refusal, type Region, type Request, type Rows, type World } from './world.ts';

export interface Task {
  id: string;
  kind: 'news' | 'ask' | 'after' | 'undo';
  what: string;
  /** Who follows the news. */
  service?: string;
  args: Args;
  attempt: number;
  due: number;
  until: number;
  tries: number;
  /** Tasks of one group are done one after another. */
  group?: string;
}

/** Something that is all or nothing, and has begun. */
export interface Begun {
  attempt: number;
  undoing: boolean;
}

/** Rows in one change, and what is to happen once it is kept. */
export interface Tx extends Rows {
  announce<T extends Args>(news: News<T>, id: string, told: T): void;
  /** Asks for something later, for as long as the plan says. */
  afterwards(offer: { name: string }, args: Args): void;
}

export interface Work {
  /** What is being done: an offer, or following news. */
  what: Pick<Offer, 'name' | 'withinMs'> & Partial<Offer>;
  /** This piece of work. The same work succeeds once. */
  id: string | null;
  until: number;
}

/** What an offer has at hand while it answers one request. */
export class Context {
  /** The age of the oldest part of the answer. */
  asOf = Infinity;
  readonly seen: Record<string, number> = {};
  readonly person: Person | null;
  readonly place: Place;
  readonly #backend: Backend;
  readonly #world: World;
  readonly #caller: Caller;
  readonly #service: Service;
  readonly #region: Region;
  readonly #request: Request;
  readonly #work: Work;

  constructor(
    { backend, world, caller, service, region }: { backend: Backend; world: World; caller: Caller; service: Service; region: Region },
    request: Request,
    work: Work,
    person: Person | null,
  ) {
    this.#backend = backend;
    this.#world = world;
    this.#caller = caller;
    this.#service = service;
    this.#region = region;
    this.#request = request;
    this.#work = work;
    this.person = person;
    this.place = placeOf(service, request.args, person);
  }

  /** Reads as cheaply as the offer's promise about age allows. */
  async read<T>(work: (rows: Rows) => T): Promise<T> {
    const { database } = this.#world;
    const oldest = Date.now() - Math.min(this.#work.what.oldMs ?? 0, this.#request.maxAge);
    const id = `${this.place.service}/${this.place.key}`;
    const enough = (s: { asOf: number; version: number }) => s.asOf >= oldest && s.version >= (this.#work.what.neverOlderThanSeen ? (this.#request.seen[id] ?? 0) : 0);
    let found = this.#work.what.oldMs ? await database.read(this.place, this.#region, work).catch(() => null) : null;
    if (!found || !enough(found)) found = await database.read(this.place, 'newest', work);
    this.asOf = Math.min(this.asOf, found.asOf);
    this.seen[id] = found.version;
    return found.value;
  }

  /** Keeps every change and all that follows from it, once. */
  async change<R>(work: (tx: Tx) => R): Promise<R> {
    const { what, id } = this.#work;
    const { args, attempt } = this.#request;
    const undoes = this.#service.offers.find((o) => o.undoneBy === what.name);
    const undone = undoes && `${undoes.name}/${args[undoes.once!]}`;
    const { value } = await this.#world.database.change(this.place, (rows) => {
      const done = id === null ? undefined : rows.get<{ value: R }>('done', id);
      if (done) return done.value;
      if (what.undoneBy && (rows.get<number>('undone', `${what.name}/${args[what.once!]}`) ?? -1) >= attempt) {
        throw new Refusal('This was called off');
      }
      if (undone && (rows.get<number>('undone', undone) ?? -1) >= attempt) return {} as R;

      const value = work(this.#tx(rows));
      this.#service.check?.(rows);
      if (id !== null) rows.put('done', id, { value });
      if (what.after) this.#startTime(rows, what as Offer);
      if (undone) {
        rows.put('undone', undone, attempt);
        if (rows.get('done', `${undone}/${attempt}`)) {
          for (const o of this.#service.offers) if (o.after) this.#startTime(rows, o);
        }
      }
      return value;
    });
    return value;
  }

  /** Asks another service or a company. Without an answer, does what the plan says. */
  async ask<A extends Args, R extends Args>(offer: Offer<A, R> | CompanyOffer<A, R>, args: A): Promise<R> {
    const plan: Plan = this.#work.what.needs![offer.name]!;
    try {
      const answer = await this.#send(offer, args, plan.oldMs);
      if (plan.oldMs === undefined) this.asOf = Math.min(this.asOf, answer.asOf);
      return answer.value as R;
    } catch (e) {
      if (!(e instanceof NoAnswer)) throw e;
      if ('leaveOut' in plan) return {} as R;
      if ('refuse' in plan) throw new Refusal(plan.refuse);
      const last = 'lastUpToMs' in plan && this.#caller.last(offer.name, args, plan.lastUpToMs);
      if (last) return last.value as R;
      throw e;
    }
  }

  /** Takes every step and finishes, or undoes them all, also when this machine stops halfway. */
  async allOrNothing<R>(steps: [Offer, Args][], finish: (tx: Tx) => R): Promise<R> {
    const { what } = this.#work;
    const { refuse } = what.allOrNothing!;
    const id = `${this.#request.args[what.once!]}`;
    const { database } = this.#world;
    const { value: start } = await database.change(this.place, (rows) => {
      const done = rows.get<{ value: R }>('done', this.#work.id!);
      if (done) return done;
      const begun = rows.get<Begun>('all or nothing', id);
      if (begun?.undoing) throw new Refusal(refuse);
      if (begun) return begun;
      const attempt = rows.get<number>('attempts', id) ?? 0;
      rows.put('all or nothing', id, { attempt, undoing: false });
      this.#later(rows, { id: `undo ${id}`, kind: 'undo', what: what.name!, args: { [what.once!]: id }, attempt }, 2 * what.withinMs);
      return { attempt };
    });
    if ('value' in start) return start.value;
    const { attempt } = start;
    try {
      for (const [step, args] of steps) await this.#send(step, args, undefined, attempt);
      return await this.change((tx) => {
        const begun = tx.get<Begun>('all or nothing', id);
        if (begun?.attempt !== attempt || begun.undoing) throw new NoAnswer();
        tx.delete('all or nothing', id);
        tx.delete('tasks', `undo ${id}`);
        return finish(tx);
      });
    } catch (e) {
      const { value: done } = await database.change(this.place, (rows) => {
        const begun = rows.get<Begun>('all or nothing', id);
        if (begun?.attempt === attempt) {
          rows.put('all or nothing', id, { attempt, undoing: true });
          rows.put('tasks', `undo ${id}`, { ...rows.get<Task>('tasks', `undo ${id}`)!, due: Date.now() });
        }
        return rows.get<{ value: R }>('done', this.#work.id!);
      });
      if (done) return done.value;
      throw e instanceof NoAnswer ? new Refusal(refuse) : e;
    }
  }

  #send(offer: { name: string }, args: Args, maxAge: number | undefined, attempt = this.#request.attempt): Promise<Answer> {
    const question: Question = {
      args,
      attempt,
      near: this.place.region,
      until: this.#work.until,
      token: this.#request.token,
      rank: this.#request.rank,
    };
    if (maxAge !== undefined) question.maxAge = maxAge;
    return this.#caller.ask(offer, question);
  }

  #tx(rows: Rows): Tx {
    return {
      get: (table, key) => rows.get(table, key),
      all: (table) => rows.all(table),
      put: (table, key, value) => rows.put(table, key, value),
      delete: (table, key) => rows.delete(table, key),
      announce: (news, id, told) => {
        for (const service of this.#backend.services) {
          const follow = service.follows.find((f) => f.news.name === news.name);
          if (!follow) continue;
          const tries = Object.values(follow.needs ?? {}).map((p) => ('keepTryingMs' in p ? p.keepTryingMs : Infinity));
          const group = news.inOrderFor && { group: `${service.name}/${news.name}/${told[news.inOrderFor]}` };
          const task = { id: `${news.name}/${id}/${service.name}`, kind: 'news', what: news.name, service: service.name, args: told, ...group } as const;
          this.#later(rows, task, 0, Math.min(Infinity, ...tries));
        }
      },
      afterwards: (offer, args) => {
        const plan = this.#work.what.needs![offer.name]!;
        const id = `${this.#work.what.name}/${JSON.stringify(args)}/${this.#request.attempt}`;
        this.#later(rows, { id, kind: 'ask', what: offer.name, args }, 0, 'keepTryingMs' in plan ? plan.keepTryingMs : Infinity);
      },
    };
  }

  /** Starts the time of something that ends by itself, or starts it again. */
  #startTime(rows: Rows, { name, once, after }: Offer): void {
    const value = this.#request.args[once!];
    const args = { [once!]: value };
    this.#later(rows, { id: `after ${name}/${value}`, kind: 'after', what: name, args }, after!.ms);
  }

  #later(rows: Rows, task: Pick<Task, 'id' | 'kind' | 'what' | 'args' | 'service' | 'group'> & { attempt?: number }, ms: number, forMs = Infinity) {
    const due = Date.now() + ms;
    rows.put('tasks', task.id, { attempt: this.#request.attempt, ...task, due, until: due + forMs, tries: 0 } satisfies Task);
  }
}

export function placeOf(service: Service, args: Args, person: Person | null): Place {
  return { service: service.name, survives: service.survives, ...service.place({ customer: person?.id, ...args }) };
}
