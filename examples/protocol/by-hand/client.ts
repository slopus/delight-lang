import { Broken, Connection, FRAME, type Frame, type Link, need, REASON, type Reason } from './connection.ts';
import {
  type Answer,
  type ErrorName,
  limits,
  type MessageFrom,
  type PartsRequest,
  type Question,
  type RequestName,
  requests,
  requestSpec,
  type StageName,
  stageSpec,
} from './protocol.ts';
import { because, type ClosedBecause, NotAllowed, RANK, Session } from './session.ts';

export interface ClientEvents {
  message(message: MessageFrom<'server'>): void;
  entered?(stage: StageName): void;
  /** A new session, at `greeting`. These messages may not have arrived. */
  startedOver?(undelivered: MessageFrom<'client'>[]): void;
  closed?(because: ClosedBecause): void;
}

/** Why a request failed: an error of its own, or one that can happen to any. */
export class RequestFailed extends Error {
  readonly error: ErrorName | 'failed' | 'late' | 'stopped' | 'lost';

  constructor(name: RequestName, error: RequestFailed['error']) {
    super(`${name}: ${error}`);
    this.error = error;
  }
}

interface Asked {
  name: RequestName;
  sent: boolean;
  clock?: NodeJS.Timeout;
  answered(body: any): void;
  failed(error: RequestFailed): void;
  parts?: Parts<any>;
}

/** The parts of an answer, as they are read. */
class Parts<T> implements AsyncIterableIterator<T> {
  unread: T[] = [];
  read = 0;
  #end: { error?: RequestFailed } | null = null;
  #wake = () => {};
  readonly #onRead: () => void;

  constructor(onRead: () => void) {
    this.#onRead = onRead;
  }

