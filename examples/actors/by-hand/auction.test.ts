import assert from 'node:assert/strict';
import { beforeEach, type TestContext, test } from 'node:test';

import { startAuction } from './auction.ts';
import { Bidder } from './bidder.ts';
import { Lot } from './lot.ts';
import type { Outside } from './outside.ts';
import { Sale } from './sale.ts';
import { Screen } from './screen.ts';
import { MemoryStore, settle } from './store.test.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let log: string[];
let bank: () => Promise<'taken' | 'declined'>;
beforeEach(() => {
  log = [];
  bank = async () => 'taken';
});

const outside: Outside = {
  website: { show: (screen, n) => void log.push(`${screen}: ${n.lot} ${n.status} ${n.price}`) },
  phone: {
    outbidNotice: (bidder, times) => void log.push(`${bidder} outbid ${times}`),
    wonNotice: (bidder, lot, price) => void log.push(`${bidder} won ${lot} ${price}`),
  },
  bank: {
    takePayment: (lot, bidder, totalDue) => {
      log.push(`take ${totalDue} from ${bidder} for ${lot}`);
      return bank();
    },
  },
  staff: { helpNeeded: (kind, key) => void log.push(`help ${kind} ${key}`) },
  rules: {
    lowestBid: (openingPrice, price) => (price === 0 ? openingPrice : price + 10),
    moneyLeft: (limit, pledges, lot) =>
      limit - Object.entries(pledges).reduce((sum, [other, pledge]) => sum + (other === lot ? 0 : pledge), 0),
    totalDue: (price) => price * 1.25,
    totals: (lots) => ({
      lotsStillOpen: lots.filter((l) => l.status === 'open').length,
      totalPaid: lots.reduce((sum, l) => sum + (l.status === 'paid' ? l.price : 0), 0),
    }),
  },
};

async function start(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const store = new MemoryStore();
  t.after(() => s.system.close());
  const s = {
    store,
    system: startAuction(outside, store),
    async wait(ms: number, step = Math.max(1_000, ms / 100)) {
      for (let past = 0; past < ms; past += step) {
        t.mock.timers.tick(Math.min(step, ms - past));
        await settle();
      }
    },
    async bid(lot: string, bidder: string, amount: number) {
      const answer = s.system.ask(Lot, lot, 'bid', { bidder, amount }, 5_000);
      await settle();
      return (await answer)?.answer;
    },
    /** The power goes out, and comes back. */
    async restart() {
      s.system.close();
      await settle();
      s.system = startAuction(outside, store);
      await settle();
    },
    state: (path: string) => (store.read(`state/${path}`) as { state: any }).state,
    did: () => log.splice(0),
  };
  for (const [bidder, limit] of [['ann', 1_000], ['ben', 1_000], ['cat', 100]] as const) {
    s.system.send(Bidder, bidder, 'register', { limit });
  }
  s.system.send(Sale, 'spring', 'addLot', { lot: 'L1', openingPrice: 50, closingTime: Date.now() + HOUR });
  s.system.send(Sale, 'spring', 'addLot', { lot: 'L2', openingPrice: 50, closingTime: Date.now() + HOUR });
  await settle();
  return s;
}

test('a lot from opening to being paid', async (t) => {
  const s = await start(t);
  assert.equal(await s.bid('L1', 'ann', 40), 'too low');
  assert.equal(await s.bid('L1', 'ann', 50), 'leading');
  assert.equal(await s.bid('L1', 'ann', 90), 'already leading');
  assert.equal(await s.bid('L1', 'ben', 100), 'leading');
  assert.equal(await s.bid('nowhere', 'ben', 100), 'not open');
  await s.wait(HOUR);
  assert.deepEqual(s.did(), ['ann outbid 1', 'ben won L1 100', 'take 125 from ben for L1']);
  assert.deepEqual(await s.system.ask(Sale, 'spring', 'tally', undefined, 1_000), { lotsStillOpen: 0, totalPaid: 100 });
  assert.equal(s.state('lot/L2').status, 'passed');
  assert.deepEqual(s.state('bidder/ben').pledges, {});
  assert.equal(await s.bid('L1', 'ann', 500), 'not open');
});

test('money can be pledged once', async (t) => {
  const s = await start(t);
  assert.equal(await s.bid('L1', 'cat', 60), 'leading');
  assert.equal(await s.bid('L2', 'cat', 60), 'over your limit');
  assert.equal(await s.bid('L1', 'ann', 70), 'leading');
  assert.equal(await s.bid('L2', 'cat', 60), 'leading');
});

test('two bids at the same moment are taken one after the other', async (t) => {
  const s = await start(t);
  const both = ['ann', 'ben'].map((bidder) => s.system.ask(Lot, 'L1', 'bid', { bidder, amount: 50 }, 5_000));
  assert.deepEqual((await Promise.all(both)).map((a) => a?.answer), ['leading', 'too low']);
});

test('a late bid keeps the lot open for two more minutes', async (t) => {
  const s = await start(t);
  await s.wait(HOUR - MINUTE);
  assert.equal(await s.bid('L1', 'ann', 50), 'leading');
  await s.wait(119_000);
  assert.equal(s.state('lot/L1').status, 'open');
  await s.wait(1_000);
  assert.equal(s.state('lot/L1').status, 'sold');
});

