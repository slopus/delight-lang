// The messenger works: offline, with two devices at once, with holes in its
// history, and whatever the order in which things arrive.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';

import { FakeServer, Phone, quiet } from './fake-server.test.ts';
import type { ChatKind, Role } from './model.ts';
import { can } from './rules.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 2, 1) }));
afterEach(() => mock.timers.reset());

async function wait(ms: number): Promise<void> {
  mock.timers.tick(ms);
  await quiet();
}

/** Ana has a phone and a tablet, Ben a phone. */
async function start(kind: ChatKind = 'direct', others = ['ben']) {
  const server = new FakeServer();
  const [phone, tablet, ben] = [new Phone(server, 'ana'), new Phone(server, 'ana'), new Phone(server, 'ben')];
  const all = [phone, tablet, ben];
  for (const device of all) await device.connect();
  const settle = async () => {
    for (let i = 0; i < 3; i++) for (const device of all) await device.settle();
  };
  phone.do('c', { kind: 'start', chat: kind, look: { name: 'Porch', picture: null }, people: others });
  await settle();
  for (const device of all) device.app.close();
  ben.app.open('c');
  ben.app.close();
  await wait(1);
  return { server, phone, tablet, ben, settle };
}

const badge = (...devices: Phone[]) => devices.map((d) => d.app.badge());

test('messages written offline show at once, and are sent in order', async () => {
  const { phone, tablet, ben, settle } = await start();
  phone.disconnect();
  phone.say('c', 'one');
  phone.say('c', 'two');
  const three = phone.say('c', 'three');
  phone.do('c', { kind: 'edit', messageId: three, words: 'three!' });
  assert.deepEqual(phone.sees('c'), ['one (waiting)', 'two (waiting)', 'three! (waiting)']);
  ben.say('c', 'hello');
  await settle();

  phone.restart();
  assert.deepEqual(phone.sees('c'), ['one (waiting)', 'two (waiting)', 'three! (waiting)']);
  await phone.connect();
  await settle();
  for (const device of [phone, tablet, ben]) assert.deepEqual(device.sees('c'), ['hello', 'one', 'two', 'three!']);
});

test('a message is never sent twice, however often answers get lost', async () => {
  const { phone, ben, settle } = await start();
  phone.link.losesAnswers = 3;
  phone.say('c', 'once');
  await settle();
  assert.deepEqual(ben.sees('c'), ['once']);
  assert.deepEqual(phone.sees('c'), ['once']);
  await wait(1_000);
  await wait(2_000);
  await wait(3_999);
  assert.equal(phone.link.asked.filter((a) => a === 'send').length, 3);
  await wait(1);
  assert.equal(phone.link.asked.filter((a) => a === 'send').length, 4);
  await settle();
  assert.deepEqual([phone.sees('c'), ben.sees('c')], [['once'], ['once']]);
  assert.deepEqual(phone.saved!.pending, []);
});

test('a message that waited a day failed; it can be sent again or forgotten', async () => {
  const { phone, ben, settle } = await start();
  phone.disconnect();
  const late = phone.say('c', 'late');
  const lost = phone.say('c', 'lost');
  phone.do('c', { kind: 'react', messageId: late, emoji: '👍' });
  await wait(DAY - 1);
  assert.deepEqual(phone.sees('c'), ['late (waiting)', 'lost (waiting)']);
  await wait(1);
  assert.deepEqual(phone.sees('c'), ['late (failed)', 'lost (failed)']);
  assert.deepEqual(phone.told, ['Not sent', 'Not sent']);

  await phone.connect();
  await settle();
  assert.deepEqual(ben.sees('c'), []);
  phone.app.discard(lost);
  phone.app.retry(late);
  await settle();
  for (const device of [phone, ben]) {
    assert.deepEqual(device.sees('c'), ['late']);
    assert.equal(device.message('c', late).reactions.ana!.value, '👍');
  }
});

test('deleting a message that never left sends nothing', async () => {
  const { phone, ben, settle } = await start();
  phone.disconnect();
  const id = phone.say('c', 'oops');
  phone.do('c', { kind: 'delete', messageId: id });
  await phone.connect();
  await settle();
  assert.deepEqual([phone.sees('c'), ben.sees('c')], [[], []]);
});

