import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Refused, type Entry, type World } from './engine/world.ts';
import { CustomerPage } from './customer.ts';
import { openMove, report, startMove } from './move.ts';
import { helpful, moment, Office, request, type Machine, type Plan } from './office.test.ts';
import { tidy, tidyDue } from './record.ts';

export function byHand(world: World, move = request): Machine {
  const run = openMove('move-1', world);
  const page = new CustomerPage(run);
  return {
    start: () => startMove(run, move),
    wake: () => run.wake(),
    nextDue: () => run.nextDue(),
    tasks: () => [...run.tasks.values()].map((t) => ({ id: t.id, to: t.to.name, text: t.text, check: t.check })),
    answer: (id, by, facts) => run.answer(id, by, facts),
    report: (event, by) => report(run, event, by),
    changeMovingDay: (day) => page.changeMovingDay(day),
    changeNewAddress: (address) => page.changeNewAddress(address),
    cancel: () => page.cancel(),
    status: () => page.status,
  };
}

const deposit = { at: '2027-03-03 12:00', do: (m: Machine) => m.report('deposit paid', 'bank') };
const bill = { at: '2027-05-20 12:00', do: (m: Machine) => m.report('bill paid', 'bank') };
const cancel = (at: string) => ({ at, do: (m: Machine) => m.cancel() });
const toDay = (at: string, day: string) => ({ at, do: (m: Machine) => m.changeMovingDay(day) });

const play = (plan: Partial<Plan> = {}, until?: string) =>
  new Office({ reply: helpful(), happens: [deposit, bill], machine: byHand, ...plan }).play(until);

test('a move goes from the first request to the last bill', async () => {
  const office = await play();
  assert.deepEqual(office.toCustomer, [
    '03-01 We can move you for £1,800, with a deposit of £300. Shall we?',
    '03-01 We hold 14 May 2027 for you. Please pay the deposit of £300.',
    '03-01 If you cancel in the last 7 days, we keep the deposit.',
    '03-03 Your move is booked. Team Birch will come on 14 May 2027.',
    '05-12 We come on 14 May 2027 at 8 in the morning. Please empty the fridge.',
    '05-14 Do you have the keys to 9 Quay Street, Leith?',
    '05-14 Is anything damaged or missing?',
    '05-14 Your last bill is £1,500. The deposit is already taken off.',
    '05-20 Thank you, Ana Reyes. Enjoy your new home.',
  ]);
  assert.deepEqual(office.did(), ['book the crew', 'book the truck', 'get a parking permit']);
  assert.deepEqual(office.statuses, [
    'We are working out your price.',
    'We are making your booking.',
    'Everything is booked for 14 May 2027.',
    'Your home is on its way.',
    'You have moved. We are settling the rest.',
    undefined,
  ]);
  assert.deepEqual(office.told('crews@larchmoves.example'), [
    '05-04 Please bring the boxes.',
    '05-14 Please load the truck.',
    '05-14 Please carry everything in.',
  ]);
});

test('reminders come after 3 and 7 days, and silence closes the quote after 14', async () => {
  const office = await play({ reply: helpful({ 'We can move you': undefined }), happens: [] });
  const quote = 'We can move you for £1,800, with a deposit of £300. Shall we?';
  assert.deepEqual(office.toCustomer, [
    `03-01 ${quote}`,
    `03-04 Reminder: ${quote}`,
    `03-08 Reminder: ${quote}`,
    '03-15 Thank you for asking us. We have closed your quote.',
  ]);
  assert.deepEqual(office.did(), []);
});

test('work goes to someone else when nobody does it, and the first can no longer answer', async () => {
  let late = true;
  const office = await play({
    reply: helpful({ 'surveyor: Please visit': undefined }),
    happens: [{ at: '2027-03-06 10:30', do: async (m) => (late = await m.answer('visit the old home', 'surveyor', { volume: 1, permitNeeded: false })) }],
  }, '2027-03-07 00:00');
  assert.equal(late, false);
  assert.deepEqual(office.told('surveys@larchmoves.example').map((t) => t.slice(0, 5)), ['03-01', '03-04']);
  assert.equal(office.told('planning@larchmoves.example')[0], '03-06 Please visit the old home.');
});

