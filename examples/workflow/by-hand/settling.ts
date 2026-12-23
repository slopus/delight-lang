import { days } from './engine/calendar.ts';
import type { Flow } from './engine/flow.ts';
import { factsOf, pounds } from './facts.ts';
import { bank, customer, manager, owner, planner } from './people.ts';

export async function settleUp(flow: Flow): Promise<void> {
  const move = factsOf(flow);

  const damage = await flow.ask('report damage', customer, () => 'Is anything damaged or missing?', {
    gives: { damagedItems: 'list' },
    patience: [
      { after: days(3), remind: customer },
      { after: days(4), giveUp: true },
    ],
  });
  await flow.all((damage?.damagedItems ?? []).map((item, i) => settleAClaim(flow.inside(`claim ${i + 1}`), item)));

  await flow.task('write the last bill', {
    by: planner,
    gives: { amountDue: 'number' },
    patience: [
      { after: days(2), remind: planner },
      { after: days(3), handTo: manager },
    ],
  });

  await flow.tell(
    'last bill',
    customer,
    () => `Your last bill is ${pounds(move.amountDue)}. The deposit is already taken off.`,
  );

  await flow.waitFor('bill paid', {
    patience: [
      { after: days(14), remind: customer },
      { after: days(14), remind: customer },
      { after: days(7), handTo: manager },
    ],
  });

  await flow.tell('goodbye', customer, () => `Thank you, ${move.name}. Enjoy your new home.`);
}

async function settleAClaim(flow: Flow, item: string): Promise<void> {
  const claim = await flow.ask('describe the damage', customer, () => `What was this worth: ${item}? Please add a photo.`, {
    gives: { worth: 'number', photo: 'text' },
    patience: [
      { after: days(5), remind: customer },
      { after: days(9), giveUp: true },
    ],
  });
  if (!claim) return;

  let compensation: number;
  do ({ compensation } = await judgeTheDamage(flow));
  while (compensation > 500 && !(await approved(flow, compensation)));

  if (compensation > 0) {
    await flow.call({ name: 'pay the compensation', by: bank, ifItFails: manager });
    await flow.tell('paid', customer, () => `We have paid you ${pounds(compensation)} for this: ${item}.`);
  } else {
    await flow.tell('not paid', customer, () => `We are sorry. We do not pay for this: ${item}.`);
  }
}

const judgeTheDamage = (flow: Flow) =>
  flow.task('judge the damage', {
    by: planner,
    gives: { compensation: 'number' },
    patience: [
      { after: days(3), remind: planner },
      { after: days(4), handTo: manager },
    ],
  });

async function approved(flow: Flow, compensation: number): Promise<boolean> {
  const decision = await flow.ask(
    'approve the compensation',
    manager,
    () => `Do you approve this compensation? ${pounds(compensation)}`,
    {
      gives: { yes: 'yesNo' },
      patience: [
        { after: days(2), turnTo: owner },
        { after: days(5), giveUp: true },
      ],
    },
  );
  return decision?.yes ?? false;
}