test('several outbids are one notice', async (t) => {
  const s = await start(t);
  await s.bid('L1', 'ann', 50);
  await s.bid('L2', 'ann', 50);
  await s.bid('L1', 'ben', 60);
  await s.bid('L2', 'ben', 60);
  await s.wait(9_000);
  assert.deepEqual(s.did(), []);
  await s.wait(1_000);
  assert.deepEqual(s.did(), ['ann outbid 2']);
});

test('screens see what they watch, until they leave', async (t) => {
  const s = await start(t);
  s.system.send(Screen, 'v1', 'watch', { lot: 'L1' });
  await settle();
  await s.wait(20 * MINUTE);
  await s.bid('L1', 'ann', 50);
  await s.bid('L2', 'ann', 50);
  assert.deepEqual(s.did(), ['v1: L1 open 0', 'v1: L1 open 50']);
  s.system.send(Screen, 'v1', 'leave', { lot: 'L1' });
  await settle();
  await s.bid('L1', 'ben', 60);
  assert.deepEqual(s.did(), []);
});

test('a declined payment is tried on three days, a silent bank every hour', async (t) => {
  const s = await start(t);
  bank = async () => 'declined';
  await s.bid('L1', 'ann', 100);
  await s.wait(HOUR);
  bank = () => new Promise(() => {});
  await s.wait(24 * HOUR);
  bank = async () => 'declined';
  await s.wait(26 * HOUR);
  assert.deepEqual(s.did(), [
    'ann won L1 100',
    'take 125 from ann for L1',
    'take 125 from ann for L1',
    'help invoice L1',
    'take 125 from ann for L1',
    'take 125 from ann for L1',
  ]);
  assert.equal(s.state('sale/spring').lots.L1.status, 'unpaid');
  assert.deepEqual(s.state('bidder/ann').pledges, {});
});

test('a failed bid is taken again from what was saved', async (t) => {
  const s = await start(t);
  s.store.failing.set('state/lot/L1', 2);
  assert.equal(await s.bid('L1', 'ann', 50), 'leading');
  assert.equal(s.state('lot/L1').price, 50);
  assert.deepEqual(s.state('bidder/ann').pledges, { L1: 50 });
});

test('a lot that keeps failing gives up and asks for help; what must arrive waits', async (t) => {
  const s = await start(t);
  s.store.failing.set('state/bidder/ann', 6);
  s.system.send(Bidder, 'ann', 'register', { limit: 5_000 });
  await settle();
  assert.deepEqual(s.did(), ['help bidder ann']);
  assert.equal(await s.bid('L1', 'ann', 2_000), 'try again');
  s.system.resume(Bidder, 'ann');
  await settle();
  assert.equal(s.state('bidder/ann').limit, 5_000);
  assert.equal(await s.bid('L1', 'ann', 2_000), 'leading');
});

test('everything goes on after the power goes out', async (t) => {
  const s = await start(t);
  await s.bid('L1', 'ann', 50);
  await s.restart();
  assert.equal(await s.bid('L1', 'ben', 60), 'leading');
  await s.wait(HOUR);
  assert.equal(s.state('invoice/L1').status, 'paid');
  assert.equal(s.state('sale/spring').lots.L1.price, 60);
});

test('a message that must arrive survives a restart before it was handled', async (t) => {
  const s = await start(t);
  s.system.send(Bidder, 'ann', 'register', { limit: 7 });
  s.system.close();
  await settle();
  assert.equal(s.state('bidder/ann').limit, 1_000);
  await s.restart();
  assert.equal(s.state('bidder/ann').limit, 7);
  assert.equal(s.store.list('mail/').length, 0);
});

test('a full mailbox refuses new messages, and a screen drops the oldest', async (t) => {
  const s = await start(t);
  const bids = Array.from({ length: 1_002 }, () => s.system.ask(Lot, 'L1', 'bid', { bidder: 'ann', amount: 1 }, 5_000));
  assert.equal((await Promise.all(bids)).filter((a) => a === undefined).length, 1);
  for (let i = 0; i < 12; i++) {
    s.system.send(Screen, 'v1', 'news', { lot: `n${i}`, status: 'open', price: 0, closingTime: 0 });
  }
  await settle();
  // The first is being handled, and one of the eleven that wait is dropped.
  assert.deepEqual(s.did().map((l) => l.split(' ')[1]), ['n0', ...Array.from({ length: 10 }, (_, i) => `n${i + 2}`)]);
});

test('thousands of lots at once', async (t) => {
  const s = await start(t);
  for (let i = 0; i < 2_000; i++) {
    s.system.send(Sale, 'big', 'addLot', { lot: `B${i}`, openingPrice: 1, closingTime: Date.now() + HOUR });
  }
  await settle();
  await Promise.all(Array.from({ length: 2_000 }, (_, i) => s.system.ask(Lot, `B${i}`, 'bid', { bidder: 'ann', amount: 1 }, 5_000)));
  assert.equal(Object.values(s.state('sale/big').lots).length, 2_000);
  const led = Array.from({ length: 2_000 }, (_, i) => s.state(`lot/B${i}`)).filter((l) => l.leadingBidder === 'ann');
  assert.equal(led.length, 1_000);
});
