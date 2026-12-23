import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';

import { encore } from './encore.ts';
import type { Backend } from './engine/promises.ts';
import type { Args } from './engine/world.ts';
import { FakeWorld } from './fake-world.test.ts';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const SHOW = 'EU-opera';
/** `SEEDS=300` tries as many ways to lose messages. */
const SEEDS = Array.from({ length: Number(process.env['SEEDS'] ?? 6) }, (_, i) => i * 11 + 11);

/** The backend under test. Another implementation can take the same tests. */
const backend: Backend = process.env['BACKEND'] ? (await import(process.env['BACKEND'])).default : encore;

async function start(t: TestContext, seed = 1, now = Date.UTC(2026, 11, 1)) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now });
  const world = new FakeWorld(backend, seed);
  t.mock.method(Math, 'random', () => world.random());
  t.after(() => world.stop());

  const wait = async (ms: number, step = 20) => {
    for (let past = 0; past < ms; past += step) {
      t.mock.timers.tick(Math.min(step, ms - past));
      for (let i = 0; i < 40; i++) await Promise.resolve();
      await new Promise((done) => setImmediate(done));
    }
  };
  /** Waits until it is there, and gives the answer or the words of the refusal. */
  const get = async (work: Promise<Args>, upTo = 30 * SECOND): Promise<any> => {
    let result: unknown;
    let done = false;
    work.then((v) => (result = v), (e: Error) => (result = e.message || e.constructor.name)).finally(() => (done = true));
    for (let past = 0; !done && past < upTo; past += 20) await wait(20);
    assert.ok(done, 'no answer at all');
    return result;
  };
  const addShow = async (show = SHOW, seats = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8']) => {
    const about = { show, artist: 'Rosa', city: 'Lyon', startTime: 5, seats, price: 40 };
    assert.deepEqual(await get(world.person('promoters:EU-pia')('add a show', about)), {});
    await wait(2 * SECOND);
  };
  const buy = async (person: ReturnType<FakeWorld['person']>, basket: string, seats: string[], show = SHOW) => {
    const held = await get(person('hold seats', { show, basket: `${show}/${basket}`, seats }));
    return typeof held === 'string' ? held : get(person('buy tickets', { basket: `${show}/${basket}`, card: '4242' }));
  };
  const ann = world.person('customers:EU-ann');
  const bob = world.person('customers:US-bob');
  return { world, wait, get, addShow, buy, ann, bob };
}

const paid = (world: FakeWorld) => [...world.charges.values()].filter((c) => !c.refunded);

test('from a new show to the door', async (t) => {
  const { world, wait, get, addShow, buy, ann, bob } = await start(t);
  await addShow();
  await get(ann('change my details', { name: 'Ann', email: 'ann@example.com' }));
  await get(bob('change my details', { name: 'Bob', email: 'bob@example.com' }));
  assert.equal((await get(ann('find shows', { city: 'Lyon' }))).showsFound[0].artist, 'Rosa');

  const { order } = await buy(ann, '1', ['A1', 'A2']);
  assert.ok(order);
  assert.ok((await buy(bob, '2', ['A3'])).order);
  await wait(12 * SECOND);
  assert.deepEqual(world.emails.sort(), ['ann@example.com', 'bob@example.com']);
  assert.deepEqual(paid(world).map((c) => c.amount), [80, 40]);

  const { tickets } = await get(ann('see my tickets', { show: SHOW }));
  assert.deepEqual(tickets.map((x: Args) => x['seat']), ['A1', 'A2']);
  const page = await get(ann('open show page', { show: SHOW }));
  assert.deepEqual(page, {
    artist: 'Rosa', city: 'Lyon', startTime: 5, price: 40, suggestedShows: [], freeSeats: ['A4', 'A5', 'A6', 'A7', 'A8'],
  });

  const door = world.person('door staff:EU-dan');
  const scan = { show: SHOW, ticket: tickets[0].ticket, scan: 's1' };
  assert.deepEqual(await get(door('check in', scan)), { seat: 'A1' });
  // The same scan again, because the answer got lost; and another one.
  assert.deepEqual(await get(door('check in', scan)), { seat: 'A1' });
  assert.equal(await get(door('check in', { ...scan, scan: 's2' })), 'This ticket was already used.');
  assert.equal(await get(door('check in', { ...scan, ticket: 'no', scan: 's3' })), 'This ticket is not for this show.');
  assert.deepEqual(world.calls, []);
});

