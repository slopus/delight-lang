// The model as TypeScript: types, the SQL schema, a service and its client.

import type { Column, Entity, Model } from './model.ts';

const camel = (name: string) => name[0]!.toLowerCase() + name.slice(1);
const plural = (name: string) => (name.endsWith('History') ? name : name.endsWith('y') ? `${name.slice(0, -1)}ies` : `${name}s`);
const table = (name: string) => plural(name).replace(/(?<=[a-z])(?=[A-Z])/g, '_').toLowerCase();
const quote = (v: unknown) => (typeof v === 'string' ? `'${v.replace(/[\\']/g, '\\$&')}'` : JSON.stringify(v));
const each = <T>(items: Iterable<T>, line: (item: T) => string) => [...items].map(line).join('\n');

function tsType({ type, optional }: Column): string {
  const names = { String: 'string', Int: 'number', Bool: 'boolean', Timestamp: 'number', Json: 'unknown', ref: 'number' };
  return (type.is === 'enum' ? type.name : names[type.is]) + (optional ? ' | null' : '');
}

function sqlColumn(c: Column): string {
  const { type } = c;
  const storage = ['String', 'Json', 'enum'].includes(type.is) ? 'TEXT' : 'INTEGER';
  return [
    `"${c.name}" ${storage}`,
    !c.optional && 'NOT NULL',
    c.unique && 'UNIQUE',
    type.is === 'enum' && `CHECK ("${c.name}" IN (${type.values.map((v) => `'${v}'`).join(', ')}))`,
    type.is === 'ref' && `REFERENCES ${table(type.name)}${c.cascade ? ' ON DELETE CASCADE' : ''}`,
  ].filter(Boolean).join(' ');
}

function rule({ type, length, range, match }: Column): string {
  if (type.is === 'enum') return `rules.oneOf([${type.values.map(quote).join(', ')}])`;
  if (type.is === 'Bool') return 'rules.bool';
  if (type.is === 'String') return `rules.string(${length?.min ?? 0}, ${length?.max ?? 'Infinity'}${match ? `, new RegExp(${quote(match)})` : ''})`;
  return `rules.int(${range ? `${range.min}, ${range.max}` : ''})`;
}

/** Columns a caller gives: all when creating, and those that are not fixed when changing. */
const given = (e: Entity) => e.columns.filter((c) => typeof c.default !== 'string' && !c.hidden && c.name !== e.flow?.column);

function types(e: Entity): string {
  const fields = given(e);
  const doc = e.doc ? `/** ${e.doc} */\n` : '';
  const own = `${doc}export interface ${e.name} {\n  id: number;\n${each(e.columns, (c) => `  ${c.name}: ${tsType(c)};`)}\n}`;
  const parts = [own];
  if (e.allow.has('create')) parts.push(`export interface New${e.name} {\n${each(fields, (c) => `  ${c.name}${c.optional || c.default ? '?' : ''}: ${tsType(c)};`)}\n}`);
  if (e.allow.has('update')) parts.push(`export type ${e.name}Changes = Partial<Omit<New${e.name}, ${fields.filter((c) => c.fixed).map((c) => quote(c.name)).join(' | ') || 'never'}>>;`);
  parts.push(`export interface ${e.name}Query {\n${each(filters(e), (n) => `  ${n}?: ${tsType({ ...e.columns.find((c) => c.name === n)!, optional: false })};`)}\n  after?: number;\n  limit?: number;\n}`);
  return parts.join('\n\n');
}

const filters = (e: Entity) => [...new Set([...e.indexes.flat(), ...e.columns.filter((c) => c.unique).map((c) => c.name)])];

function schema(e: Entity): string {
  const columns = ['id INTEGER PRIMARY KEY AUTOINCREMENT', ...e.columns.map(sqlColumn)];
  const indexes = e.indexes.map((names) => `CREATE INDEX ${table(e.name)}_${names.join('_')} ON ${table(e.name)} (${names.map((n) => `"${n}"`).join(', ')});`);
  return [`CREATE TABLE ${table(e.name)} (\n  ${columns.join(',\n  ')}\n);`, ...indexes].join('\n');
}

function read(e: Entity): string {
  const value = (c: Column) =>
    c.type.is === 'Bool' ? `row['${c.name}'] === 1` : c.type.is === 'Json' ? `JSON.parse(row['${c.name}'] as string)` : `row['${c.name}'] as ${tsType(c)}`;
  return `const read${e.name} = (row: Row): ${e.name} => ({\n  id: row['id'] as number,\n${each(e.columns, (c) => `  ${c.name}: ${value(c)},`)}\n});`;
}

function fields(e: Entity): string {
  const field = (c: Column) =>
    `  ${c.name}: { rule: ${rule(c)}${c.optional ? ', optional: true' : ''}${c.default ? ', given: true' : ''}${c.type.is === 'ref' ? `, ref: '${table(c.type.name)}'` : ''} },`;
  const free = given(e).filter((c) => !c.fixed);
  const fixed = given(e).filter((c) => c.fixed);
  return `const change${e.name} = {\n${each(free, field)}\n};\nconst new${e.name} = {\n  ...change${e.name},${fixed.length ? `\n${each(fixed, field)}` : ''}\n};`;
}

