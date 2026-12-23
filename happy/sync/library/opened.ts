// Conversations that a view opens: read when opened, current while one looks at them, and read
// again when something was missed. Each has a timeline: messages, in the runs that took them.

import type { Resource } from './resources.ts';
import { begin, type Context, cursorOf, end, type Handler, keep, omit, type Part, type Request, set, sorted, tableOf, type Work } from './runtime.ts';
import { append, type Delta, type Held, type Message, received, unknown, whole } from './streamed.ts';

export interface Run {
  id: string;
  startedAt: number;
}

export type Entry<F, M, R> = F & {
  id: string;
  /** How many views show it. */
  watchers: number;
  /** Its history was read. */
  loaded: boolean;
  /** Something was missed while nobody looked: it is read when next opened. */
  stale: boolean;
  error: string | null;
  /** There are older runs than these. */
  hasMore: boolean;
  runs: Record<string, R>;
  messages: Record<string, Held<M>>;
  /** What is typed here is not saved yet. */
  typing: boolean;
};

export type OpenedAction<Key extends string> =
  | ({ type: 'open' | 'close' | 'loadOlder' } & Record<Key, string>)
  | ({ type: 'sendAgain' | 'discard'; id: string } & Record<Key, string>);

type On<M, R> = {
  started: { run: R; acceptedMessageIds: string[] };
  boundary: { finishedRun: R; startedRun: R; acceptedMessageIds: string[] };
  finished: { run: R };
  created: { runId: string | null; message: M };
  updated: { runId: string | null; message: M; seq?: number };
  /** The whole copy so far, sent now and then while text streams. */
  partial: { runId: string | null; message: M; seq: number };
  delta: Delta & { runId: string | null; messageId: string };
  deleted: { runId: string | null; messageId: string };
};
/** The events of a timeline must have what it needs of them. */
export type Events<M, R> = { [K in keyof On<M, R>]: [type: string, takes: (e: any) => On<M, R>[K]] };

export interface Options<S, F, M, R> {
  /** The state's table of them. */
  table: string;
  /** The field of an event that says which one it is about. */
  key: string;
  /** The resource each is of: gone with it. */
  of: Resource;
  removed: string[];
  /** Events that may say that `of` rests. */
  changed: string[];
  fields: F;
  /** Fields an event replaces. */
  from: [field: keyof F & string, type: string, value: (e: any) => unknown][];
  /** Fields that the newest message with one says. */
  latest: { [K in keyof F]?: (message: M) => F[K] | null };
  /** What is read when it is opened. `waiting` are the messages no run has taken. */
  reads: Record<string, { request: (id: string) => Request; puts: string[]; replay: boolean; waiting: boolean; done: (c: Context<S>, answer: any, id: string) => void }>;
  pages: { name: string; request: (id: string, before?: string) => Request };
  events: Events<M, R>;
  /** Whether a message's text streams, as those of an agent do. */
  streams: (message: M) => boolean;
  running: (run: R) => boolean;
  resting: (of: any) => boolean;
  /** What changes in a message when a run takes it. */
  accepted: Partial<M>;
  /** `args` are what the action has, besides whose it is. */
  sends?: { action: string; name: string; request: (id: string, ...args: any[]) => Request; args: (action: any) => unknown[]; message: (now: number, ...args: any[]) => M };
  /** A field that is typed here, and saved when typing pauses. */
  saved?: { field: keyof F & string; action: string; typed: (now: number, action: any) => unknown; after: number; name: string; request: (id: string, value: any) => Request; value: (answer: any) => unknown };
}

export interface Opened<S, F, M> {
  part: Part<S>;
  /** Fields as they were read. What is typed here stays. */
  fill: (c: Context<S>, id: string, fields: Partial<F>) => void;
  /** The messages that wait for a run, as they were read. */
  waiting: (c: Context<S>, id: string, messages: readonly M[]) => void;
  /** What a conversation shows: its runs in order, then what waits for one. */
  shown: (state: S, id: string) => Held<M>[];
}

