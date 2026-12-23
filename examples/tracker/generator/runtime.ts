// What generated services share: input, storage and HTTP. Written once.

import type { DatabaseSync, SQLInputValue } from 'node:sqlite';

export type Row = Record<string, unknown>;

export interface Caller {
  id: number;
  role: string;
}

/** An answer other than success. */
export class Failure extends Error {
  readonly status: number;
  readonly fields: Record<string, string> | undefined;

  constructor(status: number, error: string, fields?: Record<string, string>) {
    super(error);
    this.status = status;
    this.fields = fields;
  }
}

export function allow(yes: boolean): void {
  if (!yes) throw new Failure(403, 'forbidden');
}

/** A rule for one value: what is wrong with it, or null. */
export type Rule = (v: any) => string | null;

export interface Field {
  rule: Rule;
  /** May be `null`. */
  optional?: boolean;
  /** May be left out when creating. */
  given?: boolean;
  /** The table that must have it. */
  ref?: string;
}

/** The caller's values, or a Failure that says what is wrong with each. */
export function input(db: DatabaseSync, body: unknown, fields: Record<string, Field>, creating: boolean): Row {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Failure(400, 'invalid', { '': 'expected an object' });
  const wrong: Record<string, string> = {};
  for (const name of Object.keys(body)) if (!Object.hasOwn(fields, name)) wrong[name] = 'cannot be set';
  for (const [name, f] of Object.entries(fields)) {
    const v = (body as Row)[name];
    if (v === undefined) {
      if (creating && !f.given && !f.optional) wrong[name] = 'is required';
    } else if (v !== null || !f.optional) {
      const problem = f.rule(v) ?? (f.ref && !find(db, f.ref, v as number) ? 'does not exist' : null);
      if (problem) wrong[name] = problem;
    }
  }
  if (Object.keys(wrong).length) throw new Failure(400, 'invalid', wrong);
  return { ...body };
}

const stored = (v: unknown) => (typeof v === 'boolean' ? Number(v) : typeof v === 'object' && v !== null ? JSON.stringify(v) : v) as SQLInputValue;

/** The row, unless it is in the trash. */
export function find(db: DatabaseSync, table: string, id: number, trashed = false): Row | null {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as Row | undefined;
  return row && (row['deletedAt'] == null) !== trashed ? row : null;
}

export function get(db: DatabaseSync, table: string, id: number, trashed = false): Row {
  const row = find(db, table, id, trashed);
  if (!row) throw new Failure(404, 'not found');
  return row;
}

export function insert(db: DatabaseSync, table: string, values: Row): Row {
  const names = Object.keys(values);
  const sql = `INSERT INTO ${table} (${names.map((n) => `"${n}"`)}) VALUES (${names.map(() => '?')}) RETURNING *`;
  return stating(() => db.prepare(sql).get(...Object.values(values).map(stored)) as Row);
}

/** Writes what differs; `touch` is written only then. `saved` hears what changed. */
export function update(db: DatabaseSync, table: string, row: Row, values: Row, touch: Row, saved?: (changes: Row) => void): Row {
  const changes = Object.entries(values).filter(([name, v]) => stored(v) !== row[name]);
  if (!changes.length) return row;
  const next: Row = { ...Object.fromEntries(changes), ...touch };
  const sql = `UPDATE ${table} SET ${Object.keys(next).map((n) => `"${n}" = ?`)} WHERE id = ? RETURNING *`;
  const after = stating(() => db.prepare(sql).get(...Object.values(next).map(stored), row['id'] as number) as Row);
  saved?.(Object.fromEntries(changes.map(([name]) => [name, { from: row[name], to: after[name] }])));
  return after;
}

export function remove(db: DatabaseSync, table: string, id: number): void {
  stating(() => db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id));
}

/** Turns what the database refuses into an answer. */
function stating<T>(run: () => T): T {
  try {
    return run();
  } catch (e) {
    const { message } = e as Error;
    const taken = /UNIQUE constraint failed: \w+\.(\w+)/.exec(message);
    if (taken) throw new Failure(409, 'conflict', { [taken[1]!]: 'is taken' });
    if (message.includes('FOREIGN KEY')) throw new Failure(409, 'in use');
    throw e;
  }
}

