import type { Calendar, Span } from './calendar.ts';
import { fits, type Facts, type Given, type Shapes } from './shapes.ts';
import { Refused, type Entry, type World } from './world.ts';

export interface Person {
  name: string;
  address: string | ((facts: Facts) => string);
}

export interface Service {
  name: string;
  tries: number;
  apart: Span;
  /** Who knows whether a call worked, when asking twice is not safe. */
  ifUnsure?: Person;
}

/** What happens while nobody answers. Each time counts from the one before. */
export type Patience = (
  | { after: Span; remind: Person }
  | { after: Span; turnTo: Person }
  | { after: Span; handTo: Person }
  | { after: Span; end: string }
  | { after: Span; giveUp: true }
)[];

export interface Undo {
  do: string;
  unless?: (ended: number) => boolean;
}

interface Work<S extends Shapes> {
  gives?: S;
  undo?: Undo;
}

export interface ServiceStep<S extends Shapes = Shapes> extends Work<S> {
  name: string;
  by: Service;
  ifItFails: Person;
}

/** Something a person has to do or answer. `null` as an answer means that it did not happen. */
export interface Task {
  id: string;
  to: Person;
  text: string;
  gives: Shapes;
  check: boolean;
}

export interface Definition {
  calendar: Calendar;
  parties: (Person | Service)[];
  run(flow: Flow): Promise<void>;
  tellReason(flow: Flow, reason: string): Promise<void>;
  undoStuck: { after: Span; handTo: Person };
  /** When to say that a process is still open. */
  tooLong: { due(facts: Facts): number; tell(flow: Flow): Promise<void> };
  /** `done` are the steps to do again, as they were when the change began. */
  changes: Record<string, (flow: Flow, facts: Facts, done: Entry[]) => Promise<void>>;
  renamed: Record<string, string>;
}

class Ended extends Error {}

/** Ordinary work stops when the process ends. A change is finished first, and the ending itself goes on. */
type Mode = 'work' | 'change' | 'ending';

interface Waiter {
  due: (() => number) | undefined;
  check(): void;
}

/** What the journal says, and who is waiting for what. A restart makes a new one. */
export class Run {
  readonly id: string;
  readonly world: World;
  readonly definition: Definition;
  readonly tasks = new Map<string, Task>();
  readonly parts: string[] = [];
  readonly undos = new Map<string, Undo>();
  readonly facts: Facts = {};
  readonly counts = new Map<string, number>();
  entries: Entry[] = [];
  ending = false;
  final = false;
  changing: Promise<void> | undefined;
  readonly #waiters = new Set<Waiter>();
  readonly #flow: Flow;

  constructor(id: string, world: World, definition: Definition) {
    this.id = id;
    this.world = world;
    this.definition = definition;
    this.#flow = new Flow(this, '', 'work');
  }

