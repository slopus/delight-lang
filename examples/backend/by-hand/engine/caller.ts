import { placeOf } from './context.ts';
import type { Backend, CompanyOffer, Offer } from './promises.ts';
import type { Rollout } from './rollout.ts';
import { type Args, Busy, type Machine, NoAnswer, Refusal, type Region, type Reply, type Request, type World } from './world.ts';

const FIRST_WAIT = 50;
const PATIENCE = 200;

export type Answer = Extract<Reply, { value: unknown }>;

export interface Question extends Partial<Request> {
  args: Args;
  /** Where whoever asks is. */
  near: Region;
  until?: number;
}

/** Asks services and companies, and keeps asking other machines until there is an answer or no time. */
export class Caller {
  readonly #backend: Backend;
  readonly #world: World;
  readonly #rollout: Rollout;
  /** What it was last told, for when there is no answer. */
  readonly #last = new Map<string, Answer>();

  /** Machines that did not answer, and when they were asked. */
  readonly #silent = new Map<string, number>();

  constructor(backend: Backend, world: World, rollout: Rollout) {
    this.#backend = backend;
    this.#world = world;
    this.#rollout = rollout;
  }

  async ask(what: Pick<Offer | CompanyOffer, 'name'>, question: Question): Promise<Answer> {
    for (const service of this.#backend.services) {
      const offer = service.offers.find((o) => o.name === what.name);
      if (!offer) continue;
      const person = question.token === undefined ? null : this.#world.signedIn(question.token);
      const near = offer.staysInRegion ? placeOf(service, question.args, person).region : question.near;
      const answer = await this.#send(service.name, offer, { ...question, near });
      if (offer.oldMs !== undefined) this.#last.set(keyOf(offer.name, question.args), answer);
      return answer;
    }
    const company = this.#backend.companies.find((c) => c.offers.some((o) => o.name === what.name))!;
    const offer = company.offers.find((o) => o.name === what.name)!;
    const id = `${question.args[offer.once]}/${question.attempt ?? 0}`;
    return this.#send(company.name, offer, { ...question, id, key: this.#world.secret(company.secret) });
  }

  last(what: string, args: Args, upToMs: number): Answer | undefined {
    const answer = this.#last.get(keyOf(what, args));
    return answer && Date.now() - answer.asOf <= upToMs ? answer : undefined;
  }

  tell(service: string, news: string, question: Question, withinMs: number, staysInRegion?: true): Promise<Answer> {
    return this.#send(service, { name: news, withinMs, staysInRegion }, question);
  }

  #send(
    service: string,
    offer: { name: string; withinMs: number; staysInRegion?: true | undefined },
    { args, near, until = Infinity, ...rest }: Question,
  ): Promise<Answer> {
    const { network } = this.#world;
    const request: Request = { attempt: 0, rank: Infinity, maxAge: Infinity, seen: {}, ...rest, what: offer.name, args };
    const machines = this.#order(service, near, offer.staysInRegion);
    const time = Math.min(offer.withinMs, until - Date.now());

    return new Promise((resolve, reject) => {
      let tries = 0;
      let busy = 0;
      let timer: ReturnType<typeof setTimeout>;
      const end = setTimeout(() => finish(() => reject(busy ? new Busy() : new NoAnswer(offer.name))), time);
      const finish = (how: () => void) => {
        clearTimeout(end);
        clearTimeout(timer);
        tries = Infinity;
        how();
      };
      const again = (ms: number) => {
        clearTimeout(timer);
        if (tries < Infinity) timer = setTimeout(next, ms);
      };
      const next = () => {
        const machine = machines[tries++ % machines.length];
        if (!machine) return;
        const sent = Date.now();
        const count = (ok: boolean) => this.#rollout.count(service, offer.name, machine.version, ok);
        const late = setTimeout(() => count(false), offer.withinMs);
        this.#silent.set(machine.address, sent);
        // An earlier machine may still answer while the next one is asked.
        again(time / 4);
        network
          .ask(machine.address, request)
          .then(
            (reply) => {
              this.#silent.delete(machine.address);
              if (Date.now() - sent < offer.withinMs) count(!('busy' in reply));
              if ('value' in reply) finish(() => resolve(reply));
              else if ('refused' in reply) finish(() => reject(new Refusal(reply.refused)));
              else if (++busy === 2) finish(() => reject(new Busy()));
              else again(FIRST_WAIT);
            },
            () => {
              if (Date.now() - sent < offer.withinMs) count(false);
              again(FIRST_WAIT * 2 ** Math.min(tries, 6) * (0.5 + Math.random()));
            },
          )
          .finally(() => clearTimeout(late));
      };
      next();
    });
  }

  /** Machines that answer first, then those nearby, and of those the ones with the version whose turn it is. */
  #order(service: string, near: Region, only: true | undefined): Machine[] {
    const version = this.#rollout.pick(service);
    const far = (m: Machine) => {
      const silent = Date.now() - (this.#silent.get(m.address) ?? Date.now()) > PATIENCE;
      return (silent ? 4 : 0) + (m.region === near ? 0 : 2) + (m.version === version ? 0 : 1);
    };
    return this.#world.network
      .machines(service)
      .filter((m) => m.region === near || !only)
      .map((m) => ({ m, order: far(m) + Math.random() }))
      .sort((a, b) => a.order - b.order)
      .map(({ m }) => m);
  }
}

const keyOf = (what: string, args: Args) => JSON.stringify([what, args]);
