import { days, shift, years } from './engine/calendar.ts';
import { Run, type Definition } from './engine/flow.ts';
import { fits, type Shapes } from './engine/shapes.ts';
import type { World } from './engine/world.ts';
import { bookEverything, bookingDeadline, getReady } from './booking.ts';
import { changes } from './customer.ts';
import { calendar, factsOf, type Move } from './facts.ts';
import { moveTheHome } from './moving.ts';
import { customer, manager, parties, planner, reports } from './people.ts';
import { agreeOnAPrice, priceDeadline } from './price.ts';
import { settleUp } from './settling.ts';

const reasons: Record<string, string> = {
  declined: 'Thank you for asking us. We have closed your quote.',
  'no offer': 'We are sorry. We could not make you an offer in time.',
  'not paid': 'We had no deposit from you, so we gave your day away.',
  'out of time': 'We are sorry. It is too late to plan your move.',
  cancelled: 'Your move is cancelled.',
};

const definition: Definition = {
  calendar,
  parties,
  changes,
  undoStuck: { after: days(3), handTo: planner },
  // Since September 2026 we go in person.
  renamed: { 'look at the old home': 'visit the old home' },

  async run(flow) {
    await flow.part('agree on a price', () => agreeOnAPrice(flow), priceDeadline(flow));
    await flow.part('book everything', () => bookEverything(flow), bookingDeadline(flow));
    await flow.part('get ready', () => getReady(flow));
    await flow.noWayBack();
    await flow.part('move the home', () => moveTheHome(flow));
    await flow.part('settle up', () => settleUp(flow));
  },

  tellReason: (flow, reason) => flow.tell('reason', customer, () => reasons[reason]!),

  tooLong: {
    due: (facts) => calendar.endOf(shift(facts['movingDay'] as string, years(1))),
    tell: (flow) => flow.tell('still open', manager, () => `The move of ${factsOf(flow).name} is still open.`),
  },
};

const request: Shapes = { name: 'text', email: 'text', oldAddress: 'text', newAddress: 'text', movingDay: 'date' };

/** A move, new or as its journal left it. Call `start` once. */
export function openMove(id: string, world: World): Run {
  return new Run(id, world, definition);
}

export function startMove(run: Run, move: Move): Promise<void> {
  if (!fits(request, { ...move })) throw new Error('The request is not complete.');
  return run.start({ ...move });
}

export async function report(run: Run, event: string, by: string): Promise<boolean> {
  if (reports[event] !== by) return false;
  await run.report(event, by);
  return true;
}