test('what the server refuses is undone, with words', async () => {
  const { server, phone, settle } = await start();
  const id = phone.say('c', 'hi');
  await settle();
  server.refuses = (c) => c.act.kind !== 'send';
  phone.do('c', { kind: 'edit', messageId: id, words: 'ho' });
  phone.do('c', { kind: 'react', messageId: id, emoji: '👍' });
  phone.do('c', { kind: 'disappear', after: DAY });
  assert.deepEqual(phone.sees('c'), ['ho']);
  await settle();
  assert.deepEqual(phone.sees('c'), ['hi']);
  assert.deepEqual(phone.message('c', id).reactions, {});
  assert.deepEqual(phone.told.sort(), [
    'Disappearing messages were not changed',
    'Your edit was not saved',
    'Your reaction was not added',
  ]);
});

test('what needs a connection says so', async () => {
  const { phone } = await start('group');
  phone.disconnect();
  assert.equal(phone.do('c', { kind: 'add', people: ['cem'] }), 'Connect to add people');
  assert.equal(phone.do('c', { kind: 'leave' }), 'Connect to leave');
  assert.equal(phone.say('c', 'fine').length, 36);
});

test('the latest edit wins on every device, whichever arrives last', async () => {
  const { phone, tablet, ben, settle } = await start();
  const id = phone.say('c', 'draft');
  await settle();
  phone.disconnect();
  phone.do('c', { kind: 'edit', messageId: id, words: 'first' });
  await wait(1_000);
  tablet.do('c', { kind: 'edit', messageId: id, words: 'second' });
  await settle();
  assert.deepEqual(phone.sees('c'), ['first']);
  await phone.connect();
  await settle();
  for (const device of [phone, tablet, ben]) assert.deepEqual(device.sees('c'), ['second']);
});

test('the first new name wins, and the other person is told', async () => {
  const { phone, tablet, settle } = await start('group');
  const seen = phone.app.chat('c')!.look.version;
  phone.do('c', { kind: 'look', look: { name: 'Family', picture: null }, seen });
  tablet.do('c', { kind: 'look', look: { name: 'The gang', picture: null }, seen });
  await settle();
  assert.deepEqual([phone, tablet].map((d) => d.app.chat('c')!.look.name), ['Family', 'Family']);
  assert.deepEqual([phone.told, tablet.told], [[], ['Someone just changed this chat']]);
});

test('drafts, pins, mutes, archives and read marks agree on two devices', async () => {
  const { phone, tablet, ben, settle } = await start();
  phone.disconnect();
  phone.do('c', { kind: 'draft', words: 'old' });
  phone.do('c', { kind: 'pin', on: true });
  await wait(1_000);
  tablet.do('c', { kind: 'draft', words: 'new' });
  tablet.do('c', { kind: 'mute', for: 8 * HOUR });
  ben.say('c', 'one');
  ben.say('c', 'two', { mentions: ['ana'] });
  await phone.connect();
  await settle();
  for (const device of [phone, tablet]) {
    const row = device.app.chatList().chats[0]!;
    assert.deepEqual([row.preview, row.pinned, row.muted, row.unread, row.unreadToYou], ['Draft: new', true, true, 2, true]);
    assert.equal(device.app.badge(), 1);
  }
  tablet.app.read('c', Object.values(tablet.app.chat('c')!.messages).at(-1)!);
  phone.say('c', 'answer');
  await settle();
  for (const device of [phone, tablet]) {
    const row = device.app.chatList().chats[0]!;
    assert.deepEqual([row.preview, row.unread, device.app.badge()], ['answer', 0, 0]);
  }
  const sent = ben.app.timeline('c')[0]!;
  assert.deepEqual(sent.kind === 'message' && sent.readBy, ['ana']);
});

test('a sixth pin makes room, newest messages first, and archived chats come back', async () => {
  const { phone, tablet, ben, settle } = await start();
  for (let i = 1; i <= 7; i++) {
    phone.do(`c${i}`, { kind: 'start', chat: 'direct', look: { name: `${i}`, picture: null }, people: ['ben'] });
    await settle();
    await wait(1);
  }
  for (let i = 1; i <= 6; i++) {
    phone.do(`c${i}`, { kind: 'pin', on: true });
    await wait(1);
  }
  phone.do('c7', { kind: 'archive', on: true });
  phone.do('c', { kind: 'archive', on: true });
  phone.do('c', { kind: 'mute', for: HOUR });
  await wait(1);
  await settle();
  const order = (d: Phone) => d.app.chatList().chats.map((r) => r.id);
  assert.deepEqual(order(phone), ['c6', 'c5', 'c4', 'c3', 'c2', 'c1']);
  assert.deepEqual(phone.app.chatList().chats.map((r) => r.pinned), [true, true, true, true, true, false]);
  assert.deepEqual(order(tablet), order(phone));
  ben.say('c7', 'back');
  ben.say('c', 'quiet');
  await settle();
  assert.deepEqual(order(phone), ['c6', 'c5', 'c4', 'c3', 'c2', 'c7', 'c1']);
  assert.deepEqual(phone.app.chatList().archived.map((r) => r.id), ['c']);
});