  /** Begins, or goes on from what the journal says. */
  async start(request: Facts): Promise<void> {
    const { definition } = this;
    for (const entry of await this.world.journal.read()) {
      const [name] = entry.key.split(/[/#]/, 1);
      const now = definition.renamed[name!];
      this.#apply(now ? { ...entry, key: now + entry.key.slice(name!.length) } : entry);
    }
    if (!this.entries.length) await this.write({ key: 'request', what: 'done', facts: request });
    this.ending = (this.ended ?? this.find('over')) !== undefined;
    if (this.find('over')) return;
    this.changing = this.#unfinishedChange();
    const over = () => this.find('over');
    void this.when(over, () => definition.tooLong.due(this.facts), true).then((entry) => {
      if (!entry) return definition.tooLong.tell(new Flow(this, 'too long/', 'ending'));
    });
    const told = this.when(() => this.ended ?? over(), undefined, true).then(async (entry) => {
      if (entry!.key === 'ended') await definition.tellReason(new Flow(this, 'ending/', 'ending'), entry!.text!);
    });
    try {
      await definition.run(this.#flow);
    } catch (e) {
      if (!(e instanceof Ended)) throw e;
      await told;
      await this.changing;
      await new Flow(this, 'ending/', 'ending').undo(this.#undoable());
    }
    this.ending = true;
    await this.write({ key: 'over', what: 'done' });
  }

  /** Lets everything that waits look again, at the time it is now. */
  wake(): void {
    for (const waiter of [...this.#waiters]) waiter.check();
  }

  /** When to call `wake` next, if nothing else happens. */
  nextDue(): number | undefined {
    const dues = [...this.#waiters].flatMap(({ due }) => (due ? [due()] : []));
    return dues.length ? Math.min(...dues) : undefined;
  }

  async answer(id: string, by: string, facts: Facts | null): Promise<boolean> {
    const task = this.tasks.get(id);
    if (!task || task.to.name !== by) return false;
    if (facts === null ? !task.check : !fits(task.gives, facts)) return false;
    this.tasks.delete(id);
    await this.write(facts ? { key: id, what: 'done', by, facts, id } : { key: id, what: 'failed', by });
    return true;
  }

  async report(event: string, by: string): Promise<void> {
    // What arrives after the end is written down, and changes nothing.
    const key = `${this.ending ? 'late' : 'event'}/${event}`;
    if (!this.find(key)) await this.write({ key, what: 'done', by, id: key });
  }

  /** Starts a change that goes on beside the process. One at a time. */
  async change(name: string, facts: Facts, steps: string[] = []): Promise<boolean> {
    if (this.changing || this.ending || this.final) return false;
    const key = `change/${name}/${this.entries.filter((e) => e.what === 'begun' && e.key.startsWith('change/')).length + 1}`;
    const begun = this.write({ key, what: 'begun', facts, redone: steps.flatMap((step) => this.find(step) ?? []) });
    this.changing = begun.then((entry) => this.#change(entry));
    await begun;
    return true;
  }

  isUnderWay(step: string): boolean {
    return !this.find(step) && this.hasBegun(step);
  }

  hasBegun(step: string): boolean {
    return this.entries.some((e) => e.key === step || e.key.startsWith(`${step}/`));
  }

  async end(reason: string): Promise<boolean> {
    if (this.ending || this.final) return false;
    this.ending = true;
    await this.write({ key: 'ended', what: 'done', text: reason });
    return true;
  }

  get ended(): Entry | undefined {
    return this.find('ended');
  }

  find(key: string, what: Entry['what'] = 'done'): Entry | undefined {
    return this.entries.findLast((e) => e.key === key && e.what === what);
  }

  async write(entry: Omit<Entry, 'at'>): Promise<Entry> {
    const written = { ...entry, at: this.world.now() };
    await this.world.journal.append(written);
    this.#apply(written);
    this.wake();
    return written;
  }

  /** Waits until `ready` has a value, or until it is `due`. Rejects when the process ends, unless it is `lasting`. */
  when<T>(ready: () => T | undefined, due?: () => number, lasting = false): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        due,
        check: () => {
          const value = ready();
          if (value !== undefined) resolve(value);
          else if (this.ended && !lasting) reject(new Ended());
          else if (due && this.world.now() >= due()) resolve(undefined);
          else return;
          this.#waiters.delete(waiter);
        },
      };
      this.#waiters.add(waiter);
      waiter.check();
    });
  }

  #apply(entry: Entry): void {
    this.entries.push(entry, ...(entry.what === 'done' ? (entry.redone ?? []) : []));
    // What is found out inside a part with a prefix, such as one of several claims, is known only there.
    if (entry.what !== 'done' || (entry.key.includes('/') && !entry.redone)) return;
    // A plain yes or no decides how it goes on, and is no fact about the case.
    const { yes, ...facts } = entry.facts ?? {};
    Object.assign(this.facts, facts);
  }

  #unfinishedChange(): Promise<void> | undefined {
    const begun = this.entries.find((e) => e.what === 'begun' && /^change\/[^/]+\/\d+$/.test(e.key) && !this.find(e.key));
    return begun && this.#change(begun);
  }

  async #change({ key, facts, redone }: Entry): Promise<void> {
    await this.definition.changes[key.split('/')[1]!]!(new Flow(this, `${key}/`, 'change'), facts!, redone!);
    this.changing = undefined;
    await this.write({ key, what: 'done' });
  }

  /** Everything done that can be undone, the latest first. */
  #undoable(): [Entry, Undo][] {
    const latest = this.entries.filter((e) => e.what === 'done' && this.undos.has(e.key) && e === this.find(e.key));
    return latest.reverse().map((e) => [e, this.undos.get(e.key)!]);
  }
}