test('seats: one basket each, six for a person, eight minutes', async (t) => {
  const { wait, get, addShow, buy, ann, bob } = await start(t);
  await addShow();
  const hold = (who: typeof ann, basket: string, seats: string[]) => get(who('hold seats', { show: SHOW, basket: `${SHOW}/${basket}`, seats }));
  assert.deepEqual(await hold(ann, '1', ['A1', 'A2', 'A3', 'A4']), {});
  assert.deepEqual(await hold(ann, '1', ['A1', 'A2', 'A3', 'A4']), {});
  assert.equal(await hold(bob, '2', ['A4', 'A5']), 'Someone was faster. Pick other seats.');
  assert.equal(await hold(ann, '3', ['A5', 'A6', 'A7']), 'You can have 6 seats for a show.');
  assert.equal(await hold(ann, '4', ['Z9']), 'There is no such seat.');
  assert.equal((await get(ann('see basket', { basket: `${SHOW}/1` }))).totalPrice, 160);
  for (const what of ['see basket', 'let seats go']) assert.equal(await get(bob(what, { basket: `${SHOW}/1` })), 'Not allowed');
  assert.equal(await get(bob('buy tickets', { basket: `${SHOW}/1`, card: '1' })), 'Not allowed');

  await get(ann('let seats go', { basket: `${SHOW}/1` }));
  assert.ok((await buy(bob, '5', ['A4'])).order);
  assert.equal(await get(bob('let seats go', { basket: `${SHOW}/5` })), 'You have bought these seats.');
  assert.equal(await get(ann('buy tickets', { basket: `${SHOW}/5`, card: '1' })), 'Not allowed');
  await hold(ann, '6', ['A1']);
  await wait(8 * MINUTE + 5 * SECOND, 250);
  assert.equal(await get(ann('buy tickets', { basket: `${SHOW}/6`, card: '1' })), 'Your time is up. Pick your seats again.');
  assert.deepEqual((await get(ann('list free seats', { show: SHOW }))).freeSeats, ['A1', 'A2', 'A3', 'A5', 'A6', 'A7', 'A8']);
});

test('a card that is declined, and then another one', async (t) => {
  const { world, wait, get, addShow, ann } = await start(t);
  await addShow();
  const basket = `${SHOW}/1`;
  await get(ann('hold seats', { show: SHOW, basket, seats: ['A1'] }));
  assert.equal(await get(ann('buy tickets', { basket, card: 'empty' })), 'Your bank said no. Try another card.');
  await wait(3 * SECOND);
  assert.ok((await get(ann('buy tickets', { basket, card: 'full' }))).order);
  await wait(5 * SECOND);
  assert.deepEqual(paid(world), [{ amount: 40, card: 'full', refunded: false }]);
});

test('a bank that is too slow charges nobody for nothing', async (t) => {
  const { world, wait, get, addShow, ann } = await start(t);
  await addShow();
  const basket = `${SHOW}/1`;
  await get(ann('hold seats', { show: SHOW, basket, seats: ['A1'] }));
  world.bankTakes = 12 * SECOND;
  assert.equal(await get(ann('buy tickets', { basket, card: '1' })), 'Your bank does not answer. Try again.');
  world.bankTakes = 100;
  await wait(60 * SECOND, 100);
  assert.equal(paid(world).length, 0);
  assert.ok((await get(ann('buy tickets', { basket, card: '1' }))).order);
  assert.equal(paid(world).length, 1);
});

test('when the seats cannot be sold, the money goes back', async (t) => {
  const { world, wait, get, addShow, ann } = await start(t);
  await addShow();
  const basket = `${SHOW}/1`;
  await get(ann('hold seats', { show: SHOW, basket, seats: ['A1'] }));
  world.bankTakes = 2 * SECOND;
  const buying = ann('buy tickets', { basket, card: '1' });
  await wait(SECOND);
  for (const r of ['Europe', 'America']) for (const n of [1, 2]) world.down.add(`Seats/${r}/${n}`);
  assert.equal(await get(buying), 'Not sold. If you paid, you get it back.');
  await wait(5 * SECOND);
  world.down.clear();
  await wait(90 * SECOND, 100);
  assert.equal(world.charges.size, 1);
  assert.equal(paid(world).length, 0);
  // The seats are still held, so it can be tried again.
  assert.ok((await get(ann('buy tickets', { basket, card: '1' }))).order);
});

