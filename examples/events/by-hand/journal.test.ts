import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Device } from './device.ts';
import { line } from './history.ts';
import { type Answer, Journal, type Outside } from './journal.ts';
import { empty, type Entry, FLAT, type FlatEvent, type JournalEvent } from './model.ts';
import { reduce } from './reducer.ts';
import { balances, shares, spent, wayToSettle } from './totals.ts';
import { read, type Stored } from './versions.ts';

const DAY = 24 * 60 * 60_000;
const START = Date.UTC(2026, 2, 1);
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

/** A flat where Ana, Ben and Cem live, and the messages it sent. */
function flat() {
  const sent: string[] = [];
  const say = (what: string) => (about?: unknown) => void sent.push(typeof about === 'object' && about && 'paidTo' in about ? `${what} ${about.paidTo}` : what);
  const outside: Outside = {
    sendBalances: say('balances'),
    sendStatement: (_, person) => void sent.push(`statement ${person}`),
    tellPaid: say('paid'),
    tellPaidByMistake: say('mistake'),
    tellRepaymentRemoved: say('removed'),
    tellRepaymentBack: say('back'),
  };
  const journal = new Journal(outside);
  const time = { at: START };
  let count = 0;
  const now = () => ({ at: time.at, today: dayOf(time.at) });
  const answer = (by: string, event: JournalEvent, id = `e${++count}`): Answer => journal.record({ id, by, version: 3, event }, now());
  /** Records an event, and gives its id or why it was refused. */
  const act = (by: string, event: JournalEvent): string => {
    const got = answer(by, event);
    return 'refused' in got ? got.refused : `e${count}`;
  };
  for (const name of ['Ana', 'Ben', 'Cem']) act('ana', { type: 'personAdded', id: name.toLowerCase(), name });
  const balance = () => Object.fromEntries(balances(journal.state));
  return { journal, sent, time, now, act, answer, balance, outside };
}

const cost = (id: string, amount: number, more: object = {}): FlatEvent => ({
  type: 'costAdded', id, title: id, amount, day: '2026-03-01', paidBy: 'ana', sharedBy: ['ana', 'ben', 'cem'], ...more,
});
const repayment = (id: string, amount: number, paidBy: string, paidTo: string): FlatEvent => ({
  type: 'repaymentAdded', id, amount, day: '2026-03-01', paidBy, paidTo,
});

test('what follows from the journal', () => {
  const { act, balance, journal } = flat();
  act('ana', cost('milk', 1000));
  assert.deepEqual([...shares({ amount: 1000, sharedBy: ['ana', 'ben', 'cem'] }).values()], [334, 333, 333]);
  assert.deepEqual(balance(), { ana: 666, ben: -333, cem: -333 });
  act('ben', repayment('r', 333, 'ben', 'ana'));
  assert.deepEqual(balance(), { ana: 333, ben: 0, cem: -333 });
  assert.equal(spent(journal.state), 1000);
  assert.deepEqual(wayToSettle(balances(journal.state)), [{ amount: 333, paidBy: 'cem', paidTo: 'ana' }]);
});

test('refusals', () => {
  const { act, time } = flat();
  assert.equal(act('ana', cost('x', 0)), 'Enter an amount above 0');
  assert.equal(act('ana', repayment('x', 0, 'ana', 'ben')), 'Enter an amount above 0');
  assert.equal(act('ana', repayment('x', 5, 'ana', 'ana')), 'Choose two different people');
  assert.equal(act('ana', cost('x', 5, { paidBy: 'nobody' })), 'Someone removed this');
  assert.equal(act('ana', { type: 'costRemoved', id: 'x' }), 'Someone removed this');
  act('ana', cost('old', 900));
  act('ana', cost('new', 300, { day: '2026-03-20' }));
  assert.equal(act('ana', { type: 'personMovedOut', id: 'ben' }), 'Whoever moved out must have a balance of 0');
  time.at += 10 * DAY;
  assert.equal(act('ana', { type: 'booksClosed', firstOpenDay: '2026-03-12' }), 'Choose a later day, up to today');
  act('ana', { type: 'booksClosed', firstOpenDay: '2026-03-10' });
  assert.equal(act('ana', { type: 'booksClosed', firstOpenDay: '2026-03-10' }), 'Choose a later day, up to today');
  const closed = 'The books are closed for that day';
  assert.equal(act('ana', cost('late', 5)), closed);
  assert.equal(act('ana', { type: 'costRemoved', id: 'old' }), closed);
  // Neither out of the closed days nor into them.
  assert.equal(act('ana', { type: 'costCorrected', id: 'old', changes: { day: '2026-03-11' } }), closed);
  assert.equal(act('ana', { type: 'costCorrected', id: 'new', changes: { day: '2026-03-09' } }), closed);
});

