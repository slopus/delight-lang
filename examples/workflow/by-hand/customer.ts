import { before, days, shift } from './engine/calendar.ts';
import type { Flow, Run } from './engine/flow.ts';
import type { Facts } from './engine/shapes.ts';
import type { Entry } from './engine/world.ts';
import { bookCrew, bookTruck, getPermit } from './booking.ts';
import { calendar, inWords, type Move } from './facts.ts';
import { customer, planner } from './people.ts';

const again = [bookCrew, bookTruck, getPermit];

const seen: Record<string, (move: Move) => string> = {
  'agree on a price': () => 'We are working out your price.',
  'book everything': () => 'We are making your booking.',
  'get ready': (move) => `Everything is booked for ${inWords(move.movingDay)}.`,
  'move the home': () => 'Your home is on its way.',
  'store the goods': () => 'Your things are in our store.',
  'settle up': () => 'You have moved. We are settling the rest.',
};

/** What a customer can see, ask and change on the web page of a move. */
export class CustomerPage {
  readonly #run: Run;
  readonly #move: Move;

  constructor(run: Run) {
    this.#run = run;
    this.#move = run.facts as unknown as Move;
  }

  get status(): string | undefined {
    if (this.#run.ended) return undefined;
    const part = this.#run.parts.findLast((name) => name in seen);
    return part && seen[part]!(this.#move);
  }

  whichDay(): string {
    return `${inWords(this.#move.movingDay)}.`;
  }

  whoComes(): string {
    const { crew, truck } = this.#move;
    return crew && truck ? `${crew}, with this truck: ${truck}.` : 'We are still booking your crew and truck.';
  }

  async changeMovingDay(movingDay: string): Promise<boolean> {
    if (!this.#isBefore(14) || movingDay < shift(this.#today, days(21))) return false;
    const possible = !again.some(({ name }) => this.#run.isUnderWay(name));
    return this.#run.change('moving day', { movingDay, possible }, again.map(({ name }) => name));
  }

  async changeNewAddress(newAddress: string): Promise<boolean> {
    return this.#isBefore(2) && this.#run.change('new address', { newAddress });
  }

  async cancel(): Promise<boolean> {
    return this.#isBefore(1) && this.#run.end('cancelled');
  }

  get #today(): string {
    return calendar.day(this.#run.world.now());
  }

  #isBefore(daysBefore: number): boolean {
    return this.#today <= before(this.#move.movingDay, daysBefore);
  }
}

async function changeMovingDay(flow: Flow, { movingDay, possible }: Facts, old: Entry[]): Promise<void> {
  const steps = again.filter(({ name }) => old.some((e) => e.key === name));
  const undoOf = (entries: Entry[]) =>
    entries.map((e): [Entry, { do: string }] => [e, steps.find(({ name }) => e.key.endsWith(name))!.undo!]).reverse();

  const results = possible ? await flow.all(steps.map((step) => flow.again(step, { ...flow.facts, movingDay }))) : [undefined];
  const redone = results.filter((e) => e !== undefined);
  const day = () => inWords((flow.facts as unknown as Move).movingDay);
  if (redone.length === results.length) {
    await flow.changed({ movingDay }, redone);
    await flow.undo(undoOf(old));
    await flow.tell('new day', customer, () => `Your move is now on ${day()}.`);
  } else {
    await flow.undo(undoOf(redone));
    await flow.tell('old day', customer, () => `That day is not possible. Your move stays on ${day()}.`);
  }
}

async function changeNewAddress(flow: Flow, { newAddress }: Facts): Promise<void> {
  await flow.changed({ newAddress });
  await flow.tell('new address', planner, () => `${flow.facts['name']} now moves to ${newAddress}. Please check the plan.`);
}

export const changes = { 'moving day': changeMovingDay, 'new address': changeNewAddress };