test('history loads in pages, with gaps until they are filled', async () => {
  const { phone, ben, settle } = await start();
  const ids: string[] = [];
  for (let i = 1; i <= 300; i++) {
    ids.push(ben.say('c', `${i}`));
    if (i % 20 === 0) await settle();
  }
  phone.app.read('c', phone.message('c', ids[99]!));
  await settle();

  const laptop = new Phone(phone.link.server, 'ana');
  await laptop.connect();
  assert.deepEqual(laptop.sees('c'), ['...', '300']);
  assert.equal(laptop.app.badge(), 200);
  assert.equal(laptop.app.open('c'), 101);
  await laptop.settle();
  let sees = laptop.sees('c');
  assert.deepEqual([sees[0], sees[1], sees[50], sees[51], sees[52]], ['...', '76', '125', '...', '300']);

  await laptop.app.load('c', { after: 125 });
  await laptop.app.load('c', { before: 300 });
  sees = laptop.sees('c');
  assert.deepEqual(sees.slice(99, 103), ['174', '175', '...', '250']);
  await laptop.app.load('c', { around: ids[9]! });
  await laptop.app.load('c', { before: 76 });
  await laptop.app.load('c', { before: 250 });
  await laptop.app.load('c', { before: 200 });
  assert.deepEqual(laptop.sees('c'), Array.from({ length: 300 }, (_, i) => `${i + 1}`));
});

test('a page that was on its way misses nothing that changed meanwhile', async () => {
  const { phone, ben, settle } = await start();
  const id = ben.say('c', 'before');
  for (let i = 0; i < 60; i++) ben.say('c', 'more');
  await settle();
  const laptop = new Phone(phone.link.server, 'ana');
  await laptop.connect();
  laptop.link.held = [];
  const loading = laptop.app.load('c', { around: id });
  await quiet();
  ben.do('c', { kind: 'edit', messageId: id, words: 'after' });
  await settle();
  await laptop.settle();
  laptop.link.held[0]!();
  laptop.link.held = null;
  await loading;
  assert.equal(laptop.sees('c')[0], 'after');
});

test('a page may be ahead of the updates', async () => {
  const { phone, ben } = await start();
  ben.say('c', 'one');
  await ben.settle();
  await phone.app.load('c', { around: 1 });
  assert.deepEqual([phone.sees('c'), phone.app.badge()], [['one'], 0]);
  await phone.settle();
  assert.deepEqual([phone.sees('c'), phone.app.badge()], [['one'], 1]);
});

test('after a long absence chats load anew, and old pages do not come back', async () => {
  const { server, phone, ben, settle } = await start();
  const id = ben.say('c', 'before');
  await settle();
  server.remembers = 5;
  phone.link.held = [];
  const loading = phone.app.load('c', { around: 1 });
  await quiet();
  phone.disconnect();
  phone.say('c', 'mine');
  for (let i = 0; i < 9; i++) ben.say('c', `${i}`);
  ben.do('c', { kind: 'edit', messageId: id, words: 'after' });
  await settle();
  const [go] = phone.link.held.splice(0);
  await phone.connect();
  await settle();
  assert.deepEqual(phone.sees('c'), ['...', '8', 'mine']);
  phone.link.held = null;
  go!();
  await loading;
  assert.deepEqual(phone.sees('c'), ['after', '0', '1', '2', '3', '4', '5', '6', '7', '8', 'mine']);
});

test('updates may come late, twice or not at all', async () => {
  const { phone, ben } = await start();
  for (const words of ['1', '2', '3', '4']) ben.say('c', words);
  await ben.settle();
  await phone.settle(([a, b, c, d]) => [d!, b!, b!, a!, c!, a!]);
  assert.deepEqual(phone.sees('c'), ['1', '2', '3', '4']);
  ben.say('c', '5');
  ben.say('c', '6');
  await ben.settle();
  await phone.settle((updates) => updates.slice(-1));
  assert.deepEqual(phone.sees('c'), ['1', '2', '3', '4', '5', '6']);
});