test('undo and redo', () => {
  const { act, balance, time, sent, journal } = flat();
  const milk = act('ana', cost('milk', 900));
  assert.equal(act('ben', { type: 'undone', entry: milk }), 'Only whoever did this can undo it');
  const first = act('ana', { type: 'costCorrected', id: 'milk', changes: { amount: 600 } });
  const second = act('ana', { type: 'costCorrected', id: 'milk', changes: { amount: 300 } });
  assert.equal(act('ana', { type: 'undone', entry: first }), 'This was changed or used since');
  // The last two, back and forth.
  act('ana', { type: 'undone', entry: second });
  act('ana', { type: 'undone', entry: first });
  assert.equal(balance()['ana'], 600);
  assert.equal(act('ana', { type: 'redone', entry: second }), 'This was changed or used since');
  act('ana', { type: 'redone', entry: first });
  act('ana', { type: 'redone', entry: second });
  assert.equal(balance()['ana'], 200);
  assert.equal(act('ana', { type: 'undone', entry: 'e1' }), 'This was changed or used since');

  const paid = act('ben', repayment('r', 100, 'ben', 'ana'));
  act('ben', { type: 'undone', entry: paid });
  act('ben', { type: 'redone', entry: paid });
  const removed = act('ben', { type: 'repaymentRemoved', id: 'r' });
  act('ben', { type: 'undone', entry: removed });
  assert.deepEqual(sent, ['paid ana', 'mistake ana', 'paid ana', 'removed ana', 'back ana']);

  time.at += 8 * DAY;
  assert.equal(act('ben', { type: 'undone', entry: paid }), 'It is too late to undo this');
  const closed = act('ana', { type: 'booksClosed', firstOpenDay: '2026-03-05' });
  assert.equal(act('ana', { type: 'undone', entry: closed }), 'Closed books stay closed');
  assert.equal(journal.state.flat[FLAT]!.firstOpenDay, '2026-03-05');
});

test('the same event twice counts once, and sends once', () => {
  const { answer, balance, sent } = flat();
  const first = answer('ben', repayment('r', 100, 'ben', 'ana'), 'once');
  assert.deepEqual(answer('ben', repayment('r', 100, 'ben', 'ana'), 'once'), first);
  assert.equal(balance()['ben'], 100);
  assert.deepEqual(sent, ['paid ana']);
});

test('the past', () => {
  const { act, journal, time } = flat();
  act('ana', cost('milk', 900));
  time.at += DAY;
  act('ben', { type: 'costCorrected', id: 'milk', changes: { title: 'oat milk' } });
  assert.equal(journal.at(START).costs['milk']!.title, 'milk');
  assert.equal(journal.at(START + DAY).costs['milk']!.title, 'oat milk');
  assert.deepEqual(journal.at(START - 1), empty);
});

