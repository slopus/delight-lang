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
  now: number;
  effects: Effect[];
}

interface Handler<S> {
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

export interface Program<S> {
  initial: S;
  /** The state field with the cursor of the last event. */
  after: string | null;
  actions: Record<string, (c: Context<S>, action: any) => void>;
  events: Record<string, Handler<S>[]>;
  work: Record<string, Work<S>>;
}

const MAX_LOG = 5_000;

export function begin<S>(c: Context<S>, program: Program<S>, name: string, args: unknown[]): void {
  const id = `${name} ${JSON.stringify(args)}`;
  const work = program.work[name]!;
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

export function end<S>(c: Context<S>, program: Program<S>, name: string, args: unknown[]): void {
  const id = `${name} ${JSON.stringify(args)}`;
  const held = c.running[id];
  if (!held) return;
  if (!held.waiting) c.effects.push({ kind: 'cancel', id });
  finish(c, program, id);
}

export function forget<S>(c: Context<S>, program: Program<S>, name: string, id?: string): void {
  for (const r of Object.values(c.running)) if (r.name === name && (id === undefined || r.args[0] === id)) end(c, program, name, r.args);
}

export function outdate<S>(c: Context<S>, program: Program<S>, table: string): void {
  for (const [id, r] of Object.entries(c.running)) {
    const work = program.work[r.name]!;
    if (r.log && !work.replay && work.puts.includes(table)) c.running = { ...c.running, [id]: { ...r, log: null } };
  }
}

function finish<S>(c: Context<S>, program: Program<S>, id: string): Running {
  const { [id]: ended, ...rest } = c.running;
  c.running = rest;
  if (ended!.lane !== null && !ended!.waiting) {
    const next = Object.entries(rest).find(([, r]) => r.lane === ended!.lane);
    if (next) {
      const [nextId, r] = next;
      c.running = { ...rest, [nextId]: { ...r, waiting: false } };
      c.effects.push({ kind: 'request', id: nextId, name: r.name, request: program.work[r.name]!.request!(...r.args) });
    }
  }
  return ended!;
}

/** The next state, and what to do. Nothing is changed in place, and what is the same stays the same object. */
export function reduce<S, A extends { type: string }>(program: Program<S>, before: Snapshot<S>, input: Input<A>, now: number): { next: Snapshot<S>; effects: Effect[] } {
  const c: Context<S> = { ...before, now, effects: [] };
  switch (input.kind) {
    case 'action': {
      program.actions[input.action.type]!(c, input.action);
      const { after } = program as { after: keyof S | null };
      // The feed goes on from elsewhere, so what is being read may miss events.
      if (after !== null && c.state[after] !== before.state[after]) {
        c.running = Object.fromEntries(Object.entries(c.running).map(([id, r]) => [id, before.running[id] && program.work[r.name]!.replay ? { ...r, log: null } : r]));
      }
      break;
    }
    case 'event':
      event(c, program, input.event);
      break;
    case 'elapsed':
    case 'done':
    case 'failed': {
      // One that was stopped has nothing more to say.
      if (!c.running[input.id]) return { next: before, effects: [] };
      const { name, args, again, log } = finish(c, program, input.id);
      const work = program.work[name]!;
      if (input.kind === 'elapsed') work.done!(c, undefined, ...args);
      else if (input.kind === 'failed') work.failed?.(c, input.problem, ...args);
      else if (log === null) {
        begin(c, program, name, args);
        break;
      } else {
        work.done?.(c, input.value, ...args);
        if (work.replay) {
          const { cursor } = input.value as { cursor: string };
          const scope = work.replay === 'top' ? work.replay : { table: work.replay.table, key: work.replay.key(...args) };
          for (const e of log) if (e.cursor > cursor) apply(c, program, e, scope);
        }
      }
      if (again) begin(c, program, name, args);
    }
  }
  if (c.state === before.state && c.running === before.running) return { next: before, effects: c.effects };
  return { next: { state: c.state, running: c.running }, effects: c.effects };
}

function event<S>(c: Context<S>, program: Program<S>, e: FeedEvent): void {
  const { after } = program;
  if (after !== null) {
    const cursor = (c.state as Record<string, unknown>)[after] as string | null;
    if (cursor !== null && e.cursor <= cursor) return;
  }
  const handlers = program.events[e.type] ?? [];
  if (handlers.length) {
    for (const [id, r] of Object.entries(c.running)) {
      const { replay } = program.work[r.name]!;
      if (!replay || r.log === null) continue;
      const scope = replay === 'top' ? replay : { table: replay.table, key: replay.key(...r.args) };
      if (!handlers.some((h) => concerns(c, h, e, scope))) continue;
      c.running = { ...c.running, [id]: { ...r, log: r.log.length < MAX_LOG ? [...r.log, e] : null } };
    }
  }
  apply(c, program, e, null);
  if (after !== null) c.state = { ...c.state, [after]: e.cursor };
}

function apply<S>(c: Context<S>, program: Program<S>, e: FeedEvent, only: Scope | null): void {
  for (const h of program.events[e.type] ?? []) {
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

export function without<T extends object, K extends keyof T & string>(of: T, key: K): Omit<T, K> {
  return omit(of, key);
}

/** Changes one entry of a table, and gives it back. */
export function keep<S, T extends keyof S, V>(c: Context<S>, table: T, key: string, value: V): V {
  c.state = set(c.state, table, set(c.state[table] as Record<string, V>, key, value) as S[T]);
  return value;
}

export function sorted<T>(items: readonly T[], by: (item: T) => string | number): T[] {
  return items
    .map((item) => ({ item, key: by(item) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(({ item }) => item);
}

// ── Resources

export interface Versioned {
  id: string;
  version: string;
}

export interface Resource<S> {
  table: string;
  /** Has reads under way that bring it, and replay nothing, throw their answer away and read again. */
  outdate: (c: Context<S>) => void;
  /** Fields with copies of other resources, which go into tables of their own. */
  nested: [field: string, resource: () => Resource<S>][];
  /** Fields a copy may lack; what is held then stays. */
  keep: string[];
  /** Reads it whole. */
  read?: (c: Context<S>, id: string) => void;
  /** Stops reading it, or all of them. */
  forget: (c: Context<S>, id?: string) => void;
  /** What to do about a missed update when it cannot be read by itself. */
  gap?: (c: Context<S>, held: any) => void;
}

/** Whether `incoming` replaces `held`. A copy whose version is its ID was made here, and any other replaces it. */
export function newer(incoming: Versioned, held: Versioned): boolean {
  if (incoming.version === incoming.id) return false;
  return held.version === held.id || incoming.version > held.version;
}

const tableOf = <S>(c: Context<S>, r: Resource<S>) => (c.state as Record<string, unknown>)[r.table] as Record<string, Versioned>;

/** `value` without the resources in it, which are put where they belong. */
function unnest<S, T extends object>(c: Context<S>, r: Resource<S>, value: T): T {
  let rest = value;
  for (const [field, resource] of r.nested) {
    const inside = (value as Record<string, unknown>)[field];
    for (const one of Array.isArray(inside) ? inside : inside ? [inside] : []) put(c, resource(), one as Versioned);
    rest = omit(rest, field);
  }
  return rest;
}

export function put<S>(c: Context<S>, r: Resource<S>, value: Versioned): void {
  const next = unnest(c, r, value) as Versioned & Record<string, unknown>;
  const held = tableOf(c, r)[value.id] as typeof next | undefined;
  const kept = Object.fromEntries(r.keep.filter((k) => next[k] === undefined && held?.[k] !== undefined).map((k) => [k, held![k]]));
  if (held && !newer(value, held)) {
    // The same version may still say what the one held did not.
    const more = r.keep.filter((k) => value.version === held.version && next[k] !== undefined && next[k] !== held[k]);
    if (more.length) keep(c, r.table as keyof S, value.id, { ...held, ...Object.fromEntries(more.map((k) => [k, next[k]])) });
    return;
  }
  keep(c, r.table as keyof S, value.id, { ...next, ...kept });
}

export function update<S>(c: Context<S>, r: Resource<S>, id: string, e: { previousVersion: string; version: string; changes: object }): void {
  const held = tableOf(c, r)[id];
  if (!held) {
    r.outdate(c);
    return r.read?.(c, id);
  }
  if (held.version >= e.version && held.version !== held.id) return;
  if (held.version !== e.previousVersion) return r.read ? r.read(c, id) : r.gap?.(c, held);
  const changes = unnest(c, r, e.changes);
  keep(c, r.table as keyof S, id, { ...tableOf(c, r)[id]!, ...changes, version: e.version });
}

export function remove<S>(c: Context<S>, r: Resource<S>, id: string): void {
  r.forget(c, id);
  r.outdate(c);
  c.state = set(c.state, r.table as keyof S, omit(tableOf(c, r), id) as S[keyof S]);
}

/** Only these: what is not among them is gone. */
export function reset<S>(c: Context<S>, r: Resource<S>, values: readonly Versioned[]): void {
  r.forget(c);
  c.state = set(c.state, r.table as keyof S, {} as S[keyof S]);
  for (const value of values) put(c, r, value);
}