/** Runs that stay when nobody looks. */
const KEPT = 100;
/** How long missing text may still come by itself. */
const GRACE_MS = 7_000;
/** How long the end of a run may come after its agent rests. */
const END_MS = 1_000;

const inOrder = <R extends Run>(runs: Record<string, R>) => sorted(Object.values(runs), (r) => r.startedAt);

export function opened<S, F extends object, M extends Message, R extends Run>(o: Options<S, F, M, R>): Opened<S, F, M> {
  // The program's own fields are only moved by name here.
  type E = Entry<{}, M, R>;
  type C = Context<S>;
  const { table, pages, sends, saved } = o;
  const entry = (c: C, id: string): E | undefined => tableOf<E>(c.state, table)[id];
  const change = (c: C, id: string, changes: Partial<E> | Partial<F>) => {
    const held = entry(c, id);
    if (held) keep(c, table, id, { ...held, ...changes });
  };
  const hold = (c: C, id: string, messageId: string, held: Held<M>) => change(c, id, { messages: set(entry(c, id)!.messages, messageId, held) });
  const drop = (c: C, id: string, messageId: string) => change(c, id, { messages: omit(entry(c, id)!.messages, messageId) });
  const failed = (c: C, error: string, id: string) => change(c, id, { error, stale: true });

  // ── Reading

  function load(c: C, id: string): void {
    change(c, id, { stale: false });
    for (const name of [...Object.keys(o.reads), pages.name]) begin(c, name, [id]);
  }

  /** Reads its messages again: now when someone looks, else when it is next opened. */
  function refresh(c: C, id: string): void {
    if (entry(c, id)!.watchers > 0) begin(c, pages.name, [id]);
    else change(c, id, { stale: true });
  }

  function page(c: C, answer: { hasMore: boolean; runs: (R & { messages: M[] })[] }, id: string, before?: string): void {
    const s = entry(c, id);
    // Read again meanwhile: these older ones no longer join up with it.
    if (!s || (before !== undefined && inOrder(s.runs)[0]?.id !== before)) return;
    const runs: Record<string, R> = before === undefined ? {} : { ...s.runs };
    // Its own order holds, also for one of which parts came before.
    const messages: E['messages'] = {};
    for (const run of answer.runs) {
      runs[run.id] = omit(run, 'messages');
      for (const m of run.messages) messages[m.id] = received(m, run.id, !o.running(run));
    }
    // Older ones add to what is there. Else only what waits for a run stays, as it is in no page, and
    // what was deleted, whatever comes late.
    for (const [messageId, held] of Object.entries(s.messages))
      if (!messages[messageId] && (before !== undefined || held.status === 'deleted' || (held.runId === null && held.message))) messages[messageId] = held;
    change(c, id, { runs, messages, hasMore: answer.hasMore, ...(before === undefined && { loaded: true, error: null }) });
  }

  /** Nobody looks at it: only the newest runs stay. */
  function trim(c: C, id: string): void {
    const s = entry(c, id)!;
    const old = new Set(inOrder(s.runs).slice(0, -KEPT).map((r) => r.id));
    if (s.watchers > 0 || !old.size) return;
    const without = <T>(all: Record<string, T>, gone: (value: T, key: string) => boolean) => Object.fromEntries(Object.entries(all).filter(([k, v]) => !gone(v, k)));
    change(c, id, { runs: without(s.runs, (_, k) => old.has(k)), messages: without(s.messages, (m) => m.runId !== null && old.has(m.runId)), hasMore: true });
  }

  // ── Messages

  /** The fields that the newest message says. */
  function latest(c: C, id: string, message: M): void {
    for (const [field, of] of Object.entries(o.latest) as [string, (m: M) => unknown][]) {
      const value = of(message);
      if (value !== null) change(c, id, { [field]: value });
    }
  }

  /** A message that came whole: of a person, or of the server about the run. */
  function take(c: C, id: string, message: M, runId: string | null): void {
    latest(c, id, message);
    hold(c, id, message.id, received(message, runId, true));
  }

  const on: { [K in keyof On<M, R>]: (c: C, id: string, e: On<M, R>[K], s: E) => void } = {
    created(c, id, { message, runId }, s) {
      const held = s.messages[message.id] ?? unknown<M>(null);
      if (!o.streams(message)) return held.message === null || held.sending ? take(c, id, message, runId) : undefined;
      if (held.message) return;
      // Parts of it came first. They go on from this copy when the rest is there.
      if (held.status === 'live' && held.dirtySince !== null) return hold(c, id, message.id, { ...held, message, runId });
      hold(c, id, message.id, { ...unknown<M>(runId), message, applied: 0 });
    },
    updated(c, id, { message, runId, seq }, s) {
      const held = s.messages[message.id] ?? unknown<M>(runId);
      if (!o.streams(message)) take(c, id, message, runId);
      else if (held.status === 'settled') hold(c, id, message.id, received(message, runId, true));
      else if (held.status === 'live') hold(c, id, message.id, whole({ ...held, runId }, message, seq ?? null, c.now));
    },
    partial(c, id, { message, runId, seq }, s) {
      const held = s.messages[message.id] ?? unknown<M>(runId);
      if (!o.streams(message) || held.status !== 'live') return;
      if (held.applied === null || seq > held.applied || (held.dirtySince !== null && seq >= held.applied)) hold(c, id, message.id, whole({ ...held, runId }, message, seq, c.now));
    },
    delta(c, id, e, s) {
      const held = s.messages[e.messageId] ?? unknown<M>(e.runId);
      if (held.status !== 'live') return;
      const next = append(held, e, c.now);
      hold(c, id, e.messageId, next);
      if (held.dirtySince === null && next.dirtySince !== null) begin(c, 'missing', [id, e.messageId]);
    },
    deleted: (c, id, e) => hold(c, id, e.messageId, { ...unknown<M>(e.runId), status: 'deleted' }),

    started(c, id, e) {
      accept(c, id, e.acceptedMessageIds, e.run.id);
      run(c, id, e.run);
    },
    boundary(c, id, e) {
      run(c, id, e.finishedRun);
      accept(c, id, e.acceptedMessageIds, e.startedRun.id);
      run(c, id, e.startedRun);
    },
    finished(c, id, e) {
      run(c, id, e.run);
      trim(c, id);
    },
  };

  // ── Runs

  function accept(c: C, id: string, ids: string[], runId: string): void {
    const { runs, messages, loaded } = entry(c, id)!;
    const known = runs[runId] !== undefined;
    if (known && ids.every((m) => messages[m]?.runId === runId)) return;
    // It took one that the server never told of, that is only known as it was sent, or that came
    // after the run began: a read has them, in order.
    if (loaded && (known || ids.some((m) => !messages[m] || messages[m].sending))) refresh(c, id);
    for (const messageId of ids) {
      const message = messages[messageId]?.message;
      if (!message || o.streams(message)) continue;
      // The run has them in the order it took them.
      drop(c, id, messageId);
      hold(c, id, messageId, received({ ...message, ...o.accepted, runId }, runId, true));
    }
  }

  function run(c: C, id: string, run: R): void {
    const { runs, messages, hasMore } = entry(c, id)!;
    const held = runs[run.id];
    const [oldest] = inOrder(runs);
    // Older than what is shown: `loadOlder` brings it whole.
    if (!held && hasMore && oldest && run.startedAt < oldest.startedAt) return;
    // One that ended does not run again.
    if (o.running(run) && held) return;
    change(c, id, { runs: set(runs, run.id, run) });
    if (o.running(run)) return;
    let incomplete = false;
    for (const [messageId, m] of Object.entries(messages)) {
      if (m.runId !== run.id || m.status !== 'live' || !m.message) continue;
      hold(c, id, messageId, { ...m, status: 'settled', buffered: [] });
      incomplete ||= m.dirtySince !== null;
    }
    if (incomplete) refresh(c, id);
  }

  /** Whether the agent rests while its run seems to go on: the end of it was missed. */
  const unended = (c: C, id: string) => {
    const of = tableOf<object>(c.state, o.of.table)[id];
    return of !== undefined && o.resting(of) && Object.values(entry(c, id)!.runs).some(o.running);
  };

  // ── What a view does

  const actions: Record<string, (c: C, action: any, id: string, s: E) => void> = {
    close(c, _, id, s) {
      change(c, id, { watchers: Math.max(0, s.watchers - 1) });
      trim(c, id);
    },
    loadOlder(c, _, id, s) {
      const [oldest] = inOrder(s.runs);
      if (s.hasMore && oldest) begin(c, pages.name, [id, oldest.id]);
    },
  };
  const work: Record<string, Work<S>> = {
    missing: timer(GRACE_MS, (c, s, id, messageId) => {
      const held = s.messages[messageId!];
      if (held?.status === 'live' && held.dirtySince !== null) refresh(c, id);
    }),
    ended: timer(END_MS, (c, _, id) => {
      if (unended(c, id)) refresh(c, id);
    }),
    [pages.name]: { kind: 'read', request: pages.request, puts: [], replay: { table, key: (id) => id }, done: page, failed: (c, problem, id, before) => (before === undefined ? failed(c, problem.message, id) : change(c, id, { error: problem.message })) },
  };
  function timer(ms: number, done: (c: C, s: E, id: string, messageId?: string) => void): Work<S> {
    return { kind: 'timer', ms: () => ms, puts: [], done: (c, _, id, messageId) => void (entry(c, id) && done(c, entry(c, id)!, id, messageId)) };
  }
  for (const [name, r] of Object.entries(o.reads))
    work[name] = {
      kind: 'read',
      request: r.request,
      puts: r.puts,
      ...(r.replay && { replay: { table, key: (id: string) => id } }),
      done: (c, answer, id) => void (entry(c, id) && r.done(c, answer, id)),
      failed: (c, problem, id) => failed(c, problem.message, id),
    };

  // A message sent shows at once, and one at a time goes to the server.
  if (sends) {
    const sending = (s: E | undefined, messageId: string) => (s?.messages[messageId]?.sending ? s.messages[messageId] : null);
    actions[sends.action] = (c, action, id) => {
      const args = sends.args(action);
      const message = sends.message(c.now, ...args);
      latest(c, id, message);
      hold(c, id, message.id, { ...unknown<M>(null), message, sending: { error: null, args } });
      begin(c, sends.name, [id, message.id, ...args]);
    };
    actions['sendAgain'] = (c, action, id, s) => {
      const held = sending(s, action.id);
      if (!held?.sending!.error) return;
      hold(c, id, action.id, { ...held, sending: { ...held.sending!, error: null } });
      begin(c, sends.name, [id, action.id, ...held.sending!.args]);
    };
    actions['discard'] = (c, action, id, s) => {
      if (sending(s, action.id)?.sending!.error) drop(c, id, action.id);
    };
    work[sends.name] = {
      kind: 'write',
      request: (id, _, ...args) => sends.request(id, ...args),
      lane: (id) => id,
      puts: [],
      done(c, answer: { message: M & { runId?: string | null }; cursor: string }, id, messageId) {
        if (!sending(entry(c, id), messageId)) return;
        take(c, id, answer.message, answer.message.runId ?? null);
        // The feed is past it and never told of it: that was lost, and maybe what came of it.
        const cursor = cursorOf(c.state);
        if (cursor !== null && cursor >= answer.cursor) for (const [name, r] of Object.entries(o.reads)) if (r.waiting) begin(c, name, [id]);
      },
      failed(c, problem, id, messageId) {
        const held = sending(entry(c, id), messageId);
        if (held) hold(c, id, messageId, { ...held, sending: { ...held.sending!, error: problem.message } });
      },
    };
  }

  if (saved) {
    const pause = 'pause';
    actions[saved.action] = (c, action, id) => {
      change(c, id, { [saved.field]: saved.typed(c.now, action), typing: true });
      end(c, pause, [id]);
      begin(c, pause, [id]);
    };
    work[pause] = timer(saved.after, (c, s, id) => begin(c, saved.name, [id, (s as unknown as F)[saved.field]]));
    work[saved.name] = {
      kind: 'write',
      request: saved.request,
      lane: (id) => id,
      puts: [],
      done(c, answer, id) {
        // Unless more was typed since.
        if (!Object.values(c.running).some((r) => [pause, saved.name].includes(r.name) && r.args[0] === id)) change(c, id, { [saved.field]: saved.value(answer), typing: false });
      },
      failed: (c, problem, id) => change(c, id, { error: problem.message }),
    };
  }

  // ── The part

  const handle = (type: string, run: (c: C, id: string, e: any, s: E) => void): [string, Handler<S>] => [
    type,
    { table, key: (_, e) => e[o.key], run: (c, e) => void (entry(c, e[o.key]) && run(c, e[o.key], e, entry(c, e[o.key])!)) },
  ];
  const fill = (c: C, id: string, fields: Partial<F>) => {
    const typed = entry(c, id)?.typing ? saved?.field : undefined;
    change(c, id, Object.fromEntries(Object.entries(fields).filter(([k, v]) => v !== undefined && k !== typed)));
  };
  const part: Part<S> = {
    initial: { [table]: {} } as Partial<S>,
    actions: {
      open(c, action) {
        const id = action[o.key] as string;
        const s = entry(c, id) ?? { ...o.fields, id, watchers: 0, loaded: false, stale: false, error: null, hasMore: false, runs: {}, messages: {}, typing: false };
        keep(c, table, id, { ...s, watchers: s.watchers + 1 });
        if (!s.loaded || s.stale) load(c, id);
      },
      ...Object.fromEntries(Object.entries(actions).map(([name, act]) => [name, (c: C, action: any) => void (entry(c, action[o.key]) && act(c, action, action[o.key], entry(c, action[o.key])!))])),
    },
    events: [
      ...(Object.keys(on) as (keyof On<M, R>)[]).map((k) => handle(o.events[k][0], on[k] as (c: C, id: string, e: any, s: E) => void)),
      ...o.from.map(([field, type, value]) => handle(type, (c, id, e) => fill(c, id, { [field]: value(e) } as Partial<F>))),
      ...o.changed.map((type) => handle(type, (c, id) => void (unended(c, id) && begin(c, 'ended', [id])))),
      ...o.removed.map((type) => handle(type, (c, id) => keep(c, table, id, null))),
    ],
    work,
    lost(c) {
      for (const [id, s] of Object.entries(tableOf<E>(c.state, table)))
        if (s.watchers > 0) load(c, id);
        else change(c, id, { stale: true });
    },
    // What an open conversation is of stays, also when no list has it: only a read says what it is now.
    replacing(c) {
      const before = tableOf<object>(c.state, o.of.table);
      return () => {
        for (const id of Object.keys(tableOf(c.state, table))) {
          if (!before[id] || tableOf(c.state, o.of.table)[id]) continue;
          keep(c, o.of.table, id, before[id]);
          begin(c, `read ${o.of.table}`, [id]);
        }
      };
    },
  };

  return {
    part,
    fill,
    waiting(c, id, messages) {
      const s = entry(c, id);
      if (!s) return;
      const next = { ...s.messages };
      const there = new Set(messages.map((m) => m.id));
      for (const [messageId, held] of Object.entries(next)) if (held.message && !o.streams(held.message) && held.runId === null && !held.sending && !there.has(messageId)) delete next[messageId];
      for (const m of messages) if (!next[m.id]?.runId) next[m.id] = received(m, null, false);
      change(c, id, { messages: next });
    },
    shown(state, id) {
      const s = tableOf<E>(state, table)[id];
      if (!s) return [];
      const shown = Object.values(s.messages).filter((m) => m.message);
      const waiting = sorted(shown.filter((m) => m.runId === null), (m) => m.message!.createdAt);
      return [...inOrder(s.runs).flatMap((r) => shown.filter((m) => m.runId === r.id)), ...waiting.filter((m) => !m.sending), ...waiting.filter((m) => m.sending)];
    },
  };
}