/** One method for each action somebody is allowed to do. */
function methods(e: Entity): { name: string; route: string; client: string }[] {
  const at = `'${table(e.name)}'`;
  const may = (action: string) => {
    const { roles, owners } = e.allow.get(action)!;
    return `allow(${[...roles.map((r) => `me.role === '${r}'`), ...owners.map((o) => `row['${o}'] === me.id`)].join(' || ')});`;
  };
  const log = (action: string, id: string, changes: string) =>
    `insert(db, '${table(e.history!)}', { ${camel(e.name)}: ${id}, action: '${action}', by: me.id, at: now(), changes: ${changes} })`;
  const touch = `{ ${e.columns.filter((c) => c.touch).map((c) => `${c.name}: now()`).join(', ')} }`;
  const write = (action: string, values: string) =>
    `return read${e.name}(update(db, ${at}, row, ${values}, ${touch}${e.history ? `, (changes) => ${log(action, 'id', 'changes')}` : ''}));`;
  const path = `/${table(e.name).replaceAll('_', '-')}`;

  const all: Record<string, () => [method: string, path: string, args: string, type: string, body: string[], params: string, send: string]> = {
    read: () => ['GET', `${path}/:id`, 'me, id', e.name, [may('read'), `return read${e.name}(get(db, ${at}, id));`], 'id: number', ''],
    create: () => {
      const values = e.columns.filter((c) => c.default).map((c) => `${c.name}: ${c.default === 'now' ? 'now()' : c.default === 'me' ? 'me.id' : quote((c.default as { value: unknown }).value)}`);
      const insert = `insert(db, ${at}, { ${[...values, `...input(db, body, new${e.name}, true)`].join(', ')} })`;
      const body = e.history ? [`const row = ${insert};`, `${log('create', "row['id']", '{}')};`, `return read${e.name}(row);`] : [`return read${e.name}(${insert});`];
      return ['POST', path, 'me, _, body', e.name, [may('create'), ...body], `body: New${e.name}`, ', body'];
    },
    update: () => ['PATCH', `${path}/:id`, 'me, id, body', e.name, [`const row = get(db, ${at}, id);`, may('update'), write('update', `input(db, body, change${e.name}, false)`)], `id: number, body: ${e.name}Changes`, ', body'],
    delete: () => {
      const gone = [`update(db, ${at}, row, { deletedAt: now() }, {});`, ...(e.history ? [`${log('delete', 'id', '{}')};`] : [])];
      return ['DELETE', `${path}/:id`, 'me, id', 'void', [`const row = get(db, ${at}, id);`, may('delete'), ...(e.trash ? gone : [`remove(db, ${at}, id);`])], 'id: number', ''];
    },
    restore: () => {
      const back = `update(db, ${at}, row, { deletedAt: null }, {})`;
      return ['POST', `${path}/:id/restore`, 'me, id', e.name, [`const row = get(db, ${at}, id, true);`, may('restore'), ...(e.history ? [`${log('restore', 'id', '{}')};`] : []), `return read${e.name}(${back});`], 'id: number', ''];
    },
  };
  for (const s of e.flow?.steps ?? []) {
    const from = `[${s.from.map(quote).join(', ')}].includes(row['${e.flow!.column}'] as string)`;
    const body = [`const row = get(db, ${at}, id);`, may(s.name), `if (!${from}) throw new Failure(409, 'wrong state');`, write(s.name, `{ ${e.flow!.column}: '${s.to}' }`)];
    all[s.name] = () => ['POST', `${path}/:id/${s.name}`, 'me, id', e.name, body, 'id: number', ''];
  }
  const out = [...e.allow.keys()].map((action) => {
    const [method, route, args, type, body, params, send] = all[action]!();
    const name = action === 'read' ? 'get' : action;
    const url = route.includes(':id') ? `\`${route.replace(':id', '${id}')}\`` : `'${route}'`;
    return { name, route: `['${method}', '${route}', (${args}) => {\n${each(body, (l) => `  ${l}`)}\n}],`, client: `${name}: (${params}): Promise<${type}> => call('${method}', ${url}${send}),` };
  });
  if (e.allow.has('read')) {
    const run = `list(db, ${at}, query, [${filters(e).map(quote).join(', ')}], ${Boolean(e.trash)}, read${e.name})`;
    out.unshift({ name: 'list', route: `['GET', '${path}', (me, _, __, query) => {\n  ${may('read')}\n  return ${run};\n}],`, client: `list: (query?: ${e.name}Query): Promise<Page<${e.name}>> => call('GET', \`${path}\${toQuery(query)}\`),` });
  }
  return out;
}

const indent = (text: string, by: number) => text.replace(/^(?=.)/gm, ' '.repeat(by));

export function emit(model: Model, from: string): string {
  const { entities, enums } = model;
  const all = entities.map((e) => ({ e, methods: methods(e) }));
  return `// Generated from ${from}. Do not edit.

import type { DatabaseSync } from 'node:sqlite';

import { allow, type Caller, caller, Failure, get, input, insert, list, type Page, remove, type Route, type Row, rules, serve, type Service, toQuery, update } from '../generator/runtime.ts';

${each(enums, ([name, values]) => `export type ${name} = ${values.map(quote).join(' | ')};`)}

${all.map(({ e }) => types(e)).join('\n\n')}

export const schema = \`
${entities.map(schema).join('\n\n')}
\`;

${all.map(({ e }) => (given(e).length && e.allow.has('create') ? `${read(e)}\n\n${fields(e)}` : read(e))).join('\n\n')}

export function service(db: DatabaseSync, identify: (request: Request) => Caller | null, now: () => number = Date.now): Service {
  const routes: Route[] = [
${indent(all.flatMap(({ methods }) => methods.map((m) => m.route)).join('\n'), 4)}
  ];
  return serve(db, routes, identify);
}

export function client(send: Service, headers: Record<string, string> = {}) {
  const call = caller(send, headers);
  return {
${indent(all.map(({ e, methods }) => `${camel(plural(e.name))}: {\n${indent(each(methods, (m) => m.client), 2)}\n},`).join('\n'), 4)}
  };
}
`;
}