export interface Page<T> {
  items: T[];
  /** Give it as `after` for the next page. */
  next: number | null;
}

export function list<T>(db: DatabaseSync, table: string, query: URLSearchParams, filters: string[], trash: boolean, read: (row: Row) => T): Page<T> {
  const where = [...(trash ? ['deletedAt IS NULL'] : []), 'id > ?'];
  const values: SQLInputValue[] = [Number(query.get('after') ?? 0)];
  for (const [name, value] of query) {
    if (name === 'after' || name === 'limit') continue;
    if (!filters.includes(name)) throw new Failure(400, 'invalid', { [name]: 'cannot be filtered by' });
    where.push(`"${name}" = ?`);
    values.push(value);
  }
  const limit = Math.min(Math.max(Number(query.get('limit') ?? 50) || 50, 1), 200);
  const rows = db.prepare(`SELECT * FROM ${table} WHERE ${where.join(' AND ')} ORDER BY id LIMIT ${limit + 1}`).all(...values) as Row[];
  const items = rows.slice(0, limit);
  return { items: items.map(read), next: rows.length > limit ? (items.at(-1)!['id'] as number) : null };
}

export type Route = [method: string, path: string, run: (me: Caller, id: number, body: unknown, query: URLSearchParams) => unknown];

export type Service = (request: Request) => Promise<Response>;

/** Answers requests; each runs in a transaction. */
export function serve(db: DatabaseSync, routes: Route[], identify: (request: Request) => Caller | null): Service {
  const known = routes.map(([method, path, run]) => ({ method, run, path: new RegExp(`^${path.replace(':id', '(\\d+)')}$`) }));
  return async (request) => {
    const url = new URL(request.url);
    const text = await request.text();
    try {
      const me = identify(request);
      if (!me) throw new Failure(401, 'not signed in');
      for (const { method, path, run } of known) {
        const m = method === request.method && path.exec(url.pathname);
        if (!m) continue;
        let body: unknown;
        try {
          body = text ? JSON.parse(text) : undefined;
        } catch {
          throw new Failure(400, 'invalid', { '': 'expected JSON' });
        }
        db.exec('BEGIN');
        try {
          const result = run(me, Number(m[1]), body, url.searchParams);
          db.exec('COMMIT');
          return result === undefined ? new Response(null, { status: 204 }) : Response.json(result);
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
      }
      throw new Failure(404, 'not found');
    } catch (e) {
      if (!(e instanceof Failure)) throw e;
      return Response.json({ error: e.message, ...(e.fields && { fields: e.fields }) }, { status: e.status });
    }
  };
}

/** Calls a service, or throws the Failure it answered with. */
export function caller(send: Service, headers: Record<string, string>) {
  return async (method: string, path: string, body?: unknown): Promise<any> => {
    const response = await send(new Request(`http://service${path}`, { method, headers, ...(body !== undefined && { body: JSON.stringify(body) }) }));
    if (response.status === 204) return undefined;
    const answer = await response.json();
    if (!response.ok) throw new Failure(response.status, answer.error, answer.fields);
    return answer;
  };
}

export function toQuery(query: object = {}): string {
  return `?${new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]))}`;
}

export const rules = {
  string: (min = 0, max = Infinity, match?: RegExp): Rule => (v) =>
    typeof v !== 'string' ? 'is not text'
    : v.length < min || v.length > max ? `has ${min} to ${max} characters`
    : match && !match.test(v) ? 'has the wrong form'
    : null,
  int: (min = -Infinity, max = Infinity): Rule => (v) => (!Number.isInteger(v) ? 'is not a whole number' : v < min || v > max ? `is ${min} to ${max}` : null),
  bool: ((v) => (typeof v === 'boolean' ? null : 'is not true or false')) as Rule,
  oneOf: (values: string[]): Rule => (v) => (values.includes(v) ? null : `is one of ${values.join(', ')}`),
};
