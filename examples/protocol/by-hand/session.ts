import { Broken, type Connection, FRAME, type Frame, frameSize, need, RateLimit, REASON, type Reason } from './connection.ts';
import { limits, messageNames, messages, messageSpec, type MessageFrom, type MessageName, type Side, type StageName, stageSpec } from './protocol.ts';

export type ClosedBecause = 'finished' | 'lost' | 'broken' | 'noCommonVersion' | 'timeUp' | 'unreachable';

/** Something the program may not do now. */
export class NotAllowed extends Error {}

interface Waiting {
  frame: Frame;
  rank: number;
  /** Nothing passes what changes the stage. */
  changesStage: boolean;
  message?: { name: MessageName; body: any };
  onSent?: () => void;
}

interface Latest {
  frame: Frame;
  name: MessageName;
  sentAt: number | null;
}

interface Events<From extends Side> {
  message(message: MessageFrom<From>): void;
  /** A frame that belongs to a request. */
  request(frame: Frame): void;
  /** The connection is there again, or gone. */
  connected(on: boolean): void;
  entered(stage: StageName): void;
  closed(because: ClosedBecause): void;
  /** Closed, and nothing is left to send. */
  over?(): void;
  /** More is waiting than allowed. */
  overflow(): void;
}

export const RANK = { first: 0, normal: 1, last: 2 };
const RESEND_MS = 1_000;
const RECEIVE_WINDOW_MS = 10_000;

/**
 * One side of a session, which may outlast many connections: the stage, and messages that
 * arrive as promised.
 */
export class Session<Mine extends Side> {
  readonly #side: Mine;
  readonly #events: Events<Exclude<Side, Mine>>;
  #connection: Connection | null = null;
  #version = 0;

  #stage: StageName = 'greeting';
  #stagesEntered = 1;
  #stageClock: NodeJS.Timeout | undefined;

  #waiting: Waiting[] = [];
  #unconfirmed = new Map<number, { item: Waiting; sentAt: number }>();
  #lastPlace = 0;
  #received = 0;
  #early = new Map<number, Frame>();

  #latest = new Map<string, Latest>();
  #lastLoose = 0;
  #newest = new Map<string, number>();

  #sending = new Map<MessageName, RateLimit>();
  #receiving = new Map<MessageName, RateLimit>();
  #wake: NodeJS.Timeout | undefined;
  #resend: NodeJS.Timeout | undefined;

  constructor(side: Mine, events: Events<Exclude<Side, Mine>>) {
    this.#side = side;
    this.#events = events;
  }

  get stage(): StageName {
    return this.#stage;
  }

  get version(): number {
    return this.#version;
  }

  /** The last place up to which everything has arrived. */
  get received(): number {
    return this.#received;
  }

