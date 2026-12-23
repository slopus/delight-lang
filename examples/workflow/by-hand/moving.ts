import { days, hours } from './engine/calendar.ts';
import type { Flow } from './engine/flow.ts';
import { calendar, factsOf, inWords } from './facts.ts';
import { bank, crewLeader, customer, manager, planner, planningBoard } from './people.ts';

export async function moveTheHome(flow: Flow): Promise<void> {
  await flow.task('load the truck', { by: crewLeader, patience: aDayOfWork });

  const answer = await flow.ask('have the keys', customer, () => `Do you have the keys to ${factsOf(flow).newAddress}?`, {
    gives: { yes: 'yesNo' },
    patience: [
      { after: hours(1), remind: customer },
      { after: hours(2), giveUp: true },
    ],
  });
  if (!answer?.yes) await flow.part('store the goods', () => storeTheGoods(flow));

  await flow.task('carry everything in', { by: crewLeader, patience: aDayOfWork });
}

const aDayOfWork = [
  { after: hours(10), remind: crewLeader },
  { after: hours(2), handTo: planner },
];

async function storeTheGoods(flow: Flow): Promise<void> {
  const move = factsOf(flow);

  await flow.task('put the goods in the store', { by: crewLeader, patience: aDayOfWork });

  await flow.tell(
    'stored',
    customer,
    () => 'Your things are safe with us, for £40 a week. Tell us when you have the keys.',
  );

  await flow.every(days(7), 'keys received', { times: 26, handTo: manager }, () =>
    flow.call({ name: 'charge a week of storage', by: bank, ifItFails: planner }),
  );

  await flow.task('agree on a delivery day', {
    by: planner,
    gives: { deliveryDay: 'date' },
    patience: [
      { after: days(1), remind: planner },
      { after: days(2), handTo: manager },
    ],
  });

  await flow.call({ name: 'book the delivery', by: planningBoard, ifItFails: planner });

  await flow.tell(
    'delivery booked',
    customer,
    () => `We bring your things on ${inWords(move.deliveryDay)}, at 8 in the morning.`,
  );

  await flow.waitUntil('the delivery day', () => calendar.moment(move.deliveryDay!, '08:00'));
}
