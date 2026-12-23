// A simulated office for the tests: a clock, a journal, services and people. The
// computer can fail before or after every single thing it does.

import { Refused, type Call, type Entry, type World } from './engine/world.ts';
import type { Facts } from './engine/shapes.ts';
import { calendar, type Move } from './facts.ts';

export const request: Move = {
  name: 'Ana Reyes',
  email: 'ana@reyes.example',
  oldAddress: '4 Mill Lane, York',
  newAddress: '9 Quay Street, Leith',
  movingDay: '2027-05-14',
};

export interface OpenTask {
  id: string;
  to: string;
  text: string;
  check: boolean;
}

/** What the office needs of a machine that runs the process. */
export interface Machine {
  start(): Promise<void>;
  wake(): void;
  nextDue(): number | undefined;
  tasks(): OpenTask[];
  answer(id: string, by: string, facts: Facts | null): Promise<boolean>;
  report(event: string, by: string): Promise<boolean>;
  changeMovingDay(day: string): Promise<boolean>;
  changeNewAddress(address: string): Promise<boolean>;
  cancel(): Promise<boolean>;
  status(): string | undefined;
}

/** What someone answers, and after how many minutes. `undefined` is silence. */
export type Reply = { after?: number; facts: Facts | null } | undefined;

export interface Plan {
  begins?: string;
  reply(task: OpenTask, times: number, office: Office): Reply;
  service?(call: Call, times: number): Facts | Error;
  happens?: { at: string; do(machine: Machine): Promise<unknown> }[];
  /** Fails at this point: before or after a line of the journal, a message or a call. */
  failsAt?: number;
  machine(world: World): Machine;
}

const forever = new Promise<never>(() => {});

export class Office {
  now: number;
  entries: Entry[] = [];
  sent: { id: string; at: number; to: string; text: string }[] = [];
  /** What services really did. */
  done: (Call & { at: number })[] = [];
  asked: string[] = [];
  points = 0;
  restarts = 0;
  over = false;
  machine!: Machine;
  statuses: (string | undefined)[] = [];
  readonly #plan: Plan;
  readonly #times = new Map<string, number>();
  readonly #replies = new Map<string, { at: number; facts: Facts | null; by: string } | undefined>();
  #failed = false;

  constructor(plan: Plan) {
    this.#plan = plan;
    this.now = moment(plan.begins ?? '2027-03-01 10:00');
  }

  #start(): void {
    this.#failed = false;
    const life = { failed: false };
    const point = async () => {
      if (life.failed) await forever;
      if (++this.points !== this.#plan.failsAt) return;
      life.failed = this.#failed = true;
      await forever;
    };
    const world: World = {
      now: () => this.now,
      journal: {
        read: async () => structuredClone(this.entries),
        append: async (entry) => {
          await point();
          this.entries.push(structuredClone(entry));
          await point();
        },
        replace: async (entries) => {
          this.entries = entries;
        },
      },
      send: async ({ id, to, text }) => {
        await point();
        if (!this.sent.some((m) => m.id === id)) this.sent.push({ id, at: this.now, to, text });
        await point();
      },
      call: async (call) => {
        await point();
        this.asked.push(call.what);
        const known = this.#given.get(call.id);
        if (known) return known;
        // A refusal that never got into the journal is the same when it is asked for again.
        const failures = this.entries.filter((e) => e.what === 'failed').length;
        const lost = this.#refused.get(call.id);
        if (lost?.failures === failures) throw lost.error;
        const times = this.#count(`${call.service}: ${call.what}`);
        const result = this.#plan.service?.(call, times) ?? usual(call, times);
        if (result instanceof Refused) this.#refused.set(call.id, { error: result, failures });
        if (!(result instanceof Refused)) {
          this.done.push({ ...call, at: this.now });
          this.#given.set(call.id, result instanceof Error ? usual(call, times) : result);
        }
        await point();
        if (result instanceof Error) throw result;
        return result;
      },
    };
    this.machine = this.#plan.machine(world);
    void this.machine.start().then(() => (this.over = true));
  }
  readonly #given = new Map<string, Facts>();
  readonly #refused = new Map<string, { error: Refused; failures: number }>();

  /** What a service gave when its answer got lost, or `null` when it did nothing. */
  happened(task: OpenTask): Facts | null {
    const what = task.text.split(': ')[1];
    const call = this.done.findLast((c) => c.what === what && !this.entries.some((e) => e.id === c.id));
    if (!call) return null;
    return this.#given.get(call.id)!;
  }

