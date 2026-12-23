import { randomUUID } from 'node:crypto';

import { Unreadable } from './codec.ts';
import { Broken, Connection, FRAME, type Frame, type Link, need, REASON } from './connection.ts';
import {
  type Answer,
  type ErrorName,
  limits,
  type MessageFrom,
  type PartsRequest,
  type Question,
  type RequestName,
  requestNames,
  requests,
  requestSpec,
  type StageName,
  stageSpec,
} from './protocol.ts';
import { because, type ClosedBecause, RANK, Session } from './session.ts';

/** Thrown by an answer to fail with one of the errors of its request. */
export class Refused extends Error {
  readonly error: ErrorName;

  constructor(error: ErrorName) {
    super(error);
    this.error = error;
  }
}

type Answers = {
  [N in RequestName]: N extends PartsRequest
    ? (question: Question<N>) => AsyncIterable<Answer<N>>
    : (question: Question<N>) => Answer<N> | Promise<Answer<N>>;
};

/** What the server does for one client. */
export interface Visitor {
  answers: Answers;
  message(message: MessageFrom<'client'>): void;
  entered?(stage: StageName): void;
  closed?(because: ClosedBecause): void;
}

/** One client's session, as the server's program sees it. */
export class Visit {
  readonly name = randomUUID();
  readonly session: Session<'server'>;
  connection: Connection | null = null;
  expiry: NodeJS.Timeout | undefined;
  readonly #visitor: Visitor;
  #answering = new Map<number, { read: number; wake: () => void }>();

  constructor(visitor: (visit: Visit) => Visitor, onOver: () => void) {
    this.session = new Session('server', {
      message: (message) => this.#visitor.message(message),
      request: (frame) => this.#receive(frame),
      connected: () => {},
      entered: (stage) => {
        this.#stopAnswering();
        this.#visitor.entered?.(stage);
      },
      closed: (because) => {
        this.#stopAnswering();
        this.#visitor.closed?.(because);
      },
      over: onOver,
      overflow: () => this.session.end('lost'),
    });
    this.#visitor = visitor(this);
  }

  get stage(): StageName {
    return this.session.stage;
  }

  send(message: MessageFrom<'server'>): void {
    this.session.send(message);
  }

  #receive(frame: Frame): void {
    const id = need(frame.request);
    if (frame.type === FRAME.read) {
      const answering = this.#answering.get(id);
      if (!answering) return;
      answering.read = Math.max(answering.read, need(frame.number));
      return answering.wake();
    }
    if (frame.type !== FRAME.request) throw new Broken(REASON.wrongStage);
    const name = requestNames.get(need(frame.number));
    if (!name) {
      return this.session.enqueue({
        frame: { type: FRAME.error, number: 0, request: id },
        rank: RANK.normal,
        changesStage: false,
      });
    }
    if (stageSpec(this.stage).asks[name] === undefined) throw new Broken(REASON.wrongStage);
    if (this.#answering.has(id)) throw new Unreadable('the number of the request is in use');
    const question = requests[name].body.read(need(frame.body));
    this.#answering.set(id, { read: 0, wake: () => {} });
    void this.#answer(id, name, question);
  }

  async #answer(id: number, name: RequestName, question: any): Promise<void> {
    const { answer, errors, unreadParts } = requestSpec(name);
    const answering = this.#answering.get(id)!;
    const stopped = () => this.#answering.get(id) !== answering;
    try {
      const given = await this.#visitor.answers[name](question as never);
      if (unreadParts === undefined) {
        if (!stopped()) this.#respond(id, name, { type: FRAME.answer, body: answer.write(given) });
        return;
      }
      let sent = 0;
      for await (const part of given as AsyncIterable<unknown>) {
        while (sent - answering.read >= unreadParts && !stopped()) {
          await new Promise<void>((wake) => (answering.wake = wake));
        }
        if (stopped()) return;
        sent++;
        this.#say(id, name, { type: FRAME.part, body: answer.write(part) });
      }
      if (!stopped()) this.#respond(id, name, { type: FRAME.end });
    } catch (error) {
      if (stopped()) return;
      const known = error instanceof Refused ? errors[error.error] : undefined;
      this.#respond(id, name, { type: FRAME.error, number: known?.number ?? 0 }, known?.to ?? null);
    }
  }

  #say(request: number, name: RequestName, frame: Frame, changesStage = false): void {
    const rank = RANK[requestSpec(name).priority ?? 'normal'];
    this.session.enqueue({ frame: { ...frame, request }, rank, changesStage });
  }

  /** The last that is said about a request; `to` is the stage it leads to. */
  #respond(request: number, name: RequestName, frame: Frame, to = stageSpec(this.stage).asks[name]): void {
    this.#say(request, name, frame, Boolean(to));
    this.#answering.delete(request);
    if (to) this.session.enter(to);
  }

  #stopAnswering(): void {
    const answering = [...this.#answering.values()];
    this.#answering.clear();
    for (const { wake } of answering) wake();
  }
}

export class Server {
  readonly #visitor: (visit: Visit) => Visitor;
  readonly #visits = new Map<string, Visit>();

  constructor(visitor: (visit: Visit) => Visitor) {
    this.#visitor = visitor;
  }

  accept(link: Link): void {
    const connection = new Connection(link);
    let visit: Visit | undefined;
    connection.onFrame = (frame) => {
      if (frame.type !== FRAME.hello) {
        if (!visit) throw new Broken(REASON.wrongStage);
        return visit.session.receive(frame);
      }
      const { lowest, highest } = limits.versions;
      const version = Math.min(highest, need(frame.version));
      if (version < Math.max(lowest, need(frame.lowestVersion))) return connection.sayGoodbye(REASON.noCommonVersion);
      const first = !visit;
      const known = this.#visits.get(frame.session ?? '');
      visit ??= known ?? this.#visit();
      connection.send({
        type: FRAME.welcome,
        place: visit.session.received,
        session: visit.name,
        version,
        continued: visit === known,
      });
      if (!first) return;
      clearTimeout(visit.expiry);
      visit.session.detach();
      visit.connection?.close();
      visit.connection = connection;
      visit.session.attach(connection, visit === known ? need(frame.place) : 0, version);
    };
    connection.onEnd = (reason) => {
      if (!visit || visit.connection !== connection) return;
      if (reason) return visit.session.end(because(reason));
      visit.session.detach();
      visit.expiry = setTimeout(() => visit!.session.end('lost'), limits.resumeWithinMs);
    };
  }

  #visit(): Visit {
    const visit = new Visit(this.#visitor, () => {
      clearTimeout(visit.expiry);
      this.#visits.delete(visit.name);
    });
    this.#visits.set(visit.name, visit);
    return visit;
  }
}