test('a machine that stops halfway leaves nothing half done', async (t) => {
  const { world, wait, get, addShow, ann } = await start(t);
  await addShow();
  const basket = `${SHOW}/1`;
  await get(ann('hold seats', { show: SHOW, basket, seats: ['A1'] }));
  world.bankTakes = SECOND;
  void ann('buy tickets', { basket, card: '1' }).catch(() => {});
  await wait(900);
  for (const r of ['Europe', 'America']) for (const n of [1, 2]) world.down.add(`Orders/${r}/${n}`);
  await wait(3 * MINUTE, 250);
  world.down.clear();
  await wait(MINUTE, 250);
  assert.equal(paid(world).length, world.rows('Orders', 'orders').length);
  assert.equal(world.rows('Orders', 'all or nothing').length, 0);
});

test('whatever gets lost, everyone who paid has a seat, and one of everything', async (t) => {
  for (const seed of SEEDS) {
    await t.test(`seed ${seed}`, async (t) => {
      const { world, wait, get, addShow } = await start(t, seed);
      const seats = Array.from({ length: 30 }, (_, i) => `S${i}`);
      await addShow(SHOW, seats);
      Object.assign(world, { loses: 0.08, repeats: 0.2, slowest: 200 });
      const people = Array.from({ length: 14 }, (_, i) => `${i % 2 ? 'US' : 'EU'}-p${i}`);
      await Promise.all(
        people.map(async (id, i) => {
          const person = world.person(`customers:${id}`);
          const act = async (what: string, args: Args) => {
            for (let n = 0; n < 6; n++) {
              const got = await person(what, args).catch((e: Error) => e);
              if (!(got instanceof Error) || /faster|time is up/.test(got.message)) return got;
              await new Promise((done) => setTimeout(done, 5 * SECOND));
            }
            return new Error('gave up');
          };
          const run = async () => {
            await act('change my details', { name: id, email: `${id}@example.com` });
            const basket = `${SHOW}/${id}`;
            await act('hold seats', { show: SHOW, basket, seats: [seats[(i * 2) % 20]!, seats[(i * 2 + 1) % 20]!] });
            await act('buy tickets', { basket, card: id });
          };
          void run();
        }),
      );
      await wait(4 * MINUTE, 50);
      Object.assign(world, { loses: 0, repeats: 0, slowest: 10 });
      await wait(10 * MINUTE, 250);

      const orders = world.rows<{ customer: string; seats: string[] }>('Orders', 'orders').map(([, o]) => o);
      assert.ok(orders.length >= 3, `${orders.length} orders`);
      const sold = orders.flatMap((o) => o.seats);
      assert.equal(new Set(sold).size, sold.length);
      assert.deepEqual(paid(world).map((c) => c.card).sort(), orders.map((o) => o.customer).sort());
      const tickets = world.rows<{ seat: string }>('Tickets', 'tickets').map(([, x]) => x.seat);
      assert.deepEqual(tickets.sort(), sold.sort());
      assert.deepEqual([...world.emails].sort(), orders.map((o) => `${o.customer}@example.com`).sort());
      const { freeSeats } = await get(world.person('customers:EU-late')('list free seats', { show: SHOW }));
      assert.equal(freeSeats.length, 30 - sold.length);
      assert.deepEqual(world.calls, []);
    });
  }
});

test('a region is lost: sales go on, and personal data waits for it', async (t) => {
  const { world, wait, addShow, buy, get, ann } = await start(t);
  await addShow();
  await get(ann('change my details', { name: 'Ann', email: 'ann@example.com' }));
  world.down.add('Europe');
  const traveller = world.person('customers:EU-ann', 'America');
  assert.ok((await buy(traveller, '1', ['A1'])).order);
  assert.equal(await get(traveller('change my details', { name: 'Ann', email: 'new@example.com' })), 'change my details');
  await wait(2 * MINUTE, 250);
  assert.deepEqual(world.emails, []);
  world.down.clear();
  await wait(3 * MINUTE, 250);
  assert.deepEqual(world.emails, ['ann@example.com']);
});

test('while regions cannot see each other, each sells its own shows', async (t) => {
  const { world, wait, addShow, buy, ann, bob } = await start(t);
  await addShow();
  await addShow('US-jazz');
  world.cut = true;
  assert.ok((await buy(ann, '1', ['A1'])).order);
  assert.ok((await buy(bob, '1', ['A1'], 'US-jazz')).order);
  assert.equal(await buy(bob, '2', ['A2']), 'hold seats');
  world.cut = false;
  await wait(2 * MINUTE, 250);
  assert.equal(world.rows('Suggestions', 'visits').length, 2);
});