/** What a process is written with. Every method does its work once, and after a restart returns what it returned before. */
export class Flow {
  readonly #run: Run;
  readonly #prefix: string;
  readonly #mode: Mode;

  constructor(run: Run, prefix: string, mode: Mode) {
    this.#run = run;
    this.#prefix = prefix;
    this.#mode = mode;
  }

  get facts(): Facts {
    return this.#run.facts;
  }

  /** Whether the process went by `step` before that step was added, and is at `next` already. */
  isPast(step: string, next: string): boolean {
    return !this.#run.hasBegun(step) && this.#run.hasBegun(next);
  }

  inside(name: string): Flow {
    return new Flow(this.#run, `${this.#prefix}${name}/`, this.#mode);
  }

  async part(name: string, work: () => Promise<void>, deadline?: { due: () => number; end: string }): Promise<void> {
    const key = this.#key(name);
    const { parts } = this.#run;
    let over = this.#run.find(key) !== undefined;
    // The work still runs when it is too late, up to where it was, to find out what must be undone.
    if (deadline && !over && this.#run.world.now() >= deadline.due()) await this.#run.end(deadline.end);
    parts.push(name);
    if (deadline && !over) {
      this.#run.when(() => over || undefined, deadline.due).then(
        (finished) => finished ?? this.#run.end(deadline.end),
        () => {},
      );
    }
    try {
      await work();
      if (!over) await this.#run.write({ key, what: 'done' });
    } finally {
      over = true;
      parts.splice(parts.lastIndexOf(name), 1);
    }
  }

  async noWayBack(): Promise<void> {
    if (this.#run.ending) await this.#run.when(() => undefined);
    this.#run.final = true;
    if (!this.#run.find('no way back')) await this.#run.write({ key: 'no way back', what: 'done' });
  }

  async end(reason: string): Promise<never> {
    await this.#run.end(reason);
    await this.#run.when(() => undefined);
    throw new Ended();
  }

  async all<T>(work: Promise<T>[]): Promise<T[]> {
    const results = await Promise.allSettled(work);
    return results.map((r) => {
      if (r.status === 'rejected') throw r.reason;
      return r.value;
    });
  }

  async tell(name: string, person: Person, text: () => string): Promise<void> {
    const key = this.#key(name);
    if (this.#run.find(key, 'told')) return;
    this.#goOn();
    // Once the process has ended, nobody wants to hear how a change went.
    if (this.#mode === 'change' && this.#run.ended) return;
    await this.#send(key, person, text());
  }

  async task<S extends Shapes>(name: string, work: Work<S> & { by: Person; patience: Patience }): Promise<Given<S>> {
    const key = this.#key(name);
    const done = await this.#assign(key, work.by, `Please ${name}.`, work.gives ?? {}, work.patience);
    return this.#finish(key, done!, work.undo);
  }

  async ask<S extends Shapes>(
    name: string,
    person: Person,
    text: () => string,
    { gives, patience }: { gives: S; patience: Patience },
  ): Promise<Given<S> | undefined> {
    const done = await this.#assign(this.#key(name), person, text, gives, patience);
    return done?.facts as Given<S> | undefined;
  }

  async call<S extends Shapes>({ name, by, gives, undo, ifItFails }: ServiceStep<S>): Promise<Given<S>> {
    const key = this.#key(name);
    let done = this.#run.find(key);
    if (!done && !this.#run.find(key, 'begun')) done = await this.#attempt(key, by, name, gives);
    done ??= (await this.#assign(key, ifItFails, `Please ${name}. ${by.name} could not.`, gives ?? {}))!;
    return this.#finish(key, done, undo);
  }

  /** Does a step that is done a second time, with other facts. `undefined` when it fails. */
  async again({ name, by, gives }: ServiceStep, facts: Facts): Promise<Entry | undefined> {
    const key = this.#key(name);
    return this.#run.find(key) ?? (await this.#attempt(key, by, name, gives, facts));
  }

  /** From now on these facts hold, and the steps count as done in this way. */
  async changed(facts: Facts, redone: Entry[] = []): Promise<void> {
    const key = this.#key('changed');
    const steps = redone.map((e) => ({ ...e, key: e.key.slice(this.#prefix.length) }));
    if (!this.#run.find(key)) await this.#run.write({ key, what: 'done', facts: Object.assign({}, facts, ...steps.map((e) => e.facts)), redone: steps });
  }

  async waitFor(event: string, { undo, patience }: { undo?: Undo; patience: Patience }): Promise<void> {
    const key = this.#key(`wait for ${event}`);
    const happened = () => this.#run.find(`event/${event}`);
    let done = this.#run.find(key);
    if (!done) {
      const { by, id } = (await this.#patiently(key, `We are waiting: ${event}.`, patience, undefined, happened))!;
      done = this.#run.find(key) ?? (await this.#run.write({ key, what: 'done', by: by!, id: id! }));
    }
    this.#finish(key, done, undo);
  }

  async waitUntil(name: string, due: () => number): Promise<void> {
    const key = this.#key(name);
    if (this.#run.find(key)) return;
    await this.#wait(() => undefined, due);
    await this.#run.write({ key, what: 'done' });
  }

  async every(span: Span, event: string, most: { times: number; handTo: Person }, work: () => Promise<unknown>): Promise<void> {
    const key = this.#key(`until ${event}`);
    const happened = () => this.#run.find(`event/${event}`);
    const { calendar } = this.#run.definition;
    const begun = await this.#begin(key);
    for (let round = 1; round <= most.times; round++) {
      const charged = this.#run.find(`${key}/round ${round}`);
      if (!charged) {
        if (await this.#wait(happened, () => calendar.add(begun.at, { ...span, count: span.count * round }))) return;
        await this.#run.write({ key: `${key}/round ${round}`, what: 'done' });
      }
      await work();
    }
    const last = { ...span, count: span.count * (most.times + 1) };
    await this.#patiently(key, `We are waiting: ${event}.`, [{ after: last, handTo: most.handTo }], undefined, happened);
  }

  /** Undoes one after the other. Whoever did it undoes it. */
  async undo(done: [Entry, Undo][]): Promise<void> {
    const { definition, ended } = this.#run;
    const { handTo } = definition.undoStuck;
    for (const [{ key: step, by, id }, undo] of done) {
      if (ended && undo.unless?.(ended.at)) continue;
      const key = this.#key(`undo ${step}`);
      if (this.#run.find(key)) continue;
      const party = definition.parties.find((p) => p.name === by)!;
      const text = `Please ${undo.do}.`;
      if (!('tries' in party)) await this.#assign(key, party, text, {}, [definition.undoStuck]);
      else if (this.#run.find(key, 'begun') || !(await this.#attempt(key, party, undo.do, {}, this.facts, id))) {
        await this.#assign(key, handTo, text, {});
      }
    }
  }

  /** The second time a name is used, such as after going back, it is another piece of work. */
  #key(name: string): string {
    const key = this.#prefix + name;
    const count = (this.#run.counts.get(key) ?? 0) + 1;
    this.#run.counts.set(key, count);
    return count === 1 ? key : `${key}#${count}`;
  }

  get #lasting(): boolean {
    return this.#mode !== 'work';
  }

  #goOn(): void {
    if (this.#run.ended && !this.#lasting) throw new Ended();
  }

  #wait<T>(ready: () => T | undefined, due?: () => number, lasting = this.#lasting): Promise<T | undefined> {
    return this.#run.when(ready, due, lasting);
  }

  async #begin(key: string): Promise<Entry> {
    const begun = this.#run.find(key, 'begun');
    if (begun) return begun;
    this.#goOn();
    return this.#run.write({ key, what: 'begun' });
  }

  #finish<S extends Shapes>(key: string, done: Entry, undo: Undo | undefined): Given<S> {
    if (undo) this.#run.undos.set(key, undo);
    return (done.facts ?? {}) as Given<S>;
  }

  async #send(key: string, person: Person, text: string): Promise<void> {
    if (this.#run.find(key, 'told')) return;
    const to = typeof person.address === 'string' ? person.address : person.address(this.facts);
    await this.#run.world.send({ id: `${this.#run.id}/${key}`, to, text });
    await this.#run.write({ key, what: 'told', by: person.name, text });
  }

  /** Asks a person. Without patience it waits for as long as the process may take. */
  async #assign(
    key: string,
    to: Person,
    text: string | (() => string),
    gives: Shapes,
    patience: Patience = [],
    { check = false, lasting = this.#lasting } = {},
  ): Promise<Entry | undefined> {
    const closed = this.#run.find(key) ?? this.#run.find(key, 'failed');
    if (closed) return closed.by === undefined ? undefined : closed;
    const words = typeof text === 'string' ? text : (this.#run.find(`${key}/asked`, 'told')?.text ?? text());
    const task: Task = { id: key, to, text: words, gives, check };
    return this.#patiently(key, words, patience, task, () => this.#run.find(key, 'failed'), lasting);
  }

  async #patiently(
    key: string,
    text: string,
    patience: Patience,
    task: Task | undefined,
    happened: () => Entry | undefined,
    lasting = this.#lasting,
  ): Promise<Entry | undefined> {
    const { tasks, definition } = this.#run;
    const begun = lasting ? (this.#run.find(key, 'begun') ?? (await this.#run.write({ key, what: 'begun' }))) : await this.#begin(key);
    const ready = () => this.#run.find(key) ?? happened();
    const open = async (to: Person, name: string) => {
      task = { ...(task ?? { id: key, text, gives: {}, check: false }), to };
      await this.#send(`${key}/${name}`, to, text);
      if (!ready()) tasks.set(key, task);
    };
    try {
      if (task) await open(task.to, 'asked');
      let due = begun.at;
      for (const [i, step] of patience.entries()) {
        due = definition.calendar.add(due, step.after);
        const at = due;
        const answer = await this.#wait(ready, () => at, lasting);
        if (answer) return answer;
        // An answer that is being written down came in time.
        if (task && !tasks.has(key)) break;
        if ('remind' in step) await this.#send(`${key}/${i + 1}`, step.remind, `Reminder: ${text}`);
        else if ('turnTo' in step) await open(step.turnTo, `${i + 1}`);
        else if ('handTo' in step) await open(step.handTo, `${i + 1}`);
        else if ('end' in step) return await this.end(step.end);
        else {
          tasks.delete(key);
          await this.#run.write({ key, what: 'done' });
          return undefined;
        }
      }
      return await this.#wait(ready, undefined, lasting);
    } finally {
      tasks.delete(key);
    }
  }

  /** Asks a service, several times if it must. `undefined` when it failed. */
  async #attempt(
    key: string,
    service: Service,
    what: string,
    gives: Shapes = {},
    facts: Facts = this.facts,
    undoes?: string,
  ): Promise<Entry | undefined> {
    let unsure = false;
    for (let n = 1; n <= service.tries; n++) {
      const attempt = `${key}/try ${n}`;
      const failed = this.#run.find(attempt, 'failed');
      if (failed) {
        unsure = failed.text === 'nobody knows';
        continue;
      }
      const before = this.#run.find(`${key}/try ${n - 1}`, 'failed');
      const asked = this.#run.find(attempt, 'begun');
      if (!asked) {
        // While nobody knows whether it worked, it goes on trying even if the process ends.
        if (before) await this.#wait(() => undefined, () => this.#run.definition.calendar.add(before.at, service.apart), this.#lasting || unsure);
        else this.#goOn();
        await this.#run.write({ key: attempt, what: 'begun' });
      }
      const id = `${this.#run.id}/${service.ifUnsure ? attempt : key}`;
      unsure = asked !== undefined;
      if (!asked || !service.ifUnsure) {
        try {
          const given = await this.#run.world.call({ id, service: service.name, what, facts: { ...facts }, undoes });
          if (!fits(gives, given)) throw new Error(`${service.name} answered something else`);
          return await this.#run.write({ key, what: 'done', by: service.name, facts: given, id });
        } catch (e) {
          unsure = !(e instanceof Refused);
        }
      }
      if (unsure && service.ifUnsure) {
        const question = `Did this work? ${service.name}: ${what}`;
        const known = await this.#assign(attempt, service.ifUnsure, question, gives, [], { check: true, lasting: true });
        if (known?.what === 'done') return this.#run.write({ key, what: 'done', by: service.name, facts: known.facts!, id });
        unsure = false;
      } else {
        await this.#run.write({ key: attempt, what: 'failed', ...(unsure && { text: 'nobody knows' }) });
      }
    }
    return undefined;
  }
}
