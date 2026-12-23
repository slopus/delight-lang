// What a generated reducer runs on: what is being read, written or waited for, and the rules of
// versioned resources. It does nothing itself. `reduce` says what to do next, and connect.ts does it.

export interface Request {
  method: string;
  path: string;
  query: Record<string, unknown>;
  body: unknown;
}

export interface FeedEvent {
  type: string;
  cursor: string;
  payload: unknown;
}

export interface Problem {
  message: string;
  status?: number;
}

/** What happens to a reducer. `id` is the one its effect had. */
export type Input<Action> =
  | { kind: 'action'; action: Action }
  | { kind: 'event'; event: FeedEvent }
  | { kind: 'done'; id: string; value: unknown }
  | { kind: 'failed'; id: string; problem: Problem }
  | { kind: 'elapsed'; id: string };

/** What to do next; its end comes back as an input. */
export type Effect =
  | { kind: 'request'; id: string; name: string; request: Request }
  | { kind: 'timer'; id: string; ms: number }
  | { kind: 'cancel'; id: string };

interface Running {
  name: string;
  args: unknown[];
  /** Asked for again while it ran: it runs once more. */
  again: boolean;
  /** Writes that share it run one after another. */
  lane: string | null;
  waiting: boolean;
  /** The events since it began, for a read that replays them. Null when some are missing: its answer is no use. */
  log: FeedEvent[] | null;
}

export interface Snapshot<S> {
  state: S;
  running: Record<string, Running>;
}

export interface Context<S> extends Snapshot<S> {
  program: Program<S>;
  now: number;
  effects: Effect[];
}

export interface Handler<S> {
  /** For `in table[key]`. */
  table?: string;
  key?: (c: Context<S>, e: any) => string;
  /** Keeps a versioned resource, which any answer may have an older copy of. */
  resource?: true;
  run: (c: Context<S>, e: any) => void;
}

export interface Work<S> {
  kind: 'read' | 'write' | 'timer';
  ms?: (...args: any[]) => number;
  request?: (...args: any[]) => Request;
  lane?: (...args: any[]) => string;
  /** Which events to apply again after its answer: those of one entry, or those of no entry. */
  replay?: 'top' | { table: string; key: (...args: any[]) => string };
  /** The resources its answer has. */
  puts: string[];
  done?: (c: Context<S>, value: any, ...args: any[]) => void;
  failed?: (c: Context<S>, problem: Problem, ...args: any[]) => void;
}

/** The events of one entry of a table, or those handled outside of any. */
type Scope = 'top' | { table: string; key: string };

/** What one declaration of a program adds to it. */
export interface Part<S> {
  initial?: Partial<S>;
  actions?: Record<string, (c: Context<S>, action: any) => void>;
  events?: [type: string, handler: Handler<S>][];
  work?: Record<string, Work<S>>;
  /** Events were lost: whatever was read is to be read again. */
  lost?: (c: Context<S>) => void;
  /** Called before everything is replaced; the result is called after it. */
  replacing?: (c: Context<S>) => () => void;
}

export interface Program<S> {
  initial: S;
  actions: Record<string, (c: Context<S>, action: any) => void>;
  events: Record<string, Handler<S>[]>;
  work: Record<string, Work<S>>;
  parts: Part<S>[];
}

/** Events reach the parts in order. */
export function assemble<S>(...parts: Part<S>[]): Program<S> {
  const events: Program<S>['events'] = {};
  for (const [type, handler] of parts.flatMap((p) => p.events ?? [])) (events[type] ??= []).push(handler);
  return {
    initial: Object.assign({}, ...parts.map((p) => p.initial)),
    actions: Object.assign({}, ...parts.map((p) => p.actions)),
    events,
    work: Object.assign({}, ...parts.map((p) => p.work)),
    parts,
  };
}

const MAX_LOG = 5_000;

/** The last event that is in the state (feed.ts). */
export const cursorOf = (state: unknown) => (state as { cursor?: string | null }).cursor ?? null;

export function begin<S>(c: Context<S>, name: string, args: unknown[]): void {
  const id = `${name} ${JSON.stringify(args)}`;
  const work = c.program.work[name]!;
  const held = c.running[id];
  if (held) {
    if (work.kind === 'read' && !held.again) c.running = { ...c.running, [id]: { ...held, again: true } };
    return;
  }
  const lane = work.lane ? `${name} ${work.lane(...args)}` : null;
  const waiting = lane !== null && Object.values(c.running).some((r) => r.lane === lane);
  c.running = { ...c.running, [id]: { name, args, again: false, lane, waiting, log: [] } };
  if (work.kind === 'timer') c.effects.push({ kind: 'timer', id, ms: work.ms!(...args) });
  else if (!waiting) c.effects.push({ kind: 'request', id, name, request: work.request!(...args) });
}

/** Has a read that is under way done once more, as its answer may be older than what is known now. */
export function repeat<S>(c: Context<S>, name: string, args: unknown[]): void {
  const id = `${name} ${JSON.stringify(args)}`;
  const held = c.running[id];
  if (held) c.running = { ...c.running, [id]: { ...held, again: true } };
}

export function end<S>(c: Context<S>, name: string, args: unknown[]): void {
  const id = `${name} ${JSON.stringify(args)}`;
  const held = c.running[id];
  if (!held) return;
  if (!held.waiting) c.effects.push({ kind: 'cancel', id });
  finish(c, id);
}

