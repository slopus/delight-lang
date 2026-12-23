import { before, days } from './engine/calendar.ts';
import type { Flow } from './engine/flow.ts';
import { calendar, factsOf, pounds } from './facts.ts';
import { customer, manager, owner, planner, surveyor } from './people.ts';

export async function agreeOnAPrice(flow: Flow): Promise<void> {
  const move = factsOf(flow);

  await flow.task('visit the old home', {
    by: surveyor,
    gives: { volume: 'number', permitNeeded: 'yesNo' },
    patience: [
      { after: days(3), remind: surveyor },
      { after: days(2), handTo: planner },
    ],
  });

  do await setThePrice(flow);
  while (move.price! > 5000 && !(await approved(flow)));

  const answer = await flow.ask(
    'accept the price',
    customer,
    () => `We can move you for ${pounds(move.price)}, with a deposit of ${pounds(move.deposit)}. Shall we?`,
    {
      gives: { yes: 'yesNo' },
      patience: [
        { after: days(3), remind: customer },
        { after: days(4), remind: customer },
        { after: days(7), end: 'declined' },
      ],
    },
  );
  if (!answer!.yes) await flow.end('declined');
}

const setThePrice = (flow: Flow) =>
  flow.task('set the price', {
    by: planner,
    gives: { price: 'number', deposit: 'number' },
    patience: [
      { after: days(1), remind: planner },
      { after: days(1), handTo: manager },
    ],
  });

async function approved(flow: Flow): Promise<boolean> {
  const decision = await flow.ask('approve the price', manager, () => `Do you approve this price? ${pounds(factsOf(flow).price)}`, {
    gives: { yes: 'yesNo' },
    patience: [
      { after: days(1), turnTo: owner },
      { after: days(2), end: 'no offer' },
    ],
  });
  return decision!.yes;
}

export const priceDeadline = (flow: Flow) => ({
  due: () => calendar.endOf(before(factsOf(flow).movingDay, 14)),
  end: 'out of time',
});