  add(part: T): void {
    if (this.#end) this.#skip(1);
    else this.unread.push(part);
    this.#wake();
  }

  end(error?: RequestFailed): void {
    this.#end ??= { error };
    this.#wake();
  }

  async next(): Promise<IteratorResult<T>> {
    while (!this.unread.length && !this.#end) await new Promise<void>((wake) => (this.#wake = wake));
    if (this.unread.length) {
      const value = this.unread.shift()!;
      this.#skip(1);
      return { done: false, value };
    }
    if (this.#end!.error) throw this.#end!.error;
    return { done: true, value: undefined };
  }

  /** The reader wants no more: the rest is thrown away as it comes. */
  async return(): Promise<IteratorResult<T>> {
    this.end();
    this.#skip(this.unread.splice(0).length);
    return { done: true, value: undefined };
  }

  #skip(count: number): void {
    this.read += count;
    this.#onRead();
  }

  [Symbol.asyncIterator]() {
    return this;
  }
}

export class Client {
  readonly #openLink: () => Link;
  readonly #events: ClientEvents;
  readonly #random: () => number;
  #session: Session<'client'>;
  #sessionName: string | undefined;
  #connection: Connection | null = null;
  #online = false;
  #tries = 0;
  #retry: NodeJS.Timeout | undefined;
  #hello: NodeJS.Timeout | undefined;
  #requests = 0;
  #asked = new Map<number, Asked>();
  /** The request whose answer may change the stage; until then nothing else is said. */
  #changing: Asked | null = null;

  constructor(openLink: () => Link, events: ClientEvents, random: () => number = Math.random) {
    this.#openLink = openLink;
    this.#events = events;
    this.#random = random;
    this.#session = this.#newSession();
    this.#connect();
  }

  get stage(): StageName {
    return this.#session.stage;
  }

  send(message: MessageFrom<'client'>): void {
    this.#mayTalk();
    this.#session.send(message);
  }

  ask<N extends Exclude<RequestName, PartsRequest>>(name: N, question: Question<N>): Promise<Answer<N>> {
    return new Promise((answered, failed) => this.#ask(name, question, { name, sent: false, answered, failed }));
  }

  read<N extends PartsRequest>(name: N, question: Question<N>): AsyncIterableIterator<Answer<N>> {
    const parts = new Parts<Answer<N>>(() => {
      if (!this.#asked.has(id)) return;
      this.#session.enqueue({
        frame: { type: FRAME.read, number: parts.read, request: id },
        rank: RANK[requestSpec(name).priority ?? 'normal'],
        changesStage: false,
      });
      this.#startClock(asked);
    });
    const asked: Asked = { name, sent: false, parts, answered: () => {}, failed: (error) => parts.end(error) };
    const id = this.#ask(name, question, asked);
    return parts;
  }

  #mayTalk(): void {
    if (this.#changing) throw new NotAllowed(`${this.#changing.name} has no answer yet`);
  }

  #ask(name: RequestName, question: unknown, asked: Asked): number {
    this.#mayTalk();
    const to = stageSpec(this.stage).asks[name];
    if (to === undefined) throw new NotAllowed(`${name} in ${this.stage}`);
    const spec = requestSpec(name);
    const changesStage = to !== null || Object.values(spec.errors).some((error) => error.to);
    const body = spec.body.write(question);
    const request = ++this.#requests;
    this.#asked.set(request, asked);
    if (changesStage) this.#changing = asked;
    this.#session.enqueue({
      frame: { type: FRAME.request, number: spec.number, body, request },
      rank: RANK[spec.priority ?? 'normal'],
      changesStage,
      onSent: () => {
        asked.sent = true;
        this.#startClock(asked);
      },
    });
    return request;
  }

  #startClock(asked: Asked): void {
    clearTimeout(asked.clock);
    const { withinMs, unreadParts = Infinity } = requestSpec(asked.name);
    if (!this.#online || !asked.sent || (asked.parts && asked.parts.unread.length >= unreadParts)) return;
    asked.clock = setTimeout(() => asked.failed(new RequestFailed(asked.name, 'late')), withinMs);
  }

  /** A request is over. `to`: the stage it leads to. */
  #settle(id: number, asked: Asked, to: StageName | null | undefined): void {
    clearTimeout(asked.clock);
    this.#asked.delete(id);
    if (this.#changing === asked) this.#changing = null;
    if (to) this.#session.enter(to);
  }

  #failAll(error: 'stopped' | 'lost'): void {
    this.#changing = null;
    for (const [id, asked] of this.#asked) {
      this.#settle(id, asked, null);
      asked.failed(new RequestFailed(asked.name, error));
    }
  }

  #receive(frame: Frame): void {
    const id = need(frame.request);
    const asked = this.#asked.get(id);
    if (!asked) return;
    const { parts, name } = asked;
    const { unreadParts = 0, errors } = requestSpec(name);
    if (frame.type === FRAME.error) {
      const known = Object.entries(errors).find(([, { number }]) => number === need(frame.number));
      this.#settle(id, asked, known?.[1].to);
      asked.failed(new RequestFailed(name, (known?.[0] as ErrorName | undefined) ?? 'failed'));
    } else if (frame.type === FRAME.answer) {
      const answer = requests[name].answer.read(need(frame.body));
      this.#settle(id, asked, stageSpec(this.stage).asks[name]);
      asked.answered(answer);
    } else if (frame.type === FRAME.part && parts) {
      if (parts.unread.length === unreadParts) throw new Broken(REASON.tooManyParts);
      parts.add(requests[name].answer.read(need(frame.body)));
      this.#startClock(asked);
    } else if (frame.type === FRAME.end && parts) {
      this.#settle(id, asked, stageSpec(this.stage).asks[name]);
      parts.end();
    }
  }

  #newSession(): Session<'client'> {
    return new Session('client', {
      message: (message) => this.#events.message(message),
      request: (frame) => this.#receive(frame),
      connected: (on) => {
        this.#online = on;
        for (const asked of this.#asked.values()) this.#startClock(asked);
      },
      entered: (stage) => {
        this.#failAll('stopped');
        this.#events.entered?.(stage);
      },
      closed: (why) => this.#closed(why),
      overflow: () => {
        this.#startOver();
        this.#connection?.close();
        this.#lost();
      },
    });
  }

  #closed(why: ClosedBecause): void {
    clearTimeout(this.#retry);
    this.#failAll(why === 'unreachable' ? 'lost' : 'stopped');
    this.#events.closed?.(why);
  }

  #startOver(): void {
    const old = this.#session;
    old.detach();
    this.#session = this.#newSession();
    this.#sessionName = undefined;
    this.#failAll('lost');
    this.#events.startedOver?.(old.undelivered());
  }

  #connect(): void {
    const connection = new Connection(this.#openLink());
    this.#connection = connection;
    const hello = () =>
      connection.send({
        type: FRAME.hello,
        place: this.#session.received,
        session: this.#sessionName,
        lowestVersion: limits.versions.lowest,
        version: limits.versions.highest,
      });
    this.#hello = setInterval(hello, 1_000);
    connection.onEnd = (reason) => {
      if (reason) {
        clearInterval(this.#hello);
        this.#session.end(because(reason));
      } else this.#lost();
    };
    connection.onFrame = (frame) => {
      if (frame.type === FRAME.goodbye) {
        clearInterval(this.#hello);
        connection.close();
        this.#session.end(because(need(frame.number) as Reason));
      }
      if (frame.type !== FRAME.welcome) return;
      clearInterval(this.#hello);
      this.#tries = 0;
      if (this.#sessionName !== undefined && !need(frame.continued)) this.#startOver();
      this.#sessionName = need(frame.session);
      connection.onFrame = (next) => this.#session.receive(next);
      this.#session.attach(connection, need(frame.place), need(frame.version));
    };
    hello();
  }

  #lost(): void {
    clearInterval(this.#hello);
    this.#session.detach();
    if (this.stage === 'closed') return;
    const { waitMs, maxWaitMs, sooner, times } = limits.retry;
    if (this.#tries === times) return this.#session.end('unreachable');
    const wait = Math.min(maxWaitMs, waitMs * 2 ** this.#tries++);
    clearTimeout(this.#retry);
    this.#retry = setTimeout(() => this.#connect(), wait * (1 - sooner * this.#random()));
  }
}