export function forget<S>(c: Context<S>, name: string, id?: string): void {
  for (const r of Object.values(c.running)) if (r.name === name && (id === undefined || r.args[0] === id)) end(c, name, r.args);
}

export function outdate<S>(c: Context<S>, table: string): void {
  for (const [id, r] of Object.entries(c.running)) {
    const work = c.program.work[r.name]!;
    if (r.log && !work.replay && work.puts.includes(table)) c.running = { ...c.running, [id]: { ...r, log: null } };
  }
}

function finish<S>(c: Context<S>, id: string): Running {
  const { [id]: ended, ...rest } = c.running;
  c.running = rest;
  if (ended!.lane !== null && !ended!.waiting) {
    const next = Object.entries(rest).find(([, r]) => r.lane === ended!.lane);
    if (next) {
      const [nextId, r] = next;
      c.running = { ...rest, [nextId]: { ...r, waiting: false } };
      c.effects.push({ kind: 'request', id: nextId, name: r.name, request: c.program.work[r.name]!.request!(...r.args) });
    }
  }
  return ended!;
}

/** The next state, and what to do. Nothing is changed in place, and what is the same stays the same object. */
export function reduce<S, A extends { type: string }>(program: Program<S>, before: Snapshot<S>, input: Input<A>, now: number): { next: Snapshot<S>; effects: Effect[] } {
  const c: Context<S> = { ...before, program, now, effects: [] };
  switch (input.kind) {
    case 'action': {
      c.program.actions[input.action.type]!(c, input.action);
      // The feed goes on from elsewhere, so what is being read may miss events.
      if (cursorOf(c.state) !== cursorOf(before.state)) {
        c.running = Object.fromEntries(Object.entries(c.running).map(([id, r]) => [id, before.running[id] && c.program.work[r.name]!.replay ? { ...r, log: null } : r]));
      }
      break;
    }
    case 'event':
      event(c, input.event);
      break;
    case 'elapsed':
    case 'done':
    case 'failed': {
      // One that was stopped has nothing more to say.
      if (!c.running[input.id]) return { next: before, effects: [] };
      const { name, args, again, log } = finish(c, input.id);
      const work = c.program.work[name]!;
      if (input.kind === 'elapsed') work.done!(c, undefined, ...args);
      else if (input.kind === 'failed') work.failed?.(c, input.problem, ...args);
      else if (log === null) {
        begin(c, name, args);
        break;
      } else {
        work.done?.(c, input.value, ...args);
        if (work.replay) {
          const { cursor } = input.value as { cursor: string };
          const scope = work.replay === 'top' ? work.replay : { table: work.replay.table, key: work.replay.key(...args) };
          for (const e of log) if (e.cursor > cursor) apply(c, e, scope);
        }
      }
      if (again) begin(c, name, args);
    }
  }
  if (c.state === before.state && c.running === before.running) return { next: before, effects: c.effects };
  return { next: { state: c.state, running: c.running }, effects: c.effects };
}

function event<S>(c: Context<S>, e: FeedEvent): void {
  const cursor = cursorOf(c.state);
  if (cursor !== null && e.cursor <= cursor) return;
  const handlers = c.program.events[e.type] ?? [];
  if (handlers.length) {
    for (const [id, r] of Object.entries(c.running)) {
      const { replay } = c.program.work[r.name]!;
      if (!replay || r.log === null) continue;
      const scope = replay === 'top' ? replay : { table: replay.table, key: replay.key(...r.args) };
      if (!handlers.some((h) => concerns(c, h, e, scope))) continue;
      c.running = { ...c.running, [id]: { ...r, log: r.log.length < MAX_LOG ? [...r.log, e] : null } };
    }
  }
  apply(c, e, null);
  c.state = { ...c.state, cursor: e.cursor };
}

function apply<S>(c: Context<S>, e: FeedEvent, only: Scope | null): void {
  for (const h of c.program.events[e.type] ?? []) {
    if (!only || concerns(c, h, e, only)) h.run(c, e.payload);
  }
}

const concerns = <S>(c: Context<S>, h: Handler<S>, e: FeedEvent, only: Scope): boolean =>
  h.resource || (only === 'top' ? !h.table : h.table === only.table && h.key!(c, e.payload) === only.key);

// ── Values

export function set<T, K extends keyof T>(of: T, key: K, value: T[K]): T {
  return of[key] === value ? of : { ...of, [key]: value };
}

export function omit<T extends object>(of: T, key: string): T {
  if (!Object.hasOwn(of, key)) return of;
  const { [key]: _, ...rest } = of as Record<string, unknown>;
  return rest as T;
}

/** A table of the state, by its name. */
export const tableOf = <T>(state: unknown, table: string) => (state as Record<string, Record<string, T>>)[table]!;

/** Changes a field of the state by its name. */
export function assign<S>(c: Context<S>, field: string, value: unknown): void {
  c.state = set(c.state, field as keyof S, value as S[keyof S]);
}

/** Changes one entry of a table, or takes it out. */
export function keep<S>(c: Context<S>, table: string, key: string, value: object | null): void {
  const all = tableOf<object>(c.state, table);
  assign(c, table, value === null ? omit(all, key) : set(all, key, value));
}

export function sorted<T>(items: readonly T[], by: (item: T) => string | number): T[] {
  return items
    .map((item) => ({ item, key: by(item) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(({ item }) => item);
}
