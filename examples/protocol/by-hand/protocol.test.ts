import assert from 'node:assert/strict';
import { mock, type TestContext, test } from 'node:test';

import { Client } from './client.ts';
import { raw, record, field, text, wholeNumber } from './codec.ts';
import { Connection, FRAME, type Frame, type Link, REASON } from './connection.ts';
import { linkPair, pass, seeded, type Weather } from './link.test.ts';
import { limits, type MessageFrom, messages, requests } from './protocol.ts';
import { Refused, Server, type Visit } from './server.ts';

const CALM: Weather = { loss: 0, repeat: 0, delayMs: [20, 20] };
const STORM: Weather = { loss: 0.15, repeat: 0.1, delayMs: [5, 400] };

function clock(t: TestContext): void {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  t.after(() => mock.timers.reset());
}

/** A server with one document, a client, and the link between them. */
function start(weather = CALM, random = seeded(1), events: Partial<ConstructorParameters<typeof Client>[1]> = {}) {
  const world = {
    weather,
    /** No link gets through. */
    down: false,
    links: 0,
    cut: () => {},
    visits: [] as Visit[],
    saved: [] as MessageFrom<'client'>[],
    received: [] as MessageFrom<'server'>[],
    undelivered: null as MessageFrom<'client'>[] | null,
    log: [] as string[],
    partsMade: 0,
    parts: 30,
    answerAfterMs: 0,
  };
  const answerLater = () => new Promise<void>((done) => setTimeout(done, world.answerAfterMs));
  const server = new Server((visit) => {
    world.visits.push(visit);
    return {
      answers: {
        async signIn({ token }) {
          await answerLater();
          if (token === 'wrong') throw new Refused('wrongToken');
          if (token === 'full') throw new Refused('tooManyPeople');
          return { personId: 7 };
        },
        async openDocument({ documentId }) {
          await answerLater();
          if (documentId !== 'plan') throw new Refused('noSuchDocument');
          return { version: 0, content: '' };
        },
        async *readHistory({ oldestVersion }) {
          for (let version = oldestVersion; version < oldestVersion + world.parts; version++) {
            world.partsMade++;
            yield { version, personId: 7, content: 'x' };
          }
        },
        closeDocument: () => ({}),
        leave: () => ({}),
      },
      message(message) {
        world.saved.push(message);
        if (message.name !== 'edit') return;
        const { position, removedCharacters, addedText } = message.body;
        const version = world.saved.filter(({ name }) => name === 'edit').length;
        visit.send({ name: 'change', body: { version, personId: 7, position, removedCharacters, addedText } });
      },
      entered(stage) {
        world.log.push(`server ${stage}`);
        if (stage === 'closing') visit.send({ name: 'allSaved', body: { version: 9 } });
      },
      closed: (because) => world.log.push(`server closed: ${because}`),
    };
  });
  const client = new Client(
    () => {
      world.links++;
      const { ends, cut } = linkPair(world.down ? { ...world.weather, loss: 1 } : world.weather, random);
      world.cut = cut;
      server.accept(ends[1]);
      return ends[0];
    },
    {
      message: (message) => world.received.push(message),
      entered: (stage) => world.log.push(`client ${stage}`),
      startedOver: (undelivered) => (world.log.push('client started over'), (world.undelivered = undelivered)),
      closed: (because) => world.log.push(`client closed: ${because}`),
      ...events,
    },
    random,
  );
  return { world, client, server };
}

const edit = (n: number): MessageFrom<'client'> => ({
  name: 'edit',
  body: { basedOnVersion: 0, position: n, removedCharacters: 0, addedText: `${n}` },
});
const cursor = (position: number): MessageFrom<'client'> => ({ name: 'cursor', body: { position } });
const positions = (list: { name: string; body: any }[], name: string) =>
  list.filter((m) => m.name === name).map((m) => m.body.position as number);
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);

async function live(client: Client): Promise<void> {
  const signedIn = client.ask('signIn', { token: 'good', name: 'Ada' });
  for (let i = 0; i < 300 && client.stage !== 'signedIn'; i++) await pass(100);
  assert.deepEqual(await signedIn, { personId: 7 });
  const opened = client.ask('openDocument', { documentId: 'plan' });
  for (let i = 0; i < 300 && client.stage !== 'live'; i++) await pass(100);
  await opened;
}

test('from greeting to goodbye', async (t) => {
  clock(t);
  const { world, client } = start();
  await live(client);
  client.send(edit(0));
  await pass(100);
  assert.deepEqual(positions(world.received, 'change'), [0]);
  const left = client.ask('leave', {});
  await pass(200);
  await left;
  assert.deepEqual(world.log.filter((line) => line.startsWith('client')), [
    'client signedIn', 'client live', 'client closing', 'client closed', 'client closed: finished',
  ]);
  assert.ok(world.log.includes('server closed: finished'));
  assert.deepEqual(world.received.at(-1), { name: 'allSaved', body: { version: 9 } });
  await pass(60_000, 1_000);
  assert.equal(world.links, 1);
});

