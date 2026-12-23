// What the simulation meets too rarely to rely on, step by step.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { type Action, initial, reduce } from '../generated/sync.ts';
import type { Input } from '../generated/sync.ts';
import type { Effect } from '../generator/runtime.ts';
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
