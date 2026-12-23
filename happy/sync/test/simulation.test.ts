// The reducer against a server that streams, while the network drops, repeats, delays and loses.
// Whatever happens, once things are quiet the client shows what the server has.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { type Action, initial, type Input, openQuestion, reduce, type Snapshot, transcript } from '../generated/sync.ts';
import type { Effect } from '../library/runtime.ts';
import { FakeServer, type Json } from './server.ts';

const RUNS = Number(process.env['RUNS'] ?? 300);
const FROM = Number(process.env['FROM'] ?? 1);

function generator(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const copy = (o: Json) => JSON.parse(JSON.stringify(o));
const freeze = (o: Json): Json => {
  if (typeof o === 'object' && o !== null && !Object.isFrozen(o)) Object.values(Object.freeze(o)).forEach(freeze);
  return o;
};

function simulate(seed: number): { lost: number; reads: number; repairs: number } {
  const random = generator(seed);
  const server = new FakeServer(random);
  const seen = { lost: 0, reads: 0, repairs: 0 };
  let snapshot: Snapshot = initial;
  let now = 1_000;
  let at = 0;
  /** What is under way: a request that has its answer once the server saw it, and timers. */
  const flying = new Map<string, { effect: Effect; answer?: Json; due: number }>();

  function take(input: Input): void {
    const { next, effects } = reduce(freeze(snapshot), freeze(input), now);
    snapshot = next;
    for (const effect of effects) {
      if (effect.kind === 'cancel') flying.delete(effect.id);
      else flying.set(effect.id, { effect, due: now + (effect.kind === 'timer' ? effect.ms : 0) });
      if (effect.kind === 'request') seen.reads++;
      if (effect.kind === 'request' && effect.name.startsWith('read ')) seen.repairs++;
    }
  }
  const act = (action: Action) => take({ kind: 'action', action });

  /** One request or timer goes a step further. */
  function progress(): void {
    const [id, f] = server.pick(flying) ?? [];
    if (!id || !f) return;
    if (f.effect.kind === 'timer') {
      if (f.due > now) return;
      flying.delete(id);
      return take({ kind: 'elapsed', id });
    }
    if (f.effect.kind !== 'request') return;
    if (!f.answer) {
      const answer = server.answer(f.effect.request);
      // The answer is lost on its way: it is asked again.
      if (random() > 0.1) f.answer = answer;
      return;
    }
    flying.delete(id);
    if (f.answer.refused) take({ kind: 'failed', id, problem: { message: 'refused', status: f.answer.refused } });
    else take({ kind: 'done', id, value: f.answer });
  }

  function deliver(quiet: boolean): void {
    const event = server.journal[at];
    if (!event) return;
    // Some come again.
    if (!quiet && random() < 0.05 && at > 0) take({ kind: 'event', event: server.journal[Math.floor(random() * at)] });
    at++;
    // Parts of a message are only sent live, so they may never come.
    if (!quiet && ['message.delta', 'message.partial'].includes(event.type) && random() < 0.05) return;
    take({ kind: 'event', event });
  }

  for (let i = 0; i < 3; i++) server.newTask();
  at = server.journal.length;
  act({ type: 'connected', at: server.cursor() });

  // How fast the server, the feed and the answers are, against each other: any may lag behind.
  const [live, feed, answers] = [0.1 + random(), 0.1 + random(), 0.1 + random()];
  const all = (live + feed + answers) / 0.93;
  for (let i = 0; i < 400; i++) {
    now += Math.floor(random() * 100);
    const roll = random();
    if (roll < live / all) server.live();
    else if (roll < (live + feed) / all) deliver(false);
    else if (roll < 0.93) progress();
    else if (roll < 0.94) {
      // The server's journal no longer has what comes next.
      act({ type: 'disconnected' });
      at = server.journal.length;
      act({ type: 'connected', at: server.cursor() });
      act({ type: 'lost', at: server.cursor() });
      seen.lost++;
    } else {
      const agentId = server.pick(server.agents.keys())!;
      const session = snapshot.state.sessions[agentId];
      if (!session?.watchers) act({ type: 'open', agentId });
      else if (roll < 0.95) act({ type: 'close', agentId });
      else if (roll < 0.96) act({ type: 'loadOlder', agentId });
      else if (roll < 0.98) act({ type: 'send', agentId, id: `mine${i}`, text: `mine ${i}`, mode: { modelId: 'm' } as Json });
      else act({ type: 'type', agentId, draft: { text: `draft ${i}` } as Json });
    }
  }

  // Everything that runs ends, everything on its way arrives.
  for (const agent of server.agents.values()) {
    const run = server.running(agent.id);
    if (run) server.finish(agent, run);
  }
  for (let i = 0; at < server.journal.length || flying.size; i++) {
    assert.ok(i < 20_000, `never quiet: ${[...flying.keys()]}`);
    now += 500;
    if (random() < 0.5) deliver(true);
    else progress();
  }
  for (const id of Object.keys(snapshot.state.sessions)) act({ type: 'open', agentId: id });
  for (let i = 0; at < server.journal.length || flying.size; i++) {
    assert.ok(i < 20_000, `never quiet after opening: ${[...flying.keys()]}`);
    now += 500;
    deliver(true);
    progress();
  }

  // ── The same on both sides
  const { state } = snapshot;
  const where = `seed ${seed}`;
  assert.deepEqual(snapshot.running, {}, where);
  const bare = ({ subtasks: _, agent: __, agents: ___, agentId: ____, canArchive: _____, ...rest }: Json) => copy(rest);
  const byId = (all: Iterable<Json>) => Object.fromEntries([...all].map((x) => [x.id, bare(x)]).sort(([a], [b]) => (a < b ? -1 : 1)));
  assert.deepEqual(byId(Object.values(state.tasks)), byId(server.tasks.values()), where);
  assert.deepEqual(byId(Object.values(state.projects)), byId(server.projects.values()), where);
  assert.deepEqual({ ...state.memberships }, Object.fromEntries(server.memberships), where);
  // An agent that no list has, such as a subagent, is known only once something was heard of it.
  for (const agent of Object.values(state.agents)) assert.deepEqual(bare(agent), bare(server.agents.get(agent.id)), where);
  for (const task of server.tasks.values()) assert.ok(state.agents[task.agentId], where);

  for (const s of Object.values(state.sessions)) {
    const runs = server.history.get(s.id)!.filter((r) => s.runs[r.id]);
    assert.deepEqual(Object.keys(s.runs).sort(), server.history.get(s.id)!.slice(-Object.keys(s.runs).length || Infinity).map((r) => r.id).sort(), `${where}, runs of ${s.id}`);
    const shown = transcript(state, s.id);
    const refused = shown.filter((h) => h.sending !== null);
    assert.ok(refused.every((h) => h.sending!.error === 'refused'), where);
    assert.deepEqual(
      shown.filter((h) => h.sending === null).map((h) => copy(h.message)),
      copy([...runs.flatMap((r) => r.messages), ...server.pending.get(s.id)!]),
      `${where}, messages of ${s.id}`,
    );
    const question = [...server.questions.values()].find((q) => q.agentId === s.id && q.status === 'pending') ?? null;
    assert.deepEqual(openQuestion(state, s.id), question, where);
    assert.deepEqual(s.draft.value, (server.drafts.get(s.id) ?? { value: null }).value, where);
    for (const p of server.processes.values()) if (p.agentId === s.id) assert.deepEqual(copy(state.processes[p.id]), copy(p), where);
  }
  return seen;
}

test(`${RUNS} simulated days on a bad network end with what the server has`, () => {
  const total = { lost: 0, reads: 0, repairs: 0 };
  // The others found a mistake once that few do.
  const seeds = [...Array.from({ length: RUNS }, (_, i) => FROM + i), 41385, 58115, 75733, 194812];
  for (const seed of seeds) {
    const seen = simulate(seed);
    for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += seen[k];
  }
  assert.ok(total.lost > RUNS && total.reads > 10 * RUNS && total.repairs > RUNS / 10, JSON.stringify(total));
});