for (let seed = 1; seed <= 40; seed++) {
  test(`nothing is lost or repeated in a storm, ${seed}`, async (t) => {
    clock(t);
    const random = seeded(seed);
    const { world, client } = start(STORM, random);
    await live(client);
    const history: number[] = [];
    const reading = (async () => {
      for await (const { version } of client.read('readHistory', { oldestVersion: 0 })) {
        history.push(version);
        assert.ok(world.partsMade - history.length <= 10);
        await new Promise((done) => setTimeout(done, random() * 300));
      }
    })();
    // An answer may be late in such weather, but no part of it is missing before that.
    const late = reading.then(() => false, (error) => error.error === 'late');
    const emojis = [];
    for (let n = 0; n < 120; n++) {
      client.send(edit(n));
      client.send(cursor(n));
      client.send({ name: 'reaction', body: { emoji: `${n}` } });
      if (random() < 0.05) world.cut();
      world.down = random() < 0.05 ? !world.down : world.down;
      await pass(random() * 400);
    }
    world.down = false;
    await pass(120_000, 50);
    assert.equal(world.undelivered, null);
    assert.ok(world.links > 1);
    assert.deepEqual(positions(world.saved, 'edit'), upTo(120));
    assert.deepEqual(positions(world.received, 'change'), upTo(120));
    const cursors = positions(world.saved, 'cursor');
    assert.equal(cursors.at(-1), 119);
    assert.deepEqual(cursors, [...new Set(cursors)].sort((a, b) => a - b));
    emojis.push(...world.saved.flatMap((m) => (m.name === 'reaction' ? [m.body.emoji] : [])));
    assert.equal(new Set(emojis).size, emojis.length);
    assert.deepEqual(history, upTo((await late) ? history.length : 30));
  });
}

test('a slow reader is not flooded', async (t) => {
  clock(t);
  const { world, client } = start();
  await live(client);
  const parts = client.read('readHistory', { oldestVersion: 0 });
  await pass(60_000, 100);
  // Eight are unread, and one more is made and held back.
  assert.equal(world.partsMade, 9);
  assert.equal((await parts.next()).value.version, 0);
  await pass(200);
  assert.equal(world.partsMade, 10);
  // Who stops reading does not hold up the answerer.
  await parts.return!();
  await pass(5_000);
  assert.equal(world.partsMade, 30);
});

test('at most 64 are unconfirmed, and the rest wait', async (t) => {
  clock(t);
  const { world, client } = start();
  await live(client);
  world.down = true;
  world.cut();
  await pass(100);
  for (let n = 0; n < 200; n++) client.send(edit(n));
  world.down = false;
  await pass(30_000);
  assert.deepEqual(positions(world.saved, 'edit'), upTo(200));
});

test('each kind of message keeps to its limit in its own way', async (t) => {
  clock(t);
  const { world, client } = start();
  await live(client);
  const before = world.saved.length;
  for (let n = 0; n < 50; n++) {
    client.send(edit(n));
    client.send(cursor(n));
    client.send({ name: 'reaction', body: { emoji: `${n}` } });
  }
  await pass(900);
  const first = world.saved.slice(before);
  assert.deepEqual(positions(first, 'edit'), upTo(20));
  assert.deepEqual(positions(first, 'cursor'), [...upTo(10)]);
  assert.equal(first.filter((m) => m.name === 'reaction').length, 5);
  await pass(5_000);
  assert.deepEqual(positions(world.saved, 'edit'), upTo(50));
  assert.deepEqual(positions(world.saved, 'cursor'), [...upTo(10), 49]);
  assert.equal(world.saved.filter((m) => m.name === 'reaction').length, 5);
});

test('a request that changes the stage waits for what was said before, and holds back the rest', async (t) => {
  clock(t);
  const { world, client } = start();
  await live(client);
  for (let n = 0; n < 50; n++) client.send(edit(n));
  const closed = client.ask('closeDocument', {});
  assert.throws(() => client.send(edit(50)), /closeDocument has no answer yet/);
  await pass(1_500);
  assert.equal(client.stage, 'live');
  await pass(3_000);
  await closed;
  assert.equal(client.stage, 'signedIn');
  assert.deepEqual(positions(world.received, 'change'), upTo(50));
  assert.throws(() => client.send(edit(50)), /edit in signedIn/);
});