test('what rings, what stays quiet, and what is taken away', async () => {
  const { phone, tablet, ben, settle } = await start('group');
  const rings = (d: Phone) => [...d.notifications.values()].map((n) => `${n.loudness}: ${n.text}`);
  assert.deepEqual(rings(ben), []);
  const mine = phone.say('c', 'dinner?');
  await settle();
  assert.deepEqual([rings(phone), rings(ben)], [[], ['sound: dinner?']]);

  const yes = ben.say('c', 'yes');
  const no = ben.say('c', 'no');
  ben.do('c', { kind: 'react', messageId: mine, emoji: '❤️' });
  await settle();
  assert.deepEqual(rings(tablet), ['sound: yes', 'sound: no', 'silent: dinner?']);
  ben.do('c', { kind: 'delete', messageId: no });
  ben.do('c', { kind: 'react', messageId: mine, emoji: null });
  await settle();
  assert.deepEqual(rings(tablet), ['sound: yes']);
  phone.app.read('c', phone.message('c', yes));
  await settle();
  assert.deepEqual([rings(phone), rings(tablet)], [[], []]);

  phone.do('c', { kind: 'mute', for: HOUR });
  await settle();
  ben.say('c', 'quiet');
  ben.say('c', 'you', { mentions: ['ana'] });
  ben.say('c', 'to you', { answers: { id: mine, sender: 'ana' } });
  ben.do('c', { kind: 'react', messageId: mine, emoji: '👍' });
  await settle();
  assert.deepEqual(rings(tablet), ['sound: you', 'sound: to you']);
  assert.deepEqual(badge(phone, tablet), [2, 2]);
  await wait(HOUR);
  assert.deepEqual(badge(phone, tablet), [3, 3]);
  tablet.app.open('c');
  ben.say('c', 'looking');
  await settle();
  assert.equal(tablet.notifications.size, 2);
});

test('being added rings quietly, a channel too, and a vote never', async () => {
  const { phone, ben, settle } = await start('channel');
  assert.equal(ben.app.chat('c')!.people.ben!.role, 'follower');
  phone.do('d', { kind: 'start', chat: 'group', look: { name: 'Garden', picture: null }, people: ['ben'] });
  phone.say('c', 'news');
  await settle();
  assert.deepEqual([...ben.notifications.values()], [
    { chatId: 'd', title: 'Garden', text: '', loudness: 'silent' },
    { chatId: 'c', title: 'Porch', text: 'news', loudness: 'silent' },
  ]);
  ben.app.open('d');
  assert.equal(ben.notifications.size, 1);
  const poll = { kind: 'poll', question: 'When?', answers: ['Today', 'Tomorrow'] } as const;
  const id = phone.app.send('c', { content: { ...poll, answers: [...poll.answers] }, answers: null, mentions: [] });
  await settle();
  ben.do('c', { kind: 'vote', messageId: id, answer: 0 });
  ben.do('c', { kind: 'vote', messageId: id, answer: 1 });
  await settle();
  assert.equal(phone.message('c', id).votes.ben!.value, 1);
  assert.equal(phone.notifications.size, 0);
  assert.throws(() => ben.do('c', { kind: 'vote', messageId: id, answer: 2 }));
});

test('typing and presence end by themselves', async () => {
  const { phone, ben, settle } = await start();
  ben.app.typed('c');
  ben.app.typed('c');
  ben.app.active();
  await settle();
  assert.deepEqual(ben.link.asked.filter((a) => a === 'typing' || a === 'online'), ['typing', 'online']);
  assert.deepEqual([phone.app.typing('c'), phone.app.online('ben')], [['ben'], true]);
  await wait(6_000);
  assert.deepEqual([phone.app.typing('c'), phone.app.online('ben')], [[], true]);
  await wait(MINUTE - 6_000);
  assert.equal(phone.app.online('ben'), false);
  ben.app.typed('c');
  await settle();
  ben.say('c', 'done');
  await settle();
  assert.deepEqual(phone.app.typing('c'), []);
});

