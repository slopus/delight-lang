// Happy's desktop has a Lean model of how it follows a streaming message, and traces made from that
// model (happy-desktop's proofs/). The reducer must be in the model's state after every event.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';

import { type Input, initial, reduce, type Snapshot } from '../generated/sync.ts';
import { newer } from '../library/resources.ts';

const { traces, agents } = JSON.parse(gunzipSync(readFileSync(join(import.meta.dirname, 'vectors.json.gz'))).toString());

const message = (content: string[]) => ({ id: 'm1', role: 'agent', createdAt: 1, metadata: {}, content: content.map((text) => ({ type: 'text', text })) });
const run = (status: string) => ({ id: 'r1', status, startedAt: 1, endedAt: null, reason: null, usage: {}, costUsd: null });
const none = (o: object) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null));

function play(trace: any): void {
  let now = 0;
  let count = 0;
  const cursor = () => String(count).padStart(6, '0');
  let snapshot: Snapshot = initial;
  const step = (input: Input) => void (snapshot = reduce(snapshot, input, ++now).next);
  const event = (type: string, payload: object) => {
    count++;
    step({ kind: 'event', event: { type, cursor: cursor(), payload: { agentId: 'a', runId: 'r1', ...payload } } });
  };
  const id = 'history ["a"]';
  const history = (status: string, content: string[] | null) => {
    if (!snapshot.running[id]) step({ kind: 'action', action: { type: 'lost', at: cursor() } });
    step({ kind: 'done', id, value: { cursor: cursor(), hasMore: false, runs: [{ ...run(status), messages: content ? [message(content)] : [] }] } });
  };
  step({ kind: 'action', action: { type: 'open', agentId: 'a' } });
  history('running', null);

  trace.events.forEach((e: any, at: number) => {
    const { kind, content, ...rest } = e;
    if (kind === 'finished') event('run.finished', { run: run('completed') });
    else if (kind === 'reread') history(e.runFinished ? 'completed' : 'running', content);
    else if (kind === 'delta') event('message.delta', { messageId: 'm1', ...none(rest) });
    else if (kind === 'deleted') event('message.deleted', { messageId: 'm1' });
    else event(`message.${kind}`, { message: message(content), ...none(rest) });

    const held = snapshot.state.sessions['a']!.messages['m1'];
    const { shown, stream, rereadDue } = trace.expected[at];
    const where = `${trace.name}, event ${at}: ${kind}`;
    assert.deepEqual(held?.message ? held.message.content.map((b: any) => b.text) : null, shown, where);
    assert.equal(held !== undefined && held.status !== 'deleted' && held.dirtySince !== null, rereadDue, where);
    // Right after a read the desktop has no stream yet; the reducer has one that is as new.
    if (stream.status === null) return;
    assert.equal(held!.status, stream.status, where);
    if (stream.status !== 'live') return;
    const deltas = held!.buffered.map(({ blockIndex, offset, append, seq = null, firstSeq = null }) => ({ kind: 'delta', blockIndex, offset, append, seq, firstSeq }));
    const [first, last] = [deltas[0], deltas.at(-1)];
    const buffered = deltas.length <= 16 ? { count: deltas.length, deltas } : { count: deltas.length, first, last };
    assert.deepEqual({ applied: held!.applied, buffered }, { applied: stream.applied, buffered: stream.buffered }, where);
  });
}

test('every trace of the message stream model', () => {
  assert.equal(traces.length, 391);
  let events = 0;
  for (const trace of traces) {
    play(trace);
    events += trace.events.length;
  }
  assert.ok(events > 5_000, `${events}`);
});

test('an agent is at its newest version, in whatever order copies come', () => {
  assert.equal(agents.length, 200);
  // UUIDv7-shaped, so the greater number is the greater version; null is a copy made here.
  const version = (v: number | null) => (v === null ? 'x' : `01900000-0000-7000-8000-${v.toString(16).padStart(12, '0')}`);
  for (const { copies, kept } of agents) {
    let held = { id: 'x', version: version(copies[0]) };
    for (const v of copies.slice(1)) if (newer({ id: 'x', version: version(v) }, held)) held = { id: 'x', version: version(v) };
    assert.equal(held.version, version(kept), JSON.stringify(copies));
  }
});