test('a high price needs approval: by the manager, or after a day by the owner', async () => {
  const prices = (times: number) => ({ facts: { price: [9000, 7000, 4000][times - 1]!, deposit: 300 } });
  const refused = await play({ reply: helpful({ 'Please set the price': prices, 'Do you approve': { facts: { yes: false } } }) });
  assert.deepEqual(refused.told('manager@larchmoves.example').slice(0, 2).map((t) => t.slice(6)), [
    'Do you approve this price? £9,000',
    'Do you approve this price? £7,000',
  ]);
  assert.match(refused.toCustomer[0]!, /£4,000/);

  const owner = await play({ reply: helpful({ 'Please set the price': prices, 'manager: Do you': undefined }) });
  assert.deepEqual(owner.told('owner@larchmoves.example'), ['03-02 Do you approve this price? £9,000']);
  assert.match(owner.toCustomer[0]!, /£9,000/);

  const nobody = await play({ reply: helpful({ 'Please set the price': prices, 'Do you approve': undefined }) });
  assert.deepEqual(nobody.toCustomer, ['03-04 We are sorry. We could not make you an offer in time.']);
});

test('the whole price has a deadline', async () => {
  const office = await play({ begins: '2027-04-28 10:00', reply: helpful({ 'We can move you': undefined }), happens: [] });
  // The last day is 30 April.
  assert.equal(office.toCustomer.at(-1), '04-30 We are sorry. It is too late to plan your move.');
  assert.equal(office.now, moment('2027-05-01 00:00'));
});

test('a service is asked again, and then a person does the work', async () => {
  const no = (what: string, times: number) => (call: { what: string }, n: number) => (call.what === what && n <= times ? new Refused() : undefined!);
  const twice = await play({ service: no('book the truck', 2) });
  assert.equal(twice.asked.filter((w) => w === 'book the truck').length, 3);
  const never = await play({
    service: no('book the truck', 99),
    reply: helpful({ 'Please book the truck': { after: 600, facts: { truck: 'A rented one' } } }),
    happens: [deposit, cancel('2027-04-01 10:00')],
  });
  assert.equal(never.asked.filter((w) => w === 'book the truck').length, 5);
  assert.ok(never.told('planning@larchmoves.example').includes('03-01 Please book the truck. planning board could not.'));
  // Who did it undoes it.
  assert.deepEqual(never.did().slice(-3), ['pay the deposit back', 'return the permit', 'release the crew']);
  assert.ok(never.told('planning@larchmoves.example').includes('04-01 Please release the truck.'));
});

test('cancelling undoes what was done, latest first', async () => {
  const early = await play({ happens: [deposit, cancel('2027-05-05 09:00')] });
  assert.equal(early.toCustomer.at(-1), '05-05 Your move is cancelled.');
  assert.equal(early.told('crews@larchmoves.example').at(-1), '05-05 Please collect the boxes.');
  assert.deepEqual(early.did().slice(3), ['pay the deposit back', 'return the permit', 'release the truck', 'release the crew']);
  for (const call of early.done.slice(3)) assert.ok(call.undoes);

  const late = await play({ happens: [deposit, cancel('2027-05-07 09:00')] });
  assert.deepEqual(late.did().slice(3), ['return the permit', 'release the truck', 'release the crew']);

  const tooLate = await play({ happens: [deposit, bill, cancel('2027-05-14 07:00')] });
  assert.match(tooLate.toCustomer.at(-1)!, /Enjoy your new home/);
});

test('an undo that takes 3 days goes to the planner, and the others wait for it', async () => {
  const office = await play({
    reply: helpful({ 'crew leader: Please collect': undefined }),
    happens: [deposit, cancel('2027-05-05 09:00')],
  });
  assert.ok(office.told('planning@larchmoves.example').includes('05-08 Please collect the boxes.'));
  // The refund depends on the day of cancelling, not on the day of the refund.
  assert.equal(office.did()[3], 'pay the deposit back');
  assert.ok(office.done[3]!.at > moment('2027-05-08 09:00'));
});