test('the device lets go of what is old, and loads it again', async () => {
  const { phone, ben, settle } = await start();
  const photo = ben.app.send('c', { content: { kind: 'photo', photo: 'p', caption: null }, answers: null, mentions: [] });
  const voice = ben.app.send('c', { content: { kind: 'voice', recording: 'v' }, answers: null, mentions: [] });
  ben.say('c', 'last');
  await settle();
  await phone.app.file('c', phone.message('c', photo));
  await phone.app.file('c', phone.message('c', voice));
  phone.do('c', { kind: 'draft', words: 'hm' });
  await settle();
  await wait(6 * DAY);
  await phone.app.file('c', phone.message('c', voice));
  const held = () => [...phone.stored.keys()];
  await wait(6 * DAY);
  assert.deepEqual(held(), ['p', 'v']);
  assert.equal(phone.link.asked.filter((a) => a === 'file').length, 2);
  await wait(DAY);
  assert.deepEqual(held(), ['p']);
  await wait(17 * DAY);
  assert.deepEqual(held(), []);
  await wait(59 * DAY);
  assert.equal(phone.app.chat('c')!.draft.value, 'hm');
  await wait(DAY);
  assert.equal(phone.app.chat('c')!.draft.value, '');
  await wait(275 * DAY);
  assert.deepEqual(phone.sees('c'), ['...', 'last']);
  phone.app.open('c');
  await phone.settle();
  assert.deepEqual(phone.sees('c'), ['photo', 'voice', 'last']);
  phone.app.close();
  assert.deepEqual(phone.sees('c'), ['...', 'last']);
});

test('disappearing messages leave every device, with everything about them', async () => {
  const { phone, tablet, ben, settle } = await start();
  const stays = ben.say('c', 'stays');
  await settle();
  phone.do('c', { kind: 'disappear', after: DAY });
  await settle();
  const photo = ben.app.send('c', { content: { kind: 'photo', photo: 'p', caption: null }, answers: null, mentions: [] });
  await settle();
  await phone.app.file('c', phone.message('c', photo));
  assert.deepEqual([phone.stored.size, tablet.notifications.size, tablet.app.badge()], [1, 2, 2]);
  await wait(DAY - 1);
  assert.equal(phone.sees('c').length, 2);
  await wait(1);
  for (const device of [phone, tablet, ben]) assert.deepEqual(device.sees('c'), ['stays']);
  assert.deepEqual([phone.stored.size, [...tablet.notifications.keys()], tablet.app.badge()], [0, [stays], 1]);
});

test('previews, answers and deleted messages', async () => {
  const { phone, ben, settle } = await start();
  const photo = (caption: string | null) =>
    phone.app.send('c', { content: { kind: 'photo', photo: 'p', caption }, answers: null, mentions: [] });
  const preview = () => phone.app.chatList().chats[0]!.preview;
  const first = photo(null);
  assert.equal(preview(), 'Photo');
  await settle();
  phone.do('c', { kind: 'edit', messageId: first, words: 'The lake' });
  assert.equal(preview(), 'Photo: The lake');
  await settle();
  ben.say('c', 'wow', { answers: { id: first, sender: 'ana' } });
  await settle();
  const answers = () => phone.app.timeline('c').flatMap((i) => (i.kind === 'message' ? [i.answers] : []));
  assert.deepEqual(answers(), [null, 'Photo: The lake']);
  phone.do('c', { kind: 'delete', messageId: first });
  await settle();
  assert.deepEqual(answers(), [null, 'This message was deleted']);
  assert.throws(() => phone.do('c', { kind: 'react', messageId: first, emoji: '👍' }));
});

test('who may do what', async () => {
  const { phone, ben, settle } = await start('group', ['ben', 'cem']);
  const id = ben.say('c', 'hi');
  await settle();
  const allowed = (role: Role) => {
    const chat = structuredClone(phone.app.chat('c')!);
    chat.people.ana!.role = role;
    chat.people.ben!.role = 'member';
    const now = Date.now();
    return [
      can({ kind: 'delete', messageId: id }, chat, 'ana', now),
      can({ kind: 'edit', messageId: id, words: 'x' }, chat, 'ana', now),
      can({ kind: 'remove', people: ['ben'] }, chat, 'ana', now),
      can({ kind: 'role', person: 'ben', role: 'owner', seen: 0 }, chat, 'ana', now),
      can({ kind: 'leave' }, chat, 'ana', now),
    ];
  };
  assert.deepEqual(allowed('member'), [false, false, false, false, true]);
  assert.deepEqual(allowed('admin'), [true, false, true, false, true]);
  assert.deepEqual(allowed('owner'), [true, false, true, true, true]);

  const send = (words: string) => ({ kind: 'send', message: { id: 'x', content: { kind: 'text', words }, answers: null, mentions: [] as string[] } }) as const;
  assert.deepEqual([0, 1, 4_000, 4_001].map((n) => phone.app.can('c', send('a'.repeat(n)))), [false, true, true, false]);
  await wait(2 * DAY + 1);
  assert.equal(ben.app.can('c', { kind: 'edit', messageId: id, words: 'x' }), false);
  assert.equal(ben.app.can('c', { kind: 'delete', messageId: id }), false);
  assert.equal(phone.app.can('c', { kind: 'delete', messageId: id }), true);

  phone.do('c', { kind: 'leave' });
  await settle();
  assert.equal(phone.app.chat('c'), undefined);
  assert.equal(ben.app.chat('c')!.people.ben!.role, 'owner');
  ben.do('c', { kind: 'remove', people: ['cem'] });
  await settle();
  assert.deepEqual(Object.keys(ben.app.chat('c')!.people), ['ben']);
});

