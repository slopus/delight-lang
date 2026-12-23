import { type Answer, Caller } from './caller.ts';
import { Context, placeOf, type Begun, type Task } from './context.ts';
import { leaveLine, placeInLine } from './line.ts';
import { type Backend, MINUTE, type Offer, SECOND, type Service } from './promises.ts';
import { Rollout } from './rollout.ts';
import { type Args, Busy, NoAnswer, type Person, type Place, Refusal, type Region, type Reply, type Request, type Rows, type World } from './world.ts';

const CAPACITY = 200;
const NEWS_WITHIN = 30 * SECOND;
const REMEMBERS = 10_000;
/** How long another machine leaves a task alone that this one began. */
const LEASE = MINUTE;

/** One machine that runs one service. */
export class ServiceMachine {
  readonly #at: { backend: Backend; world: World; caller: Caller; service: Service; region: Region };
  readonly #rollout: Rollout;
  readonly #answers = new Map<string, Answer>();
  readonly #timers: ReturnType<typeof setInterval>[];
  #running = 0;

  constructor(backend: Backend, world: World, service: Service, region: Region) {
    this.#rollout = new Rollout(backend, world);
    this.#at = { backend, world, service, region, caller: new Caller(backend, world, this.#rollout) };
    const quietly = (work: Promise<unknown>) => void work.catch(() => {});
    this.#timers = [
      setInterval(() => quietly(this.#tasks()), SECOND / 4),
      setInterval(() => quietly(this.#rollout.update()), 10 * SECOND),
    ];
  }

  stop(): void {
    this.#timers.forEach(clearInterval);
  }

  /** `from` is the service that asks, as the network knows it; null for a person's device. */
  async receive(from: string | null, request: Request): Promise<Reply> {
    const { service, backend, world } = this.#at;
    const follow = service.follows.find((f) => f.news.name === request.what);
    const offer = service.offers.find((o) => o.name === request.what);
    const person = request.token === undefined ? null : world.signedIn(request.token);
    if (from === null) request = { ...request, rank: rankOf(backend, request.what), attempt: 0, maxAge: Infinity };
    this.#running++;
    try {
      if (follow && from !== null) {
        const what = { name: request.what, withinMs: NEWS_WITHIN, needs: follow.needs ?? {} };
        const work = { what, id: request.id!, until: Date.now() + NEWS_WITHIN };
        const ctx = new Context(this.#at, request, work, null);
        await follow.run(ctx, request.args);
        return { value: {}, asOf: Infinity, seen: {} };
      }
      if (!offer || !allowed(service, offer, from, person)) throw new Refusal('Not allowed');
      if (offer.ends && Date.now() >= offer.ends.at) throw new Refusal(offer.ends.say);
      this.#refuseWhenBusy(request.rank);
      return await this.#answer(offer, request, from === null ? person : null, person);
    } catch (e) {
      if (e instanceof Refusal) return { refused: e.message };
      if (e instanceof Busy) return { busy: true };
      throw e;
    } finally {
      this.#running--;
    }
  }

  async #answer(offer: Offer, request: Request, atTheDoor: Person | null, person: Person | null): Promise<Reply> {
    const { service, world, backend } = this.#at;
    const { args, attempt } = request;
    const { database } = world;
    const place = placeOf(service, args, person);
    const id = offer.once === undefined ? null : `${offer.name}/${args[offer.once]}/${attempt}`;

    if (person && offer.own) {
      const { value: own } = await database.read(place, 'newest', (rows) => offer.own!(rows, args, person.id));
      if (!own) throw new Refusal('Not allowed');
    }
    if (id !== null) {
      const { value: done } = await database.read(place, 'newest', (rows) => rows.get<{ value: Args }>('done', id));
      if (done) return { value: done.value, asOf: Infinity, seen: {} };
    }
    if (atTheDoor && offer.rate) await this.#count(offer, args, place, atTheDoor);
    if (atTheDoor && backend.line.offer === offer.name) {
      const ahead = await placeInLine(database, backend.line, args, atTheDoor.id);
      if (ahead > 0) throw new Refusal(backend.line.say(ahead));
    }

    const key = JSON.stringify([offer.name, args, offer.for.everyone ? null : person?.id]);
    const known = this.#answers.get(key);
    const oldest = Date.now() - Math.min(offer.oldMs ?? 0, request.maxAge);
    const asSeen = (answer: Answer) =>
      !offer.neverOlderThanSeen || Object.entries(answer.seen).every(([where, version]) => version >= (request.seen[where] ?? 0));
    if (offer.oldMs && known && known.asOf >= oldest && asSeen(known)) return known;

    const ctx = new Context(this.#at, request, { what: offer, id, until: Date.now() + offer.withinMs }, person);
    const value = await offer.run(ctx, args);
    const answer = { value, asOf: ctx.asOf, seen: ctx.seen };
    if (offer.oldMs) {
      if (this.#answers.size >= REMEMBERS) this.#answers.delete(this.#answers.keys().next().value!);
      this.#answers.set(key, answer);
    }
    if (person && backend.line.until === offer.name) {
      await leaveLine(database, backend.line, args, person.id).catch(() => {});
    }
    return answer;
  }

  /** The fuller the machine, the more kinds of requests it turns away. */
  #refuseWhenBusy(rank: number): void {
    const ranks = this.#at.backend.overload.stop.length;
    const room = CAPACITY * (1 - 0.1 * Math.max(0, ranks - rank));
    if (rank < ranks && this.#running > room) throw new Busy();
  }

  async #count(offer: Offer, args: Args, place: Place, person: Person): Promise<void> {
    const { atMost, perMs } = offer.rate!;
    const what = `${args[offer.once!]}`;
    await this.#at.world.database.change({ ...place, service: 'rate', key: `${offer.name}/${person.id}` }, (rows) => {
      const now = Date.now();
      for (const [key, at] of rows.all<number>('asked')) if (at <= now - perMs) rows.delete('asked', key);
      if (rows.get('asked', what) !== undefined) return;
      if ([...rows.all('asked')].length >= atMost) throw new Refusal(this.#at.backend.overload.say);
      rows.put('asked', what, now);
    });
  }

  /** Does what earlier changes left to be done. */
  async #tasks(): Promise<void> {
    const { world, service } = this.#at;
    for (const place of await world.database.due(service.name, Date.now())) {
      const { value: tasks } = await world.database.change(place, (rows) => {
        const now = Date.now();
        const groups = new Set<string>();
        const mine: Task[] = [];
        for (const [id, task] of rows.all<Task>('tasks')) {
          const waits = task.group !== undefined && groups.has(task.group);
          if (task.group) groups.add(task.group);
          if (waits || task.due > now) continue;
          rows.put('tasks', id, { ...task, due: now + LEASE, tries: task.tries + 1 });
          mine.push(task);
        }
        return mine;
      });
      for (const task of tasks) void this.#task(place, task).catch(() => {});
    }
  }

  async #task(place: Place, task: Task): Promise<void> {
    const { world } = this.#at;
    // Another machine may have ended it, and something may have started it anew.
    const current = (rows: Rows) => {
      const now = rows.get<Task>('tasks', task.id);
      return now && now.attempt === task.attempt && now.tries > 0 ? now : null;
    };
    const end = (work: (rows: Rows) => void = () => {}) =>
      world.database.change(place, (rows) => {
        work(rows);
        if (current(rows)) rows.delete('tasks', task.id);
      });
    try {
      await this.#do(place, task, end);
    } catch (e) {
      const refused = e instanceof Refusal;
      if (refused && task.kind === 'after') return void (await end());
      if (refused || Date.now() >= task.until) {
        world.callTheTeam(`${task.what} ${task.id}: ${refused ? e.message : 'no answer'}`);
        return void (await end());
      }
      await world.database.change(place, (rows) => {
        const now = current(rows);
        if (now) rows.put('tasks', task.id, { ...now, due: Date.now() + Math.min(MINUTE, SECOND * 2 ** task.tries) });
      });
    }
  }

  async #do(place: Place, task: Task, end: (work?: (rows: Rows) => void) => Promise<unknown>): Promise<void> {
    const { backend, world, caller, service } = this.#at;
    const { args, attempt, what } = task;
    const question = { args, attempt, near: place.region };
    if (task.kind === 'news') {
      const { staysInRegion } = backend.services.find((s) => s.name === task.service)!.follows.find((f) => f.news.name === what)!;
      await caller.tell(task.service!, what, { ...question, id: task.id }, NEWS_WITHIN, staysInRegion);
      await end();
    } else if (task.kind === 'ask') {
      await caller.ask({ name: what }, question);
      await end();
    } else if (task.kind === 'after') {
      const { after } = service.offers.find((o) => o.name === what)!;
      const { value: over } = await world.database.read(place, 'newest', (rows) => after!.unless(rows, args));
      if (!over) await caller.ask({ name: after!.offer }, question);
      await end();
    } else {
      const offer = service.offers.find((o) => o.name === what)!;
      const id = `${args[offer.once!]}`;
      const { value: begun } = await world.database.change(place, (rows) => {
        const begun = rows.get<Begun>('all or nothing', id)?.attempt === attempt;
        if (begun) rows.put('all or nothing', id, { attempt, undoing: true });
        return begun;
      });
      if (!begun) return void (await end());
      for (const step of [...offer.allOrNothing!.steps].reverse()) {
        const { undoneBy } = backend.services.flatMap((s) => s.offers).find((o) => o.name === step)!;
        await caller.ask({ name: undoneBy! }, question);
      }
      await end((rows) => {
        if (rows.get<Begun>('all or nothing', id)?.attempt !== attempt) return;
        rows.delete('all or nothing', id);
        rows.put('attempts', id, attempt + 1);
      });
    }
  }
}

function allowed(service: Service, offer: Offer, from: string | null, person: Person | null): boolean {
  if (from !== null) return from === service.name || !!offer.for.services?.includes(from);
  return !!offer.for.everyone || (person !== null && offer.for.people === person.kind);
}

const rankOf = (backend: Backend, offer: string) => {
  const rank = backend.overload.stop.findIndex((names) => names.includes(offer));
  return rank < 0 ? Infinity : rank;
};