test('events of older versions', () => {
  const at = { at: START, today: dayOf(START), by: 'ana' };
  const { amount, day, paidBy } = { amount: 900, day: '2026-03-01', paidBy: 'ana' };
  const stored: Stored[] = [
    { ...at, id: '1', version: 1, event: { type: 'personAdded', id: 'ana', name: 'Ana' } },
    { ...at, id: '2', version: 1, event: { type: 'personAdded', id: 'ben', name: 'Ben' } },
    { ...at, id: '3', version: 1, event: { type: 'personMovedOut', id: 'ben' } },
    { ...at, id: '4', version: 1, event: { type: 'billAdded', id: 'gas', label: 'gas', amount, day, paidBy } },
    { ...at, id: '5', version: 1, event: { type: 'costCorrected', id: 'gas', changes: { label: 'heating' } } },
    { ...at, id: '6', version: 1, event: { type: 'personCameBack', id: 'ben' } },
    { ...at, id: '7', version: 2, event: { type: 'costAdded', id: 'tea', title: 'tea', amount, day, paidBy } },
  ];
  const old = new Journal(flat().outside, stored.slice(0, 1));
  assert.deepEqual(old.record({ id: 'x', by: 'ana', version: 1, event: { type: 'personMovedOut', id: 'ana' } }, at), { saved: 1 });
  // Nobody lives there who could share it.
  assert.deepEqual(old.record({ id: 'y', by: 'ana', version: 2, event: { type: 'costAdded', id: 'tea', title: 'tea', amount, day, paidBy } }, at), { refused: 'Someone removed this' });
  const { costs } = new Journal(flat().outside, stored).state;
  assert.deepEqual(costs['gas'], { title: 'heating', amount, day, paidBy, sharedBy: ['ana'] });
  assert.deepEqual(costs['tea'], { title: 'tea', amount, day, paidBy, sharedBy: ['ana', 'ben'] });
});

test('the journal in words', () => {
  const { act, journal } = flat();
  act('ana', { type: 'flatRenamed', name: 'Attic' });
  act('ana', cost('milk', 900));
  act('ben', { type: 'costRemoved', id: 'milk' });
  act('cem', repayment('r', 100, 'ben', 'ana'));
  act('cem', { type: 'repaymentRemoved', id: 'r' });
  let state = empty;
  const lines = journal.entries.map((stored) => {
    const entry = read(state, stored);
    const before = state;
    state = reduce(state, entry);
    return line(entry as Entry<FlatEvent>, before, state);
  });
  assert.deepEqual(lines.slice(3), [
    'ana named the flat Attic',
    'ana added milk',
    'ben removed milk',
    'Ben paid Ana back',
    'cem removed what Ben paid Ana',
  ]);
});

test('a device offline, and two people at once', async () => {
  const { journal, now, time } = flat();
  let online = true;
  const device = (by: string) =>
    new Device(by, async (sent) => (online ? journal.record(sent, now()) : Promise.reject(new Error('offline'))), now);
  const [ana, ben] = [device('ana'), device('ben')];
  const catchUp = () => journal.entries.forEach((entry, i) => [ana, ben].forEach((d) => d.receive(i, entry)));
  catchUp();
  ana.do(cost('milk', 900));
  await ana.sync();
  catchUp();

  online = false;
  ana.do({ type: 'costCorrected', id: 'milk', changes: { title: 'oat milk', amount: 600 } });
  ben.do({ type: 'costCorrected', id: 'milk', changes: { amount: 300 } });
  await ben.sync();
  assert.equal(ben.view().state.costs['milk']!.amount, 300);
  assert.deepEqual([...ben.view().sending], ['milk']);
  online = true;
  await ana.sync();
  await ben.sync();
  catchUp();
  // The last to arrive wins, and only for what it changed.
  for (const d of [ana, ben]) {
    assert.deepEqual([d.view().state.costs['milk']!.title, d.view().state.costs['milk']!.amount], ['oat milk', 300]);
    assert.equal(d.view().sending.size, 0);
  }

  online = false;
  ben.do(cost('soap', 300));
  journal.record({ id: 'close', by: 'ana', version: 3, event: { type: 'booksClosed', firstOpenDay: '2026-03-02' } }, { at: time.at + DAY, today: '2026-03-02' });
  assert.ok(ben.view().state.costs['soap']);
  online = true;
  await ben.sync();
  assert.deepEqual(ben.notices, ['The books are closed for that day']);
  assert.equal(ben.view().state.costs['soap'], undefined);

  online = false;
  ben.do({ type: 'flatRenamed', name: 'Attic' });
  time.at += 31 * DAY;
  await ben.sync();
  assert.equal(ben.notices.at(-1), 'This was not saved');
  assert.equal(ben.view().state.flat[FLAT]!.name, 'Our flat');
});