test('news that cannot be delivered in time becomes a call to the team', async (t) => {
  const plans = backend.services.find((s) => s.name === 'Mail')!.follows[0]!.needs!;
  // Half an hour instead of a day, for the sake of time.
  const before = structuredClone(plans);
  for (const plan of Object.values(plans)) Object.assign(plan, { keepTryingMs: HOUR / 2 });
  t.after(() => Object.assign(plans, before));
  const { world, wait, get, addShow, buy, ann } = await start(t);
  await addShow();
  await get(ann('change my details', { name: 'Ann', email: 'ann@example.com' }));
  for (const r of ['Europe', 'America']) world.down.add(`Postbox/${r}`);
  await buy(ann, '1', ['A1']);
  await wait(2 * MINUTE);
  assert.deepEqual([world.emails, world.calls], [[], []]);
  await wait(HOUR, SECOND);
  assert.equal(world.calls.length, 1);
  assert.match(world.calls[0]!, /tickets ready/);
});

test('the page works without what it can do without', async (t) => {
  const { world, wait, addShow, get, ann } = await start(t);
  await addShow();
  for (const n of [1, 2]) world.down.add(`Shows/Europe/${n}`).add('Shows/America/2');
  const page = () => get(ann('open show page', { show: SHOW }));
  // The first ones to ask find out which machines are silent.
  for (let i = 0; i < 3; i++) await page();
  assert.equal((await page()).freeSeats.length, 8);
  for (const service of ['Seats', 'Suggestions']) for (const r of ['Europe', 'America']) for (const n of [1, 2]) world.down.add(`${service}/${r}/${n}`);
  await wait(MINUTE, 100);
  const without = await page();
  assert.equal(without.freeSeats.length, 8);
  assert.equal(without.suggestedShows, undefined);
  await wait(5 * MINUTE, 250);
  assert.equal(await page(), 'open show page');
});

test('nobody loses sight of a ticket they have seen', async (t) => {
  const { world, wait, addShow, get, buy, ann } = await start(t);
  await addShow();
  await get(ann('see my tickets', { show: SHOW }));
  world.copyLag = 30 * SECOND;
  await buy(ann, '1', ['A1']);
  await wait(61 * SECOND, 100);
  const many = async () => {
    const seen = [];
    for (let i = 0; i < 6; i++) seen.push((await get(ann('see my tickets', { show: SHOW }))).tickets.length);
    return seen;
  };
  const seen = await many();
  assert.deepEqual(seen, [...seen].sort());
  assert.equal(seen.at(-1), 1);
});

test('who may ask for what', async (t) => {
  const { world, get, addShow, ann } = await start(t);
  await addShow();
  assert.equal(await get(ann('add a show', { show: 'EU-x' })), 'Not allowed');
  assert.equal(await get(ann('find address', { customer: 'EU-ann' })), 'Not allowed');
  assert.equal(await get(world.as(null, 'check in', { show: SHOW, ticket: '1', scan: '1' })), 'Not allowed');
  assert.equal(await get(world.as('Mail', 'take payment', { basket: `${SHOW}/1` })), 'Not allowed');
  assert.equal((await get(ann('list every show'))).showsFound.length, 1);
});

test('an offer that has ended says what to do instead', async (t) => {
  const { get, ann } = await start(t, 1, Date.UTC(2027, 2, 1));
  assert.equal(await get(ann('list every show')), 'Update the app to find shows.');
});

test('cards are not kept, and personal data is not read outside its region', async (t) => {
  const { world, wait, get, addShow, ann } = await start(t);
  world.keeps.messages = true;
  await addShow();
  await get(ann('change my details', { name: 'Ann', email: 'ann@example.com' }));
  world.slowest = 300;
  await get(ann('hold seats', { show: SHOW, basket: `${SHOW}/1`, seats: ['A1'] }));
  assert.ok((await get(ann('buy tickets', { basket: `${SHOW}/1`, card: 'card-777' }))).order);
  await wait(20 * SECOND);
  assert.deepEqual(world.emails, ['ann@example.com']);
  const kept = JSON.stringify([...world.stored.values()].map((s) => [...s.tables].map(([name, rows]) => [name, [...rows]])));
  assert.ok(!kept.includes('card-777'));
  const told = world.messages.filter((m) => m.text.includes('ann@example.com'));
  assert.ok(told.length > 0 && told.every((m) => m.region === 'Europe'));
});

