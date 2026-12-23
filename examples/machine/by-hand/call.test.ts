import assert from 'node:assert/strict';
import { beforeEach, type TestContext, test } from 'node:test';

import { type CallEvent, createCall, type Phone, type User } from './call.ts';

const ada: User = { id: 'u1', name: 'Ada' };
const bob: User = { id: 'u2', name: 'Bob' };

let log: string[];
let failing: Set<string>;
beforeEach(() => {
  log = [];
  failing = new Set();
});

/** Writes down everything it is asked to do; the tasks in `failing` fail. */
function fakePhone(): Phone {
  const start = (name: string) => () => {
    log.push(`+${name}`);
    return () => void log.push(`-${name}`);
  };
  const task = <T>(name: string, result: T) => (): Promise<T> => {
    log.push(name);
    return failing.has(name) ? Promise.reject(new Error(name)) : Promise.resolve(result);
  };
  return {
    cancelInvite: (id) => void log.push(`cancelInvite ${id}`),
    reject: (id) => void log.push(`reject ${id}`),
    leave: (id) => void log.push(`leave ${id}`),
    logCall: (peer, reason) => void log.push(`logCall ${peer.name} ${reason}`),
    ringback: start('ringback'),
    ringtone: start('ringtone'),
    keepAwake: start('keepAwake'),
    showOnHold: start('showOnHold'),
    sendMic: start('sendMic'),
    sendCamera: start('sendCamera'),
    sendScreen: start('sendScreen'),
    invite: task('invite', 'c1'),
    openDevices: task('openDevices', undefined),
    joinRoom: task('joinRoom', undefined),
    rejoinRoom: task('rejoinRoom', undefined),
  };
}

const settle = () => new Promise((done) => setImmediate(done));

function start(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const call = createCall(fakePhone());
  return {
    call,
    async send(...events: (CallEvent | Exclude<CallEvent['type'], 'dial' | 'invited' | 'bandwidth'>)[]) {
      for (const event of events) {
        call.send(typeof event === 'string' ? { type: event } : event);
        await settle();
      }
    },
    async wait(seconds: number) {
      for (let i = 0; i < seconds; i++) {
        t.mock.timers.tick(1_000);
        await settle();
      }
    },
    /** What was done since the last look. */
    did: () => log.splice(0),
  };
}

async function live(t: TestContext) {
  const s = start(t);
  await s.send({ type: 'dial', peer: ada }, 'answered');
  assert.equal(s.call.state.at, 'live');
  s.did();
  return s;
}

const ended = (reason: string, peer = ada) => ({ at: 'ended', peer, reason });

test('a call from dialling to hanging up', async (t) => {
  const s = start(t);
  await s.send({ type: 'dial', peer: ada });
  assert.deepEqual(s.did(), ['invite', '+ringback']);
  await s.send('answered');
  assert.deepEqual(s.did(), ['-ringback', '+keepAwake', 'openDevices', 'joinRoom', '+sendMic', '+sendCamera']);
  await s.send('hangUp');
  assert.deepEqual(s.did(), ['-sendCamera', '-sendMic', '-keepAwake', 'leave c1', 'logCall Ada hungUp']);
  await s.wait(5);
  assert.deepEqual(s.call.state, { at: 'idle' });
});

test('nobody answers', async (t) => {
  const s = start(t);
  await s.send({ type: 'dial', peer: ada });
  await s.wait(44);
  assert.equal(s.call.state.at, 'ringing');
  await s.wait(1);
  assert.deepEqual(s.call.state, ended('noAnswer'));
  assert.deepEqual(s.did().slice(2), ['-ringback', 'cancelInvite c1', 'logCall Ada noAnswer']);
});

test('hanging up before the invitation is sent ignores its answer', async (t) => {
  const s = start(t);
  s.call.send({ type: 'dial', peer: ada });
  s.call.send({ type: 'hangUp' });
  await settle();
  assert.deepEqual(s.call.state, ended('hungUp'));
});

test('an incoming call: declined, missed, taken elsewhere', async (t) => {
  const s = start(t);
  const invited: CallEvent = { type: 'invited', callId: 'c2', peer: bob };
  await s.send(invited, 'decline');
  assert.deepEqual(s.call.state, ended('declined', bob));
  assert.deepEqual(s.did(), ['+ringtone', 'reject c2', '-ringtone', 'logCall Bob declined']);
  await s.send(invited);
  await s.wait(45);
  assert.deepEqual(s.call.state, ended('missed', bob));
  await s.send(invited, 'answeredElsewhere');
  assert.deepEqual(s.call.state, { at: 'idle' });
});

test('a second call is turned away', async (t) => {
  const s = await live(t);
  await s.send({ type: 'invited', callId: 'c9', peer: bob });
  assert.deepEqual(s.did(), ['reject c9']);
  assert.equal(s.call.state.at, 'live');
});

test('joining is tried four times, then fails', async (t) => {
  const s = start(t);
  failing.add('joinRoom');
  await s.send({ type: 'dial', peer: ada }, 'answered');
  await s.wait(2);
  assert.equal(s.call.state.at, 'joining');
  await s.wait(1);
  assert.deepEqual(s.call.state, ended('failed'));
  assert.equal(s.did().filter((x) => x === 'joinRoom').length, 4);
});

test('reconnecting waits longer each time, and leaves the rest alone', async (t) => {
  const s = await live(t);
  failing.add('rejoinRoom');
  await s.send('linkLost', 'toggleMic');
  assert.deepEqual(s.did(), ['rejoinRoom', '-sendMic']);
  await s.wait(1);
  await s.wait(1);
  assert.deepEqual(s.did(), ['rejoinRoom']);
  failing.clear();
  await s.wait(1);
  assert.deepEqual(s.did(), ['rejoinRoom']);
  assert.partialDeepStrictEqual(s.call.state, { reconnecting: false, micOpen: false });
  await s.wait(60);
  assert.equal(s.call.state.at, 'live');

  failing.add('rejoinRoom');
  await s.send('linkLost');
  await s.wait(23);
  assert.deepEqual(s.call.state, ended('lost'));
});

test('hold stops sending and brings everything back', async (t) => {
  const s = await live(t);
  await s.send('toggleMic', 'toggleCamera', 'shareScreen', 'interrupted');
  assert.deepEqual(s.did(), ['-sendMic', '-sendCamera', '+sendScreen', '-sendScreen', '+showOnHold']);
  await s.send('toggleMic', 'resumed');
  assert.deepEqual(s.did(), ['-showOnHold', '+sendScreen']);
  await s.send('stopSharing');
  assert.partialDeepStrictEqual(s.call.state, { micOpen: false, camera: 'off', sharing: false });
  await s.send('interrupted');
  await s.wait(600);
  assert.deepEqual(s.call.state, ended('lost'));
});

test('the camera pauses on a slow link without flickering', async (t) => {
  const s = await live(t);
  const bandwidth = (kbps: number): CallEvent => ({ type: 'bandwidth', kbps });
  await s.send(bandwidth(150));
  assert.deepEqual(s.did(), []);
  await s.send(bandwidth(149), bandwidth(400));
  assert.deepEqual(s.did(), ['-sendCamera']);
  await s.send(bandwidth(401));
  assert.deepEqual(s.did(), ['+sendCamera']);
});
