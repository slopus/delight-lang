// Whether a definition agrees with itself: its mapping with its grammar, and its checks with the
// kinds and fields its mapping makes. A check that names a kind nothing has would never report.

import type { Grammar } from 'ohm-js';

import type { Check, Condition } from './checks.ts';
import { didYouMean } from './diagnostics.ts';
import { TRANSFORMS, type Template } from './lower.ts';

type Obj = Record<string, unknown>;

/** Where something in the YAML file is, such as `dsl.yaml:12`, by its path. */
export type Place = (path: (string | number)[]) => string;

const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/**
 * The kinds a mapping makes, each with its fields; and every field of any object it makes.
 * A kind that comes from the source, such as `kind: $0`, can be anything.
 */
class Shapes {
  readonly fields = new Set<string>();
  private readonly kinds = new Map<string, Set<string>>();
  /** The fields of nodes whose kind comes from the source; null without such nodes. */
  private computed: Set<string> | null = null;

  add(t: Template): void {
    if (Array.isArray(t)) t.forEach((x) => this.add(x));
    if (!isObject(t)) return;
    if (!Object.keys(t).some((k) => k.startsWith('$'))) this.object(t);
    Object.values(t).forEach((x) => this.add(x));
  }

  private object(t: Obj): void {
    const keys = Object.keys(t);
    for (const key of keys) this.fields.add(key);
    if (t['kind'] === undefined) return;
    const kind = isObject(t['kind']) && Object.hasOwn(t['kind'], '$literal') ? t['kind']['$literal'] : t['kind'];
    if (typeof kind === 'string' && !kind.startsWith('$')) this.kinds.set(kind, new Set([...(this.kinds.get(kind) ?? []), ...keys]));
    else this.computed = new Set([...(this.computed ?? []), ...keys]);
  }

  /** What is certainly wrong with the kind `name`, or null. */
  unknown(name: string): string | null {
    return this.computed || this.kinds.has(name) ? null : `nothing has the kind \`${name}\`${didYouMean(name, this.kinds.keys())}`;
  }

  /** The fields nodes of `kinds` may have, or null when nobody knows. */
  of(kinds: string[]): Set<string> | null {
    if (!kinds.length) return this.fields;
    if (!kinds.every((k) => this.kinds.has(k))) return null;
    return new Set([...kinds.flatMap((k) => [...this.kinds.get(k)!]), ...(this.computed ?? [])]);
  }
}

/**
 * Every way `own` and `checks` certainly disagree with the rest of the definition, each with its
 * place. What only might be wrong is not here, because a definition with one of these does not load.
 * `open` says that a program can have objects with any fields.
 */
