// What the simulation meets too rarely to rely on, step by step.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { type Action, initial, reduce, transcript } from '../generated/sync.ts';
import type { Input } from '../generated/sync.ts';
import type { Effect } from '../library/runtime.ts';
import type { Json } from './server.ts';

function client() {
  let snapshot = initial;
  const asked: string[] = [];
  const take = (input: Input) => {
    const { next, effects } = reduce(snapshot, input, 1_000);
    snapshot = next;
    asked.push(...effects.filter((e: Effect) => e.kind === 'request').map((e) => e.id));
  };
  return {
    state: () => snapshot.state,
    /** What was asked for since the last time. */
    asked: () => asked.splice(0),
    act: (action: Action) => take({ kind: 'action', action }),
    event: (cursor: string, type: string, payload: Json) => take({ kind: 'event', event: { cursor, type, payload } }),
    done: (id: string, value: Json) => take({ kind: 'done', id, value }),
    refuse: (id: string) => take({ kind: 'failed', id, problem: { message: 'refused', status: 409 } }),
    elapse: (id: string) => take({ kind: 'elapsed', id }),
  };
}

const agent = { id: 'a', status: 'idle', version: 'v1' };
const overview = { cursor: '1', agent, subagents: [], processes: [], context: null, mode: null, slashCommands: [], draft: { value: null, updatedAt: null }, pending: [] };
const home = { projects: [], workspaces: [], tasks: [], config: {}, profile: {} };

/** A client that has read everything, with the conversation of `a` open. */
function opened() {
  const c = client();
  c.act({ type: 'connected', at: '1' });
  c.done('home []', { cursor: '1', ...home });
  c.act({ type: 'open', agentId: 'a' });
  c.done('overview ["a"]', overview);
  c.done('history ["a"]', { cursor: '1', hasMore: false, runs: [] });
  c.done('question ["a"]', { question: null });
  c.asked();
  return c;
}

test('a run that ends while text is missing has history read again', () => {
  const c = opened();
  const run = { id: 'r', status: 'running', startedAt: 1 };
  c.event('2', 'run.started', { agentId: 'a', run, acceptedMessageIds: [] });
  c.event('3', 'message.created', { agentId: 'a', runId: 'r', message: { id: 'm', role: 'agent', content: [{ type: 'text', text: '' }] } });
  c.event('4', 'message.delta', { agentId: 'a', runId: 'r', messageId: 'm', blockIndex: 0, offset: 4, append: 'later', seq: 2 });
  assert.deepEqual(c.asked(), [], 'the missing text may still come');
  c.event('5', 'run.finished', { agentId: 'a', run: { ...run, status: 'completed' } });
  assert.deepEqual(c.asked(), ['history ["a"]']);
});

test('a sent message the feed passed without a word has the conversation read again', () => {
  const answered = (at: string) => {
    const c = opened();
    c.act({ type: 'send', agentId: 'a', id: 'm', text: 'Hello', mode: { modelId: 'x' } as Json });
    const [post] = c.asked();
    c.event('5', 'config.updated', {});
    c.asked();
    c.done(post!, { cursor: at, message: { id: 'm', role: 'user', createdAt: 1, content: [], runId: null } });
    return c.asked();
  };
  assert.deepEqual(answered('4'), ['overview ["a"]']);
  assert.deepEqual(answered('6'), [], 'the feed is not there yet');
});

test('the agent of an open conversation that no list has is read, not only kept', () => {
  const c = opened();
  c.event('3', 'agent.updated', { agentId: 'a', previousVersion: 'v2', version: 'v3', changes: { status: 'working' } });
  assert.deepEqual(c.asked(), ['read agents ["a"]'], 'an update was missed');
  c.act({ type: 'lost', at: '4' });
  c.asked();
  c.done('home []', { cursor: '4', ...home });
  assert.equal(c.state().agents['a']?.version, 'v1');
  assert.ok(c.asked().includes('read agents ["a"]'));
});

test('a refused message can be sent again as it was, or discarded', () => {
  const c = opened();
  const send = (id: string) => c.act({ type: 'send', agentId: 'a', id, text: 'Hello', mode: { modelId: 'x' } as Json });
  const errors = () => transcript(c.state(), 'a').map((h) => h.sending?.error);
  send('m');
  assert.deepEqual(c.state().sessions['a']!.mode, { modelId: 'x' });
  const [post] = c.asked();
  c.act({ type: 'discard', agentId: 'a', id: 'm' });
  assert.deepEqual(errors(), [null], 'one on its way stays');
  c.refuse(post!);
  assert.deepEqual(errors(), ['refused']);
  c.act({ type: 'sendAgain', agentId: 'a', id: 'm' });
  assert.deepEqual([errors(), c.asked()], [[null], [post]]);
  c.refuse(post!);
  c.act({ type: 'discard', agentId: 'a', id: 'm' });
  assert.deepEqual(errors(), []);
});