test('leaving a stage stops what is open in it', async (t) => {
  clock(t);
  const { client } = start();
  await live(client);
  const parts = client.read('readHistory', { oldestVersion: 0 });
  await pass(200);
  client.ask('closeDocument', {});
  await pass(200);
  await assert.rejects(async () => {
    for await (const _ of parts);
  }, { error: 'stopped' });
});

test('errors, and where they lead', async (t) => {
  clock(t);
  const { world, client } = start();
  const full = client.ask('signIn', { token: 'full', name: 'Ada' });
  full.catch(() => {});
  await pass(200);
  await assert.rejects(full, { error: 'tooManyPeople' });
  assert.equal(client.stage, 'greeting');
  const wrong = client.ask('signIn', { token: 'wrong', name: 'Ada' });
  wrong.catch(() => {});
  await pass(200);
  await assert.rejects(wrong, { error: 'wrongToken' });
  assert.equal(client.stage, 'closed');
  assert.ok(world.log.includes('client closed: finished'));
});

test('a late answer fails the request, and still changes the stage', async (t) => {
  clock(t);
  const { world, client } = start();
  world.answerAfterMs = 7_000;
  const late = client.ask('signIn', { token: 'good', name: 'Ada' });
  late.catch(() => {});
  await pass(5_100);
  await assert.rejects(late, { error: 'late' });
  await assert.rejects(client.ask('signIn', { token: 'good', name: 'Ada' }), /has no answer yet/);
  await pass(3_000);
  assert.equal(client.stage, 'signedIn');
});

test('a stage has its time', async (t) => {
  clock(t);
  const { world, client } = start();
  await pass(9_900);
  assert.equal(client.stage, 'greeting');
  await pass(300);
  assert.equal(client.stage, 'closed');
  assert.ok(world.log.includes('server closed: timeUp') && world.log.includes('client closed: timeUp'));
  await pass(60_000, 100);
  assert.equal(world.links, 1);
});

test('signs of life keep a quiet connection, and silence ends it', async (t) => {
  clock(t);
  const weather = { ...CALM };
  const { world, client } = start(weather);
  await live(client);
  await pass(300_000, 100);
  assert.equal(world.links, 1);
  // The link stops without a word. The last sign of life came at most 15 seconds ago.
  weather.loss = 1;
  await pass(29_000, 100);
  assert.equal(world.links, 1);
  await pass(17_000, 100);
  assert.equal(world.links, 2);
  weather.loss = 0;
  await pass(5_000, 100);
  client.send(edit(0));
  await pass(1_000);
  assert.deepEqual(positions(world.saved, 'edit'), [0]);
});

test('the client waits longer after each try, and gives up after 20', async (t) => {
  clock(t);
  const { world, client } = start(CALM, () => 0);
  await live(client);
  world.down = true;
  const opened: number[] = [];
  world.cut();
  let links = world.links;
  for (let i = 0; i < 20_000 && client.stage !== 'closed'; i++) {
    await pass(100, 100);
    if (world.links > links) opened.push(Date.now());
    links = world.links;
    // A link that does not get through closes at once here.
    world.cut();
  }
  const waits = opened.slice(1).map((at, i) => Math.round((at - opened[i]!) / 1_000));
  assert.deepEqual(waits.slice(0, 6), [2, 4, 8, 16, 30, 30]);
  assert.equal(opened.length, 20);
  assert.ok(world.log.includes('client closed: unreachable'));
});

test('after five minutes both start over, and the program gets back what did not arrive', async (t) => {
  clock(t);
  const { world, client } = start();
  await live(client);
  world.down = true;
  world.cut();
  await pass(100);
  client.send(edit(0));
  client.send(cursor(1));
  const asked = client.ask('closeDocument', {});
  asked.catch(() => {});
  await pass(310_000, 100);
  assert.ok(world.log.includes('server closed: lost'));
  world.down = false;
  await pass(80_000, 100);
  assert.deepEqual(world.undelivered, [edit(0)]);
  await assert.rejects(asked, { error: 'lost' });
  assert.notEqual(client.stage, 'live');
});

test('more than 1,000 waiting is too much', async (t) => {
  clock(t);
  const { world, client } = start();
  await live(client);
  world.cut();
  await pass(30);
  for (let n = 0; n < 1_000; n++) client.send(edit(n));
  assert.equal(world.undelivered, null);
  client.send(edit(1_000));
  assert.equal(world.undelivered!.length, 1_001);
  assert.equal(client.stage, 'greeting');
});

