// Things with a version: a newer copy replaces an older one, and a missed update has it read again.

import { assign, begin, type Context, forget, type Handler, keep, omit, outdate, type Part, repeat, type Request, tableOf } from './runtime.ts';

export interface Versioned {
  id: string;
  version: string;
}

/** A table that is beside a resource, as reading one also answers with the other. */
export interface Beside {
  table: string;
  of: (answer: any) => object | null | undefined;
}

export interface Resource {
  table: string;
  /** Fields with copies of other resources, which go into tables of their own. */
  nested?: [field: string, resource: () => Resource][];
  /** Fields a copy may lack; what is held then stays. */
  keep?: string[];
  read?: { request: (id: string) => Request; puts: string[]; value: (answer: any) => Versioned; beside?: Beside };
  /** What to read about a missed update when it cannot be read by itself. */
  gap?: (c: Context<any>, held: any) => void;
}

export const reading = (table: string) => `read ${table}`;

/** Whether `incoming` replaces `held`. A copy whose version is its ID was made here, and any other replaces it. */
export function newer(incoming: Versioned, held: Versioned): boolean {
  if (incoming.version === incoming.id) return false;
  return held.version === held.id || incoming.version > held.version;
}

/** The events that change a resource, and how it is read. */
export function resource<S>(r: Resource, on: { created?: [string, (e: any) => Versioned][]; updated?: [string, (e: any) => string][]; removed?: [string, (e: any) => string][] }): Part<S> {
  const { read } = r;
  const event = (type: string, run: Handler<S>['run']): [string, Handler<S>] => [type, { resource: true, run }];
  return {
    initial: { [r.table]: {} } as Partial<S>,
    events: [
      ...(on.created ?? []).map(([type, value]) =>
        event(type, (c, e) => {
          put(c, r, value(e));
          // Only a read answers what is beside it.
          if (read?.beside) begin(c, reading(r.table), [value(e).id]);
        }),
      ),
      ...(on.updated ?? []).map(([type, id]) => event(type, (c, e) => update(c, r, id(e), e))),
      ...(on.removed ?? []).map(([type, id]) => event(type, (c, e) => remove(c, r, id(e)))),
    ],
    work: read && {
      [reading(r.table)]: {
        kind: 'read',
        request: read.request,
        puts: read.puts,
        done(c, answer, id: string) {
          put(c, r, read.value(answer));
          if (read.beside) keep(c, read.beside.table, id, read.beside.of(answer) ?? null);
        },
      },
    },
  };
}

/** `value` without the resources in it, which are put where they belong. */
function unnest<S, T extends object>(c: Context<S>, r: Resource, value: T): T {
  let rest = value;
  for (const [field, resource] of r.nested ?? []) {
    put(c, resource(), (value as Record<string, unknown>)[field] as Versioned[]);
    rest = omit(rest, field);
  }
  return rest;
}

/** Keeps what is new in one copy, or in several. */
export function put<S>(c: Context<S>, r: Resource, values: Versioned | readonly Versioned[] | null | undefined): void {
  for (const value of Array.isArray(values) ? (values as Versioned[]) : values ? [values as Versioned] : []) {
    const next = unnest(c, r, value) as Versioned & Record<string, unknown>;
    const held = tableOf<typeof next>(c.state, r.table)[value.id];
    const stays = r.keep ?? [];
    if (!held || newer(value, held)) {
      const kept = stays.filter((k) => next[k] === undefined && held?.[k] !== undefined).map((k) => [k, held![k]]);
      keep(c, r.table, value.id, { ...next, ...Object.fromEntries(kept) });
      continue;
    }
    // The same version may still say what the one held did not.
    const more = stays.filter((k) => value.version === held.version && next[k] !== undefined && next[k] !== held[k]);
    if (more.length) keep(c, r.table, value.id, { ...held, ...Object.fromEntries(more.map((k) => [k, next[k]])) });
  }
}

function update<S>(c: Context<S>, r: Resource, id: string, e: { previousVersion: string; version: string; changes: object }): void {
  const held = tableOf<Versioned>(c.state, r.table)[id];
  if (!held) {
    outdate(c, r.table);
    if (r.read) begin(c, reading(r.table), [id]);
    return;
  }
  if (held.version >= e.version && held.version !== held.id) return;
  if (held.version !== e.previousVersion) return r.read ? begin(c, reading(r.table), [id]) : r.gap?.(c, held);
  keep(c, r.table, id, { ...held, ...unnest(c, r, e.changes), version: e.version });
}

function remove<S>(c: Context<S>, r: Resource, id: string): void {
  forget(c, reading(r.table), id);
  outdate(c, r.table);
  keep(c, r.table, id, null);
}

/** Only these: what is not among them is gone. */
export function reset<S>(c: Context<S>, r: Resource, values: readonly Versioned[]): void {
  forget(c, reading(r.table));
  assign(c, r.table, {});
  put(c, r, values);
}

export interface Table {
  table: string;
  key: (value: any) => string;
}

/** Whole values by key, without versions of their own. */
export function table<S>(
  t: Table,
  on: { updated?: [string, (e: any) => string, (e: any) => object][]; removed?: [string, (e: any) => string][]; newest?: (value: any) => number; beside?: string },
): Part<S> {
  // The answer to a read under way may not have it yet.
  const again = (c: Context<S>, key: string) => on.beside && repeat(c, reading(on.beside), [key]);
  return {
    initial: { [t.table]: {} } as Partial<S>,
    events: [
      ...(on.updated ?? []).map(([type, key, value]): [string, Handler<S>] => [
        type,
        {
          run(c, e) {
            const id = key(e);
            const held = tableOf<object>(c.state, t.table)[id];
            if (held && on.newest && on.newest(held) >= on.newest(value(e))) return;
            keep(c, t.table, id, value(e));
            again(c, id);
            if (on.beside && !tableOf(c.state, on.beside)[id]) begin(c, reading(on.beside), [id]);
          },
        },
      ]),
      ...(on.removed ?? []).map(([type, key]): [string, Handler<S>] => [
        type,
        {
          run(c, e) {
            again(c, key(e));
            keep(c, t.table, key(e), null);
          },
        },
      ]),
    ],
  };
}

export function refill<S>(c: Context<S>, t: Table, values: readonly object[]): void {
  assign(c, t.table, Object.fromEntries(values.map((v) => [t.key(v), v])));
}