export function inconsistencies(
  grammar: Grammar,
  own: Record<string, Template>,
  ast: Record<string, Template>,
  checks: Check[],
  inherited: Check[],
  open: boolean,
  place: Place,
): string[] {
  const found: string[] = [];
  const shapes = new Shapes();
  for (const t of Object.values(ast)) shapes.add(t);

  /** The names of the grammar's rules, those it inherits too, which `Object.keys` leaves out. */
  const rules: string[] = [];
  for (const rule in grammar.rules) rules.push(rule);

  const kind = (name: unknown, where: string) => {
    const wrong = typeof name === 'string' ? shapes.unknown(name) : null;
    if (wrong) found.push(`${where}: ${wrong}`);
  };
  const anyField = (name: unknown, where: string) => {
    if (typeof name === 'string' && !open && !shapes.fields.has(name)) {
      found.push(`${where}: nothing has a field \`${name}\`${didYouMean(name, shapes.fields)}`);
    }
  };

  for (const [rule, template] of Object.entries(own)) {
    const where = `${place(['ast', rule])}: the mapping of \`${rule}\``;
    if (!(rule in grammar.rules)) {
      const near = didYouMean(rule, rules);
      const cases = rules.filter((r) => r.startsWith(`${rule.split('_')[0]}_`));
      const hint = near || (rule.includes('_') ? (cases.length ? `; its cases are ${cases.join(', ')}` : '; it has no cases') : '');
      found.push(`${where}: grammar ${grammar.name} has no such rule${hint}`);
      continue;
    }
    mapping(template, where, grammar.rules[rule]!.body.getArity());
  }

  function mapping(t: Template, where: string, children: number): void {
    if (typeof t === 'string') {
      if (t === '$text' || t === '$doc' || t.startsWith('$$') || !t.startsWith('$')) return;
      const child = /^\$(\d+)$/.exec(t);
      if (!child) found.push(`${where}: unknown template \`${t}\`${didYouMean(t, ['$text', '$doc'])}`);
      else if (Number(child[1]) >= children) {
        const has = children === 0 ? 'no children' : children === 1 ? 'only the child `$0`' : `children \`$0\` to \`$${children - 1}\``;
        found.push(`${where}: \`${t}\` is not there; the rule has ${has}`);
      }
      return;
    }
    if (Array.isArray(t)) return t.forEach((x) => mapping(x, where, children));
    if (!isObject(t)) return;
    const name = Object.keys(t).find((k) => k.startsWith('$'));
    if (name === undefined) return Object.values(t).forEach((x) => mapping(x, where, children));
    if (!TRANSFORMS.has(name)) {
      found.push(`${where}: unknown transform \`${name}\`${didYouMean(name, TRANSFORMS.keys())}`);
      return;
    }
    const takes = TRANSFORMS.get(name)!;
    for (const key of Object.keys(t)) {
      if (key !== name && !takes.includes(key)) {
        found.push(`${where}: \`${name}\` does not take \`${key}\`${takes.length ? `; it takes ${takes.join(', ')}` : ''}`);
      }
    }
    if (name === '$literal') return;
    if (takes.includes('kind')) {
      if (t['kind'] === undefined) found.push(`${where}: \`${name}\` needs a \`kind\``);
      kind(t['kind'], where);
    }
    if (name === '$get' && t['field'] === undefined) found.push(`${where}: \`$get\` needs a \`field\``);
    for (const key of ['field', 'key', 'value']) if (takes.includes(key)) anyField(t[key], where);
    mapping(t[name], where, children);
  }

  /** `kinds` are those the path starts at; none given means any. */
  const path = (p: unknown, kinds: string[], where: string) => {
    if (typeof p !== 'string') return;
    const own = shapes.of(kinds);
    p.split('.').forEach((segment, i) => {
      if (segment === '' || segment === '@keys') return;
      const m = /^([A-Za-z_]\w*)(?:\[(?:\*|(\w+)=[^\]]*)\])?$/.exec(segment);
      if (!m) {
        found.push(`${where}: \`${p}\` is not a path`);
        return;
      }
      if (i > 0 && open) return;
      // What a field holds is not worked out, so a later step may be a field of anything.
      const fields = i > 0 ? shapes.fields : own;
      if (fields && !fields.has(m[1]!)) {
        const owners = i > 0 ? [] : kinds.map((k) => `\`${k}\``);
        const what = owners.length ? `${owners.join(', ')} ${owners.length > 1 ? 'have' : 'has'} no field` : 'nothing has a field';
        found.push(`${where}: ${what} \`${m[1]}\`${didYouMean(m[1]!, fields)}`);
      } else if (m[2] !== undefined) anyField(m[2], where);
    });
  };
  const condition = (c: Condition | undefined, kinds: string[], where: string): void => {
    if (!c) return;
    path(c.field, kinds, where);
    for (const x of [...(c.all ?? []), ...(c.any ?? []), ...(c.not ? [c.not] : [])]) condition(x, kinds, where);
    for (const key of ['min', 'max'] as const) {
      if (c[key] !== undefined && typeof c[key] !== 'number') {
        found.push(`${where}: \`${key}\` is a number, such as a duration in milliseconds; not \`${String(c[key])}\``);
      }
    }
    if (c.matches !== undefined) regex(c.matches, where);
    for (const rule of list(c.rule)) {
      if (!(rule in grammar.rules)) {
        found.push(`${where}: grammar ${grammar.name} has no rule \`${rule}\`${didYouMean(rule, rules)}`);
      }
    }
  };
  const regex = (source: string, where: string) => {
    try {
      new RegExp(source);
    } catch (e) {
      found.push(`${where}: ${(e as Error).message}`);
    }
  };
  /** A message's `{path}`s; `vars` are the names it may use besides. */
  const message = (text: string | undefined, vars: string[], kinds: string[], where: string) => {
    for (const [, name] of (text ?? '').replace(/\{\{|\}\}/g, '').matchAll(/\{([^{}]+)\}/g)) {
      if (!vars.includes(name!)) path(name, kinds, `${where}, in its message`);
    }
  };

  /** The kinds that declare each symbol, or null when any kind may. Another module may declare others. */
  const symbols = new Map<string, string[] | null>();
  for (const c of [...inherited, ...checks]) {
    if (!('unique' in c) || c.declare === undefined) continue;
    const before = symbols.get(c.declare);
    symbols.set(c.declare, c.on === undefined || before === null ? null : [...(before ?? []), ...list(c.on)]);
  }

  checks.forEach((c, i) => {
    const type = ['unique', 'ref', 'same', 'unused', 'cycle', 'assert'].find((k) => k in c)!;
    const where = `${place(['checks', i])}: this \`${type}\` check`;
    const on = list(c.on);
    for (const k of [...on, ...list(c.within)]) kind(k, where);
    condition(c.when, on, where);
    condition(c.unless, on, where);
    const vars = 'assert' in c && c.at === undefined ? [] : ['value'];
    message(c.message, 'cycle' in c ? [...vars, 'circle'] : vars, on, where);

    if ('unique' in c) for (const p of list(c.unique)) path(p, on, where);
    if ('assert' in c) {
      condition(c.assert, on, where);
      path(c.at, on, where);
    }
    if ('same' in c) {
      for (const side of [c.same.left, c.same.right]) {
        path(side.field, on, where);
        if (side.regex !== undefined) regex(side.regex, where);
      }
      for (const text of [c.same.missing, c.same.extra]) message(text, vars, on, where);
    }
    if ('unused' in c || 'cycle' in c) {
      path('unused' in c ? c.unused : c.cycle, on, where);
      for (const k of [...list(c.by.on), ...list(c.by.within)]) kind(k, where);
    }
    if (!('ref' in c)) return;
    path(c.ref, on, where);
    const known = list(c.to).every((s) => symbols.get(s));
    const target = list(c.to).flatMap((s) => symbols.get(s) ?? []);
    if (c.scope) {
      for (const k of list(c.scope.of)) kind(k, where);
      path(c.scope.name, list(c.scope.of), where);
    }
    for (const k of c.after?.branches ?? []) kind(k, where);
    for (const text of [c.after?.early, c.after?.skipped]) message(text, vars, on, where);
    if (c.arguments) {
      const a = c.arguments;
      path(a.ref, on, where);
      path(a.partial, on, where);
      if (known) for (const p of [a.decl, a.optional, ...(a.fields ?? [])]) path(p, target, where);
      message(a.message, [...vars, 'expected', 'given'], on, where);
    }
    for (const t of c.target ?? []) {
      if (known) condition(t.when, target, where);
      message(t.message, vars, on, where);
    }
    for (const x of c.compare ?? []) {
      for (const k of list(x.of)) kind(k, where);
      path(x.ref, x.of === undefined ? on : list(x.of), where);
      if (known) path(x.decl, target, where);
      condition(x.when, on, where);
      condition(x.unless, on, where);
      message(x.message, [...vars, 'here', 'there'], on, where);
    }
  });
  return [...new Set(found)];
}