test('without keys everything is stored, and each week is charged until they arrive', async () => {
  const keys = { at: '2027-06-01 12:00', do: (m: Machine) => m.report('keys received', 'customer') };
  const lastBill = { ...bill, at: '2027-07-20 12:00' };
  const office = await play({ reply: helpful({ 'Do you have the keys': { facts: { yes: false } } }), happens: [deposit, keys, lastBill] });
  assert.deepEqual(office.done.filter((c) => c.what.startsWith('charge')).map((c) => new Date(c.at).toISOString().slice(5, 10)), ['05-21', '05-28']);
  assert.equal(new Set(office.done.map((c) => c.id)).size, office.done.length);
  assert.ok(office.statuses.includes('Your things are in our store.'));
  assert.ok(office.toCustomer.includes('06-01 We bring your things on 1 July 2027, at 8 in the morning.'));
  assert.equal(office.told('crews@larchmoves.example').at(-1), '07-01 Please carry everything in.');

  const silent = await play({ reply: helpful({ 'Do you have the keys': undefined, 'manager: We are waiting': undefined }), happens: [deposit] }, '2027-12-31 00:00');
  assert.equal(silent.did().filter((w) => w.startsWith('charge')).length, 26);
  assert.ok(silent.told('manager@larchmoves.example').includes('11-19 We are waiting: keys received.'));
});

test('each damaged thing has a claim of its own', async () => {
  const office = await play({
    reply: helpful({
      'Is anything damaged': { facts: { damagedItems: ['the lamp', 'the piano', 'the mirror', 'a box'] } },
      'What was this worth: the mirror': undefined,
      'Please judge the damage': (times) => ({ facts: { compensation: [80, 2000, 0][times - 1]! } }),
    }),
    happens: [deposit, { ...bill, at: '2027-06-20 12:00' }],
  });
  assert.deepEqual(office.toCustomer.filter((t) => /for this/.test(t)).map((t) => t.slice(6)).sort(), [
    'We are sorry. We do not pay for this: a box.',
    'We have paid you £2,000 for this: the piano.',
    'We have paid you £80 for this: the lamp.',
  ]);
  assert.ok(office.told('manager@larchmoves.example').includes('05-14 Do you approve this compensation? £2,000'));
  assert.ok(office.toCustomer.includes('05-28 Your last bill is £1,500. The deposit is already taken off.'));
});

test('a new day books again and then undoes the old bookings', async () => {
  const office = await play({ happens: [deposit, toDay('2027-04-01 10:00', '2027-06-18'), { ...bill, at: '2027-06-25 12:00' }] });
  assert.deepEqual(office.did().slice(3), [
    'book the crew', 'book the truck', 'get a parking permit',
    'return the permit', 'release the truck', 'release the crew',
  ]);
  assert.equal(office.done[3]!.facts['movingDay'], '2027-06-18');
  assert.equal(office.done[8]!.undoes, office.done[0]!.id);
  assert.ok(office.toCustomer.includes('04-01 Your move is now on 18 June 2027.'));
  assert.ok(office.toCustomer.includes('06-16 We come on 18 June 2027 at 8 in the morning. Please empty the fridge.'));
  // Cancelling afterwards undoes the new bookings.
  const cancelled = await play({ happens: [deposit, toDay('2027-04-01 10:00', '2027-06-18'), cancel('2027-04-02 10:00')] });
  assert.deepEqual(cancelled.did().slice(9), ['return the permit', 'release the truck', 'release the crew', 'pay the deposit back']);
  assert.equal(cancelled.done.at(-2)!.undoes, cancelled.done[3]!.id);
});

test('a new day that is not possible changes nothing', async () => {
  const office = await play({
    service: (call, times) => (call.what === 'book the truck' && times > 1 ? new Refused() : undefined!),
    happens: [deposit, toDay('2027-04-01 10:00', '2027-06-18'), bill],
  });
  assert.deepEqual(office.did().slice(3), ['book the crew', 'get a parking permit', 'return the permit', 'release the crew']);
  assert.equal(office.done.at(-1)!.undoes, office.done[3]!.id);
  assert.ok(office.toCustomer.includes('04-01 That day is not possible. Your move stays on 14 May 2027.'));
  assert.ok(office.toCustomer.some((t) => t.startsWith('05-12 We come on 14 May 2027')));
});

