// A small actor runtime: actors live in one process, are created by their key
// on first use, and keep what they save in a store.

export interface Store {
  read(key: string): unknown;
  list(prefix: string): Iterable<[key: string, value: unknown]>;
  /** Writes everything or nothing; `undefined` removes a key. */
  commit(writes: Map<string, unknown>): void;
}

export interface Policy {
  restarts: { times: number; withinMs: number };
  mailbox: { max: number; full: 'refuse' | 'drop oldest' };
  sleepAfterMs: number;
}

export interface Kind<A = unknown> {
  new (context: Context): A;
  readonly kind: string;
  /** Messages that are saved until they have been handled. */
  readonly reliable?: readonly string[];
  readonly policy?: Partial<Policy>;
}

type Handler = (content: any) => unknown;
type MessageOf<A> = { [M in keyof A]: A[M] extends Handler ? M : never }[keyof A] & string;
type ContentOf<A, M extends keyof A> = A[M] extends (content: infer C) => unknown ? C : never;
type AnswerOf<A, M extends keyof A> = A[M] extends (content: any) => infer R ? Awaited<R> : never;

interface Mail {
  message: string;
  content?: unknown;
  /** Where the store keeps it, when it must not be lost. */
  id?: string;
  answer?: (answer: any) => void;
}

/** What a message changes. Nothing of it happens until the message is done. */
interface Draft {
  writes: Map<string, unknown>;
  effects: (() => void)[];
  alarms: Alarms;
}

type Alarms = Record<string, { time: number; saved: boolean }>;

interface Saved {
  state: unknown;
  alarms: Alarms;
}

interface Cell {
  id: string;
  key: string;
  kind: Kind;
  policy: Policy;
  mailbox: Mail[];
  alarms: Alarms;
  /** Absent while it sleeps. */
  actor?: Actor<unknown, unknown> | undefined;
  running: boolean;
  gaveUp: boolean;
  failures: number[];
  timer?: NodeJS.Timeout;
}

interface Context {
  system: System<any>;
  cell: Cell;
  state: unknown;
}

const LONGEST_TIMEOUT = 2 ** 31 - 1;

/** The result of `work`, or undefined when it fails or takes longer. */
export function within<T>(ms: number, work: Promise<T>): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms, undefined);
    const done = (result?: T) => {
      clearTimeout(timer);
      resolve(result);
    };
    work.then(done, () => done());
  });
}

export abstract class Actor<State, Env> {
  readonly key: string;
  state: State;
  draft!: Draft;
  readonly #system: System<Env>;
  readonly #cell: Cell;

  constructor({ system, cell, state }: Context) {
    this.key = cell.key;
    this.#system = system;
    this.#cell = cell;
    this.state = (state as State | undefined) ?? this.initial();
  }

  protected abstract initial(): State;

  protected get env(): Env {
    return this.#system.env;
  }

  protected send<A, M extends MessageOf<A>>(kind: Kind<A>, key: string, message: M, content: ContentOf<A, M>): void {
    this.#system.post(this.draft, kind, key, message, content);
  }

  protected ask<A, M extends MessageOf<A>>(kind: Kind<A>, key: string, message: M, content: ContentOf<A, M>, ms: number) {
    return this.#system.ask(kind, key, message, content, ms);
  }

  /** Something to do outside once this message is done; it may be lost. */
  protected tell(effect: () => void): void {
    this.draft.effects.push(() => {
      try {
        effect();
      } catch {}
    });
  }