/** The server, and a client written by someone who does not keep to the rules. */
function rude(server: Server) {
  const { ends } = linkPair(CALM, seeded(1));
  const got: Frame[] = [];
  const connection = new Connection(ends[0]);
  connection.onFrame = (frame) => got.push(frame);
  server.accept(ends[1]);
  let place = 0;
  return {
    got,
    link: ends[0] as Link,
    say: (frame: Frame) => connection.send(frame),
    inOrder: (frame: Frame) => connection.send({ stage: 1, ...frame, place: ++place }),
    reasons: () => got.filter((f) => f.type === FRAME.goodbye).map((f) => f.number),
  };
}
const HELLO = { type: FRAME.hello, place: 0, lowestVersion: 1, version: 2 };
const signIn = (token = 'good') => ({
  type: FRAME.request,
  number: 1,
  request: 1,
  body: requests.signIn.body.write({ token, name: 'Eve' }),
});
const openPlan = { type: FRAME.request, number: 2, request: 2, stage: 2, body: requests.openDocument.body.write({ documentId: 'plan' }) };

test('what breaks the rules ends the connection for good', async (t) => {
  clock(t);
  const { server } = start();
  const cases: [number[], (client: ReturnType<typeof rude>) => void][] = [
    [[REASON.wrongStage], (c) => c.inOrder(signIn())],
    [[REASON.noCommonVersion], (c) => c.say({ ...HELLO, lowestVersion: 3, version: 4 })],
    [[REASON.wrongStage], (c) => (c.say(HELLO), c.inOrder({ ...openPlan, stage: 1 }))],
    [[REASON.wrongStage], (c) => (c.say(HELLO), c.inOrder({ ...signIn(), stage: 5 }))],
    [[REASON.unreadable], (c) => c.link.send(Uint8Array.of(1, 200))],
    [[REASON.unreadable], (c) => (c.say(HELLO), c.inOrder({ ...signIn(), body: new Uint8Array() }))],
    [[REASON.tooLarge], (c) => c.link.send(new Uint8Array(limits.messageBytes + 1))],
    [[], (c) => (c.say(HELLO), c.inOrder({ type: FRAME.message, number: 99, body: new Uint8Array() }), c.inOrder(signIn()))],
  ];
  for (const [i, [expected, act]] of cases.entries()) {
    const client = rude(server);
    act(client);
    await pass(100);
    assert.deepEqual(client.reasons(), expected, `case ${i}`);
  }
});

test('an unknown request is answered with an error', async (t) => {
  clock(t);
  const client = rude(start().server);
  client.say(HELLO);
  client.inOrder({ type: FRAME.request, number: 99, request: 4, body: new Uint8Array() });
  await pass(100);
  const error = client.got.find((f) => f.type === FRAME.error);
  assert.deepEqual([error?.number, error?.request], [0, 4]);
});

test('the receiver counts too', async (t) => {
  clock(t);
  const client = rude(start().server);
  client.say(HELLO);
  client.inOrder(signIn());
  await pass(100);
  client.inOrder(openPlan);
  const body = messages.reaction.body.write({ emoji: '!' });
  await pass(100);
  // 5 per second, for 55 seconds, within 10.
  for (let place = 1; place <= 275; place++) client.say({ type: FRAME.loose, stage: 3, number: 18, place, body });
  await pass(100);
  assert.deepEqual(client.reasons(), []);
  client.say({ type: FRAME.loose, stage: 3, number: 18, place: 276, body });
  await pass(100);
  assert.deepEqual(client.reasons(), [REASON.tooFast]);
});

test('an older version does not get what is new', async (t) => {
  clock(t);
  const { server, world } = start();
  for (const version of [1, 2]) {
    const client = rude(server);
    client.say({ ...HELLO, version });
    client.inOrder(signIn());
    await pass(100);
    client.inOrder(openPlan);
    await pass(100);
    world.visits.at(-1)!.send({ name: 'someonesReaction', body: { personId: 1, emoji: '!' } });
    await pass(100);
    assert.equal(client.got.filter((f) => f.type === FRAME.loose).length, version - 1);
  }
});

test('readers skip fields they do not know, and numbers keep their size', () => {
  const now = record({ a: field(1, wholeNumber), b: field(2, text(3)) });
  const later = record({ a: field(1, wholeNumber), b: field(2, text(3)), c: field(9, raw) });
  const bytes = later.write({ a: 300, b: 'é🎉x', c: Uint8Array.of(1) });
  assert.deepEqual(now.read(bytes), { a: 300, b: 'é🎉x' });
  assert.deepEqual([...wholeNumber.write(300)], [172, 2]);
  assert.equal(wholeNumber.read(wholeNumber.write(Number.MAX_SAFE_INTEGER)), Number.MAX_SAFE_INTEGER);
  assert.throws(() => text(3).write('1234'), RangeError);
  assert.throws(() => now.read(record({ a: field(1, wholeNumber) }).write({ a: 1 })), /`b` is missing/);
});