/** Numbers that are the same in every run. */
function random(seed: number) {
  const next = () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646;
  const below = (n: number) => Math.floor(next() * n);
  return { below, pick: <T>(list: T[]): T => list[below(list.length)]!, chance: (p: number) => next() < p };
}

test('random events: totals, replay, snapshots, undo, and any order of arrival', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { below, pick, chance } = random(seed);
    const { journal, act, time, outside } = flat();
    const states = [journal.state];
    let saved = 0;
    for (let i = 0; i < 600; i++) {
      const before = journal.state;
      const people = Object.keys(before.people);
      const costs = [...Object.keys(before.costs), 'gone'];
      time.at += below(DAY / 8);
      const day = dayOf(time.at - below(20 * DAY));
      const event = pick<() => JournalEvent>([
        () => cost(`c${i}`, below(5000), { day, paidBy: pick(people), sharedBy: people.filter(() => chance(0.7)).concat(pick(people)).filter((p, n, all) => all.indexOf(p) === n) }),
        () => repayment(`r${i}`, below(3000), pick(people), pick(people)),
        () => ({ type: 'costCorrected', id: pick(costs), changes: chance(0.5) ? { amount: 1 + below(5000) } : { day } }),
        () => ({ type: 'costRemoved', id: pick(costs) }),
        () => ({ type: 'personAdded', id: `p${i}`, name: `P${i}` }),
        () => ({ type: chance(0.5) ? 'personMovedOut' : 'personCameBack', id: pick(people) }),
        () => (chance(0.1) ? { type: 'booksClosed', firstOpenDay: day } : { type: 'flatRenamed', name: `F${i}` }),
        () => ({ type: chance(0.6) ? 'undone' : 'redone', entry: pick(journal.entries.slice(-8)).id }),
      ])();
      const by = pick(['ana', 'ben']);
      const count = journal.entries.length;
      const id = act(by, event);
      if (journal.entries.length === count) {
        assert.equal(journal.state, before);
        continue;
      }
      saved++;
      states.push(journal.state);
      const balance = balances(journal.state);
      assert.equal([...balance.values()].reduce((a, b) => a + b, 0), 0);
      for (const [person, { movedOut }] of Object.entries(journal.state.people)) if (movedOut) assert.equal(balance.get(person), 0);
      // Undoing at once gives back exactly what was there.
      const undo: Entry = { id: 'undo', by, at: time.at, today: dayOf(time.at), event: { type: 'undone', entry: id } };
      if (event.type !== 'undone' && event.type !== 'redone') {
        const { flat, people, costs, repayments } = reduce(journal.state, undo);
        assert.deepEqual({ flat, people, costs, repayments }, { flat: before.flat, people: before.people, costs: before.costs, repayments: before.repayments });
      }
    }
    assert.ok(saved > 100, `${saved}`);
    assert.deepEqual(new Journal(outside, journal.entries).state, journal.state);
    const moment = pick(journal.entries).at;
    const last = journal.entries.findLastIndex((entry) => entry.at <= moment);
    assert.deepEqual(journal.at(moment), states[last - 2]);

    // A device gets the entries in any order, some of them twice.
    const device = new Device('ana', async () => ({ saved: 0 }), () => ({ at: time.at, today: dayOf(time.at) }));
    const arriving = journal.entries.flatMap((entry, i) => (chance(0.3) ? [{ entry, i }, { entry, i }] : [{ entry, i }]));
    for (let i = arriving.length - 1; i > 0; i--) {
      const j = below(i + 1);
      [arriving[i], arriving[j]] = [arriving[j]!, arriving[i]!];
    }
    for (const { entry, i } of arriving) device.receive(i, entry);
    assert.deepEqual(device.view().state, journal.state);
  }
});