test('a rush: a line in order, turns that end, and no more than ten tries a minute', async (t) => {
  const { world, wait, get, addShow, buy, ann, bob } = await start(t);
  const turns = backend.line.turns;
  backend.line.turns = 2;
  t.after(() => (backend.line.turns = turns));
  await addShow();
  const [eve, joe] = ['EU-eve', 'EU-joe'].map((id) => world.person(`customers:${id}`)) as [typeof ann, typeof ann];
  const hold = (who: typeof ann, basket: string, seat: string) => get(who('hold seats', { show: SHOW, basket: `${SHOW}/${basket}`, seats: [seat] }));
  assert.deepEqual(await hold(ann, 'a', 'A1'), {});
  assert.deepEqual(await hold(bob, 'b', 'A2'), {});
  assert.equal(await hold(eve, 'e', 'A3'), 'You are in line. Your place is 1.');
  assert.equal(await hold(joe, 'j', 'A4'), 'You are in line. Your place is 2.');
  assert.ok((await get(ann('buy tickets', { basket: `${SHOW}/a`, card: '1' }))).order);
  assert.equal(await hold(joe, 'j', 'A4'), 'You are in line. Your place is 1.');
  assert.deepEqual(await hold(eve, 'e', 'A3'), {});
  await wait(10 * MINUTE, 250);
  assert.deepEqual(await hold(joe, 'j', 'A4'), {});
  for (let i = 0; i < 9; i++) await hold(joe, `more ${i}`, 'Z');
  assert.equal(await hold(joe, 'more 9', 'Z'), 'We are very busy. Try again in a minute.');
  assert.deepEqual(await hold(joe, 'j', 'A4'), {});
});

test('three thousand people at once: buying goes on, and searching stops first', async (t) => {
  const { world, wait, get, addShow } = await start(t);
  await addShow(SHOW, Array.from({ length: 200 }, (_, i) => `S${i}`));
  const count: Record<string, number> = {};
  const note = (what: string) => (r: unknown) => void (count[`${what} ${r instanceof Error ? r.message || 'busy' : 'ok'}`] = (count[`${what} ${r instanceof Error ? r.message || 'busy' : 'ok'}`] ?? 0) + 1);
  world.slowest = 60;
  for (let i = 0; i < 3000; i++) {
    const person = world.person(`customers:EU-${i}`);
    void person('find shows', { city: `City ${i}` }).catch((e) => e).then(note('find'));
    if (i >= 100) continue;
    const basket = `${SHOW}/${i}`;
    void person('hold seats', { show: SHOW, basket, seats: [`S${i}`] })
      .then(() => person('buy tickets', { basket, card: `${i}` }))
      .catch((e) => e)
      .then(note('buy'));
  }
  await wait(30 * SECOND);
  assert.equal(count['buy ok'], 100, JSON.stringify(count));
  assert.ok(count['find busy']! > 0, JSON.stringify(count));
  assert.equal(paid(world).length, 100);
  assert.ok((await get(world.person('customers:EU-x')('find shows', { city: 'Lyon' }))).showsFound);
});

test('a new version gets more and more to do, or goes back', async (t) => {
  for (const good of [true, false]) {
    await t.test(good ? 'good' : 'bad', async (t) => {
      const { world, wait, addShow } = await start(t);
      await addShow();
      let asked = 0;
      const broken = () => (asked++, !good);
      for (const region of ['Europe', 'America'] as const) world.add('Shows', region, 2, 'new', broken);
      const people = ['EU-a', 'EU-b', 'US-c'].map((id) => world.person(`customers:${id}`));
      const crowd = async (ms: number) => {
        const answers: Promise<boolean>[] = [];
        for (let past = 0; past < ms; past += 250) {
          for (const p of people) answers.push(p('find shows', { city: `${past}` }).then(() => true, () => false));
          await wait(250, 50);
        }
        await wait(SECOND);
        return (await Promise.all(answers)).filter((ok) => !ok).length;
      };
      const failed = await crowd(12 * MINUTE);
      assert.equal(failed, 0);
      assert.ok(asked > 0 && asked < 400, `${asked} of 8640`);
      assert.deepEqual(world.calls.length > 0, !good);
      if (good) await wait(70 * MINUTE, 500);
      asked = 0;
      await crowd(MINUTE);
      if (good) assert.ok(asked > 600, `${asked} of 720`);
      else assert.equal(asked, 0);
    });
  }
});