  protected publish<A, M extends MessageOf<A>>(topic: string, _kind: Kind<A>, message: M, content: ContentOf<A, M>): void {
    this.draft.effects.push(() => this.#system.publish(topic, { message, content }));
  }

  protected subscribe(topic: string): void {
    this.draft.effects.push(() => this.#system.subscribe(topic, this.#cell));
  }

  protected unsubscribe(topic: string): void {
    this.draft.effects.push(() => this.#system.unsubscribe(topic, this.#cell));
  }

  /** Calls the method `name` at `time`; unless `saved`, only if it is still awake. */
  protected alarm(name: keyof this & string, time: number, { saved = true } = {}): void {
    this.draft.alarms[name] = { time, saved };
  }
}

export class System<Env> {
  readonly env: Env;
  readonly #store: Store;
  readonly #usual: Policy;
  readonly #onGiveUp: (kind: string, key: string, error: unknown) => void;
  readonly #cells = new Map<string, Cell>();
  readonly #topics = new Map<string, Map<string, Cell>>();
  #lastMail = 0;
  #closed = false;

  constructor(options: {
    env: Env;
    store: Store;
    kinds: Kind[];
    usual: Policy;
    onGiveUp(kind: string, key: string, error: unknown): void;
  }) {
    this.env = options.env;
    this.#store = options.store;
    this.#usual = options.usual;
    this.#onGiveUp = options.onGiveUp;
    const kinds = new Map(options.kinds.map((k) => [k.kind, k]));
    const cellAt = (path: string): Cell => {
      const [, kind, key] = path.split('/').map(decodeURIComponent);
      return this.#cell(kinds.get(kind!)!, key!);
    };
    for (const [path, saved] of this.#store.list('state/')) cellAt(path).alarms = (saved as Saved).alarms;
    for (const [id, mail] of [...this.#store.list('mail/')].sort(([a], [b]) => (a < b ? -1 : 1))) {
      this.#lastMail = Math.max(this.#lastMail, Number(id.split('/')[3]));
      cellAt(id).mailbox.push({ ...(mail as Mail), id });
    }
    for (const cell of this.#cells.values()) void this.#run(cell);
  }

  /** Sends from outside the actors. */
  send<A, M extends MessageOf<A>>(kind: Kind<A>, key: string, message: M, content: ContentOf<A, M>): void {
    const draft: Draft = { writes: new Map(), effects: [], alarms: {} };
    this.post(draft, kind, key, message, content);
    this.#commit(draft);
  }

  post(draft: Draft, kind: Kind, key: string, message: string, content: unknown): void {
    const mail: Mail = { message, content };
    if (kind.reliable?.includes(message)) {
      mail.id = `mail/${idOf(kind, key)}/${String(++this.#lastMail).padStart(12, '0')}`;
      draft.writes.set(mail.id, { message, content });
    }
    draft.effects.push(() => this.#deliver(this.#cell(kind, key), mail));
  }

  /** The answer, or undefined when none comes in time. */
  ask<A, M extends MessageOf<A>>(
    kind: Kind<A>,
    key: string,
    message: M,
    content: ContentOf<A, M>,
    ms: number,
  ): Promise<AnswerOf<A, M> | undefined> {
    const cell = this.#cell(kind, key);
    return within(ms, new Promise((answer) => this.#deliver(cell, { message, content, answer })));
  }

  publish(topic: string, mail: Mail): void {
    for (const { kind, key } of this.#topics.get(topic)?.values() ?? []) this.#deliver(this.#cell(kind, key), { ...mail });
  }

  subscribe(topic: string, cell: Cell): void {
    this.#topics.set(topic, (this.#topics.get(topic) ?? new Map()).set(cell.id, cell));
  }

  unsubscribe(topic: string, cell: Cell): void {
    const cells = this.#topics.get(topic);
    if (cells?.delete(cell.id) && cells.size === 0) this.#topics.delete(topic);
  }

  /** Lets an actor that gave up go on. */
  resume(kind: Kind, key: string): void {
    const cell = this.#cell(kind, key);
    cell.gaveUp = false;
    cell.failures = [];
    void this.#run(cell);
  }

  /** Stops everything at once. A new system goes on from the store. */
  close(): void {
    this.#closed = true;
    for (const cell of this.#cells.values()) clearTimeout(cell.timer);
  }

  #cell(kind: Kind, key: string): Cell {
    const id = idOf(kind, key);
    let cell = this.#cells.get(id);
    if (!cell) {
      const policy = { ...this.#usual, ...kind.policy };
      cell = { id, key, kind, policy, mailbox: [], alarms: {}, running: false, gaveUp: false, failures: [] };
      this.#cells.set(id, cell);
    }
    return cell;
  }

  #deliver(cell: Cell, mail: Mail): void {
    const { max, full } = cell.policy.mailbox;
    if (!mail.id) {
      if (cell.gaveUp) return mail.answer?.(undefined);
      if (cell.mailbox.length >= max) {
        if (full === 'refuse') return mail.answer?.(undefined);
        cell.mailbox.shift()!.answer?.(undefined);
      }
    }
    cell.mailbox.push(mail);
    void this.#run(cell);
  }

  /** Handles what waits, one at a time: alarms that are due first, then the mailbox. */
  async #run(cell: Cell): Promise<void> {
    if (cell.running) return;
    cell.running = true;
    clearTimeout(cell.timer);
    while (!cell.gaveUp && !this.#closed) {
      const [alarm] = nextAlarm(cell);
      if (alarm && alarm.time <= Date.now()) await this.#handle(cell, { message: alarm.name }, alarm.name);
      else if (cell.mailbox.length) await this.#handle(cell, cell.mailbox.shift()!);
      else break;
    }
    cell.running = false;
    if (!cell.gaveUp && !this.#closed) this.#rest(cell);
  }

  async #handle(cell: Cell, mail: Mail, alarm?: string): Promise<void> {
    const draft: Draft = { writes: new Map(), effects: [], alarms: { ...cell.alarms } };
    if (alarm) delete draft.alarms[alarm];
    let answer: unknown;
    try {
      cell.actor ??= this.#wake(cell);
      cell.actor.draft = draft;
      answer = await (cell.actor as unknown as Record<string, Handler>)[mail.message]!(mail.content);
      const alarms = Object.fromEntries(Object.entries(draft.alarms).filter(([, a]) => a.saved));
      draft.writes.set(`state/${cell.id}`, { state: cell.actor.state, alarms } satisfies Saved);
      if (mail.id) draft.writes.set(mail.id, undefined);
      if (this.#closed) return;
      this.#store.commit(draft.writes);
    } catch (error) {
      if (!alarm) cell.mailbox.unshift(mail);
      return this.#failed(cell, error);
    }
    cell.alarms = draft.alarms;
    for (const effect of draft.effects) effect();
    mail.answer?.(answer);
  }

  /** Forgets what was not saved. The message is tried again, unless it failed too often. */
  #failed(cell: Cell, error: unknown): void {
    this.#sleep(cell);
    const { times, withinMs } = cell.policy.restarts;
    cell.failures = [...cell.failures.filter((at) => at > Date.now() - withinMs), Date.now()];
    if (cell.failures.length <= times) return;
    cell.gaveUp = true;
    for (const mail of cell.mailbox) mail.answer?.(undefined);
    cell.mailbox = cell.mailbox.filter((mail) => mail.id);
    for (const topic of this.#topics.keys()) this.unsubscribe(topic, cell);
    // Nobody needs to hear of an actor that was never meant to start again.
    if (times > 0) this.#onGiveUp(cell.kind.kind, cell.key, error);
  }

  #commit({ writes, effects }: Draft): void {
    this.#store.commit(writes);
    for (const effect of effects) effect();
  }

  #wake(cell: Cell): Actor<unknown, unknown> {
    const saved = this.#store.read(`state/${cell.id}`) as Saved | undefined;
    return new cell.kind({ system: this, cell, state: saved?.state }) as Actor<unknown, unknown>;
  }

  #sleep(cell: Cell): void {
    cell.actor = undefined;
    cell.alarms = Object.fromEntries(Object.entries(cell.alarms).filter(([, a]) => a.saved));
  }

  /** Waits for the next alarm, or falls asleep. */
  #rest(cell: Cell): void {
    const alarms = nextAlarm(cell);
    const wait = (ms: number, then: () => void) => {
      cell.timer = setTimeout(then, Math.min(Math.max(ms, 0), LONGEST_TIMEOUT));
    };
    const untilAlarm = alarms[0] ? alarms[0].time - Date.now() : Infinity;
    const { sleepAfterMs } = cell.policy;
    if (cell.actor && untilAlarm > sleepAfterMs && alarms.every((a) => a.saved)) {
      wait(sleepAfterMs, () => {
        this.#sleep(cell);
        this.#rest(cell);
      });
    } else if (alarms[0]) {
      wait(untilAlarm, () => void this.#run(cell));
    } else if (!cell.actor) {
      this.#cells.delete(cell.id);
    }
  }
}

function idOf(kind: Kind, key: string): string {
  return `${kind.kind}/${encodeURIComponent(key)}`;
}

function nextAlarm(cell: Cell) {
  return Object.entries(cell.alarms)
    .map(([name, alarm]) => ({ name, ...alarm }))
    .sort((a, b) => a.time - b.time);
}