  /** Plays until nothing happens any more, or until a moment. */
  async play(until = '2030-01-01 00:00'): Promise<this> {
    const end = moment(until);
    const happens = [...(this.#plan.happens ?? [])].sort((a, b) => moment(a.at) - moment(b.at));
    let happened = 0;
    if (!this.machine) this.#start();
    for (let i = 0; i < 20_000; i++) {
      await new Promise(setImmediate);
      if (this.#failed) {
        this.restarts++;
        this.#start();
        continue;
      }
      const status = this.machine.status();
      if (status !== this.statuses.at(-1)) this.statuses.push(status);
      for (const task of this.machine.tasks()) {
        const key = `${task.id} ${task.to}`;
        if (this.#replies.has(key)) continue;
        const reply = this.#plan.reply(task, this.#count(`${task.to}: ${task.text}`), this);
        this.#replies.set(key, reply && { at: this.now + (reply.after ?? 0) * 60_000, facts: reply.facts, by: task.to });
      }
      const ready = this.machine.tasks().find((t) => (this.#replies.get(`${t.id} ${t.to}`)?.at ?? Infinity) <= this.now);
      if (ready) {
        const { by, facts } = this.#replies.get(`${ready.id} ${ready.to}`)!;
        // Someone whose answer got lost gives it again.
        void this.machine.answer(ready.id, by, facts);
        continue;
      }
      const next = happens[happened];
      if (next && moment(next.at) <= this.now) {
        happened++;
        const points = this.points;
        void next.do(this.machine).then(() => {});
        await new Promise(setImmediate);
        if (this.#failed && this.points === points + 1) happened--;
        continue;
      }
      if (this.over) {
        if (!next && this.machine.nextDue() === undefined) return this;
      }
      const times = [this.machine.nextDue(), next && moment(next.at), ...this.machine.tasks().map((t) => this.#replies.get(`${t.id} ${t.to}`)?.at)];
      const at = Math.min(...times.filter((t) => t !== undefined));
      if (at > end) return this;
      this.now = Math.max(this.now, at);
      this.machine.wake();
    }
    throw new Error(`It never ends: ${JSON.stringify(this.machine.tasks())}`);
  }

  told(to: string): string[] {
    return this.sent.filter((m) => m.to === to).map((m) => `${day(m.at)} ${m.text}`);
  }

  get toCustomer(): string[] {
    return this.told(request.email);
  }

  did(): string[] {
    return this.done.map((c) => c.what);
  }

  #count(key: string): number {
    const count = (this.#times.get(key) ?? 0) + 1;
    this.#times.set(key, count);
    return count;
  }
}

export function usual({ what }: Call, times: number): Facts {
  if (what === 'book the crew') return { crew: times === 1 ? 'Team Birch' : `Team Oak ${times}` };
  if (what === 'book the truck') return { truck: times === 1 ? 'LM 12' : `LM ${11 + times}` };
  if (what === 'get a parking permit') return { permitNumber: `P-${times}` };
  return {};
}

/** Everybody does what is asked within half an hour. */
export function helpful(changes: Record<string, Reply | ((times: number) => Reply)> = {}): Plan['reply'] {
  const usualReplies: Record<string, Facts> = {
    'Please visit the old home.': { volume: 32, permitNeeded: true },
    'Please set the price.': { price: 1800, deposit: 300 },
    'We can move you': { yes: true },
    'Do you approve': { yes: true },
    'Do you have the keys': { yes: true },
    'Is anything damaged': { damagedItems: [] },
    'What was this worth': { worth: 200, photo: 'photo-1.jpg' },
    'Please judge the damage.': { compensation: 150 },
    'Please agree on a delivery day.': { deliveryDay: '2027-07-01' },
    'Please write the last bill.': { amountDue: 1500 },
  };
  return (task, times, office) => {
    const start = Object.keys(changes).find((text) => task.text.startsWith(text) || `${task.to}: ${task.text}`.startsWith(text));
    if (start !== undefined) {
      const change = changes[start];
      return typeof change === 'function' ? change(times) : change;
    }
    if (task.check) return { after: 30, facts: office.happened(task) };
    const usualReply = Object.keys(usualReplies).find((text) => task.text.startsWith(text));
    return { after: 20, facts: usualReply ? usualReplies[usualReply]! : {} };
  };
}

export const moment = (text: string): number => calendar.moment(text.slice(0, 10), text.slice(11));
export const day = (at: number): string => new Date(at).toISOString().slice(5, 10);