/** A small generator of random numbers that repeats itself for the same seed. */
function random(seed: number): (below: number) => number {
  let state = seed + 1;
  return (below) => {
    state = Math.imul(state ^ (state >>> 15), state | 1);
    state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
    return ((state ^ (state >>> 14)) >>> 0) % below;
  };
}

test('any mix of changes, losses and orders ends the same everywhere', async () => {
  for (let seed = 0; seed < 60; seed++) {
    const { server, phone, tablet, ben, settle } = await start('group');
    const pick = random(seed);
    const devices = [phone, tablet, ben];
    const said: string[] = [];
    const shuffled = <T>(items: T[]): T[] =>
      items.flatMap((x) => (pick(6) === 0 ? [x, x] : pick(9) === 0 ? [] : [x])).map((x) => [pick(99), x] as const)
        .sort(([a], [b]) => a - b).map(([, x]) => x);
    for (let step = 0; step < 60; step++) {
      const device = devices[pick(3)]!;
      const chat = device.app.chat('c')!;
      const messages = Object.values(chat.messages);
      const message = messages[pick(Math.max(1, messages.length))];
      const attempt = (act: Parameters<Phone['do']>[1]) => {
        if (device.app.can('c', act)) device.do('c', act);
      };
      switch (pick(15)) {
        case 0: case 1: case 2: said.push(device.say('c', `${seed} ${step}`)); break;
        case 3: if (message) attempt({ kind: 'edit', messageId: message.id, words: `edited ${step}` }); break;
        case 4: if (message) attempt({ kind: 'react', messageId: message.id, emoji: pick(3) ? `${pick(9)}` : null }); break;
        case 5: if (message && pick(3) === 0) attempt({ kind: 'delete', messageId: message.id }); break;
        case 6: if (message) device.app.read('c', message); break;
        case 7: attempt({ kind: 'draft', words: `${step}` }); break;
        case 8: attempt({ kind: pick(2) ? 'pin' : 'archive', on: pick(2) === 0 }); break;
        case 9: attempt({ kind: 'disappear', after: pick(2) ? DAY : null }); break;
        case 10: device.disconnect(); break;
        case 11: device.link.losesAnswers = pick(3); break;
        case 12: device.restart(); break;
        case 13: await device.connect(); break;
        case 14: server.remembers = pick(2) ? 8 : Infinity; break;
      }
      await device.settle(shuffled);
      await wait(pick(3) * 700);
    }
    for (const device of devices) {
      device.link.losesAnswers = 0;
      await device.connect();
    }
    for (let i = 0; i < 6; i++) {
      await wait(MINUTE);
      await settle();
    }
    const truth = server.account('ana').chats['c']!;
    for (const device of devices) {
      for (let gap; (gap = device.app.timeline('c').find((i) => i.kind === 'gap')); ) await device.app.load('c', { before: gap.before });
      assert.deepEqual(device.saved!.pending, [], `seed ${seed}`);
      const chat = device.app.chat('c')!;
      assert.deepEqual(chat.messages, truth.messages, `seed ${seed}`);
      const { messages: _, known: __, ...rest } = chat;
      const { messages: ___, known: ____, ...expected } = server.account(device.link.person).chats['c']!;
      assert.deepEqual(rest, expected, `seed ${seed}`);
      const alive = Object.values(truth.messages).length;
      assert.equal(alive, truth.lastSeq);
      assert.ok(alive <= said.length, 'a message was sent twice');
    }
    assert.deepEqual(phone.app.chatList(), tablet.app.chatList());
    mock.timers.reset();
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 2, 1) });
  }
});