test('changes have limits', async () => {
  const answers: boolean[] = [];
  const attempt = (at: string, act: (m: Machine) => Promise<boolean>) => ({ at, do: async (m: Machine) => void answers.push(await act(m)) });
  const office = await play({
    happens: [
      deposit, bill,
      attempt('2027-04-01 10:00', (m) => m.changeMovingDay('2027-04-21')),
      attempt('2027-05-01 10:00', (m) => m.changeMovingDay('2027-07-21')),
      attempt('2027-05-12 10:00', (m) => m.changeNewAddress('1 Shore, Leith')),
      attempt('2027-05-13 10:00', (m) => m.changeNewAddress('2 Shore, Leith')),
      attempt('2027-05-14 07:30', (m) => m.cancel()),
    ],
  });
  assert.deepEqual(answers, [false, false, true, false, false]);
  assert.ok(office.told('planning@larchmoves.example').includes('05-12 Ana Reyes now moves to 1 Shore, Leith. Please check the plan.'));
  assert.ok(office.toCustomer.includes('05-14 Do you have the keys to 1 Shore, Leith?'));
});

const full: Partial<Plan> = {
  reply: helpful({
    'Do you have the keys': { facts: { yes: false } },
    'Please set the price': { facts: { price: 6000, deposit: 300 } },
    'Is anything damaged': { facts: { damagedItems: ['the lamp', 'the piano'] } },
  }),
  happens: [
    deposit,
    toDay('2027-04-01 10:00', '2027-06-18'),
    { at: '2027-07-10 12:00', do: (m) => m.report('keys received', 'customer') },
    { ...bill, at: '2027-08-20 12:00' },
  ],
};
/** What the world saw: what services did, and what customers were told. */
const seen = (office: Office) => ({
  did: office.done.map((c) => `${c.what} for ${c.facts['movingDay']}`).sort(),
  told: office.toCustomer.map((t) => t.slice(6)).sort(),
});

test('a restart at any point changes nothing that anyone sees', async () => {
  const wanted = await play(full);
  assert.ok(wanted.points > 200);
  for (let failsAt = 1; failsAt <= wanted.points; failsAt++) {
    const office = await play({ ...full, failsAt });
    assert.equal(office.restarts, 1);
    assert.deepEqual(seen(office), seen(wanted), `failed at ${failsAt}`);
  }
});

test('cancelling at any point leaves nothing behind, with a restart in the middle too', async () => {
  const normal = await play();
  const times = [...new Set(normal.entries.map((e) => e.at))].filter((at) => at < moment('2027-05-14 00:00'));
  assert.ok(times.length > 5);
  for (const at of times) {
    for (const minute of [0, 1]) {
      const when = new Date(calendarText(at + minute * 60_000)).toISOString();
      const happens = [deposit, bill, cancel(`${when.slice(0, 10)} ${when.slice(11, 16)}`)];
      const plain = await play({ happens });
      for (let failsAt = 0; failsAt <= plain.points; failsAt += 7) {
        const office = await play({ happens, failsAt });
        assert.equal(office.toCustomer.at(-1)!.slice(6), 'Your move is cancelled.');
        const undone = new Set(office.done.map((c) => c.undoes));
        for (const call of office.done.filter((c) => /^(book|get)/.test(c.what))) assert.ok(undone.has(call.id), `${when} ${failsAt} ${call.what}`);
        assert.equal(undone.size - (undone.has(undefined) ? 1 : 0), office.done.filter((c) => c.undoes).length);
      }
    }
  }
});

const calendarText = (at: number) => `${new Date(at).toLocaleString('sv-SE', { timeZone: 'Europe/London' }).replace(' ', 'T')}Z`;

test('a restart while the process ends undoes the same', async () => {
  const unpaid: Partial<Plan> = { happens: [{ at: '2027-03-20 12:00', do: (m) => m.report('deposit paid', 'bank') }, toDay('2027-04-01 10:00', '2027-06-18')] };
  const late: Partial<Plan> = {
    begins: '2027-04-28 10:00',
    reply: helpful({ 'Please get a parking permit': undefined }),
    service: ({ what }) => (what === 'get a parking permit' ? new Refused() : undefined!),
    happens: [],
  };
  for (const [plan, end] of [[unpaid, /gave your day away/], [late, /too late to plan/]] as const) {
    const wanted = await play(plan);
    assert.match(wanted.toCustomer.at(-1)!, end);
    assert.deepEqual(wanted.did().slice(-2), ['release the truck', 'release the crew']);
    for (let failsAt = 1; failsAt <= wanted.points; failsAt++) assert.deepEqual(seen(await play({ ...plan, failsAt })), seen(wanted), `failed at ${failsAt}`);
  }
});

