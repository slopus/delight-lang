// The AST as a model that is easy to generate from: mixins and derived parts are in it, names are
// resolved, and everything is checked that needs a whole entity.

import type { Output } from '../../../src/index.ts';

export type Type = { is: 'String' | 'Int' | 'Bool' | 'Timestamp' | 'Json' } | { is: 'enum'; name: string; values: string[] } | { is: 'ref'; name: string };

export interface Column {
  name: string;
  type: Type;
  optional: boolean;
  /** Written into the code when the caller leaves it out; `now` and `me` are never the caller's. */
  default?: { value: unknown } | 'now' | 'me';
  unique?: boolean;
  fixed?: boolean;
  touch?: boolean;
  cascade?: boolean;
  /** Set only by the service, such as by a flow. */
  hidden?: boolean;
  length?: { min: number; max: number };
  range?: { min: number; max: number };
  match?: string;
}

export interface Step {
  name: string;
  from: string[];
  to: string;
}

export interface Entity {
  name: string;
  doc: string | null;
  columns: Column[];
  indexes: string[][];
  flow: { column: string; steps: Step[] } | null;
  /** Who may do each action: roles, and columns that say whose it is. An action without an entry has no route. */
  allow: Map<string, { roles: string[]; owners: string[] }>;
  /** The entity that records its changes. */
  history?: string;
  /** Deleting only hides it. */
  trash?: boolean;
}

export interface Model {
  enums: Map<string, string[]>;
  entities: Entity[];
}

/** A definition made from others: changes the model for one entity. */
export type Derive = (entity: Entity, model: Model) => void;

export class ModelError extends Error {}

type Node = Record<string, any>;

export function toModel(output: Output, derives: Record<string, Derive>): Model {
  const nodes = output.blocks.flatMap((b) => b.ast as Node[]);
  const of = (kind: string) => nodes.filter((n) => n['kind'] === kind);
  const enums = new Map(of('enum').map((e) => [e['name'], e['members'].map((m: Node) => m['value'])]));
  const mixins = new Map(of('mixin').map((m) => [m['name'], m['columns']]));

  const column = (c: Node): Column => {
    const values = enums.get(c['type']);
    const scalar = ['String', 'Int', 'Bool', 'Timestamp', 'Json'].includes(c['type']);
    const out: Column = {
      name: c['name'],
      type: values ? { is: 'enum', name: c['type'], values } : scalar ? { is: c['type'] } : { is: 'ref', name: c['type'] },
      optional: c['optional'],
    };
    const given = c['default']?.value;
    if (c['default']) out.default = given === 'now' || given === 'me' ? given : { value: given };
    for (const { kind, ...rest } of c['options']) Object.assign(out, { [kind]: kind === 'match' ? rest.pattern : 'min' in rest ? rest : true });
    return out;
  };

  const model: Model = { enums, entities: [] };
  const entities = of('entity');
  model.entities = entities.map((e) => ({
    name: e['name'],
    doc: e['doc'],
    columns: [...e['columns'], ...e['with'].flatMap((m: string) => mixins.get(m) ?? [])].map(column),
    indexes: [...e['indexes']],
    flow: e['flow'] && { column: e['flow'].column, steps: e['flow'].steps },
    allow: new Map(
      e['allow'].flatMap((a: Node) =>
        a['actions'].map((action: string) => [
          action,
          { roles: a['to'].filter((t: string) => enums.get('Role')?.includes(t)), owners: a['to'].filter((t: string) => !enums.get('Role')?.includes(t)) },
        ]),
      ),
    ),
  }));
  for (const [i, e] of entities.entries()) {
    for (const name of e['derive']) {
      if (!Object.hasOwn(derives, name)) throw new ModelError(`${e['name']}: nothing derives \`${name}\`; there are ${Object.keys(derives).join(', ')}`);
      derives[name]!(model.entities[i]!, model);
    }
  }
  const problems = model.entities.flatMap(check);
  if (problems.length) throw new ModelError(problems.join('\n'));
  return model;
}

function check(e: Entity): string[] {
  const found: string[] = [];
  const say = (where: string, what: string) => found.push(`${e.name}.${where}: ${what}`);
  const named = new Map(e.columns.map((c) => [c.name, c]));
  if (named.size < e.columns.length) say('with', 'a mixin has a column that the entity has too');
  for (const c of e.columns) {
    const fits = (kinds: string[], option: string) => kinds.includes(c.type.is) || say(c.name, `\`${option}\` is not for ${c.type.is}`);
    if (c.length || c.match) fits(['String'], c.length ? 'length' : 'match');
    if (c.range) fits(['Int'], 'range');
    if (c.cascade) fits(['ref'], 'cascade');
    if (c.touch) fits(['Timestamp'], 'touch');
    if (c.default === 'now') fits(['Timestamp'], '= now');
    if (c.default === 'me' && !(c.type.is === 'ref' && c.type.name === 'User')) say(c.name, '`= me` is a User');
    if (typeof c.default === 'object') {
      const { value } = c.default;
      const ok = { String: typeof value === 'string', Int: Number.isInteger(value), Bool: typeof value === 'boolean', enum: c.type.is === 'enum' && c.type.values.includes(value as string) };
      if (!(ok as Record<string, boolean>)[c.type.is]) say(c.name, `${JSON.stringify(value)} is not a ${'name' in c.type ? c.type.name : c.type.is}`);
    }
  }
  for (const name of e.indexes.flat()) {
    const type = named.get(name)?.type.is;
    if (!type) say('index', `there is no column \`${name}\``);
    if (type === 'Bool' || type === 'Json') say('index', `\`${name}\` cannot be filtered by, being ${type}`);
  }
  const steps = e.flow?.steps.map((s) => s.name) ?? [];
  if (e.flow) {
    const type = named.get(e.flow.column)?.type;
    if (type?.is !== 'enum') say('flow', `\`${e.flow.column}\` is not a column with an enum`);
    else {
      for (const s of e.flow.steps) for (const v of [...s.from, s.to]) if (!type.values.includes(v)) say(`flow.${s.name}`, `\`${v}\` is not a ${type.name}`);
      for (const v of type.values) if (!e.flow.steps.some((s) => s.from.includes(v))) say('flow', `nothing leaves \`${v}\``);
    }
  }
  const actions = ['read', 'create', 'update', 'delete', ...(e.trash ? ['restore'] : []), ...steps];
  for (const [action, { owners }] of e.allow) {
    if (!actions.includes(action)) say(`allow ${action}`, `there is no such action; there are ${actions.join(', ')}`);
    for (const owner of owners) {
      const type = named.get(owner)?.type;
      if (type?.is !== 'ref' || type.name !== 'User') say(`allow ${action}`, `\`${owner}\` is neither a role nor a column with a User`);
      if (['read', 'create'].includes(action)) say(`allow ${action}`, 'takes only roles');
    }
  }
  for (const step of steps) if (!e.allow.has(step)) say(`flow.${step}`, 'nobody is allowed to do it');
  return found;
}