  /** Goes on over a new connection, whose other end has everything up to `confirmed`. */
  attach(connection: Connection, confirmed: number, version: number): void {
    this.#connection = connection;
    this.#version = version;
    this.#confirm(confirmed);
    for (const sent of this.#unconfirmed.values()) sent.sentAt = -Infinity;
    for (const latest of this.#latest.values()) if (latest.sentAt !== null) latest.sentAt = -Infinity;
    this.#sendAgain();
    this.#resend = setInterval(() => this.#sendAgain(), RESEND_MS);
    this.#startStageClock();
    this.#events.connected(true);
    this.#pump();
  }

  detach(): void {
    if (!this.#connection) return;
    this.#connection = null;
    clearInterval(this.#resend);
    clearTimeout(this.#stageClock);
    clearTimeout(this.#wake);
    this.#events.connected(false);
  }

  send(message: MessageFrom<Mine>): void {
    const { name, body } = message as { name: MessageName; body: any };
    const to = stageSpec(this.#stage)[this.#side][name];
    if (to === undefined) throw new NotAllowed(`${name} in ${this.#stage}`);
    const spec = messageSpec(name);
    const frame = { stage: this.#stagesEntered, number: spec.number, body: spec.body.write(body) };
    if (spec.arrives === 'all') {
      this.enqueue({
        frame: { type: FRAME.message, ...frame },
        rank: RANK[spec.priority ?? 'normal'],
        changesStage: to !== null,
        message: { name, body },
      });
      if (to) this.enter(to);
      return;
    }
    if (this.#version < (spec.since ?? 1)) return;
    const loose = { type: FRAME.loose, ...frame };
    if (spec.arrives === 'latest') {
      this.#latest.set(keyOf(name, body), { frame: loose, name, sentAt: null });
      this.#pump();
    } else if (this.#connection && this.#take(name)) {
      this.#connection.send({ ...loose, place: ++this.#lastLoose });
    }
  }

  /** Puts a frame of the present stage in line. */
  enqueue(item: Waiting): void {
    item.frame = { ...item.frame, stage: this.#stagesEntered };
    if (frameSize(item.frame) + 10 > limits.messageBytes) throw new RangeError('the message is too large');
    this.#waiting.push(item);
    if (this.#waiting.length + this.#unconfirmed.size > limits.waiting) this.#events.overflow();
    else this.#pump();
  }

  enter(stage: StageName): void {
    this.#stage = stage;
    this.#stagesEntered++;
    this.#latest.clear();
    this.#newest.clear();
    this.#startStageClock();
    this.#events.entered(stage);
    if (stage === 'closed') this.#events.closed('finished');
  }

  /** Ends at once, whatever is still waiting. */
  end(because: ClosedBecause): void {
    const connection = this.#connection;
    this.detach();
    connection?.close();
    this.#waiting = [];
    this.#unconfirmed.clear();
    this.#events.over?.();
    if (this.#stage === 'closed') return;
    this.#stage = 'closed';
    this.#stagesEntered++;
    this.#events.closed(because);
  }

  /** Messages that should have arrived and may not have. */
  undelivered(): MessageFrom<Mine>[] {
    const items = [...[...this.#unconfirmed.values()].map(({ item }) => item), ...this.#waiting];
    return items.flatMap(({ message }) => (message ? [message as MessageFrom<Mine>] : []));
  }

  receive(frame: Frame): void {
    switch (frame.type) {
      case FRAME.signOfLife:
        return;
      case FRAME.confirm:
        this.#confirm(need(frame.place));
        this.#pump();
        return this.#finish();
      case FRAME.seen:
        for (const [key, latest] of this.#latest) {
          if (latest.frame.place === need(frame.place)) this.#latest.delete(key);
        }
        return;
      case FRAME.goodbye:
        return this.end(because(need(frame.number) as Reason));
      case FRAME.loose:
        return this.#receiveLoose(frame);
      case FRAME.message:
      case FRAME.request:
      case FRAME.answer:
      case FRAME.part:
      case FRAME.end:
      case FRAME.error:
      case FRAME.read:
        return this.#receiveInOrder(frame);
    }
  }

  #receiveInOrder(frame: Frame): void {
    const place = need(frame.place);
    need(frame.stage);
    if (place > this.#received && place <= this.#received + limits.unconfirmed) this.#early.set(place, frame);
    for (let next; (next = this.#early.get(this.#received + 1)); ) {
      this.#early.delete(++this.#received);
      if (next.stage! > this.#stagesEntered) throw new Broken(REASON.wrongStage);
      if (next.stage! < this.#stagesEntered) continue;
      if (next.type === FRAME.message) this.#receiveMessage(next);
      else this.#events.request(next);
    }
    this.#connection?.send({ type: FRAME.confirm, place: this.#received });
    this.#finish();
  }

  #receiveMessage(frame: Frame): void {
    const name = messageNames.get(need(frame.number));
    if (!name) return;
    const to = this.#theirs(name, 'all');
    const body = messages[name].body.read(need(frame.body));
    this.#count(name);
    this.#events.message({ name, body } as never);
    if (to) this.enter(to);
  }

  #receiveLoose(frame: Frame): void {
    const place = need(frame.place);
    if (need(frame.stage) !== this.#stagesEntered) return;
    const name = messageNames.get(need(frame.number));
    const seen = () => this.#connection?.send({ type: FRAME.seen, place });
    if (!name) return seen();
    const { arrives } = messageSpec(name);
    this.#theirs(name, arrives === 'all' ? 'some' : arrives);
    const body = messages[name].body.read(need(frame.body));
    if (arrives === 'latest') seen();
    const key = keyOf(name, body);
    if (place <= (this.#newest.get(key) ?? 0)) return;
    this.#newest.set(key, place);
    this.#count(name);
    this.#events.message({ name, body } as never);
  }

  /** Where a message of the other side leads; it must be allowed here and travel as it should. */
  #theirs(name: MessageName, arrives: string): StageName | null {
    const to = stageSpec(this.#stage)[this.#side === 'client' ? 'server' : 'client'][name];
    if (to === undefined) throw new Broken(REASON.wrongStage);
    if (messageSpec(name).arrives !== arrives) throw new Broken(REASON.unreadable);
    return to;
  }

  #count(name: MessageName): void {
    const { perSecond } = messageSpec(name);
    if (!perSecond) return;
    const allowed = (perSecond * (RECEIVE_WINDOW_MS + limits.lostMs)) / 1_000;
    const limit = this.#receiving.get(name) ?? new RateLimit(allowed, RECEIVE_WINDOW_MS);
    this.#receiving.set(name, limit);
    if (limit.wait(Date.now()) > 0) throw new Broken(REASON.tooFast);
    limit.take(Date.now());
  }

  #confirm(place: number): void {
    for (const sent of this.#unconfirmed.keys()) if (sent <= place) this.#unconfirmed.delete(sent);
  }

  #pump(): void {
    clearTimeout(this.#wake);
    if (!this.#connection) return;
    for (const latest of this.#latest.values()) {
      if (latest.sentAt !== null || !this.#take(latest.name)) continue;
      latest.frame = { ...latest.frame, place: ++this.#lastLoose };
      latest.sentAt = Date.now();
      this.#connection.send(latest.frame);
    }
    while (this.#unconfirmed.size < limits.unconfirmed) {
      const item = this.#next();
      if (!item) break;
      item.frame = { ...item.frame, place: ++this.#lastPlace };
      this.#unconfirmed.set(this.#lastPlace, { item, sentAt: Date.now() });
      this.#connection.send(item.frame);
      item.onSent?.();
    }
    const limited = [...this.#latest.values()].filter((l) => l.sentAt === null).map((l) => l.name);
    for (const { message } of this.#waiting) if (message) limited.push(message.name);
    const waits = [...new Set(limited)].map((name) => this.#sending.get(name)?.wait(Date.now()) ?? 0);
    const wait = Math.min(...waits.filter((ms) => ms > 0));
    if (wait < Infinity) this.#wake = setTimeout(() => this.#pump(), wait);
  }

  /** Takes what goes next out of the line, if anything may go now. */
  #next(): Waiting | undefined {
    const change = this.#waiting.findIndex((item) => item.changesStage);
    const free = this.#waiting.slice(0, change < 0 ? undefined : Math.max(change, 1));
    for (const rank of [0, 1, 2]) {
      const full = new Set<MessageName>();
      for (const item of free) {
        if (item.rank !== rank) continue;
        const name = item.message?.name;
        if (name && (full.has(name) || !this.#take(name))) {
          full.add(name);
          continue;
        }
        this.#waiting.splice(this.#waiting.indexOf(item), 1);
        return item;
      }
    }
    return undefined;
  }

  /** Counts one more against the limit of this message, if it has room. */
  #take(name: MessageName): boolean {
    const { perSecond } = messageSpec(name);
    if (!perSecond) return true;
    const limit = this.#sending.get(name) ?? new RateLimit(perSecond, 1_000);
    this.#sending.set(name, limit);
    if (limit.wait(Date.now()) > 0) return false;
    limit.take(Date.now());
    return true;
  }

  #sendAgain(): void {
    const due = Date.now() - RESEND_MS;
    for (const sent of [...this.#unconfirmed.values(), ...this.#latest.values()]) {
      if (sent.sentAt === null || sent.sentAt > due) continue;
      sent.sentAt = Date.now();
      this.#connection?.send('item' in sent ? sent.item.frame : sent.frame);
    }
  }

  #startStageClock(): void {
    clearTimeout(this.#stageClock);
    const ms = stageSpec(this.#stage).closesAfterMs;
    if (ms && this.#connection) this.#stageClock = setTimeout(() => this.#connection?.sayGoodbye(REASON.timeUp), ms);
  }

  /** Closes the link of a closed session once everything has arrived. */
  #finish(): void {
    if (this.#stage === 'closed' && !this.#waiting.length && !this.#unconfirmed.size) this.end('finished');
  }
}

export function because(reason: Reason): ClosedBecause {
  if (reason === REASON.noCommonVersion) return 'noCommonVersion';
  return reason === REASON.timeUp ? 'timeUp' : 'broken';
}

/** What a newer message replaces: the same one, about the same thing. */
function keyOf(name: MessageName, body: Record<string, unknown>): string {
  const { forEach } = messageSpec(name);
  return forEach ? `${name} ${body[forEach]}` : name;
}