test('a draft is saved when typing pauses, and what is typed meanwhile stays', () => {
  const c = opened();
  const type = (text: string) => c.act({ type: 'type', agentId: 'a', draft: { text } as Json });
  const shown = () => (c.state().sessions['a']!.draft.value as Json)?.text;
  type('H');
  type('He');
  assert.deepEqual(c.asked(), []);
  c.elapse('pause ["a"]');
  const [save] = c.asked();
  type('Hel');
  c.done(save!, { draft: { value: { text: 'He' }, updatedAt: 1 } });
  assert.equal(shown(), 'Hel');
  c.event('8', 'agent.draft.updated', { agentId: 'a', draft: { value: { text: 'elsewhere' }, updatedAt: 1 } });
  assert.equal(shown(), 'Hel');
  c.elapse('pause ["a"]');
  c.done(c.asked()[0]!, { draft: { value: { text: 'Hel' }, updatedAt: 2 } });
  assert.equal(c.state().sessions['a']!.typing, false);
  c.event('9', 'agent.draft.updated', { agentId: 'a', draft: { value: { text: 'elsewhere' }, updatedAt: 3 } });
  assert.equal(shown(), 'elsewhere');
});

test('agents inside others, and subagents, are known by themselves', () => {
  const c = opened();
  c.act({ type: 'lost', at: '1' });
  c.done('overview ["a"]', { ...overview, subagents: [{ id: 'b', status: 'idle', version: 'v1', subtasks: [{ id: 'd', status: 'idle', version: 'v1' }] }] });
  assert.deepEqual(Object.keys(c.state().agents), ['a', 'd', 'b']);
  assert.ok(!('subtasks' in c.state().agents['b']!));
});

test('a conversation that could not be read is read when it is opened again', () => {
  const c = client();
  c.act({ type: 'open', agentId: 'a' });
  c.done('history ["a"]', { cursor: '1', hasMore: false, runs: [] });
  c.refuse('overview ["a"]');
  c.done('question ["a"]', { question: null });
  assert.equal(c.state().sessions['a']!.error, 'refused');
  c.asked();
  c.act({ type: 'open', agentId: 'a' });
  assert.ok(c.asked().includes('overview ["a"]'));
});

test('git goes only forward', () => {
  const c = opened();
  c.event('2', 'git.updated', { workspaceId: 'w', git: { scannedAt: 5 } });
  c.event('3', 'git.updated', { workspaceId: 'w', git: { scannedAt: 4 } });
  assert.equal(c.state().git['w']!.scannedAt, 5);
});

test('an answer from before something was removed does not bring it back', () => {
  const c = opened();
  c.event('2', 'process.updated', { processId: 'p', previousVersion: 'v1', version: 'v2', changes: {} });
  c.event('3', 'process.started', { process: { id: 'p', agentId: 'a', version: 'v3' } });
  c.event('4', 'process.updated', { processId: 'p', previousVersion: 'v4', version: 'v5', changes: {} });
  assert.deepEqual(c.asked(), ['activity ["a"]']);
  c.event('5', 'agent.removed', { agentId: 'b' });
  c.done('activity ["a"]', { subagents: [{ id: 'b', status: 'idle', version: 'v1' }], processes: [] });
  assert.equal(c.state().agents['b'], undefined);
  assert.deepEqual(c.asked(), ['activity ["a"]'], 'it is asked again');
  c.event('6', 'process.updated', { processId: 'q', previousVersion: 'v1', version: 'v2', changes: {} });
  c.done('activity ["a"]', { subagents: [], processes: [{ id: 'q', agentId: 'a', version: 'v1' }] });
  assert.equal(c.state().processes['q'], undefined, 'older than what the feed said');
  assert.deepEqual(c.asked(), ['activity ["a"]']);
});

test('runs: an ended one stays ended, one older than what is shown waits for its page, and a missed end is found', () => {
  const c = opened();
  const run = (id: string, startedAt: number, status = 'running') => ({ id, startedAt, status });
  c.act({ type: 'lost', at: '1' });
  c.done('history ["a"]', { cursor: '1', hasMore: true, runs: [{ ...run('r5', 5, 'completed'), messages: [] }] });
  c.asked();
  c.event('2', 'run.started', { agentId: 'a', run: run('r5', 5), acceptedMessageIds: [] });
  c.event('3', 'run.finished', { agentId: 'a', run: run('r4', 4, 'completed') });
  const runs = () => Object.values(c.state().sessions['a']!.runs).map((r) => `${r.id} ${r.status}`);
  assert.deepEqual(runs(), ['r5 completed']);
  c.event('4', 'run.started', { agentId: 'a', run: run('r6', 6), acceptedMessageIds: [] });
  c.event('5', 'agent.updated', { agentId: 'a', previousVersion: 'v1', version: 'v2', changes: { status: 'idle' } });
  assert.deepEqual(c.asked(), []);
  c.elapse('ended ["a"]');
  assert.deepEqual(c.asked(), ['history ["a"]']);
});

test('a conversation nobody looks at keeps its newest 100 runs', () => {
  const c = opened();
  const runs = Array.from({ length: 103 }, (_, i) => ({ id: `r${i}`, startedAt: i, status: 'completed', messages: [{ id: `m${i}`, role: 'agent', createdAt: i, content: [] }] }));
  c.act({ type: 'lost', at: '1' });
  c.done('history ["a"]', { cursor: '1', hasMore: false, runs });
  assert.equal(transcript(c.state(), 'a').length, 103);
  c.act({ type: 'close', agentId: 'a' });
  assert.equal(transcript(c.state(), 'a').length, 100);
  assert.deepEqual([c.state().sessions['a']!.hasMore, transcript(c.state(), 'a')[0]!.message!.id], [true, 'm3']);
});
