import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';

import { Actor, type Policy, System } from './runtime.ts';
import { MemoryStore, settle } from './store.test.ts';

let log: string[] = [];

class Counter extends Actor<{ total: number }, null> {
  static readonly kind = 'counter';
  static readonly reliable = ['add', 'fail'];
  private sinceAwake = 0;

  protected initial() {
    return { total: 0 };
  }

  add({ n }: { n: number }): void {
    this.state.total += n;
    this.sinceAwake++;
  }

  count() {
    return { total: this.state.total, sinceAwake: this.sinceAwake };
  }

  async slow({ ms }: { ms: number }): Promise<string> {
    await new Promise((done) => setTimeout(done, ms));
    log.push(`slow ${ms}`);
    return 'done';
  }

  async askSlow({ other }: { other: string }): Promise<string> {
    return (await this.ask(Counter, other, 'slow', { ms: 3_000 }, 2_000)) ?? 'no answer';
  }

  fail(): void {
    this.state.total = -1;
    this.send(Counter, 'other', 'add', { n: 1 });
    this.tell(() => log.push('told'));
    throw new Error('broken');
  }

  later({ ms }: { ms: number }): void {
    this.alarm('ring', Date.now() + ms);
  }

  soon({ ms }: { ms: number }): void {
    this.alarm('ring', Date.now() + ms, { saved: false });
  }

  ring(): void {
    log.push('ring');
  }
}

const usual: Policy = {
  restarts: { times: 2, withinMs: 60_000 },
  mailbox: { max: 100, full: 'refuse' },
  sleepAfterMs: 60_000,
};

function start(t: TestContext, store = new MemoryStore()) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  log = [];
  const open = () =>
    new System({ env: null, store, kinds: [Counter], usual, onGiveUp: (kind, key) => void log.push(`${kind} ${key} gave up`) });
  let system = open();
  t.after(() => system.close());
  return {
    get system() {
      return system;
    },
    async restart() {
      system.close();
      system = open();
      await settle();
    },
    async wait(ms: number) {
      for (let i = 0; i < ms; i += 1_000) {
        t.mock.timers.tick(1_000);
        await settle();
      }
    },
    count: (key: string) => system.ask(Counter, key, 'count', undefined, 1_000),
  };
}

test('sleep keeps what is saved and forgets the rest', async (t) => {
  const s = start(t);
  s.system.send(Counter, 'a', 'add', { n: 2 });
  assert.deepEqual(await s.count('a'), { total: 2, sinceAwake: 1 });
  await s.wait(61_000);
  assert.deepEqual(await s.count('a'), { total: 2, sinceAwake: 0 });
});

test('an ask ends in time, and one message waits for the one before', async (t) => {
  const s = start(t);
  const answer = s.system.ask(Counter, 'a', 'askSlow', { other: 'b' }, 10_000);
  const count = s.count('b');
  await settle();
  await s.wait(2_000);
  assert.equal(await answer, 'no answer');
  assert.equal(await count, undefined);
  await s.wait(1_000);
  assert.deepEqual(log, ['slow 3000']);
});

test('a message that fails changes and sends nothing, and is tried again until it gives up', async (t) => {
  const s = start(t);
  s.system.send(Counter, 'a', 'add', { n: 1 });
  s.system.send(Counter, 'a', 'fail', undefined);
  s.system.send(Counter, 'a', 'add', { n: 10 });
  await settle();
  assert.deepEqual(log, ['counter a gave up']);
  assert.equal(await s.count('a'), undefined);
  assert.deepEqual(await s.count('other'), { total: 0, sinceAwake: 0 });
});

test('a saved alarm rings after a restart, another does not', async (t) => {
  const s = start(t);
  s.system.send(Counter, 'a', 'later', { ms: 5_000 });
  s.system.send(Counter, 'b', 'soon', { ms: 5_000 });
  s.system.send(Counter, 'c', 'later', { ms: 100 * 86_400_000 });
  await settle();
  await s.restart();
  await s.wait(10_000);
  assert.deepEqual(log, ['ring']);
});

test('a saved alarm wakes a sleeper', async (t) => {
  const s = start(t);
  s.system.send(Counter, 'a', 'later', { ms: 300_000 });
  await settle();
  await s.wait(300_000);
  assert.deepEqual(log, ['ring']);
});

test('a sleeper is woken once, by whoever sends to it first', async (t) => {
  const s = start(t);
  s.system.send(Counter, 'a', 'add', { n: 1 });
  await settle();
  await s.wait(61_000);
  s.system.send(Counter, 'a', 'add', { n: 1 });
  s.system.send(Counter, 'a', 'add', { n: 1 });
  assert.deepEqual(await s.count('a'), { total: 3, sinceAwake: 2 });
});