test('someone finds out when a call may or may not have worked', async () => {
  const lost = (call: { what: string }, times: number) => (call.what === 'get a parking permit' && times === 1 ? new Error('no answer') : undefined!);
  const office = await play({ service: lost });
  assert.ok(office.told('planning@larchmoves.example').includes('03-01 Did this work? council: get a parking permit'));
  assert.equal(office.did().filter((w) => w === 'get a parking permit').length, 1);
  // The bank recognises a second request, so nobody is asked.
  const bank = await play({
    reply: helpful({ 'Is anything damaged': { facts: { damagedItems: ['the lamp'] } } }),
    service: (call, times) => (call.what === 'pay the compensation' && times === 1 ? new Error('no answer') : undefined!),
  });
  assert.equal(bank.asked.filter((w) => w === 'pay the compensation').length, 2);
  assert.equal(bank.did().filter((w) => w === 'pay the compensation').length, 1);
});

test('moves that began with an older process go on', async () => {
  const [at, by] = [moment('2027-03-01 10:00'), 'surveyor'];
  const begun: Entry[] = [
    { key: 'request', what: 'done', at, facts: { ...request } },
    { key: 'look at the old home', what: 'begun', at },
    { key: 'look at the old home/asked', what: 'told', at, text: 'Please look at the old home.', by },
    { key: 'look at the old home', what: 'done', at, by, facts: { volume: 32, permitNeeded: true } },
    { key: 'measure the doors', what: 'begun', at },
  ];
  const resume = async (entries: Entry[]) => {
    const office = new Office({ reply: helpful(), happens: [deposit, bill], machine: byHand });
    office.entries = entries;
    return office.play();
  };
  const early = await resume([...begun]);
  assert.deepEqual(early.told('surveys@larchmoves.example'), []);
  assert.ok(early.did().includes('get a parking permit'));

  const booked = await resume([
    ...begun,
    { key: 'set the price', what: 'done', at, by: 'planner', facts: { price: 1800, deposit: 300 } },
    { key: 'accept the price', what: 'done', at, by: 'customer', facts: { yes: true } },
    { key: 'book the crew', what: 'done', at, by: 'planning board', facts: { crew: 'Team Birch' }, id: 'old-1' },
    { key: 'book the truck', what: 'done', at, by: 'planning board', facts: { truck: 'LM 12' }, id: 'old-2' },
    { key: 'hold the day', what: 'told', at, by: 'customer', text: 'We hold 14 May 2027 for you.' },
  ]);
  assert.deepEqual(booked.did(), []);
  assert.match(booked.toCustomer.at(-1)!, /Enjoy your new home/);
});

test('a move that stays open is reported a year after its day', async () => {
  const office = await play({ reply: helpful({ 'manager: We are waiting': undefined }), happens: [deposit] });
  assert.equal(office.told('manager@larchmoves.example').at(-1), '05-14 The move of Ana Reyes is still open.');
  assert.equal(office.now, moment('2028-05-15 00:00'));
});

test('after a year nobody can tell whose move it was, and after seven it is gone', async () => {
  const office = await play({ reply: helpful({ 'Is anything damaged': { facts: { damagedItems: ['the lamp of Ana Reyes'] } } }) });
  const world = { now: () => office.now, journal: { read: async () => office.entries, replace: async (e: Entry[]) => void (office.entries = e) } } as unknown as World;
  const [forget, remove] = tidyDue(office.entries);
  await tidy(world);
  assert.match(JSON.stringify(office.entries), /Ana Reyes/);
  office.now = forget!;
  await tidy(world);
  const kept = JSON.stringify(office.entries);
  for (const fact of ['Ana Reyes', 'ana@reyes', 'Mill Lane', 'Quay Street', 'photo-1']) assert.ok(!kept.includes(fact), fact);
  assert.match(kept, /We have paid you £150/);
  office.now = remove!;
  await tidy(world);
  assert.deepEqual(office.entries, []);
});

test('days follow the clocks of London', async () => {
  // Summer time begins on 28 March 2027.
  const office = await play({ begins: '2027-03-26 10:00', reply: helpful({ 'We can move you': undefined }), happens: [] });
  assert.equal(office.sent.find((m) => m.text.startsWith('Reminder'))!.at, moment('2027-03-29 10:40'));
});
