import { before, days } from './engine/calendar.ts';
import type { Flow, ServiceStep } from './engine/flow.ts';
import { calendar, factsOf, inWords, pounds } from './facts.ts';
import { council, crewLeader, customer, planner, planningBoard } from './people.ts';

export const bookCrew: ServiceStep = {
  name: 'book the crew',
  by: planningBoard,
  gives: { crew: 'text' },
  undo: { do: 'release the crew' },
  ifItFails: planner,
};

export const bookTruck: ServiceStep = {
  name: 'book the truck',
  by: planningBoard,
  gives: { truck: 'text' },
  undo: { do: 'release the truck' },
  ifItFails: planner,
};

export const getPermit: ServiceStep = {
  name: 'get a parking permit',
  by: council,
  gives: { permitNumber: 'text' },
  undo: { do: 'return the permit' },
  ifItFails: planner,
};

export async function bookEverything(flow: Flow): Promise<void> {
  const move = factsOf(flow);

  const work = [flow.call(bookCrew), flow.call(bookTruck)];
  // Moves that began before March 2026 may have gone on without a permit.
  if (move.permitNeeded && !flow.isPast(getPermit.name, 'hold the day')) work.push(flow.call(getPermit));
  await flow.all(work);

  await flow.tell(
    'hold the day',
    customer,
    () => `We hold ${inWords(move.movingDay)} for you. Please pay the deposit of ${pounds(move.deposit)}.`,
  );
  await flow.tell('keep the deposit', customer, () => 'If you cancel in the last 7 days, we keep the deposit.');

  await flow.waitFor('deposit paid', {
    undo: {
      do: 'pay the deposit back',
      unless: (ended) => calendar.day(ended) >= before(move.movingDay, 7),
    },
    patience: [
      { after: days(3), remind: customer },
      { after: days(4), end: 'not paid' },
    ],
  });

  await flow.tell('booked', customer, () => `Your move is booked. ${move.crew} will come on ${inWords(move.movingDay)}.`);
}

export const bookingDeadline = (flow: Flow) => ({
  due: () => calendar.endOf(before(factsOf(flow).movingDay, 10)),
  end: 'out of time',
});

export async function getReady(flow: Flow): Promise<void> {
  const move = factsOf(flow);

  await flow.waitUntil('time for the boxes', () => calendar.moment(before(move.movingDay, 10), '09:00'));

  await flow.task('bring the boxes', {
    by: crewLeader,
    undo: { do: 'collect the boxes' },
    patience: [
      { after: days(2), remind: crewLeader },
      { after: days(1), handTo: planner },
    ],
  });

  await flow.waitUntil('time for the last details', () => calendar.moment(before(move.movingDay, 2), '09:00'));

  await flow.tell(
    'we come soon',
    customer,
    () => `We come on ${inWords(move.movingDay)} at 8 in the morning. Please empty the fridge.`,
  );

  await flow.waitUntil('the moving day', () => calendar.moment(move.movingDay, '08:00'));
}
