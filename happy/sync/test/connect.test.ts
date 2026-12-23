// The part that touches the network: it asks again when nothing answers, stops when it is closed,
// and what a view sees changes on its own.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { connect, Refused, type Server, type Update } from '../connect.ts';
import { transcript } from '../generated/sync.ts';
import type { Request } from '../generator/runtime.ts';
import { FakeServer, type Json } from './server.ts';

/** The fake server behind a feed; `failures` requests get no answer first. */
function serve(fake: FakeServer, failures: number) {
  const asked: Request[] = [];
  let wake = () => {};
  const server: Server = {
    async request(request) {
      asked.push(request);
      if (failures-- > 0) throw new Error('no network');
      const answer = fake.answer({ ...request, query: request.query, body: request.body as Json });
      if (answer.refused) throw new Refused(answer.refused, 'refused');
      return answer;
    },
    async *updates(signal): AsyncIterable<Update> {
      let at = fake.journal.length;
      yield { kind: 'connected', cursor: fake.cursor() };
      while (!signal.aborted) {
        while (at < fake.journal.length) yield { kind: 'event', event: fake.journal[at++] };
        await new Promise<void>((done) => ((wake = done), signal.addEventListener('abort', () => done(), { once: true })));
      }
    },
  };
  return { server, asked, wake: () => wake() };
}

async function until(what: () => boolean): Promise<void> {
  for (const end = Date.now() + 5_000; !what(); ) {
    assert.ok(Date.now() < end, `never: ${what}`);
    await new Promise((done) => setTimeout(done, 5));
  }
}

test('a message is sent, answered while one watches, and nothing is asked after closing', async () => {
  const fake = new FakeServer(() => 0.5);
  fake.newTask();
  const agent = [...fake.agents.values()][0];
  const { server, asked, wake } = serve(fake, 2);
  const sync = connect(server);
  let changes = 0;
  sync.subscribe(() => changes++);

  await until(() => sync.state().current);
  assert.equal(Object.keys(sync.state().tasks).length, 1);
  assert.ok(asked.length >= 3, 'asked again after no answer');

  sync.act({ type: 'open', agentId: agent.id });
  await until(() => sync.state().sessions[agent.id]!.loaded);
  sync.act({ type: 'send', agentId: agent.id, id: 'mine', text: 'Hello', mode: { modelId: 'm' } as Json });
  assert.equal(transcript(sync.state(), agent.id).length, 1, 'shows at once');
  await until(() => transcript(sync.state(), agent.id)[0]!.sending === null);

  fake.begin(agent);
  const run = fake.running(agent.id)!;
  fake.speak(agent, run);
  fake.speak(agent, run);
  wake();
  await until(() => transcript(sync.state(), agent.id).length === 2);
  fake.finish(agent, run);
  wake();
  await until(() => sync.state().agents[agent.id]!.status === 'idle');
  assert.deepEqual(transcript(sync.state(), agent.id).map((h) => h.message!.role), ['user', 'agent']);
  assert.ok(changes > 5);

  sync.close();
  const before = [asked.length, changes];
  sync.act({ type: 'loadOlder', agentId: agent.id });
  sync.act({ type: 'open', agentId: agent.id });
  fake.newTask();
  wake();
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual([asked.length, changes], before);
});
